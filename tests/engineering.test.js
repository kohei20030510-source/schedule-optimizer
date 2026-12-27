"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/engineering.js");

function run(id, overrides = {}) {
  const tool = tools.find(t => t.id === id);
  return tool.run(Object.freeze({ ...tool.example, ...overrides }));
}

const metric = (result, index) => parseFloat(result.metrics[index][1]);
function near(actual, expected, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) < tolerance * Math.max(1, Math.abs(expected)), actual + " ≈ " + expected);
}

for (const tool of tools) {
  test(tool.title + " ／ 入力例・初期設定・必須項目と出力範囲", () => {
    const keys = [...tool.fields, ...tool.advanced].map(f => f.key);
    assert.deepEqual(Object.keys(tool.example), keys);
    assert.equal(new Set(keys).size, keys.length);
    const defaults = Object.fromEntries(tool.advanced.map(f => [f.key, f.initial ?? ""]));
    for (const field of tool.fields.filter(f => !f.optional)) {
      assert.throws(() => run(tool.id, { [field.key]: "" }));
      assert.throws(() => run(tool.id, { [field.key]: "Infinity" }));
    }
    for (const options of [{}, defaults]) {
      const result = run(tool.id, options);
      assert.ok(result.title && result.metrics.length && result.tables.length && result.note);
      assert.doesNotMatch(JSON.stringify(result), /undefined|NaN|Infinity/);
      for (const t of result.tables) {
        assert.ok(t.title && t.rows.length);
        for (const row of t.rows) {
          assert.equal(row.length, t.headers.length);
          assert.ok(row.every(x => typeof x === "string" || Number.isFinite(x)));
        }
      }
      for (const c of result.curves || []) {
        assert.ok(c.title && c.xLabel && c.yLabel && c.points.length >= 2);
        let previous = -Infinity;
        for (const [x, y] of c.points) {
          assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= previous);
          previous = x;
        }
      }
      for (const [, n] of result.bars?.rows || []) assert.ok(Number.isFinite(n) && n >= 0);
    }
  });
}

test("梁 ／ 中央集中荷重でのせん断力の跳びと支点の反力を検算", () => {
  const r = run("beam", { uniform: "0", loads: "3,12", partial: "", probe: "3" });
  assert.deepEqual(r.metrics.slice(0, 3).map((_, i) => metric(r, i)), [6, 6, 18]);
  assert.deepEqual(r.tables[1].rows.find(row => row[0] === 3), [3, 6, -6, 18, "指定位置"]);
  assert.deepEqual(r.curves[0].points.filter(([x]) => x === 3), [[3, 6], [3, -6]]);
  const end = run("beam", { uniform: "0", loads: "0,8\n6,2", partial: "" });
  assert.ok(end.tables[1].rows.every(([, before, after, moment]) => !before && !after && !moment));
});

test("梁 ／ 分布荷重の重ね合わせ、図の分割点以外にある極値、範囲外の拒否", () => {
  const r = run("beam", { loads: "", partial: "0,6,2", divisions: "5" });
  assert.equal(metric(r, 2), 4 * 6 ** 2 / 8);
  assert.equal(metric(r, 3), 3);
  const sample = run("beam");
  near(metric(sample, 0) + metric(sample, 1), 32);
  near(metric(sample, 1) * 6, 10 * 2 + 4 * 5 + 12 * 3 + 6 * 4);
  near(metric(sample, 3), 8 / 3);
  for (const bad of [{ loads: "6.1,10" }, { partial: "5,4,2" }, { loads: "1,,2" },
    { probe: "7" }, { uniform: "0", loads: "", partial: "" }]) assert.throws(() => run("beam", bad));
});

