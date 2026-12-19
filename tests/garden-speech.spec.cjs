const { test, expect } = require("@playwright/test");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const C = require("../core.js");
const appUrl = pathToFileURL(path.resolve(__dirname, "../index.html")).href;
// Home → subject → category: the games of a category are listed in the menu.
// Preschool: no categories, and the first tap on a card only says its name
// (that speech is cleared, so tests count only what the game says).
const inPreschool = (page) =>
  page.evaluate((id) => JSON.parse(localStorage.getItem("woerterwiese.v1") || "{}").settings?.grade === id, C.PRESCHOOL);
async function showGames(page, id) {
  const category = C.categoryOf(id);
  await page.locator(".brand").click();
  const subject = page.locator(`[data-subject="${category.subject}"]`);
  if (await inPreschool(page)) {
    await subject.click();
    await subject.click();
    return;
  }
  await subject.click();
  await page.locator(`[data-category="${category.id}"]`).click();
}
async function openGame(page, id) {
  await showGames(page, id);
  const card = page.locator(`.activity-card[data-activity="${id}"]`);
  if (await inPreschool(page)) {
    const title = C.ACTIVITIES.find((x) => x.id === id).title;
    await card.click();
    await expect.poll(() => page.evaluate((title) => speechSynthesis.spoken.includes(title), title)).toBe(true);
    await page.evaluate(() => {
      speechSynthesis.spoken.length = 0;
      speechSynthesis.english.length = 0;
    });
  }
  await card.click();
}

async function load(page, saved = {}, autoSpeak = true) {
  await page.addInitScript(
    ({ saved, autoSpeak }) => {
      if (!localStorage.getItem("woerterwiese.v1"))
        localStorage.setItem(
          "woerterwiese.v1",
          JSON.stringify({ version: 2, settings: { autoSpeak }, ...saved }),
        );
      const synth = new EventTarget();
      synth.spoken = [];
      synth.hold = false;
      // Milliseconds an utterance takes; tests can make some texts slow.
      synth.durationFor = () => 10;
      synth.getVoices = () => [
        {
          name: "Test Deutsch",
          lang: "de-DE",
          voiceURI: "test",
          localService: true,
        },
        {
          name: "Test English",
          lang: "en-GB",
          voiceURI: "test-en",
          localService: true,
        },
      ];
      synth.cancel = () => {};
      // Which texts went to the English voice (with their language).
      synth.english = [];
      synth.speak = (utterance) => {
        synth.current = utterance;
        synth.spoken.push(utterance.text);
        if (utterance.lang?.startsWith("en")) synth.english.push(utterance.text);
        utterance.onstart?.();
        if (!synth.hold)
          setTimeout(() => utterance.onend?.(), synth.durationFor(utterance.text));
      };
      Object.defineProperty(window, "speechSynthesis", {
        value: synth,
        configurable: true,
      });
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text;
        }
      };
    },
    { saved, autoSpeak },
  );
  await page.goto(appUrl);
}
const garden = (page) =>
  page.locator('.nav-button[data-view="garden"]').click();
// Momo's places (dock) and their sides (tabs in the kitchen and his room).
const goTo = async (page, place, side) => {
  await page.locator(`.dock-button[data-place="${place}"]`).click();
  if (side) await page.locator(`[data-side="${side}"]`).click();
};
const bed = (page, index) => page.locator(`[data-bed="${index}"]`);
const stored = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("woerterwiese.v1")));

test("plant with stars, water twice, harvest and feed Momo", async ({
  page,
}) => {
  const carrot = C.CROPS[0];
  await page.clock.install();
  await load(page, {
    stars: carrot.cost + 1,
    totalStars: carrot.cost + 1,
    pet: { full: 20, joy: 50, updatedAt: 0 },
  });
  await expect(page.locator("#garden-alert")).toBeVisible();
  await garden(page);
  await expect(page.locator("#pet-bubble")).toContainText("Hunger");
  await goTo(page, "kitchen");
  await expect(page.locator("#food-list .food-empty")).toBeVisible();
  await goTo(page, "garden");
  await bed(page, 0).click();
  await expect(page.locator("#seed-picker")).toBeVisible();
  await expect(page.locator("[data-seed]")).toHaveCount(1);
  await page.locator('[data-seed="carrot"]').click();
  await expect(page.locator("#seed-picker")).toBeHidden();
  await expect(page.locator("#total-stars")).toHaveText("1");
  await expect(bed(page, 0)).toHaveAttribute("data-state", "dry");
  await expect(page.locator("#pet-bubble")).toContainText("Durst");
  // Nothing grows before watering.
  await page.clock.fastForward(2 * carrot.grow);
  await expect(bed(page, 0)).toHaveAttribute("data-state", "dry");
  await bed(page, 0).click();
  await expect(bed(page, 0)).toHaveAttribute("data-state", "growing");
  await bed(page, 0).click();
  await expect(page.locator("#garden-status-text")).toContainText("wächst noch");
  await page.clock.fastForward(carrot.grow / 2 + 1000);
  await expect(bed(page, 0)).toHaveAttribute("data-state", "dry");
  await bed(page, 0).click();
  await expect(bed(page, 0)).toHaveAttribute("data-state", "growing");
  await page.clock.fastForward(carrot.grow / 2 + 1000);
  await expect(bed(page, 0)).toHaveAttribute("data-state", "ripe");
  await bed(page, 0).click();
  await expect(bed(page, 0)).toHaveAttribute("data-state", "empty");
  await goTo(page, "kitchen");
  await expect(page.locator('[data-food="carrot"]')).toContainText("2");
  await page.locator('[data-food="carrot"]').click();
  await expect(page.locator("#garden-status-text")).toContainText("Mampf");
  await expect(page.locator('[data-food="carrot"]')).toContainText("1");
  const state = await stored(page);
  // One carrot, minus a little hunger while the carrot grew.
  expect(state.pet.full).toBeGreaterThan(20 + carrot.full - 1);
  expect(state.pet.full).toBeLessThanOrEqual(20 + carrot.full);
  expect(state.stars).toBe(1);
  expect(state.food.carrot).toBe(1);
});

test("seeds cost stars; locked beds and seeds unlock with progress", async ({
  page,
}) => {
  await load(page, { stars: 0, totalStars: 0 });
  await garden(page);
  await expect(page.locator('.bed:not([data-state="locked"])')).toHaveCount(3);
  await expect(bed(page, 3)).toBeDisabled();
  await expect(bed(page, 3)).toContainText("ab 10");
  await expect(bed(page, 4)).toBeHidden();
  await bed(page, 1).click();
  await expect(page.locator("#garden-status-text")).toContainText(
    "noch keine Sterne",
  );
  await expect(page.locator('[data-seed="carrot"]')).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.locator('[data-seed="carrot"]').click({ force: true });
  await expect(page.locator("#garden-status-text")).toContainText(`${C.CROPS[0].cost} ⭐`);
  await expect(bed(page, 1)).toHaveAttribute("data-state", "empty");
  await page.locator("#close-seeds").click();
  await expect(page.locator("#seed-picker")).toBeHidden();
  await expect(page.locator("#next-unlock")).toBeHidden();
  await page.locator("#garden-gift").click();
  await expect(page.locator("#next-unlock")).toBeVisible();
  await expect(page.locator("#next-unlock")).toContainText("Salat");

  await page.evaluate(() =>
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({ version: 2, stars: 20, totalStars: 200 }),
    ),
  );
  await page.reload();
  await garden(page);
  await expect(page.locator('.bed:not([data-state="locked"])')).toHaveCount(
    C.BEDS.length,
  );
  await expect(page.locator(".garden-decor")).toHaveCount(C.DECOR.length);
  await bed(page, 5).click();
  await expect(page.locator("[data-seed]")).toHaveCount(C.CROPS.length);
  await expect(page.locator("#next-unlock")).toContainText("alles");
});

