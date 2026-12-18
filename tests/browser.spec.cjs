const { test, expect } = require("@playwright/test");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const C = require("../core.js");
const appUrl = pathToFileURL(path.resolve(__dirname, "../index.html")).href;
// Home → subject → category: the games of a category are listed in the menu.
// Preschool: no categories, and the first tap on a card only says its name.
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
  if (await inPreschool(page)) await card.click();
  await card.click();
}

// The adult area has tabs; the level list is grouped by subject.
async function adultTab(page, tab) {
  await page.locator(`#tab-${tab}`).click();
}
async function levelSelect(page, mode) {
  await adultTab(page, "levels");
  const subject = C.categoryOf(mode).subject;
  const group = page.locator(`[data-subject-levels="${subject}"]`);
  if (!(await group.evaluate((element) => element.open)))
    await group.locator("summary").click();
  return page.locator(`[data-level-for="${mode}"]`);
}
const together = (mode) => Boolean(C.ACTIVITIES.find((x) => x.id === mode)?.together);
// Speech without voices: the app must stay playable with an adult reading aloud.
async function installSpeechMock(page) {
  await page.addInitScript(() => {
    const synth = new EventTarget();
    synth.voices = [];
    synth.spoken = [];
    synth.getVoices = () => synth.voices;
    synth.cancel = () => {};
    synth.speak = (utterance) => {
      synth.spoken.push(utterance.text);
      queueMicrotask(() => {
        utterance.onstart?.();
        utterance.onend?.();
      });
    };
    Object.defineProperty(window, "speechSynthesis", {
      value: synth,
      configurable: true,
    });
  });
}
const question = (page) => page.evaluate(() => window.WieseDebug.question);
const task = (page, letter) =>
  page.locator(`#task-area [data-answer="${letter}"]`);

// Zähl mit Momo: every thing is tapped once before the number cards appear.
async function countAll(page, q) {
  for (let i = 0; i < q.number; i++) await page.locator(`[data-thing="${i}"]`).click();
}
// Zehner-Karton: ten eggs go into the carton before the number cards appear.
async function packEggs(page) {
  for (let i = 0; i < 10; i++) await page.locator(`[data-egg="${i}"]`).click();
  await expect(page.locator("#count-cards")).toBeVisible();
}
async function solve(page) {
  const q = await question(page);
  if (q.mode === "tapcount") await countAll(page, q);
  if (q.ask === "pack" && (await page.locator("#count-cards").isHidden())) await packEggs(page);
  if (q.mode === "order")
    for (const letter of q.answer) await task(page, letter).click();
  else if (q.mode === "sort" || q.ask === "sort")
    for (const value of q.order) await task(page, value).click();
  else if (q.mode === "missing")
    for (const letter of q.answers) await task(page, letter).click();
  else if (q.mode === "abcwords" || q.mode === "story")
    for (const word of q.order) await task(page, word).click();
  else if (q.ask === "pairs")
    for (const word of q.pairs.flat()) await task(page, word).click();
  else if (q.mode === "capital" || q.mode === "fixit")
    for (const index of q.answers) await task(page, index).click();
  else if (together(q.mode)) await page.locator("#echo-done").click();
  else if (q.mode === "dots")
    for (const value of q.order) await task(page, value).click();
  else if (q.mode === "build" || q.start?.tens != null) {
    await lay(page, q.target.tens - q.start.tens, q.target.ones - q.start.ones);
    await page.locator("#build-done").click();
  } else if (q.mode === "lay") {
    // Column by column, never past 9 or below 0, so nothing is bundled.
    for (let i = 0; i < q.places; i++) {
      const diff = (q.target[i] || 0) - q.start[i];
      for (let k = 0; k < Math.abs(diff); k++)
        await page.locator(`[data-lay="${i}"][data-step="${diff > 0 ? 1 : -1}"]`).click();
    }
    await page.locator("#build-done").click();
  } else await task(page, q.answer).click();
  return q;
}
// Adds (or takes away) rods and cubes in the place-value house.
async function lay(page, tens, ones) {
  for (const [place, diff] of [["tens", tens], ["ones", ones]])
    for (let i = 0; i < Math.abs(diff); i++)
      await page
        .locator(`[data-build="${place}"][data-step="${diff > 0 ? 1 : -1}"]`)
        .click();
}
async function wrong(page) {
  const q = await question(page);
  if (together(q.mode)) return page.locator("#echo-retry").click();
  // Gegenteile: two words of different pairs.
  if (q.ask === "pairs") {
    await task(page, q.pairs[0][0]).click();
    return task(page, q.pairs[1][0]).click();
  }
  // The start never equals the target, so checking right away is wrong.
  if (q.mode === "build" || q.mode === "lay" || q.start) return page.locator("#build-done").click();
  if (q.mode === "tapcount" && (await page.locator("#count-cards").isHidden())) await countAll(page, q);
  if (q.ask === "pack" && (await page.locator("#count-cards").isHidden())) await packEggs(page);
  const options =
    q.keys ||
    q.cards ||
    q.taps ||
    q.pictures?.map((x) => x.initial) ||
    q.choices.map((x) => x.word ?? x);
  const avoid =
    q.mode === "order"
      ? [q.answer[0]]
      : ["sort", "abcwords", "story"].includes(q.mode) || q.ask === "sort"
        ? [q.order[0]]
        : q.answers || [q.answer];
  for (const candidate of options.filter((x) => !avoid.includes(x)))
    if (await task(page, candidate).isEnabled())
      return task(page, candidate).click();
  throw new Error("No wrong option left");
}
// Waits for the automatic advance to the next task.
async function nextTask(page, previous) {
  await expect
    .poll(async () => {
      const q = await question(page);
      return q && JSON.stringify(q) !== JSON.stringify(previous);
    })
    .toBe(true);
}

// A fresh start asks for the grade first; grade 2 has every game.
async function chooseGrade(page, grade = 2) {
  await page.locator(`[data-grade="${grade}"]`).click();
  await expect(page.locator("[data-subject]").first()).toBeVisible();
}
// Most tests start like a save from before the grade choice: grade 2 with
// every game, all levels at the first one.
test.beforeEach(async ({ page }) => {
  await installSpeechMock(page);
  await page.goto(appUrl);
  await page.evaluate(() =>
    localStorage.setItem("woerterwiese.v1", JSON.stringify({ version: 2 })),
  );
  await page.reload();
  await expect(page.locator("[data-subject]").first()).toBeVisible();
});

