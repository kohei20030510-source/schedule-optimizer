"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const tools = require("../tools/study.js");

function run(id, changes = {}) {
  const tool = tools.find(tool => tool.id === id);
  return tool.run({ ...tool.example, ...changes });
}

test("英語・教材のサンプルは全て実行できる", () => {
  assert.equal(tools.length, 6);
  for (const tool of tools) assert.ok(run(tool.id).title);
});

test("単語表の貼り付けでは出題語の重複をまとめ、問題順と解答順が一致する", () => {
  const pairs = "wind\t風\nbank，銀行\n\nbank\t土手\nbank,銀行";
  const result = run("vocabulary", { pairs, count: "" });
  const questions = result.tables[0].rows;
  const answers = result.answers.split("\n");
  assert.equal(questions.length, 2);
  const meanings = { wind: "風", bank: "銀行 ／ 土手" };
  for (const [i, word, space] of questions) {
    assert.equal(space, "");
    assert.equal(answers[i - 1], `${i}. ${meanings[word]}`);
  }
  const reverse = run("vocabulary", { pairs: "big,大きい\nlarge,大きい", direction: "ja-en", count: "1" });
  assert.equal(reverse.tables[0].rows[0][1], "大きい");
  assert.equal(reverse.answers, "1. big ／ large");
});

test("単語テストで不完全な行と重複統合後の出題数超過を検出する", () => {
  for (const pairs of ["", "book", "book,", ",本", "a\tb\tc"]) {
    assert.throws(() => run("vocabulary", { pairs, count: "" }), /入力/);
  }
  assert.throws(() => run("vocabulary", { pairs: "run,走る\nrun,経営する", count: "2" }), /出題数/);
});

test("英文では短縮形・ハイフン・小数を1語ずつ数え、0正解も集計する", () => {
  const result = run("reading-speed", {
    passage: "Don't stop. It’s a part-time job! 3.14\nA 1,000 café.",
    minutes: "1", seconds: "30", correct: "0", total: "4",
  });
  assert.deepEqual(result.metrics, [["読解速度", "6.7 WPM"], ["語数", "10 語"], ["正答率", "0.0%"]]);
  assert.match(result.text, /75分0秒/);
  const speedOnly = run("reading-speed", { correct: "", total: "" });
  assert.equal(speedOnly.metrics.length, 2);
});

test("語数なし、時間未入力、0秒、範囲外、正答数超過を検出する", () => {
  for (const changes of [
    { passage: "！" }, { minutes: "" }, { seconds: "0" }, { seconds: "60" },
    { total: "3" }, { total: "0" }, { total: "" }, { correct: "" },
  ]) assert.throws(() => run("reading-speed", changes));
});

test("穴埋めは指定フレーズと改行を保ち、自動モードでは句読点を残す", () => {
  const manual = run("cloze", { passage: "We [went to] the park.\n[It] rained.", bank: "no" });
  assert.equal(manual.text, "We (1) ________ the park.\n(2) ________ rained.");
  assert.equal(manual.answers, "1. went to\n2. It");
  const auto = run("cloze", { passage: "I don't, do I?", every: "2" });
  assert.equal(auto.answers, "1. don't\n2. I");
  assert.ok(auto.text.startsWith("I (1) ________, do (2) ________?\n\n語群"));
});

test("穴埋めは空括弧、混在、入れ子、空欄なし、上限超過を拒否する", () => {
  for (const passage of ["[]", "[ ]", "[[a]]", "[a] b]", "a", "[a\nb]", "[a]".repeat(101)]) {
    assert.throws(() => run("cloze", { passage }));
  }
  assert.throws(() => run("cloze", { every: "2" }), /角括弧/);
  assert.throws(() => run("cloze", { passage: "Two words.", every: "3" }), /語数/);
});

test("並べ替えでは語の重複があっても元の並びを避け、末尾の句読点は固定する", () => {
  const result = run("unscramble", { sentences: "Go / go home!\nCan you can?" });
  assert.equal(result.answers, "1. Go go home!\n2. Can you can?");
  assert.match(result.text, /（ go home \/ Go ）!/);
  assert.match(result.text, /（ .* ）\?/);
  const repeated = run("unscramble", { sentences: "a a b." });
  assert.doesNotMatch(repeated.text, /（ a \/ a \/ b ）/);
  assert.match(repeated.text, /（ (a \/ b \/ a|b \/ a \/ a) ）\./);
  for (const sentences of ["go go", "a//b", "yes", "a / ", "A B ".repeat(16)]) {
    assert.throws(() => run("unscramble", { sentences }), /語句/);
  }
});

test("日割り計画はうるう日と月末をまたいで休みを除き、端数から順に配る", () => {
  const result = run("exercise-plan", {
    first: "11", last: "18", start: "2024-02-28", end: "2024-03-04", holidays: "2024-03-01",
  });
  assert.deepEqual(result.tables[0].rows, [
    ["2024-02-28（水）", "11〜13", 3],
    ["2024-02-29（木）", "14〜16", 3],
    ["2024-03-04（月）", "17〜18", 2],
  ]);
});

test("問題数より学習日が多いと予備日ができる", () => {
  const result = run("exercise-plan", {
    first: "1", last: "1", start: "2025-12-31", end: "2026-01-01", holidays: "", skip: "",
  });
  assert.deepEqual(result.tables[0].rows, [["2025-12-31（水）", "1", 1], ["2026-01-01（木）", "予備日", 0]]);
});

test("日割り計画は不正な日付や順序、休みと学習日の矛盾を拒否する", () => {
  for (const changes of [
    { first: "" }, { last: "20" }, { start: "2025-02-29" }, { holidays: "2026-04-31" },
    { skip: "Sunday" }, { end: "2026-04-01" }, { end: "2027-04-07" },
    { skip: "月火水木金土日" }, { end: "2026-04-06", skip: "月" },
  ]) assert.throws(() => run("exercise-plan", changes));
});

test("復習日は初回基準で計算し、休みや繰り下げで重なる回は順番にずらす", () => {
  const result = run("review-plan", {
    units: "2026-04-10,単元A\n2026-04-09\t単元B", offsets: "１，２，５", skip: "土、日",
  });
  assert.deepEqual(result.tables[0].rows.map(row => row.slice(0, 3)), [
    ["2026-04-10（金）", "単元B", "1回目"],
    ["2026-04-13（月）", "単元A", "1回目"],
    ["2026-04-13（月）", "単元B", "2回目"],
    ["2026-04-14（火）", "単元A", "2回目"],
    ["2026-04-14（火）", "単元B", "3回目"],
    ["2026-04-15（水）", "単元A", "3回目"],
  ]);
  assert.deepEqual(result.metrics[1], ["復習日", "4 日"]);
});

test("復習の間隔、行の重複、年の上限を検証する", () => {
  for (const offsets of ["", "0", "1,1", "7 3", "366", "1e2", "1.5", "1,2,3,4,5,6,7,8,9,10,11"]) {
    assert.throws(() => run("review-plan", { offsets }), /日数/);
  }
  assert.throws(() => run("review-plan", { units: "2026-01-01,A\n2026-01-01,A" }), /重複/);
  assert.throws(() => run("review-plan", { units: "9999-12-31,A" }), /9999/);
});
