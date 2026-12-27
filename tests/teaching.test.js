"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { day, iso, clock, time, rows, value, round } = require("../tools/common.js");
const tools = require("../tools/teaching.js");
const project = require("../workshops/project.js");
const run = (id, changes = {}) => {
  const tool = tools.find(t => t.id === id);
  return tool.run({ ...tool.example, ...changes });
};
const first = result => result.tables[0].rows;

test("共通入力は全角数値とタブを扱い、空行・非十進数・表現範囲外の値を拒否する", () => {
  assert.equal(value("１２．５", "数字", 0, 13), 12.5);
  assert.equal(value("0e-400", "数字", 0, 1), 0);
  for (const raw of ["", null, true, "NaN", "0x10", "1e-400", "1e400", "1 2", "101"]) {
    assert.throws(() => value(raw, "数字", 0, 100));
  }
  assert.throws(() => value(2.5, "人数", 1, 20, true));
  assert.deepEqual(rows("\ufeff\nA\tB\t\r\nC\tD\n", "項目"), ["A\tB\t", "C\tD"]);
  for (const s of ["", "A\n\nB", "A\nB\nC"]) assert.throws(() => rows(s, "項目", 2));
  assert.equal(round(-0.001), 0);
  assert.throws(() => round(Infinity));
});

test("日付と時刻の往復で月末・うるう日・24時を保持する", () => {
  for (const date of ["1000-01-01", "2000-02-29", "9999-12-31"]) assert.equal(iso(day(date)), date);
  assert.equal(iso(day("2028-02-28") + 2), "2028-03-01");
  for (const s of ["2025-02-29", "2000-01-00", "2020/1/1", "2100-02-29", ""]) assert.throws(() => day(s));
  assert.throws(() => iso(day("1000-01-01") - 1));
  assert.throws(() => iso(day("9999-12-31") + 1));
  for (const n of [0, 61, 1439, 1440]) assert.equal(time(clock(n), "時刻", true), n);
  assert.throws(() => clock(1441));
  assert.throws(() => time("24:00"));
  assert.throws(() => time("11:60"));
});

test("進行表は最低時間と予備を守り、遅れの分だけ希望を減らす", () => {
  const r = run("lesson-design");
  assert.deepEqual(first(r).map(line => line[3]), [7, 16, 27, 15, 5, 4]);
  assert.equal(r.events.length, 5);
  assert.equal(r.events[0].start, "18:36");
  assert.equal(first(r).at(-1)[1], "19:50");
  assert.throws(() => run("lesson-design", { duration: "56" }), /あと3分/);
  assert.throws(() => run("lesson-design", { start: "23:00" }), /翌日/);
  assert.throws(() => run("lesson-design", { plan: "" }));
});

test("進行表は1分刻みの変更でも合計を保ち、同率の端数は先の活動に配る", () => {
  for (let n = 7; n <= 40; n++) {
    const blocks = first(run("lesson-design", { plan: "A,1,9\nB,1,9\nC,3,3", duration: String(n), delay: "0", reserve: "2" }));
    assert.equal(blocks.reduce((a, r) => a + r[3], 0), n);
    assert.equal(blocks[2][3], 3);
    assert.ok([0, 1].includes(blocks[0][3] - blocks[1][3]));
    assert.ok(blocks[0][3] <= 9 && blocks.at(-1)[3] >= 2);
  }
});

test("宿題は未提出と直しの二重計上を避け、要直しのうち確認済みの問題を除外する", () => {
  const r = run("homework-log", { view: "pending" });
  assert.deepEqual(first(r)[0], ["S01", "期限超過", "6 8", "4", 5]);
  assert.equal(first(r).length, 3);
  assert.deepEqual(r.tables[1].rows[5], [6, 2, 1]);
  assert.equal(run("homework-log", { log: "a\t１～８\t-\t-" }).tasks.length, 0);
  for (const log of ["a,-,1,-", "a,1,-,1", "a,1-9,-,-", "a,4-2,-,-", "a,1 1,-,-", "a,-,-,-\na,-,-,-"]) {
    assert.throws(() => run("homework-log", { log }));
  }
});

test("総当たりは2〜40人で全組が一度だけ登場し、奇数人数の見学は1人1回", () => {
  for (let n = 2; n <= 40; n++) {
    const ids = Array.from({ length: n }, (_, i) => "ID" + i);
    const rounds = n % 2 ? n : n - 1;
    const r = run("peer-rounds", { ids: ids.join(" "), rounds: String(rounds), first: "1", start: "" });
    const pairs = new Set();
    const rests = [];
    for (const [, , group, rest] of first(r)) {
      for (const pair of group.split(" ／ ")) pairs.add(pair.split("・").sort().join());
      if (rest !== "―") rests.push(rest);
    }
    assert.equal(pairs.size, n * (n - 1) / 2);
    assert.deepEqual(rests.sort(), n % 2 ? ids.sort() : []);
    for (const [id, ...others] of r.tables[1].rows) {
      assert.deepEqual(others.filter(s => s !== "見学").sort(), ids.filter(s => s !== id).sort());
    }
  }
});

test("前回の次の回から再開できる。重複と日付越えは入力エラー", () => {
  const full = first(run("peer-rounds", { first: "1", rounds: "7" }));
  assert.deepEqual(first(run("peer-rounds")).map(r => r[2]), full.slice(1, 5).map(r => r[2]));
  for (const data of [{ ids: "A B A" }, { start: "23:50" }, { rounds: "7" }]) assert.throws(() => run("peer-rounds", data));
});