// Lowest school grade of a game (games of grade 3 only show from grade 3 on);
// games only for preschool are opened in preschool.
function firstGrade(mode) {
  const school = Object.keys(C.ACTIVITIES.find((x) => x.id === mode).grades).map(Number).filter((x) => x > 0);
  return school.length ? Math.min(...school) : C.PRESCHOOL;
}
async function seedGrade(page, grade, levels = undefined) {
  await page.evaluate(
    ({ grade, levels }) =>
      localStorage.setItem("woerterwiese.v1", JSON.stringify({ version: 2, settings: { grade }, levels })),
    { grade, levels },
  );
  await page.reload();
  await expect(page.locator("[data-subject]").first()).toBeVisible();
}

for (const activity of C.ACTIVITIES) {
  test(`three-star round with rising difficulty: ${activity.title}`, async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    if (!C.inGrade(activity.id, 2)) await seedGrade(page, firstGrade(activity.id));
    await openGame(page, activity.id);
    for (let i = 0; i < 3; i++) {
      await expect(page.locator("#game-level")).toHaveText(`Stufe ${i + 1}`);
      const q = await solve(page);
      expect(q.level).toBe(i);
      await expect(page.locator("#total-stars")).toHaveText(String(i + 1));
      await expect(page.locator("#feedback")).toHaveClass(/correct/);
      if (i < 2) await nextTask(page, q);
    }
    await expect(page.locator("#result-view")).toBeVisible();
    await expect(page.locator("#result-title")).toHaveText("Super gemacht!");
    await expect(page.locator("#result-stars .earned")).toHaveCount(3);
    await expect(page.locator("#result-description")).toContainText("Stufe 4");
    await page.reload();
    await expect(page.locator("#total-stars")).toHaveText("3");
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("woerterwiese.v1")),
    );
    expect(stored.rounds).toBe(1);
    expect(stored.totalStars).toBe(3);
    expect(stored.levels[activity.id]).toBe(3);
    await showGames(page, activity.id);
    await expect(
      page.locator(`.activity-card[data-activity="${activity.id}"]`),
    ).toContainText("Stufe 4");
    expect(errors).toEqual([]);
  });
}

test("nothing gives the solution away by default", async ({ page }) => {
  // Opens every game with choices through the menu: grade 2 lists most of
  // them, the games that start in grade 3 come from a grade-3 save.
  test.setTimeout(150000);
  const voices = () =>
    page.evaluate(() => {
      window.speechSynthesis.voices = [
        { name: "Deutsch", lang: "de-DE", voiceURI: "de", localService: true },
        { name: "English", lang: "en-GB", voiceURI: "en", localService: true },
      ];
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text;
        }
      };
      speechSynthesis.dispatchEvent(new Event("voiceschanged"));
    });
  const english = C.ENGLISH_GAMES.filter((mode) => !together(mode));
  const modes = ["type", "initial", "blend", "missing", "neighbor", "order", ...C.MATH_GAMES, ...english];
  // Grade 0 would mean "every game", so start without a grade at all.
  let grade = null;
  for (const mode of [...modes.filter((x) => C.inGrade(x, 2)), ...modes.filter((x) => !C.inGrade(x, 2))]) {
    if (grade === null || !C.inGrade(mode, grade)) {
      grade = C.inGrade(mode, 2) ? 2 : C.inGrade(mode, 3) ? 3 : C.PRESCHOOL;
      await seedGrade(page, grade, {});
      await voices();
    }
    await page.locator(".brand").click();
    await openGame(page, mode);
    await expect(page.locator("#adult-cue")).toBeHidden();
    await expect(page.locator("#game-view select, #game-view input")).toHaveCount(0);
    if (["missing", "neighbor", "order"].includes(mode))
      await expect(page.locator("#abc-help")).toBeHidden();
    await expect(page.locator(".mini-tip")).toHaveCount(0);
    if (C.MATH_GAMES.includes(mode)) {
      await expect(page.locator("#math-help")).toBeHidden();
      await expect(page.locator(".place-count").first()).toBeHidden();
      const q = await question(page);
      // The number to find is nowhere on screen except on its answer card.
      if (mode === "bundle") await expect(page.locator(".rod-label").first()).toBeHidden();
      if (["line", "chart", "steps", "adjacent", "calc", "units", "double", "packets"].includes(mode)) {
        const shown = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "#task-area :is(.number-tile, .hundred-cell, .equation, .line-label:not(.help-label))",
            ),
          ]
            .filter((element) => !element.closest(".math-help"))
            .flatMap((element) => element.textContent.match(/\d+/g) || []),
        );
        expect(shown).not.toContain(q.answer);
      }
      if (mode === "line") await expect(page.locator(".help-label").first()).toBeHidden();
      if (mode === "steps") await expect(page.locator(".step-arrow").first()).toBeHidden();
      if (mode === "graph") await expect(page.locator(".bar-value").first()).toBeHidden();
    }
    // English: the written words under the pictures appear only as help.
    if (english.includes(mode)) {
      await expect(page.locator(".choice-caption").first()).toBeHidden();
      if (mode === "enpattern") await expect(page.locator("[data-reveal]")).toHaveText("?");
    }
    if (mode === "blend") {
      // Only dots show the sounds; picture captions stay hidden.
      await expect(page.locator(".sound-dots")).toHaveText("");
      await expect(page.locator(".choice-caption").first()).toBeHidden();
    }
  }
});

test("a mistake brings stepped help, no star, and a similar task on the same level", async ({
  page,
}) => {
  await openGame(page, "neighbor");
  await wrong(page);
  await expect(page.locator("#feedback")).toHaveClass(/try-again/);
  await expect(page.locator("#abc-help")).toBeHidden();
  await wrong(page);
  await expect(page.locator("#abc-help")).toBeVisible();
  const q = await solve(page);
  await expect(page.locator("#feedback")).toContainText("noch einmal");
  await expect(page.locator("#total-stars")).toHaveText("0");
  await expect(page.locator("#game-stars .earned")).toHaveCount(0);
  await nextTask(page, q);
  const similar = await question(page);
  expect(similar.level).toBe(0);
  expect(similar.mode).toBe("neighbor");
  // A second task with mistakes cannot go below the easiest level.
  await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("1");
});

