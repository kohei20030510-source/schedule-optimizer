"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/lab.js");
const project = require("../workshops/project.js");

const run = id => (values = {}) => {
  const tool = tools.find(t => t.id === id);
  return tool.run(Object.freeze({ ...tool.example, ...values }));
};
const metric = (r, i) => parseFloat(r.metrics[i][1]);
const near = (a, b, tolerance = 1e-8) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`);
function rejects(calculate, cases) {
  for (const args of cases) assert.throws(() => calculate(args), Error, JSON.stringify(args));
}

for (const tool of tools) {
  test(tool.title + " ／ 入力例・初期設定・保存・必須項目・グラフの検証", () => {
    const t = project.integrated(tool, "lab");
    assert.deepEqual(t.fields.map(f => f.key), Object.keys(tool.example));
    const blank = Object.fromEntries(tool.advanced.map(f => [f.key, ""]));
    const initial = project.blankValues(t);
    const sample = Object.fromEntries(tool.fields.map(f => [f.key, tool.example[f.key]]));
    for (const f of tool.fields) rejects(run(tool.id), [{ [f.key]: "" }, { [f.key]: "Infinity" }]);
    for (const values of [tool.example, { ...initial, ...sample }, { ...tool.example, ...blank }]) {
      const r = tool.run(Object.freeze(values));
      assert.ok(r.title && r.note && r.tables.length && r.metrics.length);
      assert.doesNotMatch(JSON.stringify(r), /undefined|NaN|Infinity/);
      for (const t of r.tables) {
        assert.ok(t.rows.length);
        for (const row of t.rows) {
          assert.equal(row.length, t.headers.length);
          assert.ok(row.every(x => typeof x === "string" || Number.isFinite(x)));
        }
      }
      for (const chart of r.curves || []) {
        for (const { points } of chart.series || [chart]) {
          assert.ok(points.length >= 2 && points.every(([x, y], i) =>
            Number.isFinite(x) && Number.isFinite(y) && (!i || x >= points[i - 1][0])));
        }
      }
    }
    const book = new project.Book(project.frame(t.example, "実験", 1));
    const loaded = project.restore(t, JSON.parse(JSON.stringify(book.data())));
    assert.deepEqual(project.execute(t, loaded.current), run(tool.id)());
  });
}

const calibrate = run("sensor-calibration");
test("校正 ／ 未整列の校正表を使い、補間と外挿を区別する", () => {
  const base = { calibration: "２，２０\n0,10\n5,50", readings: "-1,0,1,3,5,6" };
  const normal = calibrate(base).tables[0].rows;
  assert.deepEqual(normal.map(r => r[2]), ["―", 10, 15, 30, 50, "―"]);
  assert.deepEqual(normal.map(r => r[3]), ["範囲外", "校正点", "補間", "補間", "校正点", "範囲外"]);
  const extended = calibrate({ ...base, outside: "extend" });
  assert.deepEqual(extended.tables[0].rows.map(r => r[2]), [5, 10, 15, 30, 50, 60]);
  assert.deepEqual(extended.tables[1].rows[1], [2, 5, 20, 50, 10, 0]);
});
test("校正 ／ 逆変換で減少表を扱い、逆が一意でない場合や列抜けを拒否", () => {
  const calibration = "1\t40\n3\t30\n4\t10";
  const inverse = calibrate({ calibration, direction: "inverse", readings: "20\n40\n35" });
  const readings = inverse.tables[0].rows.map(r => r[2]);
  assert.deepEqual(readings, [3.5, 1, 2]);
  assert.deepEqual(calibrate({ calibration, readings: readings.join(",") }).tables[0].rows.map(r => r[2]), [20, 40, 35]);
  rejects(calibrate, [{ direction: "inverse", calibration: "0,1\n1,2\n3,2" }, { direction: "inverse", calibration: "0,1\n1,2\n3,0" },
    { calibration: "0,1\n0,2" }, { readings: "1,,2" }, { readings: "1,".repeat(1000) + "2" }, { calibration: "0,2" },
    { calibration: "0,1\n,2" }, { outside: "wrong" }]);
});

const calculus = run("time-calculus");
test("時系列 ／ 不等間隔で二次関数を両端も微分し、積分は台形で計算", () => {
  const r = calculus({ data: "0,0\n1,1\n3,9\n7,49", timeUnit: "s", from: "", to: "", baseline: "" });
  assert.deepEqual(r.tables[1].rows.map(row => row[2]), [0, 2, 6, 14]);
  near(metric(r, 0), 0.5 + 10 + 116);
});
test("時系列 ／ 両端補間、基準値の補正、ゼロ交差と実効値を直線の厳密解と比較", () => {
  const r = calculus({ data: "0,5\n10,-5", from: "1", to: "7", timeUnit: "ms", baseline: "2" });
  assert.deepEqual(r.tables[0].rows[0].slice(0, 5), [1, 7, 0.002, -0.008, 0.01]);
  assert.deepEqual(r.tables[1].rows.map(row => row[2]), [-1000, -1000]);
  near(metric(r, 0), -0.006);
  near(metric(r, 2), -1);
  near(metric(r, 3), 2);
  rejects(calculus, [{ from: "18" }, { from: "-1" }, { to: "21" }, { data: "1,1\n1,2" }, { data: "1,2\n\n20,2" },
    { data: "20,1\n0,1" }, { baseline: "1e-999" }]);
});

const spectrum = run("wave-spectrum");
const waveform = (n, f) => Array.from({ length: n }, (_, i) => f(i * 2 * Math.PI / n, i)).join("\n");
test("スペクトル ／ ハン窓を補正し、既知の2周波数と位相、直流を再現", () => {
  const samples = waveform(40, t => 12 + 2 * Math.cos(4 * t + Math.PI / 3) + 3 * Math.sin(7 * t));
  const r = spectrum({ samples, interval: "1000", timeUnit: "us" });
  const peaks = r.tables[0].rows;
  assert.equal(peaks.length, 2);
  near(metric(r, 3), 12);
  assert.deepEqual(peaks[0], [7, 175, 3, -90]);
  assert.deepEqual(peaks[1], [4, 100, 2, 60]);
  assert.equal(spectrum({ samples, threshold: "2.5" }).tables[0].rows.length, 1);
});
test("スペクトル ／ 偶数点のナイキスト成分・直流は等倍、奇数点の最上位は2倍", () => {
  const params = { samples: "4,2,4,2", window: "rect", dc: "keep", interval: "1", timeUnit: "s" };
  const bins = spectrum(params).tables[1].rows;
  assert.deepEqual(bins.map(row => row[2]), [3, 0, 1]);
  const odd = spectrum({ ...params, samples: waveform(9, t => 2 * Math.cos(4 * t)) });
  near(metric(odd, 1), 2);
  near(metric(odd, 0), 4 / 9);
  near(metric(spectrum({ ...params, samples: waveform(16, t => Math.sin(t)) }), 1), 1);
  const flat = spectrum({ samples: "5,5,5,5" });
  assert.equal(flat.metrics[0][1], "なし");
  assert.ok(flat.tables[0].rows.every(row => row[2] === 0));
  rejects(spectrum, [{ samples: "1,2,3" }, { samples: "1,2\n2,3" }, { samples: "1,".repeat(2048) + "1" },
    { interval: "0" }, { peaks: "0.5" }, { dc: "bad" }, { window: "bad" }]);
});

test("スペクトル ／ ハン窓の交互波は同じ高さの隣接成分を残し、ナイキスト周波数を代表にする", () => {
  for (const n of [4, 6, 8, 10, 32, 54]) {
    const samples = waveform(n, (_, i) => i % 2 ? -1 : 1);
    const r = spectrum({ samples, interval: "0.125", timeUnit: "s", threshold: "1" });
    near(metric(r, 0), 4);
    near(metric(r, 1), 1);
    assert.equal(r.tables[0].rows.length, 1);
    assert.deepEqual(r.tables[1].rows.slice(-2).map(row => row[2]), [1, 1]);
    assert.deepEqual(r.curves[0].markers, [[4, 1]]);
  }
});

test("スペクトル ／ 直流を残すハン窓は定数をピーク扱いせず、窓掛け後の表は維持", () => {
  const r = spectrum({ samples: "1 1 1 1 1 1 1 1", interval: "0.125", timeUnit: "s", dc: "keep", window: "hann" });
  assert.equal(r.metrics[0][1], "なし");
  assert.deepEqual(r.curves[0].markers, []);
  assert.deepEqual(r.tables[0].rows.map(row => row[2]), [1, 1, 0, 0, 0]);
  const separate = spectrum({ samples: waveform(32, t => Math.sin(4 * t) + Math.cos(8 * t)) });
  assert.deepEqual(separate.tables[0].rows.map(row => row[0]), [4, 8]);
});

const truss = run("plane-truss");
test("トラス ／ 3:4:5の斜材。頂点の鉛直変位を軸力の仮想仕事で検算", () => {
  const r = truss();
  const nodes = r.tables[0].rows;
  assert.deepEqual(r.tables[1].rows.map(row => row[5]), [6, -10, -10]);
  assert.deepEqual(nodes.map(row => row[8]), [8, 8, 0]);
  const energy = (6 ** 2 * 6000 + 2 * 10 ** 2 * 5000) / (2 * 60000);
  near(metric(r, 3), energy);
  near(nodes[2][3], -2 * energy / 16);
  near(nodes[2][2], 6 * 6000 / 60000 / 2);
  assert.deepEqual(r.truss.members.map(m => m.force), [6, -10, -10]);
  for (const [i, node] of r.truss.nodes.entries()) {
    assert.equal(node.id, nodes[i][0]);
    near(node.ux, nodes[i][2]);
    near(node.uy, nodes[i][3]);
  }
  assert.equal(nodes[2].at(-1), "超過");
  for (const row of r.tables[2].rows) near(row.at(-1), 0);
  near(metric(truss({ factor: "-2" }), 3), energy * 4);
});
test("トラス ／ 軸剛性が異なる直列棒、固定端荷重、支点反力と変形", () => {
  const v = { nodes: "A,0,0,XY\nB,10,0,Y\nC,30,0,Y", members: "A,B,1000\nC,B,4000", loads: "A,2,1\nC,5,0" };
  const r = truss(v);
  near(r.tables[0].rows[2][2], 5 * (10 / 1000 + 20 / 4000));
  assert.deepEqual(r.tables[0].rows[0].slice(7, 9), [-7, -1]);
  assert.deepEqual(r.tables[1].rows.map(row => row[5]), [5, 5]);
  const fixed = truss({ ...v, nodes: v.nodes.replace("C,30,0,Y", "C,30,0,XY"), loads: "B,3,0" });
  near(fixed.tables[0].rows[1][2], 3 / (1000 / 10 + 4000 / 20));
  assert.deepEqual(fixed.tables[1].rows.map(row => row[5]), [1, -2]);
});
test("トラス ／ 機構・拘束不足・部材の二重登録・未知の節点を拒否", () => {
  rejects(truss, [{ members: "A,C,60000\nB,C,60000" }, { nodes: "A,0,0,Y\nB,6,0,Y\nC,3,4,-" },
    { members: "A,B,60000\nB,A,60000" }, { loads: "D,1,0" }, { nodes: "A,0,0,XY\nB,0,0,Y\nC,1,1,-" },
    { nodes: "A,0,0,XY\nB,1,0,Y\nC,2,0,-" }, { loads: "A,1,2\nA,2,3" }, { members: "A,B,0" }]);
});

const gears = run("gear-search");
test("歯車 ／ 1段の軸間・歯数・回転方向、完全一致の案と互いに素の絞り込み", () => {
  const base = { stages: "single", target: "2", teeth: "18,19,36", minCenter: "54", maxCenter: "55", tolerance: "0" };
  const r = gears(base);
  assert.deepEqual(r.metrics.map(x => x[1]), [4, 1, "0 %", "入力と逆方向"]);
  assert.deepEqual(r.tables[1].rows[0], [1, 18, 36, 36, 72, 54, 750, "入力と逆方向"]);
  const coprime = gears({ ...base, hunting: "coprime" });
  assert.equal(metric(coprime, 0), 2);
  assert.equal(metric(coprime, 1), 0);
  near(metric(coprime, 2), 100 / 19);
  rejects(gears, [{ teeth: "60-18" }, { teeth: "4-52" }, { teeth: "18," }, { maxCenter: "10" },
    { teeth: "40", hunting: "coprime" }, { tolerance: "-1" }, { target: "0" }]);
});
test("歯車 ／ 2段を独立に総当たりし、段順のみの重複を除いた順位を照合", () => {
  const r = gears({ teeth: "20-21,40", target: "3", count: "30", minCenter: "", maxCenter: "", tolerance: "30" });
  const all = new Map();
  for (const a of [20, 21, 40]) for (const b of [20, 21, 40]) {
    for (const c of [20, 21, 40]) for (const d of [20, 21, 40]) {
      const key = [`${a}/${b}`, `${c}/${d}`].sort().join(",");
      all.set(key, Math.abs(b / a * (d / c) - 3) / 3 * 100);
    }
  }
  assert.equal(metric(r, 0), all.size);
  const errors = [...all.values()].sort((a, b) => a - b);
  assert.equal(metric(r, 1), errors.filter(e => e <= 30).length);
  for (const [i, row] of r.tables[0].rows.entries()) {
    near(Math.abs(row[8]), errors[i]);
    near(row[9], 1500 * row[1] / row[2] * row[4] / row[5]);
  }
  assert.equal(r.tables[1].rows[1][7], "入力と同方向");
});

const tensile = run("tensile-test");
test("引張 ／ 二直線の交点からヤング率・耐力・最大応力・破断伸びと絞りを照合", () => {
  const r = tensile();
  const stress = 200000 * (720 / 190000 - 0.002);
  near(metric(r, 0), 200);
  near(metric(r, 1), stress);
  assert.deepEqual(r.metrics.slice(2).map(item => parseFloat(item[1])), [450, 1, 18, 35]);
  assert.deepEqual(r.tables[0].rows[0], ["最大荷重", 10, 450, 9000]);
  near(r.tables[0].rows[1][1], 720 / 190000 * 100);
  const [a, b] = r.curves[1].series[1].points;
  near((b[1] - a[1]) / (b[0] - a[0]), 2000);
});
test("引張 ／ 切片のある弾性域、測定点での交差、未到達時に外挿しないことを確認", () => {
  const v = { area: "1", gauge: "100", test: "0,0\n0.1,110\n0.2,210\n0.3,310\n0.5,310", elasticStart: "0.1",
    elasticEnd: "0.3", finalGauge: "", finalArea: "" };
  const r = tensile(v);
  near(r.tables[1].rows[0][4], 10);
  near(metric(r, 1), 310);
  near(r.tables[0].rows[1][1], 0.5);
  const noProof = tensile({ ...v, offset: "0.3" });
  assert.equal(noProof.metrics[1][1], "交点なし");
  assert.equal(noProof.curves.length, 1);
  rejects(tensile, [{ elasticEnd: "0.05" }, { elasticStart: "0.16" }, { area: "0" }, { finalGauge: "49" },
    { finalArea: "30" }, { test: "0,2\n1,1\n2,0", elasticEnd: "4" },
    { test: "0,0\n1,10\n1,15" }, { test: "0,0\n1,-1\n2,2" }, { offset: "0" }]);
});
