(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, rows, table, value } = node ? require("./common.js") : window.manabi.common;
  const { betaTail, tProbability, chiProbability } = (node ? require("./research.js") : window.manabi.research).probability;
  const { factor } = node ? require("./models.js") : window.manabi.models;
  const tools = [];
  const dash = "―";
  const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const sq = x => x * x;
  const sum = a => a.reduce((s, x) => s + x, 0);
  const dot = (x, y) => sum(x.map((v, i) => v * y[i]));
  const mean = x => x[0] + sum(x.map(v => v - x[0])) / x.length;
  const distinct = a => [...new Set(a)];
  function describe(values) {
    const n = values.length, avg = mean(values);
    const ss = sum(values.map(x => sq(x - avg)));
    return { n, avg, ss, variance: n > 1 ? ss / (n - 1) : 0 };
  }
  function fmt(x, digits = 10) {
    if (!Number.isFinite(x)) throw new Error("数値が計算できる範囲を超えました。単位を調整してください。");
    return Number(x.toPrecision(digits)) || 0;
  }
  const pct = x => fmt(x * 100, 5) + "%";
  const pText = p => p === null ? dash : p < 1e-12 ? "1e-12未満" : fmt(p, 6);
  const pretty = x => x === null ? dash : typeof x === "number" ? fmt(x) : x;
  const sheet = (title, headers, data) => table(title, headers, data.map(r => r.map(pretty)));
  const integer = (key, label, min, max, initial, hint = "") => num(key, label, min, max, { initial: String(initial), step: 1, hint });
  const observations = (hint, count = 9) => area("data", "観測データ", hint, { rows: count, maxLength: 60000 });
  const confidence = select("confidence", "信頼水準", [["95", "95%"], ["90", "90%"], ["99", "99%"]]);
  const critical = { "90": 1.6448536269514722, "95": 1.959963984540054, "99": 2.5758293035489004 };
  function register(spec, calculate) {
    const fields = [...spec.fields, ...spec.advanced];
    function run(raw) {
      const v = {};
      for (const f of fields) {
        let x = raw[f.key];
        if (x === undefined || x === "") {
          if (spec.fields.includes(f)) throw new Error(f.label + "を入力してください。");
          x = f.initial ?? f.options?.[0][0] ?? "";
        }
        if (f.type === "number") {
          v[f.key] = value(x, f.label, f.min, f.max, f.step === 1);
        } else {
          if (typeof x !== "string" || x.length > (f.maxLength ?? 10000)) throw new Error(f.label + "の文字数を確認してください。");
          if (f.options && !f.options.some(([id]) => x === id)) throw new Error(f.label + "の選択肢を確認してください。");
          v[f.key] = x;
        }
      }
      if (v.confidence) {
        v.alpha = (100 - Number(v.confidence)) / 100;
        v.z = critical[v.confidence];
      }
      return calculate(v);
    }
    tools.push({ ...spec, run });
  }

  function parse(raw, limit, widths, label = "観測データ") {
    let width;
    return rows(raw, label, limit).map((line, i) => {
      const cells = line.split(line.includes("\t") ? "\t" : /[,，、]/).map(s => s.trim());
      width ??= cells.length;
      if (width !== cells.length || widths && !widths.includes(width)) {
        throw new Error(label + "の" + (i + 1) + "行目の列数を確認してください。全行の列数をそろえます。");
      }
      if (cells.includes("")) throw new Error(label + "の" + (i + 1) + "行目に空欄があります。");
      return cells;
    });
  }
  function name(s) {
    if (!s || s.length > 24 || /[\p{Cc}\p{Cf}]/u.test(s)) throw new Error("見出し・名称には1〜24文字を使ってください。");
    return s;
  }
  function number(s, label) {
    const n = value(s, label, -1e7, 1e7);
    if (n && Math.abs(n) < 1e-8) throw new Error(label + "が小さすぎます。単位を変えてください。");
    return n;
  }
  function verifyNames(names) {
    names.forEach(name);
    if (distinct(names).length !== names.length) throw new Error("列の見出しに重複があります。");
  }
  const count = (s, label) => value(s, label, 1, 100000, true);
  const binary = (s, label) => value(s, label, 0, 1, true);
  const fTail = (f, d1, d2) => betaTail(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
  function tCritical(df, alpha) {
    let a = 0, b = 1;
    while (tProbability(b, df) > alpha && b < 1e6) b *= 2;
    for (let i = 0; i < 55; i++) {
      const mid = (a + b) / 2;
      if (tProbability(mid, df) > alpha) a = mid;
      else b = mid;
    }
    return b;
  }
  function adjustHolm(tests) {
    let prev = 0;
    tests.slice().sort((a, b) => a.p - b.p).forEach((test, i) => {
      prev = Math.max(prev, Math.min(1, (tests.length - i) * test.p));
      test.adjusted = prev;
    });
  }

  // 同時刻のイベントは打ち切りより先に計上する。S(t) は右連続。
  function survivalGroup(label, data, z, horizon) {
    const byTime = new Map();
    let risk = 0, events = 0;
    for (const [time, event, n] of data) {
      risk += n;
      const bin = byTime.get(time) || [0, 0];
      bin[event] += n;
      byTime.set(time, bin);
    }
    const size = risk, path = [];
    let s = 1, variance = 0, median = null, rmst = 0, start = 0;
    for (const t of [...byTime.keys()].sort((a, b) => a - b)) {
      const [c, d] = byTime.get(t);
      rmst += (Math.min(t, horizon) - start) * s;
      start = Math.min(t, horizon);
      s *= (risk - d) / risk;
      if (d && risk > d) variance += d / (risk * (risk - d));
      // 真の積がちょうど1/2のときに丸めだけで中央値が次の時刻にずれるのを防ぐ。
      if (s <= 0.5 + (path.length + 1) * Number.EPSILON && median === null) median = t;
      let low = null, high = null;
      if (s > 0 && s < 1) {
        const delta = z * Math.sqrt(variance) / Math.abs(Math.log(s));
        low = Math.exp(Math.log(s) * Math.exp(delta));
        high = Math.exp(Math.log(s) * Math.exp(-delta));
      }
      path.push({ t, risk, d, c, s, low, high });
      events += d;
      risk -= c + d;
    }
    return { label, size, events, median, rmst, path };
  }
  function logrank(groups, times, weighted) {
    const risk = groups.map(g => g.size);
    const entries = groups.map(g => new Map(g.path.map(row => [row.t, row])));
    let score = 0, variance = 0;
    const detail = [];
    for (const t of times) {
      const at = entries.map(m => m.get(t) || { d: 0, c: 0 });
      const n = sum(risk), d = at[0].d + at[1].d;
      const expected = d * risk[0] / n;
      const v = n < 2 ? 0 : risk[0] * risk[1] * d * (n - d) / (n * n * (n - 1));
      const weight = weighted ? n : 1;
      if (d) {
        score += weight * (at[0].d - expected);
        variance += weight * weight * v;
        detail.push([t, ...risk, at[0].d, at[1].d, expected, weight, v]);
      }
      at.forEach((item, j) => { risk[j] -= item.d + item.c; });
    }
    const chi = variance > 0 ? sq(score) / variance : null;
    return { score, variance, chi, p: chi === null ? null : chiProbability(chi, 1), detail };
  }

  register({
    id: "survival-curve", title: "生存時間解析とログランク検定",
    description: "試験終了まで故障しなかった機器も含めて残存率を推定し、2条件の寿命を同じ観測期間で比較します。",
    keywords: "Kaplan-Meier カプランマイヤー 生存曲線 打ち切り 故障 安全性試験 RMST",
    action: "生存曲線と群間差を求める",
    fields: [observations("見出しなしで 群名,時間,事象（発生1・右打ち切り0）。同じ状況の件数を4列目に指定できます。1〜2群、合計400行まで。")],
    advanced: [confidence, input("horizon", "平均を求める期限 τ", { hint: "空欄なら全群を追跡できる最終時刻。検定には全期間を使います。" }),
      select("method", "群間比較", [["logrank", "ログランク検定"], ["wilcoxon", "一般化Wilcoxon検定（リスク集合で重み付け）"]])],
    example: { data: "標準,2,1\n標準,4,1\n標準,4,0\n標準,5,1\n標準,6,1\n標準,7,0\n標準,8,1\n標準,10,0\n改良,3,0\n改良,5,1\n改良,6,0\n改良,8,1\n改良,9,1\n改良,9,0\n改良,10,0\n改良,12,1", confidence: "95", horizon: "", method: "logrank" },
  }, v => {
    const samples = new Map();
    const times = [];
    for (const [label, raw, event, freq = "1"] of parse(v.data, 400, [3, 4])) {
      const t = value(raw, "時間", 0, 1e8);
      if (!samples.has(label)) samples.set(name(label), []);
      samples.get(label).push([t, binary(event, "事象"), count(freq, "件数")]);
      times.push(t);
    }
    if (samples.size > 2) throw new Error("比較する群は2群までです。");
    const last = Math.min(...[...samples.values()].map(data => Math.max(...data.map(row => row[0]))));
    if (!last) throw new Error("各群に正の観測時間が必要です。");
    const horizon = v.horizon.trim() ? value(v.horizon, "期限", 0, last) : last;
    const groups = [...samples].map(([label, data]) => survivalGroup(label, data, v.z, horizon));
    const unique = distinct(times).sort((a, b) => a - b);
    const test = groups.length === 2 ? logrank(groups, unique, v.method === "wilcoxon") : null;
    const tables = [
      sheet("観測期間と制限平均生存時間", ["群", "件数", "発生", "打ち切り", "中央値", "期限 τ", "制限平均"],
        groups.map(g => [g.label, g.size, g.events, g.size - g.events, g.median ?? "未到達", horizon, g.rmst])),
      sheet("Kaplan–Meier推定と各時点の" + v.confidence + "%信頼区間", ["群", "時間", "直前の件数", "発生", "打ち切り", "生存率", "下限", "上限"],
        groups.flatMap(g => g.path.map(p => [g.label, p.t, p.risk, p.d, p.c, p.s, p.low, p.high]))),
    ];
    const metrics = [["対象数", sum(groups.map(g => g.size))], ["発生数", sum(groups.map(g => g.events))], ["共通の期限", horizon]];
    let text = groups[0].label + "の制限平均生存時間は" + fmt(groups[0].rmst, 6) + "です。";
    if (test) {
      const title = v.method === "logrank" ? "ログランク検定" : "一般化Wilcoxon検定";
      const diff = groups[1].rmst - groups[0].rmst;
      text = "期限までの制限平均の差（" + groups[1].label + " − " + groups[0].label + "）は" + fmt(diff, 6) + "です。";
      if (test.p === null) text += "比較に使える発生時点がなく、検定はできません。";
      metrics.push(["全期間のp値", pText(test.p)]);
      tables.push(sheet(title, ["重み付き観測−期待", "分散", "χ²（自由度1）", "p値"], [[test.score, test.variance, test.chi, pText(test.p)]]),
        sheet("発生時点の内訳（群は入力順）", ["時間", "群1直前", "群2直前", "群1発生", "群2発生", "群1期待数", "重み", "重み付け前の分散"], test.detail.length ? test.detail : [[dash, dash, dash, dash, dash, dash, dash, dash]]));
    }
    return { title: "右打ち切りを含む生存時間", metrics, text, exhibit: { groups, times: unique, horizon, confidence: v.confidence }, tables,
      note: "打ち切りと発生までの時間が独立で、全て時間0から観測したと仮定します。同時刻は発生を先に数えます。区間はGreenwood分散を使った対数対数変換で、生存率0と1では省略します。少数の発生では検定の近似が粗くなります。" };
  });

  function omnibus(groups, welch) {
    const all = describe(groups.flatMap(g => g.data));
    const df1 = groups.length - 1, dfError = all.n - groups.length;
    const error = sum(groups.map(g => g.ss)), residual = error / dfError;
    const between = sum(groups.map(g => g.n * sq(g.avg - all.avg)));
    if (!residual) throw new Error("全ての群内で測定値が一定のため、誤差分散が求まりません。");
    let f = between / (df1 * residual), df2 = dfError;
    if (welch) {
      if (groups.some(g => !g.ss)) throw new Error("Welch法には各群内で異なる測定値が必要です。");
      const w = groups.map(g => g.n / g.variance), weight = sum(w);
      const center = dot(w, groups.map(g => g.avg)) / weight;
      const term = sum(groups.map((g, i) => sq(1 - w[i] / weight) / (g.n - 1))) / (sq(groups.length) - 1);
      f = dot(w, groups.map(g => sq(g.avg - center))) / (df1 * (1 + 2 * (df1 - 1) * term));
      df2 = 1 / (3 * term);
    }
    return { f, df1, df2, p: fTail(f, df1, df2), eta: between / (between + error), between, residual, error, dfError };
  }
  function comparisons(groups, test, welch, alpha) {
    const pairs = [], size = groups.length * (groups.length - 1) / 2;
    for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) {
      const va = a.variance / a.n, vb = b.variance / b.n;
      const se = Math.sqrt(welch ? va + vb : test.residual * (1 / a.n + 1 / b.n));
      const df = welch ? sq(va + vb) / (sq(va) / (a.n - 1) + sq(vb) / (b.n - 1)) : test.dfError;
      const effect = a.avg - b.avg, t = effect / se, half = tCritical(df, alpha / size) * se;
      pairs.push({ a: a.label, b: b.label, effect, low: effect - half, high: effect + half, se, df, t, p: tProbability(t, df) });
    }
    adjustHolm(pairs);
    return pairs;
  }
  register({
    id: "group-anova", title: "一元配置分散分析と多重比較",
    description: "3群以上の測定値のばらつきと平均を比べ、どの組の差が大きいかを多重性を考慮して確認します。",
    keywords: "ANOVA Welch ウェルチ Holm ボンフェローニ 効果量 群間比較",
    action: "群間差と全ての対比較を計算",
    fields: [observations("見出しなしで 群名,測定値。3〜10群、各2件以上、合計400行まで。同じ試料の反復測定は対象外です。")],
    advanced: [select("method", "分散の仮定", [["welch", "群ごとに異なる分散（Welch法）"], ["pooled", "全群に共通の分散（通常のF検定）"]]), confidence],
    example: { data: "樹脂A,23\n樹脂A,25\n樹脂A,26\n樹脂A,21\n樹脂A,24\n樹脂B,30\n樹脂B,31\n樹脂B,29\n樹脂B,35\n樹脂B,32\n樹脂B,31\n樹脂C,26\n樹脂C,25\n樹脂C,28\n樹脂C,27\n樹脂C,29\n樹脂D,24\n樹脂D,32\n樹脂D,34\n樹脂D,26\n樹脂D,28", method: "welch", confidence: "95" },
  }, v => {
    const sets = new Map();
    for (const [label, x] of parse(v.data, 400, [2])) {
      if (!sets.has(label)) sets.set(name(label), []);
      sets.get(label).push(number(x, "測定値"));
    }
    if (sets.size < 3 || sets.size > 10) throw new Error("分散分析には3〜10群を指定してください。");
    const groups = [...sets].map(([label, data]) => {
      const g = describe(data);
      if (g.n < 2) throw new Error(label + "には2件以上の測定が必要です。");
      const half = tCritical(g.n - 1, v.alpha) * Math.sqrt(g.variance / g.n);
      return { ...g, label, data, low: g.avg - half, high: g.avg + half };
    });
    const welch = v.method === "welch", test = omnibus(groups, welch);
    const pairs = comparisons(groups, test, welch, v.alpha);
    return {
      title: (welch ? "Welch法の" : "等分散を仮定した") + "一元配置分散分析",
      metrics: [["F値", fmt(test.f, 6)], ["全体のp値", pText(test.p)], ["標本のη²", fmt(test.eta, 6)],
        ["Holm補正後に有意", pairs.filter(p => p.adjusted <= v.alpha).length + " / " + pairs.length + "組"]],
      text: "平均差は左の群から右の群を引いた値です。両側p値はHolm法、同時信頼区間はBonferroni法で補正するため、判断が異なる場合があります。",
      exhibit: { groups, pairs, test, confidence: v.confidence },
      tables: [
        sheet("全体の検定", ["F値", "分子自由度", "分母自由度", "p値", "記述的η²"], [[test.f, test.df1, test.df2, pText(test.p), test.eta]]),
        sheet("各群の平均と個別の" + v.confidence + "%信頼区間", ["群", "件数", "平均", "標本標準偏差", "下限", "上限"], groups.map(g => [g.label, g.n, g.avg, Math.sqrt(g.variance), g.low, g.high])),
        sheet("全対比較と" + v.confidence + "%同時信頼区間", ["左", "右", "平均差", "標準誤差", "自由度", "t値", "未調整p", "Holm補正p", "下限", "上限"], pairs.map(p =>
          [p.a, p.b, p.effect, p.se, p.df, p.t, pText(p.p), pText(p.adjusted), p.low, p.high])),
      ],
      note: "群間・群内で独立した観測と各群の正規性を仮定します。各対には" + (welch ? "Welchのt検定" : "全群の残差分散を共用するt検定") +
        "を使います。η²は群間平方和／全平方和で、分散の仮定にかかわらず同じ記述量です。",
    };
  });

  // 同点は一括で分類を変更。ROC は台形、平均適合率は再現率の増分で積分。
  register({
    id: "roc-threshold", title: "ROC・適合率再現率曲線と判定しきい値",
    description: "検査スコアから見逃しと誤検出の費用を比べ、感度の下限を満たす判定条件を探します。",
    keywords: "二値分類 PR曲線 ROC AUC AP 適合率 再現率 F1 損失最小化",
    action: "曲線としきい値別の損失を計算",
    fields: [observations("見出しなしで スコア,正解（対象1・対象外0）。同じ結果の件数を3列目に指定できます。500行まで。")],
    advanced: [
      select("direction", "対象とする向き", [["high", "しきい値以上"], ["low", "しきい値以下"]]),
      num("miss", "見逃し1件の損失", 0, 1e6, { initial: "4" }),
      num("falseAlarm", "誤検出1件の損失", 0, 1e6, { initial: "1" }),
      num("minimum", "必要な感度（%）", 0, 100, { initial: "0" }),
    ],
    example: { data: "0.91,1\n0.86,1\n0.78,0\n0.77,1\n0.74,1\n0.69,1\n0.69,0\n0.58,0\n0.55,1\n0.49,0\n0.43,0\n0.35,1\n0.32,0\n0.30,0\n0.24,0\n0.19,0\n0.11,0", direction: "high", miss: "3", falseAlarm: "1", minimum: "70" },
  }, v => {
    if (!v.miss && !v.falseAlarm) throw new Error("少なくとも一方の損失を正にしてください。");
    const bins = new Map(), total = [0, 0], sign = v.direction === "high" ? 1 : -1;
    for (const [score, label, freq = "1"] of parse(v.data, 500, [2, 3])) {
      const x = number(score, "スコア"), y = binary(label, "正解"), n = count(freq, "件数");
      if (!bins.has(x)) bins.set(x, [0, 0]);
      bins.get(x)[y] += n;
      total[y] += n;
    }
    const [neg, pos] = total;
    if (!pos || !neg) throw new Error("正解0と1が両方必要です。");
    let tp = 0, fp = 0, auc = 0, ap = 0, best = -1;
    const points = [];
    for (const threshold of [null, ...[...bins.keys()].sort((a, b) => sign * (b - a))]) {
      const [addFP, addTP] = bins.get(threshold) || [0, 0];
      fp += addFP;
      tp += addTP;
      const tn = neg - fp, fn = pos - tp, recall = tp / pos, fpr = fp / neg;
      const precision = tp + fp ? tp / (tp + fp) : null;
      const loss = v.miss * fn + v.falseAlarm * fp;
      const allowed = tp * 100 >= v.minimum * pos;
      const f1 = 2 * tp / (2 * tp + fp + fn);
      auc += (2 * tp - addTP) * addFP / (2 * pos * neg);
      if (precision !== null) ap += addTP / pos * precision;
      if (allowed && (best < 0 || loss < points[best].loss - 1e-14 * Math.max(loss, points[best].loss))) best = points.length;
      const rule = threshold === null ? "全て対象外" : (sign === 1 ? "≥ " : "≤ ") + threshold;
      points.push({ rule, tp, fp, tn, fn, recall, fpr, precision, f1, loss, allowed });
    }
    const chosen = points[best], baseline = pos / (pos + neg);
    return {
      title: "検証用スコアから選んだ判定条件",
      metrics: [["ROC AUC", fmt(auc, 6)], ["平均適合率 AP", fmt(ap, 6)], ["推奨条件", chosen.rule], ["最小総損失", fmt(chosen.loss, 8)]],
      text: "感度" + v.minimum + "%以上で総損失が最も小さくなる条件です。見逃し" + chosen.fn + "件、誤検出" + chosen.fp + "件。同じ損失なら対象と判定する件数が少ない条件を選びます。",
      exhibit: { points, best, baseline, auc, ap },
      tables: [
        sheet("選択した条件", ["条件", "対象の割合", "感度", "特異度", "適合率", "総損失", "1件あたり"], [[chosen.rule, baseline, chosen.recall, 1 - chosen.fpr, chosen.precision, chosen.loss, chosen.loss / (pos + neg)]]),
        sheet("しきい値別の集計", ["条件", "真陽性", "偽陽性", "真陰性", "偽陰性", "感度・再現率", "偽陽性率", "適合率", "F1", "総損失", "感度条件", "選択"], points.map((p, i) =>
          [p.rule, p.tp, p.fp, p.tn, p.fn, p.recall, p.fpr, p.precision, p.f1, p.loss, p.allowed ? "可" : "未達", best === i ? "○" : ""])),
      ],
      note: "同じスコアはまとめて判定します。対象判定が0件のとき適合率は未定義です。損失は入力した集団での合計です。しきい値の選択と性能の最終確認には異なるデータを使ってください。",
    };
  });

  const logistic = x => x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
  const logProb = x => Math.min(0, x) - Math.log1p(Math.exp(-Math.abs(x)));
  const likelihood = (eta, row) => row.y * logProb(eta) + (row.n - row.y) * logProb(-eta);

  function logisticFit(data, proportion) {
    const p = data[0].x.length;
    let b = seq(p, i => i ? 0 : Math.log(proportion / (1 - proportion)));
    function state(coeff) {
      const score = Array(p).fill(0), info = seq(p, () => Array(p).fill(0));
      let ll = 0;
      for (const row of data) {
        const eta = dot(row.x, coeff), prob = logistic(eta);
        ll += likelihood(eta, row);
        const weight = row.n * prob * logistic(-eta);
        for (let i = 0; i < p; i++) {
          score[i] += row.x[i] * (row.y - row.n * prob);
          for (let j = 0; j < p; j++) info[i][j] += weight * row.x[i] * row.x[j];
        }
      }
      return { score, info, ll };
    }
    let current = state(b);
    const trace = [current.ll];
    for (let k = 0; k <= 60; k++) {
      const solve = factor(current.info);
      if (!solve) throw new Error("説明変数の重複や強い相関、結果の完全分離を確認してください。");
      const delta = solve(current.score);
      // 分離が起きると勾配だけは小さくなる。更新幅と情報行列の両方を確認する。
      if (delta.every(d => Math.abs(d) < 1e-10)) {
        const cov = seq(p, i => solve(seq(p, j => Number(i === j))));
        if (cov.some((row, j) => !Number.isFinite(row[j]) || row[j] <= 0 || row[j] > 1e8)) break;
        return { b, cov, trace };
      }
      if (k === 60) break;
      let accepted = false;
      for (let step = 1; step >= 1 / 4096; step /= 2) {
        const next = b.map((x, j) => x + step * delta[j]);
        const candidate = state(next);
        if (candidate.ll < current.ll - 1e-13 * Math.max(1, Math.abs(current.ll))) continue;
        current = candidate;
        trace.push(current.ll);
        b = next;
        accepted = true;
        break;
      }
      if (!accepted) break;
    }
    throw new Error("安定した推定値に収束しません。完全分離、極端な測定値、標本数を確認してください。");
  }
  function bounds(x, fit, z) {
    const eta = dot(x, fit.b);
    const se = Math.sqrt(Math.max(0, dot(x, fit.cov.map(row => dot(x, row)))));
    return { eta, se, lower: eta - z * se, upper: eta + z * se };
  }
  function predict(x, fit, z) {
    const { eta, lower, upper } = bounds(x, fit, z);
    return { estimate: logistic(eta), low: logistic(lower), high: logistic(upper), eta };
  }
  function exponential(logValue) {
    if (logValue < -700) return "exp(−700)未満";
    if (logValue > 700) return "exp(700)超";
    return Math.exp(logValue);
  }
  register({
    id: "odds-model", title: "二値ロジスティック回帰とオッズ比",
    description: "製造条件など複数の測定値から成功率をモデル化し、他の条件を一定にしたときのオッズ比と推定の不確かさを求めます。",
    keywords: "一般化線形モデル 二項分布 最尤法 ロジット GLM 残差 尤度比",
    action: "係数と成功確率を推定",
    fields: [observations("見出しの後に 成功数,試行数,説明変数1,… の順で400行まで。説明変数は1〜6列。個別の0・1データでは試行数を1にします。")],
    advanced: [confidence, select("unit", "オッズ比を計算する変化量", [["raw", "元の単位で1増加"], ["sd", "1標準偏差増加（試行数で重み付け）"]]),
      area("queries", "推定したい条件", "見出しなしで説明変数だけを入力順に指定。空欄可、30行まで。", { rows: 3 })],
    example: { data: "成功数,試行数,処理温度,時間\n2,20,40,3\n4,20,40,6\n6,20,40,9\n4,20,50,3\n8,20,50,6\n11,20,50,9\n6,20,60,3\n13,20,60,6\n15,20,60,9\n12,20,70,3\n15,20,70,6\n18,20,70,9", confidence: "95", unit: "raw", queries: "55,5\n65,7" },
  }, v => {
    const [head, ...raw] = parse(v.data, 401);
    verifyNames(head);
    const names = head.slice(2), p = names.length + 1;
    if (p < 2 || p > 7 || raw.length <= p) throw new Error("説明変数は1〜6列、観測行数は説明変数の数＋2行以上必要です。");
    const data = raw.map(([success, trials, ...values]) => {
      const n = count(trials, "試行数");
      return { n, y: value(success, "成功数", 0, n, true), raw: values.map((s, i) => number(s, names[i])) };
    });
    const n = sum(data.map(r => r.n)), successes = sum(data.map(r => r.y));
    if (successes === 0 || successes === n) throw new Error("成功と失敗の両方の観測が必要です。");
    const columns = names.map((label, i) => {
      const a = data.map(r => r.raw[i]);
      const center = a[0] + sum(data.map((r, j) => r.n * (a[j] - a[0]))) / n;
      const sd = Math.sqrt(sum(data.map((r, j) => r.n * sq(a[j] - center))) / n);
      if (sd <= Math.abs(center) * 1e-12) throw new Error(label + "の値が一定か変化が小さすぎます。");
      return { label, center, sd, min: Math.min(...a), max: Math.max(...a) };
    });
    const standard = a => [1, ...columns.map((col, j) => (a[j] - col.center) / col.sd)];
    for (const row of data) row.x = standard(row.raw);
    const fit = logisticFit(data, successes / n);
    const coefficients = ["切片", ...names].map((label, i) => {
      const direction = i ? seq(p, j => i === j ? 1 / columns[i - 1].sd : 0) : standard(Array(p - 1).fill(0));
      const { eta, se, lower, upper } = bounds(direction, fit, v.z);
      const amount = i && v.unit === "sd" ? columns[i - 1].sd : 1;
      return [label, eta, se, lower, upper, pText(chiProbability(sq(eta / se), 1)), i ? amount : null,
        ...[eta, lower, upper].map(x => i ? exponential(x * amount) : null)];
    });
    const diagnostics = data.map((r, i) => {
      const { estimate, low, high, eta } = predict(r.x, fit, v.z);
      const obs = r.y / r.n;
      const saturated = (r.y ? r.y * Math.log(obs) : 0) + (r.n > r.y ? (r.n - r.y) * Math.log1p(-obs) : 0);
      const residual = Math.sign(obs - estimate) * Math.sqrt(Math.max(0, 2 * (saturated - likelihood(eta, r))));
      return { id: i + 1, n: r.n, obs, estimate, low, high, residual };
    });
    const deviance = sum(diagnostics.map(d => sq(d.residual)));
    const lr = Math.max(0, 2 * (fit.trace.at(-1) - fit.trace[0]));
    const curves = columns.map((col, i) => seq(81, j => {
      const x = col.min + (col.max - col.min) * j / 80;
      const prediction = predict(seq(p, k => !k ? 1 : k === i + 1 ? (x - col.center) / col.sd : 0), fit, v.z);
      return { x, ...prediction };
    }));
    const tables = [
      sheet("係数とオッズ比の" + v.confidence + "%信頼区間", ["項目", "係数", "標準誤差", "係数下限", "係数上限", "Wald p", "増加量", "オッズ比", "比の下限", "比の上限"], coefficients),
      sheet("切片のみのモデルとの尤度比検定", ["χ²", "自由度", "p値", "残差逸脱度", "残差自由度"], [[lr, p - 1, pText(chiProbability(lr, p - 1)), deviance, data.length - p]]),
      sheet("観測行ごとの診断", ["番号", "試行数", "成功率", "推定確率", "下限", "上限", "逸脱度残差"], diagnostics.map(d => [d.id, d.n, d.obs, d.estimate, d.low, d.high, d.residual])),
      sheet("反復ごとの対数尤度（二項係数を省略）", ["反復数", "対数尤度"], fit.trace.map((ll, i) => [i, ll])),
    ];
    if (v.queries.trim()) {
      const predictions = parse(v.queries, 30, [names.length], "推定条件").map(cells => {
        const a = cells.map((s, j) => number(s, names[j]));
        const { estimate, low, high } = predict(standard(a), fit, v.z);
        const outside = columns.some((c, j) => a[j] < c.min || a[j] > c.max);
        return [...a, estimate, low, high, outside ? "範囲外あり" : "各列の範囲内"];
      });
      tables.splice(1, 0, sheet("指定条件での成功確率", [...names, "推定値", "下限", "上限", "観測範囲"], predictions));
    }
    return {
      title: "二項分布を仮定した最尤推定",
      metrics: [["総試行数", n], ["成功率", pct(successes / n)], ["尤度比検定 p", pText(chiProbability(lr, p - 1))], ["反復数", fit.trace.length - 1]],
      text: "オッズは成功確率を失敗確率で割った値です。各係数は他の説明変数を固定した条件で読みます。信頼区間と両側p値はWald近似です。",
      exhibit: { columns, curves, diagnostics, confidence: v.confidence }, tables,
      note: "試行の独立性と、対数オッズが説明変数の一次式になることを仮定します。観測済みデータへの当てはまりを示します。小標本・過分散・外挿に注意し、個人の評価や実機制御には使用しないでください。",
    };
  });

  function pool(data, tau2) {
    const weights = data.map(r => 1 / (sq(r.se) + tau2));
    const mass = sum(weights), shares = weights.map(w => w / mass);
    const base = data[0].effect;
    const effect = base + dot(shares, data.map(r => r.effect - base));
    const q = dot(weights, data.map(r => sq(r.effect - effect)));
    return { shares, mass, effect, q };
  }
  function metaAnalysis(data, v) {
    const df = data.length - 1;
    const fixed = pool(data, 0), q = fixed.q;
    let tau2 = 0;
    if (v.model === "dl" && q > df) {
      // Σw − Σw²/Σw を重みの対の積で計算し、1研究が大きい場合の桁落ちを避ける。
      let cumulative = 0, cross = 0;
      for (const w of fixed.shares) { cross += w * cumulative; cumulative += w; }
      tau2 = (q - df) / (2 * cross * fixed.mass);
    }
    if (v.model === "pm" && q > df) {
      // Paule–Mandel 法。Q(τ²)=k−1 の非負解を二分探索する。
      let left = 0, right = describe(data.map(r => r.effect)).variance;
      for (let i = 0; i < 90; i++) {
        const middle = (left + right) / 2;
        if (pool(data, middle).q > df) left = middle;
        else right = middle;
      }
      tau2 = (left + right) / 2;
    }
    const model = tau2 ? pool(data, tau2) : fixed;
    const se = 1 / Math.sqrt(model.mass), half = v.z * se;
    const i2 = q > df ? (q - df) / q : 0;
    return { effect: model.effect, low: model.effect - half, high: model.effect + half,
      weights: model.shares, se, tau2, i2, q, p: chiProbability(q, df) };
  }
  register({
    id: "meta-forest", title: "メタ分析とフォレストプロット",
    description: "複数の研究の推定値と標準誤差を統合し、結果のばらつきや特定の研究を外したときの変化を確認します。",
    keywords: "逆分散法 統合効果 ランダム効果 異質性 Q検定 Paule Mandel DerSimonian Laird 感度分析",
    action: "効果を統合して異質性を確認",
    fields: [observations("見出しなしで 研究ID,効果の推定値,標準誤差。独立した3〜50研究。比の指標は推定値も標準誤差も自然対数の尺度で入力します。")],
    advanced: [
      select("model", "統合モデル", [["pm", "変量効果（Paule–Mandel法）"], ["dl", "変量効果（DerSimonian–Laird法）"], ["fixed", "共通効果（逆分散法）"]]),
      select("scale", "入力した効果の尺度", [["difference", "平均差などの差"], ["log", "比の自然対数（元の比も表に出力）"]]), confidence,
    ],
    example: { data: "実験A,0.42,0.16\n実験B,0.05,0.21\n実験C,0.81,0.19\n実験D,0.24,0.11\n実験E,0.18,0.17\n実験F,0.66,0.14\n実験G,0.09,0.23", model: "pm", scale: "difference", confidence: "95" },
  }, v => {
    const data = parse(v.data, 50, [3]).map(([label, y, raw]) => {
      const effect = value(y, "効果の推定値", -1e5, 1e5), se = value(raw, "標準誤差", 1e-5, 1e5);
      return { label: name(label), effect, se, low: effect - v.z * se, high: effect + v.z * se };
    });
    if (data.length < 3 || distinct(data.map(r => r.label)).length !== data.length) throw new Error("異なるIDを付けた研究が3件以上必要です。");
    const summary = metaAnalysis(data, v);
    const omitted = data.map((r, j) => ({ label: r.label, ...metaAnalysis(data.filter((_, i) => i !== j), v) }));
    const log = v.scale === "log";
    const cols = ["推定値", "下限", "上限", ...(log ? ["元の比", "比の下限", "比の上限"] : [])];
    const values = r => {
      const interval = [r.effect, r.low, r.high];
      return log ? [...interval, ...interval.map(exponential)] : interval;
    };
    const impact = omitted.reduce((a, b) => Math.abs(b.effect - summary.effect) > Math.abs(a.effect - summary.effect) ? b : a);
    const model = v.model === "pm" ? "Paule–Mandel法" : v.model === "dl" ? "DerSimonian–Laird法" : "共通効果モデル";
    return {
      title: model + "による統合",
      metrics: [[log ? "統合した比" : "統合効果", log ? pretty(exponential(summary.effect)) : fmt(summary.effect, 6)],
        ["I²", pct(summary.i2)], ["τ²", fmt(summary.tau2, 6)], ["Q検定 p", pText(summary.p)]],
      text: "1件ずつ除外して再計算します。" + (impact.effect === summary.effect ? "除外しても統合効果は変わりません。" :
        "変化が最も大きいのは「" + impact.label + "」を外した場合です。") +
        (log ? "図は自然対数の尺度で、0が比の1に対応します。" : ""),
      exhibit: { data, summary, omitted, log, confidence: v.confidence },
      tables: [
        sheet("統合効果と" + v.confidence + "%信頼区間", ["モデル", ...cols, "標準誤差", "τ²", "Q", "自由度", "Q検定 p", "I² %"],
          [[model, ...values(summary), summary.se, summary.tau2, summary.q, data.length - 1, pText(summary.p), summary.i2 * 100]]),
        sheet("研究ごとの結果", ["研究", ...cols, "標準誤差", "重み %"], data.map((r, i) => [r.label, ...values(r), r.se, summary.weights[i] * 100])),
        sheet("1研究を除外した感度分析", ["除外する研究", ...cols, "推定値の変化", "τ²", "I² %"], omitted.map(r => [r.label, ...values(r), r.effect - summary.effect, r.tau2, r.i2 * 100])),
      ],
      note: "同じ尺度・向きの独立な効果を仮定します。区間は正規近似で、研究間分散の推定誤差を含みません。少数研究では特に不確かです。共通効果モデルのτ²は0に固定します。",
    };
  });

  // 区間内の二乗和を逐次更新。値の二乗の累積和から大きな数を引く方法を避ける。
  function segmentCosts(a) {
    return seq(a.length, start => {
      const costs = new Float64Array(a.length + 1);
      let avg = 0, ss = 0;
      for (let i = start; i < a.length; i++) {
        const delta = a[i] - avg;
        avg += delta / (i + 1 - start);
        ss += delta * (a[i] - avg);
        costs[i + 1] = ss;
      }
      return costs;
    });
  }
  function segmentations(values, max, minimum, penalty) {
    const n = values.length;
    const centered = values.map(x => x - values[0]), costs = segmentCosts(centered);
    let prev = new Float64Array(n + 1).fill(Infinity);
    prev[0] = 0;
    const routes = [], options = [];
    for (let k = 1; k <= max; k++) {
      const current = new Float64Array(n + 1).fill(Infinity), route = new Uint16Array(n + 1);
      for (let end = k * minimum; end <= n; end++) {
        for (let m = (k - 1) * minimum; m <= end - minimum; m++) {
          const loss = prev[m] + costs[m][end];
          if (loss < current[end]) { current[end] = loss; route[end] = m; }
        }
      }
      routes.push(route);
      let end = n;
      const parts = [];
      for (let i = k - 1; i >= 0; i--) {
        const start = routes[i][end];
        const { avg, variance } = describe(values.slice(start, end));
        parts.unshift({ from: start + 1, to: end, avg, sd: Math.sqrt(variance), ss: costs[start][end] });
        end = start;
      }
      options.push({ k, parts, loss: current[n], score: current[n] + (k - 1) * penalty });
      prev = current;
    }
    return options;
  }
  register({
    id: "change-points", title: "時系列の変化点と区間比較",
    description: "センサーの記録を平均がほぼ一定の区間に分け、変化の位置と大きさを比較します。指定した区間数での最適な分割も調べられます。",
    keywords: "動的計画法 平均変化 最小二乗法 区間分割 時系列分析 異常監視",
    action: "変化点と区間平均を計算",
    fields: [observations("等間隔の測定値を古い順に1行1件。見出しなしで6〜400件。測定名を付ける場合は全ての行を 時点名,測定値 にします。")],
    advanced: [
      integer("minimum", "1区間の最小件数", 2, 100, 3), integer("maximum", "調べる区間数の上限", 1, 12, 8),
      integer("segments", "採用する区間数", 0, 12, 0, "0なら区間を増やす費用を考慮して選択します。"),
      input("penalty", "変化点1つあたりの費用", { hint: "測定値の二乗と同じ単位の非負数。空欄なら隣り合う値の差から推定します。" }),
    ],
    example: { data: "8.1\n8.3\n7.8\n8.0\n8.2\n8.4\n7.9\n8.2\n12.1\n12.3\n11.8\n12.4\n11.9\n12.2\n12.5\n12.1\n12.0\n9.6\n9.4\n9.8\n9.5\n9.1\n9.6\n9.5\n9.8\n9.4\n9.6", minimum: "4", maximum: "6", segments: "0", penalty: "" },
  }, v => {
    const raw = parse(v.data, 400, [1, 2]);
    const labels = raw.map((row, i) => row.length === 2 ? name(row[0]) : String(i + 1));
    const values = raw.map(row => number(row.at(-1), "測定値"));
    const n = values.length, max = Math.min(v.maximum, Math.floor(n / v.minimum));
    if (n < 6 || max < 1 || v.segments > max) throw new Error("6件以上の測定値を入力し、最小件数と区間数の設定を確認してください。");
    const auto = !v.penalty.trim();
    const penalty = auto ? sum(values.slice(1).map((x, i) => sq(x - values[i]))) / (n - 1) * Math.log(n)
      : value(v.penalty, "費用", 0, 1e18);
    const options = segmentations(values, max, v.minimum, penalty);
    const suggested = options.reduce((a, b) => b.score < a.score ? b : a);
    const chosen = v.segments ? options[v.segments - 1] : suggested;
    const { parts, k } = chosen;
    return {
      title: "区間内の二乗和を最小にする分割",
      metrics: [["採用した区間数", k], ["変化点", k - 1], ["変化点ごとの費用", fmt(penalty, 6)], ["区間内RMSE", fmt(Math.sqrt(chosen.loss / n), 6)]],
      text: (k === 1 ? "全体を1区間として扱います。" : "新しい区間の先頭は" + parts.slice(1).map(p => p.from).join("、") + "番目です。") +
        "費用込みでは" + suggested.k + "区間が最小です。" + (auto ? "費用は隣接差の二乗平均×log(件数)です。" : ""),
      exhibit: { labels, values, options, k },
      tables: [
        sheet("区間ごとの測定値", ["区間", "先頭", "末尾", "開始名", "終了名", "件数", "平均", "前区間からの差", "標本標準偏差", "二乗和"], parts.map((r, i) =>
          [i + 1, r.from, r.to, labels[r.from - 1], labels[r.to - 1], r.to - r.from + 1, r.avg, i ? r.avg - parts[i - 1].avg : null, r.sd, r.ss])),
        sheet("分割数の比較", ["区間数", "二乗和", "費用込み", "変化後の先頭番号", "採用"], options.map(s =>
          [s.k, s.loss, s.score, s.parts.slice(1).map(r => r.from).join("・") || dash, s.k === k ? "○" : ""])),
        sheet("測定ごとの残差", ["番号", "時点名", "測定値", "区間", "区間平均", "残差"], parts.flatMap((r, i) =>
          seq(r.to - r.from + 1, j => {
            const at = r.from + j - 1;
            return [at + 1, labels[at], values[at], i + 1, r.avg, values[at] - r.avg];
          }))),
      ],
      note: "平均の段差を探す探索的手法です。費用の自動設定は目安で、周期性・傾き・外れ値にも反応します。分割を選んだ同じデータで差の有意性は判定できません。",
    };
  });

  // 全ての組み合わせを同じ回数測った2水準完全実施計画。
  // マスクに含めた要因の符号積が、対応する交互作用の直交対比になる。
  function estimateEffects(cells, names, df, se, alpha) {
    const signs = cells.map((_, i) => names.map((_, j) => i & (1 << j) ? 1 : -1));
    const half = tCritical(df, alpha) * se;
    const effects = seq(cells.length - 1, index => {
      const active = names.map((_, j) => j).filter(j => (index + 1) & (1 << j));
      const high = [], low = [];
      cells.forEach((r, i) => {
        const sign = active.reduce((x, j) => x * signs[i][j], 1);
        (sign > 0 ? high : low).push(r.avg);
      });
      const effect = mean(high) - mean(low), t = effect / se;
      return { label: active.map(j => names[j]).join("×"), order: active.length, effect, t,
        low: effect - half, high: effect + half, p: tProbability(t, df) };
    });
    adjustHolm(effects);
    return effects.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
  }
  register({
    id: "factorial-design", title: "要因実験の主効果と交互作用",
    description: "温度や圧力など2水準の条件を組み合わせ、どの要因が応答を変えるか、他の条件で効果が逆転しないかを調べます。",
    keywords: "実験計画法 DOE 完全実施 直交対比 パレート図 分散分析 二水準",
    action: "効果と交互作用を分解",
    fields: [observations("見出しの後に 要因1,要因2,…,応答。2〜5要因、各要因は異なる数値2つ。全ての組み合わせに同数の独立な反復が2件以上必要です。合計400行まで。")],
    advanced: [confidence, select("goal", "観測した平均の比較", [["high", "大きい方を優先"], ["low", "小さい方を優先"]])],
    example: { data: "温度,圧力,時間,強度\n40,2,5,31\n40,2,5,33\n60,2,5,31\n60,2,5,29\n40,4,5,26\n40,4,5,28\n60,4,5,40\n60,4,5,41\n40,2,8,35\n40,2,8,34\n60,2,8,33\n60,2,8,35\n40,4,8,30\n40,4,8,29\n60,4,8,45\n60,4,8,42", confidence: "95", goal: "high" },
  }, v => {
    const [head, ...rows] = parse(v.data, 401);
    const names = head.slice(0, -1), response = head.at(-1);
    verifyNames(head);
    if (names.length < 2 || names.length > 5) throw new Error("数値の要因を2〜5列、応答を1列用意してください。");
    const raw = rows.map(row => row.map((s, i) => number(s, head[i])));
    const levels = names.map((label, j) => {
      const pair = distinct(raw.map(r => r[j])).sort((a, b) => a - b);
      if (pair.length !== 2) throw new Error(label + "の水準は2種類必要です。");
      return pair;
    });
    const bins = seq(2 ** names.length, () => []);
    for (const row of raw) {
      const id = levels.reduce((m, pair, j) => row[j] === pair[1] ? m | (1 << j) : m, 0);
      bins[id].push(row.at(-1));
    }
    const repetitions = bins[0].length;
    const cells = bins.map((values, id) => {
      const x = levels.map((pair, j) => pair[(id >> j) & 1]);
      if (values.length !== repetitions || values.length < 2) {
        throw new Error("条件「" + x.join(", ") + "」は" + values.length + "件です。全条件を同数かつ2件以上にしてください。");
      }
      return { x, ...describe(values) };
    });
    const n = raw.length, df = n - bins.length;
    const error = sum(cells.map(c => c.ss)), se = 2 * Math.sqrt(error / df / n);
    if (!se) throw new Error("条件内の測定値が全て一定で誤差を推定できません。");
    const effects = estimateEffects(cells, names, df, se, v.alpha);
    const best = cells.reduce((a, b) => (v.goal === "high" ? a.avg < b.avg : a.avg > b.avg) ? b : a);
    const total = error + sum(effects.map(e => n * sq(e.effect) / 4));
    return {
      title: "2水準の完全実施計画と純誤差",
      metrics: [["条件数", cells.length], ["条件ごとの反復", repetitions], ["誤差の自由度", df], ["最大の絶対効果", fmt(Math.abs(effects[0].effect), 6)]],
      text: "観測平均が" + (v.goal === "high" ? "最大" : "最小") + "の条件例は" + names.map((label, i) => label + "=" + best.x[i]).join("、") +
        "で、" + response + "の平均は" + fmt(best.avg, 6) + "です。全ての効果の両側p値をHolm法で補正します。",
      exhibit: { names, response, levels, cells, effects, confidence: v.confidence },
      tables: [
        sheet("直交対比の効果と個別の" + v.confidence + "%信頼区間", ["項目", "次数", "効果", "回帰係数", "標準誤差", "下限", "上限", "t値", "未調整p", "Holm補正p", "平方和", "全体の%"],
          effects.map(e => [e.label, e.order, e.effect, e.effect / 2, se, e.low, e.high, e.t, pText(e.p), pText(e.adjusted), n * sq(e.effect) / 4, 25 * n * sq(e.effect) / total])),
        sheet("各条件の測定結果", [...names, "件数", response + "の平均", "標本標準偏差", "条件内平方和"], cells.map(r => [...r.x, r.n, r.avg, Math.sqrt(r.variance), r.ss])),
        sheet("誤差と全体の変動", ["全体平均", "純誤差平方和", "誤差分散", "誤差自由度", "全平方和"], [[mean(cells.map(r => r.avg)), error, error / df, df, total]]),
      ],
      note: "低い水準を−1、高い水準を＋1とし、符号の積が正の条件と負の条件の平均差を効果とします。信頼区間は個別の区間です。独立・等分散の正規誤差と適切な無作為化を仮定します。条件の範囲外や中間の最適値は推定しません。",
    };
  });

  if (node) module.exports = tools;
  else window.manabi.inference = tools;
})();