test("two tasks with mistakes in a row make the next one easier", async ({
  page,
}) => {
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("woerterwiese.v1") || "null");
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({ ...(raw || {}), version: 2, levels: { missing: 4 } }),
    );
  });
  await page.reload();
  await openGame(page, "missing");
  await expect(page.locator("#game-level")).toHaveText("Stufe 5");
  for (let i = 0; i < 2; i++) {
    await wrong(page);
    const q = await solve(page);
    await nextTask(page, q);
  }
  await expect(page.locator("#game-level")).toHaveText("Stufe 4");
});

test("rounds end after six tasks even without three stars", async ({ page }) => {
  // Six tasks with the success pause (word + sound) take longer than the default.
  test.setTimeout(60000);
  await openGame(page, "initial");
  for (let i = 0; i < 6; i++) {
    await wrong(page);
    const q = await solve(page);
    if (i < 5) await nextTask(page, q);
  }
  await expect(page.locator("#result-view")).toBeVisible();
  await expect(page.locator("#result-title")).toHaveText("Gut geübt!");
  await expect(page.locator("#result-stars .earned")).toHaveCount(0);
});

test("typing: physical keys, gentle retries, highlighted key after three misses, no double reward", async ({
  page,
}) => {
  await openGame(page, "type");
  const q = await question(page);
  expect(q.mode).toBe("type");
  const others = q.keys.filter((x) => x !== q.answer);
  for (const letter of others.slice(0, 3))
    await page.keyboard.press(letter.toLowerCase());
  await expect(page.locator("#feedback")).toHaveClass(/try-again/);
  await expect(task(page, others[0])).toBeDisabled();
  await expect(task(page, q.answer)).toHaveClass(/hint/);
  await page.keyboard.press(q.answer.toLowerCase());
  await page.keyboard.press(q.answer.toLowerCase());
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect(page.locator("#total-stars")).toHaveText("0");
  await nextTask(page, q);
  await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("1");
});

test("adults can override levels, show lowercase and reset everything", async ({
  page,
}) => {
  await page.locator("#parents-button").click();
  await (await levelSelect(page, "order")).selectOption("6");
  await adultTab(page, "speech");
  await page.locator("#lowercase").check();
  await page.locator("#speech-rate").selectOption("0.65");
  await page.locator("#auto-speak").uncheck();
  await page.locator("#close-settings").click();
  await openGame(page, "order");
  await expect(page.locator("#game-level")).toHaveText("Stufe 7");
  const q = await question(page);
  expect(q.reverse).toBe(true);
  await expect(task(page, q.answer[0])).toHaveText(q.answer[0].toLowerCase());
  await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("1");
  await page.reload();
  await page.locator("#parents-button").click();
  // The dialog always opens on the overview.
  await expect(page.locator("#panel-overview")).toBeVisible();
  await expect(page.locator("#panel-speech")).toBeHidden();
  await adultTab(page, "speech");
  await expect(page.locator("#lowercase")).toBeChecked();
  await expect(page.locator("#speech-rate")).toHaveValue("0.65");
  await expect(page.locator("#auto-speak")).not.toBeChecked();
  await expect(await levelSelect(page, "order")).toHaveValue("7");
  await adultTab(page, "data");
  // A short Impressum: private, non-commercial, data only in this browser.
  await expect(page.locator("#imprint")).toContainText("F. Fischer");
  await expect(page.locator("#imprint")).toContainText("lokal im Browser");
  await expect(page.locator("#imprint a")).toHaveAttribute("href", "https://github.com/SiENcE/momo/issues/new");
  await page.locator("#reset-progress").click();
  await page.locator("#cancel-reset").click();
  await expect(page.locator("#total-stars")).toHaveText("1");
  await page.locator("#reset-progress").click();
  await page.locator("#confirm-reset").click();
  await expect(page.locator("#total-stars")).toHaveText("0");
  await expect(page.locator("#settings-dialog")).not.toBeVisible();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("woerterwiese.v1")),
  );
  expect(stored.levels.order).toBe(0);
  expect(stored.settings.lowercase).toBe(true);
  // A fresh start: Momo asks for the grade again.
  expect(stored.settings.grade).toBe(0);
  await expect(page.locator("#home-grid-title")).toHaveText("In welche Klasse gehst du?");
  await expect(page.locator("[data-grade]")).toHaveCount(C.availableGrades().length);
});

test("parents see a continuous report of progress, strengths and weaknesses", async ({
  page,
}) => {
  await openGame(page, "neighbor");
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("ist es nicht");
  let q = await solve(page);
  await nextTask(page, q);
  q = await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("1");
  await page.locator("#leave-game").click();
  await page.locator("#parents-button").click();
  await page.locator("#open-report").click();
  await expect(page.locator("#report-view")).toBeVisible();
  await expect(page.locator(".stat-value").first()).toHaveText("2");
  await expect(page.locator(".stat-value").nth(1)).toHaveText("50 %");
  await expect(page.locator(".chart-column")).toHaveCount(14);
  await expect(page.locator(".report-notice")).toBeVisible();
  const row = page.locator(".game-table tbody tr", { hasText: "ABC-Nachbarn" });
  await expect(row.locator("td").nth(4)).toHaveText("2");
  await expect(row.locator("td").nth(5)).toHaveText("heute");
  await page.locator(".chart-column").last().focus();
  await expect(page.locator(".chart-tooltip")).toContainText("2 Aufgaben");
  await page.locator(".chart-table summary").click();
  await expect(page.locator(".chart-table tbody tr")).toHaveCount(14);
  // Kids never land here by accident: no nav entry, and reset clears it.
  await expect(page.locator('.nav-button[data-view="report"]')).toHaveCount(0);
  await page.locator("#parents-button").click();
  await adultTab(page, "data");
  await page.locator("#reset-progress").click();
  await page.locator("#confirm-reset").click();
  await page.locator("#parents-button").click();
  await page.locator("#open-report").click();
  await expect(page.locator(".stat-value").first()).toHaveText("0");
});

test("without a voice, a collapsed reading aid for adults appears", async ({
  page,
}) => {
  await openGame(page, "type");
  await expect(page.locator("#speech-notice")).toBeVisible();
  await expect(page.locator("#adult-cue")).toBeVisible();
  await expect(page.locator("#adult-cue")).not.toHaveAttribute("open");
  await page.evaluate(() => {
    speechSynthesis.voices = [
      { name: "Deutsch Test", lang: "de-DE", voiceURI: "test", localService: true },
    ];
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
    speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
  await expect(page.locator("#speech-notice")).toBeHidden();
  await expect(page.locator("#adult-cue")).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => speechSynthesis.spoken.length))
    .toBe(1);
  // The sound itself comes from a file and plays with or without a voice.
  await expect
    .poll(() => page.evaluate(() => window.WieseDebug.played.length))
    .toBeGreaterThanOrEqual(1);
});