test("cuddling Momo cheers him up a little; a full Momo refuses food", async ({
  page,
}) => {
  await load(page, {
    pet: { full: 98, joy: 10, updatedAt: 0 },
    food: { strawberry: 2 },
  });
  await garden(page);
  await expect(page.locator("#pet-bubble")).toContainText("langweilig");
  await page.locator("#garden-momo").click();
  await expect(page.locator("#garden-status-text")).toContainText("kuschelt");
  await goTo(page, "kitchen");
  await page.locator('[data-food="strawberry"]').click();
  await expect(page.locator("#garden-status-text")).toContainText("pappsatt");
  const state = await stored(page);
  expect(state.food.strawberry).toBe(2);
  expect(Math.round(state.pet.joy)).toBe(14);
});

test("a finished round makes Momo happier", async ({ page }) => {
  await load(page, { pet: { full: 50, joy: 40, updatedAt: 0 } });
  await openGame(page, "memory");
  for (let i = 0; i < 3; i++) {
    const q = await page.evaluate(() => window.WieseDebug.question);
    await page.locator("#echo-done").click();
    if (i < 2)
      await expect
        .poll(() => page.evaluate(() => window.WieseDebug.question?.answer))
        .not.toBe(q.answer);
  }
  await expect(page.locator("#result-view")).toBeVisible();
  const state = await stored(page);
  expect(Math.round(state.pet.joy)).toBe(50);
});

for (const activity of C.ACTIVITIES) {
  test(`instruction is read before content: ${activity.id}`, async ({
    page,
  }) => {
    // Games that start in grade 3 show from grade 3 on, rhymes from grade 1;
    // games only for preschool are opened in preschool.
    const school = Object.keys(activity.grades).map(Number).filter((x) => x > 0);
    const grade = school.length ? Math.min(...school) : C.PRESCHOOL;
    await load(page, C.inGrade(activity.id, 2) ? {} : { settings: { autoSpeak: true, grade } });
    await openGame(page, activity.id);
    const first = await page.evaluate(() => window.WieseDebug.question);
    // "type" plays its content as a sound file instead of the voice; math
    // games read their content (numbers as words) only where it is no answer;
    // English games hand their words to the English voice.
    const content = [first.speech]
      .flat()
      .filter((part) => typeof part === "string" || part?.en || part?.de)
      .map((part) => part.en ?? part.de ?? part);
    const withContent = content.length > 0;
    await expect
      .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
      .toBe(1 + content.length);
    const texts = await page.evaluate(() => speechSynthesis.spoken);
    const q = await page.evaluate(() => window.WieseDebug.question);
    if (activity.id !== "neighbor")
      expect(texts[0]).toBe(
        await page.locator("#game-instruction").textContent(),
      );
    else expect(texts[0]).toMatch(/^Welcher Buchstabe (kommt|steht)/);
    if (withContent) expect(texts.slice(1)).toEqual(content);
    if (C.ENGLISH_GAMES.includes(activity.id))
      expect(await page.evaluate(() => speechSynthesis.english)).toEqual(
        [first.speech].flat().filter((part) => part?.en).map((part) => part.en),
      );
    if (["type", "blend"].includes(activity.id))
      await expect
        .poll(() => page.evaluate(() => window.WieseDebug.played.at(-1)))
        .toBe(activity.id === "type" ? q.answer : q.sounds.at(-1));
    await page.locator("#listen-button").click();
    await expect
      .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
      .toBe(texts.length + 1 + content.length);
  });
}

test("letters are played as German sounds, never spoken as letter names", async ({
  page,
}) => {
  await load(page);
  await openGame(page, "type");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played))
    .toEqual([q.answer]);
  // The sound file played to its end: no spoken fallback was needed.
  await page.waitForTimeout(1200);
  const spoken = await page.evaluate(() => speechSynthesis.spoken);
  expect(spoken.join(" ")).not.toContain("Der Laut ganz am Anfang");
  await page.locator("#content-listen").click();
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.length))
    .toBe(2);
  // Wrong key: the hint is spoken, then the sound is played again.
  const wrongKey = q.keys.find((x) => x !== q.answer && !q.accept.includes(x));
  await page.locator(`#task-area [data-answer="${wrongKey}"]`).click();
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.length))
    .toBe(3);
  for (const text of await page.evaluate(() => speechSynthesis.spoken))
    for (const name of ["Emm", "Enn", "Ess", "Eff", "Ell", "Err", "Kah", "Hah", "Jott"])
      expect(text).not.toContain(name);
});

test("a missing sound file falls back to an example word, not a letter name", async ({
  page,
}) => {
  await page.route("**/audio/laute/*.wav", (route) => route.abort());
  await load(page);
  await openGame(page, "type");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe(`Der Laut ganz am Anfang von ${C.LAUTE[q.answer].example}.`);
});

test("praise is spoken to the end before the next task appears", async ({
  page,
}) => {
  await load(page);
  await page.evaluate(() => {
    speechSynthesis.durationFor = (text) =>
      text.includes("kniffliger") ? 3500 : 10;
  });
  await openGame(page, "missing");
  const q = await page.evaluate(() => window.WieseDebug.question);
  for (const letter of q.answers)
    await page.locator(`#task-area [data-answer="${letter}"]`).click();
  await expect(page.locator("#feedback")).toContainText("kniffliger");
  await page.waitForTimeout(2800);
  expect(
    await page.evaluate(() => window.WieseDebug.question.answer),
  ).toBe(q.answer);
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.question.answer), {
      timeout: 4000,
    })
    .not.toBe(q.answer);
});

test("blending plays one sound per dot and melts them after mistakes", async ({
  page,
}) => {
  await load(page);
  await openGame(page, "blend");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect(page.locator(".sound-dot")).toHaveCount(q.sounds.length);
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played))
    .toEqual(q.sounds);
  const wrongWords = q.choices.filter((x) => x.word !== q.answer);
  await page.locator(`#task-area [data-answer="${wrongWords[0].word}"]`).click();
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.length))
    .toBe(q.sounds.length * 2);
  await page.locator(`#task-area [data-answer="${wrongWords[1].word}"]`).click();
  await expect(page.locator("#feedback")).toContainText("schneller");
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.length))
    .toBe(q.sounds.length * 3);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#blend-stage")).toContainText(q.answer);
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("anlaut help plays the sounds of the remaining cards", async ({ page }) => {
  await load(page, { levels: { initial: 2 } });
  await openGame(page, "initial");
  const q = await page.evaluate(() => window.WieseDebug.question);
  const wrong = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrong[0]}"]`).click();
  await page.locator(`#task-area [data-answer="${wrong[1]}"]`).click();
  await expect(page.locator("#feedback")).toContainText("Laute der Karten");
  const remaining = q.choices.filter((x) => !wrong.slice(0, 2).includes(x));
  await expect
    .poll(() =>
      page.evaluate((n) => window.WieseDebug.played.slice(-n), remaining.length),
    )
    .toEqual(remaining);
});

