"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/campus.js");

function run(id, values = {}) {
  const tool = tools.find(t => t.id === id);
  return tool.run({ ...tool.example, ...values });
}

test("尺度は拡大と縮小、逆方向の換算に対応", () => {
  assert.equal(run("scale").metrics[0][1], "87.5 mm");
  assert.equal(run("scale", { length: "87.5", direction: "measure" }).metrics[0][1], "175 mm");
  assert.equal(run("scale", { drawing: "4" }).tables[0].rows[2][2], "0.35");
  for (const bad of [{ real: "0" }, { length: "" }, { drawing: "1.5" }, { direction: "" }]) {
    assert.throws(() => run("scale", bad));
  }
});

test("はめあいの両限界、境界の一致、負の許容差", () => {
  const fit = run("fit");
  assert.equal(fit.title, "すきまばめ");
  assert.deepEqual(fit.tables[0].rows[1], ["軸", "29.980", "29.993", 13]);
  assert.equal(run("fit", { shaftMax: "0" }).title, "すきまばめ");
  assert.equal(run("fit", { shaftMax: "5" }).title, "中間ばめ");
  assert.equal(run("fit", { shaftMin: "21", shaftMax: "30" }).title, "しまりばめ");
  assert.equal(run("fit", { shaftMin: "0", shaftMax: "0", holeMax: "0" }).title, "寸法差なし");
  for (const bad of [{ shaftMax: "-21" }, { base: "0.0009" }, { base: "10.0001" }, { base: "0.02" }]) {
    assert.throws(() => run("fit", bad));
  }
});

test("統計の平均、中央値、標準偏差と標準誤差", () => {
  const result = run("statistics", { samples: "4, 2\n1 3" });
  assert.equal(result.metrics[1][1], "2.5");
  assert.equal(result.metrics[2][1], "2.5");
  assert.deepEqual(result.tables[0].rows.map(row => row[1]), ["1", "4", "3", "1.118034", "1.290994", "0.645497"]);
  assert.equal(run("statistics", { samples: "0 0 0" }).tables[0].rows[5][1], "0");
  assert.equal(run("statistics", { samples: "1e-7 -1e-7" }).metrics[1][1], "0");
  for (const samples of ["", "5", "1, ,2", "1,5,", "1e-400 2", "1 Infinity", "0x20 4", "0 ".repeat(2001)]) {
    assert.throws(() => run("statistics", { samples }));
  }
});

test("予算を指数の比で配分し単価で割る", () => {
  assert.deepEqual(run("demand", { share: "0.25" }).metrics.slice(0, 2), [["財 X", "2"], ["財 Y", "7.5"]]);
  for (const bad of [{ budget: "" }, { priceY: "0" }, { share: "0" }, { share: "1" }]) {
    assert.throws(() => run("demand", bad));
  }
});

test("名目成長率と実質成長率は物価に応じて異なる", () => {
  assert.deepEqual(run("growth").metrics, [["実質成長率", "2.857143%"], ["名目成長率", "8%"]]);
  assert.equal(run("growth", { after: "108" }).metrics[0][1], "0%");
  assert.equal(run("growth", { after: "120" }).metrics[0][1], "-10%");
  assert.throws(() => run("growth", { before: "0" }));
});

test("文字数は濁点を結合し、空白の扱いを選べる", () => {
  const body = "  か\u3099　く\n\nHi there. ";
  assert.equal(run("report", { body, goal: "10" }).title, "目標文字数に到達");
  assert.equal(run("report", { body, mode: "spaces" }).metrics[0][1], "12 字");
  assert.throws(() => run("report", { body: "\n " }));
  assert.throws(() => run("report", { goal: "0" }));
});

test("測定値の桁が小さいときも差を表示し、異符号の大きな値の相殺に対応", () => {
  const rows = run("statistics", { samples: "1.2e-6 1.3e-6" }).tables[0].rows;
  assert.equal(Number(rows[0][1]), 1.2e-6);
  assert.equal(Number(rows[1][1]), 1.3e-6);
  const mean = run("statistics", { samples: "-1000000000000 0.000001 1000000000000" }).metrics[1][1];
  assert.ok(Math.abs(Number(mean) - 1e-6 / 3) < 1e-12);
});

test("名目と物価が同じ比率で増えたときの実質成長率はゼロ", () => {
  assert.equal(run("growth", { previous: "127", current: "128.27", after: "101" }).metrics[0][1], "0%");
});

