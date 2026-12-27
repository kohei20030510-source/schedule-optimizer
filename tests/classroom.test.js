"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/classroom.js");

function run(id, values = {}) {
  const tool = tools.find((item) => item.id === id);
  return tool.run({ ...tool.example, ...values });
}

test("面談希望が競合しても、割り当てをずらして全員が参加できる", () => {
  const result = run("meeting-planner");
  assert.deepEqual(result.tables[0].rows.map((row) => row[2]), ["A02", "A01", "A04", "A03"]);
  assert.equal(result.metrics[1][1], "2 人");
  assert.equal(result.tables.length, 1);
});

test("面談枠が余っても希望外には入れず、未決定の申込を表示する", () => {
  const result = run("meeting-planner", { requests: "A S1\nB S1\nC S2 S1" });
  assert.deepEqual(result.metrics.map((row) => row[1]), ["2 人", "2 人", "1 人"]);
  const rows = result.tables[0].rows;
  assert.equal(rows[2][2], "空き");
  assert.equal(rows[3][2], "空き");
  assert.equal(result.tables[1].rows.length, 1);
  assert.notEqual(result.tables[1].rows[0][0], rows[0][2]);
});

test("面談3人・2枠の全希望パターンで最大人数と最小順位和が全探索に一致する", () => {
  const slots = "X 2028-02-29 9:00\nY 2028-02-29 09:30";
  const options = ["X", "Y", "XY", "YX"];
  for (const a of options) for (const b of options) for (const c of options) {
    const choices = [a, b, c];
    const requests = choices.map((order, i) => [i, ...order].join(" ")).join("\n");
    const { rows } = run("meeting-planner", { slots, requests }).tables[0];
    const actual = rows.filter((row) => row[2] !== "空き");
    assert.equal(new Set(actual.map((row) => row[2])).size, actual.length);
    let rankSum = 0;
    for (const [slot, , id] of actual) {
      const rank = choices[id].indexOf(slot) + 1;
      assert.ok(rank > 0);
      rankSum += rank;
    }
    let best = 0;
    for (const [x, y] of [[0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]]) {
      const xRank = choices[x].indexOf("X");
      const yRank = choices[y].indexOf("Y");
      best = Math.max(best, (xRank < 0 ? 0 : 9 - xRank) + (yRank < 0 ? 0 : 9 - yRank));
    }
    assert.equal(actual.length * 10 - rankSum, best);
  }
});

test("面談の重複や不正な希望・日時を検出する", () => {
  for (const invalid of [
    { slots: "" }, { slots: "S1 2027-02-29 12:00" }, { slots: "S1 2027-08-01 24:00" },
    { slots: "S1 2027-02-01 9:00\nS2 2027-02-01 09:00" },
    { requests: "" }, { requests: "A S1 S1" }, { requests: "A S1\nＡ S2" },
    { requests: "B X" }, { requests: "B" }, { requests: "姓名 S1" },
  ]) assert.throws(() => run("meeting-planner", invalid));
});

test("時間割は指定した休憩だけ変更し、最後の授業後に休憩を足さない", () => {
  const result = run("lesson-timetable");
  assert.deepEqual(result.metrics.map((row) => row[1]), ["16:55", "400 分", "75 分"]);
  assert.equal(result.tables[0].rows[2][1], "12:35");
  const end = run("lesson-timetable", { start: "23:00", count: "2", duration: "30", exceptions: "1 0" });
  assert.equal(end.metrics[0][1], "24:00");
  for (const values of [{ start: "23:59" }, { count: "1" }, { gap: "" }, { exceptions: "1 30\n1 15" }]) {
    assert.throws(() => run("lesson-timetable", values));
  }
});

test("月の数量と指定月数を料金に掛け、値下げと旧料金0円にも対応する", () => {
  const result = run("fee-comparison");
  assert.deepEqual(result.metrics.map((row) => row[1]), ["10,800 円", "11,500 円", "+700 円"]);
  assert.match(result.text, /\+8,400 円/);
  const lower = run("fee-comparison", { fees: "教材費\t２\t100\t0" });
  assert.equal(lower.metrics[2][1], "-200 円");
  assert.match(lower.text, /-100\.00%/);
  assert.match(run("fee-comparison", { fees: "教材費 1 0 300" }).text, /算出できません/);
  assert.match(run("fee-comparison", { fees: "教材費 1 30000 29999" }).text, /減少率は0.01%未満/);
  for (const fees of ["", "本 2 100", "本 2 1,000 300", "本 1,000 300", "本 0 300 400", "本 1.5 100 100", "本 1 0 -1"]) {
    assert.throws(() => run("fee-comparison", { fees }));
  }
});

test("報告文は任意項目が空なら省き、句点を重複させない", () => {
  const result = run("lesson-report");
  assert.match(result.text, /次回は、一次関数の文章題の演習を予定しています。/);
  assert.match(result.text, /今回の宿題/);
  const short = run("lesson-report", { homework: "", next: "", progress: "自力で解けました" });
  assert.match(short.text, /自力で解けました。/);
  assert.doesNotMatch(short.text, /宿題|次回|。。/);
  assert.throws(() => run("lesson-report", { progress: " " }));
});

