"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const math = require("../tools/math.js");
const extensions = require("../workshops/math.js");

const ascii = text => text.replaceAll("−", "-");
const numbers = text => text.match(/-?\d+/g).map(Number);

// 生成器の内部パラメータや解説を使わず、配布する問題文だけから正答を求める。
function verify(id, title, check) {
  test("数学応用 ／ " + title, () => {
    const tool = math.find(t => t.id === id);
    const extension = extensions[id];
    for (const seed of ["1", "514", "314159", "999999"]) {
      const input = { ...tool.example, ...extension.example, seed, count: "10", challenge: "10" };
      const result = extension.refine(input, tool.generate(input), tool);
      const printed = result.text.split("\n\n");
      const solutions = result.answers.split("\n\n");
      assert.equal(new Set(result.practice.map(item => item.question)).size, 10);
      assert.equal(printed.length, 10);
      assert.equal(solutions.length, 10);
      for (const [i, card] of result.practice.entries()) {
        const prefix = "問" + (i + 1) + "　";
        assert.equal(printed[i], prefix + card.question);
        assert.equal(solutions[i], prefix + card.answer + "\n" + card.explanation);
        check(ascii(card.question), ascii(card.answer));
      }
    }
  });
}

verify("probability", "玉を戻して引く全経路を列挙し、赤玉を引いた経路の割合を照合", (q, answer) => {
  const [, r, w, n] = q.match(/赤玉(\d+)個、白玉(\d+)個.+これを(\d+)回/).map(Number);
  let hits = 0;
  let total = 0;
  function draw(remaining, hasRed) {
    if (!remaining) {
      total++;
      if (hasRed) hits++;
      return;
    }
    for (let ball = 0; ball < r + w; ball++) draw(remaining - 1, hasRed || ball < r);
  }
  draw(n, false);
  assert.match(answer, /^\d+\/\d+$/);
  const [top, bottom] = numbers(answer);
  assert.ok(bottom > 0);
  assert.equal(top * total, hits * bottom, q);
});

verify("sequences", "階差を1項ずつ加えて指定された項まで進める", (q, answer) => {
  const [, first, factor, constant, n] = q.match(/a₁ = (\d+).+= (\d+)n \+ (\d+).+第(\d+)項/).map(Number);
  let value = first;
  for (let i = 1; i < n; i++) value += factor * i + constant;
  assert.equal(Number(answer), value, q);
});

verify("quadratics", "接線の傾きと切片、接点の座標を確認", (q, answer) => {
  const [offset, slope] = numbers(q);
  const f = x => x * x + offset;
  // 二次関数の中心差分はその点の微分係数に等しい。
  let x = 0;
  while (x < slope && f(x + 1) - f(x - 1) !== 2 * slope) x++;
  assert.equal(f(x + 1) - f(x - 1), 2 * slope);
  assert.deepEqual(numbers(answer), [f(x) - slope * x, x, f(x)], q);
});

verify("trigonometry", "外接円の中心角と弦の長さから余弦定理で面積を算出", (q, answer) => {
  const [chord, angle] = numbers(q);
  const central = 2 * angle * Math.PI / 180;
  const radiusSquared = chord ** 2 / (2 - 2 * Math.cos(central));
  assert.match(answer, /^\d+π$/);
  assert.ok(Math.abs(Number(answer.slice(0, -1)) - radiusSquared) < 1e-9, q);
});

verify("remainders", "二次式で整式の筆算を行い、残った一次式の係数を照合", (q, answer) => {
  const [linear, root] = numbers(q);
  const coefficients = [1, 0, linear, 0];
  const divisor = [1, -2 * root, root ** 2];
  for (let i = 0; i < 2; i++) {
    const leading = coefficients[i];
    for (let j = 0; j < 3; j++) coefficients[i + j] -= leading * divisor[j];
  }
  assert.match(answer, /^\d+x - \d+$/);
  assert.deepEqual(numbers(answer.replaceAll(" ", "")), coefficients.slice(2), q);
});

