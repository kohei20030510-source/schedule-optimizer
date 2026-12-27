"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/campus.js");
const workshops = require("../workshops/campus.js");

function run(id, overrides = {}) {
  const t = tools.find(t => t.id === id);
  const e = workshops[id];
  const values = Object.freeze({ ...t.example, ...e.example, ...overrides });
  return e.refine(values, t.run(values), t);
}

function close(x, y, scale = 1e-8) {
  assert.ok(Math.abs(x - y) <= scale * Math.max(1, Math.abs(y)), x + " ≈ " + y);
}

test("大学・工学の12本すべてで基本入力・追加入力・表とグラフの形式を検証", () => {
  assert.deepEqual(Object.keys(workshops).sort(), tools.map(t => t.id).sort());
  for (const t of tools) {
    const e = workshops[t.id];
    const keys = e.fields.map(f => f.key);
    assert.equal(keys.length, new Set(keys).size);
    assert.deepEqual(keys.sort(), Object.keys(e.example).sort());
    for (const f of e.fields) {
      assert.ok(f.optional && !Object.hasOwn(t.example, f.key));
      assert.equal(typeof e.example[f.key], "string");
    }
    for (const result of [run(t.id), e.refine(t.example, t.run(t.example), t)]) {
      assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|undefined/);
      for (const table of result.tables) {
        assert.ok(table.title && table.rows.length);
        for (const row of table.rows) {
          assert.equal(row.length, table.headers.length);
          assert.ok(row.every(value => typeof value === "string" || Number.isFinite(value)));
        }
      }
      if (result.bars) {
        assert.ok(result.bars.rows.length <= 30);
        for (const [label, value] of result.bars.rows) assert.ok(label && Number.isFinite(value) && value >= 0);
      }
      if (result.tasks) assert.equal(new Set(result.tasks).size, result.tasks.length);
    }
  }
});

test("尺度 ／ 図面と実物を切り替えても用紙の判定は同じ。余白も含め境界を確認", () => {
  const real = run("scale");
  const drawing = run("scale", { direction: "measure", length: "87.5", height: "47.5" });
  assert.deepEqual(real.tables[2], drawing.tables[2]);
  assert.deepEqual(real.tables[2].rows.map(row => row.at(-1)), ["1：2", "1：1"]);
  assert.equal(drawing.tables[1].rows[1].at(-1), 24);
  assert.equal(run("scale", { length: "340", height: "514" }).tables[2].rows[0][3], "収まる");
  assert.throws(() => run("scale", { sheet: "A0" }));
  assert.throws(() => run("scale", { dimensions: "100,,110" }));
});

test("はめあい ／ 軸径の範囲、実測値の限界一致と不可能な目標", () => {
  const result = run("fit");
  assert.deepEqual(result.tables[1].rows[0], ["29.986", "29.995", 9]);
  assert.deepEqual(result.tables[2].rows.map(r => r[4]), ["範囲内", "穴・寸法差が範囲外", "寸法差が範囲外"]);
  const atLimits = run("fit", { minGap: "7", maxGap: "41", inspections: "30,29.993\n30.021,29.980" });
  assert.equal(atLimits.metrics[2][1], "目標内");
  assert.equal(atLimits.metrics[3][1], "0 / 2 組");
  assert.match(run("fit", { maxGap: "6" }).tables[1].rows[0][0], /軸なし/);
  assert.throws(() => run("fit", { minGap: "", maxGap: "1" }));
  assert.throws(() => run("fit", { inspections: "30.0001,29.987" }));
});

test("統計 ／ 線形補間した四分位数、外れ値と規格外の区別、同値と小数の階級境界", () => {
  const r = run("statistics", { samples: "0 1 2 3 10", lower: "1", upper: "10" });
  assert.deepEqual(r.tables[1].rows[0], [1, 3, -2, 6]);
  assert.deepEqual(r.tables[3].rows, [[1, 0, "—", "範囲外"], [5, 10, "候補", "—"]]);
  assert.equal(run("statistics", { samples: "1 1 1" }).bars.rows[0][1], 3);
  const bins = run("statistics", { samples: "0.1 0.2 0.3 0.4 0.5", bins: "4" });
  assert.deepEqual(bins.bars.rows.map(row => row[1]), [1, 1, 1, 2]);
  assert.throws(() => run("statistics", { upper: "1" }));
  assert.throws(() => run("statistics", { bins: "1.5" }));
});

test("最適消費 ／ 補償所得が元の効用を再現し、代替効果と所得効果が総変化に一致", () => {
  const r = run("demand");
  for (const [i, [, , p, q, x]] of r.tables[1].rows.entries()) {
    const [, income, , substitution, change, total] = r.tables[2].rows[i];
    close(income / (2 * Math.sqrt(p * q)), Math.sqrt(20));
    close(change + substitution, total);
    close(total, x - 4);
    const [, budget, xGoal, yGoal] = r.tables[3].rows[i];
    close(xGoal * p + yGoal * q, budget);
    close(Math.sqrt(xGoal * yGoal), 6);
  }
  assert.throws(() => run("demand", { scenarios: "1200,0,90" }));
  assert.throws(() => run("demand", { targetUtility: "-1" }));
});

