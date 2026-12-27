"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, report, example } = require("../studios/analysis.js");
const { csv } = require("../export.js");

function result(questions, responses, id) {
  return report(parse({ questions, responses }), id);
}

test("入力例で全員分の設問数、合計点、得点分布と中央値を検算する", () => {
  const all = report(parse(example));
  assert.equal(all.count, 12);
  assert.equal(all.total, 100);
  assert.equal(all.questions.rows.length, 10);
  assert.deepEqual(all.statistics.bins, [1, 1, 4, 2, 4]);
  assert.equal(all.statistics.mean, 760 / 12);
  assert.equal(all.statistics.median, 62.5);
  assert.equal(all.statistics.min, 15);
  assert.equal(all.statistics.max, 100);
  for (const score of all.scores) assert.equal(score.correct + score.wrong + score.blank, 10);
});

test("表計算から貼り付けた見出し・全角英数字・改行・末尾空欄を正しく扱う", () => {
  const all = result(
    "\uFEFF単元\t正解\t配点\r\n文字\tＡ\t５\r\n計算\t５\t１５\r\n",
    "ID\t問1\t問2\r\nＳ０１\tA\t\r\nS02\ta\t５\r\n",
  );
  assert.deepEqual(all.scores, [
    { id: "S01", score: 5, correct: 1, blank: 1, wrong: 0 },
    { id: "S02", score: 15, correct: 1, blank: 0, wrong: 1 },
  ]);
  assert.equal(all.statistics.sd, 5);
  assert.deepEqual(all.questions.rows[1], ["問2", "計算", 15, "5", "50.0%", 0, 1, "―"]);
});

test("単元の得点率に配点と人数を反映し、誤答と無解答を区別する", () => {
  const all = result("文法,A,10\n読解,B,20\n文法,C,30", "X,A,B,-\nY,A,H,J");
  assert.equal(all.units[0].name, "文法");
  assert.equal(all.units[0].max, 40);
  assert.equal(all.units[0].average, 10);
  assert.equal(all.units[0].ratio, 0.25);
  assert.equal(all.units[1].ratio, 0.5);
  assert.deepEqual(all.questions.rows[2].slice(4), ["0.0%", 1, 1, "J（1人）"]);
});

test("誤答の上位3件を人数順、同数なら入力順で表示する", () => {
  const all = result("集合,5,20", "A,8\nB,6\nC,8\nD,9\nE,6\nF,6\nG,7\nH,-\nI,5");
  assert.deepEqual(all.questions.rows[0].slice(4), ["11.1%", 7, 1, "6（3人）、8（2人）、9（1人）"]);
});

test("得点率分布は区間の左端を含み、100%を最終区間に入れる", () => {
  const questions = Array.from({ length: 5 }, () => "語彙,A,1").join("\n");
  const responses = Array.from({ length: 6 }, (_, i) => [
    `P${i}`, ...Array.from({ length: 5 }, (_, j) => i > j ? "A" : "-"),
  ].join(",")).join("\n");
  assert.deepEqual(result(questions, responses).statistics.bins, [1, 1, 1, 1, 2]);
  const one = result("数学,2,1", "P1,2");
  assert.equal(one.statistics.sd, 0);
  assert.equal(one.statistics.median, 1);
});

test("個人別データは他の受験者を削除した場合と完全に一致し、CSVにも他人の情報がない", () => {
  const questions = "語彙,A,20\n文法,B,10\n語彙,C,20";
  const only = "Student1,-,C,B";
  const partial = result(questions, `OtherID,NOT_PUBLIC,B,C\n${only}`, "Student1");
  assert.deepEqual(partial, result(questions, only, "Student1"));
  assert.equal(partial.statistics, undefined);
  assert.deepEqual(partial.review, [["語彙", 40, "問1、問3"], ["文法", 10, "問2"]]);
  assert.deepEqual(partial.questions.rows[0], ["問1", "語彙", 20, "―", "A", "無解答"]);
  assert.doesNotMatch(csv(partial.questions), /OtherID|NOT_PUBLIC/);
  assert.throws(() => result(questions, only, "Unknown"), /ID/);
});

test("全問正解なら解き直しなし。負の数の解答と無解答記号も区別する", () => {
  const perfect = result("計算,-4,100", "ID1,-4\nID2,-", "ID1");
  assert.deepEqual(perfect.review, []);
  assert.equal(perfect.scores[0].score, 100);
  const formula = result("計算,2,5", "ID1,=1+1", "ID1");
  assert.match(csv(formula.questions), /"'=1\+1"/);
});

test("設問・解答の欠落、列ずれ、重複ID、配点範囲と回答の長さを検証する", () => {
  for (const questions of ["", "単元,正解,配点", ",A,5", "図形,-,1", "図形,,1", "図形,A,0",
    "図形,A,1.5", "図形,A,1001", "図形,A,10,5", "図形,A,1\n".repeat(101)]) {
    assert.throws(() => parse({ questions, responses: "S01,A" }));
  }
  for (const responses of ["", "ID,問1", "S01", "S01,A,\n", "S01,A\ns01,B", "S01,A\nＳ０1,B",
    "氏名,A", "-ID,A", "S01,A\n\nS02,B", "A,1234567890123", "A,\u0000"]) {
    assert.throws(() => parse({ questions: "図形,A,5", responses }));
  }
});

test("JSON読み込みでは未知の項目、不正な型、巨大なデータを拒否する", () => {
  const roundtrip = JSON.parse(JSON.stringify(example));
  assert.deepEqual(parse(roundtrip), parse(example));
  for (const data of [null, false, [], {}, { ...roundtrip, extra: true }, { ...roundtrip, questions: 23 },
    { ...roundtrip, responses: {} }, { ...roundtrip, responses: "x".repeat(150001) },
    { ...roundtrip, questions: "x".repeat(6001) }]) assert.throws(() => parse(data), /形式/);
});

test("上限の100問・100人まで集計でき、101人を拒否する", () => {
  const questions = Array(100).fill("文法,A,1000").join("\n");
  const responses = Array.from({ length: 100 }, (_, i) => `ID${i}${",A".repeat(100)}`).join("\n");
  const all = result(questions, responses);
  assert.equal(all.total, 100000);
  assert.equal(all.statistics.mean, all.total);
  assert.equal(all.statistics.bins.at(-1), 100);
  assert.throws(() => result(questions, `${responses}\nID100${",A".repeat(100)}`), /100行/);
});
