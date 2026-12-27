"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const [proof, calculus, lp] = require("../tools/logic.js");
const inspect = (lines, reference) => proof.run({ lines, reference }).exhibit.checks;
const at = (formula, x) => calculus.run({ formula, at: String(x) }).exhibit.current;
const solve = options => lp.run({ ...lp.example, ...options });

test("途中式は失われた解と増えた解を区別し、比較の基準を切り替える", () => {
  const lines = "x(x-1)=0\nx=1\nx²=1";
  const checks = inspect(lines);
  assert.equal(checks[1].lost, "0");
  assert.equal(checks[2].added, "-1");
  assert.equal(checks[2].lost, "");
  assert.equal(inspect(lines, "first")[2].lost, "0");
});

test("分母の制約を保存し、恒等式の例外・空集合の差も求める", () => {
  const checks = inspect("x/x=1\n(x-1)/(x-1)=1\n1=1\n1=0\nx^2+1=0");
  assert.equal(checks[0].excluded, "0");
  assert.equal(checks[1].lost, "1");
  assert.equal(checks[1].added, "0");
  assert.equal(checks[2].added, "1");
  assert.equal(checks[3].lost, "全実数");
  assert.equal(checks[4].status, "同じ解");
  assert.equal(inspect("(x^2-1)/(x-1)=2\nx+1=2")[1].added, "1");
  assert.equal(inspect("1/(1/x)=x\n1=1")[1].added, "0");
  assert.equal(inspect("x^0=1\nx^-1*x=1")[1].status, "同じ解");
});

test("無理根と小数を丸めずに比較し、重解は一度だけ数える", () => {
  assert.equal(inspect("x²=2\n−0.3ｘ^2+0.6=0")[1].status, "同じ解");
  assert.equal(inspect(".1x+.2x=.1\nx=1/3")[0].solutions, "1/3");
  assert.equal(inspect("(3x-2)^2=0\nx=2/3")[0].solutions, "2/3");
  assert.equal(inspect("x=.12345678901\nx=.12345678902")[1].status, "解が変化");
});

test("不正な等式、除算、次数超過、任意のプログラムを拒む", () => {
  for (const line of ["x^3=1", "x=1/0", "x=0^0", "1=2=3", "x.toString()", "x=constructor", "sin(x)=1", "x=x constructor 3"]) {
    assert.throws(() => inspect("x=1\n" + line), /2行目/);
  }
  assert.throws(() => inspect("x=1"), /2行/);
  assert.throws(() => inspect(""), /途中式/);
});

test("記号微分で単項符号、合成・積・商・負の指数を正しく扱う", () => {
  for (const [formula, x, y, slope] of [
    ["-x^2+2(x-1)", 3, -5, -4], ["(-x)^2", 2, 4, 4], ["x^-2", 2, 0.25, -0.25],
    ["x³", -2, -8, 12], ["exp(2x)*sin(x)", 0, 0, 1],
    ["ln(x)/sqrt(x)", 4, Math.log(4) / 2, (2 - Math.log(4)) / 16],
    ["cos(x)+tan(x)", Math.PI / 4, 1 + Math.SQRT1_2, 2 - Math.SQRT1_2],
    ["7", 4, 7, 0], ["x", 4, 4, 1],
  ]) {
    const [, actual, derivative] = at(formula, x);
    assert.ok(Math.abs(actual - y) < 1e-12, formula);
    assert.ok(Math.abs(derivative - slope) < 1e-12, formula);
  }
});

test("未定義点で傾きを示さず、使えない文法と空の範囲を拒む", () => {
  for (const formula of ["1/x", "x/x", "ln(x)", "sqrt(x)", "x^0"]) assert.equal(at(formula, 0)[2], null);
  assert.equal(at("tan(x)", Math.PI / 2)[2], null);
  for (const f of ["", "sin x", "x^x", "x^17", "x^.5", "(x", "x;alert(0)", "x..2"]) assert.throws(() => at(f, 1));
  assert.throws(() => calculus.run({ ...calculus.example, start: "4" }), /範囲/);
});

