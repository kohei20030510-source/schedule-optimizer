"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const project = require("../workshops/project.js");
const tools = require("../tools/design.js");
const { csv } = require("../export.js");

const sample = id => args => {
  const t = tools.find(tool => tool.id === id);
  return t.run(Object.freeze({ ...t.example, ...args }));
};
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), actual + " ≈ " + expected);
}
const metric = (result, i) => parseFloat(result.metrics[i][1]);
function invalid(run, cases) {
  for (const args of cases) assert.throws(() => run(args), Error, JSON.stringify(args));
}

for (const tool of tools) {
  test("設計 ／ " + tool.title + "の入力例・初期値・空欄・CSV・保存復元", () => {
    const t = project.integrated(tool, "engineering");
    const example = t.example;
    assert.deepEqual(Object.keys(example), t.fields.map(f => f.key));
    const blank = Object.fromEntries(tool.advanced.map(({ key }) => [key, ""]));
    const base = Object.fromEntries(tool.fields.map(({ key }) => [key, example[key]]));
    const defaults = { ...project.blankValues(t), ...base };
    assert.deepEqual(tool.run(defaults), tool.run({ ...base, ...blank }));
    const run = sample(t.id);
    for (const { key, type } of t.fields) {
      if (Object.hasOwn(base, key)) invalid(run, [{ [key]: "" }]);
      if (type === "number" || type === "select") invalid(run, [{ [key]: "NaN" }, { [key]: "Infinity" }]);
    }
    for (const args of [example, defaults]) {
      const book = new project.Book(project.frame(args, "条件1", 319));
      const restored = project.restore(t, JSON.parse(JSON.stringify(book.data())));
      const result = project.execute(t, restored.current);
      assert.deepEqual(result, run(args));
      assert.ok(result.title && result.note && result.text && result.metrics.length && result.tables.length);
      assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|undefined|null/);
      for (const table of result.tables) {
        assert.ok(table.rows.length);
        assert.equal(csv(table).trimEnd().split("\n").length, table.rows.length + 1);
        for (const row of table.rows) {
          assert.equal(row.length, table.headers.length);
          assert.ok(row.every(cell => Number.isFinite(cell) || typeof cell === "string"));
        }
      }
      for (const chart of result.curves || []) {
        const lines = chart.series || [chart];
        assert.ok(lines.length <= 4);
        for (const { points } of lines) {
          assert.ok(points.length >= 2);
          assert.ok(points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
          if (tool.id !== "gas-cycle") assert.ok(points.every(([x], i) => !i || x >= points[i - 1][0]));
        }
      }
    }
  });
}

const section = sample("section-properties");
test("組立断面 ／ 分割した矩形と一体の矩形で図心と二次モーメントが一致する", () => {
  const a = section({ parts: "-5,-10,10,20", axisX: "1", axisY: "-2" });
  const b = section({ parts: "−５，−１０，３，２０\n-2\t-10\t7\t20", axisX: "1", axisY: "-2" });
  assert.deepEqual(a.metrics, b.metrics);
  near(metric(a, 3), 10 * 20 ** 3 / 12);
  near(metric(a, 4), 20 * 10 ** 3 / 12);
  near(a.tables[1].rows[0][2], 10 * 20 ** 2 / 6);
  const moved = a.tables[2].rows[1];
  near(moved[3], 10 * 20 ** 3 / 12 + 800);
  near(moved[4], 20 * 10 ** 3 / 12 + 200);
  near(moved[5], -400);
  invalid(section, [{ parts: "0,0,10,10\n9,9,3,3" }, { parts: "0,0,2" }, { parts: "0,,1,2" }, { parts: "0,0,0,10" }]);
});

const plane = sample("stress-plane");
test("応力変換 ／ 単軸、等二軸、純せん断と応力不変量", () => {
  const uni = plane({ sx: "100", sy: "0", tau: "0", angle: "45" });
  near(metric(uni, 0), 50);
  near(metric(uni, 1), -50);
  near(metric(uni, 3), 100);
  const iso = plane({ sx: "40", sy: "40", tau: "0" });
  assert.equal(iso.tables[0].rows[1][1], "任意");
  near(metric(iso, 3), 40);
  const shear = plane({ sx: "0", sy: "0", tau: "20", angle: "45", spacing: "1" });
  near(metric(shear, 0), 20);
  near(metric(shear, 1), 0);
  near(metric(shear, 3), 20 * Math.sqrt(3));
  for (const [, x, y, t] of plane({ spacing: "1", offset: "-150" }).tables[1].rows) {
    near(x + y, 100);
    near(x * y - t ** 2, 0, 2e-6);
  }
});

