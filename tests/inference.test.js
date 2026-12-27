"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/inference.js");
const tool = id => tools.find(r => r.id === id);
const sum = a => a.reduce((s, x) => s + x, 0);
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
function run(id, options = {}) {
  const t = tool(id);
  return t.run({ ...t.example, ...options });
}
function close(x, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(x - expected) <= tolerance, x + " ≠ " + expected);
}
function invalid(id, variants) {
  for (const changes of variants) assert.throws(() => run(id, changes));
}

test("統計7本の入力例と詳細設定の初期値、図と出力表の整合", () => {
  assert.equal(tools.length, 7);
  for (const t of tools) {
    const r = t.run(t.example);
    assert.deepEqual(r, t.run(t.example));
    assert.ok(t.run({ data: t.example.data }).exhibit);
    assert.throws(() => t.run({ data: "" }));
    assert.throws(() => run(t.id, { data: "a,,1" }));
    for (const section of r.tables) {
      assert.ok(section.rows.length);
      for (const row of section.rows) {
        assert.equal(row.length, section.headers.length);
        assert.ok(row.every(x => typeof x === "string" || Number.isFinite(x)));
      }
    }
  }
});

test("Kaplan–Meier法は同時刻の打ち切りをリスク集合に含め、期限で面積を打ち切る", () => {
  const data = "A,5,1\nA,2,0\nA,2,1\nA,7,0";
  const g = run("survival-curve", { data, horizon: "6" }).exhibit.groups[0];
  assert.deepEqual(g.path.map(r => [r.t, r.risk, r.s]), [[2, 4, 0.75], [5, 2, 0.375], [7, 1, 0.375]]);
  assert.equal(g.median, 5);
  close(g.rmst, 2 + 3 * 0.75 + 0.375);
  const delta = 1.959963984540054 / Math.sqrt(12) / Math.abs(Math.log(0.75));
  close(g.path[0].low, 0.75 ** Math.exp(delta));
  close(g.path[0].high, 0.75 ** Math.exp(-delta));
});

test("2群同時刻の発生を超幾何分散で補正し、件数列も正しく展開", () => {
  const data = "A,1,1,2\nA,2,0,1\nB,1,1,1\nB,2,0,3";
  const r = run("survival-curve", { data });
  const expected = 2 - 3 * 3 / 7, variance = 3 * 4 * 3 * 4 / (49 * 6);
  close(r.tables[2].rows[0][0], expected);
  close(r.tables[2].rows[0][1], variance);
  close(r.tables[2].rows[0][2], expected ** 2 / variance);
  const weighted = run("survival-curve", { data, method: "wilcoxon" });
  close(weighted.tables[2].rows[0][0], 7 * expected);
  close(weighted.tables[2].rows[0][1], 49 * variance);
  close(weighted.tables[2].rows[0][2], expected ** 2 / variance);
});

test("発生なし、全件発生、比較不能、期限超過を区別", () => {
  const r = run("survival-curve", { data: "A,1,0\nB,3,0" });
  assert.deepEqual(r.exhibit.groups.map(g => g.median), [null, null]);
  assert.deepEqual(r.exhibit.groups.map(g => g.rmst), [1, 1]);
  assert.equal(r.tables[2].rows[0][2], "―");
  const g = run("survival-curve", { data: "A,2,1" }).exhibit.groups[0];
  assert.equal(g.path[0].s, 0);
  assert.equal(g.path[0].low, null);
  const all = seq(24, i => "A," + (i + 1) + ",1").join("\n");
  assert.equal(run("survival-curve", { data: all }).exhibit.groups[0].median, 12);
  invalid("survival-curve", [{ data: "A,1,2" }, { data: "A,1,1\nB,3,0\nC,4,1" }, { horizon: "11" }, { confidence: "75" }]);
});

test("一元配置分散分析の平方和を分解し全群共通の誤差で対比較", () => {
  const data = "A,1\nA,3\nB,3\nB,5\nC,5\nC,7";
  const r = run("group-anova", { data, method: "pooled" }).exhibit;
  close(r.test.between, 16);
  close(r.test.error, 6);
  close(r.test.f, 4);
  close(r.test.p, (3 / 11) ** 1.5);
  close(r.test.eta, 16 / 22);
  close(r.pairs[0].se, Math.sqrt(2));
  assert.equal(r.pairs[0].df, 3);
});

