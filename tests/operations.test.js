"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/operations.js");

function run(id, values = {}) {
  const tool = tools.find(t => t.id === id);
  return tool.run({ ...tool.example, ...values });
}

test("出席率は延べ対象回数で求め、遅刻の扱いを切り替えても内訳は変えない", () => {
  assert.equal(run("attendance").metrics[0][1], "83.3%");
  const roster = "A ○ 欠 遅\nB × - -\nC - - -";
  const result = run("attendance", { roster });
  assert.deepEqual(result.metrics.map(row => row[1]), ["50.0%", "2 回", "1 回"]);
  assert.deepEqual(result.tables[0].rows[2], ["C", 0, 0, 0, 0, "対象外"]);
  assert.deepEqual(result.tables[1].rows[0], ["第1回", 2, 1, 0, 1, "50.0%"]);
  const strict = run("attendance", { roster, late: "absent" });
  assert.deepEqual(strict.metrics.map(row => row[1]), ["25.0%", "2 回", "1 回"]);
  assert.equal(run("attendance", { roster: "A -" }).metrics[0][1], "対象外");
});

test("出席簿の記録違い・欠損・IDの重複を見つける", () => {
  for (const roster of ["", "A", "A ?", "A 出\nB 出 欠", "A 出\nＡ 欠", "A\t\t遅"]) {
    assert.throws(() => run("attendance", { roster }));
  }
  assert.throws(() => run("attendance", { late: "" }));
});

test("勤務時間は講師ごとに休憩を引き、日付が変わっても分単位で合計する", () => {
  assert.deepEqual(run("work-hours").tables[0].rows[0], ["T01", 2, 45, 600, "10時間0分"]);
  const shifts = "2028-03-01 1:00 2:00 A 15\n2028-02-29 23:30 1:00 A 10\n2028-02-29 23:00 24:00 B 0";
  const result = run("work-hours", { shifts });
  assert.equal(result.metrics[2][1], "3時間5分");
  assert.deepEqual(result.tables[0].rows[1], ["A", 2, 25, 125, "2時間5分"]);
  assert.equal(result.tables[1].rows[1][2], "23:30〜翌01:00");
});

test("同じ講師の重複、存在しない日、長すぎる休憩と時刻の誤りを検出する", () => {
  const shifts = "2027-01-02 0:59 2:00 A 0\n2027-01-01 23:00 1:00 A 0";
  assert.throws(() => run("work-hours", { shifts }), /重複/);
  for (const value of ["", "2027-02-29 9:00 10:00 T 0", "2027-01-01 1:00 1:00 T 0",
    "2027-01-01 1:00 2:00 T 60", "2027-01-01 24:00 1:00 T 0", "2027-01-01 1:00 2:00 T"]) {
    assert.throws(() => run("work-hours", { shifts: value }));
  }
});

test("振替では同じIDの重複・連続枠を統合し、全員の共通部分だけで開始可能時刻を求める", () => {
  assert.deepEqual(run("makeup-slots").tables[0].rows[0], ["2027-01-05", "16:30〜18:00", "16:30", "16:40"]);
  const availability = [
    "2027-01-05 09:00 10:00 A", "2027-01-05 10:00 11:00 A", "2027-01-05 09:30 10:00 A",
    "2027-01-05 09:10 10:30 B", "2027-01-05 09:00 18:00 C",
    "2027-01-06 13:00 18:00 A", "2027-01-06 13:00 18:00 B",
  ].join("\n");
  const result = run("makeup-slots", { availability });
  assert.deepEqual(result.tables[0].rows, [["2027-01-05", "09:10〜10:30", "09:10", "09:10"]]);
  assert.deepEqual(run("makeup-slots", { availability, duration: "81" }).tables, []);
});

test("振替で終了と開始が同時刻なら候補なし、1人だけ・逆順時刻・空欄はエラー", () => {
  const availability = "2027-01-01 10:00 12:00 A\n2027-01-01 12:00 14:00 B";
  assert.deepEqual(run("makeup-slots", { availability }).tables, []);
  for (const invalid of [{ availability: "2027-01-01 10:00 12:00 A" },
    { availability: "2027-01-01 12:00 10:00 A" }, { duration: "" }]) {
    assert.throws(() => run("makeup-slots", invalid));
  }
});