test("reverse anlaut: hear the sound, pick the picture; names appear as help", async ({
  page,
}) => {
  await load(page, { levels: { initial: 3 } });
  await openGame(page, "initial");
  const q = await page.evaluate(() => window.WieseDebug.question);
  expect(q.reverse).toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played))
    .toEqual([q.answer]);
  await expect(page.locator(".picture-button")).toHaveCount(3);
  await expect(page.locator(".choice-caption").first()).toBeHidden();
  const wrong = q.pictures.filter((x) => x.initial !== q.answer);
  await page.locator(`#task-area [data-answer="${wrong[0].initial}"]`).click();
  await page.locator(`#task-area [data-answer="${wrong[1].initial}"]`).click();
  await expect(page.locator(".choice-caption").first()).toBeVisible();
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#feedback")).toContainText(`${q.word} fängt mit`);
});

test("'Wer fehlt?' plays the sound of a chosen letter and names a wrong pick", async ({
  page,
}) => {
  await load(page, { levels: { missing: 3 } });
  await openGame(page, "missing");
  const q = await page.evaluate(() => window.WieseDebug.question);
  expect(q.answers.length).toBe(2);
  const wrong = q.choices.find((x) => !q.answers.includes(x));
  await page.locator(`#task-area [data-answer="${wrong}"]`).click();
  await expect(page.locator("#feedback")).toContainText(`${wrong} passt nicht`);
  await expect(page.locator("#feedback")).toContainText(
    "Ein anderer Buchstabe gehört in eine der Lücken",
  );
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toContain("passt nicht");
  if (!C.AMBIGUOUS_LAUTE.includes(wrong))
    expect(await page.evaluate(() => window.WieseDebug.played)).toContain(wrong);
  const spoken = (await page.evaluate(() => speechSynthesis.spoken)).join(" ");
  expect(spoken).not.toContain(` ${wrong} `);
  for (const letter of q.answers) {
    await page.locator(`#task-area [data-answer="${letter}"]`).click();
    if (!C.AMBIGUOUS_LAUTE.includes(letter))
      await expect
        .poll(() => page.evaluate(() => window.WieseDebug.played))
        .toContain(letter);
  }
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
});

test("Merkwörter: the gap is filled, the rule shown as tip and said after solving", async ({
  page,
}) => {
  await load(page, { levels: { merk: 1 } });
  await openGame(page, "merk");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect(page.locator(".merk-word")).toHaveText(`${q.before}?${q.after}`);
  await expect(page.locator("#merk-tip")).toBeHidden();
  const wrong = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrong[0]}"]`).click();
  await expect(page.locator("#feedback")).toContainText("Merkwort");
  await page.locator(`#task-area [data-answer="${wrong[1]}"]`).click();
  await expect(page.locator("#merk-tip")).toBeVisible();
  await expect(page.locator("#merk-tip")).toContainText("Vogel, Vater");
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator(".merk-word")).toHaveText(q.word);
  await expect(page.locator("#feedback")).toContainText(`${q.word}:`);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toContain("schreibt aber Fau");
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("mistakes are spoken as hints; content can be replayed alone", async ({
  page,
}) => {
  await load(page);
  await openGame(page, "initial");
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
    .toBe(2);
  const q = await page.evaluate(() => window.WieseDebug.question);
  await page.locator("#content-listen").click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe(q.word);
  const wrongLetter = q.choices.find((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrongLetter}"]`).click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-2)))
    .toContain("Anfang");
});

test("automatic narration can be disabled", async ({ page }) => {
  await load(page, {}, false);
  await openGame(page, "memory");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => speechSynthesis.spoken)).toEqual([]);
  await page.locator("#listen-button").click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
    .toBe(2);
});

test("leaving a game cancels queued speech even if old callbacks arrive", async ({
  page,
}) => {
  await load(page);
  await page.evaluate(() => {
    speechSynthesis.hold = true;
  });
  await openGame(page, "memory");
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
    .toBe(1);
  await page.locator("#leave-game").click();
  await page.evaluate(() => speechSynthesis.current.onend());
  await page.waitForTimeout(850);
  expect(await page.evaluate(() => speechSynthesis.spoken.length)).toBe(1);
});

test("reduced motion keeps Momo still but the garden playable at 320px", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 740 });
  await load(page, { stars: 5, totalStars: 5 });
  await garden(page);
  const before = await page.locator("#garden-momo").getAttribute("style");
  await page.waitForTimeout(600);
  expect(await page.locator("#garden-momo").getAttribute("style")).toBe(before);
  await bed(page, 0).click();
  await page.locator('[data-seed="carrot"]').click();
  await expect(bed(page, 0)).toHaveAttribute("data-state", "dry");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("syllables are clapped and words lengthened as help", async ({ page }) => {
  await load(page, { levels: { syllables: 0 } });
  await openGame(page, "syllables");
  const q = await page.evaluate(() => window.WieseDebug.question);
  const wrongCount = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrongCount[0]}"]`).click();
  await page.locator(`#task-area [data-answer="${wrongCount[1]}"]`).click();
  // Second mistake: Momo claps the word, one syllable after the other.
  await expect
    .poll(async () => {
      const spoken = await page.evaluate(() => speechSynthesis.spoken);
      return spoken.join("|").includes(q.syllables.join("|"));
    })
    .toBe(true);
  await openGame(page, "extend");
  const e = await page.evaluate(() => window.WieseDebug.question);
  const other = e.choices.find((x) => x !== e.answer);
  await page.locator(`#task-area [data-answer="${other}"]`).click();
  await expect(page.locator("#extend-help")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken))
    .toContain(`${e.long}.`);
  // Letters never go to the voice, not even the wrong pick.
  for (const text of await page.evaluate(() => speechSynthesis.spoken))
    expect(text).not.toMatch(/(^|\s)[a-zA-Z](\s|[.,!?]|$)/);
  await page.locator(`#task-area [data-answer="${e.answer}"]`).click();
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.at(-1)))
    .toBe(e.answer.toUpperCase());
});

test("numbers are spoken as words, and the number to find never", async ({
  page,
}) => {
  await load(page);
  await openGame(page, "place");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken))
    .toEqual(["Wie viele Zehner hat die Zahl?", C.numberWord(q.number)]);
  await openGame(page, "bundle");
  const blocks = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe("Welche Zahl ist das? Zähle die Zehner und die Einer.");
  await page.locator(`#task-area [data-answer="${blocks.answer}"]`).click();
  await expect(page.locator("#feedback")).toContainText(
    new RegExp(`^${blocks.explain.text.replace(/[.+]/g, "\\$&")} .*kniffliger`),
  );
  // Same order as the text: first the tens and ones, then the praise.
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.slice(-2)))
    .toEqual([
      blocks.explain.speech,
      expect.stringContaining("Jetzt wird es ein bisschen kniffliger"),
    ]);
  for (const text of await page.evaluate(() => speechSynthesis.spoken))
    expect(text).not.toMatch(/\d/);
});