const shaft = sample("shaft-twist");
test("段付き軸 ／ 中実軸の理論値、荷重反転、打ち消し", () => {
  const segments = "200,20,0,80,10";
  const a = shaft({ segments, load: "1" });
  const theta = 10 * 200 / (80 * Math.PI * 20 ** 4 / 32);
  near(metric(a, 1), theta * 180 / Math.PI);
  near(metric(a, 2), 16 * 10000 / (Math.PI * 20 ** 3));
  near(metric(a, 3), 10 * theta / 2);
  const b = shaft({ segments, load: "-2" });
  near(metric(b, 1), -2 * metric(a, 1));
  near(metric(b, 3), 4 * metric(a, 3));
  const c = shaft({ segments: "200,20,0,80,-10\n" + segments });
  near(metric(c, 0), 0);
  near(metric(c, 1), metric(a, 1));
  invalid(shaft, [{ segments: "20,10,11,80,0" }, { segments: "20,10,10,80,0" }, { segments: "20,10,0,0,50" }]);
});

const bearing = sample("bearing-duty");
test("定格寿命 ／ 玉軸受・ころ軸受の指数、停止中を含む平均回転速度と必要荷重の逆算", () => {
  const base = { duty: "2,1000,30\n10,0,30", rating: "4", factor: "1" };
  const a = bearing(base);
  near(metric(a, 0), 2);
  near(metric(a, 1), 500);
  near(metric(a, 2), 8e6);
  near(metric(a, 3), 8e6 / 30000);
  near(metric(bearing({ ...base, rating: String(metric(a, 4)) }), 3), 20000);
  const b = bearing({ ...base, type: "roller" });
  near(metric(b, 2), 1e6 * 2 ** (10 / 3));
  near(metric(bearing({ duty: "1,100,20\n3,200,10", factor: "1" }), 0), Math.cbrt(14));
  invalid(bearing, [{ duty: "1,0,10" }, { duty: "-1,10,10" }, { duty: "10,100,0" }]);
});

const heat = sample("heat-exchanger");
test("熱交換器 ／ 容量流量が等しいときのNTUと並流の上限", () => {
  const params = { streams: "100,1,1\n0,1,1", u: "1000", surface: "1", target: "50", fouling: "0" };
  const rows = heat(params).tables[0].rows;
  near(rows[0][4], 50 * (1 - Math.exp(-2)));
  assert.equal(rows[0][5], "有限面積では不可");
  near(rows[1][4], 50);
  near(rows[1][5], 1);
  near(heat({ ...params, target: "0" }).tables[0].rows[1][5], 0);
  assert.equal(heat({ ...params, target: "110" }).tables[0].rows[1][5], "有限面積では不可");
  invalid(heat, [{ streams: "10,1,2" }, { streams: "0,1,2\n10,1,2" }, { target: "15" }]);
});
test("熱交換器 ／ 異なる熱容量流量と汚れを含む面積逆算の往復", () => {
  for (const streams of ["80,1,1.8\n20,1.2,2", "80,1,4\n20,1.2,2", "80,1,1\n20,1,1.0000000001"]) {
    const result = heat({ streams, target: "40" });
    result.tables[0].rows.forEach((row, i) => {
      const verify = heat({ streams, target: "40", surface: String(row[5]) });
      near(verify.tables[0].rows[i][4], 40);
    });
  }
});

const gas = sample("gas-cycle");
test("理想気体 ／ 定積・等温・定圧の仕事、エントロピー、第一法則の収支", () => {
  const r = gas({ steps: "定積,600\n等温,2\n定圧,3" });
  assert.equal(r.metrics.length, 4);
  const [a, b, c] = r.tables[1].rows;
  near(a[2], 250);
  near(a[3], 0);
  near(b[3], 200 * Math.log(2));
  near(b[4], 0);
  near(b[5], Math.log(2) / 3);
  near(c[3], 100);
  near(c[2], 350);
  near(metric(r, 0) - metric(r, 1) - metric(r, 2), metric(r, 3));
  invalid(gas, [{ steps: "不明,300" }, { steps: "断熱,0" }, { steps: "定積,0.0001" }]);
});
test("理想気体 ／ オットーサイクルの圧縮比と熱効率、断熱でのエントロピー保存", () => {
  const r = gas();
  near(metric(r, 4), 100 * (1 - 8 ** -0.4));
  near(r.tables[1].rows[0][2], 0);
  near(r.tables[1].rows[2][5], 0);
  near(metric(r, 3), 0);
  const { points, markers } = r.curves[0];
  assert.deepEqual(points[0], points.at(-1));
  assert.equal(markers.length, 5);
  for (const [volume, pressure] of points.slice(0, 97)) near(pressure * volume ** 1.4, 100);
});
test("理想気体 ／ 等温での往復の正味仕事はゼロで、熱効率を示さない", () => {
  const r = gas({ steps: "等温,3\n等温,1" });
  assert.equal(r.metrics.length, 4);
  assert.equal(metric(r, 2), 0);
  for (const [volume, pressure] of r.curves[0].points) near(pressure * volume, 100);
});