test("blocked and malformed storage do not prevent playing", async ({
  page,
}) => {
  await page.evaluate(() =>
    localStorage.setItem("woerterwiese.v1", "not json"),
  );
  await page.reload();
  await expect(page.locator("#total-stars")).toHaveText("0");
  await chooseGrade(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await page.locator("#start-button").click();
  const q = await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("1");
  await expect(page.locator("#storage-warning")).toBeVisible();
  await nextTask(page, q);
  await solve(page);
  await expect(page.locator("#total-stars")).toHaveText("2");
});

test("version 1 progress is kept", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({ version: 1, stars: 27, rounds: 5, settings: {} }),
    ),
  );
  await page.reload();
  await expect(page.locator("#total-stars")).toHaveText("27");
  await page.locator('.nav-button[data-view="garden"]').click();
  await expect(page.locator(".garden-decor")).toHaveCount(2);
  await expect(page.locator('.bed:not([data-state="locked"])')).toHaveCount(4);
});

test("multiple tabs keep all earned stars and a reset wins", async ({
  context,
  page,
}) => {
  const second = await context.newPage();
  await installSpeechMock(second);
  await second.goto(appUrl);
  await page.locator("#start-button").click();
  await second.locator("#start-button").click();
  await Promise.all([solve(page), solve(second)]);
  await expect(page.locator("#total-stars")).toHaveText("2");
  await expect(second.locator("#total-stars")).toHaveText("2");
  await page.locator("#leave-game").click();
  await page.locator("#parents-button").click();
  await adultTab(page, "data");
  await page.locator("#reset-progress").click();
  await page.locator("#confirm-reset").click();
  await second.locator("#leave-game").click();
  await second.locator("#parents-button").click();
  await adultTab(second, "speech");
  await second.locator("#lowercase").check();
  await expect(second.locator("#total-stars")).toHaveText("0");
  await page.reload();
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("five minutes of active play offer a break without losing stars", async ({
  page,
}) => {
  await page.clock.install();
  await page.reload();
  await page.locator("#start-button").click();
  await solve(page);
  await page.clock.runFor(301000);
  await expect(page.locator("#pause-banner")).toBeVisible();
  await page.locator("#take-break").click();
  await expect(page.locator("#home-view")).toBeVisible();
  await expect(page.locator("#total-stars")).toHaveText("1");
});

test("home, garden and every game fit the viewport without horizontal scrolling", async ({
  page,
}, testInfo) => {
  // Every game is opened through the menu and photographed: this takes a while.
  test.setTimeout(240000);
  const noOverflow = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    ).toBe(false);
  await noOverflow();
  await page.screenshot({
    path: `test-results/home-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.evaluate(() =>
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({
        version: 2,
        // The levels are among the widest ones; the grade follows the game.
        settings: { grade: 4 },
        levels: {
          column: 7,
          units: 7,
          spell: 7,
          wordtype: 7,
          tense: 5,
          type: 9,
          order: 8,
          neighbor: 7,
          missing: 7,
          initial: 6,
          memory: 6,
          echo: 6,
          movement: 5,
          bundle: 5,
          place: 8,
          build: 6,
          line: 6,
          chart: 5,
          steps: 10,
          compare: 9,
          sort: 6,
          adjacent: 6,
          calc: 12,
          graph: 6,
          count: 4,
          more: 6,
          venn: 5,
          cross: 7,
          times: 12,
          money: 6,
          clock: 6,
          syllables: 5,
          extend: 5,
          enwords: 6,
          enmissing: 5,
          enpattern: 6,
          encolors: 8,
          ennumbers: 3,
          ensimon: 6,
          ensay: 5,
          blitz: 17,
          complete: 4,
          double: 5,
          family: 4,
          mix: 5,
        },
      }),
    ),
  );
  await page.reload();
  const levels = await page.evaluate(() => JSON.parse(localStorage.getItem("woerterwiese.v1")).levels);
  let grade = 4;
  for (const activity of C.ACTIVITIES) {
    // Easy games are hidden in grade 4: switch to the grade of the level.
    const wanted = C.levelGrade(activity.id, levels[activity.id] ?? 0);
    if (!C.inGrade(activity.id, grade)) {
      grade = wanted;
      await seedGrade(page, grade, levels);
    }
    await openGame(page, activity.id);
    await noOverflow();
    await page.screenshot({
      path: `test-results/${activity.id}-${testInfo.project.name}.png`,
    });
    await page.locator("#leave-game").click();
  }
  // The preschool games came last; the school subjects are listed for grade 4.
  await seedGrade(page, 4, levels);
  for (const subject of C.subjectsFor(4)) {
    await page.locator(".brand").click();
    await page.locator(`[data-subject="${subject.id}"]`).click();
    await noOverflow();
  }
  await page.screenshot({
    path: `test-results/menu-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.locator('.nav-button[data-view="garden"]').click();
  await noOverflow();
  await page.screenshot({
    path: `test-results/garden-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("first start asks for the grade; it sets the entry point and the games shown", async ({
  page,
}) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("#home-grid-title")).toHaveText("In welche Klasse gehst du?");
  await expect(page.locator("#home-momo-says")).toContainText("In welche Klasse");
  await expect(page.locator("#start-button")).toBeHidden();
  await expect(page.locator("#grade-note")).toBeVisible();
  await expect(page.locator("[data-subject]")).toHaveCount(0);
  // Only grades with games are offered to the child.
  await expect(page.locator("[data-grade]")).toHaveCount(C.availableGrades().length);
  await chooseGrade(page, 1);
  await expect(page.locator("#home-grid-title")).toContainText("1. Klasse");
  await expect(page.locator("#start-button")).toBeVisible();
  await expect(page.locator("#grade-note")).toBeHidden();
  await page.locator('[data-subject="mathe"]').click();
  await expect(page.locator("[data-category]")).toHaveCount(C.categoriesFor("mathe", 1).length);
  await expect(page.locator('[data-category="times"]')).toHaveCount(0);
  await page.locator('[data-category="tens"]').click();
  await expect(page.locator("#menu-grid .activity-card")).toHaveCount(
    C.categoriesFor("mathe", 1).find((x) => x.id === "tens").games.length,
  );
  await expect(page.locator('.activity-card[data-activity="place"]')).toHaveCount(0);
  await expect(page.locator('.activity-card[data-activity="bundle"]')).toContainText("Stufe 1");
  // Adults see the grade, can't pick one without games, and see every level
  // with its grade: the child may climb beyond its own grade.
  await page.locator("#parents-button").click();
  await expect(page.locator("#grade-select")).toHaveValue("1");
  await expect(page.locator("#grade-select option")).toHaveCount(C.GRADES.length);
  const bundle = await levelSelect(page, "bundle");
  await expect(bundle.locator("option")).toHaveCount(C.maxLevel("bundle") + 1);
  await expect(bundle.locator("option").last()).toContainText("(Kl. 2)");
  await expect(page.locator('[data-level-for="times"]')).toHaveCount(0);
  await adultTab(page, "overview");
  await page.locator("#grade-select").selectOption("2");
  await expect(page.locator("#grade-status")).toContainText("2. Klasse");
  await page.locator("#close-settings").click();
  // The open category now lists the games of grade 2, starting at its levels.
  await expect(page.locator("#menu-grid .activity-card")).toHaveCount(
    C.categoriesFor("mathe", 2).find((x) => x.id === "tens").games.length,
  );
  await expect(page.locator('.activity-card[data-activity="bundle"]')).toContainText(
    `Stufe ${C.gradeStart("bundle", 2) + 1}`,
  );
  await page.reload();
  await expect(page.locator("#home-grid-title")).toContainText("2. Klasse");
});

test("a first grader climbs past grade 1 and opens the games of grade 2", async ({
  page,
}) => {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await chooseGrade(page, 1);
  await openGame(page, "bundle");
  for (let i = 0; i < 3; i++) {
    const q = await solve(page);
    await expect(page.locator("#total-stars")).toHaveText(String(i + 1));
    if (i < 2) await nextTask(page, q);
  }
  await expect(page.locator("#result-view")).toBeVisible();
  // No cap: the game went on into the levels of grade 2.
  await expect(page.locator("#result-description")).toContainText("Stufe 4");
  await expect(page.locator("#unlocked-rewards")).toContainText("Zahlenhaus");
  await page.locator("#other-game").click();
  await expect(page.locator("#menu-title")).toHaveText("Zehner und Einer");
  await expect(page.locator('.activity-card[data-activity="place"]')).toBeVisible();
  // The child's grade stays the same.
  await page.locator(".brand").click();
  await expect(page.locator("#home-grid-title")).toContainText("1. Klasse");
});

test("laying big numbers: ten dots are bundled, an empty column is unbundled", async ({
  page,
}) => {
  await openGame(page, "lay");
  const ones = (step) => page.locator(`[data-lay="0"][data-step="${step}"]`);
  const dots = (place) => page.locator(`#lay-dots-${place} .pt-dot`);
  await expect(ones(-1)).toBeDisabled();
  for (let i = 0; i < 10; i++) await ones(1).click();
  // The tenth dot makes one ten.
  await expect(dots(0)).toHaveCount(0);
  await expect(dots(1)).toHaveCount(1);
  await expect(page.locator("#lay-note")).toHaveText("10 Einer → 1 Zehner. Momo bündelt!");
  await ones(-1).click();
  await expect(dots(1)).toHaveCount(0);
  await expect(dots(0)).toHaveCount(9);
  await expect(page.locator("#lay-note")).toContainText("1 Zehner → 10 Einer");
  // The top column cannot bundle further: no column left.
  for (let i = 0; i < 9; i++) await page.locator('[data-lay="2"][data-step="1"]').click();
  await expect(page.locator('[data-lay="2"][data-step="1"]')).toBeDisabled();
  // A wrong number is not taken, the help shows the digits.
  await page.locator("#build-done").click();
  await page.locator("#build-done").click();
  await expect(page.locator("#lay-digit-0")).toBeVisible();
  await expect(page.locator("#lay-digit-2")).toHaveText("9");
});

test("menu: subject, then category, then game – and back the same way", async ({
  page,
}) => {
  await expect(page.locator("[data-subject]")).toHaveCount(C.subjectsFor(2).length);
  await page.locator('[data-subject="mathe"]').click();
  await expect(page.locator("#menu-title")).toHaveText("Mathe");
  await expect(page.locator("#menu-title")).toBeFocused();
  await page.locator('[data-category="tens"]').click();
  await expect(page.locator("#menu-title")).toHaveText("Zehner und Einer");
  await expect(page.locator("#menu-grid .activity-card")).toHaveCount(
    C.categoriesFor("mathe", 2).find((x) => x.id === "tens").games.length,
  );
  await page.locator('.activity-card[data-activity="place"]').click();
  await expect(page.locator("#game-title")).toHaveText("Zahlenhaus");
  // Leaving a game goes back to its category, not to the start.
  await page.locator("#leave-game").click();
  await expect(page.locator("#menu-title")).toHaveText("Zehner und Einer");
  await page.locator("#menu-back").click();
  await expect(page.locator("#menu-title")).toHaveText("Mathe");
  await page.locator("#menu-back").click();
  await expect(page.locator("#home-view")).toBeVisible();
  await page.locator('[data-subject="deutsch"]').click();
  await expect(page.locator("[data-category]")).toHaveCount(
    C.CATEGORIES.filter((x) => x.subject === "deutsch").length,
  );
  await page.locator('[data-category="hearing"]').click();
  await expect(page.locator("#menu-grid .activity-card")).toHaveCount(3);
});

test("math: a wrong number is named, help comes in steps, swapped digits are counted", async ({
  page,
}) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({ version: 2, levels: { place: 4 } }),
    ),
  );
  await page.reload();
  await openGame(page, "place");
  const q = await question(page);
  expect(q.kind).toBe("swapped");
  await task(page, q.swap).click();
  await expect(page.locator("#feedback")).toContainText(`${q.swap} passt nicht`);
  await expect(page.locator("#feedback")).toContainText("Einer zuerst");
  await expect(page.locator("#math-help")).toBeHidden();
  await wrong(page);
  await expect(page.locator("#math-help .blocks")).toBeVisible();
  await expect(page.locator("#math-help .rod")).toHaveCount(q.tens);
  await solve(page);
  await expect(page.locator("#feedback")).toContainText(
    `${q.number} = ${q.tens} Zehner und ${q.ones} Einer`,
  );
  await expect(page.locator("#total-stars")).toHaveText("0");
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("woerterwiese.v1")).stats.math.swaps,
      ),
    )
    .toBe(1);
});

