(function () {
  "use strict";

  // 同じプリント番号・出題形式なら、問題数を増やしても先頭の問題は変わらない。
  function randomSource(seed) {
    let state = seed;
    function int(low, high) {
      state = (state * 48271) % 2147483647;
      return low + Math.floor(state / 2147483647 * (high - low + 1));
    }
    int(0, 1); // 近い番号で最初の選択が偏らないようにする。
    const pick = items => items[int(0, items.length - 1)];
    const signed = max => pick([-1, 1]) * int(1, max);
    return { int, pick, signed };
  }

  function worksheet(id, topic, title, description, keywords, types) {
    const choices = [["mixed", "総合演習"], ...types.map(([key, label]) => [key, label])];
    const tool = {
      id, title, description, keywords,
      action: "問題を作成",
      fields: [
        { key: "kind", label: "出題形式", type: "select", options: choices, hint: "総合演習では3種類から偏りなく出題します。" },
        { key: "count", label: "問題数（1〜10問）", type: "number", min: 1, max: 10, step: 1, initial: "6" },
        {
          key: "seed", label: "プリント番号", type: "number", optional: true,
          min: 1, max: 999999, step: 1, placeholder: "空欄で自動採番",
          hint: "空欄なら毎回新しい問題を作成します。同じ出題形式・問題数・番号で再現できます。"
        }
      ],
      example: { kind: "mixed", count: "6", seed: "" },
      run(values) {
        const { title, text, answers } = tool.generate(values);
        return { title, text, answers };
      },
      generate({ kind, count, seed = "" }) {
        const selected = types.filter(([key]) => kind === "mixed" || key === kind);
        if (!selected.length) throw new Error("出題形式を選んでください。");
        const size = Number(count);
        if (!Number.isInteger(size) || size < 1 || size > 10) {
          throw new Error("問題数は1〜10の整数で入力してください。");
        }
        const serial = seed === "" ? 1 + Math.floor(Math.random() * 999999) : Number(seed);
        if (!Number.isInteger(serial) || serial < 1 || serial > 999999) {
          throw new Error("プリント番号は1〜999999の整数で入力してください。");
        }

        const random = randomSource(serial);
        const questions = new Set();
        const solutions = [];
        const items = [];
        // 各形式を一巡させ、混合プリントで出題数の差が1問以内になるようにする。
        let remaining = [];
        for (let i = 1; i <= size; i++) {
          if (!remaining.length) remaining = [...selected];
          const [[format, label, generate]] = remaining.splice(random.int(0, remaining.length - 1), 1);
          let item = generate(random);
          for (let trial = 0; questions.has(item.question) && trial < 100; trial++) {
            item = generate(random);
          }
          if (questions.has(item.question)) throw new Error("別のプリント番号を指定してください。");
          questions.add(item.question);
          items.push({ ...item, format, label });
          solutions.push(`問${i}　${item.answer}\n${item.work}`);
        }
        const label = choices.find(([key]) => key === kind)[1];
        return {
          items, serial,
          title: `${topic}　${label}（No. ${serial}）`,
          text: [...questions].map((q, i) => `問${i + 1}　${q}`).join("\n\n").replaceAll("-", "−"),
          answers: solutions.join("\n\n").replaceAll("-", "−")
        };
      }
    };
    return tool;
  }

  // 係数は最高次から定数項の順。分数や根号は小数に直さずに表示する。
  const power = n => String(n).replace("-", "⁻").replace(/\d/g, digit => "⁰¹²³⁴⁵⁶⁷⁸⁹"[digit]);
  const group = n => n < 0 ? `(${n})` : String(n);
  const factor = root => root === 0 ? "x" : `(${polynomial([1, -root])})`;
  const evaluate = (coeffs, x) => coeffs.reduce((value, a) => value * x + a, 0);

  function factors(p, q) {
    if (p === q) return factor(p) + "²";
    return q === 0 ? "x" + factor(p) : factor(p) + factor(q);
  }

  function polynomial(coeffs, variable = "x") {
    let result = "";
    coeffs.forEach((a, i) => {
      if (a === 0) return;
      const degree = coeffs.length - 1 - i;
      if (result) result += a < 0 ? " − " : " + ";
      else if (a < 0) result = "−";
      if (!degree || Math.abs(a) !== 1) result += Math.abs(a);
      if (degree) result += variable + (degree > 1 ? power(degree) : "");
    });
    return result || "0";
  }

  function fraction(numerator, denominator) {
    let a = Math.abs(numerator);
    let b = denominator;
    while (b) [a, b] = [b, a % b];
    return a === denominator ? String(numerator / a) : `${numerator / a}/${denominator / a}`;
  }

  function radical(n) {
    for (let i = Math.floor(Math.sqrt(n)); i > 1; i--) {
      if (n === i * i) return String(i);
      if (n % (i * i) === 0) return `${i}√${n / (i * i)}`;
    }
    return `√${n}`;
  }

  // 確率
  const dice = "大小2個の公平なさいころを同時に投げる。";

  function diceSum({ int }) {
    const from = int(2, 11);
    const to = int(from, Math.min(from + 3, 12));
    const range = from === to ? String(from) : `${from}以上${to}以下`;
    const counts = [];
    for (let s = from; s <= to; s++) counts.push(6 - Math.abs(s - 7));
    const hits = counts.reduce((sum, n) => sum + n);
    const count = from === to ? `${hits}通り` : `和が小さい順に ${counts.join(" + ")} = ${hits} 通り`;
    return {
      question: `${dice}出た目の和が${range}になる確率を求めよ。`,
      answer: fraction(hits, 36),
      work: `目の組は全部で 6 × 6 = 36 通り。条件に合う組は${count}なので、確率は ${hits}/36。`
    };
  }

  function choose(n, k) {
    let ways = 1;
    for (let i = 1; i <= k; i++) ways = ways * (n - i + 1) / i;
    return ways;
  }

  function drawing({ int }) {
    const red = int(4, 9);
    const white = int(4, 9);
    const amount = int(2, 4);
    const r = int(1, amount - 1);
    const w = amount - r;
    const total = choose(red + white, amount);
    const hits = choose(red, r) * choose(white, w);
    return {
      question: `赤玉${red}個と白玉${white}個の入った袋から、無作為に${amount}個を同時に取り出す。赤玉がちょうど${r}個である確率を求めよ。`,
      answer: fraction(hits, total),
      work: `全体の選び方は ${red + white}C${amount} = ${total} 通り。赤${r}個、白${w}個の選び方は ${red}C${r} × ${white}C${w} = ${hits} 通り。よって ${hits}/${total}。`
    };
  }

  function conditionalDice({ int }) {
    const min = int(2, 6);
    const sum = int(min + 1, 12);
    const pairs = [];
    for (let a = 1; a <= 6; a++) {
      const b = sum - a;
      if (b >= 1 && b <= 6 && Math.max(a, b) >= min) pairs.push(`(${a}, ${b})`);
    }
    const total = 36 - (min - 1) ** 2;
    return {
      question: `${dice}少なくとも一方の目が${min}以上のとき、目の和が${sum}になる条件付き確率を求めよ。`,
      answer: fraction(pairs.length, total),
      work: `両方が${min}未満の組を除くと 36 − ${min - 1}² = ${total} 通り。このうち和が${sum}となる組（大, 小）は ${pairs.join("、")} の${pairs.length}通り。`
    };
  }

  // 数列
  function arithmetic({ int, signed }) {
    const a = int(-9, 9);
    const d = signed(7);
    const n = int(5, 24);
    return {
      question: `${a}, ${a + d}, ${a + 2 * d}, … と続く等差数列の第${n}項を求めよ。`,
      answer: String(a + (n - 1) * d),
      work: `公差は ${a + d} − ${group(a)} = ${d}。第${n}項は、初項に公差を${n - 1}回足して ${a} + ${n - 1} × ${group(d)}。`
    };
  }

  function geometricSum({ int, signed, pick }) {
    const a = signed(8);
    const r = pick([-3, -2, 2, 3, 4]);
    const n = int(3, 7);
    return {
      question: `初項${a}、公比${r}の等比数列について、初項から第${n}項までの和を求めよ。`,
      answer: String(a * (1 - r ** n) / (1 - r)),
      work: `和を S とし、S から ${group(r)} × S を引くと、中間の項が消える。(1 − ${group(r)})S = ${a} × (1 − ${group(r)}${power(n)}) の両辺を ${1 - r} で割る。`
    };
  }

  function recurrence({ int, signed, pick }) {
    const c = signed(6);
    const diff = signed(5);
    const a = c + diff;
    const r = pick([-2, 2, 3]);
    const n = int(4, 8);
    const rhs = polynomial([r, c * (1 - r)], "aₙ");
    return {
      question: `a₁ = ${a}、aₙ₊₁ = ${rhs}（n ≧ 1）で定まる数列の第${n}項を求めよ。`,
      answer: String(c + diff * r ** (n - 1)),
      work: `aₙ₊₁ − ${group(c)} = ${r}(aₙ − ${group(c)}) と変形する。aₙ − ${group(c)} は初項${diff}、公比${r}の等比数列。第${n}項に ${group(c)} を戻すと ${c} + ${group(diff)} × ${group(r)}${power(n - 1)}。`
    };
  }

  // 二次関数
  function parabola({ signed, int }) {
    const a = signed(3);
    const h = signed(5);
    const k = int(-9, 9);
    return { a, h, k, expression: polynomial([a, -2 * a * h, a * h * h + k]) };
  }

  function vertex(random) {
    const { a, h, k, expression } = parabola(random);
    return {
      question: `二次関数 y = ${expression} のグラフの頂点と軸を求めよ。`,
      answer: `頂点 (${h}, ${k})、軸 x = ${h}`,
      work: `平方完成すると y = ${polynomial([a, k], factor(h) + "²")}。${factor(h)}² が 0 となるときの点が頂点。`
    };
  }

  function extrema(random) {
    const { a, h, k, expression } = parabola(random);
    const left = h + random.int(-5, 2);
    const right = left + random.int(2, 7);
    const points = [left, right];
    if (left < h && h < right) points.push(h);
    const values = points.map(x => a * (x - h) ** 2 + k);
    const show = value => {
      const xs = points.filter((_, i) => values[i] === value);
      return `${value}（x = ${xs.join(", ")}）`;
    };
    const checks = points.map((x, i) => `f(${x}) = ${values[i]}`);
    return {
      question: `f(x) = ${expression}（${left} ≦ x ≦ ${right}）の最大値・最小値と、それぞれをとる x の値を求めよ。`,
      answer: `最大値 ${show(Math.max(...values))}、最小値 ${show(Math.min(...values))}`,
      work: `軸は x = ${h}。${points.length === 3 ? "両端と頂点" : "両端"}で値を比べる。${checks.join("、")}。`
    };
  }

  function intercepts({ int, signed }) {
    const a = signed(3);
    const p = int(-6, 4);
    const q = int(p, 6);
    const expression = polynomial([a, -a * (p + q), a * p * q]);
    const divide = a === 1 ? "" : `両辺を ${a} で割って`;
    return {
      question: `放物線 y = ${expression} と x 軸の共有点の座標を求めよ。`,
      answer: p === q ? `(${p}, 0)` : `(${p}, 0)、(${q}, 0)`,
      work: `y = 0 とおき、${divide}因数分解すると ${factors(p, q)} = 0。`
    };
  }

  // 三角比
  const ratios = {
    30: { sin: "1/2", cos: "√3/2", tan: "√3/3" },
    45: { sin: "√2/2", cos: "√2/2", tan: "1" },
    60: { sin: "√3/2", cos: "1/2", tan: "√3" }
  };

  function specialAngle({ pick }) {
    const fn = pick(["sin", "cos", "tan"]);
    const angle = pick([30, 45, 60, 120, 135, 150]);
    const base = Math.min(angle, 180 - angle);
    const sign = angle > 90 && fn !== "sin" ? "−" : "";
    const triangle = base === 45 ? "直角二等辺三角形の辺の比 1：1：√2" : "正三角形を二等分した直角三角形の辺の比 1：√3：2";
    const reduction = angle > 90 ? `${fn} ${angle}° = ${sign}${fn} ${base}°。` : "";
    const value = ratios[base][fn];
    return {
      question: `${fn} ${angle}° の値を求めよ。`,
      answer: sign + value,
      work: `${reduction}${triangle} より、${fn} ${base}° = ${value}。`
    };
  }

  function triangleArea({ int, pick }) {
    const b = 2 * int(1, 7);
    const c = 2 * int(2, 8);
    const angle = pick([30, 45, 60, 90, 120, 135, 150]);
    const base = Math.min(angle, 180 - angle);
    const sine = base === 90 ? "1" : ratios[base].sin;
    const area = { 30: b * c / 4, 45: `${b * c / 4}√2`, 60: `${b * c / 4}√3`, 90: b * c / 2 };
    return {
      question: `△ABC で AB = ${b}、AC = ${c}、∠A = ${angle}° のとき、面積を求めよ。`,
      answer: String(area[base]),
      work: `面積は (1/2) × AB × AC × sin A。sin ${angle}° = ${sine} だから、${b * c / 2} × ${sine}。`
    };
  }

  function cosineLaw({ int, pick }) {
    const b = int(2, 12);
    const c = int(2, 12);
    const angle = pick([60, 90, 120]);
    const cos = { 60: 0.5, 90: 0, 120: -0.5 }[angle];
    const squared = b * b + c * c - 2 * b * c * cos;
    return {
      question: `△ABC で AB = ${b}、AC = ${c}、∠A = ${angle}° のとき、辺 BC の長さを求めよ。`,
      answer: radical(squared),
      work: `余弦定理より BC² = ${b}² + ${c}² − 2 × ${b} × ${c} × cos ${angle}° = ${squared}。BC は正なので正の平方根をとる。`
    };
  }

  // 整式の余り
  function cubic({ int, signed }) {
    return [signed(3), int(-5, 5), int(-5, 5), int(-8, 8)];
  }

  function linearRemainder(random) {
    const coeffs = cubic(random);
    const x = random.signed(4);
    const [a, b, c, d] = coeffs;
    const terms = [a * x ** 3, b * x ** 2, c * x, d].map(group).join(" + ");
    return {
      question: `P(x) = ${polynomial(coeffs)} を ${polynomial([1, -x])} で割った余りを求めよ。`,
      answer: String(evaluate(coeffs, x)),
      work: `割る式を 0 にする値は x = ${x}。余りの定理より、求める余りは P(${x}) = ${terms}。`
    };
  }

  function quadraticRemainder(random) {
    const coeffs = cubic(random);
    const p = random.int(-4, 2);
    const q = random.int(p + 1, 4);
    const u = evaluate(coeffs, p);
    const v = evaluate(coeffs, q);
    const a = (v - u) / (q - p);
    const b = u - a * p;
    return {
      question: `P(x) = ${polynomial(coeffs)} を ${factors(p, q)} で割った余りを求めよ。`,
      answer: polynomial([a, b]),
      work: `余りを R(x) = ax + b とおく。R(${p}) = P(${p}) = ${u}、R(${q}) = P(${q}) = ${v} より、a = (${v} − ${group(u)})/${q - p} = ${a}、b = ${u} − ${group(a)} × ${group(p)} = ${b}。`
    };
  }

  function unknownCoefficient(random) {
    const a = random.signed(3);
    const b = random.int(-5, 5);
    const x = random.signed(4);
    const k = random.int(-8, 8);
    const known = evaluate([a, b, 0, 0], x);
    const value = known + k * x;
    return {
      question: `P(x) = ${polynomial([a, b, 0, 0])} + kx を ${polynomial([1, -x])} で割った余りが ${value} のとき、定数 k を求めよ。`,
      answer: `k = ${k}`,
      work: `余りの定理より P(${x}) = ${value}。代入して ${polynomial([x, known], "k")} = ${value} だから、k = (${value} − ${group(known)})/${group(x)}。`
    };
  }

  // 微分・積分
  function tangent(random) {
    const coeffs = cubic(random);
    const [a, b, c] = coeffs;
    const x = random.int(-3, 3);
    const y = evaluate(coeffs, x);
    const derivative = [3 * a, 2 * b, c];
    const slope = evaluate(derivative, x);
    return {
      question: `f(x) = ${polynomial(coeffs)} とする。曲線 y = f(x) の x = ${x} における接線の方程式を求めよ。`,
      answer: `y = ${polynomial([slope, y - slope * x])}`,
      work: `f′(x) = ${polynomial(derivative)} より、傾きは f′(${x}) = ${slope}。接点は (${x}, ${y}) なので、y − ${group(y)} = ${slope} × ${factor(x)}。`
    };
  }

  function integral({ signed, int }) {
    const a = signed(3);
    const b = int(-6, 6);
    const c = int(-8, 8);
    const low = int(-4, 2);
    const high = int(low + 1, 5);
    const numerator = [2 * a, 3 * b, 6 * c, 0];
    const upper = evaluate(numerator, high);
    const lower = evaluate(numerator, low);
    return {
      question: `f(x) = ${polynomial([a, b, c])} とする。x = ${low} から x = ${high} までの f(x) の定積分を求めよ。`,
      answer: fraction(upper - lower, 6),
      work: `原始関数の一つは F(x) = (${polynomial(numerator)})/6。求める積分は F(${high}) − F(${low}) = (${upper} − ${group(lower)})/6。`
    };
  }

  function enclosedArea({ int, signed }) {
    const a = signed(3);
    const p = int(-4, 2);
    const q = int(p + 1, 5);
    const m = signed(4);
    const n = int(-5, 5);
    const curve = polynomial([a, m - a * (p + q), n + a * p * q]);
    const delta = polynomial([a, 0], factors(p, q));
    return {
      question: `放物線 y = ${curve} と直線 y = ${polynomial([m, n])} で囲まれる部分の面積を求めよ。`,
      answer: fraction(Math.abs(a) * (q - p) ** 3, 6),
      work: `放物線の式から直線の式を引くと ${delta}。交点の x 座標は ${p} と ${q}。その間では${a > 0 ? "直線" : "放物線"}が上にある。2曲線の差の絶対値を積分し、6分の1公式より面積は ${Math.abs(a)} × ${q - p}³/6。`
    };
  }

  // 整数
  function signedArithmetic({ signed }) {
    const a = signed(15);
    const b = signed(9);
    const c = signed(9);
    const d = signed(15);
    return {
      question: `${a} + ${group(b)} × ${group(c)} − ${group(d)} を計算せよ。`,
      answer: String(a + b * c - d),
      work: `かけ算を先にすると ${a} + ${group(b * c)} − ${group(d)}。左から計算して ${a + b * c} − ${group(d)}。`
    };
  }

  function commonFactors({ int }) {
    const multiple = int(2, 9);
    const x = multiple * int(2, 12);
    const y = x + multiple * int(1, 9);
    let a = y;
    let b = x;
    const steps = [];
    while (b) {
      steps.push(`${a} = ${b} × ${Math.floor(a / b)} + ${a % b}`);
      [a, b] = [b, a % b];
    }
    return {
      question: `${x} と ${y} の最大公約数と最小公倍数を求めよ。`,
      answer: `最大公約数 ${a}、最小公倍数 ${x * y / a}`,
      work: `互除法で ${steps.join("、")}。最後の割る数 ${a} が最大公約数。最小公倍数は ${x} × ${y} ÷ ${a}。`
    };
  }

  function divisorCount({ int }) {
    const a = int(1, 5);
    const b = int(1, 4);
    const c = int(0, 1);
    const value = 2 ** a * 3 ** b * 5 ** c;
    const product = `2${power(a)} × 3${power(b)}${c ? " × 5" : ""}`;
    return {
      question: `${value} の正の約数は何個あるか。`,
      answer: `${(a + 1) * (b + 1) * (c + 1)}個`,
      work: `素因数分解すると ${product}。各素因数の指数は 0 から元の指数まで選べるので、${a + 1} × ${b + 1}${c ? " × 2" : ""} 通り。`
    };
  }

  // 方程式
  function linearEquation({ int, signed }) {
    const x = int(-9, 9);
    const a = int(2, 8);
    const b = signed(9);
    const c = int(-5, a - 1);
    const d = (a - c) * x + b;
    return {
      question: `一次方程式 ${polynomial([a, b])} = ${polynomial([c, d])} を解け。`,
      answer: `x = ${x}`,
      work: `x の項を左辺、定数項を右辺に移すと ${polynomial([a - c, 0])} = ${d} − ${group(b)} = ${d - b}。${a - c === 1 ? "" : `両辺を ${a - c} で割る。`}`
    };
  }

  function simultaneous({ int, signed }) {
    const x = int(-6, 6);
    const y = int(-6, 6);
    const b = signed(4);
    const c = int(2, 5);
    let d = signed(5);
    if (c * b === d) d = -d;
    const u = x + b * y;
    const v = c * x + d * y;
    const lhs = (a, t) => polynomial([a, 0]) + (t > 0 ? " + " : " − ") + polynomial([Math.abs(t), 0], "y");
    return {
      question: `連立方程式 ${lhs(1, b)} = ${u}、${lhs(c, d)} = ${v} を解け。`,
      answer: `x = ${x}、y = ${y}`,
      work: `第2式から第1式の${c}倍を引くと ${polynomial([d - c * b, 0], "y")} = ${v - c * u}。y = ${y} を第1式に代入して、x = ${u} − ${group(b * y)}。`
    };
  }

  function squareEquation({ int, signed }) {
    const center = signed(7);
    const radius = int(1, 8);
    const rhs = radius ** 2 - center ** 2;
    return {
      question: `二次方程式 ${polynomial([1, -2 * center, 0])} = ${rhs} を解け。`,
      answer: `x = ${center - radius}, ${center + radius}`,
      work: `両辺に ${center ** 2} を足すと ${factor(center)}² = ${radius ** 2}。平方根をとると x = ${center} ± ${radius}。`
    };
  }

  // 指数・対数
  const powerValue = (base, exponent) => exponent < 0 ? `1/${base ** -exponent}` : String(base ** exponent);
  const logarithm = base => "log" + "₀₁₂₃₄₅₆₇₈₉"[base];

  function exponentRules({ int }) {
    const base = int(2, 7);
    const a = int(2, 6);
    const b = int(2, 5);
    const n = int(-3, 4);
    const c = a + b - n;
    return {
      question: `${base}${power(a)} × ${base}${power(b)} ÷ ${base}${power(c)} を計算せよ。`,
      answer: powerValue(base, n),
      work: `底が等しいので、積では指数を足し、商では引く。指数は ${a} + ${b} − ${c} = ${n}。よって ${base}${power(n)}。`
    };
  }

  function logValue({ int }) {
    const base = int(2, 8);
    const n = int(-3, 4);
    const value = powerValue(base, n);
    return {
      question: `${logarithm(base)}(${value}) の値を求めよ。`,
      answer: String(n),
      work: `対数の値は、底の ${base} を何乗すると ${value} になるかを表す。${base}${power(n)} = ${value} なので ${n}。`
    };
  }

  function logEquation({ int, signed }) {
    const base = int(2, 6);
    const shift = signed(8);
    const n = int(1, 4);
    const argument = polynomial([1, shift]);
    return {
      question: `対数方程式 ${logarithm(base)}(${argument}) = ${n} を解け。`,
      answer: `x = ${base ** n - shift}`,
      work: `真数条件は x > ${-shift}。対数の定義より ${argument} = ${base}${power(n)} = ${base ** n}。得られた解は真数条件を満たす。`
    };
  }

  // 平面ベクトル
  const pair = (x, y) => `(${x}, ${y})`;
  function vectorData({ signed }) {
    const [x, y, u, v] = [signed(6), signed(6), signed(6), signed(6)];
    const prompt = `ベクトル a = ${pair(x, y)}、b = ${pair(u, v)}`;
    return { x, y, u, v, prompt };
  }

  function linearCombination(random) {
    const { x, y, u, v, prompt } = vectorData(random);
    const r = random.int(2, 5);
    const s = random.int(2, 5);
    return {
      question: `${prompt} のとき、${r}a − ${s}b を求めよ。`,
      answer: pair(r * x - s * u, r * y - s * v),
      work: `${r}a = ${pair(r * x, r * y)}、${s}b = ${pair(s * u, s * v)}。対応する成分どうしを引く。`
    };
  }

  function dotProduct(random) {
    const { x, y, u, v, prompt } = vectorData(random);
    return {
      question: `${prompt} のとき、内積 a・b を求めよ。`,
      answer: String(x * u + y * v),
      work: `対応する成分どうしをかけて足す。${x} × ${group(u)} + ${group(y)} × ${group(v)} = ${x * u} + ${group(y * v)}。`
    };
  }

  function sectionPoint({ int, pick }) {
    const x = int(-6, 4);
    const y = int(-6, 6);
    const u = x + int(1, 8);
    const v = int(-6, 6);
    const [m, n] = pick([[1, 2], [2, 1], [2, 3], [3, 2], [1, 3]]);
    const a = n * x + m * u;
    const b = n * y + m * v;
    return {
      question: `A${pair(x, y)} と B${pair(u, v)} を結ぶ線分を ${m}：${n} に内分する点 P の座標を求めよ。`,
      answer: pair(fraction(a, m + n), fraction(b, m + n)),
      work: `AP：PB = ${m}：${n} なので、A の座標を${n}倍、B の座標を${m}倍して足す。得られた ${pair(a, b)} の各成分を ${m + n} で割る。`
    };
  }

  // 場合の数
  function permutations({ int }) {
    const n = int(5, 12);
    const k = int(2, Math.min(n, 5));
    const counts = Array.from({ length: k }, (_, i) => n - i);
    return {
      question: `${n}人の中から${k}人を選んで一列に並べる方法は何通りあるか。`,
      answer: `${counts.reduce((a, b) => a * b)}通り`,
      work: `左から順に1人ずつ決めるたびに選べる人数が1人減る。順列の数は ${n}P${k} = ${counts.join(" × ")}。`
    };
  }

  function combinations({ int }) {
    const n = int(6, 15);
    const k = int(2, Math.min(n - 2, 6));
    const r = Math.min(k, n - k);
    const product = Array.from({ length: r }, (_, i) => n - i).join(" × ");
    return {
      question: `すべて異なる${n}冊の本から${k}冊を選ぶ方法は何通りあるか。`,
      answer: `${choose(n, k)}通り`,
      work: `${r === k ? "順番は区別しない。" : `選ばない${r}冊を決めればよい。`}並べ方を ${r}! で割るので、${n}C${r} = (${product})/${r}!。`
    };
  }

  function latticePaths({ int }) {
    const x = int(3, 8);
    const y = int(3, 8);
    const p = int(1, x - 1);
    const q = int(1, y - 1);
    const first = choose(p + q, p);
    const second = choose(x + y - p - q, x - p);
    return {
      question: `右か上に1ずつ進む。原点から ${pair(p, q)} を通って ${pair(x, y)} に至る経路は何通りあるか。`,
      answer: `${first * second}通り`,
      work: `右に進む位置を選ぶと、通過点までは ${p + q}C${p} = ${first} 通り、そこからは ${x + y - p - q}C${x - p} = ${second} 通り。両者をかける。`
    };
  }

  // 複素数
  function complexNumber(real, imag) {
    if (!imag) return String(real);
    if (!real) return polynomial([imag, 0], "i");
    return real + (imag < 0 ? " − " : " + ") + polynomial([Math.abs(imag), 0], "i");
  }

  function complexProduct({ signed }) {
    const [a, b, c, d] = [signed(6), signed(6), signed(6), signed(6)];
    return {
      question: `複素数の積 (${complexNumber(a, b)})(${complexNumber(c, d)}) を求めよ。`,
      answer: complexNumber(a * c - b * d, a * d + b * c),
      work: `展開して i² = −1 を使う。実部は ${a * c} − ${group(b * d)}、虚部は ${a * d} + ${group(b * c)}。`
    };
  }

  function complexQuotient({ signed }) {
    const [a, b, c, d] = [signed(5), signed(5), signed(5), signed(5)];
    const numerator = complexNumber(a * c - b * d, a * d + b * c);
    const norm = c * c + d * d;
    return {
      question: `複素数の商 (${numerator})/(${complexNumber(c, d)}) を求めよ。`,
      answer: complexNumber(a, b),
      work: `分母と分子に分母の共役複素数 ${complexNumber(c, -d)} をかける。分母は ${c * c} + ${d * d} = ${norm}、分子は ${complexNumber(norm * a, norm * b)}。`
    };
  }

  function complexRoots({ signed, int }) {
    const a = signed(6);
    const b = int(1, 7);
    return {
      question: `二次方程式 ${polynomial([1, -2 * a, a * a + b * b])} = 0 を複素数の範囲で解け。`,
      answer: `x = ${complexNumber(a, b)}, ${complexNumber(a, -b)}`,
      work: `平方完成すると ${factor(a)}² = ${-b * b}。i² = −1 なので、${polynomial([1, -a])} = ±${polynomial([b, 0], "i")}。`
    };
  }

  const tools = [
    worksheet("probability", "確率", "確率の問題作成",
      "さいころや玉を使い、場合の数や条件付き確率を練習できます。", "数学A 組合せ 確率 サイコロ", [
        ["dice", "さいころの目の和", diceSum], ["bag", "玉の取り出し", drawing], ["conditional", "条件付き確率", conditionalDice]
      ]),
    worksheet("sequences", "数列", "数列の問題作成",
      "等差数列や等比数列の計算、漸化式の問題を作ります。", "数学B 数列 等差 等比 漸化式", [
        ["arithmetic", "等差数列の第 n 項", arithmetic], ["geometric", "等比数列の和", geometricSum], ["recurrence", "漸化式", recurrence]
      ]),
    worksheet("quadratics", "二次関数", "二次関数の問題作成",
      "平方完成や因数分解を使って、放物線の頂点や最大・最小を求めます。", "数学I 二次関数 2次関数 軸 共有点", [
        ["vertex", "頂点と軸", vertex], ["extrema", "区間内の最大・最小", extrema], ["intercepts", "x 軸との共有点", intercepts]
      ]),
    worksheet("trigonometry", "三角比", "三角比の問題作成",
      "三角比を使って、三角形の面積や辺の長さを求めます。", "数学I 三角比 図形と計量 余弦定理 sin cos tan", [
        ["angles", "三角比の値", specialAngle], ["triangle", "三角形の面積", triangleArea], ["cosine", "余弦定理", cosineLaw]
      ]),
    worksheet("remainders", "整式の余り", "整式の余りの問題作成",
      "余りの定理を使い、整式の余りや未知の係数を求めます。", "数学II 多項式 剰余 定理 因数", [
        ["linear", "一次式で割った余り", linearRemainder], ["quadratic", "二次式で割った余り", quadraticRemainder], ["unknown", "係数の決定", unknownCoefficient]
      ]),
    worksheet("calculus", "微分・積分", "微分・積分の問題作成",
      "接線の方程式、定積分、放物線と直線で囲まれた面積を練習できます。", "数学II 微積分 接線 微分係数 面積", [
        ["tangent", "接線の方程式", tangent], ["integral", "定積分", integral], ["area", "放物線と直線の間の面積", enclosedArea]
      ]),
    worksheet("integers", "整数", "整数の問題作成",
      "正負の数の計算、最大公約数・最小公倍数、約数の個数を練習できます。", "整数 素因数分解 互除法 約数 倍数", [
        ["signed", "正負の数の計算", signedArithmetic], ["common", "最大公約数と最小公倍数", commonFactors], ["divisors", "約数の個数", divisorCount]
      ]),
    worksheet("equations", "方程式", "方程式の問題作成",
      "移項、加減法、平方完成を使って3種類の方程式を解きます。", "一次方程式 連立方程式 二次方程式 中学数学", [
        ["linear", "一次方程式", linearEquation], ["system", "連立方程式", simultaneous], ["square", "二次方程式", squareEquation]
      ]),
    worksheet("exponents", "指数・対数", "指数・対数の問題作成",
      "指数法則や対数の定義を使い、計算問題と対数方程式を解きます。", "数学II 指数関数 対数関数 log 真数", [
        ["powers", "指数法則", exponentRules], ["logs", "対数の値", logValue], ["equation", "対数方程式", logEquation]
      ]),
    worksheet("vectors", "ベクトル", "ベクトルの問題作成",
      "平面ベクトルの成分計算、内積、線分の内分点を練習できます。", "数学C 平面ベクトル 座標 内分", [
        ["components", "成分計算", linearCombination], ["dot", "内積", dotProduct], ["section", "内分点", sectionPoint]
      ]),
    worksheet("counting", "場合の数", "場合の数の問題作成",
      "人の並べ方、本の選び方、指定した点を通る経路の数を求めます。", "数学A 順列 組合せ 組み合わせ 格子点 最短経路", [
        ["permute", "順列", permutations], ["choose", "組合せ", combinations], ["paths", "格子状の経路", latticePaths]
      ]),
    worksheet("complex", "複素数", "複素数の問題作成",
      "複素数のかけ算と割り算、虚数解をもつ二次方程式を練習できます。", "数学II 虚数 共役複素数 平方完成", [
        ["product", "複素数の積", complexProduct], ["quotient", "複素数の商", complexQuotient], ["roots", "二次方程式の虚数解", complexRoots]
      ])
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.math = tools;
})();