test("dot pictures speak the task that is asked now", async ({ page }) => {
  await load(page, { levels: { dots: 1 } });
  await openGame(page, "dots");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe(q.tasks[0].speech);
  await page.locator(`#task-area [data-answer="${q.order[0]}"]`).click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe(q.tasks[1].speech);
  // A wrong dot: the tip for this task, then the task again.
  const spare = q.choices.find((x) => !q.order.includes(x));
  await page.locator(`#task-area [data-answer="${spare}"]`).click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.slice(-2)))
    .toEqual([expect.stringContaining(q.tasks[1].tip.speech), q.tasks[1].speech]);
  await page.locator("#content-listen").click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.at(-1)))
    .toBe(q.tasks[1].speech);
  for (const text of await page.evaluate(() => speechSynthesis.spoken))
    expect(text).not.toMatch(/\d/);
});

test("adults can switch all speech off and on again", async ({ page }) => {
  await load(page);
  await page.locator("#parents-button").click();
  await page.locator("#tab-speech").click();
  await expect(page.locator("#speech-on")).toBeChecked();
  await page.locator("#speech-on").uncheck();
  await expect(page.locator("#voice-select")).toBeDisabled();
  await expect(page.locator("#voice-en-select")).toBeDisabled();
  // The sound test stays silent too.
  await page.locator(".settings-more summary").click();
  await page.locator('[data-laut="M"]').click();
  await page.locator("#close-settings").click();
  await openGame(page, "type");
  // Neither the voice nor the recorded sounds play; the reading aid shows.
  await expect(page.locator("#adult-cue")).toBeVisible();
  await expect(page.locator("#speech-notice")).toContainText("ausgeschaltet");
  await expect(page.locator("#listen-button")).toBeHidden();
  await expect(page.locator("#content-listen")).toBeHidden();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => speechSynthesis.spoken)).toEqual([]);
  expect(await page.evaluate(() => window.WieseDebug.played)).toEqual([]);
  // A right answer still moves on to the next task.
  const q = await page.evaluate(() => window.WieseDebug.question);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#total-stars")).toHaveText("1");
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.question.answer !== undefined && JSON.stringify(window.WieseDebug.question)))
    .not.toBe(JSON.stringify(q));
  expect((await stored(page)).settings.speech).toBe(false);
  // Switched on again (also after a reload), Momo reads the next task.
  await page.reload();
  await page.locator("#parents-button").click();
  await page.locator("#tab-speech").click();
  await expect(page.locator("#speech-on")).not.toBeChecked();
  await page.locator("#speech-on").check();
  await page.locator("#close-settings").click();
  await openGame(page, "initial");
  await expect(page.locator("#adult-cue")).toBeHidden();
  await expect(page.locator("#listen-button")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
    .toBeGreaterThan(0);
});

test("English: the word goes to the English voice, help names wrong picks in English", async ({
  page,
}) => {
  await load(page, { levels: { enwords: 0 } });
  await openGame(page, "enwords");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.english))
    .toEqual([q.answer]);
  const wrong = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrong[0]}"]`).click();
  await expect(page.locator("#feedback")).toContainText(`„${wrong[0]}“`);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.english))
    .toContain(wrong[0]);
  await expect(page.locator(".choice-caption").first()).toBeHidden();
  // Second mistake: the written words appear and every card is named.
  await page.locator(`#task-area [data-answer="${wrong[1]}"]`).click();
  await expect(page.locator(".english-choices")).toHaveClass(/labeled/);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#feedback")).toContainText(`${q.answer} = ${q.de}`);
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("English: 'Was fehlt?' lights up every said word as help", async ({ page }) => {
  await load(page, { levels: { enmissing: 0 } });
  await openGame(page, "enmissing");
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.english))
    .toEqual(q.said);
  await page.locator(`#task-area [data-answer="${q.said[0]}"]`).click();
  await expect(page.locator("#feedback")).toContainText("hat Momo gesagt");
  await page.locator(`#task-area [data-answer="${q.said[1]}"]`).click();
  await expect(page.locator("#feedback")).toContainText("leuchtet");
});

test("English without an English voice: a reading aid for adults instead", async ({ page }) => {
  await load(page);
  await page.evaluate(() => {
    speechSynthesis.getVoices = () => [
      { name: "Test Deutsch", lang: "de-DE", voiceURI: "test", localService: true },
    ];
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
  await openGame(page, "ennumbers");
  await expect(page.locator("#speech-notice")).toContainText("englische Stimme");
  await expect(page.locator("#adult-cue")).toBeVisible();
  const q = await page.evaluate(() => window.WieseDebug.question);
  await expect(page.locator("#cue-text")).toContainText(C.EN_NUMBERS[Number(q.answer)]);
  // The German instruction is still read, the English word never by the German voice.
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => speechSynthesis.english)).toEqual([]);
});

test("drag food to Momo: he eats it; dropped elsewhere nothing happens", async ({ page }) => {
  await load(page, { food: { strawberry: 2 }, totalStars: 30, pet: { full: 30, joy: 30, updatedAt: 0 } });
  await garden(page);
  await goTo(page, "kitchen");
  const drag = async (to) => {
    const food = await page.locator('[data-food="strawberry"]').boundingBox();
    await page.mouse.move(food.x + food.width / 2, food.y + food.height / 2);
    await page.mouse.down();
    await page.mouse.move(food.x + 30, food.y - 30, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  await drag({ x: 5, y: 5 });
  await expect(page.locator("#garden-status-text")).toContainText("Zieh das Futter");
  expect((await stored(page)).food.strawberry).toBe(2);
  const momo = await page.locator("#garden-momo").boundingBox();
  await drag({ x: momo.x + momo.width / 2, y: momo.y + momo.height / 2 });
  await expect(page.locator("#garden-status-text")).toContainText("Mampf");
  await expect(page.locator('[data-food="strawberry"]')).toContainText("1");
  expect((await stored(page)).food.strawberry).toBe(1);
});

test("Momo's wish: the wished food makes him extra happy", async ({ page }) => {
  await page.clock.install({ time: 5 * C.WISH_WINDOW + 1000 });
  await load(page, { food: { carrot: 1 }, totalStars: 0, pet: { full: 40, joy: 40, updatedAt: 0 } });
  await garden(page);
  // With only carrots unlocked, Momo wishes for a carrot.
  await expect(page.locator("#momo-wish")).toBeVisible();
  await expect(page.locator("#momo-wish")).toHaveText("🥕");
  await goTo(page, "kitchen");
  await page.locator('[data-food="carrot"]').click();
  await expect(page.locator("#garden-status-text")).toContainText("gewünscht");
  await expect(page.locator("#momo-wish")).toBeHidden();
  const state = await stored(page);
  expect(Math.round(state.pet.joy)).toBe(40 + C.CROPS[0].joy + 15);
});

test("treasure chest: one tap buys; Momo wears it; the ball cheers him up", async ({
  page,
}) => {
  await load(page, { stars: 40, totalStars: 40, pet: { full: 50, joy: 40, updatedAt: 0 } });
  await garden(page);
  await goTo(page, "room");
  // A double tap buys once and does not take the cap off again.
  await page.locator('[data-item="cap"]').dblclick();
  await expect(page.locator("#total-stars")).toHaveText("10");
  await expect(page.locator("#garden-status-text")).toContainText("Gekauft");
  await expect(page.locator('[data-item="cap"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#garden-momo-art .wear-head")).toHaveText("🧢");
  // Momo wears it on the home screen too.
  await page.locator("#leave-garden").click();
  await expect(page.locator("#home-momo .wear-head")).toHaveText("🧢");
  await garden(page);
  await goTo(page, "room");
  await page.locator('[data-item="cap"]').click();
  await expect(page.locator("#garden-momo-art .wear-head")).toHaveCount(0);
  // Too expensive: nothing is bought.
  await page.locator('[data-item="crown"]').click();
  await expect(page.locator("#garden-status-text")).toContainText("brauchst du");
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("woerterwiese.v1"));
    raw.wardrobe.owned.push("ball");
    localStorage.setItem("woerterwiese.v1", JSON.stringify(raw));
  });
  await page.reload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await garden(page);
  await goTo(page, "meadow");
  await page.locator("#garden-ball").click();
  await expect(page.locator("#garden-status-text")).toContainText("Ball");
  await expect.poll(async () => Math.round((await stored(page)).pet.joy)).toBe(46);
});

test("adult area: tabs switch with click and arrow keys", async ({ page }) => {
  await load(page);
  await page.locator("#parents-button").click();
  await expect(page.locator("#panel-overview")).toBeVisible();
  await page.locator("#tab-overview").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tab-levels")).toBeFocused();
  await expect(page.locator("#panel-levels")).toBeVisible();
  await expect(page.locator("#panel-overview")).toBeHidden();
  await expect(page.locator(".level-subject")).toHaveCount(C.subjectsFor(2).length);
  // Subjects start collapsed, so the list stays short.
  await expect(page.locator('[data-level-for="type"]')).toBeHidden();
  await page.keyboard.press("End");
  await expect(page.locator("#panel-data")).toBeVisible();
  await page.locator("#tab-speech").click();
  await expect(page.locator("#voice-en-select option")).toHaveCount(2);
  await page.locator("#test-voice-en").click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.english.length))
    .toBe(1);
});