test("math: lay a number with rods and cubes, with stepped help", async ({
  page,
}) => {
  await openGame(page, "build");
  const q = await question(page);
  await expect(page.locator(".number-target")).toHaveText(q.answer);
  await expect(page.locator('[data-build="tens"][data-step="-1"]')).toBeDisabled();
  await lay(page, 1, 0);
  await expect(page.locator("#built-tens .rod")).toHaveCount(1);
  await page.locator("#build-done").click();
  await expect(page.locator("#feedback")).toContainText("Stimmen die Zehner");
  await expect(page.locator(".place-count").first()).toBeHidden();
  await page.locator("#build-done").click();
  // Second miss: the counts appear and Momo says which place is off.
  await expect(page.locator("#count-tens")).toBeVisible();
  await expect(page.locator("#feedback")).toContainText(
    q.target.tens > 1 ? "Bei den Zehnern sind es noch zu wenige" : "Bei den Einern",
  );
  await lay(page, q.target.tens - 1, q.target.ones);
  await page.locator("#build-done").click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect(page.locator("#feedback")).toContainText(`${q.number} =`);
  await expect(page.locator("#total-stars")).toHaveText("0");
});

// Second mistake: each new math game shows its own visible help.
const MATH_HELP = {
  line: [0, ".number-line.helping"],
  chart: [0, "#math-help .hundred-chart"],
  steps: [0, ".step-arrow"],
  compare: [4, ".compare-help"],
  sort: [0, ".order-cards.marked"],
  adjacent: [0, "#math-help .number-line"],
  calc: [0, "#math-help .blocks"],
  graph: [0, ".box-n:not([hidden])"],
  count: [1, ".frames.helping"],
  more: [5, ".set-item.extra"],
  venn: [2, ".zone-a .zone-caption"],
  cross: [0, "#math-help .number-line"],
  times: [2, "#math-help .dot-field"],
  money: [0, ".money-help"],
  clock: [0, ".clock-legend"],
  column: [1, ".col-carry"],
  units: [3, "#math-help"],
  // Mental arithmetic (Kopfrechnen).
  blitz: [0, "#math-help .calc-field"],
  "blitz@16": [16, "#math-help"],
  "blitz@17": [17, ".compare-help"],
  complete: [0, "#math-help .calc-field"],
  double: [0, "#math-help .mirror-field"],
  family: [0, "#math-help"],
  "family@3": [3, "#math-help .calc-field"],
  // Grade 3: steps over the next ten, tens and ones apart, Rechen-Mix.
  "complete@7": [7, "#math-help"],
  "double@8": [8, "#math-help"],
  mix: [0, "#math-help"],
  "mix@3": [3, "#math-help"],
  // Levels of grades 3 and 4 in the older games.
  "times@12": [12, "#math-help p"],
  "times@8": [8, "#math-help .dot-field"],
  "calc@9": [9, "#math-help .ten-frame"],
  "compare@7": [7, ".compare-help .place-chip"],
  "steps@10": [10, ".step-arrow"],
};
for (const [key, [level, help]] of Object.entries(MATH_HELP))
  test(`math help in steps and the answer shown in its gap: ${key}`, async ({ page }) => {
    const mode = key.split("@")[0];
    await seedGrade(page, C.levelGrade(mode, level), { [mode]: level });
    await openGame(page, mode);
    await wrong(page);
    await expect(page.locator("#feedback")).toContainText(
      { sort: "noch nicht dran", venn: "passt es nicht hin" }[mode] || "passt nicht",
    );
    await expect(page.locator(help).first()).toBeHidden();
    await wrong(page);
    await expect(page.locator(help).first()).toBeVisible();
    const q = await solve(page);
    await expect(page.locator("#feedback")).toHaveClass(/correct/);
    await expect(page.locator("#feedback")).toContainText(q.explain.text);
    // Big numbers show grouped (222 000).
    const shown = /^\d+$/.test(q.answer) ? C.formatNumber(Number(q.answer)) : q.answer;
    if (await page.locator("#task-area [data-reveal]").count())
      await expect(page.locator("#task-area [data-reveal]")).toHaveText(shown);
    if (mode === "column")
      await expect(page.locator("#task-area .col-result.found")).toHaveCount(q.width);
    await expect(page.locator("#total-stars")).toHaveText("0");
  });

