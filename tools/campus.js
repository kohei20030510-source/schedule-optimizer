(function () {
  "use strict";

  const fmt = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 6 });
  function format(n) {
    if (n === 0) return "0";
    return Math.abs(n) < 0.001 ? n.toExponential(5) : fmt.format(n);
  }

  function number(key, label, min, max, step = "any") {
    return { key, label, type: "number", min, max, step };
  }

  function readNumbers(fields, values) {
    const data = {};
    for (const { key, label, min, max, step } of fields) {
      const raw = values[key]?.trim() || "";
      const n = Number(raw);
      if (!raw || !Number.isFinite(n) || n < min || n > max || (step === 1 && !Number.isInteger(n))) {
        throw new Error(`${label}は${min}～${max}の${step === 1 ? "整数" : "数値"}で入力してください。`);
      }
      data[key] = n;
    }
    return data;
  }

  const scaleFields = [
    number("length", "換算前の長さ（mm）", 0.000001, 1e9),
    number("drawing", "尺度の左側（図面）", 1, 10000, 1),
    number("real", "尺度の右側（実物）", 1, 10000, 1),
  ];

  function scale(values) {
    const { length, drawing, real } = readNumbers(scaleFields, values);
    const forward = values.direction === "draw";
    if (!forward && values.direction !== "measure") throw new Error("換算方向を選んでください。");
    const [a, b] = forward ? [drawing, real] : [real, drawing];
    const result = length * a / b;
    return {
      title: forward ? "図面上の長さ" : "実物の長さ",
      metrics: [["換算結果", format(result) + " mm"], ["尺度", drawing + "：" + real]],
      text: `${format(length)} × ${a} ÷ ${b} ≈ ${format(result)} mm`,
      tables: [{
        title: "単位を変更した場合",
        headers: ["長さの単位", "換算前", "換算後"],
        rows: [["mm", 1], ["cm", 10], ["m", 1000]].map(([unit, ratio]) =>
          [unit, format(length / ratio), format(result / ratio)]),
      }],
      note: "尺度は図面上の長さと実物の長さの比です。寸法線には通常、実物の寸法を記入します。印刷時の拡大・縮小は含みません。",
    };
  }

  const fitFields = [
    number("base", "基準寸法（mm）", 0.001, 100000),
    ...[["holeMin", "穴の下"], ["holeMax", "穴の上"], ["shaftMin", "軸の下"], ["shaftMax", "軸の上"]]
      .map(([key, name]) => number(key, name + "の寸法許容差（μm）", -1000000, 1000000, 1)),
  ];

  function fit(values) {
    const { base, holeMin, holeMax, shaftMin, shaftMax } = readNumbers(fitFields, values);
    const nominal = Math.round(base * 1000);
    if (Math.abs(base * 1000 - nominal) > 1e-7) throw new Error("基準寸法は小数第3位までで入力してください。");
    if (holeMin > holeMax || shaftMin > shaftMax) throw new Error("下の寸法許容差が上の寸法許容差を超えています。");
    if (nominal + Math.min(holeMin, shaftMin) <= 0) throw new Error("最小許容寸法は正の値にしてください。");
    const low = holeMin - shaftMax;
    const high = holeMax - shaftMin;
    let type = "中間ばめ";
    if (low === 0 && high === 0) type = "寸法差なし";
    else if (low >= 0) type = "すきまばめ";
    else if (high <= 0) type = "しまりばめ";
    const mm = delta => ((nominal + delta) / 1000).toFixed(3);
    return {
      title: type,
      metrics: [["最小差（穴 − 軸）", low + " μm"], ["最大差（穴 − 軸）", high + " μm"]],
      tables: [{
        headers: ["部位", "最小寸法（mm）", "最大寸法（mm）", "公差（μm）"],
        rows: [["穴", mm(holeMin), mm(holeMax), holeMax - holeMin],
          ["軸", mm(shaftMin), mm(shaftMax), shaftMax - shaftMin]],
      }],
      note: "正の差はすきま、負の差はしめしろを表します。最小差は最小穴径 − 最大軸径、最大差は最大穴径 − 最小軸径です。入力した寸法だけで判定します。規格や実際の使用条件への適合は別途確認してください。",
    };
  }

  // Neumaier summation keeps small measurements when larger values cancel.
  function accurateSum(numbers) {
    let sum = 0;
    let lost = 0;
    for (const x of numbers) {
      const next = sum + x;
      lost += Math.abs(sum) >= Math.abs(x) ? (sum - next) + x : (x - next) + sum;
      sum = next;
    }
    return sum + lost;
  }

  function statistics({ samples }) {
    const raw = samples.trim().replaceAll("，", ",");
    if (!raw || /(^|,)\s*(,|$)/u.test(raw)) throw new Error("空の項目があります。測定値を入力してください。");
    const numbers = raw.split(/(?:\s*,\s*|\s+)/u).map(token => {
      const value = Number(token);
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) ||
          Math.abs(value) > 1e12 || (value !== 0 && Math.abs(value) < 1e-12) ||
          (value === 0 && /[1-9]/.test(token.split(/e/i)[0]))) {
        throw new Error("測定値は 0 または絶対値が 10⁻¹²～10¹² の数で入力してください。");
      }
      return value;
    });
    const n = numbers.length;
    if (n < 2 || n > 2000) throw new Error("測定値は2～2,000個にしてください。");
    numbers.sort((a, b) => a - b);
    const middle = Math.floor(n / 2);
    const median = n % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2;
    const center = numbers.every(x => x > 0) || numbers.every(x => x < 0) ? median : 0;
    const offsets = numbers.map(x => x - center);
    const avg = accurateSum(offsets) / n;
    const squares = offsets.reduce((s, x) => s + (x - avg) ** 2, 0);
    const sd = Math.sqrt(squares / (n - 1));
    return {
      metrics: [["データ数", n], ["平均値", format(center + avg)], ["中央値", format(median)]],
      tables: [{
        headers: ["統計量", "値"],
        rows: [["最小値", numbers[0]], ["最大値", numbers[n - 1]], ["範囲", numbers[n - 1] - numbers[0]],
          ["標準偏差（分母 n）", Math.sqrt(squares / n)], ["標準偏差（分母 n − 1）", sd],
          ["平均の標準誤差", sd / Math.sqrt(n)]].map(([label, value]) => [label, format(value)]),
      }],
      note: "平均の標準誤差は、分母を n − 1 とした標準偏差を √n で割った値です。独立な繰り返し測定を想定しています。",
    };
  }

  const demandFields = [
    number("budget", "予算（円）", 1, 1e9),
    number("priceX", "財 X の単価（円）", 0.01, 1e9),
    number("priceY", "財 Y の単価（円）", 0.01, 1e9),
    number("share", "財 X の指数 α", 0.0001, 0.9999),
  ];

  function demand(values) {
    const { budget, priceX, priceY, share } = readNumbers(demandFields, values);
    const spendX = budget * share;
    const spendY = budget * (1 - share);
    const x = spendX / priceX;
    const y = spendY / priceY;
    return {
      title: "効用を最大にする消費量",
      metrics: [["財 X", format(x)], ["財 Y", format(y)], ["効用", format(x ** share * y ** (1 - share))]],
      tables: [{
        headers: ["財", "予算の配分", "支出額（円）"],
        rows: [["X", format(100 * share) + "%", format(spendX)], ["Y", format(100 * (1 - share)) + "%", format(spendY)]],
      }],
      text: "効用関数 U = X^α × Y^(1−α)\n予算制約 pₓX + pᵧY = M\n\n" +
        "限界代替率が価格比と等しくなる条件から、支出の比は α 対 (1−α) です。\n" +
        `X = αM / pₓ = ${format(spendX)} ÷ ${format(priceX)}\nY = (1−α)M / pᵧ = ${format(spendY)} ÷ ${format(priceY)}`,
      note: "2財を連続量として購入でき、予算を使い切るコブ＝ダグラス型のモデルです。",
    };
  }

  const growthFields = [
    number("previous", "前期の名目GDP", 0.0001, 1e12),
    number("current", "今期の名目GDP", 0.0001, 1e12),
    number("before", "前期のGDPデフレーター", 0.01, 1e6),
    number("after", "今期のGDPデフレーター", 0.01, 1e6),
  ];

  function growth(values) {
    const { previous, current, before, after } = readNumbers(growthFields, values);
    const from = previous * 100 / before;
    const to = current * 100 / after;
    const rate = (a, b) => {
      const change = b / a - 1;
      return format(Math.abs(change) < 4 * Number.EPSILON ? 0 : change * 100) + "%";
    };
    return {
      metrics: [["実質成長率", rate(from, to)], ["名目成長率", rate(previous, current)]],
      tables: [{
        headers: ["項目", "前期", "今期", "変化率"],
        rows: [["名目GDP", previous, current], ["デフレーター", before, after], ["実質GDP", from, to]]
          .map(([name, a, b]) => [name, format(a), format(b), rate(a, b)]),
      }],
      text: "実質GDP = 名目GDP ÷ GDPデフレーター × 100\n成長率（%）= (今期のGDP ÷ 前期のGDP − 1) × 100",
      note: "基準年を100とする同じ系列の指数を使い、GDPの金額単位をそろえてください。前期比で、年率には換算していません。",
    };
  }

  const goalField = number("goal", "目標文字数", 1, 1000000, 1);

  function report(values) {
    const { goal } = readNumbers([goalField], values);
    const body = values.body.trim();
    if (!body) throw new Error("本文を入力してください。");
    if (!["compact", "spaces"].includes(values.mode)) throw new Error("文字数の数え方を選んでください。");
    const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
    let spaces = 0;
    let visible = 0;
    for (const { segment } of segmenter.segment(body)) {
      if (/[\r\n]/.test(segment)) continue;
      if (/^\s+$/u.test(segment)) spaces++;
      else visible++;
    }
    const count = visible + (values.mode === "spaces" ? spaces : 0);
    const difference = count - goal;
    return {
      title: difference === 0 ? "目標文字数に到達" : difference > 0 ? `目標より${difference}字多いです` : `目標まであと${-difference}字`,
      metrics: [["文字数", count + " 字"], ["達成率", (100 * count / goal).toFixed(1) + "%"]],
      tables: [{
        headers: ["数え方", "結果"],
        rows: [["空白を除く", visible + " 字"], ["空白を含む", visible + spaces + " 字"],
          ["空行を除いた行数", body.split(/\r\n?|\n/).filter(line => line.trim()).length + " 行"],
          ["英単語の目安", (body.match(/[a-z]+(?:['’-][a-z]+)*/gi) || []).length + " 語"]],
      }],
      note: "改行はすべて除き、本文の前後の空白も数えません。絵文字や濁点などはまとまりで1字とします。提出先のソフトと異なる場合があります。",
    };
  }

  // 同じ行に並んだ2個の数値を読む。表計算ソフトから2列の貼り付けも可能。
  function pairs(raw, minRows, maxRows) {
    const rows = raw.trim().split(/\r?\n/);
    if (rows.length < minRows || rows.length > maxRows) {
      throw new Error(`${minRows}〜${maxRows}行で入力してください。`);
    }
    return rows.map((line, i) => {
      const clean = line.normalize("NFKC").trim();
      const parts = clean.split(/[\t,]/.test(clean) ? /[\t,]/ : / +/).map(s => s.trim());
      if (parts.length !== 2 || parts.some(s => !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) ||
          !Number.isFinite(Number(s)) || Math.abs(Number(s)) > 1e9)) {
        throw new Error(`${i + 1}行目に数値を2つ、絶対値10億以下で入力してください。`);
      }
      return parts.map(Number);
    });
  }

  const hundredth = value => Math.round(value * 100);
  function gpa({ grades, ceiling }) {
    const bound = Number(ceiling);
    if (!(bound >= 1 && bound <= 10)) throw new Error("評価点の上限は1～10で入力してください。");
    let units = 0;
    let weighted = 0;
    const rows = pairs(grades, 1, 250).map(([credit, point], i) => {
      if (credit <= 0 || credit > 100 || point < 0 || point > bound ||
          hundredth(credit) / 100 !== credit || hundredth(point) / 100 !== point) {
        throw new Error(`${i + 1}行目を確認してください。単位数は0超100以下、評価点は0～${bound}、ともに小数第2位までです。`);
      }
      units += hundredth(credit);
      const contribution = hundredth(credit) * hundredth(point);
      weighted += contribution;
      return [i + 1, credit, point, contribution / 10000];
    });
    // 分子と分母を整数にそろえ、最後だけ小数第3位を四捨五入。
    const rounded = Math.floor((2 * weighted + units) / (2 * units)) / 100;
    return {
      title: "単位数を重みとした平均",
      metrics: [["GPAの目安", rounded.toFixed(2)], ["算入単位数", units / 100], ["科目数", rows.length]],
      tables: [{ headers: ["科目番号", "単位数", "評価点", "単位数 × 評価点"], rows }],
      note: "各科目の単位数と評価点の積の合計を算入単位数で割り、小数第3位を四捨五入します。不合格や再履修の扱いは所属先の規定を確認し、算入する科目だけ入力してください。",
    };
  }

  const requiredFields = [
    number("earned", "試験以外の確定点（総合点への加点分）", 0, 99, 1),
    number("weight", "試験の配点（総合100点のうち）", 1, 100, 1),
    number("max", "試験の満点（素点）", 1, 10000, 1),
    number("goal", "目標の総合点（100点満点）", 0, 100, 1),
  ];
  function requiredScore(values) {
    const { earned, weight, max, goal } = readNumbers(requiredFields, values);
    if (earned + weight > 100) throw new Error("確定点と試験の配点の合計が100点を超えています。");
    const minimum = Math.max(0, Math.ceil((goal - earned) * max / weight));
    const reach = minimum <= max;
    const scores = new Set([0, Math.floor(max / 2), max]);
    if (reach) scores.add(minimum);
    const rows = [...scores].sort((a, b) => a - b).map(score =>
      [score, format(earned + score * weight / max), score >= minimum ? "到達" : "未到達"]);
    return {
      title: !reach ? "満点でも目標に届きません" : minimum ? "目標に必要な試験の点数" : "確定点で目標に達しています",
      metrics: [["必要な素点", reach ? minimum + " / " + max : "到達不可"], ["最高総合点", earned + weight + " 点"]],
      tables: [{ headers: ["試験の素点", "総合点", "目標"], rows }],
      note: "総合点 = 確定点 ＋ 試験の素点 ÷ 満点 × 配点。総合点は丸めずに比較し、必要な素点は整数に切り上げます。出席要件や試験独自の最低点は含みません。",
    };
  }

  function regression({ data }) {
    const points = pairs(data, 2, 500);
    // 大きな測定値同士のわずかな差を失わないよう、先頭の点を原点に置く。
    const [x0, y0] = points[0];
    const offsets = points.map(([x, y]) => [x - x0, y - y0]);
    const meanX = accurateSum(offsets.map(pair => pair[0])) / points.length;
    const meanY = accurateSum(offsets.map(pair => pair[1])) / points.length;
    if (points.every(([x]) => x === x0)) throw new Error("xの値がすべて同じため傾きを求められません。");
    const flat = points.every(([, y]) => y === y0);
    const xx = accurateSum(offsets.map(([x]) => (x - meanX) ** 2));
    const yy = accurateSum(offsets.map(([, y]) => (y - meanY) ** 2));
    const xy = accurateSum(offsets.map(([x, y]) => (x - meanX) * (y - meanY)));
    if (xx < 1e-24 || (!flat && yy < 1e-24)) throw new Error("値の差が小さすぎます。単位を調整してください。");
    const slope = flat ? 0 : xy / xx;
    const predict = x => y0 + (meanY + slope * ((x - x0) - meanX));
    const intercept = predict(0);
    const corr = flat ? null : Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
    const rows = points.map(([x, y]) => {
      const predicted = predict(x);
      return [x, y, format(predicted), format(y - predicted)];
    });
    return {
      title: `y ≈ ${format(slope)}x ${intercept < 0 ? "−" : "+"} ${format(Math.abs(intercept))}`,
      metrics: [["相関係数 r", flat ? "定義なし" : format(corr)], ["決定係数 R²", flat ? "定義なし" : format(corr ** 2)], ["測定数", points.length]],
      tables: [{ headers: ["x", "実測値 y", "予測値", "残差"], rows }],
      plot: { points, slope, line: [Math.min(...points.map(p => p[0])), Math.max(...points.map(p => p[0]))].map(x => [x, predict(x)]) },
      note: "切片を含む最小二乗法で求めた回帰直線です。残差は実測値から予測値を引いた値です。yが一定の場合は相関係数と決定係数を表示しません。",
    };
  }

  const rotationFields = [
    number("speed", "回転速度（rpm）", 0.001, 1e7),
    number("amount", "既知の値（選んだ単位で入力）", 0, 1e9),
  ];
  function rotation(values) {
    const { speed, amount } = readNumbers(rotationFields, values);
    if (!["torque", "power"].includes(values.known)) throw new Error("計算の向きを指定してください。");
    const omega = 2 * Math.PI * speed / 60;
    const torque = values.known === "torque" ? amount : amount * 1000 / omega;
    const power = values.known === "power" ? amount : amount * omega / 1000;
    return {
      title: "回転軸のトルクと動力",
      metrics: [["トルク（N·m）", format(torque)], ["動力（kW）", format(power)], ["角速度（rad/s）", format(omega)]],
      text: "角速度 ω = 2π × 回転速度 ÷ 60\n動力 P（W）= トルク T（N·m）× 角速度 ω（rad/s）",
      note: "同一軸上での定常回転を仮定した計算です。伝達損失や起動時の負荷は含みません。",
    };
  }

  const unitGroups = [
    ["圧力・応力", { Pa: 1, kPa: 1000, MPa: 1e6, "N/mm²": 1e6, GPa: 1e9, bar: 1e5, atm: 101325 }],
    ["力", { N: 1, kN: 1000, kgf: 9.80665, gf: 0.00980665 }],
    ["速度", { "m/s": 1, "km/h": 1 / 3.6, "mm/s": 0.001, "m/min": 1 / 60 }],
    ["エネルギー", { J: 1, kJ: 1000, Wh: 3600, kWh: 3.6e6, "cal（熱化学）": 4.184 }],
    ["密度", { "kg/m³": 1, "g/cm³": 1000, "kg/L": 1000, "g/m³": 0.001 }],
  ];
  const quantity = number("quantity", "数値", -1e12, 1e12);

  function factorsFor(unit) {
    const item = unitGroups.find(([, ratios]) => Object.hasOwn(ratios, unit));
    if (!item) throw new Error("換算前の単位を選んでください。");
    const [category, ratios] = item;
    const factors = Object.entries(ratios).map(([name, ratio]) => [name, ratios[unit] / ratio]);
    return { category, factors };
  }

  function convertUnits(values) {
    const { quantity: value } = readNumbers([quantity], values);
    const { category, factors } = factorsFor(values.unit);
    if (category === "密度" && value < 0) throw new Error("密度は0以上にしてください。");
    const rows = factors.map(([name, factor]) => [name, format(value * factor)]);
    return {
      title: category + "の換算",
      tables: [{ headers: ["単位", "換算値"], rows }],
      note: `入力は ${format(value)} ${values.unit} です。kgfは標準重力加速度9.80665 m/s²、1 atmは101325 Paとして換算します。`,
    };
  }

  const costFields = [
    number("fixed", "固定費（円）", 0, 1e9, 1),
    number("price", "1個の販売価格（円）", 1, 1e6, 1),
    number("cost", "1個の変動費（円）", 0, 1e6, 1),
    number("plan", "販売予定数（個）", 0, 1e7, 1),
  ];
  function breakEven(values) {
    const { fixed, price, cost, plan } = readNumbers(costFields, values);
    const margin = price - cost;
    const boundary = margin > 0 ? Math.ceil(fixed / margin) : fixed === 0 ? 0 : null;
    const amounts = new Set([0, plan]);
    if (boundary !== null) amounts.add(boundary);
    const rows = [...amounts].sort((a, b) => a - b).map(q =>
      [q, format(q * price), format(fixed + q * cost), format(q * margin - fixed)]);
    return {
      title: "販売個数ごとの損益",
      metrics: [["赤字を出さない最小個数", boundary === null ? "到達不可" : format(boundary) + " 個"],
        ["予定数での利益", format(plan * margin - fixed) + " 円"]],
      tables: [{ headers: ["販売数", "売上（円）", "総費用（円）", "利益（円）"], rows }],
      note: margin > 0 ? "固定費を1個当たりの限界利益（販売価格 − 変動費）で割り、個数を切り上げます。単価と変動費は一定と仮定します。"
        : "販売価格が1個当たりの変動費以下のため、販売数を増やしても黒字にはなりません。",
    };
  }

  const tools = [
    {
      id: "scale", title: "製図の尺度換算", description: "図面と実物の長さを、指定した縮尺・倍尺で相互に換算します。",
      keywords: "機械 工学 設計 寸法 ミリ 単位", action: "長さを換算する",
      fields: [{ key: "direction", label: "換算方向", type: "select", options: [["draw", "実物から図面へ"], ["measure", "図面から実物へ"]] }, ...scaleFields],
      example: { direction: "draw", length: "175", drawing: "1", real: "2" }, run: scale,
    },
    {
      id: "fit", title: "はめあいの判定", description: "穴と軸の寸法許容差から、すきまやしめしろの範囲を求めます。",
      keywords: "製図 公差 機械 設計", action: "はめあいを判定する", fields: fitFields,
      example: { base: "30", holeMin: "0", holeMax: "21", shaftMin: "-20", shaftMax: "-7" }, run: fit,
    },
    {
      id: "statistics", title: "実験データの基本統計", description: "測定値から平均、中央値、標準偏差、標準誤差を計算します。",
      keywords: "ばらつき 集計 レポート", action: "統計量を計算する",
      fields: [{ key: "samples", label: "測定値", type: "textarea", rows: 6, hint: "改行・空白・カンマのいずれかで区切ります。桁区切りは使わず、2～2,000個で入力してください。", maxLength: 40000 }],
      example: { samples: "10.12\n10.15\n10.08\n10.11\n10.14" }, run: statistics,
    },
    {
      id: "demand", title: "最適消費量の計算", description: "2財の価格と予算から、効用を最大にする組み合わせを求めます。",
      keywords: "ミクロ 経済数学 コブ ダグラス 予算制約", action: "最適消費量を求める", fields: demandFields,
      example: { budget: "1200", priceX: "150", priceY: "120", share: "0.5" }, run: demand,
    },
    {
      id: "growth", title: "名目・実質成長率の比較", description: "2期間の名目GDPと物価指数を使い、実質成長率を求めます。",
      keywords: "マクロ 経済数学 デフレーター", action: "成長率を比較する", fields: growthFields,
      example: { previous: "500", current: "540", before: "100", after: "105" }, run: growth,
    },
    {
      id: "report", title: "レポートの文字数確認", description: "空白を含む場合と除く場合の文字数や、目標との差を確認します。",
      keywords: "大学 課題 作文 英単語 字数", action: "文字数を確認する",
      fields: [{ key: "body", label: "レポートの本文", type: "textarea", rows: 7, maxLength: 50000 }, goalField,
        { key: "mode", label: "文字数の数え方", type: "select", options: [["compact", "空白を除く"], ["spaces", "空白を含む"]] }],
      example: { body: "実験では、同じ部品の直径を5回測定した。\n測定値のばらつきから、器具の扱いによる影響を考察する。", goal: "100", mode: "compact" },
      run: report,
    },
    {
      id: "regression", title: "回帰直線と相関係数", description: "測定した2列の数値から、散布図と回帰直線、残差を求めます。",
      keywords: "実験 統計 グラフ 最小二乗法 データ分析", action: "回帰直線を求める",
      fields: [{ key: "data", label: "測定値（x, y）", type: "textarea", rows: 7, maxLength: 30000,
        hint: "1行に1組、2〜500行。カンマ、空白、タブのいずれかで区切ります。表計算ソフトから2列の貼り付けもできます。" }],
      example: { data: "1,2.2\n2,3.9\n3,5.4\n4,8.1\n5,8.3\n6,10.4\n7,13.5" }, run: regression,
    },
    {
      id: "unit-converter", title: "工学の単位換算", description: "圧力・力・速度・エネルギー・密度を同じ種類の単位に換算します。",
      keywords: "応力 MPa kgf J kWh 実験 機械", action: "単位を換算する",
      fields: [quantity, { key: "unit", label: "換算前の単位", type: "select",
        options: unitGroups.flatMap(([label, units]) => Object.keys(units).map(name => [name, label + "　" + name])) }],
      example: { quantity: "2.5", unit: "MPa" }, run: convertUnits, factorsFor,
    },
    {
      id: "rotation", title: "トルクと動力の換算", description: "回転速度から軸の角速度を計算し、トルクと動力を相互に換算します。",
      keywords: "機械 回転数 モーター rpm kW ニュートン", action: "軸の動力を計算する",
      fields: [{ key: "known", label: "既知の値と求める値", type: "select",
        options: [["torque", "トルク（N·m）から動力（kW）へ"], ["power", "動力（kW）からトルク（N·m）へ"]] }, ...rotationFields],
      example: { known: "torque", speed: "1500", amount: "10" }, run: rotation,
    },
    {
      id: "break-even", title: "損益分岐点の試算", description: "固定費と単価から、赤字を避ける販売数と目標数量での利益を求めます。",
      keywords: "経済学 会計 限界利益 変動費", action: "損益を試算する",
      fields: costFields, example: { fixed: "10000", price: "500", cost: "200", plan: "40" }, run: breakEven,
    },
    {
      id: "gpa", title: "GPAの試算", description: "単位数と評価点を科目ごとに入力して、加重平均を計算します。",
      keywords: "大学 成績 履修 単位", action: "GPAを計算する",
      fields: [number("ceiling", "評価点の上限", 1, 10), { key: "grades", label: "単位数と評価点", type: "textarea", rows: 6,
        hint: "1行1科目で250行まで。例　2単位・評価点3.5の科目は「2,3.5」と入力します。科目名や学籍番号は不要です。" }],
      example: { ceiling: "4", grades: "2,3.5\n1,4\n2,3\n2,4\n1,2" }, run: gpa,
    },
    {
      id: "required-score", title: "期末試験の必要点数", description: "平常点と試験の配点から、目標の総合点に必要な素点を求めます。",
      keywords: "大学 成績 単位 合格 最低点", action: "必要な点数を求める",
      fields: requiredFields, example: { earned: "32", weight: "60", max: "100", goal: "80" }, run: requiredScore,
    },
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.campus = tools;
})();