test("plurals: Momo reads the remaining cards, never a single letter", async ({ page }) => {
  await load(page, { levels: { plural: 2 } });
  await openGame(page, "plural");
  const q = await page.evaluate(() => window.WieseDebug.question);
  const wrongCards = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrongCards[0]}"]`).click();
  await page.locator(`#task-area [data-answer="${wrongCards[1]}"]`).click();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken))
    .toContain(`${q.answer}?`);
  for (const text of await page.evaluate(() => speechSynthesis.spoken)) {
    expect(text.trim()).not.toMatch(/^\p{L}$/u);
    // No vowel on its own ("aus a wird ä") – the voice would say its letter name.
    expect(text).not.toMatch(/(^|[^\p{L}])[aouäöü](?=$|[^\p{L}])/u);
  }
});

// Garden discoveries: a save with the first `upTo` steps open.
const stageOf = (id) => C.DISCOVERIES.findIndex((x) => x.id === id) + 1;
// A time (local summer day) where a check on a fresh state holds.
function findTime(check) {
  const state = C.defaultState();
  state.discover.stage = 1;
  for (let t = new Date(2026, 6, 6, 10).getTime(); ; t += 10 * 60000) if (check(state, t)) return t;
}

test("garden: a visitor comes, a tap puts it into the album", async ({ page }) => {
  const time = findTime((state, t) => C.visitorAt(state, t));
  await page.clock.install({ time });
  await load(page, { discover: { stage: 1, day: "" } });
  await garden(page);
  const visitor = C.visitorAt({ ...C.defaultState(), discover: { stage: 1, day: "" } }, time);
  await expect(page.locator("#album-count")).toHaveText("0 von 2");
  await expect(page.locator("#garden-visitor")).toBeVisible();
  await page.locator("#garden-visitor").click();
  await expect(page.locator("#garden-status-text")).toContainText(`Neu in deinem Album: ${visitor.name}`);
  await expect(page.locator("#garden-visitor")).toBeHidden();
  await expect(page.locator("#album-count")).toHaveText("1 von 2");
  await goTo(page, "room", "stickers");
  await expect(page.locator("#album")).toBeVisible();
  await expect(page.locator(".sticker.seen")).toContainText(visitor.name);
  // Who is missing is a riddle: Momo tells when the animal likes to come.
  await page.locator(".sticker:not(.seen)").click();
  await expect(page.locator("#garden-status-text")).toContainText("Wer fehlt noch?");
  expect((await stored(page)).album[visitor.id]).toBe(1);
});

test("garden: nothing new before its step; the next step and what it needs are shown", async ({ page }) => {
  await load(page, { totalStars: 3 });
  await garden(page);
  await expect(page.locator("#garden-visitor")).toBeHidden();
  await expect(page.locator('.dock-button[data-place="meadow"]')).toBeHidden();
  // Kitchen and room are there from the start, with one side each: no tabs.
  await goTo(page, "kitchen");
  await expect(page.locator("#food-list")).toBeVisible();
  await expect(page.locator('[data-sides="kitchen"]')).toBeHidden();
  await goTo(page, "room");
  await expect(page.locator("#treasure-list")).toBeVisible();
  await expect(page.locator('[data-sides="room"]')).toBeHidden();
  await page.locator("#garden-gift").click();
  await expect(page.locator("#discover-note")).toBeVisible();
  await expect(page.locator("#discover-note")).toContainText(`noch ${C.DISCOVERIES[0].at - 3} ⭐`);
});

test("garden: rain waters the dry beds once the weather is discovered", async ({ page }) => {
  const time = findTime((state, t) => C.weatherAt(t) === "rain");
  await page.clock.install({ time });
  const plots = [{ crop: "carrot", step: 0, phase: "dry", since: time - 1000 }, { crop: null }, { crop: null }];
  await load(page, { discover: { stage: stageOf("weather"), day: "" }, plots });
  await garden(page);
  await expect(page.locator("#garden-scene")).toHaveClass(/weather-rain/);
  await expect(bed(page, 0)).toHaveAttribute("data-state", "growing");
  await expect(page.locator("#garden-status-text")).toContainText("Der Regen gießt");
});

test("garden: cooking finds a recipe, the dish feeds Momo; a wrong mix keeps the food", async ({ page }) => {
  await load(page, { discover: { stage: stageOf("kitchen"), day: "" }, food: { salad: 1, carrot: 2, apple: 1 } });
  await garden(page);
  await goTo(page, "kitchen", "cook");
  await expect(page.locator("#kitchen")).toBeVisible();
  await page.locator('[data-cook="carrot"]').click();
  await page.locator('[data-cook="apple"]').click();
  await page.locator("#cook").click();
  await expect(page.locator("#garden-status-text")).toContainText("daraus wird nichts");
  // It tells what the next recipe needs (seeded save: 0 stars, shake at 100 after two steps).
  await expect(page.locator("#garden-status-text")).toContainText("Sammle noch 100 Sterne, an 2 Tagen");
  await expect.poll(() => page.evaluate(() => speechSynthesis.spoken)).toContain(C.GARDEN_TIPS.recipe);
  expect((await stored(page)).food).toEqual({ salad: 1, carrot: 2, apple: 1 });
  // A recipe of a later step: Momo knows it is coming.
  await page.locator('[data-cook="carrot"]').click();
  await page.locator("#cook").click();
  await expect(page.locator("#garden-status-text")).toContainText("Mmh, das wird bald lecker!");
  expect((await stored(page)).food).toEqual({ salad: 1, carrot: 2, apple: 1 });
  await page.locator("#empty-pot").click();
  await expect(page.locator("#pot [data-pot]")).toHaveCount(0);
  await page.locator('[data-cook="salad"]').click();
  await page.locator('[data-cook="carrot"]').click();
  await expect(page.locator('[data-cook="salad"]')).toBeDisabled();
  await page.locator("#cook").click();
  await expect(page.locator("#garden-status-text")).toContainText("Neues Rezept entdeckt: Salat-Schüssel");
  await expect(page.locator(".recipe.known")).toContainText("Salat-Schüssel");
  // The dish stands ready on the eating side.
  await page.locator('#food-list [data-food="bowl"]').click();
  await expect(page.locator("#garden-status-text")).toContainText("Salat-Schüssel");
  await expect.poll(async () => (await stored(page)).food.bowl).toBeUndefined();
});