test("直並列 ／ 並列の電流和、直列の電圧和、電力収支と電源の逆算を確認", () => {
  const params = { banks: "１００，１００\n150", sourceValue: "10", seriesR: "0", reference: "62.5" };
  const r = run("resistors", params);
  assert.deepEqual(r.metrics.slice(0, 4).map((_, i) => metric(r, i)), [200, 10, 50, 500]);
  assert.equal(r.tables[1].rows[0][5], "以下");
  assert.equal(r.tables[1].rows[2][5], "超過");
  const amps = run("resistors", { ...params, source: "current", sourceValue: "50" });
  assert.deepEqual(amps.tables, r.tables);
  near(r.tables[0].rows.reduce((s, row) => s + row[2], 0), 10);
  near(r.tables[1].rows.reduce((s, row) => s + row[4], 0), 500);
  near(metric(r, 4), 200 * Math.sqrt(0.0625 / 150));
  assert.equal(metric(run("resistors", { sourceValue: "0" }), 3), 0);
  for (const banks of ["10,0", "5\n\n6", "1,".repeat(30) + "2"]) assert.throws(() => run("resistors", { banks }));
});

test("RLC ／ 共振電流、半電力点、周波数ごとの電圧と電力を照合", () => {
  const r = run("rlc");
  const values = r.tables[0].rows.map(row => row[2]);
  near(Math.hypot(values[0], values[1] - values[2]), 5);
  const [lo, hi, span, q, peak] = r.tables[1].rows[0];
  near(lo * hi, metric(r, 0) ** 2);
  near(hi - lo, span);
  near(metric(r, 0) / span, q);
  near(peak, 5 / 22);
  const points = r.tables[2].rows;
  assert.equal(points.find(row => row[3] === 0)[4], 1);
  assert.equal(points.filter(row => Math.abs(row[3]) === 45).length, 2);
  for (const [, impedance, amps, angle, factor, watts] of points) {
    near(impedance * amps, 5);
    near(factor, Math.cos(angle * Math.PI / 180));
    near(watts, amps ** 2 * 22);
  }
  assert.throws(() => run("rlc", { start: "0" }));
  assert.throws(() => run("rlc", { end: "" }));
});

test("振動 ／ 静たわみ、ピーク、固有振動数での位相と臨界減衰", () => {
  const r = run("vibration", { frequency: "0", alternative: "80" });
  const [normal, critical] = r.tables[1].rows;
  assert.deepEqual(r.tables[0].rows[0], [6.25, 0, 0, 0]);
  near(normal[2], Math.sqrt(800 / 2 - 8 ** 2 / (2 * 2 ** 2)) / (2 * Math.PI));
  near(normal[3], Math.max(...r.curves[0].points.map(row => row[1])));
  assert.deepEqual(critical, [80, 1, "静的最大", 6.25, 6.25, 5]);
  assert.deepEqual(r.curves[0].series[1].points, r.tables[2].rows.map(row => [row[0], row[5]]));
  assert.equal(r.tables[2].rows.find(row => row[3] === 90)[2], 5);
  assert.throws(() => run("vibration", { damping: "0" }));
  assert.throws(() => run("vibration", { steps: "2" }));
});

test("配管 ／ 層流のHagen–Poiseuille式と遷移域の計算保留を確認", () => {
  const config = { density: "1000", diameter: "10", length: "5", rise: "-1", localK: "0", flow: "0.5" };
  const r = run("pipe", config);
  const expected = 128 * 0.001 * 5 * (0.5 / 60000) / (Math.PI * 0.01 ** 4) / 1000;
  assert.equal(r.metrics[2][1], "層流");
  near(metric(r, 3), expected);
  near(r.tables[0].rows[0][3], expected - 9.80665);
  const transition = run("pipe", { ...config, flow: "1.5" });
  assert.equal(transition.metrics[2][1], "遷移域");
  assert.equal(transition.tables[0].rows[0][0], "—");
  assert.equal(transition.tables[1].rows[3][5], "—");
});

