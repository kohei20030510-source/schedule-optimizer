"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/math.js");

function questions(id, kind, seed = "107") {
  const tool = tools.find(t => t.id === id);
  const { text, answers } = tool.run({ kind, count: "10", seed });
  const lines = value => value.replaceAll("−", "-").split("\n\n").map(s => s.replace(/^問\d+　/, ""));
  const results = lines(answers);
  return lines(text).map((q, i) => [q, results[i].split("\n")[0]]);
}

for (const tool of tools) {
  test(`${tool.title} ／ 入力例・全形式・再現・問題の重複・入力範囲`, () => {
    const sample = tool.run(tool.example);
    const serial = sample.title.match(/No\. (\d+)/)[1];
    assert.deepEqual(sample, tool.run({ ...tool.example, seed: serial }));
    for (const [kind] of tool.fields[0].options) {
      for (const seed of ["1", "999999"]) {
        const values = { kind, count: "10", seed };
        const set = tool.run(values);
        assert.doesNotMatch(set.text + set.answers, /NaN|undefined|Infinity/);
        assert.equal(new Set(questions(tool.id, kind, seed).map(([q]) => q)).size, 10);
        assert.equal(set.answers.split("\n\n").length, 10);
        const one = tool.run({ ...values, count: "1" });
        assert.equal(set.text.split("\n\n")[0], one.text);
        assert.equal(set.answers.split("\n\n")[0], one.answers);
      }
    }
    for (const count of ["", "0", "11", "1.5", "x"]) {
      assert.throws(() => tool.run({ ...tool.example, count }), /問題数/);
    }
    for (const seed of ["0", "-1", "1.1", "1000000", "abc"]) {
      assert.throws(() => tool.run({ ...tool.example, seed }), /プリント番号/);
    }
    assert.throws(() => tool.run({ ...tool.example, kind: "bad" }), /出題形式/);
  });
}

function decimal(value) {
  const [top, bottom = 1] = value.split("/");
  const [coefficient, root = 1] = top.split("√");
  const factor = coefficient === "-" ? -1 : Number(coefficient || 1);
  return factor * Math.sqrt(Number(root)) / Number(bottom);
}

// 出力された式を項ごとに読み取って、問題文から答えを独立に検算する。
function poly(formula, x) {
  const terms = formula.replaceAll(" ", "").match(/[+-]?[^+-]+/g);
  return terms.reduce((total, term) => {
    if (!term.includes("x")) return total + Number(term);
    const [coeff, exp] = term.split("x");
    const a = coeff === "-" ? -1 : Number(coeff.replace("+", "") || 1);
    return total + a * x ** ({ "": 1, "²": 2, "³": 3 }[exp]);
  }, 0);
}

test("確率 ／ さいころの全36通りと条件を照合", () => {
  for (const kind of ["dice", "conditional"]) {
    for (const [q, a] of questions("probability", kind)) {
      const threshold = Number(q.match(/一方の目が(\d+)/)?.[1] || 1);
      const [, lo, hi = lo] = q.match(/和が(\d+)(?:以上(\d+)以下)?/);
      let total = 0;
      let hits = 0;
      for (let i = 1; i <= 6; i++) {
        for (let j = 1; j <= 6; j++) {
          if (i < threshold && j < threshold) continue;
          total++;
          if (i + j >= lo && i + j <= hi) hits++;
        }
      }
      assert.equal(decimal(a), hits / total);
    }
  }
});

test("確率 ／ 赤白の玉を順に引く場合に分けて検算", () => {
  function draw(red, white, left, needed) {
    if (left === 0) return Number(needed === 0);
    return (red * draw(red - 1, white, left - 1, needed - 1)
      + white * draw(red, white - 1, left - 1, needed)) / (red + white);
  }
  for (const [q, a] of questions("probability", "bag")) {
    const params = q.match(/\d+/g).map(Number);
    assert.ok(Math.abs(decimal(a) - draw(...params)) < 1e-12);
  }
});

