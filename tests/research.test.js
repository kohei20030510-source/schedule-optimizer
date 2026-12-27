"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/research.js");
const { csv } = require("../export.js");
function run(id) {
  const t = tools.find(tool => tool.id === id);
  return args => t.run({ ...t.example, ...args });
}
const means = run("mean-test"), chi = run("independence"), kappa = run("rater-kappa");
const survey = run("survey-size"), join = run("data-join"), reshape = run("reshape");
function near(a, b, tolerance = 1e-7) {
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), a + " ≈ " + b);
}

test("対応ありの差はB−A。欠測行を組ごとに除き、母平均差の区間を示す", () => {
  const out = means();
  const [, , , , df, p, low, high] = out.tables[0].rows[0];
  assert.equal(df, 5);
  near(p, 0.034625108);
  near(low, 0.44647036);
  near(high, 7.886863);
  const target = means({ target: "4.166666666666667" });
  near(target.tables[0].rows[0][5], 1);
  assert.equal(target.tables[0].rows[0][6], low);
});
test("Welchは列ごとに欠測を除外し、自由度を整数に丸めない", () => {
  const out = means({ sample: "0,1\n2,3\n3,6\n-,5", mode: "welch" });
  assert.deepEqual(out.tables[1].rows.map(r => r[1]), [3, 4]);
  const [diff, , , , df, p] = out.tables[0].rows[0];
  near(diff, 25 / 12);
  assert.ok(df > 4 && df < 5);
  near(p, 0.20139996);
  const single = means({ sample: "3,1\n3,2", mode: "welch" });
  near(single.tables[0].rows[0][4], 1);
});
test("小数の丸めで架空の分散を作らない。欠測だけ、非数、行数不足も検定しない", () => {
  for (const mode of ["paired", "welch"]) {
    for (const sample of ["0,0.1\n0,0.1\n0,0.1", "-,1\n-,2", "1,2", "NaN,1\n3,4", "1,2,3\n1,4"]) {
      assert.throws(() => means({ mode, sample }));
    }
  }
  assert.throws(() => means({ sample: "0.1,0.2\n0.2,0.3\n0.3,0.4" }), /一定/);
});
test("2×2の超幾何分布の両側確率と補正なしのχ²検定を区別する", () => {
  const out = chi({ counts: "A,1,9\nB,11,3" });
  near(out.metrics[1][1], 10.9714285714);
  near(out.metrics[3][1], 0.000925274);
  near(out.metrics[5][1], 0.002759456);
  const equal = chi({ counts: "A,2,2\nB,2,2" });
  assert.equal(equal.metrics[5][1], 1);
  assert.match(equal.note, /5未満は4セル/);
  assert.equal(chi({ counts: "A,1,1\nB,1,1\nC,2,2" }).metrics[3][1], 1);
  for (const counts of ["a,1,0\nb,2,0", "a,1,2", "a,1,2\na,3,4", "a,-1,2\nb,2,2"]) assert.throws(() => chi({ counts }));
});
test("評価者間の一致は未評価を除き、全員同じ分類ならκを保留する", () => {
  const out = kappa();
  near(out.metrics[4][1], 6 / 11);
  assert.equal(out.tables[2].rows.length, 3);
  assert.equal(kappa({ pairs: "1,低,低" }).metrics[4][1], "算出不可");
  assert.equal(kappa({ pairs: "1,低,低\n2,中,中" }).metrics[4][1], 1);
  assert.throws(() => kappa({ pairs: "x,高,-" }));
  assert.throws(() => kappa({ pairs: "1,高,低\n1,低,低" }));
});
test("調査人数は有限母集団補正と回収率を考慮。0件、全員該当、割り切れる大数", () => {
  assert.equal(survey({ population: "" }).metrics[2][1], "385件");
  assert.equal(survey({ population: "120" }).metrics[2][1], "92件");
  assert.equal(survey({ margin: ".5", rate: ".12", population: "" }).metrics[3][1], "32012500件");
  assert.match(survey({ yes: "0" }).metrics[1][1], /^0 〜/);
  assert.match(survey({ yes: "120" }).metrics[1][1], /〜 100%$/);
  assert.throws(() => survey({ yes: "121" }));
  assert.throws(() => survey({ population: "119" }));
});

test("2表の結合は多対1。先頭0、引用符内の改行、元表の行順、空の列を維持する", () => {
  const v = { left: '\ufeffID,内容\r\n01,"a,b"\r\n01,"x""y\nz"\r\n1,\r\n', right: "番号\t区分\n01\t甲\n3\t乙" };
  const result = join(v).tables[0].rows;
  assert.deepEqual(result, [["01", "a,b", "01", "甲"], ["01", 'x"y\nz', "01", "甲"], ["1", "", "", ""]]);
  assert.equal(join({ ...v, keep: "inner" }).tables[0].rows.length, 2);
  assert.equal(join({ ...v, keep: "both" }).tables[0].rows.length, 4);
});
test("結合時に正規化で重複した参照キー、不完全なCSV、キーの空欄を知らせる", () => {
  assert.throws(() => join({ norm: "fold", right: "番号,条件\nＡ,1\na,2" }), /重複/);
  for (const left of ['ID,x\n1,"a', "ID,ID\n1,x", "ID,x\n,x", "ID,x\n1", 'ID,x\n1,"a"b']) assert.throws(() => join({ left }));
});
test("縦横の表をCSV経由で往復し、欠測とゼロを区別する", () => {
  const sheet = "ID,A,B\n01,0,\n02,2,3";
  const a = reshape({ sheet }).tables[0];
  const b = reshape({ sheet: csv(a), to: "wide" }).tables[0];
  assert.deepEqual(b.rows, [["01", "0", ""], ["02", "2", "3"]]);
  assert.equal(reshape({ sheet, missing: "drop" }).tables[0].rows.length, 3);
  assert.throws(() => reshape({ sheet: "ID,A,B\n1,a,1\n1,a,2", to: "wide" }), /重複/);
  for (const to of ["long", "wide"]) assert.throws(() => reshape({ sheet: "ID,A,B\n 1,a,1", to }), /空白/);
});