verify("calculus", "二次式の導関数をシンプソン則で積分し初期条件を加算", (q, answer) => {
  const [a, b, start, initial, end] = numbers(q);
  const derivative = x => a * x ** 2 - b * x;
  const delta = (end - start) * (derivative(start) + 4 * derivative((end + start) / 2) + derivative(end)) / 6;
  assert.equal(Number(answer), initial + delta, q);
});

verify("integers", "平方数になる倍率を小さい順に検査", (q, answer) => {
  const [n] = numbers(q);
  let multiplier = 1;
  while (multiplier < n && !Number.isInteger(Math.sqrt(n * multiplier))) multiplier++;
  assert.equal(Number(answer), multiplier, q);
});

verify("equations", "購入個数を全探索し、代金に一致する唯一の組を確認", (q, answer) => {
  const [, note, pen, items, cost] = q.match(/(\d+)円のノート.+?(\d+)円のペン.+?(\d+)点.+?(\d+)円/).map(Number);
  const valid = [];
  for (let books = 0; books <= items; books++) {
    if (books * note + (items - books) * pen === cost) valid.push([books, items - books]);
  }
  assert.equal(valid.length, 1);
  assert.deepEqual(numbers(answer), valid[0], q);
});

verify("exponents", "置換後の二次方程式を解の公式で解き、対数をとって両方の実数解を確認", (q, answer) => {
  const [base, , total, otherBase, product] = numbers(q);
  assert.equal(base, otherBase, q);
  const delta = Math.sqrt(total ** 2 - 4 * product);
  const roots = [total - delta, total + delta].map(x => Math.log(x / 2) / Math.log(base));
  const actual = numbers(answer).sort((a, b) => a - b);
  assert.equal(actual.length, 2);
  for (const [index, root] of roots.entries()) assert.ok(Math.abs(root - actual[index]) < 1e-10, q);
});

verify("vectors", "直線と垂線の交点を求め、正射影の両成分を照合", (q, answer) => {
  const [x, y, u, v] = numbers(q);
  const gradient = v / u;
  const perpendicular = -u / v;
  const horizontal = (y - perpendicular * x) / (gradient - perpendicular);
  const [px, py] = numbers(answer);
  assert.ok(Math.abs(px - horizontal) < 1e-10, q);
  assert.ok(Math.abs(py - gradient * horizontal) < 1e-10, q);
});

verify("counting", "代表と補佐2人を列挙し、補佐の順序と重複を除いて数える", (q, answer) => {
  const [first, , second] = numbers(q);
  const all = first + second;
  let valid = 0;
  for (let leader = 0; leader < first; leader++) {
    for (let a = 0; a < all; a++) {
      for (let b = a + 1; b < all; b++) {
        if (leader !== a && leader !== b && (a >= first || b >= first)) valid++;
      }
    }
  }
  assert.equal(answer, valid + "通り", q);
});

verify("complex", "原点以外を中心とする回転を座標の回転行列で検算", (q, answer) => {
  const [, real, imag, center, angle] = q.match(/(-?\d+) \+ (\d*)i .+点 (\d+) .+?(\d+)°/);
  const radians = Number(angle) * Math.PI / 180;
  const x = Number(real) - Number(center);
  const y = Number(imag || 1);
  const nextX = x * Math.cos(radians) - y * Math.sin(radians) + Number(center);
  const nextY = x * Math.sin(radians) + y * Math.cos(radians);
  // 0i や係数1が省略されても同じ複素数と判定する。
  const compact = answer.replaceAll(" ", "");
  assert.match(compact, /^(?:-?\d+(?:[+-]\d*i)?|-?\d*i)$/);
  const imaginaryTerm = compact.match(/[+-]?\d*i$/)?.[0] || "";
  const actualX = Number(compact.slice(0, compact.length - imaginaryTerm.length));
  const coefficient = imaginaryTerm.slice(0, -1);
  const actualY = imaginaryTerm && !/\d/.test(coefficient) ? Number(coefficient + "1") : Number(coefficient);
  assert.ok(Math.abs(nextX - actualX) < 1e-10, q);
  assert.ok(Math.abs(nextY - actualY) < 1e-10, q);
});
