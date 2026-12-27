(function () {
  "use strict";

  const math = typeof module !== "undefined" && module.exports ? require("../tools/math.js") : window.manabi.math;
  const hints = {
    probability: ["2つのさいころを区別し、和ごとに組を数えよう。", "赤と白を選ぶ数を別々に求めてかけよう。", "条件に合わない組を全体から引き、新しい分母を決めよう。"],
    sequences: ["第1項から何回公差を加えるか数えよう。", "和に公比をかけて元の和から引こう。", "aₙ₊₁ と aₙ を同じ文字に置き換え、変形の基準を探そう。"],
    quadratics: ["二次の係数をくくってから平方完成しよう。", "両端の値を計算し、頂点が区間内に入るか調べよう。", "y を 0 とおき、解が重ならないか確認しよう。"],
    trigonometry: ["180°との差に注目。鈍角では cos と tan の符号に注意。", "一辺を底辺に選び、高さを正弦で表そう。", "求める辺の向かいの角に余弦定理を使おう。"],
    remainders: ["割る式が 0 になる値を代入しよう。", "余りを ax + b とおき、2つの根を代入しよう。", "割る式を 0 にする値を代入し、余りと等しい式を作ろう。"],
    calculus: ["接点の座標とそこでの微分係数を求めよう。", "原始関数を作り、上端の値から下端の値を引こう。", "交点を求め、区間の途中でグラフの上下を比べよう。"],
    integers: ["符号に注意してかけ算を先に済ませよう。", "余りが 0 になるまで大きい数を小さい数で割ろう。", "素因数ごとに指数を 0 から選べることに注意しよう。"],
    equations: ["文字を含む項を片側に、定数を反対側に集めよう。", "一方の文字の係数を合わせて引こう。", "x の係数を半分にして2乗し、両辺に加えよう。"],
    exponents: ["同じ底の積では指数を足し、商では引こう。", "真数を底の累乗で表そう。", "真数が正となる範囲を調べてから指数の式に戻そう。"],
    vectors: ["各成分に係数をかけて別々に足そう。", "対応する成分の積を足そう。", "端点には反対側の線分の長さを重みとして使おう。"],
    counting: ["一列の左端から順番に、選べる人数を数えよう。", "選んだ本の並び順の分だけ割ろう。", "通過点の前後に分け、右に進む位置を選ぼう。"],
    complex: ["展開して i² を −1 に置き換えよう。", "分母の共役複素数を分母と分子にかけよう。", "平方完成し、負の数の平方根を i で表そう。"],
  };

  function ratio(a, b) {
    let x = a, y = b;
    while (y) [x, y] = [y, x % y];
    return b === x ? String(a / x) : (a / x) + "/" + (b / x);
  }

  function complex(real, imaginary) {
    if (!imaginary) return String(real);
    const term = (Math.abs(imaginary) === 1 ? "" : Math.abs(imaginary)) + "i";
    if (!real) return (imaginary < 0 ? "−" : "") + term;
    return real + (imaginary < 0 ? " − " : " + ") + term;
  }

  // 応用問題は、問い・答え・途中式を同じパラメータから組み立てる。
  const advanced = {
    probability: ["反復試行と余事象", "一度も赤が出ない確率を先に求めよう。", int => {
      const r = int(1, 5), b = int(2, 8), n = int(2, 4), total = (r + b) ** n;
      return [`赤玉${r}個、白玉${b}個の袋から1個を無作為に取り出し、戻してよく混ぜる。これを${n}回繰り返し、少なくとも1回赤玉が出る確率を求めよ。`,
        ratio(total - b ** n, total), `毎回戻すため試行は独立。すべて白の確率は (${b}/${r + b})^${n} = ${b ** n}/${total}。これを1から引く。`];
    }],
    sequences: ["階差数列", "差を第1項から目的の項の一つ前まで合計しよう。", int => {
      const a = int(1, 9), b = int(2, 8), n = int(6, 18);
      return [`a₁ = ${a}、aₙ₊₁ − aₙ = ${b}n + 1（n ≧ 1）のとき、第${n}項を求めよ。`,
        a + b * n * (n - 1) / 2 + n - 1, `差を n = 1 から ${n - 1} まで加える。右辺の和は ${b} × ${n - 1} × ${n} ÷ 2 + ${n - 1}。最後に初項 ${a} を加える。`];
    }],
    quadratics: ["直線と接する条件", "連立して得た二次方程式が重解をもつ条件を調べよう。", int => {
      const h = int(1, 9), b = int(1, 12);
      return [`放物線 y = x² + ${b} と直線 y = ${2 * h}x + k が接するとき、k と接点の座標を求めよ。`,
        `k = ${b - h * h}、(${h}, ${h * h + b})`, `連立して (x − ${h})² = k + ${h * h} − ${b}。右辺が 0 なら重解 x = ${h}。放物線に代入して y 座標を得る。`];
    }],
    trigonometry: ["外接円と正弦定理", "辺とその向かいの角から外接円の直径を求めよう。", int => {
      const a = int(2, 30), angle = int(0, 1) ? 30 : 150;
      return [`△ABC で BC = ${a}、∠A = ${angle}°。外接円の面積を求めよ。`, a * a + "π",
        `正弦定理から 2R = BC / sin A = ${a} ÷ (1/2)。半径 R は ${a} なので面積は πR²。`];
    }],
    remainders: ["重根をもつ式での除法", "x − a を t とおき、t の2次以上の項を除こう。", int => {
      const a = int(1, 8), b = int(2, 15);
      return [`x³ + ${b}x を (x − ${a})² で割った余りを求めよ。`, `${3 * a * a + b}x − ${2 * a ** 3}`,
        `t = x − ${a} とおき、(t + ${a})³ + ${b}(t + ${a}) を展開。t² で割った余りは ${3 * a ** 2 + b}t + ${a ** 3 + b * a}。t を戻す。`];
    }],
    calculus: ["変化率からの関数の復元", "導関数を積分し、積分定数を初期条件で決めよう。", int => {
      const a = int(1, 6), b = int(1, 6), c = int(1, 12), x = int(2, 6);
      return [`f′(x) = ${3 * a}x² − ${2 * b}x、f(1) = ${a - b + c} のとき f(${x}) を求めよ。`,
        a * x ** 3 - b * x ** 2 + c, `積分すると f(x) = ${a}x³ − ${b}x² + C。f(1) = ${a - b + c} より C = ${c}。x = ${x} を代入する。`];
    }],
    integers: ["平方数にする最小の倍率", "素因数の指数がすべて偶数になるようにしよう。", int => {
      const a = int(1, 6), b = int(1, 5), c = int(0, 2), n = 2 ** a * 3 ** b * 5 ** c;
      return [`${n} に正の整数 m をかけて平方数にする。最小の m を求めよ。`,
        2 ** (a % 2) * 3 ** (b % 2) * 5 ** (c % 2), `${n} = 2^${a} × 3^${b} × 5^${c}。指数が奇数の素因数だけを1つずつ補う。すべて偶数なら m = 1。`];
    }],
    equations: ["個数と代金の文章題", "すべて安い方だと考え、代金の差を調べよう。", int => {
      const x = int(2, 12), y = int(3, 14), a = 10 * int(6, 13), b = a + 10 * int(2, 7);
      return [`1個${a}円のノートと1本${b}円のペンを合わせて${x + y}点購入し、代金は${a * x + b * y}円だった。それぞれの個数を求めよ。`,
        `ノート${x}個、ペン${y}本`, `全部ノートなら${a * (x + y)}円。実際との差${(b - a) * y}円を単価の差${b - a}円で割るとペンは${y}本。残りがノート。`];
    }],
    exponents: ["指数方程式の置換", "底の x 乗を正の変数に置き換えよう。", int => {
      const b = int(2, 6), p = int(1, 4), q = int(p + 1, 6), u = b ** p, v = b ** q;
      return [`${b}^(2x) − ${u + v} × ${b}^x + ${u * v} = 0 を実数の範囲で解け。`,
        `x = ${p}, ${q}`, `t = ${b}^x > 0 とおくと (t − ${u})(t − ${v}) = 0。どちらも正なので、底 ${b} の何乗かを調べる。`];
    }],
    vectors: ["内積と正射影", "射影を t b とし、a − t b と b が垂直になる条件を立てよう。", int => {
      const p = int(1, 7), q = int(1, 7), t = int(2, 5);
      const d = p * p + q * q;
      return [`a = (${t * p - q}, ${t * q + p})、b = (${p}, ${q}) とする。a の b 方向への正射影ベクトルを求めよ。`,
        `(${t * p}, ${t * q})`, `正射影は ((a・b)/(b・b)) b。係数は ${t * d}/${d} = ${t} なので、b の各成分を${t}倍する。`];
    }],
    counting: ["役割と人数の条件", "代表を先に決めてから、補佐の選び方から条件に合わない分を引こう。", int => {
      const a = int(3, 10), b = int(2, 5);
      const choose = (n, k) => {
        let value = 1;
        for (let i = 1; i <= k; i++) value = value * (n - i + 1) / i;
        return value;
      };
      return [`異なる${a}人の中から1人を代表に選び、残りの人と別の${b}人から2人を補佐に選ぶ。補佐には別の${b}人から少なくとも1人を含める。何通りか。`,
        a * (choose(a - 1 + b, 2) - choose(a - 1, 2)) + "通り", `代表は${a}通り。補佐は ${a - 1 + b}C2 から最初の組だけの ${a - 1}C2 を引き、代表の選び方をかける。`];
    }],
    complex: ["複素数平面の回転", "原点を中心に反時計回りに90°回転する操作は i 倍。", int => {
      const a = int(1, 12), b = int(1, 12), c = int(1, 8);
      return [`複素数平面で ${complex(a, b)} を、実軸上の点 ${c} を中心に反時計回りに90°回転する。移動後の複素数を求めよ。`,
        complex(c - b, a - c), `中心を原点に移し、i 倍してから戻す。(${a} − ${c} + ${b}i)i + ${c} の実部は ${c} − ${b}、虚部は ${a} − ${c}。`];
    }],
  };

  function challenge(id, size, serial) {
    const [label, hint, make] = advanced[id];
    let state = serial;
    const int = (a, b) => {
      state = state * 48271 % 2147483647;
      return a + Math.floor(state / 2147483647 * (b - a + 1));
    };
    int(0, 9);
    const used = new Map();
    for (let i = 0; i < 300 && used.size < size; i++) {
      const [question, answer, work] = make(int);
      used.set(question, { question, answer, work, label, hint, format: "challenge" });
    }
    if (used.size !== size) throw new Error("別のプリント番号を指定してください。");
    return [...used.values()];
  }

  const format = text => String(text).replaceAll("-", "−");
  function refine(values, raw, tool) {
    const points = Number(values.points || 5);
    const count = Number(values.count);
    const extra = Number(values.challenge || 0);
    if (!Number.isInteger(extra) || extra < 0 || extra > count) throw new Error("応用の問題数は0から総問題数までの整数で指定してください。");
    if (!Number.isInteger(points) || points < 1 || points > 100) throw new Error("配点は1〜100点の整数で指定してください。");
    if (!["none", "one", "three"].includes(values.space)) throw new Error("解答欄を選んでください。");
    const base = raw.items ? raw : tool.generate({ ...values, seed: raw.title.match(/No\. (\d+)/)[1] });
    const types = tool.fields[0].options.slice(1);
    const regular = base.items.slice(0, count - extra).map(item => ({
      ...item, hint: hints[tool.id][types.findIndex(([key]) => key === item.format)],
    }));
    const items = [...regular, ...challenge(tool.id, extra, base.serial)];
    const practice = items.map(item => ({
      question: format(item.question), answer: format(item.answer), explanation: format(item.work),
      topic: item.label, points, hint: item.hint,
    }));
    return {
      title: (extra === count ? base.title.replace(/　.*（No\./, "　応用（No.") : base.title) +
        (extra && extra !== count ? "　応用" + extra + "問を含む" : ""),
      text: practice.map((p, i) => `問${i + 1}　${p.question}`).join("\n\n"),
      answers: practice.map((p, i) => `問${i + 1}　${p.answer}\n${p.explanation}`).join("\n\n"),
      practice, answerLines: { none: 0, one: 1, three: 3 }[values.space],
      metrics: [["問題数", count + "問"], ["配点", "各" + points + "点"], ["満点", points * count + "点"]],
    };
  }

  const extensions = {};
  for (const { id } of math) {
    const label = advanced[id][0];
    extensions[id] = {
      summary: "「" + label + "」を追加し、ヒント付きの演習と形式別の採点ができます。",
      fields: [
        { key: "challenge", type: "number", min: 0, max: 10, step: 1, optional: true, initial: "0",
          label: "うち応用問題の数", hint: "最後の指定問数を「" + label + "」に差し替えます。0なら標準問題だけです。" },
        { key: "points", label: "1問の配点", type: "number", min: 1, max: 100, step: 1, initial: "5", optional: true },
        { key: "space", label: "印刷用の解答欄", type: "select", options: [["none", "余白のみ"], ["one", "1行"], ["three", "3行"]], optional: true },
      ],
      example: { challenge: "1", points: "5", space: "one" }, refine,
    };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = extensions;
  else window.manabi.mathWorkshop = extensions;
})();
