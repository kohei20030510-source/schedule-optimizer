"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const tools = [...require("../tools/study.js"), ...require("../tools/materials.js")];
const extensions = require("../workshops/study.js");
const { attach, execute, frame, restore, Book } = require("../workshops/project.js");
const { plainText } = require("../export.js");
const { scheduleICS } = require("../studios/calendar.js");

function run(id, updates = {}) {
  const tool = tools.find(t => t.id === id);
  const input = Object.freeze({ ...tool.example, ...updates });
  const fixed = () => 0.25;
  return extensions[id].refine(input, tool.run(input, fixed), tool, fixed);
}

test("英語・教材12件の新規項目は全て任意で、入力例と従来の入力を両方処理できる", () => {
  assert.equal(Object.keys(extensions).length, 12);
  for (const base of tools) {
    const ext = extensions[base.id];
    assert.ok(ext.summary);
    assert.ok(ext.fields.every(field => field.optional));
    assert.deepEqual(ext.fields.map(f => f.key).sort(), Object.keys(ext.example).sort());
    assert.doesNotThrow(() => run(base.id));
    const tool = attach(base, ext);
    const saved = new Book(frame(tool.example, "動作確認", 107)).data();
    const output = execute(tool, saved.current);
    const reloaded = restore(tool, JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(execute(tool, reloaded.current), output);
    for (const table of output.tables || []) {
      assert.ok(table.title);
      assert.ok(table.rows.every(row => row.length === table.headers.length));
    }
    if (output.events?.length) {
      const ics = scheduleICS(base.id, output.events, 107);
      assert.equal(ics.match(/BEGIN:VEVENT/g).length, output.events.length);
    }
    if (output.tasks) assert.equal(new Set(output.tasks).size, output.tasks.length);
    if (output.practice) assert.ok(output.practice.every(card => card.question && card.answer && card.points >= 1));
    assert.doesNotMatch(plainText(output, true), /undefined|NaN|Infinity/);
  }
});

test("英単語は苦手語を出題し、覚え方は解答を表示するときだけ出力する", () => {
  const data = run("vocabulary", { count: "1", mustStudy: "predict", memory: "predict,予測のメモ", cardPoints: "3" });
  assert.deepEqual(data.tables[0].rows, [[1, "predict", ""]]);
  assert.equal(data.practice[0].points, 3);
  assert.doesNotMatch(plainText(data, false), /予測/);
  assert.match(plainText(data, true), /予測のメモ/);
  const reverse = run("vocabulary", { direction: "ja-en", pairs: "big,大きい\nlarge,大きい", count: "1", mustStudy: "大きい" });
  assert.equal(reverse.practice[0].answer, "big ／ large");
  for (const changes of [{ mustStudy: "unknown" }, { memory: "unknown,メモ" }, { count: "1", mustStudy: "compare\nnotice" }]) {
    assert.throws(() => run("vocabulary", changes));
  }
});

test("読解の比較で速度・正答率を別々に判定し、通過時間を算出する", () => {
  const values = { passage: "word ".repeat(150), minutes: "1", seconds: "15", total: "7", correct: "6",
    speedGoal: "150", accuracyGoal: "90", history: "前回,50,30\n前々回,40,12,5,5" };
  const result = run("reading-speed", values);
  assert.deepEqual(result.tables[0].rows.map(row => row[5]), ["速度未達・正答率未計測", "速度達成・正答率達成", "速度未達・正答率未達"]);
  assert.deepEqual(result.tables[1].rows.at(-1), [150, "1分00秒", "1分15秒", 15]);
  assert.match(result.text, /7問中7問/);
  assert.equal(result.bars.rows[2][1], 120);
  for (const history of ["今回,10,20", "記録,100,0", "記録,20,10,2", "記録,20,10,2,1"]) {
    assert.throws(() => run("reading-speed", { history }));
  }
});

test("穴埋めの文字ヒントは単語単位で、1文字語や解答そのものは表示しない", () => {
  const input = { passage: "I saw [a] bird [near the] gate.", clue: "first", bank: "no" };
  const data = run("cloze", input);
  assert.equal(data.text, "I saw (1) _ bird (2) n___ t__ gate.");
  assert.equal(data.practice[1].answer, "near the");
  assert.doesNotMatch(plainText(data, false), /near the/);
  assert.match(run("cloze", { extra: "across" }).text, /across/);
  assert.throws(() => run("cloze", { extra: "UNDER" }), /重なる/);
  assert.throws(() => run("cloze", { ...input, extra: "under" }), /語群/);
});

test("語順の練習では文頭・文末を固定し、移動可能な語句を2つ以上残す", () => {
  const data = run("unscramble", { sentences: "I / want / to go / now.", translations: "今行きたい。", anchor: "ends" });
  assert.equal(data.practice[0].question, "今行きたい。\nI （ to go / want ） now.");
  assert.equal(data.practice[0].answer, "I want to go now.");
  assert.throws(() => run("unscramble", { sentences: "I go now.", anchor: "ends" }), /2つ/);
  assert.throws(() => run("unscramble", { translations: "訳が一文" }), /行数/);
});

test("問題集の日割りは既習範囲を外し曜日別上限と予備日を守る", () => {
  const setup = { first: "1", last: "14", completed: "2", start: "2026-04-06", end: "2026-04-09", holidays: "",
    spare: "1", limits: "月,1", startTime: "18:00", perQuestion: "5" };
  const result = run("exercise-plan", setup);
  assert.deepEqual(result.tables[0].rows.map(row => row.slice(1)), [["3", 1, 5, 11], ["4〜9", 6, 30, 5], ["10〜14", 5, 25, 0], ["予備日", 0, 0, 0]]);
  assert.equal(result.events.length, 3);
  assert.equal(result.events[1].duration, 30);
  assert.equal(run("exercise-plan", { ...setup, completed: "14" }).tasks.length, 0);
  assert.throws(() => run("exercise-plan", { ...setup, limits: "月火水,3" }), /不足/);
  assert.throws(() => run("exercise-plan", { ...setup, limits: "月火,3\n火,4" }), /重複/);
  assert.throws(() => run("exercise-plan", { completed: "20" }), /範囲内/);
  assert.throws(() => run("exercise-plan", { startTime: "23:61" }), /開始時刻/);
});

test("復習は上限と休みが連続しても同じ単元を同日に重ねず配分する", () => {
  const changes = { units: "2024-02-28,数列\n2024-02-28,確率", skip: "土日", daysOff: "2024-02-29",
    offsets: "1,2", dailyLimit: "1", perUnit: "25", startTime: "19:00" };
  const result = run("review-plan", changes);
  assert.deepEqual(result.events.map(e => e.date), ["2024-03-01", "2024-03-04", "2024-03-05", "2024-03-06"]);
  assert.ok(result.events.every(e => e.duration === 25));
  assert.equal(result.tables[0].rows[0][4], "2024-02-29");
  const together = run("review-plan", { ...changes, dailyLimit: "5" });
  assert.deepEqual(together.events.map(e => e.duration), [50, 50]);
  assert.throws(() => run("review-plan", { daysOff: "2025-02-29" }), /日付/);
  assert.throws(() => run("review-plan", { units: "9999-12-30,A", offsets: "1", skip: "", daysOff: "9999-12-31" }), /9999/);
});

test("連語は文境界や除外語をまたがず、既知語の割合には出現回数を反映する", () => {
  const changes = { passage: "Red book. Red BOOK and blue book. Red book.", exclude: "and", knownWords: "BOOK", minimum: "2" };
  const data = run("word-frequency", changes);
  assert.equal(data.metrics.at(-1)[1], "50.0%");
  assert.deepEqual(data.tables.at(-1).rows, [["red book", 3]]);
  assert.deepEqual(data.practice.map(card => card.answer), ["red", "blue"]);
  assert.ok(!data.practice[0].question.includes("red"));
  const triple = run("word-frequency", { ...changes, passage: "I love tea, I love tea.", phraseSize: "3" });
  assert.deepEqual(triple.tables.at(-1).rows, [["i love tea", 2]]);
  assert.throws(() => run("word-frequency", { phraseSize: "4" }), /選び直/);
});

test("4択は正解位置の個数差が1以内で、指定した誤答を残し、解答とカードの記号をそろえる", () => {
  const data = run("word-choice", { count: "", balance: "even", sheet: "on", distractors: "測定する,相談する,相談される,読む" });
  const counts = Array(4).fill(0);
  for (const [no, prompt, ...choices] of data.tables[0].rows) {
    const letter = data.practice[no - 1].answer[0];
    const position = "ABCD".indexOf(letter);
    counts[position]++;
    assert.equal(data.answers.split("\n")[no - 1], `${no}. ${letter}　${prompt} → ${choices[position]}`);
    assert.equal(new Set(choices).size, 4);
    if (prompt === "measure") assert.deepEqual(new Set(choices), new Set(["測定する", "相談する", "相談される", "読む"]));
  }
  assert.equal(Math.max(...counts) - Math.min(...counts), 1);
  assert.ok(data.tables[1].rows.every(([, answer]) => answer === ""));
  assert.throws(() => run("word-choice", { distractors: "測定する,測定する" }), /重複/);
  assert.throws(() => run("word-choice", { distractors: "不明,測定する" }), /正解/);
});

test("対訳表の片側を隠したとき、注釈や解答は問題欄やコピーに混ざらない", () => {
  const data = run("parallel-text", { fromLine: "2", toLine: "2", drill: "english", notes: "2,過去形の練習" });
  assert.doesNotMatch(plainText(data, false), /lake|過去形/);
  assert.match(plainText(data, true), /lake.*過去形/);
  assert.deepEqual(data.tables[0].rows, [[2, "小道を進むと静かな湖に着いた。", ""]]);
  assert.equal(data.practice[0].points, 1);
  assert.throws(() => run("parallel-text", { fromLine: "4" }), /行/);
  assert.throws(() => run("parallel-text", { notes: "4,過去形" }), /注釈/);
});

test("模試は経過時間と固定枠を引き、日付をまたぐ場合の終了時刻を表示する", () => {
  const data = run("exam-pacing", { parts: "A,10\nB,20\nC,30", minutes: "60", reserve: "5",
    finished: "1", elapsed: "15", fixedMinutes: "C,20", examTime: "23:30" });
  assert.deepEqual(data.tables[0].rows, [
    ["B", 20, "20分00秒", "35分00秒", "翌日 00:05:00"],
    ["C", 30, "20分00秒", "55分00秒", "翌日 00:25:00"],
    ["見直し", "―", "5分00秒", "60分00秒", "翌日 00:30:00"],
  ]);
  const fixed = run("exam-pacing", { parts: "A,5", minutes: "30", fixedMinutes: "A,10" });
  assert.equal(fixed.tables[0].rows.at(-1)[2], "20分00秒");
  for (const changes of [{ finished: "1" }, { elapsed: "20" }, { fixedMinutes: "第1問,80" }, { fixedMinutes: "なし,10" }]) {
    assert.throws(() => run("exam-pacing", changes));
  }
});

test("苦手分野の目標を整数点に切り上げ、総時間を日割りにして翌年に繰り越す", () => {
  const input = { scores: "文法,2,5\n作文,7,10", method: "loss", targetRate: "75", minutes: "45",
    dailyMinutes: "20", reviewStart: "2026-12-31", startTime: "20:00" };
  const data = run("review-priority", input);
  assert.deepEqual(data.tables[0].rows.map(row => row.slice(4)), [[2, 30], [1, 15]]);
  assert.deepEqual(data.events.map(e => [e.date, e.duration]), [["2026-12-31", 20], ["2027-01-01", 20], ["2027-01-02", 5]]);
  const done = run("review-priority", { ...input, targetRate: "40" });
  assert.ok(!done.events?.length);
  assert.match(done.note, /未配分/);
  assert.throws(() => run("review-priority", { startTime: "01:00" }), /開始日/);
  assert.throws(() => run("review-priority", { ...input, dailyMinutes: "0" }), /整数/);
});

test("複数組の抽選では範囲ごとの必須・除外・件数と組間の非重複を守る", () => {
  const changes = { last: "24", count: "5", include: "3,20", exclude: "2,7", versions: "3", quotas: "1-10,2\n11-15,1" };
  const data = run("question-picker", changes);
  const used = new Set();
  for (const table of data.tables) {
    const ids = table.rows.map(row => row[1]);
    assert.equal(ids.length, 5);
    assert.equal(ids.filter(n => n <= 10).length, 2);
    assert.equal(ids.filter(n => n >= 11 && n <= 15).length, 1);
    assert.ok(ids.includes(3) && ids.includes(20));
    for (const n of ids) {
      if (n === 3 || n === 20) continue;
      assert.ok(!used.has(n) && n !== 2 && n !== 7);
      used.add(n);
    }
  }
  for (const quotas of ["1-10,1\n10-15,2", "1-10,0", "1-10,5", "11-12,2", "1-24,2"]) {
    assert.throws(() => run("question-picker", { ...changes, quotas }));
  }
  assert.throws(() => run("question-picker", { versions: "5", last: "1000", count: "101" }), /500/);
});