test("garden: hide and seek and picking carrots", async ({ page }) => {
  await page.clock.install();
  await load(page, { discover: { stage: stageOf("catch"), day: "" } });
  await garden(page);
  await goTo(page, "meadow");
  await page.locator('[data-fun="hide"]').click();
  await expect(page.locator("#garden-momo")).toBeHidden();
  await expect(page.locator("[data-spot]")).toHaveCount(3);
  let clicks = 0;
  for (let i = 0; i < 3 && (await page.locator("#garden-game").isVisible()); i++) {
    await page.locator(`[data-spot="${i}"]`).click();
    clicks++;
  }
  await expect(page.locator("#garden-momo")).toBeVisible();
  await expect(page.locator("#garden-status-text")).toContainText(clicks === 1 ? "Beim ersten Versuch" : "Momo kichert");
  await expect.poll(async () => (await stored(page)).play.found).toBe(1);
  await page.locator('[data-fun="catch"]').click();
  await page.locator("[data-carrot]").first().click();
  await expect(page.locator("#catch-count")).toHaveText("🥕 1");
  await page.clock.runFor(C.CATCH_SECONDS * 1000 + 500);
  await expect(page.locator("#garden-game")).toBeHidden();
  await expect(page.locator("#garden-status-text")).toContainText("Neuer Rekord");
  await expect.poll(async () => (await stored(page)).play.best).toBeGreaterThanOrEqual(1);
});

// A save with everything discovered, so every panel is as full as it gets.
const everything = () => ({
  stars: 99,
  totalStars: 500,
  discover: { stage: C.DISCOVERIES.length, day: "" },
  food: Object.fromEntries(C.FOODS.map((food) => [food.id, 12])),
  wardrobe: { owned: C.WARDROBE.map((x) => x.id), worn: ["crown", "glasses", "bow", "scarf"] },
  play: { found: 1, best: 9, balls: 16 },
  pet: { full: 10, joy: 50, updatedAt: 0 },
});
test("garden: every place fits on one screen, whatever the screen", async ({ page }) => {
  test.setTimeout(60000);
  await load(page, everything());
  await garden(page);
  const check = (where) =>
    page
      .evaluate(() => {
        const bad = [];
        const root = document.documentElement;
        if (root.scrollHeight > innerHeight || root.scrollWidth > innerWidth) bad.push("the page scrolls");
        const panel = document.querySelector(".place-panel:not([hidden])").getBoundingClientRect();
        for (const button of document.querySelectorAll("#garden button")) {
          const box = button.getBoundingClientRect();
          if (!box.width) continue;
          const name = button.getAttribute("aria-label") || button.textContent;
          if (box.width < 43.5 || box.height < 43.5) bad.push(`too small: ${name}`);
          if (button.closest(".place-panel, .garden-dock, .garden-top") && (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight + 1)) bad.push(`off screen: ${name}`);
          if (button.closest(".place-panel") && box.bottom > panel.bottom + 1) bad.push(`cut off: ${name}`);
        }
        return bad;
      })
      .then((bad) => expect(bad, where).toEqual([]));
  for (const [width, height] of [[320, 568], [390, 844], [740, 360], [568, 320], [768, 1024], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const [place, sides] of [["garden", [null]], ["kitchen", ["eat", "cook", "book"]], ["meadow", [null]], ["room", ["chest", "stickers"]]])
      for (const side of sides) {
        await goTo(page, place, side);
        await check(`${place} ${side || ""} ${width}x${height}`);
      }
    await goTo(page, "garden");
    await bed(page, 0).click();
    await check(`seeds ${width}x${height}`);
    await page.locator("#close-seeds").click();
  }
});

test("garden: places open with discoveries, dots show what waits, a visit starts in the garden", async ({ page }) => {
  await load(page, {
    stars: 20,
    totalStars: 20,
    food: { carrot: 1 },
    pet: { full: 10, joy: 50, updatedAt: 0 },
    plots: [{ crop: "carrot", step: 0, phase: "dry", since: 0 }, { crop: null }, { crop: null }],
  });
  await garden(page);
  const dock = (id) => page.locator(`.dock-button[data-place="${id}"]`);
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(dock("meadow")).toBeHidden();
  // Momo is hungry and there is food: the kitchen waits.
  await expect(dock("kitchen")).toHaveClass(/todo/);
  await goTo(page, "room");
  await expect(dock("room")).toHaveAttribute("aria-current", "true");
  await expect(dock("garden")).toHaveClass(/todo/);
  // With the ball the meadow opens.
  await page.locator('[data-item="ball"]').click();
  await expect(dock("meadow")).toBeVisible();
  await goTo(page, "meadow");
  await expect(page.locator("#garden-ball")).toBeVisible();
  await page.locator("#leave-garden").click();
  await expect(page.locator("#home-view")).toBeVisible();
  await expect(page.locator(".site-header")).toBeVisible();
  await garden(page);
  await expect(page.locator("#beds")).toBeVisible();
});

test("garden: the bubble says what happened, then again what Momo needs; leaving a game ends it", async ({ page }) => {
  await page.clock.install();
  await load(page, { ...everything(), food: {} });
  await garden(page);
  await expect(page.locator("#pet-says")).toContainText("Hunger");
  await page.locator("#garden-momo").click();
  await expect(page.locator("#pet-says")).toBeHidden();
  await expect(page.locator("#garden-status-text")).toContainText("kuschelt");
  await page.clock.fastForward(8000);
  await expect(page.locator("#pet-says")).toBeVisible();
  await expect(page.locator("#garden-status-text")).toHaveText("");
  await goTo(page, "meadow");
  await page.locator('[data-fun="hide"]').click();
  await expect(page.locator("[data-spot]")).toHaveCount(5);
  await goTo(page, "room");
  await expect(page.locator("#garden-game")).toBeHidden();
  await expect(page.locator("#garden-momo")).toBeVisible();
});