// German games of grades 2 to 4: the wrong pick is named, help comes after
// the mistake, and spelling choices never reach the voice.
test("spelling detective: the rule after a mistake, letters only shown", async ({ page }) => {
  await seedGrade(page, 3, { spell: 4 });
  await openGame(page, "spell");
  const q = await question(page);
  expect(q.rule).toBe("ae");
  await expect(page.locator("#spell-help")).toBeHidden();
  await expect(page.locator(".merk-gap")).toHaveText("?");
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("passt nicht");
  await expect(page.locator("#spell-help")).toBeVisible();
  await expect(page.locator("#spell-help")).toContainText(q.related ? q.related : "Kein verwandtes Wort");
  await solve(page);
  await expect(page.locator(".merk-gap")).toHaveText(q.answer);
  await expect(page.locator("#feedback")).toContainText(q.word);
  const spoken = await page.evaluate(() => speechSynthesis.spoken);
  // No spoken word is one of the letter groups on the cards.
  const tokens = spoken.flatMap((text) => text.split(/[\s.,!?:;„“–]+/));
  for (const choice of q.choices) expect(tokens).not.toContain(choice);
});

test("word types: the word shows in capitals, then in its real spelling", async ({ page }) => {
  await seedGrade(page, 3, { wordtype: 4 });
  await openGame(page, "wordtype");
  const q = await question(page);
  expect(q.sentence).toBe(true);
  await expect(page.locator(".type-word")).toHaveText(q.word.toUpperCase());
  await expect(page.locator(".type-sentence")).toContainText(q.before.trim());
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("Mach die Probe");
  await wrong(page);
  await expect(page.locator("#type-help")).toBeVisible();
  await solve(page);
  await expect(page.locator(".type-word")).toHaveText(q.word);
  await expect(page.locator("#feedback")).toContainText(q.answer);
});