test("観点別の個人出力は他のIDを含まず、目標ぴったりは助言から除く", () => {
  const r = run("rubric", { focus: "S01" });
  assert.doesNotMatch(JSON.stringify(r), /S02|S03/);
  assert.equal(first(r)[0][3], "根拠「事実や具体例を一つ加える」");
  assert.equal(first(run("rubric", { scores: "P,7", criteria: "内容,10,見直す" }))[0][3], "全観点で目標達成");
  assert.throws(() => run("rubric", { focus: "S04" }));
  assert.throws(() => run("rubric", { scores: "P,6,3,1,0" }));
});

test("引き継ぎは確認日の時点での担当に絞り、同日なら下の行を優先", () => {
  const history = "A,2027-04-15,T01,未着手,-,印刷\nA,2027-04-16,T03,完了,-,済\nA,2027-04-15,T02,対応中,2027-04-15,増刷";
  const r = run("handover", { history, owner: "T02" });
  assert.deepEqual(first(r), [["本日", "2027-04-15", "T02", "A", "対応中", "増刷"]]);
  assert.equal(r.tables[1].rows.length, 2);
  assert.equal(run("handover", { history, today: "2027-04-16" }).tasks.length, 0);
  assert.throws(() => run("handover", { history, owner: "T01" }));
});

test("放物線と直線の交点、接点、一致、範囲外、定数を区別する", () => {
  const r = run("function-plot");
  assert.deepEqual(r.tables[1].rows.filter(([pair]) => pair === "f と g"), [["f と g", "(0, -3)"], ["f と g", "(3, 0)"]]);
  assert.ok(r.curves[0].series[0].points.some(([x, y]) => x === 1 && y === -4));
  const special = run("function-plot", { functions: "a,0.1,-0.2,0.1\nb,0,0,0\nc,0,0,3\nd,0,0,3" });
  const points = Object.fromEntries(special.tables[1].rows);
  assert.equal(points["a と b"], "(1, 0)");
  assert.equal(points["c と d"], "全域で一致");
  assert.equal(points["c と x軸"], "範囲内になし");
  assert.throws(() => run("function-plot", { to: "-4" }));
  assert.throws(() => run("function-plot", { functions: "a,0.00001,1,2" }));
});

test("入試は得点率で選択し、科目別の切り捨てと同点時の入力順を再現する", () => {
  assert.deepEqual(first(run("entrance-score"))[0], ["A方式", "物理", 388, 500, 77.6, 380, 8]);
  const data = { marks: "甲,1,3\n乙,5,10\n丙,10,20", systems: "例,甲:100,乙 丙,1,15,42" };
  assert.deepEqual(first(run("entrance-score", { ...data, rounding: "floor" }))[0], ["例", "乙", 40, 115, 34.78, 42, -2]);
  assert.equal(first(run("entrance-score", { ...data, rounding: "nearest" }))[0][2], 41);
  for (const systems of ["例,甲:100,甲 丙,1,15,-", "例,甲:100,乙,2,15,-", "例,丁:100,-,0,0,-", "例,-,-,0,0,-"]) {
    assert.throws(() => run("entrance-score", { ...data, systems }));
  }
});

test("原稿用紙は行頭禁則、見出し、字下げ、改行、白紙と枚数超過を扱う", () => {
  const r = run("writing-grid", { body: "字".repeat(19) + "。次\n「段落」" });
  const [a, b, c] = r.manuscript.pages[0];
  assert.equal(a[0], "　");
  assert.equal(a.at(-1), "字。");
  assert.equal(b[0], "次");
  assert.equal(c[0], "「");
  assert.equal(run("writing-grid", { body: "", limit: "3" }).manuscript.pages.length, 3);
  const limit = run("writing-grid", { body: "字".repeat(400) });
  assert.equal(limit.metrics[2][1], "1枚超過");
  assert.equal(run("writing-grid", { body: "字".repeat(400), indent: "manual" }).manuscript.pages.length, 1);
  assert.throws(() => run("writing-grid", { body: "字\n".repeat(405) }));
});

test("作業の再計算でも本文の冒頭の空白と空行を保持する", () => {
  const grid = project.integrated(tools.find(t => t.id === "writing-grid"), "teaching");
  const frame = project.frame({ ...grid.example, body: "\n　　文字" }, "", 1);
  assert.deepEqual(project.execute(grid, frame).manuscript.pages[0], [[], ["　", "　", "文", "字"]]);
  const cite = project.integrated(require("../tools/college.js").find(t => t.id === "citation-check"), "college");
  const refs = project.frame({ ...cite.example, body: "\n[1]\n参考文献" }, "", 1);
  assert.equal(project.execute(cite, refs).tables.find(t => t.title === "引用の対応表").rows[0][2], "2");
});

test("原稿用紙はファイル末尾の改行で白紙を増やさず、段落間の空行は残す", () => {
  for (const newline of ["\n", "\r\n", "\r"]) {
    const r = run("writing-grid", { body: ("あ" + newline).repeat(20) });
    assert.equal(r.manuscript.pages.length, 1);
    assert.equal(r.manuscript.pages[0].length, 20);
  }
  const r = run("writing-grid", { body: "あ\n\nい\n" });
  assert.deepEqual(r.manuscript.pages[0][1], []);
  assert.equal(r.manuscript.pages[0].length, 3);
});