test("garden: Momo says how things work, twice at most, and a tap always acts at once", async ({ page }) => {
  // The adult switches are off, but a preschool child cannot read.
  await load(page, {
    stars: 100,
    totalStars: 20,
    pet: { full: 60, joy: 60, updatedAt: Date.now() },
    food: { carrot: 5 },
    settings: { grade: C.PRESCHOOL, speech: false, autoSpeak: false },
  });
  const said = (id) =>
    page.evaluate((text) => speechSynthesis.spoken.filter((x) => x === text).length, C.GARDEN_TIPS[id]);
  const told = async (id) => (await stored(page)).told?.[id] || 0;
  for (const visit of [1, 2, 3]) {
    const times = Math.min(visit, C.TIP_TIMES);
    await garden(page);
    // The first tap opens the seeds, while Momo says what to do.
    await bed(page, 0).click();
    await expect(page.locator("#seed-picker")).toBeVisible();
    await expect.poll(() => said("seeds")).toBe(times);
    await page.locator("#close-seeds").click();
    await goTo(page, "kitchen");
    await expect.poll(() => said("kitchen")).toBe(times);
    await expect.poll(() => told("kitchen")).toBe(times);
    // Once per visit; what just happened is never read.
    await goTo(page, "garden");
    await goTo(page, "kitchen");
    await page.locator('[data-food="carrot"]').click();
    await expect.poll(async () => (await stored(page)).food.carrot).toBe(5 - visit);
    await goTo(page, "room");
    await expect.poll(() => said("chest")).toBe(times);
    expect(await said("kitchen")).toBe(times);
    await page.locator("#leave-garden").click();
  }
  const spoken = await page.evaluate(() => speechSynthesis.spoken);
  expect(spoken.filter((x) => !Object.values(C.GARDEN_TIPS).includes(x))).toEqual([]);
});
test("garden: without automatic reading Momo stays silent and keeps his tips", async ({ page }) => {
  await load(page, { stars: 10, totalStars: 10 }, false);
  await garden(page);
  await goTo(page, "room");
  await goTo(page, "kitchen");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => speechSynthesis.spoken)).toEqual([]);
  expect((await stored(page)).told || {}).toEqual({});
});

test("brief speech: the instruction only when new or after a mistake, no announcements", async ({ page }) => {
  await load(page);
  // Adults switch it on in the speech tab.
  await page.locator("#parents-button").click();
  await page.locator("#tab-speech").click();
  await page.locator("#brief-speech").check();
  await page.locator("#close-settings").click();
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("woerterwiese.v1")).settings.brief))
    .toBe(true);
  const said = (text) => page.evaluate((text) => speechSynthesis.spoken.filter((x) => x === text).length, text);
  const instruction = "Welcher Buchstabe fehlt?";
  await openGame(page, "missing");
  await expect.poll(() => said(instruction)).toBe(1);
  const q = await page.evaluate(() => window.WieseDebug.question);
  for (const letter of q.answers) await page.locator(`#task-area [data-answer="${letter}"]`).click();
  // The text still says what comes next, the voice only praises.
  await expect(page.locator("#feedback")).toContainText("kniffliger");
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.question.answer), { timeout: 6000 })
    .not.toBe(q.answer);
  await page.waitForTimeout(400);
  const spoken = await page.evaluate(() => speechSynthesis.spoken);
  expect(spoken.some((x) => x.includes("kniffliger"))).toBe(false);
  expect(await said(instruction)).toBe(1);
  // A mistake explains the task again.
  const next = await page.evaluate(() => window.WieseDebug.question);
  const wrongLetter = next.choices.find((x) => !next.answers.includes(x));
  await page.locator(`#task-area [data-answer="${wrongLetter}"]`).click();
  await expect.poll(() => said(instruction)).toBe(2);
  // The 🔊 button always reads the whole task.
  await page.locator("#listen-button").click();
  await expect.poll(() => said(instruction)).toBe(3);
});