test("配管 ／ 乱流の摩擦係数をColebrook式に代入し、各損失を合計", () => {
  const r = run("pipe");
  for (const [, velocity, re, regime, f, loss, pressure] of r.tables[1].rows) {
    assert.equal(regime, "乱流");
    near(1 / Math.sqrt(f), -2 * Math.log10(0.015 / 25 / 3.7 + 2.51 / (re * Math.sqrt(f))));
    near(loss, (f * 12 / 0.025 + 3) * 998 * velocity ** 2 / 2000);
    near(pressure - loss, 998 * 9.80665 * 1.5 / 1000);
  }
  assert.throws(() => run("pipe", { roughness: "2" }));
  assert.throws(() => run("pipe", { flow: "0" }));
});

test("伝熱 ／ 熱流量の符号、全境界温度、追加材の厚さを検算", () => {
  const r = run("wall", { layers: "100,0.2\n25,0.05", innerFilm: "", outerFilm: "", added: "40" });
  assert.deepEqual(r.metrics.map((_, i) => metric(r, i)), [1, 15, 180, 40]);
  assert.deepEqual(r.curves[0].points, [[0, 20], [100, 12.5], [125, 5]]);
  assert.equal(r.tables[1].rows[0][1], 0.5);
  const reverse = run("wall", { outside: "25" });
  assert.ok(metric(reverse, 2) < 0);
  for (const [, , resistance, , a, b] of reverse.tables[0].rows) near((a - b) / resistance, metric(reverse, 1), 1e-6);
  assert.equal(metric(run("wall", { outside: "20" }), 2), 0);
  assert.throws(() => run("wall", { layers: "5,0" }));
});

test("公差 ／ 非対称公差の全端点と、係数が負の部品の逆算を照合", () => {
  const r = run("tolerance-stack");
  const outcomes = [];
  for (const x of [99.92, 100.12]) for (const y of [59.96, 60.04]) for (const z of [39.47, 39.53]) outcomes.push(x - y - z);
  near(metric(r, 1), Math.min(...outcomes));
  near(metric(r, 2), Math.max(...outcomes));
  near(r.tables[0].rows[1][2], Math.hypot(0.1, 0.04, 0.03));
  assert.deepEqual(r.tables[2].rows[1].slice(1, 3), [0, 0.01]);
  assert.match(r.tables[2].rows[2][3], /不可/);
  const paired = run("tolerance-stack", { parts: "-2,2,-0.5,0.5", targetLow: "-4.101", targetHigh: "-3.901" });
  assert.deepEqual(paired.tables[2].rows[0].slice(1, 3), [-0.049, 0.05]);
  for (const parts of ["0,10,0,1", "1,3,0,-1", "1,3.0045,0,1"]) assert.throws(() => run("tolerance-stack", { parts }));
});

test("不確かさ ／ 各分布と標準誤差、感度の符号、目標からの逆算を照合", () => {
  const r = run("uncertainty");
  const variance = 0.004 ** 2 + 0.005 ** 2 / 3 + 0.002 ** 2 / 6 + 0.00001 / (4 * 5);
  near(metric(r, 0), 25.016);
  near(metric(r, 1), Math.sqrt(variance), 1e-10);
  near(metric(r, 2), 2 * Math.sqrt(variance), 1e-10);
  const allowed = r.tables[2].rows[0][2];
  near(2 * Math.sqrt(variance - 0.004 ** 2 + allowed ** 2), 0.009, 1e-10);
  const fixed = run("uncertainty", { sources: "4,-2,0,u", observations: "5 5 5", target: "0" });
  assert.deepEqual(fixed.metrics.map(row => row[1]), [-3, 0, 0, "目標内"]);
  assert.ok(fixed.bars.rows.every(row => row[1] === 0));
  for (const bad of [{ sources: "4,1,0,bad" }, { observations: "1" }, { observations: "1,,2" }, { sources: "1,1,-2,u" }]) {
    assert.throws(() => run("uncertainty", bad));
  }
});