test("正答率に無回答を含め、同数の誤答をすべて表示する", () => {
  const result = run("question-analysis");
  assert.deepEqual(result.metrics.map((row) => row[1]), ["4 人", "3.25 問", "65.0%"]);
  assert.deepEqual(result.tables[0].rows[2], ["問3", "B", 2, "50.0%", 1, "A（1人）"]);
  const tie = run("question-analysis", { key: "A x²", responses: "X Ａ x2\nY b x²\nZ C -" });
  assert.equal(tie.tables[0].rows[0][5], "b・C（各1人）");
  assert.equal(tie.tables[0].rows[1][2], 1);
  for (const responses of ["", "A B", "A A A A A A\nA A B C D E", "X\tA\tB\t\tD\tE"]) {
    assert.throws(() => run("question-analysis", { responses }));
  }
});

test("講師とブースの重複は一組として集計し、内包された予定の長さも正しく求める", () => {
  const sample = run("shift-check");
  assert.deepEqual(sample.metrics.map((row) => row[1]), ["4 件", "1 組", "1 組"]);
  const shifts = "2027-01-01 12:00 12:30 A X\n2027-01-01 10:00 14:00 A X";
  assert.deepEqual(run("shift-check", { shifts }).tables[0].rows, [[2, 1, "講師 A・ブース X", "30 分重複"]]);
});

test("終了と次の開始が同じ場合や日付をまたぐ準備時間を処理する", () => {
  const shifts = "2027-01-01 22:00 24:00 A -\n2027-01-02 0:00 1:00 A -\n2027-01-02 0:10 1:00 B -";
  assert.equal(run("shift-check", { shifts, gap: "0" }).tables.length, 1);
  assert.equal(run("shift-check", { shifts, gap: "5" }).metrics[2][1], "1 組");
  for (const invalid of ["", "2027-02-30 1:00 2:00 A -", "2027-03-01 14:00 13:00 A B"]) {
    assert.throws(() => run("shift-check", { shifts: invalid }));
  }
});

const { plan } = tools.find(t => t.id === "meeting-planner");
function slot(id, time, room = "R1", date = "2028-02-29") {
  return { id, date, time, room };
}

test("面談の固定枠を守り、元の希望順位・空き枠・未決定の理由を入力順に返す", () => {
  const data = {
    slots: [slot("S1", "09:30"), slot("S2", "9:00"), slot("S3", "09:00", "R2"), slot("S4", "08:30")],
    requests: [
      { id: "A", choices: ["S1", "S2"] }, { id: "B", choices: ["S2", "S1"] },
      { id: "C", choices: ["S3"] }, { id: "D", choices: ["S2"] }, { id: "E", choices: ["S2", "S3"] },
    ],
    locked: { A: "S2" },
    duration: 30,
  };
  const before = structuredClone(data);
  const result = plan(data);
  assert.deepEqual(data, before);
  assert.deepEqual(result.assignments, [
    { id: "B", slot: "S1", rank: 2, locked: false },
    { id: "A", slot: "S2", rank: 2, locked: true },
    { id: "C", slot: "S3", rank: 1, locked: false },
  ]);
  assert.deepEqual(result.free, ["S4"]);
  assert.deepEqual(result.waiting.map(r => r.id), ["D", "E"]);
  assert.match(result.waiting[0].reason, /S2.*固定/);
  assert.match(result.waiting[1].reason, /1枠.*固定.*残り/);
  const unlocked = plan({ ...data, locked: {} });
  assert.ok(unlocked.assignments.every(a => a.rank === 1 && !a.locked));
  assert.ok(unlocked.waiting.every(r => r.reason.includes("他の申込")));
});

test("面談の時間重複を入力順に依存せず検出し、同時刻の別室・別日と24時ちょうどの終了は許可する", () => {
  const requests = [{ id: "A", choices: ["X"] }];
  const schedule = (slots, duration = 30) => plan({ slots, requests, duration });
  assert.throws(() => schedule([slot("X", "10:00"), slot("Y", "09:31")]), /Y.*X.*重複/);
  assert.throws(() => schedule([slot("X", "23:31")]), /翌日/);
  assert.throws(() => schedule([slot("X", "24:00")]), /24時間/);
  assert.throws(() => schedule([slot("X", "09:00", "R1", "2027-02-29")]), /日付/);
  const slots = [slot("X", "23:30"), slot("Y", "23:30", "R2"), slot("Z", "23:30", "R1", "2028-03-01")];
  assert.deepEqual(schedule(slots).free, ["Y", "Z"]);
  assert.equal(schedule([slot("X", "00:00")], 1440).assignments.length, 1);
});