test("Welchの自由度、Holmの単調性、同時区間の拡大", () => {
  const r = run("group-anova").exhibit;
  close(r.test.f, 11.66630046);
  close(r.test.df2, 9.068552047);
  const pairs = r.pairs.slice().sort((a, b) => a.p - b.p);
  close(pairs[0].adjusted, 6 * pairs[0].p);
  assert.ok(pairs.every((r, i) => r.adjusted >= r.p && r.adjusted <= 1 && (!i || r.adjusted >= pairs[i - 1].adjusted)));
  const wide = run("group-anova", { confidence: "99" }).exhibit;
  assert.ok(wide.pairs.every((p, i) => r.pairs[i].low > p.low && r.pairs[i].high < p.high));
  invalid("group-anova", [{ data: "A,1\nA,3\nB,2\nB,3" }, { data: "A,1\nA,3\nB,2\nB,3\nC,4" },
    { data: "A,1\nA,3\nB,2\nB,3\nC,4\nC,4" }]);
});

test("同点のROCは半分を正解に加算し、APは再現率の増分で重み付け", () => {
  const data = "5,1\n4,0\n4,1\n1,0";
  const d = run("roc-threshold", { data }).exhibit;
  close(d.auc, 3.5 / 4);
  close(d.ap, 0.5 + 0.5 * 2 / 3);
  assert.equal(d.points.length, 4);
  assert.equal(d.points[0].precision, null);
  assert.equal(d.points[d.best].rule, "≥ 4");
  const low = run("roc-threshold", { data, direction: "low" }).exhibit;
  close(low.auc, 1 - d.auc);
});

test("判定損失と感度の下限、同点なら最少の対象件数", () => {
  const v = { data: "1,0,4\n1,1,1", miss: "4", falseAlarm: "1", minimum: "0" };
  const d = run("roc-threshold", v).exhibit;
  assert.equal(d.best, 0);
  close(d.auc, 0.5);
  close(d.ap, 0.2);
  assert.equal(run("roc-threshold", { ...v, minimum: "1" }).exhibit.best, 1);
  invalid("roc-threshold", [{ miss: "0", falseAlarm: "0" }, { data: "5,1,0" }, { data: "5,0\n2,0" }]);
});

test("ロジットの係数・標準誤差・オッズ比が2×2表の解析解に一致", () => {
  const data = "成功,試行,X\n2,10,0\n2,10,0\n6,10,1\n6,10,1";
  const r = run("odds-model", { data, queries: "0\n1\n2" });
  const [b0, b1] = r.tables[0].rows;
  close(b0[1], Math.log(4 / 16));
  close(b1[1], Math.log(6));
  close(b1[2], Math.sqrt(1 / 4 + 1 / 16 + 1 / 12 + 1 / 8));
  close(b1[7], 6);
  assert.deepEqual(r.tables[1].rows.slice(0, 2).map(row => row[1]), [0.2, 0.6]);
  assert.equal(r.tables[1].rows[2].at(-1), "範囲外あり");
  const sd = run("odds-model", { data, queries: "", unit: "sd" });
  close(sd.tables[0].rows[1][7], Math.sqrt(6));
});

test("多変量ロジットのスコア方程式、尤度の単調性、逸脱度残差", () => {
  const r = run("odds-model");
  const raw = tool("odds-model").example.data.split("\n").slice(1).map(s => s.split(",").map(Number));
  const d = r.exhibit.diagnostics;
  for (const j of [1, 2, 3]) close(sum(raw.map((row, i) => (row[0] - row[1] * d[i].estimate) * (j === 1 ? 1 : row[j]))), 0, 1e-5);
  close(sum(d.map(r => r.residual ** 2)), r.tables[2].rows[0][3]);
  const trace = r.tables.at(-1).rows;
  assert.ok(trace.every((row, i) => !i || trace[i - 1][1] <= row[1] + 1e-10));
});

test("完全分離・多重共線性・試行数超過・推定条件の列不足を拒否", () => {
  invalid("odds-model", [{ data: "y,n,x\n0,1,1\n0,1,2\n1,1,3\n1,1,4", queries: "" },
    { data: "y,n,x,z\n0,1,1,2\n1,1,1,2\n0,1,2,4\n1,1,2,4" },
    { data: "y,n,x\n0,1,1\n2,1,2\n1,1,3", queries: "" }, { queries: "1" }]);
});

test("共通効果は逆分散の重み、変量効果は不均一性がないとき共通効果と一致", () => {
  const data = "a,1,1\nb,2,2\nc,1,1";
  const ref = run("meta-forest", { data, model: "fixed" }).exhibit;
  close(ref.summary.effect, 10 / 9);
  close(ref.summary.se, 2 / 3);
  close(ref.summary.weights[1], 1 / 9);
  close(ref.omitted[1].effect, 1);
  for (const model of ["pm", "dl"]) assert.deepEqual(run("meta-forest", { data, model }).exhibit.summary, ref.summary);
  const log = run("meta-forest", { data, scale: "log" });
  close(log.tables[0].rows[0][4], Math.exp(10 / 9));
});