test("回帰直線の傾き、切片、相関、決定係数と残差の符号が一致する", () => {
  const fit = run("regression", { data: "-1\t1\n0 0\n１，２" });
  assert.equal(fit.title, "y ≈ 0.5x + 1");
  assert.deepEqual(fit.metrics.map(m => m[1]), ["0.5", "0.25", 3]);
  assert.equal(fit.plot.slope, 0.5);
  assert.deepEqual(fit.plot.points, [[-1, 1], [0, 0], [1, 2]]);
  assert.deepEqual(fit.tables[0].rows, [[-1, 1, "0.5", "0.5"], [0, 0, "1", "-1"], [1, 2, "1.5", "0.5"]]);
});

test("負の完全相関と水平な回帰直線を区別する", () => {
  const negative = run("regression", { data: "0,-2\n1,-5" });
  assert.equal(negative.title, "y ≈ -3x − 2");
  assert.deepEqual(negative.metrics.map(m => m[1]), ["-1", "1", 2]);
  const flat = run("regression", { data: "0,2\n1,2\n2,2" });
  assert.equal(flat.plot.slope, 0);
  assert.deepEqual(flat.metrics.map(m => m[1]), ["定義なし", "定義なし", 3]);
  assert.ok(flat.tables[0].rows.every(row => row[3] === "0"));
});

test("回帰は一定のx、極小の差、範囲外、欠損及び行数超過を拒否する", () => {
  for (const data of [
    "", "1,2", "1,2\n1,3", "0,0\n0.0000000000001,1", "0,0\n1,1000000001",
    "1,2\n3,", "1,2\n3,4,5", "1,2\n3,NaN", "0,0\n1,2\n".repeat(251),
  ]) assert.throws(() => run("regression", { data }));
});

test("大きな値に極小の差がある2点でも相関係数と決定係数は1になる", () => {
  // 10億の1つ手前の倍精度浮動小数点数との間隔は2の−23乗。
  const previous = "999999999.99999988079071044921875";
  const byX = run("regression", { data: `${previous},1\n1000000000,2` });
  const byY = run("regression", { data: `1,${previous}\n2,1000000000` });
  for (const fit of [byX, byY]) {
    assert.deepEqual(fit.metrics.slice(0, 2).map(m => m[1]), ["1", "1"]);
    assert.ok(fit.tables[0].rows.every(row => row[3] === "0"));
  }
  assert.equal(byX.plot.slope, 2 ** 23);
  assert.equal(byY.plot.slope, 2 ** -23);
});

test("一定の小数値に対する回帰では残差がすべて0になる", () => {
  const fit = run("regression", { data: "1,0.1\n2,0.1\n3,0.1" });
  assert.ok(fit.tables[0].rows.every(row => row[2] === "0.1" && row[3] === "0"));
});

test("換算表は5種類の物理量で基準値と一致し、別の種類の単位を混ぜない", () => {
  function values(unit, quantity) {
    return Object.fromEntries(run("unit-converter", { unit, quantity }).tables[0].rows);
  }
  assert.equal(values("atm", "1").Pa, "101,325");
  assert.equal(values("N/mm²", "2.5").MPa, "2.5");
  assert.equal(values("kgf", "1").N, "9.80665");
  assert.equal(values("km/h", "72")["m/s"], "20");
  assert.equal(values("kWh", "1").J, "3,600,000");
  assert.equal(values("cal（熱化学）", "1").J, "4.184");
  assert.equal(values("g/cm³", "1.2")["kg/m³"], "1,200");
  assert.equal(values("kg/L", "1").Pa, undefined);
  assert.ok(Object.values(values("kg/L", "0")).every(x => x === "0"));
});

test("単位換算は密度の負値、未登録単位、空欄と範囲外の値を拒否する", () => {
  for (const bad of [{ unit: "g/m³", quantity: "-0.1" }, { unit: "toString" }, { unit: "m" },
    { quantity: "" }, { quantity: "1e13" }, { quantity: "Infinity" }]) {
    assert.throws(() => run("unit-converter", bad));
  }
});

