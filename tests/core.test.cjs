const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../core.js");

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const index = (letter) => C.ALPHABET.indexOf(letter);

test("every level of every game generates valid, non-repeating questions", () => {
  for (const activity of C.ACTIVITIES) {
    assert.ok(C.LEVELS[activity.id].length >= 6, activity.id);
    for (let level = 0; level <= C.maxLevel(activity.id); level++) {
      let previous = null;
      const random = seeded(42 + level);
      for (let i = 0; i < 80; i++) {
        const q = C.makeQuestion(activity.id, level, previous, random);
        assert.ok(q.answer);
        assert.equal(q.level, level);
        // Merkwörter share letters (Vogel, Vater), so they must not repeat the word;
        // comparisons only have <, > and =, so they must not repeat the pair.
        if (activity.id === "merk")
          assert.notEqual(q.word, previous?.word, `merk/${level}`);
        else if (q.key != null)
          assert.notEqual(q.key, previous?.key, `${activity.id}/${level}`);
        else assert.notEqual(q.answer, previous?.answer, `${activity.id}/${level}`);
        const options =
          q.pictures?.map((x) => x.initial) ||
          q.choices?.map((x) => x.word ?? x);
        if (options) {
          const config = C.LEVELS[activity.id][level];
          // Merkwörter carry their own three choices per word; sorting has
          // its two baskets on every level.
          assert.equal(options.length, q.ask === "sort" ? 2 : config.choices ?? 3);
          assert.equal(new Set(options).size, options.length);
          for (const letter of q.ask === "sort" ? q.order : q.answers || [q.answer])
            assert.ok(options.includes(letter));
        }
        previous = q;
      }
    }
  }
});

test("levels and options are clamped; unknown games fail explicitly", () => {
  assert.equal(C.makeQuestion("type", 99).level, C.maxLevel("type"));
  assert.equal(C.makeQuestion("type", -3).level, 0);
  assert.equal(C.makeQuestion("type", "x").level, 0);
  assert.throws(() => C.makeQuestion("unknown"), /Unbekanntes Spiel/);
});

test("typing keys contain the answer, grow with the level and cover the alphabet", () => {
  const random = seeded(4);
  let previousKeys = 0;
  for (let level = 0; level <= C.maxLevel("type"); level++) {
    const config = C.LEVELS.type[level];
    const q = C.makeQuestion("type", level, null, random);
    assert.equal(q.keys.length, config.keys);
    assert.ok(q.keys.includes(q.answer));
    assert.ok(config.range.includes(q.answer));
    assert.ok(!C.AMBIGUOUS_LAUTE.includes(q.answer));
    assert.deepEqual(q.speech, { laut: q.answer });
    if (config.range === C.ALPHABET) {
      assert.ok(q.keys.length >= previousKeys);
      previousKeys = q.keys.length;
    }
  }
  const found = new Set();
  for (let i = 0; i < 500; i++)
    found.add(C.makeQuestion("type", 7, null, random).answer);
  assert.equal(found.size, 26 - C.AMBIGUOUS_LAUTE.length);
});

test("every letter has a German sound (Laut), never a letter name", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  for (const letter of C.ALPHABET) {
    const laut = C.LAUTE[letter];
    assert.ok(laut.say && laut.example, letter);
    assert.ok(
      fs.existsSync(
        path.join(__dirname, "../audio/laute", letter.toLowerCase() + ".wav"),
      ),
      `audio/laute/${letter.toLowerCase()}.wav fehlt`,
    );
  }
  // Same-sounding letters on the keyboard count as right (F/V, K/C, Z/C …).
  const random = seeded(12);
  for (let i = 0; i < 300; i++) {
    const q = C.makeQuestion("type", 7, null, random);
    for (const letter of q.accept) assert.ok(C.AMBIGUOUS_LAUTE.includes(letter));
    if (q.answer === "F") assert.deepEqual(q.accept, ["V"]);
  }
});

test("ABC workshop answers are alphabetical (or reversed), shuffled, gapped when asked", () => {
  for (let level = 0; level <= C.maxLevel("order"); level++) {
    const config = C.LEVELS.order[level];
    const random = seeded(8 + level);
    for (let i = 0; i < 40; i++) {
      const q = C.makeQuestion("order", level, null, random);
      assert.equal(q.answer.length, config.count);
      assert.notEqual(q.cards.join(""), q.answer);
      assert.deepEqual([...q.cards].sort(), [...q.answer].sort());
      for (let j = 1; j < q.answer.length; j++) {
        const step = index(q.answer[j]) - index(q.answer[j - 1]);
        if (config.gaps) assert.ok(step > 0);
        else assert.equal(step, config.reverse ? -1 : 1);
      }
      if (config.gaps)
        assert.ok(index(q.answer.at(-1)) - index(q.answer[0]) > config.count - 1);
      for (const letter of q.answer) assert.ok(q.help.includes(letter));
    }
  }
});

test("neighbors match their direction and never cross the alphabet's ends", () => {
  for (let level = 0; level <= C.maxLevel("neighbor"); level++) {
    const random = seeded(123 + level);
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("neighbor", level, null, random);
      if (q.dir === "after") assert.equal(index(q.answer), index(q.target) + 1);
      else if (q.dir === "before")
        assert.equal(index(q.answer), index(q.target) - 1);
      else {
        assert.equal(index(q.left) + 1, index(q.answer));
        assert.equal(index(q.right) - 1, index(q.answer));
      }
      if (q.dir !== "between") assert.ok(!q.choices.includes(q.target));
    }
  }
  assert.equal(C.makeQuestion("neighbor", 0, null, seeded(1)).dir, "after");
  assert.equal(C.makeQuestion("neighbor", 2, null, seeded(1)).dir, "before");
});

test("missing letters leave exactly the configured gaps in a real ABC row", () => {
  for (let level = 0; level <= C.maxLevel("missing"); level++) {
    const config = C.LEVELS.missing[level];
    const random = seeded(3 + level);
    for (let i = 0; i < 30; i++) {
      const q = C.makeQuestion("missing", level, null, random);
      assert.equal(q.row.length, config.length);
      assert.equal(q.row.filter((x) => x === null).length, config.gaps);
      assert.ok(C.ALPHABET.includes(q.full));
      assert.equal(q.answers.join(""), q.answer);
      for (const choice of q.choices)
        assert.ok(!q.row.includes(choice), "visible letters are no choices");
    }
  }
});

test("initial sounds: clear words, easy levels avoid and hard levels use similar sounds", () => {
  for (const item of C.WORDS) {
    assert.equal(item.word[0].toUpperCase(), item.initial);
    assert.ok(!/^(sch|sp|st|ch|ei|eu|au|qu)/i.test(item.word), item.word);
  }
  const random = seeded(9);
  for (let i = 0; i < 100; i++) {
    const easy = C.makeQuestion("initial", 0, null, random);
    assert.ok(!easy.choices.includes(C.CONFUSABLE[easy.answer]));
    assert.equal(easy.picture, true);
    const hard = C.makeQuestion("initial", C.maxLevel("initial"), null, random);
    assert.ok(hard.choices.includes(C.CONFUSABLE[hard.answer]));
    assert.equal(hard.picture, false);
  }
});

test("blending: recorded unambiguous sounds, growing words, similar and written choices", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  for (const item of C.BLEND_WORDS)
    for (const sound of item.sounds) {
      assert.ok(!C.AMBIGUOUS_LAUTE.includes(sound), item.word);
      assert.ok(
        fs.existsSync(
          path.join(__dirname, "../audio/laute", sound.toLowerCase() + ".wav"),
        ),
      );
    }
  for (let level = 0; level <= C.maxLevel("blend"); level++) {
    const config = C.LEVELS.blend[level];
    const random = seeded(30 + level);
    for (let i = 0; i < 40; i++) {
      const q = C.makeQuestion("blend", level, null, random);
      assert.ok(q.sounds.length >= config.min && q.sounds.length <= config.max);
      assert.equal(q.written, Boolean(config.written));
      assert.deepEqual(
        q.speech.map((part) => part.laut),
        q.sounds,
      );
      assert.ok(q.speech.every((part, dot) => part.dot === dot && part.gap === config.gap));
      assert.equal(new Set(q.choices.map((x) => x.icon)).size, q.choices.length);
    }
  }
  // Similar choices share sounds with the answer (Rose, Hose, Dose …).
  const random = seeded(77);
  let shared = 0;
  for (let i = 0; i < 50; i++) {
    const q = C.makeQuestion("blend", 2, null, random);
    const answer = C.BLEND_WORDS.find((x) => x.word === q.answer).sounds;
    for (const choice of q.choices.filter((x) => x.word !== q.answer)) {
      const sounds = C.BLEND_WORDS.find((x) => x.word === choice.word).sounds;
      if ([...sounds].some((sound, j) => answer[j] === sound)) shared++;
    }
  }
  assert.ok(shared >= 80, `only ${shared} similar distractors`);
});

test("initial sounds in reverse: hear a sound, pick the picture", () => {
  const levels = C.LEVELS.initial
    .map((config, level) => ({ config, level }))
    .filter((x) => x.config.reverse);
  assert.ok(levels.length >= 2);
  const random = seeded(21);
  for (const { config, level } of levels)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("initial", level, null, random);
      assert.deepEqual(q.speech, { laut: q.answer });
      const initials = q.pictures.map((x) => x.initial);
      assert.equal(new Set(initials).size, config.choices);
      assert.equal(initials.filter((x) => x === q.answer).length, 1);
      const twin = C.CONFUSABLE[q.answer];
      if (config.confusable && C.WORDS.some((x) => x.initial === twin))
        assert.ok(initials.includes(twin));
    }
});

test("Merkwörter teach C, Qu, V, X and Y through words with a rule", () => {
  const rules = new Set(C.LEVELS.merk.flatMap((level) => level.rules));
  for (const rule of Object.keys(C.MERK_RULES)) assert.ok(rules.has(rule), rule);
  for (const letter of C.AMBIGUOUS_LAUTE)
    assert.ok(
      C.MERK_WORDS.some((item) => item.spelled.toUpperCase().includes(`[${letter}`)),
      `no Merkwort for ${letter}`,
    );
  for (const item of C.MERK_WORDS) {
    assert.match(item.spelled, /^[^[\]]*\[[^[\]]+\][^[\]]*$/);
    assert.ok(C.MERK_RULES[item.rule], item.spelled);
    assert.equal(new Set(item.choices).size, 3);
  }
  for (let level = 0; level <= C.maxLevel("merk"); level++) {
    const config = C.LEVELS.merk[level];
    const random = seeded(50 + level);
    for (let i = 0; i < 30; i++) {
      const q = C.makeQuestion("merk", level, null, random);
      assert.equal(q.before + q.answer + q.after, q.word);
      assert.ok(q.choices.includes(q.answer));
      assert.ok(config.rules.includes(q.rule));
      assert.equal(q.group, C.MERK_RULES[q.rule].group);
      assert.equal(q.speech, q.word);
      assert.equal(q.picture, config.picture !== false);
    }
  }
  // Statistics per Merkwort group feed the report.
  const state = C.defaultState();
  const now = new Date(2026, 9, 14, 18).getTime();
  for (let i = 0; i < 4; i++)
    C.recordTask(state, { mode: "merk", level: 1, startLevel: 0, firstTry: false, mistakes: 1, ms: 1000, group: "v" }, now - i);
  for (let i = 0; i < 3; i++)
    C.recordTask(state, { mode: "merk", level: 1, startLevel: 0, firstTry: true, mistakes: 0, ms: 1000, group: "qu" }, now - i);
  assert.deepEqual(state.stats.merk, { v: { seen: 4, ok: 0 }, qu: { seen: 3, ok: 3 } });
  const report = C.buildReport(C.sanitizeState(JSON.parse(JSON.stringify(state))), now);
  assert.deepEqual(report.merk.map((x) => x.title), ["Qu", "V"]);
  assert.ok(report.focus.some((text) => text.includes("Merkwörter mit V")));
  assert.ok(report.strengths.some((text) => text.includes("Merkwörter mit Qu")));
  assert.ok(report.tips.some((text) => text.includes("Vogel, Vater")));
});

test("memory, echo and movement chains grow and can be reversed", () => {
  const random = seeded(5);
  for (let level = 0; level <= C.maxLevel("memory"); level++) {
    const config = C.LEVELS.memory[level];
    const q = C.makeQuestion("memory", level, null, random);
    assert.equal(q.words.length, config.length);
    assert.deepEqual(
      q.expected,
      config.reverse ? [...q.words].reverse() : q.words,
    );
    assert.equal(q.speech, q.words.join(". ") + ".");
  }
  for (let level = 0; level <= C.maxLevel("movement"); level++) {
    const q = C.makeQuestion("movement", level, null, random);
    assert.equal(q.moves.length, C.LEVELS.movement[level].length);
  }
  for (let level = 0; level <= C.maxLevel("echo"); level++) {
    const config = C.LEVELS.echo[level];
    const q = C.makeQuestion("echo", level, null, random);
    assert.equal(q.parts.length, config.words || 1);
    for (const part of q.parts)
      assert.equal(part.split(" – ").length, config.syllables);
  }
});

test("progression: harder after a first-try success, similar after a mistake, easier after two", () => {
  assert.deepEqual(C.progress("type", 2, true, 1), {
    level: 3,
    missStreak: 0,
    change: "up",
  });
  assert.deepEqual(C.progress("type", C.maxLevel("type"), true), {
    level: C.maxLevel("type"),
    missStreak: 0,
    change: "same",
  });
  const first = C.progress("type", 4, false, 0);
  assert.deepEqual(first, { level: 4, missStreak: 1, change: "repeat" });
  assert.deepEqual(C.progress("type", 4, false, first.missStreak), {
    level: 3,
    missStreak: 0,
    change: "down",
  });
  assert.equal(C.progress("type", 0, false, 1).level, 0);
});

test("rounds end after three stars or six tasks", () => {
  assert.equal(C.ROUND_GOAL, 3);
  assert.equal(C.roundFinished(2, 5), false);
  assert.equal(C.roundFinished(3, 3), true);
  assert.equal(C.roundFinished(1, 6), true);
});

test("storage sanitization migrates version 1 and tolerates hostile data", () => {
  for (const raw of [null, [], "oops", { version: 7 }])
    assert.deepEqual(C.sanitizeState(raw), C.defaultState());
  const migrated = C.sanitizeState({
    version: 1,
    stars: 12,
    rounds: 2,
    settings: { voice: "v", rate: 0.65, autoSpeak: false, lowercase: true },
  });
  assert.equal(migrated.stars, 12);
  assert.equal(migrated.totalStars, 12);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.settings.rate, 0.65);
  const clean = C.sanitizeState({
    version: 2,
    stars: -1,
    totalStars: 1e9,
    levels: { type: 99, order: -4, nope: 3 },
    pet: { full: 500, joy: "x", updatedAt: 5 },
    food: { carrot: 3, poison: 9, salad: -2 },
    plots: [{ crop: "carrot", step: 7, phase: "boom", since: 10 }, "x"],
    settings: { rate: 3, lowercase: "yes" },
  });
  assert.equal(clean.stars, 0);
  assert.equal(clean.totalStars, 1000000);
  assert.equal(clean.levels.type, C.maxLevel("type"));
  assert.equal(clean.levels.order, 0);
  assert.equal(clean.levels.nope, undefined);
  assert.equal(clean.pet.full, 100);
  assert.equal(clean.pet.joy, C.defaultState().pet.joy);
  assert.deepEqual(clean.food, { carrot: 3 });
  assert.deepEqual(clean.plots[0], {
    crop: "carrot",
    step: 0,
    phase: "dry",
    since: 10,
  });
  assert.deepEqual(clean.plots[1], { crop: null });
  assert.equal(clean.plots.length, C.BEDS.length);
  assert.equal(clean.settings.rate, 0.8);
  assert.equal(clean.settings.lowercase, false);
});