test("tenses: past forms with an example as help, tense names on the cards", async ({ page }) => {
  await seedGrade(page, 3, { tense: 1 });
  await openGame(page, "tense");
  let q = await question(page);
  expect(q.kind).toBe("past");
  await expect(page.locator(".tense-present")).toHaveText(q.present);
  await wrong(page);
  await expect(page.locator("#tense-help")).toBeHidden();
  await wrong(page);
  await expect(page.locator("#tense-help")).toBeVisible();
  await solve(page);
  await expect(page.locator(".merk-gap")).toHaveText(q.answer);
  // Saving is async: wait until it is done before the save is replaced.
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await seedGrade(page, 4, { tense: 5 });
  await openGame(page, "tense");
  q = await question(page);
  expect(q.kind).toBe("name");
  await expect(page.locator(`[data-answer="${q.answer}"]`)).toHaveText(q.labels[q.answer]);
  await solve(page);
  await expect(page.locator("#feedback")).toContainText(q.labels[q.answer]);
});

test("grade 3 shows the new games of grade 3, grade 2 opens them early", async ({ page }) => {
  await seedGrade(page, 2);
  await showGames(page, "column");
  await expect(page.locator('.activity-card[data-activity="column"]')).toHaveCount(0);
  // A game of another category does not open it.
  await seedGrade(page, 2, { adjacent: C.gradeStart("adjacent", 3) });
  await showGames(page, "column");
  await expect(page.locator('.activity-card[data-activity="column"]')).toHaveCount(0);
  await seedGrade(page, 2, { calc: C.gradeStart("calc", 3) });
  await showGames(page, "column");
  await expect(page.locator('.activity-card[data-activity="column"]')).toBeVisible();
  await seedGrade(page, 3);
  await page.locator('[data-subject="deutsch"]').click();
  await expect(page.locator('[data-category="grammar"]')).toBeVisible();
  await page.locator('[data-category="grammar"]').click();
  await expect(page.locator('.activity-card[data-activity="tense"]')).toBeVisible();
  // Too easy for grade 3: Blitzrechnen and the sound games are gone; English
  // (only grade 1–2 levels) stays for beginners.
  await page.locator(".brand").click();
  await page.locator('[data-subject="mathe"]').click();
  await page.locator('[data-category="mental"]').click();
  await expect(page.locator('.activity-card[data-activity="complete"]')).toBeVisible();
  await expect(page.locator('.activity-card[data-activity="blitz"]')).toHaveCount(0);
  await page.locator(".brand").click();
  await page.locator('[data-subject="deutsch"]').click();
  await expect(page.locator('[data-category="hearing"]')).toHaveCount(0);
  await page.locator(".brand").click();
  await expect(page.locator('[data-subject="englisch"]')).toBeVisible();
});

test("the play button opens the game it names and offers another one afterwards", async ({ page }) => {
  const named = await page.locator("#start-button").getAttribute("data-activity");
  const title = C.ACTIVITIES.find((x) => x.id === named).title;
  await expect(page.locator("#start-button")).toContainText(title);
  // Re-rendering the home screen keeps the offer.
  await page.locator('.nav-button[data-view="garden"]').click();
  await page.locator("#leave-garden").click();
  await expect(page.locator("#start-button")).toHaveAttribute("data-activity", named);
  await page.locator("#start-button").click();
  await expect(page.locator("#game-title")).toHaveText(title);
  expect((await question(page)).mode).toBe(named);
  await page.locator("#leave-game").click();
  await page.locator(".brand").click();
  await expect(page.locator("#start-button")).not.toHaveAttribute("data-activity", named);
});