test("面談管理のID・入力の型・固定先・重複に誤りがあれば日本語で案内する", () => {
  const slots = [slot("X", "09:00"), slot("Y", "10:00")];
  const requests = [{ id: "A", choices: ["X"] }, { id: "B", choices: ["X", "Y"] }];
  const data = { slots, requests, duration: 30 };
  assert.throws(() => plan(), /面談枠/);
  for (const duration of [undefined, "30", null, 0, 30.5, Infinity, 1441]) {
    assert.throws(() => plan({ ...data, duration }), /面談時間/);
  }
  for (const invalid of [[], [null], [slot("X", "09:00", "第1室")], [slot("X", "09:00"), slot("X", "10:00")],
    [slot(null, "09:00")], [slot("X", ["09:00"])], [slot("X", "00:00", undefined, ["2027-01-01"])]]) {
    assert.throws(() => plan({ ...data, slots: invalid }), /面談枠/);
  }
  for (const invalid of [[], [null], [requests[0], requests[0]], [{ id: "A", choices: [] }], [{ id: "A", choices: "X" }],
    [{ id: "A", choices: ["X", "X"] }], [{ id: "A", choices: ["Z"] }], [{ id: "氏名", choices: ["X"] }]]) {
    assert.throws(() => plan({ ...data, requests: invalid }), /申込/);
  }
  for (const locked of [null, [], new Map(), { A: "Z" }, { C: "Y" }, { A: "Y" }, { A: null }, { A: "X", B: "X" }]) {
    assert.throws(() => plan({ ...data, locked }), /固定/);
  }
});

test("面談管理の上限120枠・120人をすべて使用でき、全員固定・全枠固定でも最適化が破綻しない", () => {
  const slots = Array.from({ length: 120 }, (_, i) => slot("S" + i, "9:00", "R" + i));
  const choices = slots.map(s => s.id);
  const requests = slots.map((_, i) => ({ id: "A" + i, choices }));
  const data = { slots, requests, duration: 30 };
  const assigned = plan(data);
  assert.equal(new Set(assigned.assignments.map(a => a.id)).size, 120);
  assert.equal(new Set(assigned.assignments.map(a => a.slot)).size, 120);
  assert.equal(assigned.assignments.reduce((total, a) => total + a.rank, 0), 7260);
  const locked = Object.fromEntries(requests.map((r, i) => [r.id, slots[119 - i].id]));
  const fixed = plan({ ...data, locked });
  assert.equal(fixed.assignments.length, 120);
  assert.ok(fixed.assignments.every(a => a.locked && a.slot === locked[a.id]));
  const full = plan({ duration: 30, slots: [slots[0]], requests: requests.map(r => ({ ...r, choices: ["S0"] })), locked: { A0: "S0" } });
  assert.equal(full.waiting.length, 119);
  assert.equal(full.free.length, 0);
  assert.throws(() => plan({ ...data, slots: [...slots, slots[0]] }), /120/);
  assert.throws(() => plan({ ...data, requests: [...requests, requests[0]] }), /120/);
});

// 固定した応募者を含む全割り当てを列挙し、人数が同じ場合だけ順位の合計を比較する。
function exhaustiveOptimum({ requests, locked }) {
  const used = new Set();
  let best = { count: -1, sum: Infinity };
  function visit(i, sum) {
    if (i === requests.length) {
      if (used.size > best.count || (used.size === best.count && sum < best.sum)) best = { count: used.size, sum };
      return;
    }
    const { id, choices } = requests[i];
    if (!locked[id]) visit(i + 1, sum);
    choices.forEach((target, index) => {
      if (used.has(target) || (locked[id] && locked[id] !== target)) return;
      used.add(target);
      visit(i + 1, sum + index + 1);
      used.delete(target);
    });
  }
  visit(0, 0);
  return best;
}

test("3枠から希望順を変えた675通りで固定を守り、決定人数・順位合計が全探索と一致する", () => {
  const slots = [slot("X", "09:00"), slot("Y", "09:30"), slot("Z", "10:00")];
  const options = ["X", "Y", "Z", "XY", "YX", "YZ", "ZY", "XZ", "ZX", "XYZ", "XZY", "YXZ", "YZX", "ZXY", "ZYX"];
  for (const fixed of "XYZ") for (const a of options) for (const b of options) {
    const requests = ["XYZ", a, b, "XY"].map((order, i) => ({ id: "A" + i, choices: [...order] }));
    const data = { slots, requests, duration: 30, locked: { A0: fixed } };
    const { assignments, free, waiting } = plan(data);
    assert.equal(new Set([...assignments.map(r => r.slot), ...free]).size, 3);
    assert.equal(new Set([...assignments, ...waiting].map(r => r.id)).size, 4);
    assert.equal(assignments.find(r => r.id === "A0").slot, fixed);
    for (const item of assignments) {
      const order = requests.find(r => r.id === item.id).choices;
      assert.equal(item.locked, item.id === "A0");
      assert.equal(order[item.rank - 1], item.slot);
    }
    const actual = { count: assignments.length, sum: assignments.reduce((n, r) => n + r.rank, 0) };
    assert.deepEqual(actual, exhaustiveOptimum(data));
  }
});
