(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows } = node ? require("./common.js") : window.manabi.common;
  const clean = s => s.replaceAll("²", "^2").replaceAll("³", "^3").normalize("NFKC").replaceAll("−", "-").replaceAll("×", "*").replaceAll("÷", "/");
  const pretty = n => Number(n.toPrecision(9));
  const functions = { sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, sqrt: Math.sqrt };
  const binary = (op, left, right) => ({ op, left, right });
  const literal = x => ({ op: "num", value: String(x) });
  const variable = { op: "x" };
  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 4 };
  const powers = n => Number.isInteger(n) && n >= -16 && n <= 16;
  const numberOf = expr => expr?.op === "num" ? Number(expr.value) :
    expr?.op === "neg" && expr.left.op === "num" ? -Number(expr.left.value) : null;

  // 同一の構文木を描画・微分・方程式の多項式化に使う。入力をコードとして実行しない。
  function parse(source) {
    const tokens = clean(source).match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|[^\s]/gu) || [];
    if (!tokens.length || tokens.length > 100) throw new Error("1つの式は1〜100個の記号・数値で入力してください。");
    let cursor = 0;
    function atom() {
      const token = tokens[cursor++];
      if (token === "-" || token === "+") {
        const inner = expression(3);
        return token === "+" ? inner : binary("neg", inner);
      }
      if (token === "(") {
        const inner = expression(0);
        if (tokens[cursor++] !== ")") throw new Error("閉じ括弧が足りません。");
        return inner;
      }
      if (token === "x") return variable;
      if (Object.hasOwn(functions, token)) {
        if (tokens[cursor] !== "(") throw new Error(token + " の引数を括弧で囲んでください。");
        return binary(token, atom());
      }
      if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) {
        if (token.length > 12) throw new Error("数値は小数点を含め12文字までです。");
        return literal(token);
      }
      throw new Error("式の記号を確認してください。「" + (token || "式の末尾") + "」付近を解釈できません。");
    }
    function expression(minimum) {
      let left = atom();
      while (cursor < tokens.length) {
        const token = tokens[cursor];
        const implied = token === "(" || token === "x" || Object.hasOwn(functions, token);
        const op = implied ? "*" : token;
        const strength = Object.hasOwn(precedence, op) ? precedence[op] : 0;
        if (!strength || strength < minimum) break;
        if (!implied) cursor++;
        const right = expression(strength + (op === "^" ? 0 : 1));
        if (op === "^" && !powers(numberOf(right))) throw new Error("指数は−16〜16の整数を直接指定してください。");
        left = binary(op, left, right);
      }
      return left;
    }
    const result = expression(0);
    if (cursor !== tokens.length) throw new Error("「" + tokens[cursor] + "」の前後の演算子と括弧を確認してください。");
    return result;
  }

  function format(expr, minimum = 0) {
    const { op, left, right } = expr;
    if (op === "x") return "x";
    if (op === "num") return expr.value[0] === "-" && minimum >= 3 ? "(" + expr.value + ")" : expr.value;
    if (Object.hasOwn(functions, op)) return op + "(" + format(left) + ")";
    if (op === "neg") {
      const s = "−" + format(left, 4);
      return minimum > 3 ? "(" + s + ")" : s;
    }
    const rank = precedence[op];
    const symbol = op === "^" ? "^" : " " + op + " ";
    const s = format(left, op === "^" ? 5 : rank) + symbol + format(right, rank + 1);
    return minimum > rank ? "(" + s + ")" : s;
  }
  function evaluate(expr, x) {
    const { op, left, right } = expr;
    if (op === "num") return Number(expr.value);
    if (op === "x") return x;
    const a = evaluate(left, x);
    if (!Number.isFinite(a)) return NaN;
    if (op === "neg") return -a;
    if (op === "tan" && Math.abs(Math.cos(a)) < 1e-13) return NaN;
    if (Object.hasOwn(functions, op)) return functions[op](a);
    const b = evaluate(right, x);
    if (!Number.isFinite(b)) return NaN;
    switch (op) {
      case "+": return a + b;
      case "-": return a - b;
      case "*": return a * b;
      case "/": return b === 0 ? NaN : a / b;
      case "^": return a === 0 && b <= 0 ? NaN : a ** b;
    }
  }
  function reduce(op, a, b) {
    const x = numberOf(a), y = numberOf(b);
    if (op === "neg" && a.op === "neg") return a.left;
    if (op === "neg" && x !== null) return literal(-x);
    if (op === "*" && (x === 0 || y === 0)) return literal(0);
    if (op === "^" && y === 0) return literal(1);
    if ((op === "*" && x === 1) || (op === "+" && x === 0)) return b;
    if ((["*", "^", "/"].includes(op) && y === 1) || (["+", "-"].includes(op) && y === 0)) return a;
    if (op === "-" && x === 0) return reduce("neg", b);
    if (x !== null && y !== null) {
      const result = evaluate(binary(op, a, b), 0);
      if (Number.isSafeInteger(result)) return literal(result);
    }
    return binary(op, a, b);
  }
  function derivative(expr, steps) {
    const { op, left: a, right: b } = expr;
    const rules = { "+": "和", "-": "差", "*": "積", "/": "商", "^": "べきと連鎖律", neg: "符号" };
    if (op === "num" || op === "x") return literal(op === "x" ? 1 : 0);
    const da = derivative(a, steps);
    const mul = (u, v) => reduce("*", u, v);
    const square = u => reduce("^", u, literal(2));
    let result;
    if (op === "neg") result = reduce("neg", da);
    else if (op === "^") {
      const n = numberOf(b);
      result = mul(mul(literal(n), reduce("^", a, literal(n - 1))), da);
    } else if (b) {
      const db = derivative(b, steps);
      if (op === "*") result = reduce("+", mul(da, b), mul(a, db));
      else if (op === "/") result = reduce("/", reduce("-", mul(da, b), mul(a, db)), square(b));
      else result = reduce(op, da, db);
    } else {
      let outer;
      switch (op) {
        case "sin": outer = binary("cos", a); break;
        case "cos": outer = reduce("neg", binary("sin", a)); break;
        case "tan": outer = reduce("/", literal(1), square(binary("cos", a))); break;
        case "exp": outer = expr; break;
        case "ln": outer = reduce("/", literal(1), a); break;
        case "sqrt": outer = reduce("/", literal(1), mul(literal(2), expr)); break;
      }
      result = mul(outer, da);
    }
    const text = format(result);
    if (text.length > 3000) throw new Error("導関数が長くなるため、式を分けてください。");
    steps.push([format(expr), rules[op] || op + " と連鎖律", text]);
    return result;
  }

  function calculus(v) {
    const source = parse(v.formula), steps = [];
    const answer = derivative(source, steps);
    const start = value(v.start || "-4", "左端", -1e4, 1e4);
    const end = value(v.end || "4", "右端", -1e4, 1e4);
    if (end - start < 0.0001) throw new Error("表示範囲は右端が左端より0.0001以上大きくなるようにしてください。");
    const position = value(v.at, "接点のx", -1e4, 1e4);
    function point(x) {
      const y = evaluate(source, x), slope = evaluate(answer, x);
      return [x, Number.isFinite(y) ? y : null, Number.isFinite(y) && Number.isFinite(slope) ? slope : null];
    }
    const [, y, slope] = point(position);
    const points = Array.from({ length: 401 }, (_, i) => point(start + (end - start) * i / 400));
    if (!steps.length) steps.push([format(source), source.op === "x" ? "一次式" : "定数", format(answer)]);
    const show = n => n == null ? "未定義" : pretty(n);
    const h = Math.cbrt(Number.EPSILON) * Math.max(1, Math.abs(position));
    const diff = (evaluate(source, position + h) - evaluate(source, position - h)) / (2 * h);
    return {
      title: "導関数と接線の確認",
      metrics: [["接点のx", position], ["関数値", show(y)], ["傾き", show(slope)]],
      text: "f(x) = " + format(source) + "\nf′(x) = " + format(answer)
        + (slope == null ? "\nこの位置の接線は表示できません。" : "\n接線　y = " + pretty(slope) + " × (x − " + position + ") + " + pretty(y)),
      exhibit: { points, current: [position, y, slope] },
      tables: [
        table("式を内側から微分する手順", ["部分式", "適用した規則", "微分の結果"], steps),
        table("接点の数値検算", ["刻み幅", "中央差分", "記号微分", "差の絶対値"],
          [[pretty(h), Number.isFinite(diff) ? pretty(diff) : "―", show(slope), slope !== null && Number.isFinite(diff - slope) ? pretty(Math.abs(diff - slope)) : "―"]]),
        table("描画範囲の値（20区間）", ["x", "f(x)", "f′(x)"], points.filter((_, i) => i % 20 === 0).map(p => p.map(show))),
      ],
      note: "三角関数はラジアンです。微分公式が適用できる範囲を扱います。境界の片側微分や除去可能な特異点は別途確認してください。中央差分は近似で、特異点近くでは不安定です。",
    };
  }

  // 係数の低次から並べた整数多項式。小数も整数比として扱い、等式判定で丸めない。
  const one = [1n], zero = [0n];
  function trim(poly) {
    while (poly.length > 1 && poly.at(-1) === 0n) poly.pop();
    if (poly.length > 9 || poly.some(x => x.toString().length > 100)) throw new Error("分母を払う前の式が大きすぎます。部分式を整理してください。");
    return poly;
  }
  function subtract(a, b) {
    return trim(Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0n) - (b[i] || 0n)));
  }
  function product(a, b) {
    const c = Array(a.length + b.length - 1).fill(0n);
    a.forEach((x, i) => b.forEach((y, j) => { c[i + j] += x * y; }));
    return trim(c);
  }
  function rational(expr, restrictions) {
    const { op } = expr;
    if (op === "x") return [[0n, 1n], one];
    if (op === "num") {
      const [whole, decimals = ""] = expr.value.split(".");
      return [[BigInt(whole + decimals)], [10n ** BigInt(decimals.length)]];
    }
    if (Object.hasOwn(functions, op)) throw new Error("途中式は x と数値の四則演算・整数乗を使ってください。");
    const [a, b] = rational(expr.left, restrictions);
    if (op === "neg") return [subtract(zero, a), b];
    if (op === "^") {
      const n = numberOf(expr.right);
      if (n <= 0) restrictions.push(a);
      let top = one, bottom = one;
      for (let i = 0; i < Math.abs(n); i++) {
        top = product(top, a);
        bottom = product(bottom, b);
      }
      return n < 0 ? [bottom, top] : [top, bottom];
    }
    const [c, d] = rational(expr.right, restrictions);
    if (op === "*") return [product(a, c), product(b, d)];
    if (op === "/") {
      restrictions.push(c);
      return [product(a, d), product(b, c)];
    }
    return [subtract(product(a, d), product(op === "-" ? c : subtract(zero, c), b)), product(b, d)];
  }
  const abs = x => x < 0n ? -x : x;
  function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return abs(a);
  }
  function ratio(n, d) {
    const factor = gcd(n, d) * (d < 0n ? -1n : 1n);
    return String(n / factor) + (d === factor ? "" : "/" + d / factor);
  }
  function polynomial(p) {
    let s = "";
    for (let i = p.length - 1; i >= 0; i--) {
      if (!p[i]) continue;
      s += p[i] < 0n ? "−" : s ? "+" : "";
      if (abs(p[i]) !== 1n || !i) s += String(abs(p[i]));
      s += ["", "x", "x²"][i];
    }
    return s || "0";
  }
  function primitive(p) {
    if (p.length > 3) throw new Error("分母を払った式と除外条件はそれぞれ2次までです。");
    const scale = p.reduce(gcd, 0n) * (p.at(-1) < 0n ? -1n : 1n);
    return scale ? p.map(x => x / scale) : zero;
  }
  function roots(p) {
    const [c, b, a] = primitive(p);
    if (!a) return b ? [ratio(-c, b)] : c ? [] : null;
    const disc = b * b - 4n * a * c;
    if (disc < 0n) return [];
    if (!disc) return [ratio(-b, 2n * a)];
    let r = disc;
    while (true) {
      const next = (r + disc / r) / 2n;
      if (next >= r) break;
      r = next;
    }
    if (r * r === disc) return [ratio(-b - r, 2n * a), ratio(-b + r, 2n * a)];
    // 有理数上で既約な二次式は原始多項式を正規化すれば同じ無理根の表現がそろう。
    return ["−", "+"].map(sign => "(" + -b + sign + "√" + disc + ")/" + 2n * a);
  }

  function equation(line) {
    const pieces = line.split("=");
    if (pieces.length !== 2) throw new Error("等号は各行に1つ必要です。");
    const restrictions = [];
    const [[a, b], [c, d]] = pieces.map(text => rational(parse(text), restrictions));
    const forbidden = new Set();
    for (const p of restrictions) {
      const values = roots(p);
      if (!values) throw new Error("0での割り算、または0の0乗を含んでいます。");
      for (const x of values) forbidden.add(x);
    }
    const poly = primitive(subtract(product(a, d), product(b, c)));
    const solutions = roots(poly);
    return { reduced: polynomial(poly) + " = 0", forbidden, all: solutions === null,
      values: new Set(solutions?.filter(x => !forbidden.has(x)) ?? forbidden) };
  }
  const list = values => [...values].join("、") || "なし";
  const describe = s => s.all ? (s.values.size ? "全実数から " + list(s.values) + " を除く" : "全実数") : list(s.values);
  function difference(a, b) {
    if (a.all && !b.all) return describe({ all: true, values: new Set([...a.values, ...b.values]) });
    const has = (s, x) => s.all !== s.values.has(x);
    const diff = [...new Set([...a.values, ...b.values])].filter(x => has(a, x) && !has(b, x));
    return diff.length ? list(diff) : "";
  }
  function steps(v) {
    const mode = v.reference || "prev";
    if (!["prev", "first"].includes(mode)) throw new Error("比較方法を選んでください。");
    const results = rows(v.lines, "途中式", 30).map((text, i) => {
      try {
        if (text.length > 200) throw new Error("1行は200文字までです。");
        return { text, ...equation(clean(text)) };
      } catch (e) { throw new Error(i + 1 + "行目　" + e.message); }
    });
    if (results.length < 2) throw new Error("比較したい等式を2行以上入力してください。");
    const flags = [];
    const checks = results.map((s, i) => {
      const ref = i && mode === "prev" ? i - 1 : 0;
      const lost = difference(results[ref], s), added = difference(s, results[ref]);
      if (lost || added) flags.push(i + 1);
      return { label: s.text, form: s.reduced, excluded: list(s.forbidden), solutions: describe(s),
        lost, added, ref: ref + 1, status: !i ? "開始" : lost || added ? "解が変化" : "同じ解" };
    });
    return {
      title: flags.length ? flags[0] + "行目で初めて解が変わります" : "全ての行で実数解が一致します",
      metrics: [["等式", checks.length + "行"], ["要確認", flags.length + "か所"], ["最初の解", describe(results[0])]],
      exhibit: { checks },
      tables: [table("行ごとの検算", ["行", "判定", "整理後", "除外値", "実数解", "失った解", "増えた解"],
        checks.map((s, i) => [i + 1, s.status, s.form, s.excluded, s.solutions, s.lost || "―", s.added || "―"]))],
      note: "各等式を独立に解きます。元の分母の制約は行をまたいで引き継ぎません。解集合が一致しても変形の説明や操作の正しさまでは保証できません。0の0乗は未定義として扱います。",
    };
  }

  // 2段階単体法。非負変数、Ax≦b、目的は最大化にそろえる。
  // 入力係数は整数。単体表を共通の正の分母で保持し、基底交換では整数のまま
  // 行列式の比を更新する（分数なし消去法）。桁の違う制約も丸めずに判定する。
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  function simplex(cost, limits) {
    const n = cost.length, m = limits.length, base = [];
    const width = n + m;
    const last = width + limits.filter(row => row.bound < 0).length;
    let extra = width, iterations = 0, denominator = 1n;
    const matrix = limits.map(({ coef, bound }, i) => {
      const sign = bound < 0 ? -1n : 1n;
      const r = Array(last + 1).fill(0n);
      coef.forEach((a, j) => { r[j] = sign * BigInt(a); });
      r[n + i] = sign;
      const id = sign === 1n ? n + i : extra++;
      base.push(id);
      r[id] = 1n;
      r[last] = sign * BigInt(bound);
      return r;
    });
    function swap(i, j, target) {
      const pivot = matrix[i], a = pivot[j], next = abs(a);
      function update(row) {
        const factor = a < 0n ? -row[j] : row[j];
        if (!factor && next === denominator) return;
        for (let k = 0; k <= last; k++) {
          if (row[k] || (factor && pivot[k])) row[k] = (next * row[k] - factor * pivot[k]) / denominator;
        }
      }
      matrix.forEach((row, k) => { if (i !== k) update(row); });
      if (target) update(target);
      if (a < 0n) for (let k = 0; k <= last; k++) pivot[k] = -pivot[k];
      denominator = next;
      base[i] = j;
      if (++iterations > 400) throw new Error("基底交換の上限に達しました。制約を整理してください。");
    }
    function maximize(coeff, columns) {
      const row = Array.from({ length: last + 1 }, (_, j) => -denominator * (coeff[j] || 0n));
      base.forEach((id, i) => {
        if (coeff[id]) for (let j = 0; j <= last; j++) row[j] += coeff[id] * matrix[i][j];
      });
      while (true) {
        // Bland の規則。比の大小も交差積の符号で比較する。
        const j = row.findIndex((x, k) => k < columns && x < 0n);
        if (j === -1) return row[last];
        let index = -1;
        matrix.forEach((r, i) => {
          if (r[j] <= 0n) return;
          const old = matrix[index];
          const gap = old ? r[last] * old[j] - old[last] * r[j] : -1n;
          if (gap < 0n || (!gap && base[i] < base[index])) index = i;
        });
        if (index < 0) throw new Error("配分の上限を確認してください。");
        swap(index, j, row);
      }
    }
    if (last > width) {
      const penalty = Array.from({ length: last }, (_, j) => j < width ? 0n : -1n);
      if (maximize(penalty, last) < 0n) return { iterations };
      for (let i = matrix.length - 1; i >= 0; i--) {
        if (base[i] < width) continue;
        const j = matrix[i].findIndex((x, k) => k < width && x !== 0n);
        if (j >= 0) swap(i, j);
        else {
          matrix.splice(i, 1);
          base.splice(i, 1);
        }
      }
    }
    const numerator = maximize(cost.map(BigInt), width);
    const raw = cost.map(() => 0n);
    base.forEach((id, i) => { if (id < n) raw[id] = matrix[i][last]; });
    // 整数解の目的値も整数。最大化の枝刈りには、負の緩和値でも下側に丸めた上界を使う。
    const integerUpper = numerator / denominator - (numerator % denominator < 0n ? 1n : 0n);
    const ratio = a => Number(a) / Number(denominator);
    return { x: raw.map(ratio), raw, denominator, score: ratio(numerator), integerUpper: Number(integerUpper), iterations };
  }
  const fields = line => clean(line).split(/[,\t]/).map(x => x.trim());
  function optimize(v) {
    const mode = v.mode || "integer", sense = v.sense || "max";
    if (!["integer", "continuous"].includes(mode) || !["min", "max"].includes(sense)) throw new Error("問題の種類を選んでください。");
    const integral = mode === "integer", sign = sense === "max" ? 1 : -1;
    const maxNodes = value(v.nodes || "300", "探索上限", 1, 1000, true);
    const names = [], upper = [], cost = [];
    for (const line of rows(v.variables, "変数", 8)) {
      const [name, profit, cap, invalid] = fields(line);
      if (!name || name.length > 16 || names.includes(name) || invalid !== undefined) throw new Error("変数は重複しない16文字以内の名前、係数、上限の3列です。");
      names.push(name);
      cost.push(sign * value(profit, "目的係数", -10000, 10000, true));
      upper.push(value(cap, "変数の上限", 1, 10000, true));
    }
    if (names.length < 2) throw new Error("変数を2個以上入力してください。");
    const boundOn = (axis, direction, amount) => ({
      coef: names.map((_, i) => i === axis ? direction : 0), bound: direction * amount,
    });
    const limits = upper.map((cap, i) => boundOn(i, 1, cap));
    const rules = rows(v.constraints, "制約", 16).map((line, i) => {
      const [name, operator, limit, ...weights] = fields(line);
      if (!name || name.length > 24 || weights.length !== names.length || !["<=", ">=", "="].includes(operator)) {
        throw new Error("制約の" + (i + 1) + "行目に名称、不等号、右辺、変数ごとの係数を指定してください。");
      }
      const bound = value(limit, "制約の右辺", -1e6, 1e6, true);
      const coef = weights.map(x => value(x, name + "の係数", -10000, 10000, true));
      if (operator !== ">=") limits.push({ coef, bound });
      if (operator !== "<=") limits.push({ coef: coef.map(x => -x), bound: -bound });
      return { name, operator, bound, coef };
    });
    const queue = [{ low: names.map(() => 0), high: upper, split: "制約全体", level: 0, potential: Infinity }];
    const trace = [];
    let best = null, relaxed = null, count = 0, pivots = 0;
    while (queue.length && count < maxNodes) {
      const { low, high, split, level, potential } = queue.pop();
      if (best && potential <= best.score) continue;
      // 同じ変数を何度分岐しても、最も厳しい上下限だけを表に入れる。
      const conditions = limits.slice();
      for (let i = 0; i < high.length; i++) {
        if (high[i] < upper[i]) conditions[i] = boundOn(i, 1, high[i]);
        if (low[i]) conditions.push(boundOn(i, -1, low[i]));
      }
      const result = simplex(cost, conditions);
      pivots += result.iterations;
      const sol = result.x ? result : null;
      if (!count) relaxed = sol;
      count++;
      const log = status => trace.push([count, level, split, sol ? pretty(sign * sol.score) : "―", status]);
      if (!sol) { log("制約を満たせない"); continue; }
      if (best && sol.integerUpper <= best.score) { log("改善なし"); continue; }
      let axis = -1, distance = 0n;
      if (integral) sol.raw.forEach((a, i) => {
        const remainder = a % sol.denominator;
        const complement = sol.denominator - remainder;
        const gap = remainder < complement ? remainder : complement;
        if (gap > distance) { axis = i; distance = gap; }
      });
      if (axis < 0) {
        if (integral) {
          sol.x = sol.raw.map(a => Number(a / sol.denominator));
          sol.score = dot(cost, sol.x);
        }
        best = sol;
        log("解を更新");
        continue;
      }
      log(names[axis] + "を分岐");
      const floor = Number(sol.raw[axis] / sol.denominator);
      const smaller = high.slice(), larger = low.slice();
      smaller[axis] = floor;
      larger[axis] = floor + 1;
      const child = { level: level + 1, potential: sol.integerUpper };
      queue.push({ ...child, low, high: smaller, split: names[axis] + " ≦ " + floor },
        { ...child, low: larger, high, split: names[axis] + " ≧ " + (floor + 1) });
    }
    const pending = queue.some(q => !best || q.potential > best.score);
    const tables = [];
    if (best) {
      tables.push(table("変数ごとの配分", ["変数", "連続緩和", "配分", "上限", "目的への寄与"],
        names.map((name, i) => [name, pretty(relaxed.x[i]), pretty(best.x[i]), upper[i], pretty(cost[i] * sign * best.x[i])])));
      tables.push(table("制約ごとの余裕", ["制約", "左辺", "条件", "右辺", "余裕"], rules.map(({ name, coef, operator, bound }) => {
        const lhs = coef.reduce((s, c, i) => s + BigInt(c) * best.raw[i], 0n);
        const gap = abs(lhs - BigInt(bound) * best.denominator);
        const display = a => pretty(Number(a) / Number(best.denominator));
        return [name, display(lhs), operator, bound, display(gap)];
      })));
    }
    tables.push(table("探索記録", ["番号", "深さ", "条件", "緩和値", "判定"], trace));
    return {
      title: pending ? "探索上限で停止（最適性は未確定）" : best ? "最適な配分" : "制約を満たす解がありません",
      metrics: [["目的値", best ? pretty(sign * best.score) : "未取得"], ["連続緩和", relaxed ? pretty(sign * relaxed.score) : "解なし"],
        ["探索した問題数", count], ["基底の交換", pivots + "回"]],
      exhibit: { names, upper, cost: cost.map(c => sign * c), limits, choice: best?.x || relaxed?.x || null, integral, pending, relaxedOnly: !!relaxed && !best },
      tables, note: "非負変数の線形計画を2段階単体法で計算します。整数指定では分枝限定法を使います。緩和値は整数条件を外した値です。最適化の判定は整数比で行い、連続量は表示時に丸めます。",
    };
  }

  const tools = [
    {
      id: "equation-audit", title: "方程式の途中式チェック", action: "解が変わる行を探す",
      description: "分母を払う操作や両辺の二乗で、どの行から実数解が増減したかを分数・根号のまま比較します。",
      keywords: "途中計算 移項 同値変形 数学 因数分解 分数方程式 二次方程式",
      fields: [area("lines", "途中式を1行に1つ", "xを含む等式を2〜30行。演算は + - * / ^ と括弧です。分母を払った式と除外条件は2次まで。分母が積なら括弧で囲みます。", { rows: 7 })],
      advanced: [select("reference", "比較する基準", [["prev", "直前の式"], ["first", "最初の式"]])],
      example: { lines: "x*(x-3)=0\nx^2-3x=0\nx-3=0\nx=3", reference: "prev" },
      run: steps,
    },
    {
      id: "symbolic-slope", title: "数式の記号微分と接線", action: "微分してグラフを描く",
      description: "式を構文解析して積・商・合成関数の微分手順を示し、グラフ上で接線を動かせます。",
      keywords: "導関数 三角関数 微分係数 連鎖律 数値微分 接点",
      fields: [input("formula", "関数 f(x)", { hint: "変数 x、四則演算、^ と整数指数（−16〜16）、sin、cos、tan、ln、exp、sqrt。例　x^2*sin(2x)" }),
        num("at", "検算する接点のx", -1e4, 1e4)],
      advanced: [num("start", "グラフの左端", -1e4, 1e4, { initial: "-4" }), num("end", "グラフの右端", -1e4, 1e4, { initial: "4" })],
      example: { formula: "exp(-x^2/4)*sin(2x)", at: "1", start: "-4", end: "4" },
      run: calculus,
    },
    {
      id: "linear-program", title: "線形計画と整数最適化", action: "配分と制約の余裕を計算",
      description: "資材や時間の制約の下で利益最大・費用最小の配分を求め、実行可能領域と探索記録を確認します。",
      keywords: "単体法 シンプレックス 分枝限定法 数理計画 線形最適化 LP",
      fields: [
        area("variables", "変数名、目的係数、上限", "2〜8変数。係数は±10,000以内、上限は1〜10,000の整数。下限は0。", { rows: 3 }),
        area("constraints", "制約名、記号、右辺、変数順の係数", "例　時間,<=,13,2,3 は 2x+3y≦13。<=、>=、= を使えます。整数指定で16行まで。"),
        select("sense", "目的", [["max", "最大化"], ["min", "最小化"]]),
      ],
      advanced: [select("mode", "変数の種類", [["integer", "全て整数"], ["continuous", "連続量"]]),
        num("nodes", "解く部分問題の上限", 1, 1000, { step: 1, initial: "300" })],
      example: { variables: "講座A,5,8\n講座B,4,8", constraints: "教室枠,<=,13,2,1\n担当時間,<=,15,1,3\n最低開講数,>=,3,1,1", sense: "max", mode: "integer", nodes: "300" },
      run: optimize,
    },
  ];
  if (node) module.exports = tools;
  else window.manabi.logic = tools;
})();