test("数列 ／ 各項を順に計算して検算", () => {
  for (const [q, a] of questions("sequences", "arithmetic")) {
    const [first, second, third, n] = q.match(/-?\d+/g).map(Number);
    assert.equal(Number(a), third + (n - 3) * (second - first));
  }
  for (const [q, a] of questions("sequences", "geometric")) {
    const [first, ratio, n] = q.match(/-?\d+/g).map(Number);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += first * ratio ** i;
    assert.equal(Number(a), sum);
  }
  for (const [q, a] of questions("sequences", "recurrence")) {
    const [first, ratio, offset, , n] = q.replaceAll(" ", "").match(/-?\d+/g).map(Number);
    let value = first;
    for (let i = 1; i < n; i++) value = value * ratio + offset;
    assert.equal(Number(a), value);
  }
});

test("二次関数 ／ 区間内の全整数を調べ、端点・頂点・同値を確認", () => {
  for (const [q, a] of questions("quadratics", "extrema")) {
    const [, f, lo, hi] = q.match(/= (.+)（(-?\d+) ≦ x ≦ (-?\d+)）/);
    const values = [];
    for (let x = Number(lo); x <= hi; x++) values.push(poly(f, x));
    const show = v => {
      const xs = values.flatMap((y, i) => y === v ? [Number(lo) + i] : []);
      return `${v}（x = ${xs.join(", ")}）`;
    };
    assert.equal(a, `最大値 ${show(Math.max(...values))}、最小値 ${show(Math.min(...values))}`);
  }
});

test("三角比 ／ 鈍角を含む三角比・面積・余弦定理を検算", () => {
  for (const [q, a] of questions("trigonometry", "angles")) {
    const [, fn, angle] = q.match(/(sin|cos|tan) (\d+)°/);
    assert.ok(Math.abs(Math[fn](angle * Math.PI / 180) - decimal(a)) < 1e-12);
  }
  for (const kind of ["triangle", "cosine"]) {
    for (const [q, a] of questions("trigonometry", kind)) {
      const [b, c, angle] = q.match(/\d+/g).map(Number);
      const rad = angle * Math.PI / 180;
      const expected = kind === "triangle" ? b * c * Math.sin(rad) / 2
        : Math.hypot(b - c * Math.cos(rad), c * Math.sin(rad));
      assert.ok(Math.abs(expected - decimal(a)) < 1e-12);
    }
  }
});

test("整式の余り ／ 割る式の両方の根で P(x) と余りの値が一致", () => {
  for (const [q, a] of questions("remainders", "quadratic")) {
    const [, p, divisor] = q.match(/= (.+) を (.+) で/);
    const roots = [...divisor.matchAll(/x(?: ([+-]) (\d+))?/g)]
      .map(([, sign, n]) => n ? (sign === "-" ? 1 : -1) * n : 0);
    assert.equal(roots.length, 2);
    for (const x of roots) assert.equal(poly(p, x), poly(a, x));
  }
});

test("微分・積分 ／ 接点と傾きおよび定積分を検算", () => {
  for (const [q, a] of questions("calculus", "tangent")) {
    const [, p, value] = q.match(/= (.+) とする。.* x = (-?\d+)/);
    const line = a.slice(4);
    const x = Number(value);
    assert.equal(poly(p, x), poly(line, x));
    const slope = (poly(p, x - 2) - 8 * poly(p, x - 1) + 8 * poly(p, x + 1) - poly(p, x + 2)) / 12;
    assert.equal(poly(line, 1) - poly(line, 0), slope);
  }
  for (const [q, a] of questions("calculus", "integral")) {
    const [, p, lo, hi] = q.match(/= (.+) とする。x = (-?\d+) から x = (-?\d+)/);
    const mid = (Number(lo) + Number(hi)) / 2;
    const expected = (hi - lo) * (poly(p, Number(lo)) + 4 * poly(p, mid) + poly(p, Number(hi))) / 6;
    assert.equal(decimal(a), expected);
  }
});

