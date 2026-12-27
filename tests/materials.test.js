"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/materials.js");

function run(id, changes = {}) {
  const tool = tools.find(tool => tool.id === id);
  return tool.run({ ...tool.example, ...changes });
}

test("頻出語は表記ゆれと大小文字をまとめ、除外後の語数を分母にする", () => {
  const result = run("word-frequency", {
    passage: "Don't DON’T the part-time part‑time ＴＨＥ apple. 123", exclude: "the",
  });
  assert.deepEqual(result.metrics.map(item => item[1]), ["5 語", "3 種類", "2 語"]);
  assert.deepEqual(result.tables[0].rows, [
    [1, "don't", 2, "40.0%"], [1, "part-time", 2, "40.0%"], [3, "apple", 1, "20.0%"],
  ]);
  assert.equal(run("word-frequency", { limit: "1" }).tables[0].rows.length, 1);
});

test("頻出語の集計対象が空、または表示件数が範囲外なら警告する", () => {
  for (const changes of [{ passage: "日本語" }, { passage: "The a" }, { limit: "" }, { limit: "201" }]) {
    assert.throws(() => run("word-frequency", changes));
  }
});

test("4択では同じ正解の出題を1問にまとめ、記号・選択肢・解答をそろえる", () => {
  const pairs = "big,大きい\nlarge,大きい\nshort,短い\nblue,青い\nred,赤い\nRED,赤い";
  const meanings = new Map(pairs.split("\n").map(pair => pair.split(",")));
  const result = run("word-choice", { pairs, count: "" });
  const rows = result.tables[0].rows;
  const keys = result.answers.split("\n");
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map(row => meanings.get(row[1]))).size, 4);
  for (const [number, word, ...options] of rows) {
    const answer = meanings.get(word);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes(answer));
    assert.equal(keys[number - 1], `${number}. ${"ABCD"[options.indexOf(answer)]}　${word} → ${answer}`);
  }
});

test("4択は英訳とタブ区切りに対応し、異なる正解が4種類未満なら拒否する", () => {
  const pairs = "a\t甲\nb\t乙\nc\t丙\nd\t丁";
  const result = run("word-choice", { pairs, direction: "ja-en", count: "1" });
  assert.match(result.tables[0].rows[0][1], /^[甲乙丙丁]$/);
  assert.deepEqual(result.tables[0].rows[0].slice(2).sort(), ["a", "b", "c", "d"]);
  assert.throws(() => run("word-choice", { pairs: "a,甲\nb,乙\nc,丙\nd,丙" }), /4種類/);
  assert.throws(() => run("word-choice", { pairs: pairs + "\nＡ,別" }), /別の正解/);
  assert.throws(() => run("word-choice", { pairs, count: "5" }), /出題数/);
  assert.throws(() => run("word-choice", { pairs: "a,甲,乙" }), /2項目/);
});

test("対訳表は行の対応を保持し、件数違いと途中の空行を拒否する", () => {
  const result = run("parallel-text", { english: "Yes.\r\nNo.", japanese: "はい。\nいいえ。" });
  assert.deepEqual(result.tables[0].rows, [[1, "Yes.", "はい。"], [2, "No.", "いいえ。"]]);
  assert.throws(() => run("parallel-text", { english: "Yes." }), /1行、和訳は3行/);
  assert.throws(() => run("parallel-text", { japanese: "はい。\n\nいいえ。" }), /2行目/);
  assert.throws(() => run("parallel-text", { english: "Yes.\n".repeat(301) }), /300行/);
});

test("模試の見直し時間を確保し、秒の端数は最大剰余法で配分する", () => {
  const parts = "A,1\nB,2\nC,4";
  const result = run("exam-pacing", { parts, minutes: "3", reserve: "2" });
  assert.deepEqual(result.tables[0].rows, [
    ["A", 1, "0分09秒", "0分09秒"],
    ["B", 2, "0分17秒", "0分26秒"],
    ["C", 4, "0分34秒", "1分00秒"],
    ["見直し", "―", "2分00秒", "3分00秒"],
  ]);
  const noReserve = run("exam-pacing", { parts, minutes: "600", reserve: "0" });
  assert.equal(noReserve.tables[0].rows.length, 3);
  assert.equal(noReserve.tables[0].rows.at(-1)[3], "600分00秒");
});

test("大問の重複、0点、見直し時間の過大指定、配分0秒を検出する", () => {
  for (const changes of [
    { parts: "A,1\nA,2" }, { parts: "B,0" }, { reserve: "80" }, { minutes: "" },
    { parts: "A,10000\nB,1", minutes: "1", reserve: "0" },
  ]) assert.throws(() => run("exam-pacing", changes));
});

test("苦手分野は失点と得点率で順番が変わり、全ての復習時間を配分する", () => {
  const scores = "A,10,20\nB,1,5\nC,10,10";
  const loss = run("review-priority", { scores, method: "loss", minutes: "14" });
  const rate = run("review-priority", { scores, method: "rate", minutes: "13" });
  const amounts = data => data.tables[0].rows.map(row => [row[0], row[4]]);
  assert.deepEqual(amounts(loss), [["A", 10], ["B", 4], ["C", 0]]);
  assert.deepEqual(amounts(rate), [["B", 8], ["A", 5], ["C", 0]]);
  for (let minutes = 1; minutes <= 100; minutes++) {
    const result = run("review-priority", { minutes: String(minutes) });
    assert.equal(result.tables[0].rows.reduce((sum, row) => sum + row[4], 0), minutes);
  }
});

test("全分野満点なら未配分にし、満点を超える得点は拒否する", () => {
  const result = run("review-priority", { scores: "A,10,10\nB,20,20" });
  assert.match(result.note, /未配分/);
  assert.deepEqual(result.tables[0].rows.map(row => row[4]), [0, 0]);
  for (const scores of ["A,11,10", "A,-1,10", "A,0,0", "A,2.5,10", "A,,10"]) {
    assert.throws(() => run("review-priority", { scores }));
  }
});

test("問題抽選は範囲、必須、除外、重複除去、順序を守る", () => {
  const options = { first: "5", last: "15", count: "6", include: "５〜７，７", exclude: "10-12" };
  for (const order of ["asc", "mixed"]) {
    const result = run("question-picker", { ...options, order });
    const ids = result.tables[0].rows.map(row => row[1]);
    assert.equal(ids.length, 6);
    assert.equal(new Set(ids).size, 6);
    assert.ok([5, 6, 7].every(id => ids.includes(id)));
    assert.ok(ids.every(id => id >= 5 && id <= 15 && (id < 10 || id > 12)));
    if (order === "asc") assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
  }
  assert.equal(run("question-picker", { first: "1", last: "1", count: "1", include: "1", exclude: "" }).text, "1");
});

test("問題抽選は範囲外、逆順、必須と除外の衝突、候補不足を拒否する", () => {
  for (const changes of [
    { include: "61" }, { include: "6-2" }, { exclude: "5" }, { exclude: "13-60,1-4,6-11" },
    { include: "1-11" }, { include: "x" }, { count: "0" }, { count: "201" },
  ]) assert.throws(() => run("question-picker", changes));
});
