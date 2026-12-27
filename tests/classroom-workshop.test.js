"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const extensions = require("../workshops/classroom.js");
const tools = [...require("../tools/classroom.js"), ...require("../tools/operations.js")];

function run(id, updates = {}, seed = 17, sample = true) {
  const t = tools.find(tool => tool.id === id);
  const e = extensions[id];
  const v = Object.freeze({ ...t.example, ...(sample ? e.example : {}), ...updates });
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  return e.refine(v, t.run(v, random), t, random);
}

test("全12本で元の入力と詳細例を受け付け、入力を変更せず再現可能な結果を返す", () => {
  assert.deepEqual(Object.keys(extensions).sort(), tools.map(t => t.id).sort());
  for (const t of tools) {
    const e = extensions[t.id];
    assert.ok(e.fields.every(f => f.optional && typeof e.example[f.key] === "string"));
    assert.deepEqual(e.fields.map(f => f.key).sort(), Object.keys(e.example).sort());
    for (const sample of [false, true]) {
      const result = run(t.id, {}, 17, sample);
      assert.deepEqual(result, run(t.id, {}, 17, sample));
      assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|undefined/);
      for (const table of result.tables ?? []) {
        assert.ok(table.title);
        assert.ok(table.rows.every(row => row.length === table.headers.length));
      }
      if (result.tasks) {
        assert.equal(result.tasks.length, new Set(result.tasks).size);
        assert.ok(result.tasks.length <= 500);
      }
    }
    for (const f of e.fields) {
      assert.throws(() => run(t.id, { [f.key]: {} }));
      if (f.type === "number") for (const invalid of [String(f.min - 1), String(f.max + 1), "1.2", "NaN"]) {
        assert.throws(() => run(t.id, { [f.key]: invalid }));
      }
    }
  }
});

test("固定・辞退の両方を扱い、決定した面談だけをIDなしで出力する", () => {
  const result = run("meeting-planner");
  assert.equal(result.events.length, 2);
  assert.doesNotMatch(JSON.stringify(result.events), /A0[1-4]/);
  assert.deepEqual(result.tables[1].rows, [["A01", "S2", "S1"], ["A02", "S1", "未決定"], ["A03", "S4", "S3"], ["A04", "S3", "辞退"]]);
  assert.deepEqual(result.tables.at(-1).rows[0], ["S1", 2, 2, 1]);
  assert.throws(() => run("meeting-planner", { locks: "A04 S3" }), /固定/);
  assert.throws(() => run("meeting-planner", { meetingMinutes: "31" }), /重複/);
  assert.throws(() => run("meeting-planner", { withdrawn: "A05" }), /辞退/);
});

test("時限別の時間変更に合わせて以後の時限を移し、休講日を除外する", () => {
  const result = run("lesson-timetable");
  assert.equal(result.metrics[0][1], "16:35");
  assert.equal(result.tables[0].rows[2][3], "12:15");
  assert.equal(result.events.length, 15);
  assert.equal(result.events[1].duration, 60);
  assert.ok(result.events.every(e => e.date !== "2027-04-19"));
  assert.throws(() => run("lesson-timetable", { classes: "2 理科 R3\n2 演習 R4" }), /重複/);
  assert.throws(() => run("lesson-timetable", { daysOff: "2027-04-18" }), /開講予定日/);
  assert.throws(() => run("lesson-timetable", { firstDate: "9999-12-29" }), /9999/);
});

test("改定月、一時費用、割引、予算を月ごとに反映する", () => {
  const result = run("fee-comparison");
  const rows = result.tables[1].rows;
  assert.deepEqual(rows[0].slice(0, 5), [1, 12200, 1400, 12200, 200]);
  assert.equal(rows[3][1], 11000);
  assert.equal(rows.at(-1)[3], 136800);
  assert.equal(result.tasks.length, 1);
  assert.throws(() => run("fee-comparison", { surcharges: "1 値引き -11000" }), /上回/);
  assert.throws(() => run("fee-comparison", { changeMonth: "13" }), /改定/);
});

test("個別報告と内部チェックを分離し、提出締切と次回授業を別々の予定にする", () => {
  const result = run("lesson-report");
  assert.match(result.text, /前回より2点上がりました/);
  assert.match(result.text, /16:00〜17:20/);
  assert.doesNotMatch(result.text, /宛先|送信/);
  assert.equal(result.events[0].date, "2027-02-07");
  assert.equal(result.events[1].duration, 80);
  assert.match(run("lesson-report", { quiz: "0 10 0" }).text, /同じ得点/);
  for (const updates of [{ quiz: "11 10" }, { due: "2027-01-31" }, { nextClass: "2027-02-08 23:10 80" }, { homework: "" }]) {
    assert.throws(() => run("lesson-report", updates));
  }
});

test("他問との逆相関・前回との差・無回答を抽出し、分散ゼロでは係数を出さない", () => {
  const result = run("question-analysis", { key: "A B", responses: "A01 - B\nA02 A X", priorRates: "60 50" });
  assert.deepEqual(result.tables[1].rows[0].slice(1, 4), ["50.0%", "-10", "-1.000"]);
  assert.deepEqual(result.tables[2].rows, [["問1", "無回答", "A", "50.0%"]]);
  assert.equal(run("question-analysis").tables[1].rows[4][3], "算出不可");
  assert.throws(() => run("question-analysis", { priorRates: "70" }), /設問数/);
  assert.throws(() => run("question-analysis", { reviewId: "ABSENT" }), /受験ID/);
});