test("二次関数 ／ 頂点の左右の対称性とすべての共有点を検算", () => {
  for (const [q, a] of questions("quadratics", "vertex")) {
    const p = q.match(/= (.+) のグラフ/)[1];
    const [x, y, axis] = a.match(/-?\d+/g).map(Number);
    assert.equal(x, axis);
    assert.equal(poly(p, x), y);
    assert.equal(poly(p, x + 1), poly(p, x - 1));
  }
  for (const [q, a] of questions("quadratics", "intercepts")) {
    const p = q.match(/= (.+) と x 軸/)[1];
    const points = [];
    for (let x = -6; x <= 6; x++) {
      if (poly(p, x) === 0) points.push(`(${x}, 0)`);
    }
    assert.equal(a, points.join("、"));
  }
});

test("整式の余り ／ 一次式で割る場合と係数の決定を代入して検算", () => {
  for (const kind of ["linear", "unknown"]) {
    for (const [q, a] of questions("remainders", kind)) {
      const [, p, sign, n] = q.match(/= (.+) を x ([+-]) (\d+) で/);
      const x = sign === "-" ? Number(n) : -Number(n);
      if (kind === "linear") assert.equal(poly(p, x), Number(a));
      else {
        const k = Number(a.slice(4));
        const value = Number(q.match(/余りが (-?\d+)/)[1]);
        assert.equal(poly(p.replace(" + kx", ""), x) + k * x, value);
      }
    }
  }
});

test("微分・積分 ／ 放物線と直線の交点を調べ、中点の高さから面積を検算", () => {
  for (const [q, a] of questions("calculus", "area")) {
    const [, curve, line] = q.match(/= (.+) と直線 y = (.+) で/);
    const gap = x => Math.abs(poly(curve, x) - poly(line, x));
    const roots = [];
    for (let x = -4; x <= 5; x++) {
      if (gap(x) === 0) roots.push(x);
    }
    assert.equal(roots.length, 2);
    const [lo, hi] = roots;
    assert.equal(decimal(a), (hi - lo) * 2 * gap((lo + hi) / 2) / 3);
  }
});

const integers = text => text.match(/-?\d+/g).map(Number);

test("整数 ／ 計算順序と約数・倍数を総当たりで検算", () => {
  for (const [q, a] of questions("integers", "signed")) {
    const [x, y, z, w] = integers(q);
    assert.equal(x - w + y * z, Number(a));
  }
  for (const [q, a] of questions("integers", "common")) {
    const [x, y] = integers(q);
    let gcd = x;
    let lcm = y;
    while (x % gcd || y % gcd) gcd--;
    while (lcm % x) lcm += y;
    assert.deepEqual(integers(a), [gcd, lcm]);
  }
  for (const [q, a] of questions("integers", "divisors")) {
    const [n] = integers(q);
    let count = 0;
    for (let k = 1; k <= n; k++) if (n % k === 0) count++;
    assert.equal(a, `${count}個`);
  }
});

test("方程式 ／ 一次・二次の解と連立方程式の解を代入", () => {
  for (const [q, a] of questions("equations", "linear")) {
    const [, lhs, rhs] = q.match(/方程式 (.+) = (.+) を/);
    const [x] = integers(a);
    assert.equal(poly(lhs, x), poly(rhs, x));
  }
  for (const [q, a] of questions("equations", "square")) {
    const [, lhs, rhs] = q.match(/方程式 (.+) = (.+) を/);
    const roots = integers(a);
    assert.equal(new Set(roots).size, 2);
    for (const x of roots) assert.equal(poly(lhs, x), Number(rhs));
  }
  for (const [q, a] of questions("equations", "system")) {
    const [x, y] = integers(a);
    const equations = q.match(/方程式 (.+) を/)[1].split("、");
    for (const eq of equations) {
      const [, xTerm, yTerm, rhs] = eq.match(/(.*x) (.+y) = (.+)/);
      assert.equal(poly(xTerm, x) + poly(yTerm.replace("y", "x"), y), Number(rhs));
    }
  }
});