test("Momo gets hungry slowly, never below zero, and food and cuddles help", () => {
  const hour = 3600000;
  const fresh = C.petAt({ full: 50, joy: 50, updatedAt: 0 }, 1000);
  assert.deepEqual(fresh, { full: 50, joy: 50, updatedAt: 1000 });
  const later = C.petAt(fresh, 1000 + 10 * hour);
  assert.equal(Math.round(later.full), 20);
  assert.equal(Math.round(later.joy), 30);
  assert.equal(C.petMood(later), "hungry");
  assert.equal(C.petAt(fresh, 1000 + 1000 * hour).full, 0);
  assert.equal(C.petMood({ full: 80, joy: 80 }), "happy");
  assert.equal(C.petMood({ full: 50, joy: 10 }), "sad");

  const state = C.defaultState();
  state.pet = { full: 20, joy: 20, updatedAt: 1000 };
  assert.equal(C.feedPet(state, "carrot", 1000), "none");
  state.food.carrot = 1;
  // At 1000 ms Momo wishes for a carrot (the only crop yet): extra joy.
  assert.equal(C.feedPet(state, "carrot", 1000), "wish");
  assert.equal(state.pet.full, 20 + C.CROPS[0].full);
  assert.equal(state.pet.joy, 20 + C.CROPS[0].joy + 15);
  assert.equal(state.food.carrot, undefined);
  state.food.carrot = 2;
  state.pet.full = 99;
  assert.equal(C.feedPet(state, "carrot", 1000), "full");
  assert.equal(state.food.carrot, 2);
  state.pet.joy = 20;
  for (let i = 0; i < 50; i++) C.cuddlePet(state, 1000);
  assert.equal(state.pet.joy, 60, "cuddling alone only goes so far");
  C.cheerPet(state, 1000, 10);
  assert.equal(state.pet.joy, 70);
});

test("beds: buy seeds with stars, water twice, harvest food", () => {
  const state = C.defaultState();
  const carrot = C.CROPS[0];
  assert.equal(C.plant(state, 0, "carrot", 0), "stars");
  state.stars = carrot.cost + 1;
  assert.equal(C.plant(state, 0, "salad", 0), "locked");
  assert.equal(C.plant(state, 3, "carrot", 0), "locked");
  assert.equal(C.plant(state, 0, "carrot", 0), "planted");
  assert.equal(state.stars, 1);
  assert.equal(C.plant(state, 0, "carrot", 0), "busy");
  // Without water nothing grows.
  assert.equal(C.plotAt(state.plots[0], 10 * carrot.grow).phase, "dry");
  assert.equal(C.water(state, 0, 1000), "watered");
  assert.equal(C.water(state, 0, 1000), "no");
  assert.equal(C.plotProgress(state.plots[0], 1000 + carrot.grow / 4), 0.25);
  const half = 1000 + carrot.grow / 2;
  assert.deepEqual(C.plotAt(state.plots[0], half), {
    crop: "carrot",
    step: 1,
    phase: "dry",
    since: half,
  });
  assert.equal(C.harvest(state, 0, half), null);
  assert.equal(C.water(state, 0, half), "watered");
  assert.equal(C.plotAt(state.plots[0], half + carrot.grow / 2).phase, "ripe");
  assert.equal(C.harvest(state, 0, half + carrot.grow / 2), carrot);
  assert.equal(state.food.carrot, carrot.yield);
  assert.deepEqual(state.plots[0], { crop: null });
});

test("garden economy: a session of stars buys a few plants, not a full larder", () => {
  // About 25 stars (a 10-minute session) buy at most 8 carrot plants …
  assert.ok(Math.floor(25 / C.CROPS[0].cost) <= 8);
  for (const crop of C.CROPS) {
    // … and every crop needs real time to grow and fills Momo only a little.
    assert.ok(crop.grow >= 4 * 60000, crop.id);
    assert.ok(crop.full * crop.yield <= 60, crop.id);
  }
  // Prices rise with the unlock.
  const costs = C.CROPS.map((x) => x.cost);
  assert.deepEqual([...costs].sort((a, b) => a - b), costs);
});

test("Momo wishes for one food at a time; the wish changes over time", () => {
  const state = C.defaultState();
  state.totalStars = 1000;
  state.pet = { full: 20, joy: 20, updatedAt: 0 };
  const now = 5 * C.WISH_WINDOW + 10;
  const wish = C.petWish(state, now);
  assert.ok(C.CROPS.includes(wish));
  const other = C.CROPS.find((x) => x !== wish);
  state.food = { [wish.id]: 1, [other.id]: 1 };
  assert.equal(C.feedPet(state, other.id, now), "eaten");
  assert.equal(C.feedPet(state, wish.id, now), "wish");
  assert.equal(C.petWish(state, now), null, "a fulfilled wish waits for the next window");
  const wishes = new Set();
  for (let i = 0; i < 20; i++) wishes.add(C.petWish(state, (6 + i) * C.WISH_WINDOW)?.id);
  assert.ok(wishes.size >= 3);
});

test("treasure chest: buy with stars, wear one thing per slot, play ball", () => {
  const state = C.defaultState();
  state.pet = { full: 50, joy: 50, updatedAt: 1 };
  assert.equal(C.playPet(state, 1), "no");
  assert.equal(C.buyItem(state, "cap"), "stars");
  state.stars = 200;
  assert.equal(C.buyItem(state, "cap"), "bought");
  assert.deepEqual(state.wardrobe.worn, ["cap"]);
  assert.equal(C.buyItem(state, "cap"), "owned");
  assert.equal(C.buyItem(state, "crown"), "bought");
  assert.deepEqual(state.wardrobe.worn, ["crown"], "one hat at a time");
  C.buyItem(state, "scarf");
  assert.deepEqual(state.wardrobe.worn.sort(), ["crown", "scarf"]);
  assert.equal(C.wearItem(state, "scarf"), "off");
  assert.equal(C.wearItem(state, "cap"), "worn");
  assert.deepEqual(state.wardrobe.worn, ["cap"]);
  assert.equal(C.buyItem(state, "ball"), "bought");
  assert.ok(!state.wardrobe.worn.includes("ball"));
  assert.equal(state.stars, 200 - 30 - 70 - 18 - 15);
  for (let i = 0; i < 20; i++) C.playPet(state, 1);
  assert.equal(state.pet.joy, 85, "playing alone only goes so far");
  const clean = C.sanitizeState(
    JSON.parse(JSON.stringify({ version: 2, ...state, wardrobe: { owned: ["cap", "crown", "x"], worn: ["cap", "crown", "ball"] } })),
  );
  assert.deepEqual(clean.wardrobe, { owned: ["cap", "crown"], worn: ["cap"] });
});

test("English: pictures fit the words, no German letter names, voices get English parts", () => {
  const random = seeded(11);
  const icons = new Set(C.EN_WORDS.map((x) => x.icon));
  assert.equal(icons.size, C.EN_WORDS.length, "every picture is unambiguous");
  for (const group of C.EN_SIMILAR)
    for (const word of group) assert.ok(C.EN_WORDS.some((x) => x.en === word), word);
  const english = (speech) => [speech].flat().filter((part) => part?.en).map((part) => part.en);
  for (const mode of C.ENGLISH_GAMES)
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 40; i++) {
        const q = C.makeQuestion(mode, level, null, random);
        // German strings never carry the English answer.
        for (const part of [q.speech].flat().filter((x) => typeof x === "string"))
          assert.ok(!part.includes(q.answer), `${mode}: ${part}`);
        if (mode === "enwords") assert.deepEqual(english(q.speech), [q.answer]);
        if (mode === "enmissing") {
          assert.equal(english(q.speech).length, q.choices.length - 1);
          assert.ok(!english(q.speech).includes(q.answer));
        }
        if (mode === "enpattern") {
          assert.equal(english(q.speech).length, q.row.length);
          assert.equal(q.answer, q.row[q.row.length - q.period]);
        }
        if (mode === "ennumbers") assert.deepEqual(english(q.speech), [C.EN_NUMBERS[Number(q.answer)]]);
        if (mode === "encolors") {
          const answer = q.items.find((x) => x.value === q.answer);
          assert.deepEqual(english(q.speech), [answer.en]);
          // Every card has its own English name.
          assert.equal(new Set(q.items.map((x) => x.en)).size, q.items.length);
        }
        if (mode === "ensay") assert.equal(q.speech, null, "the child says it, Momo does not");
        if (q.explain) assert.ok(english(q.explain.speech).length >= 1);
      }
  const level = C.LEVELS.ennumbers.findIndex((x) => x.similar);
  let teens = 0;
  for (let i = 0; i < 100; i++) {
    const q = C.makeQuestion("ennumbers", level, null, random);
    const n = Number(q.answer);
    if (q.choices.includes(String(n + 10)) || q.choices.includes(String(n - 10))) teens++;
  }
  assert.ok(teens > 50, "three and thirteen are offered together");
  const colours = C.makeQuestion("encolors", C.LEVELS.encolors.findIndex((x) => x.ask === "count"), null, seeded(3));
  assert.match(colours.items[0].de, /^(ein|zwei|drei|vier|fünf) /);
});

test("unlocks, beds and the recommended game follow progress", () => {
  assert.equal(C.bedCount(0), 3);
  assert.equal(C.bedCount(10), 4);
  assert.equal(C.bedCount(1000), C.BEDS.length);
  assert.deepEqual(
    C.availableCrops(0).map((x) => x.id),
    ["carrot"],
  );
  assert.equal(C.availableCrops(1000).length, C.CROPS.length);
  assert.deepEqual(C.newlyUnlocked(0, 5), []);
  const salad = C.CROPS.find((x) => x.id === "salad").unlock;
  assert.ok(C.newlyUnlocked(salad - 1, salad).some((x) => x.name === "Salat-Samen"));
  assert.equal(C.nextUnlock(0).at, C.UNLOCKS[0].at);
  assert.equal(C.nextUnlock(100000), null);
});