test("母標準偏差で偏差値を算出し、満点・0点・同順位を含める", () => {
  const split = run("score-distribution", { scores: "A 0\nB 100" });
  assert.deepEqual(split.metrics.map(row => row[1]), ["2 人", "50.00 点", "50.00 点"]);
  assert.deepEqual(split.tables[1].rows, [[1, "B", 100, "60.0"], [2, "A", 0, "40.0"]]);
  assert.deepEqual(split.tables[0].rows[0], ["100点", 1, "50.0%"]);
  assert.deepEqual(split.tables[0].rows.at(-1), ["0〜9点", 1, "50.0%"]);
  assert.deepEqual(run("score-distribution").tables[1].rows.map(r => r[0]), [1, 2, 3, 3, 5, 6]);
});

test("全員同点なら偏差値は未定義。満点超え・小数・ID重複・空欄を拒否する", () => {
  const tied = run("score-distribution", { scores: "A 40\nB 40" });
  assert.equal(tied.tables[1].rows[1][3], "算出不可");
  for (const bad of [{ scores: "A 101" }, { scores: "A 0.5" }, { scores: "A 5\nA 7" }, { width: "" }, { maximum: "0" }]) {
    assert.throws(() => run("score-distribution", bad));
  }
});

test("繰り返し抽選しても全員1席で、最前列希望と指定空席を守る", () => {
  for (let i = 0; i < 40; i++) {
    const rows = run("seat-planner").tables[0].rows;
    assert.ok(rows[0].includes("A01") && rows[0].includes("A07"));
    assert.equal(rows[1][3], "指定空席");
    const seats = rows.flatMap(row => row.slice(1));
    assert.equal(seats.filter(id => id === "空き").length, 1);
    assert.deepEqual(seats.filter(id => id.startsWith("A")).sort(),
      ["A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08", "A09", "A10"]);
  }
});

test("座席・希望・IDの誤りと、最前列や教室全体の席数不足を検出する", () => {
  for (const invalid of [{ students: "" }, { students: "A A" }, { front: "A11" }, { front: "A01 A01" },
    { blocked: "1-1 1-1" }, { blocked: "0-2" }, { rowCount: "2" },
    { students: "A B", front: "A B", blocked: "1-1 1-2 1-3" }]) {
    assert.throws(() => run("seat-planner", invalid));
  }
});

test("講習は科目ごとに端数を切り上げて既習分を除き、週の上限と休講週を守る", () => {
  const result = run("course-plan");
  assert.deepEqual(result.metrics.map(row => row[1]), ["11 コマ", "11 コマ", "0 コマ"]);
  assert.deepEqual(result.tables[1].rows[2], ["国語", 2, 0, 2, 0]);
  assert.equal(result.tables[0].rows[2][2], 0);
  assert.equal(result.tables[0].rows.at(-1)[4], 0);
  const shortage = run("course-plan", { capacities: "2 0 4" });
  assert.equal(shortage.metrics[2][1], "5 コマ");
  assert.equal(shortage.tables[1].rows.reduce((sum, row) => sum + row[4], 0), 5);
  const closed = run("course-plan", { capacities: "0" });
  assert.equal(closed.tables[0].rows[0][4], 11);
});

test("講習の配分数は枠数と必要数の小さい方で、どの科目も必要コマ数を超えない", () => {
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++) for (let n = 0; n <= 12; n++) {
    const subjects = `数学 480 ${a}\n英語 320 ${b}`;
    const result = run("course-plan", { subjects, capacities: `0 ${n} 0 2` });
    const [weeks, plans] = result.tables.map(table => table.rows);
    assert.ok(weeks.every(([, limit, count]) => count >= 0 && count <= limit));
    assert.ok(plans.every(([, total, done, planned, missing]) => missing >= 0 && total === done + planned + missing));
    assert.equal(plans.reduce((sum, p) => sum + p[3], 0), Math.min(10 - a - b, n + 2));
  }
});

test("講習の目標を超える実施済み数や不正な期間・上限を拒否する", () => {
  for (const bad of [{ subjects: "数学 80 2" }, { subjects: "数学 80 0\n数学 80 0" },
    { capacities: "" }, { capacities: "-1" }, { capacities: "2,,4" }, { start: "9999-12-31" }, { duration: "0" }]) {
    assert.throws(() => run("course-plan", bad));
  }
});