test("指数・対数 ／ べき乗の直接計算と対数方程式の真数条件を確認", () => {
  for (const [q, a] of questions("exponents", "powers")) {
    const formula = q.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, d => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(d));
    const [x, y, z] = formula.match(/\d+/g).map(term => Number(term[0]) ** Number(term.slice(1)));
    assert.equal(x * y / z, decimal(a));
  }
  for (const [q, a] of questions("exponents", "logs")) {
    const [, base, value] = q.match(/log(.)\((.+)\)/);
    assert.ok(Math.abs("₀₁₂₃₄₅₆₇₈₉".indexOf(base) ** Number(a) - decimal(value)) < 1e-12);
  }
  for (const [q, a] of questions("exponents", "equation")) {
    const [, base, arg, n] = q.match(/log(.)\((.+)\) = (\d+)/);
    const value = poly(arg, integers(a)[0]);
    assert.ok(value > 0);
    assert.equal(value, "₀₁₂₃₄₅₆₇₈₉".indexOf(base) ** Number(n));
  }
});

test("ベクトル ／ 成分計算・内積・内分比を検算", () => {
  for (const [q, a] of questions("vectors", "components")) {
    const [x, y, u, v, r, s] = integers(q);
    const [p, t] = integers(a);
    assert.deepEqual([p + s * u, t + s * v], [r * x, r * y]);
  }
  for (const [q, a] of questions("vectors", "dot")) {
    const [x, y, u, v] = integers(q);
    assert.equal(Number(a) * 2, (x + u) ** 2 + (y + v) ** 2 - x * x - y * y - u * u - v * v);
  }
  for (const [q, a] of questions("vectors", "section")) {
    const [x, y, u, v, m, n] = integers(q);
    const [p, t] = a.slice(1, -1).split(", ").map(decimal);
    assert.ok(Math.abs((p - x) * n - (u - p) * m) < 1e-12);
    assert.ok(Math.abs((t - y) * n - (v - t) * m) < 1e-12);
  }
});

test("場合の数 ／ 順列・組合せを階乗で、経路を漸化式で検算", () => {
  function factorial(n) { return n <= 1 ? 1 : n * factorial(n - 1); }
  for (const kind of ["permute", "choose"]) {
    for (const [q, a] of questions("counting", kind)) {
      const [n, k] = integers(q);
      const denominator = factorial(n - k) * (kind === "choose" ? factorial(k) : 1);
      assert.equal(a, `${factorial(n) / denominator}通り`);
    }
  }
  function routes(x, y) { return x && y ? routes(x - 1, y) + routes(x, y - 1) : 1; }
  for (const [q, a] of questions("counting", "paths")) {
    const [, p, t, x, y] = integers(q);
    assert.equal(a, `${routes(p, t) * routes(x - p, y - t)}通り`);
  }
});

test("複素数 ／ 積と商は逆算し、2つの虚数解を元の式に代入", () => {
  function parts(value) {
    const f = value.replace("i", "x");
    const real = poly(f, 0);
    return [real, poly(f, 1) - real];
  }
  for (const kind of ["product", "quotient"]) {
    for (const [q, a] of questions("complex", kind)) {
      const [, left, right] = q.match(/\((.+)\)\/?\((.+)\)/);
      const [x, y] = parts(kind === "product" ? left : a);
      const [u, v] = parts(right);
      const [p, t] = parts(kind === "product" ? a : left);
      assert.equal(p, x * u - y * v);
      assert.equal(t, x * v + y * u);
    }
  }
  for (const [q, a] of questions("complex", "roots")) {
    const f = q.match(/方程式 (.+) = 0/)[1];
    const roots = a.slice(4).split(", ");
    assert.equal(new Set(roots).size, 2);
    for (const root of roots) {
      const [x, y] = parts(root);
      assert.equal(poly(f, x), y * y);
      assert.notEqual(y, 0);
      assert.equal(poly(f, x + 1), poly(f, x - 1));
    }
  }
});