test("連続緩和の最適解・整数配分と探索打ち切りを区別する", () => {
  const fractional = solve({ mode: "continuous" });
  assert.equal(fractional.metrics[0][1], 37.6);
  assert.deepEqual(solve({}).exhibit.choice, [5, 3]);
  const pending = solve({ nodes: "1" });
  assert.equal(pending.exhibit.pending, true);
  assert.equal(pending.exhibit.relaxedOnly, true);
  assert.equal(pending.metrics[0][1], "未取得");
  assert.match(pending.title, /未確定/);
});

test("等式条件の分数解、負の制限値、実行不能、ゼロ目的を区別する", () => {
  assert.equal(solve({ constraints: "固定,=,1,2,2" }).exhibit.relaxedOnly, true);
  assert.deepEqual(solve({ constraints: "固定,=,1,1,1\n下限,<=,-1,-1,0", sense: "min" }).exhibit.choice, [1, 0]);
  assert.equal(solve({ constraints: "容量,<=,-1,1,1" }).exhibit.choice, null);
  assert.equal(solve({ variables: "a,0,1\nb,0,1", constraints: "最低,>=,1,1,1" }).metrics[0][1], 0);
  for (const constraints of ["", "誤り,>,1,2,3", "列不足,<=,3,2", "非整数,=,1.2,1,1"]) assert.throws(() => solve({ constraints }));
});

test("小規模な整数計画240通りの最小・最大値を全列挙と照合する", () => {
  let seed = 202609;
  const random = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * n / 2 ** 32);
  };
  const coefficients = () => Array.from({ length: 3 }, () => random(9) - 4);
  const dot = (x, a) => a[0] * x[0] + a[1] * x[1] + a[2] * x[2];
  for (let t = 0; t < 240; t++) {
    const cost = coefficients(), sense = t % 2 ? "min" : "max";
    const rules = Array.from({ length: 3 }, () => ({
      a: coefficients(), b: random(25) - 6, op: ["<=", ">=", "<=", "="][random(4)],
    }));
    const variables = cost.map((c, i) => [i, c, 4].join(",")).join("\n");
    const constraints = rules.map(({ op, a, b }, i) => [i, op, b, ...a].join(",")).join("\n");
    const scores = [];
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) for (let k = 0; k <= 4; k++) {
      const x = [i, j, k];
      if (rules.every(({ op, a, b }) => op === "=" ? dot(x, a) === b : op === "<=" ? dot(x, a) <= b : dot(x, a) >= b)) scores.push(dot(x, cost));
    }
    const output = solve({ variables, constraints, sense, nodes: "1000" });
    assert.equal(output.exhibit.pending, false);
    assert.equal(output.metrics[0][1], scores.length ? Math[sense](...scores) + 0 : "未取得", constraints);
  }
});

test("桁の異なる制約を重ねても微小な改善を捨てず、整数条件を厳密に判定する", () => {
  for (const n of [3, 4, 8]) {
    const variables = Array.from({ length: n }, (_, i) => [i, i === n - 1 ? 1 : 0, 10000].join(",")).join("\n");
    const constraints = Array.from({ length: n - 1 }, (_, i) => {
      const weights = Array(n).fill(0);
      weights[i] = -1;
      weights[i + 1] = 10000;
      return [i, "<=", 0, ...weights].join(",");
    }).join("\n");
    const relaxed = solve({ variables, constraints, mode: "continuous" });
    assert.equal(relaxed.metrics[0][1], Number("1e-" + 4 * (n - 2)));
    assert.equal(solve({ variables, constraints }).metrics[0][1], 0);
    assert.doesNotThrow(() => JSON.stringify(relaxed));
  }
});

test("極小の制約違反を実行可能とせず、連続解と整数解を取り違えない", () => {
  const variables = "x,1,1\ny,1,1\nz,1,1";
  const constraints = "r1,=,1,10000,0,0\nr2,=,0,1,-10000,0\nr3,=,0,0,1,-10000";
  const result = solve({ variables, constraints });
  assert.equal(result.exhibit.relaxedOnly, true);
  assert.equal(result.exhibit.choice[2], 1e-12);
  assert.equal(solve({ variables, constraints: constraints + "\nr4,=,0,0,0,1" }).exhibit.choice, null);
});