test("the play button picks varied games, favouring new ones and those that need practice", () => {
  const random = seeded(11);
  const now = 10 * 86400000;
  const state = C.defaultState();
  C.setGrade(state, 2);
  const draw = (times = 400) => {
    const counts = {};
    for (let i = 0; i < times; i++) {
      const id = C.recommendedGame(state, now, random);
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  };
  // A fresh start: many different games, never a game played together.
  const fresh = draw();
  assert.ok(Object.keys(fresh).length > 15);
  for (const id of Object.keys(fresh)) {
    assert.ok(!C.ACTIVITIES.find((x) => x.id === id).together, id);
    assert.ok(C.isOpen(id, 2, state), id);
  }
  // Never the game played last; its category comes up less often.
  state.lastPlayed = { initial: now - 60000 };
  const after = draw();
  assert.equal(after.initial, undefined);
  assert.ok((after.type || 0) < (after.missing || 0) + (after.neighbor || 0));
  // Hardly played and struggling beats much played and always right.
  const stats = (tasks, ok) => ({ tasks, ok, mistakes: 0, ms: 0, recent: Array(20).fill(1).fill(0, ok), levels: [], last: now });
  state.lastPlayed = { initial: now - 60000, count: now - 3600000, clock: now - 3600000 };
  state.stats.games.count = stats(300, 20);
  state.stats.games.clock = stats(300, 8);
  const weighted = draw(2000);
  assert.ok((weighted.clock || 0) > 2 * (weighted.count || 0));
  // The defaults (now, Math.random) work too.
  const drawn = C.recommendedGame(C.defaultState());
  assert.ok(C.ACTIVITIES.some((x) => x.id === drawn));
});

test("learning statistics count tasks, sounds, confusions, levels and days", () => {
  const state = C.defaultState();
  const day = 86400000;
  const start = new Date(2026, 9, 1, 10).getTime();
  const task = (mode, firstTry, extra = {}) => ({
    mode,
    level: 0,
    startLevel: 0,
    firstTry,
    mistakes: firstTry ? 0 : 1,
    ms: 30000,
    letters: [],
    confusions: [],
    ...extra,
  });
  C.recordTask(state, task("type", true, { letters: ["B"], level: 1 }), start);
  C.recordTask(
    state,
    task("type", false, { letters: ["P"], confusions: [["P", "B"]], level: 1 }),
    start + 1000,
  );
  C.recordTask(state, task("type", false, { letters: ["B"], confusions: [["B", "P"]], level: 0 }), start + 2000);
  C.recordTask(state, task("missing", true, { letters: ["K", "L"] }), start + day);
  const game = state.stats.games.type;
  assert.equal(game.tasks, 3);
  assert.equal(game.ok, 1);
  assert.equal(game.mistakes, 2);
  assert.deepEqual(game.recent, [1, 0, 0]);
  assert.deepEqual(
    game.levels.map(([, level]) => level),
    [0, 1, 0],
  );
  assert.deepEqual(state.stats.sounds.B, { seen: 2, ok: 1, wrong: { P: 1 } });
  assert.deepEqual(state.stats.sounds.P, { seen: 1, ok: 0, wrong: { B: 1 } });
  assert.deepEqual(state.stats.abc.K, { seen: 1, ok: 1 });
  assert.equal(state.stats.days[C.dayKey(start)].tasks, 3);
  assert.equal(state.stats.days[C.dayKey(start + day)].tasks, 1);
  // Long tasks are capped so a forgotten tab does not count as playing time.
  C.recordTask(state, task("memory", true, { ms: 3600000 }), start + day);
  assert.equal(state.stats.games.memory.ms, 180000);
  for (let i = 0; i < 40; i++)
    C.recordTask(state, task("blend", i % 2 === 0), start + i * day);
  assert.equal(state.stats.games.blend.recent.length, 20);
  assert.ok(Object.keys(state.stats.days).length <= 90);
  // Survives storage, drops hostile entries.
  const stored = JSON.parse(JSON.stringify(state));
  stored.stats.sounds["<img>"] = { seen: 5, ok: 9 };
  stored.stats.sounds.B.wrong.B = 3;
  stored.stats.games.type.levels.push([1, 99]);
  stored.stats.days["gestern"] = { tasks: 1 };
  const clean = C.sanitizeState(stored);
  assert.equal(clean.stats.sounds["<img>"], undefined);
  assert.deepEqual(clean.stats.sounds.B.wrong, { P: 1 });
  assert.equal(clean.stats.games.type.levels.length, 3);
  assert.equal(clean.stats.days.gestern, undefined);
  assert.deepEqual(C.sanitizeState({ version: 2, stats: "x" }).stats, C.defaultState().stats);
});

test("the parents' report finds strengths, weak sounds, confusions and tips", () => {
  const state = C.defaultState();
  const now = new Date(2026, 9, 14, 18).getTime();
  const day = 86400000;
  let n = 0;
  const add = (mode, letters, firstTry, confusions = [], when = now) =>
    C.recordTask(
      state,
      { mode, level: 2, startLevel: 0, firstTry, mistakes: firstTry ? 0 : 1, ms: 60000, letters, confusions },
      when - n++ * 1000,
    );
  for (let i = 0; i < 6; i++) add("type", ["M"], true);
  for (let i = 0; i < 4; i++) add("type", ["B"], false, [["B", "P"]]);
  for (let i = 0; i < 6; i++) add("missing", ["F", "G"], true);
  for (let i = 0; i < 3; i++) add("type", ["S"], true, [], now - 8 * day);
  state.levels.type = 2;
  const report = C.buildReport(state, now);
  assert.equal(report.enoughData, true);
  assert.equal(report.kpis.tasks, 16);
  assert.equal(report.kpis.tasksBefore, 3);
  assert.equal(report.kpis.activeDays, 2);
  assert.equal(report.activity.length, 14);
  assert.equal(report.activity.at(-1).key, C.dayKey(now));
  const type = report.games.find((game) => game.id === "type");
  assert.equal(type.tasks, 13);
  assert.equal(type.level, 2);
  assert.deepEqual(report.sounds.strong.map((x) => x.letter), ["M", "S"]);
  assert.deepEqual(report.sounds.weak.map((x) => x.letter), ["B"]);
  assert.deepEqual(report.sounds.confusions, [{ a: "B", b: "P", count: 4 }]);
  assert.deepEqual(report.abc.strong.map((x) => x.letter), ["F", "G"]);
  assert.ok(report.strengths.some((text) => text.startsWith("ABC & Reihenfolge")));
  assert.ok(report.focus.some((text) => text.includes("B und P")));
  assert.ok(report.tips.some((text) => text.includes("Luftstoß")));
  assert.ok(report.tips.some((text) => text.includes("Noch nicht ausprobiert")));
  // Little data: the report says so instead of drawing conclusions.
  assert.equal(C.buildReport(C.defaultState(), now).enoughData, false);
  assert.deepEqual(C.buildReport(C.defaultState(), now).focus, []);
});

test("every game sits in exactly one category of a subject", () => {
  const listed = C.CATEGORIES.flatMap((category) => category.games);
  assert.deepEqual([...listed].sort(), C.ACTIVITIES.map((x) => x.id).sort());
  for (const category of C.CATEGORIES)
    assert.ok(C.SUBJECTS.some((subject) => subject.id === category.subject));
  assert.equal(C.categoryOf("type").id, "hearing");
  assert.equal(C.categoryOf("build").subject, "mathe");
  assert.equal(C.categoryOf("nope"), null);
});

test("numbers are spoken as German words", () => {
  const words = { 0: "null", 1: "eins", 11: "elf", 16: "sechzehn", 17: "siebzehn", 21: "einundzwanzig", 30: "dreißig", 47: "siebenundvierzig", 99: "neunundneunzig", 100: "hundert" };
  for (const [n, word] of Object.entries(words)) assert.equal(C.numberWord(Number(n)), word);
  // Up to a million, as one word like in writing (101000: "hunderteintausend").
  const big = {
    101: "hunderteins",
    312: "dreihundertzwölf",
    1000: "tausend",
    3052: "dreitausendzweiundfünfzig",
    21000: "einundzwanzigtausend",
    101000: "hunderteintausend",
    452318: "vierhundertzweiundfünfzigtausenddreihundertachtzehn",
    1000000: "eine Million",
  };
  for (const [n, word] of Object.entries(big)) assert.equal(C.numberWord(Number(n)), word);
  assert.equal(C.numberWord(1000001), "1000001");
  assert.equal(C.formatNumber(9999), "9999");
  assert.equal(C.formatNumber(452318), "452 318");
});

test("math tasks fit tens and ones and offer the typical mistakes", () => {
  const random = seeded(7);
  for (let level = 0; level <= C.maxLevel("bundle"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.bundle[level];
      const q = C.makeQuestion("bundle", level, null, random);
      assert.equal(q.tens * 10 + q.ones, q.number);
      assert.ok(q.number >= config.min && q.number <= config.max);
      if (config.swap && q.tens !== q.ones && q.ones) assert.ok(q.choices.includes(q.swap));
      // The number itself is never spoken: that would give the answer away.
      assert.equal(q.speech, undefined);
    }
  for (let level = 0; level <= C.maxLevel("place"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.place[level];
      const q = C.makeQuestion("place", level, null, random);
      assert.ok(config.ask.includes(q.kind));
      assert.equal(q.tens * 10 + q.ones, q.number);
      if (q.kind === "tens") assert.equal(q.answer, String(q.tens));
      else if (q.kind === "ones") assert.equal(q.answer, String(q.ones));
      else if (q.kind === "split")
        assert.equal(q.answer, String(q.findTens ? q.tens * 10 : q.ones));
      else assert.equal(q.answer, String(q.number));
      if (q.kind === "bundle") assert.ok(q.ones >= 10 && q.number <= 99);
      else assert.ok(q.ones <= 9 && q.tens !== q.ones);
      assert.ok(q.choices.includes(q.swap));
    }
  for (let level = 0; level <= C.maxLevel("build"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.build[level];
      const q = C.makeQuestion("build", level, null, random);
      assert.equal(q.target.tens * 10 + q.target.ones, q.number);
      assert.ok(q.target.tens <= 9 && q.target.ones <= 9);
      assert.equal(q.hidden, Boolean(config.hidden));
      if (config.change) {
        assert.ok(config.change.includes(q.delta));
        assert.equal(q.startNumber + q.delta, q.number);
        // ±1 stays within the same ten.
        if (Math.abs(q.delta) === 1) assert.equal(q.start.tens, q.target.tens);
      } else {
        assert.deepEqual(q.start, { tens: 0, ones: 0 });
        assert.equal(q.speech, C.numberWord(q.number));
      }
    }
});

test("number line, hundred chart and counting in steps are consistent", () => {
  const random = seeded(11);
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 60; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  each("line", (q, config) => {
    assert.equal(q.to - q.from, config.span);
    assert.ok(q.number > q.from && q.number < q.to);
    // The balloon never sits on a written number.
    assert.ok(!q.labels.includes(q.number));
    if (config.at === "tens") assert.equal(q.number % 10, 0);
    if (config.at === "fives") assert.equal(q.number % 10, 5);
    for (const x of q.choices.map(Number)) assert.ok(x >= q.from && x <= q.to);
    assert.ok(q.base < q.number && q.number - q.base <= 5);
    assert.ok(!q.helpLabels.includes(q.number));
  });
  each("chart", (q) => {
    const cells = q.grid.flat();
    assert.equal(cells.filter((cell) => cell.state === "gap").length, 1);
    assert.equal(cells.find((cell) => cell.state === "gap").n, q.number);
    for (const row of q.grid) {
      // A row of the hundred chart never wraps: same tens row, one apart.
      for (let i = 1; i < row.length; i++) assert.equal(row[i].n - row[i - 1].n, 1);
      assert.equal(new Set(row.map((cell) => Math.floor((cell.n - 1) / 10))).size, 1);
    }
    for (let r = 1; r < q.grid.length; r++) assert.equal(q.grid[r][0].n - q.grid[r - 1][0].n, 10);
    for (const cell of cells) assert.ok(cell.n >= 1 && cell.n <= 100);
    assert.ok(cells.some((cell) => cell.state === "shown"));
  });
  each("steps", (q, config) => {
    assert.ok(config.steps.includes(q.step));
    for (let i = 1; i < q.sequence.length; i++) assert.equal(q.sequence[i] - q.sequence[i - 1], q.step);
    for (const x of q.sequence) assert.ok(x >= 1 && x <= (config.max || 100));
    // Big steps start on round numbers (230, 330 … or 2300, 3300 …).
    if (config.align) assert.equal(q.sequence[0] % Math.min(config.align, Math.abs(q.step)), 0);
    assert.equal(q.answer, String(q.sequence[q.gap]));
    // Distractors are never numbers already shown in the row.
    for (const x of q.choices.map(Number))
      if (x !== q.number) assert.ok(!q.sequence.includes(x));
    assert.ok(!/\d/.test(q.speech));
  });
});

test("comparing, ordering and neighbours follow the number order", () => {
  const random = seeded(12);
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 60; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  each("compare", (q, config) => {
    const { value: a } = q.left;
    const { value: b } = q.right;
    assert.equal(q.answer, a < b ? "<" : a > b ? ">" : "=");
    if (!config.equal) assert.notEqual(a, b);
    if (q.kind === "swapped" && a !== b) assert.equal(b, (a % 10) * 10 + Math.floor(a / 10));
    if (q.kind === "sameTens" && a !== b) assert.equal(Math.floor(a / 10), Math.floor(b / 10));
    if (q.swap) assert.notEqual(q.swap, q.answer);
  });
  each("sort", (q, config) => {
    const numbers = q.order.map(Number);
    assert.equal(numbers.length, config.count);
    assert.equal(new Set(numbers).size, numbers.length);
    for (let i = 1; i < numbers.length; i++)
      assert.ok(config.reverse ? numbers[i] < numbers[i - 1] : numbers[i] > numbers[i - 1]);
    assert.deepEqual([...q.cards].sort(), [...q.order].sort());
    assert.notDeepEqual(q.cards, q.order);
    if (config.swap)
      assert.ok(numbers.some((x) => x % 10 && numbers.includes((x % 10) * 10 + Math.floor(x / 10)) && x % 11));
  });
  each("adjacent", (q) => {
    const n = q.number;
    const expected = {
      after: n + 1,
      before: n - 1,
      between: n,
      tenBelow: Math.floor(n / 10) * 10,
      tenAbove: Math.floor(n / 10) * 10 + 10,
    }[q.kind];
    assert.equal(q.answer, String(expected));
    if (q.kind.startsWith("ten")) assert.notEqual(n % 10, 0);
    assert.ok(q.line.from <= Math.min(n, expected) && q.line.to >= Math.max(n, expected));
  });
});

test("calculating with tens and reading bar charts", () => {
  const random = seeded(13);
  for (let level = 0; level <= C.maxLevel("calc"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("calc", level, null, random);
      // Tens up to 100 (grade 2), hundreds up to 1000 (grade 3), more in grade 4.
      const unit = C.LEVELS.calc[level].unit || 10;
      assert.equal(q.unit, unit);
      assert.equal(q.result, q.minus ? q.a - q.b : q.a + q.b);
      assert.ok(q.result >= 1 && q.result <= 10 * unit);
      if (q.op.startsWith("T")) assert.ok(q.a % unit === 0 && q.b % unit === 0);
      // 80 − 40 would show the answer as the second number.
      if (q.op === "T-T") assert.notEqual(q.a, 2 * q.b);
      if (q.op.startsWith("N")) assert.ok(q.a % unit !== 0 && q.b % unit === 0);
      if (q.fill) {
        // Exactly to the neighbouring ten (hundred, thousand).
        assert.equal(q.result % unit, 0);
        assert.equal(q.answer, String(q.b));
        assert.ok(q.b >= 1 && q.b < unit && q.b % (unit / 10) === 0);
      } else assert.equal(q.answer, String(q.result));
      for (const x of q.choices) assert.ok(Number(x) >= 0 && Number(x) <= 10 * unit);
      assert.ok(!/\d/.test(q.speech));
    }
  for (let level = 0; level <= C.maxLevel("graph"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.graph[level];
      const q = C.makeQuestion("graph", level, null, random);
      const values = q.bars.map((bar) => bar.value);
      assert.equal(q.bars.length, config.bars);
      assert.equal(new Set(values).size, values.length);
      const byValue = (value) => q.bars.find((bar) => bar.value === value).word;
      if (q.kind === "most") assert.equal(q.answer, byValue(Math.max(...values)));
      if (q.kind === "least") assert.equal(q.answer, byValue(Math.min(...values)));
      if (q.kind === "value") assert.equal(q.answer, String(q.bars[q.target].value));
      if (q.kind === "diff")
        assert.equal(q.answer, String(q.bars[q.pair[0]].value - q.bars[q.pair[1]].value));
      if (q.kind === "sum") assert.equal(q.answer, String(values.reduce((a, b) => a + b, 0)));
      assert.ok(q.question.endsWith("?"));
    }
});

test("sets: counting, comparing and sorting into rings", () => {
  const random = seeded(14);
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 60; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  each("count", (q, config) => {
    if (q.show === "dice") {
      assert.equal(q.answer, String(q.dice[0] + q.dice[1]));
      for (const pips of q.dice) assert.ok(pips >= 1 && pips <= 6);
    } else if (q.show === "missing") {
      assert.equal(Number(q.answer) + q.number, 20);
      assert.ok(q.choices.includes(String(q.number)));
    } else {
      assert.equal(q.answer, String(q.number));
      if (config.max) assert.ok(q.number <= config.max);
    }
    if (q.show === "scatter") {
      assert.equal(q.points.length, q.number);
      assert.equal(new Set(q.points.map((p) => `${Math.floor(p.x / (100 / 6))},${Math.floor(p.y / 25)}`)).size, q.number);
    }
    if (q.show === "tally")
      assert.ok(q.choices.includes(String(Math.floor(q.number / 5) + (q.number % 5))));
  });
  each("more", (q, config) => {
    assert.ok(q.left >= 1 && q.right >= 1 && q.left <= config.max && q.right <= config.max);
    const bigger = q.left > q.right ? "links" : q.left < q.right ? "rechts" : "gleich";
    if (q.kind === "more") assert.equal(q.answer, bigger);
    if (q.kind === "fewer")
      assert.equal(q.answer, { links: "rechts", rechts: "links", gleich: "gleich" }[bigger]);
    if (q.kind === "diff") assert.equal(q.answer, String(Math.abs(q.left - q.right)));
    if (!config.equal) assert.notEqual(q.left, q.right);
    else if (q.left !== q.right) assert.ok(Math.abs(q.left - q.right) >= config.gap);
    // The trap: the side with fewer things is drawn bigger.
    if (config.trap && bigger !== "gleich") assert.notEqual(q.bigSide, bigger);
  });
  each("venn", (q, config) => {
    assert.equal(q.rings.length, config.rings);
    if (q.ask === "place") {
      const { a, b } = q.item;
      const zone = config.rings === 1 ? (a ? "a" : "none") : a && b ? "both" : a ? "a" : b ? "b" : "none";
      assert.equal(q.answer, zone);
      if (config.noBoth) assert.notEqual(q.answer, "both");
      assert.ok(!q.placed.includes(q.item));
    } else {
      const inRing = (x) => (q.ring === 0 ? x.a : x.b);
      const expected = {
        ring: q.placed.filter(inRing).length,
        only: q.placed.filter((x) => inRing(x) && x.zone !== "both").length,
        both: q.placed.filter((x) => x.zone === "both").length,
        none: q.placed.filter((x) => x.zone === "none").length,
      }[q.ask];
      assert.equal(q.answer, String(expected));
      for (const zone of ["a", "b", "both", "none"]) assert.ok(q.placed.some((x) => x.zone === zone));
    }
  });
  // Every thing in a set diagram has exactly one clear place.
  for (const set of C.VENN_SETS) {
    assert.equal(new Set(set.items.map((x) => x[2])).size, set.items.length);
    for (const zone of [[1, 1], [1, 0], [0, 1], [0, 0]])
      assert.ok(set.items.filter((x) => x[3] === zone[0] && x[4] === zone[1]).length >= 3);
  }
});

test("across the ten, times tables, money and the clock", () => {
  const random = seeded(15);
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 60; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  each("cross", (q, config) => {
    assert.equal(q.result, q.minus ? q.a - q.b : q.a + q.b);
    assert.ok(q.result >= 1 && q.result <= 100);
    // The two steps add up to the second number, the first ends on a full ten.
    assert.equal(Math.abs(q.steps[0]) + Math.abs(q.steps[1]), q.b);
    if (!q.op.endsWith("N")) assert.equal((q.a + q.steps[0]) % 10, 0);
    if (["E+E", "N+E", "step+"].includes(q.op)) assert.ok((q.a % 10) + q.b > 10);
    if (["E-E", "N-E", "step-"].includes(q.op)) assert.ok(q.a % 10 < q.b);
    if (q.op === "N+N") assert.equal((q.a % 10) + (q.b % 10) >= 10, config.carry);
    assert.equal(q.answer, String(q.op.startsWith("step") ? Math.abs(q.steps[1]) : q.result));
    assert.ok(!/\d/.test(q.speech));
  });
  each("times", (q, config) => {
    assert.ok(config.rows.includes(q.cols));
    assert.ok(!/\d/.test(q.speech || ""));
    if (q.parts) {
      // Grades 3 and 4: the equation holds with the answer in the gap.
      const [x, op, y, , z] = q.parts;
      if (q.ask === "remainder") {
        const [whole, rest] = q.answer.split(" R ").map(Number);
        assert.equal(whole * y + rest, x);
        assert.ok(rest >= 1 && rest < y);
        for (const choice of q.choices) assert.ok(q.say[choice] && !/\d/.test(q.say[choice]));
      } else if (z === null) assert.equal(Number(q.answer), op === ":" ? x / y : x * y);
      else assert.equal(Number(q.answer) * y, z);
      if (q.ask === "tens") assert.ok(q.parts.some((n) => typeof n === "number" && n % 10 === 0 && n >= 20));
      return;
    }
    assert.equal(q.number, q.rows * q.cols);
    if (q.ask === "task") {
      assert.equal(q.answer, `${q.rows} · ${q.cols}`);
      // The swapped task would also be right, so it is never offered.
      if (q.rows !== q.cols) assert.ok(!q.choices.includes(`${q.cols} · ${q.rows}`));
      for (const choice of q.choices) assert.ok(q.say[choice] && !/\d/.test(q.say[choice]));
    } else assert.equal(q.answer, String(q.rows * q.cols));
    if (q.ask === "neighbor") assert.equal(Math.abs(q.rows - q.core), 1);
  });
  each("money", (q, config) => {
    if (q.ask === "count") {
      assert.equal(q.coins.reduce((a, b) => a + b, 0), Number(q.answer));
      assert.ok(q.coins.length <= 6 && q.coins.every((coin) => config.coins.includes(coin)));
    }
    if (q.ask === "pay") {
      const right = q.sets.filter((set) => set.coins.reduce((a, b) => a + b, 0) === q.price);
      assert.equal(right.length, 1);
      assert.equal(q.answer, right[0].id);
      for (const set of q.sets) assert.equal(set.coins.reduce((a, b) => a + b, 0), set.total);
    }
    if (q.ask === "change") assert.equal(Number(q.answer) + q.price, q.paid);
  });
  each("clock", (q, config) => {
    assert.ok(q.hour >= 1 && q.hour <= 12 && q.minute % 5 === 0);
    assert.equal(new Set(q.choices).size, q.choices.length);
    for (const choice of q.choices) assert.ok(q.say[choice] && !/\d/.test(q.say[choice]));
    if (!q.digital && q.minute === 30) assert.equal(q.answer, `halb ${(q.hour % 12) + 1}`);
    if (!config.kinds.includes("five"))
      for (const choice of q.choices) assert.ok(!/(^| )\d+ (nach|vor) /.test(choice), choice);
  });
});

test("syllables and lengthening never hand a single letter to the voice", () => {
  for (const [, spelled] of C.SYLLABLE_WORDS)
    for (const syllable of spelled.split("-")) assert.ok(syllable.length >= 2, spelled);
  for (const [, word] of C.EXTEND_PHRASES) assert.ok("dtgkbp".includes(word.at(-1)), word);
  for (const [, word, long] of C.EXTEND_WORDS) {
    assert.ok("dtgkbp".includes(word.at(-1)), word);
    assert.ok(long.length > word.length);
  }
  const random = seeded(16);
  for (const mode of ["syllables", "extend"])
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 60; i++) {
        const config = C.LEVELS[mode][level];
        const q = C.makeQuestion(mode, level, null, random);
        if (mode === "syllables") {
          assert.ok(config.sizes.includes(q.syllables.length));
          if (q.ask === "count") assert.equal(q.answer, String(q.syllables.length));
          else assert.equal(q.answer, q.syllables[q.gap]);
        } else {
          assert.equal(q.stem + q.answer, q.word);
          assert.deepEqual([...q.choices].sort().join(""), [q.answer, { d: "t", t: "d", g: "k", k: "g", b: "p", p: "b" }[q.answer]].sort().join(""));
          // The ending is played as a sound file after solving, not spoken.
          assert.deepEqual(q.explain.speech.at(-1), { laut: q.answer.toUpperCase() });
        }
        assert.equal(q.speech, q.phrase ? `${q.noun}: ${q.word}.` : q.word);
        if (q.phrase) assert.equal(q.said, `${q.article} ${q.word}e ${q.noun}`);
        else if (mode === "extend") assert.ok(config.kinds.includes(q.kind));
      }
  // With a noun every ending comes, not mostly g (many words end in -ig).
  const phraseEnds = new Set();
  for (let i = 0; i < 300; i++) phraseEnds.add(C.makeQuestion("extend", 6, null, random).answer);
  assert.deepEqual([...phraseEnds].sort(), ["b", "d", "g", "k", "p", "t"]);
  const mixed = new Set();
  for (let i = 0; i < 100; i++) mixed.add(Boolean(C.makeQuestion("extend", 7, null, random).phrase));
  assert.equal(mixed.size, 2);
});

test("set diagrams say their rule when it is new, not on every task", () => {
  const random = seeded(21);
  const first = C.makeQuestion("venn", 2, null, random);
  const [a, b] = first.rings;
  assert.equal(first.rule, `Blauer Kreis: ${a.label}. Oranger Kreis: ${b.label}. Mitte: beides.`);
  // Label pictures are never one of the things to sort.
  for (const set of C.VENN_SETS)
    for (const ring of set.rings) {
      assert.ok(ring.icon, ring.label);
      assert.ok(!set.items.some(([icon]) => icon === ring.icon), ring.label);
    }
  const next = C.makeQuestion("venn", 2, first, random);
  assert.equal(next.rule, "");
  // One ring, and a level without the middle, say only what they show.
  assert.equal(C.makeQuestion("venn", 0, null, random).rule, `Kreis: ${a.label}.`);
  assert.ok(!C.makeQuestion("venn", 1, null, random).rule.includes("Mitte"));
  // Other rings later on: the new rule is said again.
  const other = C.makeQuestion("venn", 3, next, random);
  assert.notEqual(other.ruleKey, first.ruleKey);
  assert.ok(other.rule.startsWith("Blauer Kreis"));
});

test("swapped tens and ones are counted and reported", () => {
  const state = C.defaultState();
  const now = new Date(2026, 9, 14, 18).getTime();
  for (let i = 0; i < 3; i++)
    C.recordTask(state, { mode: "place", level: 1, startLevel: 0, firstTry: false, mistakes: 1, ms: 1000, letters: [], swaps: 1 }, now);
  C.recordTask(state, { mode: "type", level: 1, startLevel: 0, firstTry: false, mistakes: 1, ms: 1000, letters: ["M"], swaps: 4 }, now);
  assert.equal(state.stats.math.swaps, 3);
  const clean = C.sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(clean.stats.math.swaps, 3);
  const report = C.buildReport(clean, now);
  assert.equal(report.math.tasks, 3);
  assert.ok(report.focus.some((text) => text.startsWith("Zahlendreher: 3×")));
  assert.ok(report.areas.some((area) => area.id === "tens" && area.tasks === 3));
});

test("shuffle preserves its input", () => {
  const input = ["A", "B", "C"];
  const result = C.shuffle(input, seeded(1));
  assert.deepEqual(input, ["A", "B", "C"]);
  assert.notEqual(input, result);
  assert.deepEqual(result.sort(), input);
});


test("grades: every game names the first level of each of its grades", () => {
  const ids = C.GRADES.map((x) => x.id);
  for (const activity of C.ACTIVITIES) {
    const steps = Object.entries(activity.grades).map(([g, from]) => [Number(g), from]);
    assert.ok(steps.length, `${activity.id} has no grade`);
    steps.sort((a, b) => a[0] - b[0]);
    // The lowest grade starts at the first level; later grades start later.
    assert.equal(steps[0][1], 0, activity.id);
    for (let i = 0; i < steps.length; i++) {
      assert.ok(ids.includes(steps[i][0]), `${activity.id}: unknown grade ${steps[i][0]}`);
      assert.ok(steps[i][1] <= C.maxLevel(activity.id), activity.id);
      if (i) assert.ok(steps[i][1] > steps[i - 1][1], activity.id);
    }
    // Level grades never go down with harder levels.
    for (let level = 1; level <= C.maxLevel(activity.id); level++)
      assert.ok(C.levelGrade(activity.id, level) >= C.levelGrade(activity.id, level - 1), activity.id);
  }
  const available = C.availableGrades().map((x) => x.id);
  assert.deepEqual(available, [C.PRESCHOOL, 1, 2, 3, 4]);
  assert.equal(C.levelGrade("tenfold", C.gradeStart("tenfold", 4)), 4);
  assert.equal(C.levelGrade("placetable", C.maxLevel("placetable")), 4);
  // Grade 2 offers every game up to grade 2, grade 1 the ones that start in grade 1;
  // a few games only start in grade 3 and show from there on, and games that
  // end with grade 1 (rhymes from preschool) are too easy for grade 2.
  const third = ["column", "units", "tense", "mix"];
  const easy = C.ACTIVITIES.filter((x) => Math.max(...Object.keys(x.grades).map(Number)) < 2).map((x) => x.id);
  assert.deepEqual([...easy].sort(), ["rhyme", "clap", "tapcount", "glance", "digits", "where", "tenbox", "addup", "pattern", "oddone", "shadow", "quiz", "story"].sort());
  // The preschool subject disappears with grade 1, like its games.
  for (const id of [1, 2, 3, 4]) assert.ok(!C.subjectsFor(id).some((x) => x.id === "wissen"), `grade ${id}`);
  assert.ok(C.ACTIVITIES.every((x) => C.inGrade(x.id, 2) !== (third.includes(x.id) || easy.includes(x.id))));
  // Above its highest grade a game is too easy and hidden; English has no
  // levels beyond grade 2 and stays for beginners in grades 3 and 4.
  const last = (id) => Math.max(...Object.keys(C.ACTIVITIES.find((x) => x.id === id).grades).map(Number));
  for (const grade of [3, 4])
    for (const x of C.ACTIVITIES)
      assert.equal(C.inGrade(x.id, grade), last(x.id) >= grade || C.ENGLISH_GAMES.includes(x.id), `${x.id}/${grade}`);
  for (const id of ["blitz", "family", "count", "type", "merk", "syllables"]) assert.equal(C.inGrade(id, 3), false, id);
  for (const id of ["complete", "double", "adjacent", "place", "cross", "mix"]) {
    assert.ok(C.inGrade(id, 3) && !C.inGrade(id, 4), id);
    assert.equal(C.levelGrade(id, C.maxLevel(id)), 3, id);
  }
  // Easy games never open early for an older child, whatever was played.
  const older = C.defaultState();
  C.setGrade(older, 3);
  older.levels.bundle = C.maxLevel("bundle");
  assert.ok(!C.isOpen("blitz", 3, older) && !C.openGames(older).includes("blitz"));
  // Grades 3 and 4 have their own levels in every subject's main games.
  for (const id of ["times", "calc", "steps", "compare", "spell", "wordtype"])
    assert.equal(C.levelGrade(id, C.maxLevel(id)), 4, id);
  for (const id of ["merk", "extend", "place", "chart", "calc", "times"])
    assert.equal(C.inGrade(id, 1), false, id);
  for (const grade of available) {
    for (const subject of C.subjectsFor(grade))
      for (const category of C.categoriesFor(subject.id, grade)) {
        assert.ok(category.games.length);
        assert.ok(category.games.every((id) => C.inGrade(id, grade)));
      }
    assert.ok(C.ACTIVITIES.some((x) => !x.together && C.inGrade(x.id, grade)));
  }
  assert.ok(C.ACTIVITIES.every((x) => C.inGrade(x.id, 0)));
  assert.equal(C.levelGrade("clock", 0), 1);
  assert.equal(C.levelGrade("clock", 2), 2);
  assert.equal(C.levelGrade("times", 0), 2);
  assert.equal(C.gradeStart("clock", 1), 0);
  assert.equal(C.gradeStart("clock", 2), 2);
  // A later grade without own levels starts where the game's last grade starts.
  assert.equal(C.gradeStart("clock", 3), 2);
});

test("the grade is only the entry point: progression goes beyond it and below it", () => {
  // No cap: a first grader climbs into the levels of grade 2 …
  assert.equal(C.levelGrade("bundle", C.progress("bundle", 0, true).level), 2);
  assert.equal(C.progress("clock", C.maxLevel("clock"), true).level, C.maxLevel("clock"));
  // … and a second grader who struggles steps down below the grade's start.
  const start = C.gradeStart("clock", 2);
  assert.equal(C.progress("clock", start, false, 1).level, start - 1);
  assert.equal(C.levelGrade("clock", start - 1), 1);

  const state = C.defaultState();
  assert.equal(state.settings.grade, 0);
  state.levels.type = 7;
  assert.equal(C.setGrade(state, 2), true);
  assert.equal(state.settings.grade, 2);
  // Second graders skip the beginner levels, progress above is kept.
  assert.equal(state.levels.clock, C.gradeStart("clock", 2));
  assert.equal(state.levels.times, 0);
  assert.equal(state.levels.type, 7);
  // Going back to grade 1 never lowers a level.
  assert.equal(C.setGrade(state, 1), true);
  assert.equal(state.levels.clock, C.gradeStart("clock", 2));
  assert.equal(C.setGrade(state, 5), false);
  assert.equal(C.setGrade(state, "2"), false);
  assert.equal(state.settings.grade, 1);
  const first = C.defaultState();
  C.setGrade(first, 1);
  assert.ok(C.inGrade(C.recommendedGame(first), 1));
  first.lastPlayed = Object.fromEntries(C.ACTIVITIES.map((x) => [x.id, 10]));
  first.lastPlayed.merk = 1;
  assert.notEqual(C.recommendedGame(first), "merk");
});

test("games of a higher grade open once a related game has passed the child's grade", () => {
  const state = C.defaultState();
  C.setGrade(state, 1);
  assert.ok(!C.openGames(state).includes("place"));
  assert.deepEqual(C.unlockedBy(state, "place"), []);
  // Zahlen-Blick past its grade-1 levels opens the Zahlenhaus in the same category …
  state.levels.bundle = C.gradeStart("bundle", 2);
  assert.deepEqual(C.unlockedBy(state, "place"), ["bundle"]);
  assert.ok(C.isOpen("place", 1, state));
  assert.ok(C.openGames(state).includes("place"));
  // … but not the Merkwörter of German.
  assert.ok(!C.isOpen("merk", 1, state));
  assert.ok(!C.isOpen("place", 1));
  // A category without grade-1 games opens through any game of the subject.
  assert.ok(C.isOpen("times", 1, state));
  assert.ok(C.categoriesFor("mathe", 1, state).some((x) => x.id === "times"));
  assert.ok(C.subjectsFor(1, state).length === C.subjectsFor(1).length);
  // Stepping back down does not close it again: the highest level counts.
  C.recordTask(state, { mode: "bundle", level: state.levels.bundle, startLevel: 0, firstTry: true, mistakes: 0, ms: 1000 }, 5);
  state.levels.bundle = 0;
  assert.ok(C.isOpen("place", 1, state));
  const saved = C.sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(saved.reached.bundle, C.gradeStart("bundle", 2));
  assert.ok(C.isOpen("place", 1, saved));
  // Older saves take the highest level from the level history.
  const old = C.sanitizeState({
    version: 2,
    settings: { grade: 1 },
    stats: { games: { syllables: { tasks: 3, ok: 3, levels: [[1, 0], [2, 5], [3, 1]] } } },
    reached: { syllables: 2, nope: 9, type: "x" },
  });
  assert.deepEqual(old.reached, { syllables: 5 });
  assert.ok(C.isOpen("merk", 1, old));
  assert.ok(C.isOpen("extend", 1, old));
});

test("the grade is stored strictly and old saves keep all games of grade 2", () => {
  assert.equal(C.sanitizeState(null).settings.grade, 0);
  const old = C.sanitizeState({ version: 2, levels: { clock: 0 } });
  assert.equal(old.settings.grade, 2);
  // Old saves keep their levels: the child already has its own progress.
  assert.equal(old.levels.clock, 0);
  assert.equal(C.sanitizeState({ version: 1, settings: { rate: 0.8 } }).settings.grade, 2);
  assert.equal(C.sanitizeState({ version: 2, settings: { grade: 1 } }).settings.grade, 1);
  assert.equal(C.sanitizeState({ version: 2, settings: { grade: 0 } }).settings.grade, 0);
  for (const grade of [5, 9, "1", null, 1.5])
    assert.equal(C.sanitizeState({ version: 2, settings: { grade } }).settings.grade, 0);
  // A first grader may store levels of grade 2.
  const ahead = C.sanitizeState({ version: 2, levels: { clock: 6 }, settings: { grade: 1 } });
  assert.equal(ahead.levels.clock, 6);
  const stats = C.sanitizeState({
    version: 2,
    stats: { grades: { 1: { tasks: 4, ok: 9 }, 2: { tasks: -1 }, 7: { tasks: 3, ok: 1 }, x: 1 } },
  }).stats.grades;
  assert.deepEqual(stats, { 1: { tasks: 4, ok: 4 } });
});

test("statistics count tasks by the grade of their level and the report shows how far the child is", () => {
  const now = Date.UTC(2026, 3, 10, 12);
  const state = C.defaultState();
  C.setGrade(state, 1);
  const task = (mode, level, firstTry = true) => ({
    mode,
    level,
    startLevel: level,
    firstTry,
    mistakes: firstTry ? 0 : 1,
    ms: 4000,
  });
  C.recordTask(state, task("clock", 0), now);
  C.recordTask(state, task("clock", 1), now);
  C.recordTask(state, task("clock", 2, false), now);
  C.recordTask(state, task("times", 0), now);
  assert.deepEqual(state.stats.grades, { 1: { tasks: 2, ok: 2 }, 2: { tasks: 2, ok: 1 } });
  state.levels.clock = 3;
  const report = C.buildReport(state, now);
  assert.equal(report.grade, "1. Klasse");
  const ids = report.games.map((x) => x.id);
  // Games of grade 1, plus a grade-2 game that was played anyway.
  assert.ok(ids.includes("times"));
  assert.ok(!ids.includes("calc"));
  assert.equal(report.games.find((x) => x.id === "clock").grade, 2);
  assert.equal(report.games.find((x) => x.id === "clock").maxLevel, C.maxLevel("clock"));
  const second = report.gradeLevels.find((x) => x.id === 2);
  assert.equal(second.tasks, 2);
  assert.equal(second.rate, 0.5);
  assert.ok(second.games.includes("Uhr lesen"));
  assert.ok(report.strengths.some((x) => x.startsWith("Schon Aufgaben der 2. Klasse") && x.includes("Uhr lesen")));
  for (const area of report.areas) assert.ok(area.progress >= 0 && area.progress <= 1, area.id);
});

test("big numbers: bundling ten makes the next place, the chart reads with zeros", () => {
  const random = seeded(11);
  const noDigits = (text, where) => assert.ok(!/\d/.test(text || ""), `${where}: ${text}`);
  for (let level = 0; level <= C.maxLevel("tenfold"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("tenfold", level, null, random);
      const config = C.LEVELS.tenfold[level];
      noDigits(q.explain.speech, `tenfold/${level}`);
      if (q.kind === "count") {
        assert.ok(q.small >= config.from && q.big <= config.to && q.big > q.small);
        assert.equal(Number(q.answer), 10 ** (q.big - q.small));
      } else {
        assert.ok(q.from >= config.from && q.from + 1 <= config.to);
        const next = C.PLACES[q.from + 1];
        if (q.kind === "name") assert.equal(q.answer, next.name);
        else {
          assert.equal(Number(q.answer), next.value);
          // Typical mistakes: just one piece, a zero too many.
          assert.ok(q.choices.includes(String(C.PLACES[q.from].value)));
        }
      }
    }
  for (let level = 0; level <= C.maxLevel("placetable"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("placetable", level, null, random);
      const config = C.LEVELS.placetable[level];
      noDigits(q.speech, `placetable/${level}`);
      noDigits(q.explain.speech, `placetable/${level}`);
      assert.ok(q.number >= 1 && q.number <= 1000000);
      assert.equal(Number([...q.digits].reverse().join("")), q.number);
      assert.ok(q.places >= q.digits.length && q.places === Math.max(config.places, q.digits.length));
      if (config.digits) assert.ok(config.digits.includes(q.digits.length));
      if (q.kind === "digit") assert.equal(q.answer, String(q.digits[q.at]));
      if (q.kind === "split") {
        assert.ok(q.parts.length >= 2);
        assert.equal(q.parts.reduce((a, b) => a + b, 0), q.number);
        assert.equal(q.answer, String(q.parts[q.gap]));
      }
      if (q.kind === "read" || q.kind === "compose") {
        assert.equal(q.answer, String(q.number));
        // A forgotten zero is always among the cards.
        if (String(q.number).includes("0")) assert.ok(q.choices.includes(q.zeroSlip), `${q.number}`);
      }
    }
  const q = C.makeQuestion("placetable", 6, null, seeded(3));
  assert.equal(q.shown, C.formatNumber(q.number));
});

test("laying big numbers: bundling, unbundling and tasks that need it", () => {
  // 99 + 1: two bundles in a row; 100 − 1: two unbundles.
  assert.deepEqual(C.layStep([9, 9, 0], 0, 1, 3), {
    dots: [0, 0, 1],
    events: [{ type: "bundle", from: 0 }, { type: "bundle", from: 1 }],
  });
  assert.deepEqual(C.layStep([0, 0, 1], 0, -1, 3), {
    dots: [9, 9, 0],
    events: [{ type: "unbundle", from: 2 }, { type: "unbundle", from: 1 }],
  });
  assert.deepEqual(C.layStep({ 0: 2, 1: 0, 2: 0 }, 1, 1, 3), { dots: [2, 1, 0], events: [] });
  // No column left, nothing to take, above a million.
  assert.equal(C.layStep([9, 9, 9], 0, 1, 3), null);
  assert.equal(C.layStep([0, 0, 0], 1, -1, 3), null);
  assert.equal(C.layStep([0, 0, 0, 0, 0, 0, 1], 0, 1, 7), null);
  assert.equal(C.layValue([2, 5, 0, 3]), 3052);
  const random = seeded(21);
  let bundled = 0;
  for (let level = 0; level <= C.maxLevel("lay"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("lay", level, null, random);
      const config = C.LEVELS.lay[level];
      assert.equal(q.start.length, config.places);
      assert.ok(q.target.length <= config.places, `${q.number}`);
      assert.equal(C.layValue(q.target), q.number);
      assert.ok(q.number >= 1 && q.number <= 1000000);
      assert.ok(!/\d/.test(q.explain.speech));
      if (q.kind === "change") {
        assert.equal(C.layValue(q.start), q.startNumber);
        assert.equal(q.number - q.startNumber, q.delta);
        assert.ok(config.change.includes(q.delta));
        // One + or − in the right column gives the answer, with bundling if needed.
        const step = C.layStep(q.start, q.at, Math.sign(q.delta), q.places);
        assert.equal(C.layValue(step.dots), q.number);
        assert.equal(step.events.length > 0, q.bundled);
        if (q.bundled) bundled++;
      } else {
        assert.ok(q.start.every((d) => d === 0));
        if (config.digits) assert.ok(config.digits.includes(String(q.number).length));
      }
    }
  assert.ok(bundled > 20, "many change tasks need bundling");
});

test("mental arithmetic up to 20: workbook kinds, slips and spoken words", () => {
  const random = seeded(23);
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 80; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  // An equation from "parts" with the answer in the gap holds.
  const holds = (parts, answer) => {
    const filled = parts.map((x) => (x === null ? Number(answer) : x));
    const sides = [];
    let current = [];
    for (const x of filled) {
      if (x === "=") {
        sides.push(current);
        current = [];
      } else current.push(x);
    }
    sides.push(current);
    const value = (terms) => terms.reduce((sum, x, i) => (i % 2 ? sum : terms[i - 1] === "−" ? sum - x : sum + x), 0);
    return sides.every((side) => value(side) === value(sides[0]));
  };
  each("blitz", (q, config) => {
    assert.ok(!/\d/.test(q.speech) && !/[+−=]/.test(q.speech), q.speech);
    assert.ok(!/\d/.test(q.explain.speech), q.explain.speech);
    assert.ok(config.ops.includes(q.kind));
    if (q.kind === "terms") {
      const symbol = q.left.value < q.right.value ? "<" : q.left.value > q.right.value ? ">" : "=";
      assert.equal(q.answer, symbol);
      assert.ok(Math.abs(q.left.value - q.right.value) <= 2);
      return;
    }
    assert.ok(holds(q.parts, q.answer), q.parts.join(" "));
    assert.ok(q.result >= 1 && q.result <= 20);
    const ones = q.a % 10;
    if (q.kind === "plusCross") assert.ok(q.a < 10 && q.b < 10 && q.result > 10);
    if (q.kind === "plusTeen") assert.ok(q.result > 10 && (q.a % 10) + (q.b % 10) < 10);
    if (q.kind === "minusCross") assert.ok(q.a > 10 && ones < q.b && q.result < 10);
    if (q.kind === "minusTeen") assert.ok(q.a > 10 && (q.b > 10 || ones >= q.b));
    if (q.kind === "plus01") assert.ok([0, 1, 10].includes(q.special) && [q.a, q.b].includes(q.special));
    if (q.kind === "minusHalf" && q.sub === "half") assert.equal(q.a, 2 * q.b);
    // Typical slips are on the cards: the ten forgotten, 13 − 5 = 12.
    if (q.kind === "plusCross") assert.ok(q.choices.includes(String(q.result - 10)));
    if (q.kind === "minusCross") assert.ok(q.choices.includes(String(10 + q.b - ones)));
  });
  each("complete", (q, config) => {
    assert.ok(config.targets.includes(q.target));
    assert.equal(q.a + Number(q.answer), q.target);
    assert.ok(q.a >= 1 && Number(q.answer) >= 1);
    if (config.from === "teen") assert.ok(q.a > 10);
    if (config.from === "small") assert.ok(q.a < 10);
    // To 9: the partner to 10 is the typical slip.
    if (q.target === 9) assert.ok(q.choices.includes(String(10 - q.a)));
    assert.ok(!/\d/.test(q.speech + q.explain.speech));
  });
  each("double", (q, config) => {
    assert.ok(config.asks.includes(q.ask));
    const answer = Number(q.answer);
    if (q.ask === "double") assert.equal(answer, 2 * q.n);
    if (q.ask === "half") assert.equal(2 * answer, q.n);
    if (q.ask === "near") assert.ok(holds(q.parts, q.answer) && Math.abs(q.a - q.b) === 1);
    assert.ok(Math.max(q.n, answer) <= config.max);
    // The number itself is never a card.
    if (q.ask !== "near") assert.ok(!q.choices.includes(String(q.n)));
    assert.ok(!/\d/.test(q.speech + q.explain.speech));
  });
  each("family", (q, config) => {
    assert.ok(config.asks.includes(q.ask));
    assert.equal(q.a + q.b, q.s);
    assert.ok(q.s <= config.max);
    if (q.ask === "findSwap") {
      assert.equal(q.answer, `${q.b} + ${q.a}`);
      assert.ok(!q.choices.includes(`${q.a} + ${q.b}`));
    }
    if (q.ask === "findInverse") {
      assert.equal(q.answer, q.fromPlus ? `${q.s} − ${q.b}` : `${q.a} + ${q.b}`);
      // The other task of the family would also undo it in a way: never offered.
      assert.ok(!q.choices.includes(q.fromPlus ? `${q.s} − ${q.a}` : `${q.b} + ${q.a}`));
    }
    if (q.known) for (const choice of q.choices) assert.ok(q.say[choice] && !/\d|[+−]/.test(q.say[choice]));
    else assert.ok(holds(q.parts, q.answer) && (!q.check || holds(q.check, q.answer)));
    assert.ok(!/\d/.test(q.speech + q.explain.speech));
  });
});

test("grade 3: completing to 100, das Doppelte und die Hälfte, Rechen-Mix with gaps", () => {
  const random = seeded(31);
  const each = (mode, from, check) => {
    for (let level = from; level <= C.maxLevel(mode); level++)
      for (let i = 0; i < 80; i++) check(C.makeQuestion(mode, level, null, random), C.LEVELS[mode][level]);
  };
  const spoken = (q) =>
    [q.speech, q.explain.speech, q.tip?.speech, q.help?.speech, q.help2?.speech].filter(Boolean).join(" ");
  const steps = (q) => {
    assert.ok(q.tip && q.help, q.mode);
    // Signs go to the voice as words (a colon ending a phrase is fine).
    assert.ok(!/\d|[+−·=]| : |\bEins Zehner/.test(spoken(q)), spoken(q));
  };
  each("complete", C.gradeStart("complete", 3), (q, config) => {
    assert.equal(q.a + q.b, q.target);
    assert.ok(q.target >= 50 && q.a >= 10 && q.b >= 2);
    if (config.from === "tens") assert.equal(q.a % 10, 0);
    // The digits each completed to 10 (37 + 73) is the typical slip.
    else assert.ok(q.choices.includes(String(q.b + 10)));
    steps(q);
  });
  each("double", C.gradeStart("double", 3), (q, config) => {
    const answer = Number(q.answer);
    const tens = Math.floor(q.n / 10);
    if (q.ask === "double") {
      assert.equal(answer, 2 * q.n);
      assert.equal(q.n % 10 >= 5, config.carry);
    } else {
      assert.equal(2 * answer, q.n);
      // With carry the tens are odd: 70 → 35, 74 → 37.
      assert.equal(tens % 2 === 1, config.carry);
    }
    assert.ok(q.n >= 11 && answer <= 100);
    steps(q);
  });
  const value = (x, op, y) => ({ "+": x + y, "−": x - y, "·": x * y, ":": x / y })[op];
  each("mix", 0, (q, config) => {
    assert.ok(config.ops.includes(q.op));
    const [x, op, y, , z] = q.parts.map((part) => (part === null ? Number(q.answer) : part));
    assert.equal(value(x, op, y), z, q.parts.join(" "));
    assert.ok([x, y, z].every((n) => Number.isInteger(n) && n >= 1 && n <= 100));
    assert.equal(q.gapAt === 4, !q.op.endsWith("Gap"));
    if (["times", "divide", "timesGap", "divGap"].includes(q.op)) assert.ok(op === "·" || op === ":");
    else assert.ok(op === "+" || op === "−");
    steps(q);
  });
});

test("bead frame, packets and dot pictures follow the workbook pages", () => {
  const random = seeded(23);
  const calc = (x, op, y) => (op === "+" ? x + y : x - y);
  const term = (text) => {
    const [x, op, y] = text.split(" ");
    return calc(Number(x), op, Number(y));
  };
  for (let level = 0; level <= C.maxLevel("abacus"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.abacus[level];
      const q = C.makeQuestion("abacus", level, null, random);
      assert.equal(q.rows * 10, config.max);
      if (q.ask === "read") assert.equal(q.beads, Number(q.answer));
      if (q.ask === "read") assert.ok(q.choices.every((x) => Number(x) >= 1 && Number(x) <= config.max));
      if (q.ask === "set") {
        assert.deepEqual(q.start, { tens: 0, ones: 0 });
        assert.equal(q.target.tens * 10 + q.target.ones, Number(q.answer));
      }
      if (q.ask === "task") {
        // The added beads stay in the row: no crossing, and every card is a plus task.
        assert.ok((q.a % 10) + q.b <= 10 && q.a % 10 > 0);
        assert.equal(q.answer, `${q.a} + ${q.b}`);
        assert.ok(q.choices.every((x) => /^\d+ \+ \d+$/.test(x) && term(x) <= config.max));
        assert.equal(q.say[q.answer], C.numberWord(q.a) + " plus " + C.numberWord(q.b));
      }
      if (q.ask === "toTen") {
        const [n, op, , , ten] = q.parts;
        assert.equal(ten % 10, 0);
        assert.equal(calc(n, op, Number(q.answer)), ten);
        assert.equal(Math.abs(ten - n) < 10, true);
      }
      if (q.ask === "pattern") {
        const ones = q.back ? q.k : 10 - q.k;
        for (const n of q.examples) assert.equal(n % 10, ones);
        // Exactly one card fits the rule, and it is not one of the examples.
        assert.deepEqual(q.choices.filter((x) => Number(x) % 10 === ones), [q.answer]);
        assert.ok(!q.examples.includes(Number(q.answer)));
      }
    }
  for (let level = 0; level <= C.maxLevel("packets"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("packets", level, null, random);
      const max = C.LEVELS.packets[level].max || 100;
      if (q.parts) {
        const [a, op, b] = q.parts;
        assert.equal(calc(a, op, b), Number(q.answer));
        // No crossing: the ones work like the small sister.
        assert.ok(op === "+" ? (a % 10) + b <= 9 : a % 10 > b);
        if (q.ask === "sister") assert.ok(q.known.text.startsWith(`${a % 10} ${op} ${b} = `));
        assert.ok(q.choices.every((x) => Number(x) >= 1 && Number(x) <= max));
      }
      if (q.rows) {
        // Every row of a packet keeps its ones; the tens grow.
        const rows = q.rows.map((row) => row.map((x, k) => (x === null ? (q.ask === "fit" ? null : Number(q.answer)) : x)));
        for (const [a, op, b, , r] of rows) {
          assert.equal(calc(a, op, b), r);
          assert.equal(a % 10, q.s);
          assert.equal(b, q.b);
        }
        assert.equal(rows[0][0], q.s);
        for (let k = 1; k < rows.length; k++) assert.ok(rows[k][0] > rows[k - 1][0]);
      }
      if (q.ask === "fit") {
        // Only the right card has the same ones, the same sign and number.
        const fits = (x) => {
          const [a, op, b] = x.split(" ");
          return Number(a) % 10 === q.s && op === q.rows[0][1] && Number(b) === q.b;
        };
        assert.deepEqual(q.choices.filter(fits), [q.answer]);
        assert.ok(!q.rows.some((row) => `${row[0]} ${row[1]} ${row[2]}` === q.answer));
      }
    }
  for (let level = 0; level <= C.maxLevel("dots"); level++)
    for (let i = 0; i < 40; i++) {
      const config = C.LEVELS.dots[level];
      const q = C.makeQuestion("dots", level, null, random);
      const max = config.max || 100;
      assert.equal(q.tasks.length, 5);
      assert.equal(new Set(q.choices).size, config.choices);
      assert.deepEqual(q.order, q.tasks.map((t) => String(t.result)));
      for (const t of q.tasks) {
        assert.ok(config.ops.includes(t.op));
        assert.equal(calc(t.a, t.minus ? "-" : "+", t.b), t.result);
        assert.ok(t.result >= 1 && t.result <= max);
        const crossed = Math.floor(t.a / 10) !== Math.floor(t.result / 10);
        if (t.op === "+" || t.op === "-") assert.ok(!crossed && t.result % 10 !== 0, t.text);
        if (t.op.startsWith("cross")) assert.ok(crossed && t.result % 10 !== 0, t.text);
        assert.ok(t.speech && t.tip.speech && t.help.speech);
      }
      // The results are the first dots, on the corners of the shape, in order.
      q.order.forEach((value, k) => {
        assert.equal(q.dots[k].value, value);
        assert.deepEqual([q.dots[k].x, q.dots[k].y], q.path[k]);
      });
      // Dots never overlap (a button is about 16 units wide).
      for (const a of q.dots)
        for (const b of q.dots) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 16, q.shape);
    }
  // Two pictures in a row never have the same shape.
  let previous = null;
  for (let i = 0; i < 30; i++) {
    const q = C.makeQuestion("dots", 3, previous, random);
    assert.notEqual(q.shape, previous?.shape);
    previous = q;
  }
});

test("articles and plurals: right forms, typical slips, one right card", () => {
  const random = seeded(31);
  const icons = C.NOUNS.map((x) => x.icon);
  assert.equal(new Set(icons).size, icons.length);
  for (const noun of C.NOUNS) {
    assert.ok(["der", "die", "das"].includes(noun.article), noun.word);
    assert.ok(noun.group === null || C.NOUN_GROUPS[noun.group], noun.word);
    assert.ok(/^[A-ZÄÖÜ]/.test(noun.word) && /^[A-ZÄÖÜ]/.test(noun.plural), noun.word);
  }
  const byWord = Object.fromEntries(C.NOUNS.map((x) => [x.word, x]));
  for (let level = 0; level <= C.maxLevel("article"); level++)
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("article", level, null, random);
      const noun = byWord[q.word];
      if (q.ask === "group") {
        assert.equal(q.answer, noun.group);
        assert.deepEqual([...q.choices].sort(), Object.keys(C.NOUN_GROUPS).sort());
      } else if (q.ask === "indefinite") assert.equal(q.answer, noun.article === "die" ? "eine" : "ein");
      else {
        // In the plural the article is always die.
        assert.equal(q.answer, q.plural ? "die" : noun.article);
        assert.equal(q.shown, q.plural ? noun.plural : noun.word);
        if (q.plural) assert.notEqual(noun.plural, noun.word);
        // Without a picture "Mädchen" could be das (one) or die (many).
        if (!q.picture) assert.notEqual(noun.plural, noun.word, q.word);
      }
    }
  for (let level = 0; level <= C.maxLevel("plural"); level++)
    for (let i = 0; i < 60; i++) {
      const config = C.LEVELS.plural[level];
      const q = C.makeQuestion("plural", level, null, random);
      const noun = byWord[q.word];
      // Words with the same form in both (Mädchen) or an -s plural after a vowel are never asked.
      assert.notEqual(noun.plural, noun.word);
      assert.ok(!/[aiouy]$/.test(noun.word), noun.word);
      if (config.umlaut) assert.ok(/[äöü]/i.test(noun.plural) && !/[äöü]/i.test(noun.word), noun.word);
      if (q.ask === "count") assert.equal(q.answer, q.many ? noun.plural : noun.word);
      if (q.ask === "plural") {
        assert.equal(q.answer, noun.plural);
        // A noun's real plural never shows up as a slip of another card.
        assert.equal(q.choices.filter((x) => x === noun.plural).length, 1);
      }
      if (q.ask === "singular") assert.equal(q.answer, noun.word);
      // Made-up umlauts stay readable: never Boöte or Pöliziste, never Bienee.
      if (q.ask !== "count")
        for (const card of q.choices) {
          assert.ok(!/[aeiou][öü]|[eiou]ä|ee$/i.test(card) || card === q.answer, card);
          // Only the stressed vowel changes.
          if (noun.word === "Polizist") assert.ok(!/ö/.test(card), card);
        }
      if (q.ask === "withArticle") {
        assert.equal(q.answer, `die ${noun.plural}`);
        assert.equal(q.choices.filter((x) => x.startsWith("die ") && x.endsWith(` ${noun.plural}`)).length, 1);
      }
    }
});

test("garden discoveries open one a day, with stars of that day, never all at once", () => {
  const state = C.defaultState();
  const day = (d, h = 10) => new Date(2026, 5, d, h).getTime();
  const earn = (now, stars) => {
    for (let i = 0; i < stars; i++) {
      C.recordTask(state, { mode: "count", level: 0, startLevel: 0, firstTry: true, mistakes: 0, ms: 1000 }, now);
      state.stars++;
      state.totalStars++;
    }
  };
  // Stars of the day, but not enough in total yet.
  earn(day(1), C.DISCOVER_DAILY);
  assert.ok(C.DISCOVERIES[0].at > state.totalStars);
  assert.equal(C.discoverStep(state, day(1)), null);
  assert.equal(C.discoverNext(state, day(1)).total, C.DISCOVERIES[0].at - state.totalStars);
  state.totalStars = 1000;
  // Plenty of stars in total, but the stars of today count.
  const fresh = day(2);
  assert.equal(C.discoverStep(state, fresh), null);
  earn(fresh, C.DISCOVER_DAILY - 1);
  assert.equal(C.discoverStep(state, fresh), null);
  assert.equal(C.discoverNext(state, fresh).today, 1);
  earn(fresh, 1);
  assert.equal(C.discoverStep(state, fresh).id, C.DISCOVERIES[0].id);
  assert.equal(state.discover.stage, 1);
  // Only one step per day, however much the child plays.
  earn(fresh, 50);
  assert.equal(C.discoverStep(state, fresh), null);
  assert.equal(C.discoverNext(state, fresh).tomorrow, true);
  // The next day (even after a pause of a week) opens the next one.
  earn(day(9), C.DISCOVER_DAILY);
  assert.equal(C.discoverStep(state, day(9)).id, C.DISCOVERIES[1].id);
  // Thresholds rise; every step names a known feature.
  for (let i = 1; i < C.DISCOVERIES.length; i++) assert.ok(C.DISCOVERIES[i].at > C.DISCOVERIES[i - 1].at);
  for (const visitor of C.VISITORS) assert.ok(C.DISCOVERIES.some((x) => x.id === visitor.from), visitor.id);
  for (const recipe of C.RECIPES) assert.ok(C.DISCOVERIES.some((x) => x.id === recipe.from), recipe.id);
  // Saved and sanitized strictly.
  const clean = C.sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(clean.discover, state.discover);
  assert.deepEqual(C.sanitizeState({ version: 2, discover: { stage: 999, day: "x" } }).discover, {
    stage: C.DISCOVERIES.length,
    day: "",
  });
});

test("visitors come by weather and garden, stay for their window and fill the album", () => {
  const state = C.defaultState();
  const at = new Date(2026, 6, 1, 12).getTime();
  assert.equal(C.visitorAt(state, at), null);
  state.discover.stage = C.DISCOVERIES.length;
  const seen = new Set();
  let some = 0;
  for (let w = 0; w < 600; w++) {
    const now = at + w * 10 * 60000;
    const visitor = C.visitorAt(state, now);
    if (!visitor) continue;
    some++;
    seen.add(visitor.id);
    // The same visitor during its whole window.
    assert.equal(C.visitorAt(state, now + 9 * 60000)?.id, visitor.id);
    assert.ok(visitor.x >= 10 && visitor.x <= 90 && visitor.y >= 15 && visitor.y <= 70);
  }
  assert.ok(some > 300 && some < 500, String(some));
  // Over a few days every visitor shows up at least once.
  assert.equal(seen.size, C.VISITORS.length);
  // Collecting: new, then gone for this window, again later.
  let now = at;
  while (!C.visitorAt(state, now)) now += 10 * 60000;
  const visitor = C.visitorAt(state, now);
  assert.equal(C.collectVisitor(state, now), "new");
  assert.equal(state.album[visitor.id], 1);
  assert.equal(C.visitorAt(state, now), null);
  assert.equal(C.collectVisitor(state, now), "gone");
  // Weather: rain waters dry beds, snow only in winter.
  for (let h = 0; h < 2000; h++) {
    const time = new Date(2026, 0, 1).getTime() + h * 3600000;
    const weather = C.weatherAt(time);
    assert.ok(["sun", "cloud", "rain", "snow"].includes(weather));
    if (weather === "snow") assert.equal(C.seasonAt(time), "winter");
    if (weather === "rain") assert.notEqual(C.seasonAt(time), "winter");
  }
  assert.equal(C.seasonAt(new Date(2026, 3, 1).getTime()), "spring");
  assert.equal(C.daytimeAt(new Date(2026, 3, 1, 22).getTime()), "night");
});

test("the kitchen turns foods into dishes; a wrong mix keeps everything", () => {
  const state = C.defaultState();
  state.food = { salad: 1, carrot: 3, apple: 1 };
  assert.equal(C.cook(state, ["salad", "carrot"]).result, "nothing");
  state.discover.stage = C.DISCOVERIES.findIndex((x) => x.id === "kitchen") + 1;
  assert.equal(C.cook(state, ["carrot", "apple"]).result, "nothing");
  assert.deepEqual(state.food, { salad: 1, carrot: 3, apple: 1 });
  // Recipes of later steps are not known yet; nothing is used up.
  assert.equal(C.cook(state, ["carrot", "carrot", "apple"]).result, "locked");
  assert.deepEqual(state.food, { salad: 1, carrot: 3, apple: 1 });
  assert.equal(C.cook(state, ["salad", "salad"]).result, "missing");
  const bowl = C.cook(state, ["carrot", "salad"]);
  assert.equal(bowl.result, "dish");
  assert.equal(bowl.first, true);
  assert.deepEqual(state.food, { carrot: 2, apple: 1, bowl: 1 });
  assert.deepEqual(state.recipes, ["bowl"]);
  // Dishes feed Momo more than raw food.
  state.pet = { full: 20, joy: 20, updatedAt: 1 };
  assert.ok(["eaten", "wish"].includes(C.feedPet(state, "bowl", 1)));
  assert.ok(state.pet.full >= 20 + C.RECIPES[0].full);
  assert.equal(state.food.bowl, undefined);
  // Every recipe uses known crops and is unique.
  const keys = C.RECIPES.map((x) => [...x.needs].sort().join());
  assert.equal(new Set(keys).size, keys.length);
  for (const recipe of C.RECIPES) for (const id of recipe.needs) assert.ok(C.CROPS.some((c) => c.id === id));
  // Dishes and recipes survive a reload; unknown ones are dropped.
  state.food.cake = 2;
  const clean = C.sanitizeState({ ...JSON.parse(JSON.stringify(state)), recipes: ["bowl", "nope"], food: { cake: 2, nope: 1 } });
  assert.deepEqual(clean.recipes, ["bowl"]);
  assert.deepEqual(clean.food, { cake: 2 });
});

test("a mix that gives nothing tells what the next recipe needs", () => {
  const now = new Date(2026, 5, 10, 10).getTime();
  const today = C.dayKey(now);
  const stage = (id) => C.DISCOVERIES.findIndex((x) => x.id === id) + 1;
  const state = C.defaultState();
  const hint = (stars, at, todayOk = 0, day = "") => {
    state.discover = { stage: stage(at), day };
    state.totalStars = stars;
    state.stats.days = { [today]: { tasks: todayOk, ok: todayOk } };
    return C.recipeHint(state, now);
  };
  // The shake (100 stars) is the next step after "visitors2".
  assert.match(hint(97, "visitors2", 2), /^Hol heute noch 4 Sterne\./);
  assert.match(hint(97, "visitors2", 5), /^Hol heute noch 3 Sterne\./);
  assert.match(hint(99, "visitors2", 5), /^Hol heute noch 1 Stern\./);
  assert.match(hint(60, "visitors2", 0), /^Sammle noch 40 Sterne\./);
  // A step opened today: the next one comes tomorrow at the earliest.
  assert.match(hint(97, "visitors2", 9, today), /^Hol morgen 6 Sterne\./);
  assert.match(hint(80, "visitors2", 9, today), /^Sammle noch 20 Sterne\./);
  // Two steps to go (kitchen → visitors2 → shake).
  assert.match(hint(60, "kitchen"), /^Sammle noch 40 Sterne, an 2 Tagen\./);
  assert.match(hint(100, "kitchen"), /^Hol an 2 Tagen je 6 Sterne\./);
  assert.match(hint(100, "kitchen", 9, today), /^Hol ab morgen an 2 Tagen je 6 Sterne\./);
  for (const text of [hint(60, "kitchen"), hint(97, "visitors2", 2)]) assert.match(text, /neues Rezept/);
  // All recipes known: nothing to tell.
  assert.equal(hint(9999, "pie"), null);
  // Every number said is right: the hint is reachable by following it.
  const follow = C.defaultState();
  follow.discover = { stage: stage("visitors2"), day: "" };
  follow.totalStars = 97;
  follow.stats.days = { [today]: { tasks: 2, ok: 2 } };
  follow.totalStars += 4;
  follow.stats.days[today].ok += 4;
  assert.equal(C.discoverStep(follow, now).id, "shake");
});

test("playing with Momo: hiding spots grow, carrots keep a record, ball games teach tricks", () => {
  const state = C.defaultState();
  state.discover.stage = C.DISCOVERIES.findIndex((x) => x.id === "hide") + 1;
  assert.equal(C.hideSpots(state).length, 3);
  C.foundMomo(state, 1);
  assert.equal(state.play.found, 1);
  assert.equal(C.pickedCarrots(state, 7, 1), true);
  assert.equal(C.pickedCarrots(state, 5, 1), false);
  assert.equal(state.play.best, 7);
  state.wardrobe.owned.push("ball");
  for (let i = 0; i < 10; i++) C.playPet(state, 1);
  assert.equal(state.play.balls, 10);
  assert.deepEqual(C.learnedTricks(state), []);
  state.discover.stage = C.DISCOVERIES.length;
  assert.deepEqual(C.learnedTricks(state).map((x) => x.id), ["roll", "wave"]);
  assert.equal(C.hideSpots(state).length, 5);
  const clean = C.sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(clean.play, state.play);
});

test("ABC words: cards in ABC order, the deciding letter is marked", () => {
  const icons = C.ABC_WORDS.map((x) => x.icon).filter(Boolean);
  assert.equal(new Set(icons).size, icons.length, "icons are unique");
  assert.equal(new Set(C.ABC_WORDS.map((x) => x.word)).size, C.ABC_WORDS.length);
  for (const { word } of C.ABC_WORDS) assert.match(word, /^[A-Z][a-z]+$/, word);
  const random = seeded(31);
  C.LEVELS.abcwords.forEach((config, level) => {
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("abcwords", level, null, random);
      assert.equal(q.order.length, config.count);
      assert.equal(new Set(q.order).size, q.order.length);
      assert.deepEqual([...q.order].sort(), q.order);
      assert.deepEqual([...q.cards].sort(), q.order);
      assert.notDeepEqual(q.cards, q.order, "the cards are mixed up");
      assert.equal(q.speech, null);
      if (config.picture) for (const word of q.order) assert.ok(q.icons[word], word);
      const starts = q.order.map((x) => x.slice(0, config.prefix || 1).toLowerCase());
      if (config.prefix && !config.pair) {
        // All share their start; the next letter decides and differs.
        assert.equal(new Set(starts).size, 1, q.answer);
        const next = q.order.map((x) => x[config.prefix]);
        assert.equal(new Set(next).size, next.length);
        for (const word of q.order) assert.equal(q.marks[word], config.prefix);
      } else if (config.pair) {
        // Exactly two share the start, the others differ in the first letter.
        assert.equal(new Set(starts).size, config.count - 1, q.answer);
        assert.equal(new Set(q.order.map((x) => x[0])).size, config.count - 1);
      } else {
        assert.equal(new Set(q.order.map((x) => x[0])).size, config.count);
        for (const word of q.order) assert.equal(q.marks[word], 0);
      }
      // The ABC strip holds every marked letter.
      for (const word of q.order) assert.ok(q.help.includes(word[q.marks[word]].toUpperCase()));
      assert.equal(Boolean(q.explain), Boolean(config.prefix || config.pair));
    }
  });
});

test("Groß oder klein: the lower-case sentence hides exactly the capitals", () => {
  const random = seeded(17);
  C.LEVELS.capital.forEach((config, level) => {
    const seen = { E: 0, tricky: 0 };
    for (let i = 0; i < 80; i++) {
      const q = C.makeQuestion("capital", level, null, random);
      const words = q.speech.split(" ").map((x) => x.replace(/[.,!?]$/, ""));
      assert.equal(q.tokens.length, words.length);
      assert.ok(q.answers.length >= config.min && q.answers.length <= config.max, `${level}: ${q.speech}`);
      q.tokens.forEach((token, index) => {
        assert.equal(token.word, words[index]);
        const capital = token.word[0] !== token.word[0].toLowerCase();
        assert.equal(token.tappable, index > 0 || Boolean(config.start));
        // Every tapped word is shown in lower case; the right ones are the capitals.
        if (token.tappable) {
          assert.equal(token.shown, token.word.toLowerCase());
          assert.equal(q.answers.includes(String(index)), capital, token.word);
        } else assert.equal(token.shown, token.word);
        if (index > 0 && token.type === "E") {
          assert.ok(config.names, q.speech);
          seen.E++;
        }
        if (index > 0 && ["Nv", "Ng"].includes(token.type)) {
          assert.ok(config.tricky, q.speech);
          seen.tricky++;
        }
      });
      assert.deepEqual(q.taps, q.tokens.flatMap((x, k) => (x.tappable ? [String(k)] : [])));
      // The adults' reading text shows the sentence as the child sees it.
      for (const index of q.answers) assert.ok(!q.cue.includes(q.tokens[index].word), q.cue);
      assert.ok(q.explain.text.length > 0);
    }
    if (config.names) assert.ok(seen.E > 0, `level ${level} asks names`);
    if (config.tricky) assert.ok(seen.tricky > 0, `level ${level} asks verbs used as nouns`);
  });
});

test("brief speech is an adult setting, off by default and stored strictly", () => {
  assert.equal(C.defaultState().settings.brief, false);
  assert.equal(C.sanitizeState({ version: 2, settings: { brief: true } }).settings.brief, true);
  assert.equal(C.sanitizeState({ version: 2, settings: { brief: "ja" } }).settings.brief, false);
});

test("el, en oder er: endings and misspellings are shown, the word is clapped", () => {
  const icons = C.ENDING_WORDS.map((x) => x.icon).filter(Boolean);
  assert.equal(new Set(icons).size, icons.length, "icons are unique");
  for (const item of C.ENDING_WORDS) {
    assert.ok(["el", "en", "er"].includes(item.end), item.word);
    assert.equal(item.syllables.join(""), item.word);
    // Every syllable can be spoken without the voice naming a letter.
    for (const syllable of item.syllables) assert.ok(syllable.length >= 2, item.word);
  }
  const random = seeded(23);
  C.LEVELS.ending.forEach((config, level) => {
    const asks = new Set();
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("ending", level, null, random);
      asks.add(q.ask);
      assert.equal(q.speech, q.word);
      assert.ok(q.choices.includes(q.answer));
      if (config.picture) assert.ok(q.icon, q.word);
      if (q.ask === "ending") {
        assert.deepEqual([...q.choices].sort(), ["el", "en", "er"]);
        assert.equal(q.stem + q.answer, q.word);
        // Without a picture only one card may make a word (not unten – unter).
        if (!q.picture)
          assert.ok(!C.ENDING_WORDS.some((x) => x.stem.toLowerCase() === q.stem.toLowerCase() && x.word !== q.word), q.word);
      } else {
        // Without the e (Vogl) and with the letters swapped (Vogle).
        assert.equal(q.answer, q.word);
        const end = q.word.slice(-2);
        assert.deepEqual(
          [...q.choices].sort(),
          [q.word, q.stem + end[1], q.stem + end[1] + end[0]].sort(),
        );
      }
      assert.ok(!q.explain.speech.match(/\b(el|en|er)\b/), q.explain.speech);
    }
    assert.deepEqual([...asks].sort(), config.ask === "both" ? ["ending", "word"] : [config.ask]);
  });
});

test("new games are marked until the child opens them once", () => {
  const ids = C.ACTIVITIES.map((x) => x.id);
  const fresh = (state) => ids.filter((id) => C.isNew(state, id));
  // A new save knows every game; nothing is marked.
  assert.deepEqual(fresh(C.defaultState()), []);
  assert.deepEqual(fresh(C.sanitizeState(null)), []);
  // Saves from before the mark: the games added with it are new, unless played.
  assert.deepEqual(fresh(C.sanitizeState({ version: 2 })), ["abcwords", "capital", "ending"]);
  const old = C.sanitizeState({ version: 2, lastPlayed: { capital: 5 } });
  assert.deepEqual(fresh(old), ["abcwords", "ending"]);
  C.markSeen(old, "ending");
  C.markSeen(old, "ending");
  const stored = C.sanitizeState(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(fresh(stored), ["abcwords"]);
  // Stored strictly: unknown ids drop out; a game added later is new.
  const later = C.sanitizeState({ version: 2, seen: ids.filter((id) => id !== "tense").concat("bogus") });
  assert.deepEqual(fresh(later), ["tense"]);
  assert.ok(!later.seen.includes("bogus"));
});

test("review fixes: spoken numbers, number line to 20, no empty steps", () => {
  assert.equal(C.numberWord(1100), "tausendeinhundert");
  assert.equal(C.numberWord(7100), "siebentausendeinhundert");
  assert.equal(C.numberWord(23150), "dreiundzwanzigtausendeinhundertfünfzig");
  assert.equal(C.numberWord(1000), "tausend");
  assert.equal(C.numberWord(2099), "zweitausendneunundneunzig");
  const random = seeded(77);
  // Level 0 of the number line is the grade-1 entry: it stays within 0 to 20.
  for (let i = 0; i < 200; i++) {
    const q = C.makeQuestion("line", 0, null, random);
    assert.equal(q.from, 0);
    assert.ok(Number(q.answer) > 0 && Number(q.answer) < 20, q.answer);
  }
  // "ein Meter", "ein Zehner", "ein Ding": never "eins" before a noun ("eins Komma fünf" is fine).
  const speechOf = (value) => JSON.stringify(value ?? "");
  for (const mode of ["units", "double", "packets", "venn", "times", "complete", "cross"])
    for (let level = 0; level <= C.maxLevel(mode); level++) {
      let previous = null;
      for (let i = 0; i < 300; i++) {
        const q = C.makeQuestion(mode, level, previous, random);
        previous = q;
        const spoken = [q.speech, q.explain?.speech, q.tip?.speech, q.help?.speech, q.help2?.speech].map(speechOf).join(" ");
        assert.ok(!/(?<!Komma )\beins (Meter|Euro|Zehner|Einer|Ding|Kilometer|Kilogramm|Liter)/i.test(spoken), `${mode} ${level}: ${spoken}`);
        // No step that adds or takes nothing.
        const shown = [q.explain?.text, q.help?.text, q.help2?.text].join(" ");
        assert.ok(!/[+−] 0\b/.test(shown), `${mode} ${level}: ${shown}`);
      }
    }
  // A 2 · 2 field is 2 + 2 as well, so that card is not offered as wrong.
  for (let i = 0; i < 400; i++) {
    const q = C.makeQuestion("times", 1, null, random);
    if (q.answer === "2 · 2") assert.ok(!q.choices.includes("2 + 2"));
  }
});

test("review fixes: Merkwörter have plain words as contrast, lengthening asks p too", () => {
  const random = seeded(78);
  const special = /[cqvxy]/i;
  C.LEVELS.merk.forEach((config, level) => {
    const plain = new Set();
    for (let i = 0; i < 200; i++) {
      const q = C.makeQuestion("merk", level, null, random);
      plain.add(Boolean(C.MERK_RULES[q.rule].plain));
      // A plain word is written as it sounds: its answer has no special letter.
      assert.equal(special.test(q.answer), !C.MERK_RULES[q.rule].plain, q.word);
    }
    // The first levels introduce one letter each; from the mixed levels on both kinds come.
    assert.deepEqual([...plain].sort(), level < 5 ? [false] : [false, true], config.label);
  });
  const ends = new Set();
  for (let i = 0; i < 300; i++) ends.add(C.makeQuestion("extend", 1, null, random).answer);
  assert.ok(ends.has("b") && ends.has("p"));
  // Lid, häute and Läute are words too: such gaps are not asked.
  const spelled = Object.values(C.SPELL_WORDS).flat().map((x) => x[1]);
  for (const word of ["L[ie]d", "h[eu]te", "L[eu]te"]) assert.ok(!spelled.includes(word), word);
});

test("review fixes: English pictures that look alike never share a task", () => {
  const random = seeded(79);
  const groups = [["cloud", "rain"], ["bear", "teddy"], ["mum", "girl", "grandma"], ["dad", "boy", "grandpa"], ["pen", "pencil", "crayon"]];
  for (const mode of ["enwords", "enmissing", "enpattern"])
    C.LEVELS[mode].forEach((config, level) => {
      if (config.similar) return;
      for (let i = 0; i < 400; i++) {
        const q = C.makeQuestion(mode, level, null, random);
        assert.equal(q.choices.length, config.choices);
        for (const group of groups)
          assert.ok(q.choices.filter((x) => group.includes(x)).length <= 1, `${mode} ${level}: ${q.choices}`);
      }
    });
  // Number cards stay inside the level: beyond twenty there is no English word.
  C.LEVELS.ennumbers.forEach((config, level) => {
    for (let i = 0; i < 300; i++)
      for (const card of C.makeQuestion("ennumbers", level, null, random).choices)
        assert.ok(Number(card) >= 1 && Number(card) <= config.max, `${level}: ${card}`);
  });
});

test("preschool: a grade before grade 1 with its own games, never opening school games", () => {
  assert.equal(C.GRADES[0].id, C.PRESCHOOL);
  assert.notEqual(C.PRESCHOOL, 0, "0 stays 'not chosen yet'");
  assert.equal(C.gradeShort(C.PRESCHOOL), "Vorschule");
  assert.equal(C.gradeShort(2), "Kl. 2");
  const state = C.defaultState();
  assert.ok(C.setGrade(state, C.PRESCHOOL));
  const open = C.openGames(state);
  assert.ok(open.includes("rhyme"));
  assert.ok(open.every((id) => C.levelGrade(id, 0) === C.PRESCHOOL), open.join());
  assert.deepEqual(C.subjectsFor(C.PRESCHOOL, state).map((x) => x.id), ["deutsch", "mathe", "wissen"]);
  assert.deepEqual([...open].sort(), ["rhyme", "clap", "tapcount", "glance", "digits", "where", "tenbox", "addup", "pattern", "oddone", "shadow", "quiz", "story"].sort());
  assert.ok(open.includes(C.recommendedGame(state)));
  // Climbing into the grade-1 levels opens no school games: they need reading.
  state.levels.rhyme = C.maxLevel("rhyme");
  state.reached.rhyme = C.maxLevel("rhyme");
  assert.deepEqual(C.openGames(state), open);
  assert.equal(C.levelGrade("rhyme", C.gradeStart("rhyme", 1)), 1);
  // Grade 1 shows the rhymes too, starting at their grade-1 levels.
  const first = C.defaultState();
  C.setGrade(first, 1);
  assert.ok(C.openGames(first).includes("rhyme"));
  assert.equal(first.levels.rhyme, C.gradeStart("rhyme", 1));
  // Stored strictly and kept.
  const kept = C.sanitizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(kept.settings.grade, C.PRESCHOOL);
  assert.equal(kept.levels.rhyme, C.maxLevel("rhyme"));
  // Statistics count preschool tasks under their own grade.
  C.recordTask(kept, { mode: "rhyme", level: 1, startLevel: 0, firstTry: true, mistakes: 0, ms: 3000 }, Date.now());
  assert.deepEqual(kept.stats.grades[C.PRESCHOOL], { tasks: 1, ok: 1 });
  const report = C.buildReport(kept);
  assert.equal(report.grade, "Vorschule");
  assert.ok(report.gradeLevels.some((x) => x.id === C.PRESCHOOL && x.tasks === 1));
});

test("Reime finden: one picture rhymes (or one does not), every picture is named", () => {
  const random = seeded(5);
  const words = C.RHYME_WORDS.flat();
  assert.equal(new Set(words.map(([icon]) => icon)).size, words.length, "unique icons");
  assert.equal(new Set(words.map(([, word]) => word)).size, words.length, "unique words");
  const familyOf = (word) => C.RHYME_WORDS.findIndex((family) => family.some(([, x]) => x === word));
  for (let level = 0; level <= C.maxLevel("rhyme"); level++) {
    const config = C.LEVELS.rhyme[level];
    let previous = null;
    let sameStart = 0;
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("rhyme", level, previous, random);
      assert.equal(q.choices.length, config.choices, `level ${level}`);
      assert.equal(new Set(q.choices).size, q.choices.length);
      assert.ok(q.choices.includes(q.answer));
      for (const word of q.choices) assert.ok(q.icons[word], word);
      if (previous) assert.notEqual(q.family, previous.family, "a new rhyme every task");
      // Every picture is said once and lights up while it is said.
      const named = q.speech.filter((part) => part?.de);
      assert.deepEqual(named.map((part) => part.de.replace("?", "")), q.choices);
      assert.ok(named.every((part) => part.highlight === `[data-answer="${part.de.replace("?", "")}"]`));
      const families = q.choices.map(familyOf);
      if (q.ask === "match") {
        assert.equal(familyOf(q.word), familyOf(q.answer));
        assert.notEqual(q.word, q.answer);
        assert.ok(!q.choices.includes(q.word));
        // The other pictures rhyme neither with the word nor with each other.
        assert.equal(new Set(families).size, families.length);
        if (q.choices.some((x) => x !== q.answer && x[0] === q.word[0])) sameStart++;
        assert.equal(q.picture, config.picture !== false);
      } else {
        assert.equal(families.filter((x) => x === q.family).length, config.choices - 1);
        assert.notEqual(familyOf(q.answer), q.family);
      }
      previous = q;
    }
    if (config.sameStart) assert.ok(sameStart > 40, `level ${level}: same first sound ${sameStart}`);
  }
});

test("preschool games: claps, counting, dots at a glance and where Momo is", () => {
  const random = seeded(9);
  for (const mode of ["clap", "tapcount", "glance", "where"])
    for (let level = 0; level <= C.maxLevel(mode); level++) {
      const config = C.LEVELS[mode][level];
      let previous = null;
      for (let i = 0; i < 60; i++) {
        const q = C.makeQuestion(mode, level, previous, random);
        if (mode !== "where") {
          // Number cards: a row of neighbours from 1 to 10 with the answer in it.
          const numbers = q.choices.map(Number);
          assert.ok(numbers.every((x, k) => x >= 1 && x <= 10 && (!k || x === numbers[k - 1] + 1)), q.choices.join());
        }
        if (mode === "clap") {
          assert.ok(config.sizes.includes(q.syllables.length));
          assert.equal(q.answer, String(q.syllables.length));
          assert.ok(q.syllables.every((x) => x.length >= 2), "Momo claps syllables, never letters");
        }
        if (mode === "tapcount") {
          assert.ok(q.number >= config.min && q.number <= config.max);
          assert.equal(q.points.length, q.number);
          assert.notEqual(q.icon, previous?.icon);
          assert.equal(q.say, config.say);
          // The voice asks for the number, never says it before the child counted.
          assert.ok(!q.speech.includes(C.numberWord(q.number)));
        }
        if (mode === "glance") {
          assert.ok(q.number >= 1 && q.number <= config.max);
          assert.equal(q.flash, config.flash);
          if (q.show === "scatter") assert.equal(q.points.length, q.number);
        }
        if (mode === "where") {
          assert.equal(q.choices.length, config.choices);
          assert.ok(q.choices.every((x) => config.preps.includes(x)));
          assert.ok(!(q.choices.includes("in") && q.choices.includes("hinter")), "in and hinter look alike");
          assert.equal(q.speech, `Momo ist ${q.answer} ${q.at}.`);
        }
        previous = q;
      }
    }
});

test("preschool maths: digits to 10, first plus and minus, ten eggs in a carton", () => {
  const random = seeded(21);
  const spoken = (q) => [q.speech, q.explain.speech].flat().filter(Boolean).map((part) => part.de ?? part).join(" ");
  const each = (mode, check) => {
    for (let level = 0; level <= C.maxLevel(mode); level++) {
      let previous = null;
      for (let i = 0; i < 80; i++) {
        const q = C.makeQuestion(mode, level, previous, random);
        assert.ok(!/\d/.test(spoken(q)), `numbers are spoken as words: ${spoken(q)}`);
        assert.ok(q.choices.every((x) => Number(x) >= 1), q.choices.join());
        check(q, C.LEVELS[mode][level], level);
        previous = q;
      }
    }
  };
  each("digits", (q, config) => {
    assert.equal(q.answer, String(q.number));
    assert.ok(q.number >= 1 && q.number <= config.max);
    assert.ok(q.choices.every((x) => Number(x) <= 10));
    if (!q.row) return;
    // One gap; the other numbers count on (or back) by one.
    const full = q.row.map((x, i) => (i === q.gap ? q.number : x));
    assert.equal(q.row.filter((x) => x === null).length, 1);
    const step = q.ask === "back" ? -1 : 1;
    assert.ok(full.every((x, i) => !i || x === full[i - 1] + step), full.join());
    if (q.ask === "next") assert.equal(q.gap, q.row.length - 1);
  });
  each("addup", (q, config) => {
    assert.equal(q.number, q.op === "+" ? q.a + q.b : q.a - q.b);
    assert.ok(q.a >= 1 && q.b >= 1 && q.number >= 1);
    assert.ok(Math.max(q.a, q.number) <= config.max);
    assert.ok(config.ops.includes(q.op));
    // The result is not said in the task (it may be one of the numbers given).
    const last = [q.speech].flat().at(-1);
    assert.match(last, /^Wie viel/);
    assert.ok(!/\b(eins|ein) (Äpfel|Fische|Kekse)/.test(spoken(q)));
  });
  let swapped = 0;
  each("tenbox", (q, config, level) => {
    assert.equal(q.number, q.tens * 10 + q.ones);
    assert.equal(q.answer, String(q.number));
    if (config.swap) {
      assert.notEqual(q.tens, q.ones);
      assert.ok(q.choices.includes(q.swap), `level ${level}: ${q.choices}`);
      assert.equal(q.swap, String(q.ones * 10 + q.tens));
      swapped++;
    }
    if (q.ask === "pack") assert.ok(q.number >= 10, "the carton gets full");
    // The lesson names front and back digit.
    assert.match(q.explain.speech, /^Vorne die .* Hinten die .* Das ist /);
  });
  assert.ok(swapped > 0);
});

test("preschool logic: patterns repeat, one thing is odd, shadows belong to a picture", () => {
  const random = seeded(33);
  const groupsOf = (word) => Object.keys(C.ODD_GROUPS).filter((id) => C.ODD_GROUPS[id].items.some(([, x]) => x === word));
  for (let level = 0; level < 6; level++) {
    let previous = null;
    for (let i = 0; i < 80; i++) {
      const p = C.makeQuestion("pattern", level, previous, random);
      const unit = C.LEVELS.pattern[level].units.map((x) => x.length).find((n) => p.words.every((word, k) => k < n || word === p.words[k - n]));
      assert.ok(unit, p.words.join());
      assert.ok(p.row.length > unit * 2, "two whole units are shown");
      assert.ok(p.row.length <= 10);
      assert.equal(p.words[p.gap], p.answer);
      if (!C.LEVELS.pattern[level].gap) assert.equal(p.gap, p.row.length - 1);
      if (level === 0) assert.notDeepEqual([...p.choices].sort(), ["grün", "rot"], "red and green never alone");
      previous = p;
      // The tokens are said without the missing one.
      if (p.speech) assert.equal(p.speech.length, p.row.length - 1);
    }
  }
  for (let level = 0; level < 4; level++)
    for (let i = 0; i < 80; i++) {
      const q = C.makeQuestion("oddone", level, null, random);
      const others = q.choices.filter((x) => x !== q.answer);
      // The others share a group that the odd one is not in – and only that way round.
      const shared = groupsOf(others[0]).filter((id) => others.every((x) => groupsOf(x).includes(id)));
      assert.ok(shared.length, others.join());
      assert.ok(shared.some((id) => !groupsOf(q.answer).includes(id)), `${q.answer} – ${others}`);
      assert.match(q.explain.text, new RegExp(`^${q.answer} passt nicht dazu`));
    }
  for (const set of C.ODD_FEATURES) {
    assert.equal(set.items.length, 3);
    assert.equal(new Set([...set.items, set.odd].map(([icon]) => icon)).size, 4);
  }
  for (const pool of [C.SHADOW_THINGS, ...C.SHADOW_SIMILAR]) {
    assert.ok(pool.length >= 5);
    assert.equal(new Set(pool.map(([icon]) => icon)).size, pool.length);
    assert.equal(new Set(pool.map(([, word]) => word)).size, pool.length);
  }
});

test("preschool knowledge: one right picture per question, stories in order", () => {
  const random = seeded(44);
  const all = Object.values(C.QUIZ).flat();
  assert.equal(new Set(all.map((x) => x.ask)).size, all.length, "no question twice");
  for (const item of all) {
    assert.ok(item.no.length >= 3, item.ask);
    const cards = [item.yes, ...item.no];
    assert.equal(new Set(cards.map(([icon]) => icon)).size, cards.length, item.ask);
    assert.equal(new Set(cards.map(([, word]) => word)).size, cards.length, item.ask);
    assert.match(item.ask, /\?$/);
    assert.ok(!/\d/.test(item.say || item.fact), item.ask);
    assert.ok((item.say || item.fact).length <= 70, "facts stay short");
  }
  for (const { steps, tell } of C.STORIES) {
    assert.ok([3, 4].includes(steps.length));
    assert.equal(new Set(steps.map(([, word]) => word)).size, steps.length, tell);
    assert.equal(new Set(steps.map(([icon]) => icon)).size, steps.length, tell);
  }
  const animal = C.ANIMAL_SIZES.map(([, word]) => word);
  for (let level = 0; level <= C.maxLevel("story"); level++) {
    const config = C.LEVELS.story[level];
    let previous = null;
    for (let i = 0; i < 60; i++) {
      const q = C.makeQuestion("story", level, previous, random);
      assert.equal(q.order.length, config.count);
      assert.deepEqual([...q.cards].sort(), [...q.order].sort());
      assert.notDeepEqual(q.cards, q.order, "the cards never lie in order already");
      if (q.kind === "animals")
        assert.ok(q.order.every((x, k) => !k || animal.indexOf(x) > animal.indexOf(q.order[k - 1])));
      previous = q;
    }
  }
});

test("every crop has its accusative and dative form for Momo's wishes", () => {
  for (const crop of C.CROPS)
    assert.equal(crop.dative, crop.one.replace(/^eine /, "einer ").replace(/^einen /, "einem "), crop.id);
});

test("garden tips are said a few times only; the count survives storage", () => {
  const state = C.defaultState();
  for (const [id, text] of Object.entries(C.GARDEN_TIPS)) {
    assert.ok(text.length <= 60, `${id} is short`);
    assert.ok(!/\d|⭐/u.test(text), `${id} can be spoken`);
    for (let i = 0; i < C.TIP_TIMES; i++) {
      assert.ok(C.tipOpen(state, id), id);
      C.markTold(state, id);
    }
    assert.ok(!C.tipOpen(state, id), id);
    C.markTold(state, id);
    assert.equal(state.told[id], C.TIP_TIMES);
  }
  assert.deepEqual(C.sanitizeState(JSON.parse(JSON.stringify(state))).told, state.told);
  assert.deepEqual(C.sanitizeState({ version: 2, told: { seeds: 99, water: -1, wait: "x", other: 1 } }).told, { seeds: C.TIP_TIMES });
  assert.deepEqual(C.sanitizeState({ version: 2 }).told, {});
});

test("word types: some tasks sort words of one group into two baskets", () => {
  const random = seeded(23);
  for (const group of C.WORDTYPE_SORT) {
    const words = [...group.nouns.map((x) => x.split(" ")[1]), ...group.adjectives];
    // The words of a group start alike, so the first letter gives nothing away.
    const start = words[0].slice(0, 2).toLowerCase();
    for (const word of words) assert.equal(word.slice(0, 2).toLowerCase(), start, word);
    for (const noun of group.nouns) assert.match(noun, /^(der|die|das) [A-ZÄÖÜ]/);
    for (const adjective of group.adjectives) assert.match(adjective, /^[a-zäöü]/);
  }
  C.LEVELS.wordtype.forEach((config, level) => {
    let previous = null;
    let sorts = 0;
    for (let i = 0; i < 120; i++) {
      const q = C.makeQuestion("wordtype", level, previous, random);
      if (q.ask === "sort") {
        sorts++;
        assert.ok(config.sort, config.label);
        assert.notEqual(previous?.ask, "sort");
        assert.deepEqual([q.order.filter((x) => x === "Nomen").length, q.order.filter((x) => x === "Adjektiv").length], config.sort);
        assert.deepEqual(q.shown, q.words.map((x) => x.word.toUpperCase()));
        assert.equal(q.speech, null);
      }
      previous = q;
    }
    assert.equal(sorts > 0, Boolean(config.sort), config.label);
  });
});

test("Fehler-Detektiv: tagged phrases get the level's mistakes, never a real word", () => {
  const random = seeded(31);
  const twins = { d: "t", t: "d", g: "k", k: "g", b: "p", p: "b" };
  for (const phrase of C.FIX_PHRASES) {
    const tokens = C.parseFix(phrase);
    for (const token of tokens) {
      if (token.type === "N") assert.match(token.word, /^[A-ZÄÖÜ]/, phrase);
      if (token.type === "A" || token.type === "V" || !token.type) assert.match(token.word, /^[a-zäöüß]/, phrase);
      if (token.at < 0) continue;
      assert.ok(twins[token.word[token.at]], phrase);
      // A letter at the end is heard only in the lengthened word, which is given.
      if (token.at === token.word.length - 1) assert.ok(token.long?.length > token.word.length, phrase);
    }
  }
  C.LEVELS.fixit.forEach((config, level) => {
    let previous = null;
    const kinds = new Set();
    for (let i = 0; i < 200; i++) {
      const q = C.makeQuestion("fixit", level, previous, random);
      assert.equal(q.answers.length, config.errors, config.label);
      assert.ok(q.tokens.length <= config.max && q.tokens.length >= (config.min || 2));
      q.tokens.forEach((token, index) => {
        assert.equal(token.shown !== token.word, q.answers.includes(String(index)), q.key);
        if (token.kind) kinds.add(token.kind);
      });
      assert.ok(q.kinds.every((kind) => config.kinds.includes(kind)));
      // The voice gets the right phrase and letters only as sounds.
      assert.equal(q.speech, q.tokens.map((x) => x.word).join(" "));
      for (const part of q.explain.speech) if (typeof part === "string") assert.doesNotMatch(part, /(^|\s)[a-zA-Z](\s|[.,!?:]|$)/);
      previous = q;
    }
    assert.deepEqual([...kinds].sort(), [...config.kinds].sort(), config.label);
  });
});

test("Adjektive einsetzen: the ending follows der, die, das or many; wrong words clearly do not fit", () => {
  assert.equal(C.adjForm("sauer", "e"), "saure");
  assert.equal(C.adjForm("leise", "er"), "leiser");
  assert.equal(C.adjForm("schwer", "er"), "schwerer");
  assert.equal(C.adjForm("spannend", "es"), "spannendes");
  const nouns = C.ADJ_ITEMS.map((x) => x[1]);
  assert.equal(new Set(nouns).size, nouns.length);
  for (const [, noun, gender, word, not] of C.ADJ_ITEMS) {
    assert.ok(["m", "f", "n", "pl"].includes(gender), noun);
    assert.ok(not.length >= 3 && !not.includes(word), noun);
  }
  const random = seeded(57);
  const nominative = { m: "er", f: "e", n: "es", pl: "e" };
  const accusative = { m: "en", f: "e", n: "es", pl: "e" };
  C.LEVELS.adjective.forEach((config, level) => {
    let previous = null;
    for (let i = 0; i < 150; i++) {
      const q = C.makeQuestion("adjective", level, previous, random);
      const ending = (config.accusative ? accusative : nominative)[q.gender];
      assert.equal(q.answer, C.adjForm(q.base, ending), q.noun);
      assert.equal(q.article, { m: config.accusative ? "einen" : "ein", f: "eine", n: "ein", pl: "" }[q.gender]);
      if (!config.plural) assert.notEqual(q.gender, "pl");
      if (config.ask === "which") assert.ok(q.choices.every((x) => x === q.answer || x.endsWith(ending)));
      if (config.ask === "ending") assert.ok(q.choices.every((x) => x.startsWith(C.adjForm(q.base, ""))));
      // The voice only says the noun and, after solving, the right phrase.
      const said = q.explain.speech.replace(/[.,]/g, "").split(" ");
      assert.ok(!q.choices.filter((x) => x !== q.answer).some((x) => said.includes(x)));
      previous = q;
    }
  });
});

test("Gegenteile: every word in one pair; cards never hold a second pair", () => {
  const words = C.OPPOSITES.flat().map((x) => x[0]);
  assert.equal(new Set(words).size, words.length);
  const icons = C.OPPOSITES.flat().map((x) => x[1]);
  assert.equal(new Set(icons).size, icons.length);
  const partner = Object.fromEntries(C.OPPOSITES.flatMap(([a, b]) => [[a[0], b[0]], [b[0], a[0]]]));
  const random = seeded(64);
  C.LEVELS.opposite.forEach((config, level) => {
    let previous = null;
    for (let i = 0; i < 150; i++) {
      const q = C.makeQuestion("opposite", level, previous, random);
      if (config.ask === "pairs") {
        assert.equal(q.pairs.length, config.pairs);
        for (const [a, b] of q.pairs) assert.equal(partner[a], b);
        assert.deepEqual([...q.choices].sort(), q.pairs.flat().sort());
      } else {
        assert.equal(q.answer, partner[q.word]);
        assert.ok(!q.choices.includes(q.word));
        // Only the answer's partner is the given word: no other pair among the cards.
        for (const card of q.choices) assert.ok(!q.choices.includes(partner[card]), card);
      }
      previous = q;
    }
  });
});
