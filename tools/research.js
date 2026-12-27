(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, table, value, rows, round } =
    node ? require("./common.js") : window.manabi.common;
  const sum = xs => xs.reduce((s, x) => s + x, 0);
  const fmt = x => Number(x.toPrecision(8));
  const pct = n => round(n * 100, 3);
  const integer = (v, label, min, max) => value(v, label, min, max, true);
  const split = line => line.split(line.includes("\t") ? "\t" : /[,，]/).map(x => x.trim());
  function unique(names, label) {
    if (names.includes("") || names.length !== new Set(names).size) throw new Error(label + "の空欄と重複を確認してください。");
    return names;
  }
  function check(key, options) {
    if (!options.includes(key)) throw new Error("詳細設定の選択肢を確認してください。");
    return key;
  }

  // 正の引数の log Γ を漸化式で 12 以上に移してから Stirling 展開で評価する。
  function logGamma(x) {
    let correction = 0;
    while (x < 12) correction -= Math.log(x++);
    const u = 1 / (x * x);
    return correction + (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI)
      + (1 / 12 + u * (-1 / 360 + u * (1 / 1260 + u * (-1 / 1680 + u / 1188)))) / x;
  }

  // 連分数は分母のゼロを避けながら積で更新する（修正 Lentz 法）。
  function fraction(first, step) {
    const safe = x => Math.abs(x) < 1e-280 ? 1e-280 : x;
    let c = 1e280, d = 1 / safe(first), result = d;
    for (let i = 1; i <= 2000; i++) {
      const [a, b] = step(i);
      d = 1 / safe(b + a * d);
      c = safe(b + a / c);
      result *= c * d;
      if (Math.abs(c * d - 1) < 2e-14) return result;
    }
    throw new Error("確率の計算が収束しません。観測値の桁や単位を確認してください。");
  }

  function betaTail(x, a, b) {
    if (x <= 0 || x >= 1) return x;
    if (x > (a + 1) / (a + b + 2)) return 1 - betaPart(1 - x, b, a);
    return betaPart(x, a, b);
  }
  function betaPart(x, a, b) {
    const log = logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x);
    return Math.exp(log) / a * fraction(1, i => {
      const m = Math.floor(i / 2);
      const numerator = i % 2 ? -(a + m) * (a + b + m) : m * (b - m);
      return [numerator * x / ((a + i - 1) * (a + i)), 1];
    });
  }
  const tProbability = (t, df) => betaTail(df / (df + t * t), df / 2, 0.5);
  function tCutoff(df, alpha) {
    let left = 0, right = 100; // df ≥ 1、両側 1% でも臨界値は 64 未満
    for (let i = 0; i < 55; i++) {
      const middle = (left + right) / 2;
      if (tProbability(middle, df) > alpha) left = middle;
      else right = middle;
    }
    return right;
  }
  function chiProbability(score, df) {
    if (score === 0) return 1;
    const a = df / 2, x = score / 2;
    const factor = Math.exp(a * Math.log(x) - x - logGamma(a));
    if (x >= a + 1) return factor * fraction(x + 1 - a, i => [i * (a - i), x + 1 - a + 2 * i]);
    let term = 1 / a, total = term;
    for (let i = 1; i <= 2000; i++) {
      term *= x / (a + i);
      total += term;
      if (term < total * 1e-14) return 1 - total * factor;
    }
    throw new Error("確率の計算が収束しません。");
  }
  const probability = p => p < 1e-12 ? "1e-12未満" : fmt(p);
  const confidence = select("confidence", "信頼水準", [["95", "95%"], ["90", "90%"], ["99", "99%"]]);
  const level = v => Number(check(v.confidence || "95", ["90", "95", "99"]));
  function summary(x) {
    if (x.length < 2) throw new Error("比較には各群2件以上の有効なデータが必要です。");
    const n = x.length;
    // 同一小数の繰り返しで、和の丸めだけから標本分散が生じないようにする。
    const mean = x[0] + sum(x.map(y => y - x[0])) / n;
    const variance = sum(x.map(y => (y - mean) ** 2)) / (n - 1);
    return { n, mean, variance, se2: variance / n };
  }

  function averages(v) {
    const paired = check(v.mode, ["paired", "welch"]) === "paired";
    const target = value(v.target || "0", "仮定する差", -1e10, 1e10);
    const a = [], b = [], detail = [];
    let skipped = 0;
    for (const [i, line] of rows(v.sample, "データ", 1000).entries()) {
      const parts = split(line);
      if (parts.length !== 2) throw new Error((i + 1) + "行目は2列で入力してください。欠測は - です。");
      const [x, y] = parts.map(s => ["", "-", "NA"].includes(s) ? null : value(s, (i + 1) + "行目", -1e10, 1e10));
      const missing = x === null || y === null;
      if (missing) skipped++;
      if (!paired || !missing) {
        if (x !== null) a.push(x);
        if (y !== null) b.push(y);
      }
      detail.push([i + 1, x ?? "欠測", y ?? "欠測", paired ? (missing ? "除外" : fmt(y - x)) : (missing ? "欠測を除く" : "両方を使用")]);
    }
    const A = summary(a), B = summary(b);
    let D;
    if (paired) {
      const differences = a.map((x, i) => b[i] - x);
      // 入力の浮動小数点精度では、全ての差が同じ可能性がある場合を区別する。
      const tolerances = a.map((x, i) => Number.EPSILON * (Math.abs(x) + Math.abs(b[i])));
      const lower = Math.max(...differences.map((d, i) => d - tolerances[i]));
      const upper = Math.min(...differences.map((d, i) => d + tolerances[i]));
      if (lower <= upper) throw new Error("組ごとの差が一定か、入力精度の範囲で差のばらつきを判別できません。");
      D = summary(differences);
    }
    const diff = paired ? D.mean : B.mean - A.mean;
    const se2 = paired ? D.se2 : A.se2 + B.se2;
    if (!(se2 > 0)) throw new Error("標準誤差が0です。差が一定の組や分散のない群では検定できません。");
    const df = paired ? D.n - 1 : se2 ** 2 / (A.se2 ** 2 / (A.n - 1) + B.se2 ** 2 / (B.n - 1));
    const se = Math.sqrt(se2), t = (diff - target) / se;
    if (!Number.isFinite(t + df) || df < 0.99999) throw new Error("値の桁をそろえて単位を変更してください。");
    const conf = level(v), margin = tCutoff(df, 1 - conf / 100) * se;
    const p = tProbability(t, df);
    const groups = [["A", A], ["B", B]];
    if (paired) groups.push(["差 B−A", D]);
    return {
      title: paired ? "対応のある t 検定" : "独立2群の Welch の t 検定",
      metrics: [["平均差 B−A", fmt(diff)], [conf + "%信頼区間", fmt(diff - margin) + " 〜 " + fmt(diff + margin)], ["両側 p 値", probability(p)]],
      tables: [
        table("平均差と検定統計量", ["差", "仮定する差", "標準誤差", "t", "自由度", "両側 p", "区間下限", "区間上限"],
          [[fmt(diff), target, fmt(se), fmt(t), fmt(df), probability(p), fmt(diff - margin), fmt(diff + margin)]]),
        table("分析対象の要約", ["対象", "件数", "平均", "標本標準偏差"], groups.map(([name, s]) => [name, s.n, fmt(s.mean), fmt(Math.sqrt(s.variance))])),
        table("欠測と採用行", ["行", "A", "B", paired ? "B−A" : "扱い"], detail),
      ],
      note: "欠測を含む行は" + skipped + "件。" + (paired ? "片方が欠けた組を除きます。組同士の独立性と差の正規性" : "列ごとに欠測を除きます。群内・群間の独立性と各母集団の正規性")
        + "を確認してください。p値だけで効果の大きさや因果関係は判断できません。",
    };
  }

  // 両側 Fisher は周辺度数を固定し、観測表以下の確率を持つ表をすべて足す。
  function fisher(a, r, c, n) {
    const first = Math.max(0, r + c - n), last = Math.min(r, c);
    if (last - first > 50000) return "候補表が多いため省略";
    const weights = [0];
    for (let i = first; i < last; i++) {
      weights.push(weights.at(-1) + Math.log((c - i) * (r - i) / ((i + 1) * (n - r - c + i + 1))));
    }
    const max = Math.max(...weights), observed = weights[a - first];
    let total = 0, part = 0;
    for (const log of weights) {
      const w = Math.exp(log - max);
      total += w;
      if (log <= observed + 1e-9) part += w;
    }
    return probability(part / total);
  }
  function independence(v) {
    const column = unique(split(v.columns), "列名");
    if (column.length < 2 || column.length > 15) throw new Error("列名は2〜15個で指定してください。");
    const data = rows(v.counts, "度数", 15).map((s, i) => {
      const [name, ...ns] = split(s);
      if (ns.length !== column.length) throw new Error((i + 1) + "行目の度数と列名の数が違います。");
      const numbers = ns.map(x => integer(x, name + "の度数", 0, 1e6));
      return { name, numbers, total: sum(numbers) };
    });
    unique(data.map(d => d.name), "行名");
    const totals = column.map((_, j) => sum(data.map(d => d.numbers[j])));
    const n = sum(totals);
    if (data.length < 2 || data.some(d => !d.total) || totals.includes(0)) throw new Error("合計0の行や列を除き、2行2列以上にしてください。");
    const cells = [];
    let score = 0, small = 0;
    const cutoff = value(v.cutoff || "1.96", "残差の目安", 0, 12);
    for (const d of data) d.numbers.forEach((x, j) => {
      const e = d.total * totals[j] / n;
      if (e < 5) small++;
      const contribution = (x - e) ** 2 / e;
      score += contribution;
      const z = (x - e) / Math.sqrt(e * (1 - d.total / n) * (1 - totals[j] / n));
      cells.push([d.name, column[j], x, fmt(e), pct(x / d.total), pct(x / totals[j]), fmt(contribution), fmt(z),
        Math.abs(z) > cutoff ? (z > 0 ? "多め" : "少なめ") : "―"]);
    });
    const df = (data.length - 1) * (column.length - 1);
    const metrics = [["合計", n], ["χ²", fmt(score)], ["自由度", df], ["近似 p 値", probability(chiProbability(score, df))],
      ["クラメールの V", fmt(Math.sqrt(score / (n * Math.min(data.length - 1, column.length - 1))))]];
    if (df === 1) metrics.push(["Fisher 両側 p 値", fisher(data[0].numbers[0], data[0].total, totals[0], n)]);
    return {
      title: "分割表の独立性の検定", metrics,
      tables: [
        table("観測度数と周辺度数", ["群", ...column, "計"], [...data.map(d => [d.name, ...d.numbers, d.total]), ["計", ...totals, n]]),
        table("セルごとの寄与と調整済み残差", ["群", "列", "観測", "期待", "行%", "列%", "χ²への寄与", "残差", "注目"], cells),
      ],
      note: "期待度数5未満は" + small + "セル。" + (small ? "少数セルでχ²近似は不正確になり得ます。" : "")
        + "各人が1セルだけに入る独立なデータが対象です。連続性補正なし。残差の絶対値が" + cutoff + "を超えるセルは探索用の目印で、多重比較の補正はしていません。",
    };
  }

  function agreement(v) {
    const names = unique(split(v.labels), "分類名");
    const k = names.length;
    if (k < 2 || k > 15 || names.includes("-")) throw new Error("分類は - を除いて2〜15個指定してください。");
    const weighting = check(v.weights || "equal", ["equal", "linear", "square"]);
    const matrix = names.map(() => names.map(() => 0)), ids = [], reviews = [];
    let n = 0, same = 0;
    for (const line of rows(v.pairs, "評価結果", 1000)) {
      const [id, x, y, extra] = split(line);
      if (extra !== undefined || [x, y].some(s => s !== "-" && !names.includes(s))) throw new Error("各行にIDと、登録した分類または - を2つ入力してください。");
      ids.push(id);
      if ([x, y].includes("-")) reviews.push([id, x, y, "未評価"]);
      else {
        n++;
        matrix[names.indexOf(x)][names.indexOf(y)]++;
        if (x === y) same++;
        else reviews.push([id, x, y, "不一致"]);
      }
    }
    unique(ids, "資料ID");
    if (!n) throw new Error("2人とも評価した資料がありません。");
    const a = matrix.map(sum), b = names.map((_, j) => sum(matrix.map(r => r[j])));
    let loss = 0, expected = 0;
    matrix.forEach((row, i) => row.forEach((cell, j) => {
      const distance = Math.abs(i - j) / (k - 1);
      const cost = weighting === "equal" ? Number(i !== j) : weighting === "linear" ? distance : distance ** 2;
      loss += cost * cell / n;
      expected += cost * a[i] * b[j] / (n * n);
    }));
    const tables = [
      table("評価者A（行）とB（列）", ["A ＼ B", ...names, "計"], [...matrix.map((r, i) => [names[i], ...r, a[i]]), ["計", ...b, n]]),
      table("分類別の一致", ["分類", "Aの件数", "Bの件数", "一致", "一致率（%）"], names.map((name, i) =>
        [name, a[i], b[i], matrix[i][i], a[i] + b[i] ? pct(2 * matrix[i][i] / (a[i] + b[i])) : "―"])),
    ];
    if (reviews.length) tables.push(table("協議する資料", ["資料ID", "A", "B", "理由"], reviews));
    return {
      title: "評価者間の一致度", tables,
      metrics: [["有効な組", n], ["未評価を含む組", ids.length - n], ["完全一致率", pct(same / n) + "%"],
        ["偶然の一致（重み適用後）", pct(1 - expected) + "%"], ["κ係数", expected ? fmt(1 - loss / expected) : "算出不可"]],
      note: "未評価の組を除外します。分類別の一致率は一致数の2倍を2人の件数の和で割った値です。κの不一致の重みは" +
        ({ equal: "一律1", linear: "分類順の距離に比例", square: "分類順の距離の2乗に比例" })[weighting] + "。偶然の不一致が0ならκは算出できません。",
    };
  }

  function survey(v) {
    const n = integer(v.size, "回答数", 1, 1e8), yes = integer(v.yes, "該当件数", 0, n);
    const conf = level(v), z = { 90: 1.64485362695147, 95: 1.95996398454005, 99: 2.5758293035489 }[conf];
    const error = value(v.margin, "許容誤差", 0.1, 25);
    const rate = value(v.rate || "100", "見込み回収率", 0.1, 100) / 100;
    const population = v.population ? integer(v.population, "母集団の人数", n, 1e9) : null;
    const p = yes / n, q = z * z / n, center = (p + q / 2) / (1 + q);
    const half = z * Math.sqrt((p * (1 - p) + q / 4) / n) / (1 + q);
    function plan(margin) {
      const base = z ** 2 * 0.25 / (margin / 100) ** 2;
      const need = Math.ceil(population ? population * base / (population + base - 1) : base);
      const raw = need / rate;
      const send = Math.ceil(raw - 2 * raw * Number.EPSILON);
      return [margin, need, Math.max(0, need - n), send, population && send > population ? "回収率を再検討" : "―"];
    }
    const scenarios = [...new Set([1, 2, 3, 5, 10, error])].sort((a, b) => a - b);
    return {
      title: "回答割合と次回の配布計画",
      metrics: [["該当率", pct(p) + "%"], [conf + "%信頼区間", pct(center - half) + " 〜 " + pct(center + half) + "%"],
        ["目標有効回答", plan(error)[1] + "件"], ["配布数の目安", plan(error)[3] + "件"]],
      tables: [table("許容誤差ごとの規模", ["±ポイント", "必要回答数", "現状の不足", "ゼロからの配布数", "注意"], scenarios.map(plan))],
      note: "現在の区間は独立な二項試行を仮定したWilson法で、有限母集団の補正なし。計画は比率50%の正規近似" +
        (population ? "に単純無作為・非復元抽出の有限母集団補正を適用" : "") + "。回収率は予測です。回答者の偏りや無回答による誤差は含みません。",
    };
  }

  // 引用符内のカンマ・改行・二重引用符を保持し、不完全な行を黙って補わない。
  function grid(raw, label, delimiter) {
    const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    if (!text || text.length > 60000) throw new Error(label + "は見出しとデータを6万文字までで入力してください。");
    const sep = delimiter === "tsv" || (delimiter === "auto" && text.split("\n", 1)[0].includes("\t")) ? "\t" : ",";
    const all = [];
    let field = "", row = [], quoted = false, ended = false;
    for (let i = 0; i <= text.length; i++) {
      const ch = text[i] ?? "\n";
      if (quoted) {
        if (ch !== '"') field += ch;
        else if (text[i + 1] === '"') { field += ch; i++; }
        else { quoted = false; ended = true; }
      } else if (ch === sep || ch === "\n") {
        row.push(field);
        field = "";
        ended = false;
        if (ch === "\n") {
          if (row.length > 40 || (all.length && row.length !== all[0].length)) {
            throw new Error(label + "の" + (all.length + 1) + "件目の列数を確認してください。上限40列です。");
          }
          all.push(row);
          row = [];
        }
      } else if (ended || (ch === '"' && field)) throw new Error(label + "の引用符はセル全体を囲んでください。");
      else if (ch === '"') quoted = true;
      else field += ch;
    }
    if (quoted) throw new Error(label + "の引用符を閉じてください。");
    if (all.length < 2 || all.length > 1001 || all[0].length < 2) throw new Error(label + "は2列以上、見出しと1〜1000件のデータにしてください。");
    const headers = unique(all.shift().map(x => x.trim()), label + "の見出し");
    if (headers.some(x => x.length > 60)) throw new Error("見出しは60文字以内です。");
    if (headers.length * all.length > 12000) throw new Error("1表のデータは12,000セル以内に分けてください。");
    return { headers, data: all };
  }
  const delimiter = select("format", "区切り文字", [["auto", "見出しで自動判定"], ["csv", "カンマ"], ["tsv", "タブ"]]);
  const fileField = (key, label, hint) => area(key, label, hint, { rows: 6, preserveWhitespace: true, maxLength: 60000 });
  function join(v) {
    const format = check(v.format || "auto", ["auto", "csv", "tsv"]);
    const keep = check(v.keep || "left", ["left", "inner", "both"]);
    const norm = check(v.norm || "raw", ["raw", "fold"]);
    const key = s => {
      if (!s.trim() || s.length > 120) throw new Error("結合キーの空欄や120文字を超える値を確認してください。");
      return norm === "fold" ? s.trim().normalize("NFKC").toLowerCase() : s;
    };
    const a = grid(v.left, "元表", format), b = grid(v.right, "参照表", format);
    const ai = a.headers.indexOf(v.keyA), bi = b.headers.indexOf(v.keyB);
    if (ai < 0 || bi < 0) throw new Error("結合キーの列名が見出しにありません。");
    const ref = new Map();
    for (const r of b.data) {
      const k = key(r[bi]);
      if (ref.has(k)) throw new Error("参照表のキーが重複しています。「" + r[bi] + "」を先に整理してください。");
      ref.set(k, r);
    }
    const result = [], missing = [], used = new Set();
    let matched = 0;
    const headers = [...a.headers.map(x => "元_" + x), ...b.headers.map(x => "参照_" + x)];
    let chars = 0;
    function append(left, right) {
      chars += left.join("").length + right.join("").length;
      if (chars > 500000 || (result.length + 1) * headers.length > 24000) throw new Error("結合結果が大きすぎます。元表を分割してください。");
      result.push([...left, ...right]);
    }
    a.data.forEach((r, i) => {
      const id = key(r[ai]), found = ref.get(id);
      if (!found) {
        missing.push(["元表", i + 1, r[ai]]);
        if (keep !== "inner") append(r, b.headers.map(() => ""));
        return;
      }
      used.add(id);
      matched++;
      append(r, found);
    });
    b.data.forEach((r, i) => {
      if (used.has(key(r[bi]))) return;
      missing.push(["参照表", i + 1, r[bi]]);
      if (keep === "both") append(a.headers.map(() => ""), r);
    });
    const tables = [table("列を結合した表", headers, result)];
    if (missing.length) tables.push(table("対応しないキー", ["表", "データ順", "キー"], missing));
    return {
      title: "キー列で2表を照合した結果", tables,
      metrics: [["一致した元表の行", matched], ["元表のみ", a.data.length - matched], ["未使用の参照行", b.data.length - used.size]],
      note: "元表の順を保ち、両方のキーを残しています。先頭の0は区別します。表計算ソフトで読み込むときはID列を文字列にしてください。",
    };
  }

  function reshape(v) {
    const { headers, data } = grid(v.sheet, "データ", check(v.format || "auto", ["auto", "csv", "tsv"]));
    const wide = check(v.to, ["long", "wide"]) === "wide";
    const missing = check(v.missing || "keep", ["keep", "drop"]);
    const output = [];
    let labels, blanks = 0;
    const ids = new Map();
    if (data.some(([id]) => !id || id.trim() !== id || id.length > 120)) {
      throw new Error("IDは前後に空白を付けず、1〜120文字で入力してください。");
    }
    if (wide) {
      if (headers.length !== 3) throw new Error("縦持ちデータはID・項目名・値の3列です。");
      const items = new Set();
      for (const [id, key, val] of data) {
        if (!key.trim() || key.length > 60 || key.trim() !== key) throw new Error("ID、項目名の空白や長さを確認してください。");
        if (!ids.has(id)) ids.set(id, new Map());
        if (ids.get(id).has(key)) throw new Error("ID「" + id + "」と項目「" + key + "」の組が重複しています。");
        ids.get(id).set(key, val);
        items.add(key);
      }
      if (items.size > 39 || ids.size * (items.size + 1) > 12000) throw new Error("項目を39個以内、出力を12,000セル以内にしてください。");
      labels = unique([headers[0], ...items], "出力見出し");
      for (const [id, row] of ids) output.push([id, ...Array.from(items, key => {
        if (!row.get(key)) blanks++;
        return row.get(key) ?? "";
      })]);
    } else {
      unique(data.map(row => row[0]), "ID");
      labels = unique([headers[0], v.variable || "項目", v.measure || "値"], "出力見出し");
      if (labels.some(x => x.length > 60)) throw new Error("出力見出しは60文字以内です。");
      for (const [id, ...values] of data) {
        values.forEach((val, i) => {
          if (!val) {
            blanks++;
            if (missing === "drop") return;
          }
          output.push([id, headers[i + 1], val]);
        });
      }
      if (output.length > 3000) throw new Error("縦持ちの出力は3,000行までです。項目を分けてください。");
    }
    return {
      title: wide ? "IDごとに1行の横持ち表" : "1観測につき1行の縦持ち表",
      metrics: [["入力行", data.length], ["出力行", output.length], ["出力列", labels.length], ["空の観測値", blanks]],
      tables: [table("変換結果", labels, output)],
      note: wide ? "IDと項目名は最初に登場した順です。観測のない組も空欄で示します。" : "見出しの順に展開します。数値の0は空欄と区別します。元の表は作業ファイルに保存できます。",
    };
  }

  const tools = [
    {
      id: "data-join", title: "キー列で2つの表を結合", action: "照合して列を追加",
      description: "調査結果と属性表などをIDで結合し、対応しなかった行を両側から探します。",
      keywords: "CSV 突合 マージ Excel VLOOKUP 照合 参照表 名簿 データ分析",
      fields: [
        fileField("left", "元表", "1行目は見出し。CSVかタブ区切り。元表のIDは繰り返し可。"),
        input("keyA", "元表のキー列名"),
        fileField("right", "参照表", "同じキーにつき1行。両表とも1,000行、40列、12,000セルまで。"),
        input("keyB", "参照表のキー列名"),
      ],
      advanced: [
        select("keep", "残す行", [["left", "元表の全行"], ["inner", "一致した行のみ"], ["both", "両方の全行"]]),
        select("norm", "キーの照合方法", [["raw", "完全一致"], ["fold", "前後の空白・文字幅・大文字小文字をそろえる"]]), delimiter,
      ],
      example: { left: "ID,回,秒\nA01,1,15\nA01,2,13\nB02,1,12\nC03,1,19", keyA: "ID",
        right: "番号,条件\nA01,静音\nB02,雑音\nD04,静音", keyB: "番号", keep: "left", norm: "raw", format: "auto" },
      run: join,
    },
    {
      id: "reshape", title: "縦持ち・横持ちデータの変換", action: "表の形を変換",
      description: "繰り返し測ったデータを、統計用の1観測1行と比較用の1人1行の間で変換します。",
      keywords: "ピボット unpivot tidy wide long CSV 整形",
      fields: [
        select("to", "変換方向", [["long", "横持ち → 縦持ち"], ["wide", "縦持ち → 横持ち"]]),
        fileField("sheet", "見出し付きの表", "横持ちは先頭列がID、以降は測定項目。縦持ちはID、項目、値の3列。最大1,000行・40列。"),
      ],
      advanced: [delimiter, input("variable", "縦持ち出力の項目列名"), input("measure", "縦持ち出力の値列名"),
        select("missing", "縦持ちにするときの空欄", [["keep", "空欄の行も残す"], ["drop", "空欄は省く"]])],
      example: { to: "long", sheet: "ID,初回,2回目,3回目\nA,35,30,29\nB,42,,39\nC,25,24,22",
        format: "auto", variable: "測定回", measure: "時間（秒）", missing: "keep" },
      run: reshape,
    },
    {
      id: "mean-test", title: "2群の平均差と信頼区間", action: "平均差と両側検定を計算",
      description: "同じ人の前後比較と独立な2群を区別し、平均差の幅、t値、自由度、p値を求めます。",
      keywords: "統計 推測 Welch t検定 対応のある 前後 データ分析",
      fields: [
        select("mode", "比較方法", [["paired", "対応あり（同じ対象の前後）"], ["welch", "独立した2群（Welch）"]]),
        area("sample", "A、B の2列", "見出しなしで1行に2値。前後比較では行ごとに同じ人のデータを並べます。欠測は - 。最大1,000行。", { rows: 7, maxLength: 45000, preserveWhitespace: true }),
      ],
      advanced: [confidence, num("target", "帰無仮説での差 B−A", -1e10, 1e10, { initial: "0" })],
      example: { mode: "paired", sample: "43,50\n56,60\n49,48\n61,70\n55,59\n51,53\n50,-", confidence: "95", target: "0" },
      run: averages,
    },
    {
      id: "independence", title: "分割表の独立性検定", action: "独立性と残差を調べる",
      description: "観測度数から期待度数と調整済み残差を求め、2×2表ではFisherの正確確率も調べます。",
      keywords: "カイ二乗検定 χ2 連関表 クラメール 残差分析",
      fields: [input("columns", "列名（カンマ区切り）"),
        area("counts", "行名、各列の観測度数", "例　午前,32,16　1人につき1回答。合計を含めず、2〜15行・2〜15列の度数を入力します。")],
      advanced: [num("cutoff", "調整済み残差の注目ライン（絶対値）", 0, 12, { initial: "1.96" })],
      example: { columns: "参加,不参加", counts: "午前,32,16\n午後,18,27", cutoff: "1.96" },
      run: independence,
    },
    {
      id: "rater-kappa", title: "2人の分類の一致度と再確認", action: "一致度と協議リストを作成",
      description: "自由記述などを2人が分類した結果からκ係数を求め、判定が分かれた資料を抽出します。",
      keywords: "コーエン Cohen kappa 重み付き 採点者間 信頼性 質的研究",
      fields: [input("labels", "分類名（カンマ区切り）", { hint: "2〜15分類。重みを使う場合は低い順に並べます。" }),
        area("pairs", "資料ID、評価者A、評価者B", "例　S01,低,中　未評価は - 。1資料1行、1,000件まで。", { rows: 6, maxLength: 45000 })],
      advanced: [select("weights", "不一致の扱い", [["equal", "分類の違いはすべて同じ"], ["linear", "順序の距離に比例"], ["square", "距離の2乗に比例"]])],
      example: { labels: "低,中,高", pairs: "S01,低,低\nS02,低,中\nS03,中,中\nS04,高,中\nS05,高,高\nS06,中,-", weights: "linear" },
      run: agreement,
    },
    {
      id: "survey-size", title: "回答割合の区間と必要な調査人数", action: "信頼区間と必要人数を計算",
      description: "賛成率などの推定幅を求め、許容誤差と見込み回収率から次の調査の配布数を見積もります。",
      keywords: "アンケート サンプルサイズ 母比率 標本数 Wilson",
      fields: [num("size", "現在の有効回答数", 1, 1e8, { step: 1 }), num("yes", "そのうち該当する件数", 0, 1e8, { step: 1 }),
        num("margin", "次回の許容誤差（±ポイント）", 0.1, 25)],
      advanced: [confidence, num("rate", "見込み回収率（%）", 0.1, 100, { initial: "100" }),
        num("population", "計画時の母集団人数", 1, 1e9, { step: 1, hint: "人数が分からないときは空欄。" })],
      example: { size: "120", yes: "84", margin: "5", confidence: "95", rate: "60", population: "1800" },
      run: survey,
    },
  ];
  Object.defineProperty(tools, "probability", { value: { betaTail, tProbability, chiProbability } });
  if (node) module.exports = tools;
  else window.manabi.research = tools;
})();