const step = sample("servo-step");
test("ステップ応答 ／ 臨界減衰の解析式と許容幅到達時刻", () => {
  const r = step({ damping: "1", omega: "1" });
  const [, , low, high, , peak, overshoot, settled] = r.tables[0].rows[0];
  const response = x => 1 - Math.exp(-x) * (1 + x);
  near(response(low), 0.1);
  near(response(high), 0.9);
  near(response(settled), 0.98);
  assert.equal(peak, "―");
  assert.equal(overshoot, 0);
  for (const damping of ["0.9999999999", "1.0000000001"]) {
    near(metric(step({ damping, omega: "1" }), 2), settled);
  }
});
test("ステップ応答 ／ 減衰振動の最終整定と過減衰での時刻の尺度", () => {
  for (const damping of [0.02, 0.3, 0.69, 0.88]) {
    const result = step({ damping: String(damping), omega: "1" });
    const b = Math.sqrt(1 - damping ** 2);
    const time = metric(result, 2);
    near(metric(result, 1), 100 * Math.exp(-damping * Math.PI / b));
    const error = t => Math.abs(Math.exp(-damping * t) * (Math.cos(b * t) + damping * Math.sin(b * t) / b));
    near(error(time), 0.02);
    assert.ok(error(time - 1e-5) > 0.02);
    assert.ok(error(Math.ceil(time * b / Math.PI) * Math.PI / b) <= 0.02);
  }
  const slow = step({ damping: "20", omega: "1" });
  near(metric(slow, 2), 2 * metric(step({ damping: "20", omega: "2" }), 2));
});

const power = sample("power-factor");
test("交流電力 ／ 単相の電流・基本式と三相のY、Δの容量比", () => {
  const params = { volts: "100", hz: "50", loads: "4,0.8,遅れ", goal: "1" };
  const r = power({ ...params, system: "single" });
  near(metric(r, 2), 3);
  near(metric(r, 3), 3000 * 1e6 / (2 * Math.PI * 50 * 100 ** 2));
  near(metric(r, 4), 40);
  const star = power({ ...params, system: "star" });
  const delta = power({ ...params, system: "delta" });
  near(metric(star, 3), 3 * metric(delta, 3));
  near(metric(star, 4), 40 / Math.sqrt(3));
  near(metric(star, 4), metric(delta, 4));
});
test("交流電力 ／ 進みを含むときの合成、過補償、無効電力の相殺", () => {
  const r = power({ loads: "4,0.8,遅れ\n4,0.8,進み" });
  near(metric(r, 2), 0);
  near(metric(r, 1), 1);
  assert.equal(r.tables[0].rows[2][6], "進み");
  assert.match(power({ loads: "1,0.3,進み" }).text, /進み/);
  invalid(power, [{ loads: "1,1.01,遅れ" }, { loads: "1,0,遅れ" }, { loads: "2,0.8,不明" }]);
});

const rc = sample("capacitor-cycle");
test("RC回路 ／ 充電でのしきい値到達時刻、抵抗損失、電源がした仕事", () => {
  const r = rc({ cycles: "1", pattern: "5,1,10" });
  near(metric(r, 1), 5 * (1 - Math.exp(-1)));
  near(r.tables[0].rows[0][2], 10 * Math.log(2));
  near(metric(r, 3), 125 * (1 - Math.exp(-2)));
  near(metric(r, 3) + metric(r, 4), 10 * 5 * metric(r, 1));
  const sat = rc({ cycles: "1", pattern: "5,1,1000", threshold: "5" });
  assert.equal(metric(sat, 2), 0);
});
test("RC回路 ／ 区間の境界での一致を一度だけ数え、次の周回にも電圧を引き継ぐ", () => {
  const dt = 10 * Math.log(2);
  const result = rc({ cycles: "1", pattern: "5,1," + dt + "\n0,1,5" });
  assert.equal(metric(result, 2), 1);
  const repeated = rc();
  const entries = repeated.tables[1].rows;
  assert.equal(entries[1][4], entries[2][3]);
  assert.equal(metric(repeated, 2), 6);
  invalid(rc, [{ cycles: "1.5" }, { pattern: "1,0,1" }, { pattern: "5,1,0" }]);
});