test("dot pictures: results in order draw the shape, help is about the current task", async ({ page }) => {
  await seedGrade(page, 2, { dots: 1 });
  await openGame(page, "dots");
  const q = await question(page);
  const spare = q.choices.find((x) => !q.order.includes(x));
  // A dot of a later task is not right yet either.
  await task(page, q.order[1]).click();
  await expect(page.locator("#feedback")).toHaveClass(/try-again/);
  await expect(page.locator("#math-help")).toBeHidden();
  await task(page, spare).click();
  await expect(page.locator("#math-help")).toBeVisible();
  await expect(page.locator("#math-help")).toHaveText(q.tasks[0].help.text);
  await task(page, q.order[0]).click();
  await expect(page.locator(".dot-task.done")).toHaveCount(1);
  await expect(page.locator(".dot-task.current")).toHaveAttribute("data-task", "1");
  await expect(page.locator(".dot-line")).toHaveCount(0);
  await expect(page.locator("#math-help")).toBeHidden();
  // The question itself stays the same until the picture is finished.
  expect(await question(page)).toEqual(q);
  await task(page, q.order[1]).click();
  await expect(page.locator(".dot-line")).toHaveCount(1);
  for (const value of q.order.slice(2)) await task(page, value).click();
  await expect(page.locator(".dot-board")).toHaveClass(/finished/);
  await expect(page.locator(".dot-line")).toHaveCount(5);
  await expect(page.locator("#feedback")).toContainText(q.name);
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("bead frame: rows and beads are pushed like tens and ones", async ({ page }) => {
  const set = C.LEVELS.abacus.findIndex((x) => x.asks.join() === "set");
  await seedGrade(page, 2, { abacus: set });
  await openGame(page, "abacus");
  const q = await question(page);
  expect(q.ask).toBe("set");
  await expect(page.locator("#abacus-frame .bead")).toHaveCount(100);
  await expect(page.locator('[data-build="tens"][data-step="-1"]')).toBeDisabled();
  await lay(page, q.target.tens + (q.target.tens < 9 ? 1 : -1), q.target.ones);
  await page.locator("#build-done").click();
  await expect(page.locator("#feedback")).toHaveClass(/try-again/);
  await page.locator("#build-done").click();
  await expect(page.locator("#count-tens")).toBeVisible();
  await expect(page.locator("#feedback")).toContainText("vollen Reihen");
  await lay(page, q.target.tens < 9 ? -1 : 1, 0);
  await page.locator("#build-done").click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect(page.locator("#feedback")).toContainText("volle Reihe");
});

test("packets: the fitting task fills the gap of the packet", async ({ page }) => {
  const fit = C.LEVELS.packets.findIndex((x) => x.asks.join() === "fit");
  await seedGrade(page, 2, { packets: fit });
  await openGame(page, "packets");
  const q = await question(page);
  await expect(page.locator(".packet-row")).toHaveCount(4);
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("passt nicht");
  await solve(page);
  await expect(page.locator(".packet [data-reveal]")).toHaveText(q.answer);
});

test("plurals: a wrong form is named, the change is marked after solving", async ({ page }) => {
  const umlaut = C.LEVELS.plural.findIndex((x) => x.umlaut);
  await seedGrade(page, 2, { plural: umlaut });
  await openGame(page, "plural");
  const q = await question(page);
  expect(q.ask).toBe("plural");
  // The plural to find is nowhere on screen except on its card.
  await expect(page.locator(".noun-row")).not.toContainText(q.answer);
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("passt nicht");
  await expect(page.locator("#feedback")).toContainText("Sprich es laut");
  await solve(page);
  await expect(page.locator(".noun-row [data-reveal]")).toHaveText(q.answer);
  // Hand – Hände: the umlaut and the ending are marked.
  expect(await page.locator(".noun-row .word-change").count()).toBeGreaterThanOrEqual(1);
});

test("articles: groups as on the workbook page, rules after the second mistake", async ({ page }) => {
  const group = C.LEVELS.article.findIndex((x) => x.asks.join() === "group");
  await seedGrade(page, 2, { article: group });
  await openGame(page, "article");
  const q = await question(page);
  expect(q.ask).toBe("group");
  await expect(page.locator("#task-area [data-answer]")).toHaveCount(4);
  await wrong(page);
  await expect(page.locator("#feedback")).toContainText("passt nicht");
  await expect(page.locator("#noun-help")).toBeHidden();
  await wrong(page);
  await expect(page.locator("#noun-help")).toBeVisible();
  await expect(page.locator("#noun-help")).toContainText("Pflanzen wachsen");
  await solve(page);
  await expect(page.locator("#feedback")).toContainText(q.word);
});

test("a garden surprise opens after enough stars of the day and shows on the result screen", async ({ page }) => {
  await page.evaluate((at) => {
    const pad = (n) => String(n).padStart(2, "0");
    const d = new Date();
    const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    localStorage.setItem(
      "woerterwiese.v1",
      JSON.stringify({ version: 2, stars: at, totalStars: at, stats: { days: { [today]: { tasks: 3, ok: 3, ms: 0 } } } }),
    );
  }, C.DISCOVERIES[0].at - 1);
  await page.reload();
  await openGame(page, "count");
  for (let i = 0; i < 3; i++) {
    const q = await solve(page);
    if (i < 2) await nextTask(page, q);
  }
  await expect(page.locator("#result-view")).toBeVisible();
  await expect(page.locator("#unlocked-rewards")).toContainText(`im Garten: ${C.DISCOVERIES[0].name}`);
  // Only one surprise a day, however much the child plays.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("woerterwiese.v1")));
  expect(saved.discover.stage).toBe(1);
});

test("ABC words: cards go to their places, help marks the deciding letters", async ({ page }) => {
  await seedGrade(page, 2, { abcwords: 3 });
  await openGame(page, "abcwords");
  const q = await question(page);
  await expect(page.locator("#abc-help")).toBeHidden();
  await expect(page.locator(".abc-mark")).toHaveCount(0);
  await task(page, q.order[1]).click();
  await expect(page.locator("#feedback")).toContainText(`${q.order[1]} kommt noch nicht dran.`);
  await expect(page.locator("#abc-help")).toBeHidden();
  await task(page, q.order[2]).click();
  await expect(page.locator("#abc-help")).toBeVisible();
  await expect(page.locator(".word-card .abc-mark")).toHaveCount(q.order.length);
  await task(page, q.order[1]).click();
  await expect(task(page, q.order[0])).toHaveClass(/hint/);
  // The glowing card moves, so it is clicked without waiting for it to rest.
  for (const word of q.order) await task(page, word).click({ force: true });
  await expect(page.locator(".word-slot.filled")).toContainText(q.order);
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect(page.locator("#feedback")).toContainText("darum zählt der zweite");
  await expect(page.locator("#total-stars")).toHaveText("0");
});

test("Groß oder klein: a tap gives the capital, a wrong word is named, help comes in steps", async ({ page }) => {
  await seedGrade(page, 2, { capital: 1 });
  await openGame(page, "capital");
  const q = await question(page);
  await expect(page.locator("#capital-help")).toBeHidden();
  for (const index of q.taps)
    await expect(task(page, index)).toHaveText(q.tokens[index].word.toLowerCase());
  const lower = q.taps.filter((x) => !q.answers.includes(x));
  await task(page, lower[0]).click();
  await expect(task(page, lower[0])).toBeDisabled();
  await expect(page.locator("#feedback")).toContainText(`„${q.tokens[lower[0]].word}“ schreibt man klein.`);
  await expect(page.locator("#feedback")).toContainText("Nomen schreibt man groß.");
  const [first, ...rest] = q.answers;
  await task(page, first).click();
  await expect(task(page, first)).toHaveText(q.tokens[first].word);
  await expect(task(page, first)).toHaveClass(/found/);
  if (lower.length > 1) {
    await task(page, lower[1]).click();
    await expect(page.locator("#capital-help")).toBeVisible();
  }
  for (const index of rest) await task(page, index).click();
  await expect(page.locator("#feedback")).toHaveClass(/correct/);
  await expect(page.locator("#feedback")).toContainText("Nomen schreibt man groß.");
});

test("new games show 'Neu' until they are opened once", async ({ page }) => {
  // The seeded save is from before the new games: they are marked.
  const badge = (selector) => page.locator(`${selector} .new-badge`);
  await expect(badge('[data-subject="deutsch"]')).toHaveText("✨ Neu");
  await expect(badge('[data-subject="mathe"]')).toHaveCount(0);
  await page.locator('[data-subject="deutsch"]').click();
  await expect(badge('[data-category="abc"]')).toBeVisible();
  await expect(badge('[data-category="spelling"]')).toBeVisible();
  await expect(badge('[data-category="hearing"]')).toHaveCount(0);
  await page.locator('[data-category="abc"]').click();
  await expect(badge('.activity-card[data-activity="abcwords"]')).toBeVisible();
  await expect(badge('.activity-card[data-activity="order"]')).toHaveCount(0);
  await page.locator('.activity-card[data-activity="abcwords"]').click();
  await page.locator("#leave-game").click();
  await expect(badge('.activity-card[data-activity="abcwords"]')).toHaveCount(0);
  await page.locator("#menu-back").click();
  await expect(badge('[data-category="abc"]')).toHaveCount(0);
  await expect(badge('[data-category="spelling"]')).toBeVisible();
  // A fresh start knows every game: nothing is new.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await chooseGrade(page);
  await expect(page.locator(".new-badge")).toHaveCount(0);
});