test("成長率 ／ 複利の平均と最終期からの逆算を区別", () => {
  const r = run("growth", { previous: "100", current: "110", after: "100", periods: "121,100",
    targetGrowth: "10", nextIndex: "120" });
  assert.equal(r.metrics[2][1], "10%");
  assert.equal(r.tables[1].rows[2][5], "21%");
  assert.deepEqual(r.tables[2].rows[1], [120, 133.1, 159.72, "32%"]);
  assert.throws(() => run("growth", { periods: "100,0" }));
  assert.throws(() => run("growth", { targetGrowth: "-100" }));
});

test("レポート ／ 濁点や絵文字の文字数・長文抽出・閏日をまたぐ逆算", () => {
  const body = "か\u3099　く\n\n123456789。🇯🇵";
  const r = run("report", { body, sentenceLimit: "10", deadline: "2028-03-02", leadDays: "4" });
  assert.equal(r.metrics[0][1], "13 字");
  assert.equal(r.tables[1].rows.reduce((s, row) => s + row[2], 0), 13);
  assert.equal(r.tables[2].rows[0][0], 3);
  assert.deepEqual(r.events.map(e => e.date), ["2028-02-27", "2028-02-29", "2028-03-02"]);
  assert.ok(!run("report", { deadline: "" }).events);
  assert.throws(() => run("report", { deadline: "2027-02-29" }));
});

test("回帰 ／ 自由度1のt分布、個別予測と平均の幅、水平線・2点だけの逆推定", () => {
  const r = run("regression", { data: "0,0\n1,1\n2,0", predictX: "1 3" });
  const [, se, lo, hi] = r.tables[1].rows[0];
  close(se, Math.sqrt(1 / 3));
  close(hi / se, Math.tan(Math.PI * 0.475));
  assert.equal(hi, -lo);
  const [row, outside] = r.tables[2].rows;
  const width = text => text.split(" 〜 ").map(Number).reduce((a, b) => b - a);
  close(width(row[3]), 2 * width(row[2]));
  assert.equal(outside.at(-1), "外挿");
  assert.equal(r.tables[3].rows[0][2], "逆算不可");
  const pair = run("regression", { data: "0,1\n2,5", calibrateY: "4" });
  assert.equal(pair.tables[1].rows[0][2], "算出不可");
  assert.equal(pair.tables[2].rows[0][1], 1.5);
  assert.throws(() => run("regression", { predictX: "1 NaN" }));
});

test("単位換算 ／ 有効数字、許容幅の両端、密度の下限と入力個数", () => {
  const r = run("unit-converter", { unit: "km/h", quantity: "36", tolerance: "3.6", batch: "72" });
  assert.deepEqual(r.tables[1].rows[0], [1, 36, "m/s", "10.00", "9.000", "11.00"]);
  assert.equal(r.tables[1].rows[4][3], "20.00");
  assert.throws(() => run("unit-converter", { unit: "kg/L", batch: "0" }));
  assert.throws(() => run("unit-converter", { batch: "1 ".repeat(51) }));
});

test("回転軸 ／ 減速比と伝達効率を考慮した出力と逆算", () => {
  const r = run("rotation", { speed: "60", gears: "4,80", targetTorque: "32" });
  assert.deepEqual(r.tables[0].rows[1].slice(1, 5), [4, 80, 15, 32]);
  close(r.tables[0].rows[1][5] + r.tables[0].rows[1][6], Math.PI / 50);
  close(r.tables[1].rows[1][2], Math.PI / 50);
  assert.equal(r.tables[1].rows[1][4], "到達");
  assert.equal(run("rotation", { known: "power", amount: "0" }).tables[0].rows[0][4], 0);
  assert.throws(() => run("rotation", { gears: "2,0" }));
});

test("損益 ／ 個数と単価の切り上げ、数量制限と限界利益が非正のとき", () => {
  const r = run("break-even");
  assert.deepEqual(r.tables[2].rows[1], ["案1", 40, 658, 13000, "未達"]);
  assert.equal(r.tables[2].rows[2][4], "到達不可");
  const zero = run("break-even", { plan: "0", price: "100", fixed: "0", profitGoal: "0" });
  assert.deepEqual(zero.tables[2].rows[0].slice(1), [0, "販売数0", 0, "目標内"]);
  assert.throws(() => run("break-even", { offers: "12,20,14,1.5" }));
});

test("GPA ／ 単位数の逆算・必要平均の切り上げと表示丸め前の判定", () => {
  const r = run("gpa");
  assert.equal(r.metrics[3][1], "2 単位");
  assert.deepEqual(r.tables[1].rows[1], [2, 8, 3.8, "3.59", "3.63", "到達"]);
  const near = run("gpa", { grades: "1,3.99", targetGpa: "4", future: "1,4" });
  assert.equal(near.metrics[3][1], "到達不可");
  assert.deepEqual(near.tables[1].rows[0].slice(3), ["4.00", "到達不可", "未達"]);
  assert.throws(() => run("gpa", { targetGpa: "4.01" }));
  assert.throws(() => run("gpa", { future: "0.001,3" }));
});

test("必要点 ／ 試験の最低素点と到達不可能な目標を分け、模試の不足点を算出", () => {
  const r = run("required-score", { goal: "32", attempts: "0 45" });
  assert.equal(r.metrics[0][1], "45 / 100");
  assert.deepEqual(r.tables[2].rows, [[1, 0, 32, "最低点未満", 45], [2, 45, 59, "到達", 0]]);
  assert.equal(r.tables[1].rows.at(-1)[1], "到達不可");
  assert.throws(() => run("required-score", { examFloor: "101" }));
  assert.throws(() => run("required-score", { attempts: "50.5" }));
});