const logic = sample("karnaugh");
test("カルノー図 ／ 端をまたぐ隣接と任意項、定数0と定数1", () => {
  const r = logic();
  assert.equal(r.title, "F = B′D′ + BD");
  near(metric(r, 0), 2);
  near(metric(r, 1), 4);
  near(metric(logic({ free: "" }), 1), 8);
  assert.equal(logic({ digits: "2", ones: "なし", free: "" }).title, "F = 0");
  assert.equal(logic({ digits: "2", ones: "0,1", free: "2,3" }).title, "F = 1");
  invalid(logic, [{ ones: "1,1" }, { ones: "1,15" }, { ones: "-1" }, { ones: "16" }, { ones: "1,,2" }]);
});
test("カルノー図 ／ 全256通りの3入力関数について表示式を読み取り全入力を照合", () => {
  for (let mask = 0; mask < 256; mask++) {
    const ids = Array.from({ length: 8 }, (_, i) => i).filter(i => mask >> i & 1);
    const result = logic({ digits: "3", ones: ids.join(",") || "なし", free: "" });
    const terms = result.title.slice(4).split(" + ");
    for (let i = 0; i < 8; i++) {
      const out = terms.some(t => t === "1" || t !== "0" && t.match(/[ABC]′?/gu).every(name => {
        const state = i >> (2 - "ABC".indexOf(name[0])) & 1;
        return name.endsWith("′") ? !state : state;
      }));
      assert.equal(out, ids.includes(i));
    }
  }
});

const cut = sample("stock-cut");
test("材料取り ／ 貪欲法では3本に分かれる注文を2本に改善", () => {
  const result = cut({ pieces: "6,1\n5,1\n3,1\n2,3", length: "10", kerf: "0", trim: "0" });
  near(metric(result, 0), 2);
  near(metric(result, 3), 0);
  near(metric(result, 2), 100);
  assert.equal(result.tasks.length, 2);
  assert.match(result.title, /最小/);
});
test("材料取り ／ 刃幅、端部、位置と0.001 mmの端数を確認", () => {
  const r = cut({ pieces: "0.048,2", length: "0.1", kerf: "0.001", trim: "0.001" });
  near(metric(r, 0), 1);
  near(metric(r, 3), 0);
  assert.deepEqual(r.tables[1].rows[1], [1, 2, 0.048, 0.05, 0.098, 0.099]);
  const many = cut({ pieces: "400,300", length: "1000", kerf: "0", trim: "0" });
  assert.match(many.title, /未確定/);
  near(metric(many, 0), 150);
  invalid(cut, [{ pieces: "1,301" }, { pieces: "1990,1" }, { pieces: "500,1.1" }, { kerf: "0.0001" }, { trim: "1000" }]);
});

const path = sample("path-finder");
test("最短経路 ／ 双方向と片方向、迂回路が存在しない場合", () => {
  const params = { from: "C", to: "A", edges: "A,B,10\nB,C,2\nD,E,2", blocked: "" };
  const r = path(params);
  near(metric(r, 0), 12);
  assert.equal(r.tables[1].rows[0][2], "到達不可");
  assert.equal(r.tables[2].rows[3][2], "到達不可");
  assert.equal(path({ ...params, mode: "one" }).metrics[0][1], "到達不可");
  assert.equal(path({ ...params, blocked: "1" }).metrics[0][1], "到達不可");
  invalid(path, [{ blocked: "0" }, { from: "未登録" }, { to: "駅" }, { edges: "駅,講義棟,-1" },
    { edges: "駅,講義棟,0" }, { edges: "駅,講義棟,0.0001" }, { edges: "駅,駅,1" }]);
});
test("最短経路 ／ 通行止め前後の費用と各区間を外した場合の費用を照合", () => {
  const result = path();
  near(metric(result, 0), 12);
  near(metric(result, 1), 11);
  assert.deepEqual(result.tables[1].rows.map(r => r[3]), [4, 2, 2]);
  const same = path({ edges: "駅,A,0.1\nA,講義棟,0.2\n駅,講義棟,0.3", blocked: "" });
  assert.equal(same.tables[0].rows.length, 2);
  assert.equal(same.tables[1].rows[0][3], 0);
});