test("el, en oder er: Momo claps the word, never says an ending or a misspelling", async ({ page }) => {
  await load(page, { levels: { ending: 2 } });
  await openGame(page, "ending");
  const q = await page.evaluate(() => window.WieseDebug.question);
  const wrongCards = q.choices.filter((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${wrongCards[0]}"]`).click();
  await expect(page.locator("#feedback")).toContainText(`„${wrongCards[0]}“ passt nicht.`);
  await expect(page.locator("#ending-help")).toBeHidden();
  await page.locator(`#task-area [data-answer="${wrongCards[1]}"]`).click();
  await expect(page.locator("#ending-help")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken))
    .toContain(q.syllables.at(-1));
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  for (const text of await page.evaluate(() => speechSynthesis.spoken)) {
    for (const card of [...wrongCards, "el", "en", "er"])
      expect(text.split(/[^\p{L}]+/u)).not.toContain(card);
  }
});

test("preschool: Momo always reads, briefly after the first task and fully after a mistake", async ({ page }) => {
  // The adult switches are off, but a preschool child cannot read.
  await load(page, { settings: { grade: C.PRESCHOOL, speech: false, autoSpeak: false } });
  const spoken = () => page.evaluate(() => speechSynthesis.spoken);
  const said = (text) => page.evaluate((text) => speechSynthesis.spoken.filter((x) => x === text).length, text);
  const question = () => page.evaluate(() => window.WieseDebug.question);
  await expect(page.locator("body")).not.toHaveClass(/speech-off/);
  await expect(page.locator("#home-grid-title")).toContainText("Vorschule");
  await expect(page.locator("[data-subject]")).toHaveCount(3);
  // The first tap on a card says its name, the second opens it.
  await page.locator('[data-subject="deutsch"]').click();
  await expect(page.locator('[data-subject="deutsch"]')).toHaveClass(/armed/);
  await expect.poll(spoken).toContain("Deutsch");
  await expect.poll(spoken).toContain("Tippe noch einmal, dann geht es los.");
  await page.locator('[data-subject="deutsch"]').click();
  await expect(page.locator("#menu-view")).toBeVisible();
  // No categories: the games are listed right away.
  await expect(page.locator("#menu-grid [data-category]")).toHaveCount(0);
  await page.locator('.activity-card[data-activity="rhyme"]').click();
  await expect.poll(spoken).toContain("Reime finden");
  expect(await said("Tippe noch einmal, dann geht es los.")).toBe(1);
  await expect(page.locator("#game-view")).toBeHidden();
  await page.locator('.activity-card[data-activity="rhyme"]').click();
  await expect(page.locator("#game-view")).toBeVisible();
  // First task: instruction, question and every picture by name.
  const instruction = "Hör gut zu! Wörter reimen sich, wenn sie am Ende gleich klingen. Wie Kanne und Tanne.";
  const q = await question();
  await expect.poll(() => said(instruction)).toBe(1);
  await expect.poll(spoken).toContain(`Was reimt sich auf ${q.word}?`);
  for (const word of q.choices) await expect.poll(spoken).toContain(`${word}?`);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  // Second task: only the question and the pictures.
  await expect.poll(async () => (await question()).word).not.toBe(q.word);
  const second = await question();
  await expect.poll(spoken).toContain(`Was reimt sich auf ${second.word}?`);
  expect(await said(instruction)).toBe(1);
  // A mistake brings the whole explanation back …
  const wrongWord = second.choices.find((x) => x !== second.answer);
  await page.locator(`#task-area [data-answer="${wrongWord}"]`).click();
  await expect.poll(() => said(instruction)).toBe(2);
  await expect.poll(spoken).toContain(`${second.word} und ${wrongWord}: Das reimt sich nicht.`);
  // … and the task after it is read in full too.
  await page.locator(`#task-area [data-answer="${second.answer}"]`).click();
  await expect.poll(async () => (await question()).word, { timeout: 8000 }).not.toBe(second.word);
  await expect.poll(() => said(instruction)).toBe(3);
  // Adults see why the switches do not apply.
  await page.locator("#parents-button").click();
  await page.locator("#tab-speech").click();
  await expect(page.locator("#preschool-speech")).toBeVisible();
});

test("preschool games: Momo counts along, dots hide, Momo's place is named, claps are clapped", async ({ page }) => {
  await load(page, { settings: { grade: C.PRESCHOOL }, levels: { tapcount: 0, glance: 0, where: 1, clap: 2 } });
  const spoken = () => page.evaluate(() => speechSynthesis.spoken);
  const question = () => page.evaluate(() => window.WieseDebug.question);
  // Zähl mit Momo: each tap is counted aloud, a second tap only reminds.
  await openGame(page, "tapcount");
  let q = await question();
  await expect(page.locator("#count-cards")).toBeHidden();
  await page.locator('[data-thing="0"]').click();
  await expect.poll(spoken).toContain("Eins");
  await expect(page.locator('[data-thing="0"] .tap-mark')).toHaveText("1");
  await page.locator('[data-thing="0"]').click();
  await expect.poll(spoken).toContain("Das hast du schon gezählt.");
  for (let i = 1; i < q.number; i++) await page.locator(`[data-thing="${i}"]`).click();
  await expect(page.locator("#count-cards")).toBeVisible();
  await expect.poll(spoken).toContain(q.speech);
  // Two wrong numbers: Momo counts every thing while it lights up.
  for (const wrongCount of q.choices.filter((x) => x !== q.answer))
    await page.locator(`#task-area [data-answer="${wrongCount}"]`).click();
  await expect.poll(spoken).toContain("Zähl mit Momo:");
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click({ force: true });
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  // Auf einen Blick: the dots hide under a cloud and come back on request.
  await openGame(page, "glance");
  q = await question();
  await expect(page.locator("#glance")).not.toHaveClass(/covered/);
  await expect(page.locator("#glance")).toHaveClass(/covered/, { timeout: q.flash + 2000 });
  await page.locator("#glance-again").click();
  await expect(page.locator("#glance")).not.toHaveClass(/covered/);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  // Wo ist Momo? The sentence is said; a wrong picture is described.
  await openGame(page, "where");
  q = await question();
  await expect.poll(spoken).toContain(`Momo ist ${q.answer} ${q.at}.`);
  const other = q.choices.find((x) => x !== q.answer);
  await page.locator(`#task-area [data-answer="${other}"]`).click();
  await expect.poll(spoken).toContain(`Da ist Momo ${other} ${q.at}.`);
  // Klatsch mit! The cards are claps; help claps the word syllable by syllable.
  await openGame(page, "clap");
  q = await question();
  await expect(page.locator(".clap-card").first()).toHaveAttribute("aria-label", /klatschen/);
  await page.locator(`#task-area [data-answer="${q.choices.find((x) => x !== q.answer)}"]`).click();
  await expect.poll(spoken).toContain("Klatsch mit Momo:");
  for (const syllable of q.syllables) await expect.poll(spoken).toContain(syllable);
});

test("Zehner-Karton: eggs are counted into the carton, then front and back digit are explained once", async ({ page }) => {
  await load(page, { settings: { grade: C.PRESCHOOL }, levels: { tenbox: 1 } });
  const spoken = () => page.evaluate(() => speechSynthesis.spoken);
  const said = async (text) => (await spoken()).filter((x) => x === text).length;
  const question = () => page.evaluate(() => window.WieseDebug.question);
  await openGame(page, "tenbox");
  let q = await question();
  await expect(page.locator("#count-cards")).toBeHidden();
  await page.locator('[data-egg="3"]').click();
  await expect.poll(spoken).toContain("Eins.");
  await expect(page.locator("#carton .egg:not(.empty)")).toHaveCount(1);
  for (const i of [0, 1, 2, 4, 5, 6, 7, 8, 9]) await page.locator(`[data-egg="${i}"]`).click();
  // Ten fill the carton; the rest stays single and cannot be packed any more.
  await expect(page.locator("#carton")).toHaveClass(/full/);
  await expect.poll(spoken).toContain("Der Karton ist voll.");
  await expect(page.locator("[data-egg]:visible")).toHaveCount(q.ones);
  await expect(page.locator("#ten-digits")).toBeHidden();
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#ten-digits")).toBeVisible();
  await expect(page.locator("#ten-digits strong")).toHaveText([String(q.tens), String(q.ones)]);
  await expect.poll(spoken).toContain(q.explain.speech);
  // The second task of the round: solved at once, the long lesson is not repeated.
  const first = q.answer;
  await expect.poll(async () => (await question()).level, { timeout: 12000 }).toBe(2);
  q = await question();
  expect(q.answer === first).toBe(false);
  await page.locator(`#task-area [data-answer="${q.answer}"]`).click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect.poll(async () => (await question()).level, { timeout: 12000 }).toBe(3);
  expect(await said(q.explain.speech)).toBe(0);
});

test("preschool knowledge, logic and sums: help names and counts, facts are said after solving", async ({ page }) => {
  await load(page, {
    settings: { grade: C.PRESCHOOL },
    levels: { quiz: 1, oddone: 1, pattern: 1, shadow: 2, story: 2, addup: 5, digits: 1 },
  });
  const spoken = () => page.evaluate(() => speechSynthesis.spoken);
  const question = () => page.evaluate(() => window.WieseDebug.question);
  const card = (value) => page.locator(`#task-area [data-answer="${value}"]`);
  const miss = async (q, n) => {
    for (const x of q.choices.filter((x) => x !== q.answer).slice(0, n)) await card(x).click();
  };
  // Quiz: the question is spoken; the fact follows even after a first-try answer.
  await openGame(page, "quiz");
  let q = await question();
  await expect.poll(spoken).toContain(q.speech);
  await card(q.answer).click();
  await expect.poll(spoken).toContain(q.explain.speech);
  // Odd one out: after two mistakes Momo says what the others have in common.
  await openGame(page, "oddone");
  q = await question();
  await expect(page.locator(".choice-caption").first()).toBeHidden();
  await miss(q, 2);
  await expect(page.locator(".choice-caption").first()).toBeVisible();
  await expect.poll(spoken).toContain(`Fast alle ${q.say}.`);
  // Pattern: the gap is filled by the right picture.
  await openGame(page, "pattern");
  q = await question();
  await miss(q, 1);
  await card(q.answer).click();
  await expect(page.locator("[data-reveal]")).toHaveText(q.icons[q.answer]);
  // Shadows: the cards do not name their picture.
  await openGame(page, "shadow");
  q = await question();
  await expect(page.locator("#pre-choices button").first()).toHaveAttribute("aria-label", "Schatten 1");
  await card(q.answer).click();
  await expect(page.locator(".shadow.lit").first()).toBeVisible();
  // Story: a later picture is not taken, the order fills the places.
  await openGame(page, "story");
  q = await question();
  await card(q.order[1]).click();
  await expect(page.locator(".story-slot.filled")).toHaveCount(0);
  await expect(page.locator("#feedback")).toContainText("kommt später");
  for (const word of q.order) await card(word).click();
  await expect(page.locator(".story-slot.filled")).toHaveCount(q.order.length);
  await expect.poll(spoken).toContain(q.tell);
  // Sums without pictures: the picture comes as help after two mistakes.
  await openGame(page, "addup");
  q = await question();
  await expect(page.locator("#sum-scene")).toBeHidden();
  await miss(q, 2);
  await expect(page.locator("#sum-scene")).toBeVisible();
  await expect(page.locator("#sum-scene [data-dot]")).toHaveCount(q.number);
  await card(q.answer).click({ force: true });
  await expect(page.locator("[data-reveal]")).toHaveText(q.answer);
  // Digits: the dots on the cards appear as help.
  await openGame(page, "digits");
  q = await question();
  await expect(page.locator(".pre-dots").first()).toBeHidden();
  await miss(q, 2);
  await expect(page.locator(".pre-dots").first()).toBeVisible();
});