test("Paule–Mandelの方程式とDerSimonian–Lairdの分散推定を検算", () => {
  const { data, summary } = run("meta-forest").exhibit;
  const q = sum(data.map(r => (r.effect - summary.effect) ** 2 / (r.se ** 2 + summary.tau2)));
  close(q, data.length - 1, 1e-12);
  const w = data.map(r => 1 / (r.se * r.se));
  const dl = run("meta-forest", { model: "dl" }).exhibit.summary;
  close(dl.tau2, (summary.q - data.length + 1) / (sum(w) - sum(w.map(x => x * x)) / sum(w)), 1e-12);
  invalid("meta-forest", [{ data: "a,1,1\nb,2,2\na,0,1" }, { data: "a,1,1\nb,2,2\nc,0,0" }]);
});

test("各研究を除いた感度分析で研究間分散も再推定", () => {
  const raw = tool("meta-forest").example.data.split("\n");
  const d = run("meta-forest").exhibit;
  d.omitted.forEach((r, j) => {
    const data = raw.filter((_, i) => i !== j).join("\n");
    const actual = run("meta-forest", { data }).exhibit.summary;
    close(r.effect, actual.effect, 1e-12);
    close(r.tau2, actual.tau2, 1e-12);
  });
});

test("変化点の動的計画法を全分割の列挙と比較", () => {
  const values = [7, 5, 8, 6, 0, 3, 1, 5, 6, 9, 5, 4];
  function brute(a, k) {
    if (k === 1) return sum(a.map(x => (x - sum(a) / a.length) ** 2));
    const scores = [];
    for (let end = 2; end <= a.length - 2 * (k - 1); end++) {
      scores.push(brute(a.slice(0, end), 1) + brute(a.slice(end), k - 1));
    }
    return Math.min(...scores);
  }
  const d = run("change-points", { data: values.join("\n"), minimum: "2", maximum: "6", penalty: "2.5" }).exhibit;
  for (const option of d.options) {
    close(option.loss, brute(values, option.k), 1e-12);
    close(option.score, option.loss + 2.5 * (option.k - 1));
    assert.ok(option.parts.every(p => p.to > p.from));
  }
});

test("定数系列と段差のある系列、費用や件数の制約", () => {
  const v = { data: "a,1\nb,1\nc,1\nd,4\ne,4\nf,4", minimum: "3" };
  const r = run("change-points", v);
  assert.equal(r.exhibit.k, 2);
  assert.deepEqual(r.tables[0].rows[1].slice(1, 5), [4, 6, "d", "f"]);
  assert.equal(run("change-points", { ...v, penalty: "100" }).exhibit.k, 1);
  assert.equal(run("change-points", { ...v, penalty: "100", segments: "2" }).exhibit.k, 2);
  assert.equal(run("change-points", { data: "1\n1\n1\n1\n1\n1", minimum: "2" }).exhibit.k, 1);
  invalid("change-points", [{ ...v, segments: "3" }, { penalty: "-1" }, { data: "1\n2" }]);
});

test("2水準実験の主効果と交互作用は符号付き回帰係数の2倍", () => {
  const rows = ["温度,圧力,強度"];
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const error of [-1, 1]) {
    rows.push([40 + 10 * x, 8 + z, 20 + 2 * x + 4 * z - 3 * x * z + error].join(","));
  }
  const r = run("factorial-design", { data: rows.join("\n") });
  assert.deepEqual(r.exhibit.effects.map(e => [e.label, e.effect]), [["圧力", 8], ["温度×圧力", -6], ["温度", 4]]);
  assert.deepEqual(r.tables[2].rows[0].slice(0, 4), [20, 8, 2, 4]);
  close(sum(r.tables[0].rows.map(row => row[10])) + 8, r.tables[2].rows[0][4]);
  close(r.tables[0].rows[0][4], 1);
});

test("不均衡・組み合わせ不足・純誤差なしの実験を除く", () => {
  const base = tool("factorial-design").example.data;
  invalid("factorial-design", [{ data: base.slice(0, base.lastIndexOf("\n")) },
    { data: base + "\n70,4,8,44" }, { data: base.split("\n").slice(0, -2).join("\n") },
    { data: base.replace(/,\d+$/gm, ",5") }]);
});

test("観測行数の上限、5要因31対比、12区間の出力", () => {
  const data = ["a,b,c,d,e,y", ...seq(384, i => [0, 1, 2, 3, 4].map(j => (i >> j) & 1).concat(i % 7).join(","))].join("\n");
  assert.equal(run("factorial-design", { data }).exhibit.effects.length, 31);
  const values = seq(400, i => i % 3).join("\n");
  assert.equal(run("change-points", { data: values, maximum: "12" }).exhibit.options.length, 12);
  invalid("change-points", [{ data: values + "\n2" }]);
  invalid("roc-threshold", [{ data: seq(501, i => i + "," + (i % 2)).join("\n") }]);
});