test("シフト移動候補は準備時間を守り、解決後だけ予定を出力する", () => {
  const result = run("shift-check");
  assert.equal(result.events, undefined);
  const fixes = result.tables.at(-1).rows;
  assert.deepEqual(fixes[2].slice(2), ["R3", "17:30〜18:50"]);
  assert.equal(fixes[0][2], "—");
  const noSpace = run("shift-check", { open: "16:00", close: "16:40" });
  assert.ok(noSpace.tables.at(-1).rows.every(row => row[3] === "候補なし"));
  const fixed = run("shift-check", { shifts: "2027-02-01 16:00 17:20 A R1\n2027-02-01 17:30 18:50 A R1" });
  assert.equal(fixed.events[1].duration, 80);
  assert.throws(() => run("shift-check", { close: "13:00" }));
});

test("対象外を飛ばす連続欠席と必要出席数を、表示の丸めに依存せず計算する", () => {
  const result = run("attendance", { roster: "A 出 欠 - ×\nB - - - -", remaining: "1" });
  const rows = result.tables[2].rows;
  assert.deepEqual(rows[0].slice(1, 5), [2, 3, "—", "50.0%"]);
  assert.match(rows[0][5], /全出席でも目標未達/);
  assert.equal(rows[1][2], 1);
  assert.equal(run("attendance", { roster: "A -", remaining: "0" }).tables[2].rows[0][4], "対象外");
  assert.throws(() => run("attendance", { streak: "0" }));
});

test("講師別・週別に抽出し、日曜から月曜にまたがる勤務の間隔を正しく集計する", () => {
  const result = run("work-hours", { staffId: "A", weekLimit: "80", restMinutes: "60",
    shifts: "2027-01-03 23:00 1:00 A 20\n2027-01-04 1:30 3:00 A 10\n2027-01-04 2:30 3:30 STAFF2 0" });
  assert.deepEqual(result.tables[2].rows, [["A", "2026-12-28", 1, 100, 20], ["A", "2027-01-04", 1, 80, 0]]);
  assert.equal(result.tables[3].rows[0][4], 30);
  assert.equal(result.events[0].duration, 120);
  assert.doesNotMatch(JSON.stringify(result), /STAFF2/);
  assert.throws(() => run("work-hours", { staffId: "ZZZ" }), /講師ID/);
});

test("振替の候補範囲から予約済み時間と前後の余裕を除き、確定した1件だけを出力する", () => {
  const result = run("makeup-slots");
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].start, "17:15");
  assert.deepEqual(result.tables[0].rows[0].slice(1), ["17:15", "17:05", "17:20", 4]);
  assert.throws(() => run("makeup-slots", { booking: "2027-01-08 17:25" }), /候補/);
  const none = run("makeup-slots", { margin: "180", booking: "" });
  assert.equal(none.metrics[2][1], "0 日");
  assert.equal(none.events, undefined);
});

test("個票に他の受験者のIDを含めず、前回との差と集団内の順位を示す", () => {
  const result = run("score-distribution", { focusId: "A01" });
  assert.doesNotMatch(JSON.stringify(result), /A0[2-6]/);
  assert.equal(result.tables[1].rows[0][0], 3);
  assert.deepEqual(result.tables[2].rows[0], ["A01", 68, 72, "+4", "目標まであと3点"]);
  assert.throws(() => run("score-distribution", { priorScores: "A01 68\nA01 59" }), /重複/);
  assert.throws(() => run("score-distribution", { goalScore: "101" }));
});

test("座席の再抽選でも固定・最前列・前後左右の制約を守り、教卓側の表示を反転する", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const result = run("seat-planner", {}, seed);
    const students = new Map(result.tables[1].rows.map(([id, row, col]) => [id, [row, col]]));
    assert.deepEqual(students.get("A01"), [1, 2]);
    assert.deepEqual(students.get("A07"), [1, 4]);
    const [y, x] = students.get("A02");
    assert.ok(Math.abs(y - 3) + Math.abs(x - 1) > 1);
    assert.equal(result.tables[2].rows[2][3], "A01");
    assert.equal(result.tables[0].rows[1][3], "指定空席");
  }
  for (const fixedSeats of ["A01 3-1", "A02 2-3", "A02 1-1\nA03 1-2"]) {
    assert.throws(() => run("seat-planner", { fixedSeats }));
  }
  assert.throws(() => run("seat-planner", { columnCount: "2", rowCount: "1", students: "A B",
    front: "", blocked: "", fixedSeats: "", apart: "A B" }), /配置/);
});

test("講習は休講日と日別上限を反映して再配分し、実施済み回数を飛ばす", () => {
  const result = run("course-plan");
  assert.equal(result.events.length, 11);
  assert.equal(result.events[0].title, "数学 第2回");
  assert.equal(result.events[1].start, "10:30");
  assert.ok(result.events.every(e => e.date !== "2027-07-21"));
  const short = run("course-plan", { weekdays: "月", dailyLimit: "1" });
  assert.equal(short.metrics[2][1], "7 コマ");
  assert.equal(short.events.length, 4);
  assert.throws(() => run("course-plan", { classStart: "23:30" }), /翌日/);
  assert.throws(() => run("course-plan", { closures: "2028-01-01" }), /期間外/);
});