test("毎秒1回転の軸では500 N·mがπ kWに相当し、逆方向にも換算できる", () => {
  const forward = run("rotation", { known: "torque", speed: "60", amount: "500" });
  assert.deepEqual(forward.metrics.map(m => m[1]), ["500", "3.141593", "6.283185"]);
  const reverse = run("rotation", { known: "power", speed: "60", amount: String(Math.PI) });
  assert.equal(reverse.metrics[0][1], "500");
  assert.equal(run("rotation", { amount: "0", speed: "0.001" }).metrics[1][1], "0");
  assert.equal(run("rotation", { known: "power", amount: "0" }).metrics[0][1], "0");
  for (const bad of [{ speed: "0" }, { speed: "10000001" }, { amount: "-1" }, { amount: "" }, { known: "" }]) {
    assert.throws(() => run("rotation", bad));
  }
});

test("損益分岐の端数は切り上げ、売上と総費用から販売予定数の損失を検算できる", () => {
  const result = run("break-even", { plan: "33" });
  assert.deepEqual(result.metrics.map(m => m[1]), ["34 個", "-100 円"]);
  assert.deepEqual(result.tables[0].rows, [
    [0, "0", "10,000", "-10,000"], [33, "16,500", "16,600", "-100"], [34, "17,000", "16,800", "200"],
  ]);
  const exact = run("break-even", { fixed: "12000", plan: "40" });
  assert.deepEqual(exact.metrics.map(m => m[1]), ["40 個", "0 円"]);
  assert.equal(exact.tables[0].rows.length, 2);
});

test("限界利益が正でない場合の判定は固定費の有無で変わる", () => {
  for (const cost of ["500", "501"]) {
    assert.equal(run("break-even", { cost }).metrics[0][1], "到達不可");
    assert.equal(run("break-even", { fixed: "0", cost }).metrics[0][1], "0 個");
  }
  assert.equal(run("break-even", { plan: "0", fixed: "0" }).tables[0].rows.length, 1);
  for (const bad of [{ price: "0" }, { cost: "-1" }, { fixed: "" }, { plan: "0.5" }]) {
    assert.throws(() => run("break-even", bad));
  }
});

test("GPAは単位数で加重し、各科目の積では丸めず最後に小数第3位を四捨五入する", () => {
  const result = run("gpa", { grades: "１．５，４\n0.5\t2\n1 0" });
  assert.deepEqual(result.metrics.map(m => m[1]), ["2.33", 3, 3]);
  assert.deepEqual(result.tables[0].rows, [[1, 1.5, 4, 6], [2, 0.5, 2, 1], [3, 1, 0, 0]]);
  assert.equal(run("gpa", { grades: "1,1.00\n1,1.01" }).metrics[0][1], "1.01");
  assert.equal(run("gpa", { grades: "0.01,0.01" }).tables[0].rows[0][3], 0.0001);
  assert.equal(run("gpa", { grades: "100,10\n".repeat(250), ceiling: "10" }).metrics[0][1], "10.00");
});

test("GPAは評価点上限、単位数、小数桁、算入科目数を検証する", () => {
  for (const grades of ["", "0,3", "1,-1", "1,4.01", "0.001,1", "2,3.111", "101,2", "1,4\n".repeat(251)]) {
    assert.throws(() => run("gpa", { grades }));
  }
  for (const ceiling of ["", "0", "11"]) assert.throws(() => run("gpa", { ceiling }));
});

test("必要点は素点に換算後に切り上げ、ちょうど目標点なら到達扱いになる", () => {
  const result = run("required-score", { earned: "20", weight: "75", max: "80", goal: "60" });
  assert.equal(result.metrics[0][1], "43 / 80");
  assert.deepEqual(result.tables[0].rows, [
    [0, "20", "未到達"], [40, "57.5", "未到達"], [43, "60.3125", "到達"], [80, "95", "到達"],
  ]);
  const perfect = run("required-score", { earned: "0", weight: "100", max: "1", goal: "100" });
  assert.deepEqual(perfect.tables[0].rows, [[0, "0", "未到達"], [1, "100", "到達"]]);
});

test("確定点で到達済み、満点でも未到達、配点の矛盾を区別する", () => {
  const enough = run("required-score", { goal: "32" });
  assert.equal(enough.metrics[0][1], "0 / 100");
  assert.ok(enough.tables[0].rows.every(row => row[2] === "到達"));
  const impossible = run("required-score", { goal: "93" });
  assert.deepEqual(impossible.metrics.map(m => m[1]), ["到達不可", "92 点"]);
  assert.ok(impossible.tables[0].rows.every(row => row[2] === "未到達"));
  for (const bad of [{ weight: "69" }, { weight: "0" }, { max: "" }, { earned: "2.5" }, { goal: "101" }]) {
    assert.throws(() => run("required-score", bad));
  }
});
