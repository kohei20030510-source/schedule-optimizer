(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, rows, value, table } = node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const dash = "―";
  const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const zeros = n => Array(n).fill(0);
  const sum = x => x.reduce((s, a) => s + a, 0);
  const sq = x => x * x;
  const mean = x => x[0] + sum(x.map(v => v - x[0])) / x.length;
  const dot = (x, y) => sum(x.map((a, j) => a * y[j]));
  const transpose = m => seq(m[0].length, j => m.map(row => row[j]));
  const totalSquares = x => dot(x, x);
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  function fmt(x, digits = 9) {
    if (!Number.isFinite(x)) throw new Error("数値の桁が計算範囲外です。単位をそろえて入力してください。");
    return Number(x.toPrecision(digits)) || 0;
  }
  const percent = x => fmt(x * 100, 5) + "%";
  const ints = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { step: 1, initial: String(initial), hint });
  const sheet = (title, headers, data) => table(title, headers, data.map(row =>
    row.map(x => typeof x === "number" ? fmt(x) : x)));

  function register(spec, calculate) {
    const fields = [...spec.fields, ...spec.advanced];
    function run(v) {
      const params = {};
      for (const f of fields) {
        let raw = v[f.key];
        if (raw === undefined || raw === "") {
          if (!spec.advanced.includes(f)) throw new Error(f.label + "を入力してください。");
          raw = f.initial ?? f.options?.[0][0] ?? "";
        }
        if (f.type === "number") {
          params[f.key] = value(raw, f.label, f.min, f.max, f.step === 1);
          continue;
        }
        if (f.options && !f.options.some(([id]) => raw === id)) throw new Error(f.label + "を選択肢から選んでください。");
        if (typeof raw !== "string" || raw.length > (f.maxLength ?? 10000)) throw new Error(f.label + "の文字数を確認してください。");
        params[f.key] = raw.trim();
      }
      return calculate(params);
    }
    tools.push({ ...spec, run });
  }

  function split(text) {
    return text.split(text.includes("\t") ? "\t" : /[,，、]/).map(s => s.trim());
  }
  function token(s, label) {
    if (!s || s.length > 24 || /[\p{Cc}\p{Cf}]/u.test(s)) throw new Error(label + "は1〜24文字で入力してください。");
    return s;
  }
  function unique(strings, label) {
    if (new Set(strings).size !== strings.length) throw new Error(label + "が重複しています。");
  }
  function numeric(raw, label) {
    const n = value(raw, label, -1e8, 1e8);
    if (n && Math.abs(n) < 1e-9) throw new Error(label + "が小さすぎます。単位を変えて入力してください。");
    return n;
  }
  function numbers(cells, label) {
    return cells.map((s, j) => numeric(s, label + "の数値" + (j + 1)));
  }
  function matrix(raw, classified = false) {
    const [head, ...data] = rows(raw, "観測表", 241).map(split);
    const last = head.length - Number(classified);
    const names = head.slice(1, last);
    if (names.length < (classified ? 1 : 2) || names.length > 12) throw new Error("数値列は" + (classified ? 1 : 2) + "〜12列です。見出し行と先頭のID列も必要です。");
    head.forEach(s => token(s, "見出し"));
    unique(head, "見出し");
    if (data.length < 3) throw new Error("観測表は見出しの後に3行以上必要です。");
    const ids = [], samples = [], classes = [];
    data.forEach((row, i) => {
      const label = (i + 2) + "行目";
      if (row.length !== head.length) throw new Error("観測表の" + label + "は、見出しに合わせて" + head.length + "列にしてください。");
      ids.push(token(row[0], label + "のID"));
      samples.push(numbers(row.slice(1, last), label));
      if (classified) classes.push(token(row.at(-1), label + "の分類"));
    });
    unique(ids, "ID");
    return { ids, samples, names, classes };
  }
  const dataField = area("data", "見出し付きの観測表", "先頭列は匿名ID。以降は数値2〜12列、3〜240行。カンマまたはタブで区切ります。空欄不可。", { rows: 9, maxLength: 70000 });
  const scaling = select("scaling", "列ごとの前処理", [["standard", "平均0・標本標準偏差1にそろえる"], ["center", "平均を引くだけ（単位を維持）"]]);
  const seed = ints("seed", "乱数の初期値", 1, 2147483646, 137, "同じ初期値とデータ順で再現できます。");
  function generator(initial) {
    let state = initial;
    return () => {
      state = state * 48271 % 2147483647;
      return state / 2147483647;
    };
  }
  function prepare(samples, names, scaling) {
    const columns = transpose(samples), means = columns.map(mean);
    const sd = columns.map((col, j) => Math.sqrt(sum(col.map(x => sq(x - means[j]))) / (col.length - 1)));
    sd.forEach((s, j) => {
      if (s <= Math.abs(means[j]) * 1e-13) throw new Error("「" + names[j] + "」は値が一定か差が小さすぎます。この列を除くか、基準値からの差を入力してください。");
    });
    const divisors = sd.map(s => scaling === "standard" ? s : 1);
    const data = samples.map(row => row.map((x, j) => (x - means[j]) / divisors[j]));
    return { data, sd, means, divisors };
  }

  // 対称正定値の連立方程式。対角成分で基準化した後、Cholesky 分解で解く。
  // 推定誤差を求める際も、同じ分解を複数の右辺に使う。
  function factor(a) {
    const n = a.length, scale = a.map((row, i) => Math.sqrt(row[i]));
    const l = seq(n, () => zeros(n));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let v = a[i][j] / (scale[i] * scale[j]);
        for (let k = 0; k < j; k++) v -= l[i][k] * l[j][k];
        if (i === j && !(v > 1e-12)) return null;
        l[i][j] = i === j ? Math.sqrt(v) : v / l[j][j];
      }
    }
    return b => {
      const x = b.map((v, i) => v / scale[i]);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < i; j++) x[i] -= l[i][j] * x[j];
        x[i] /= l[i][i];
      }
      for (let i = n - 1; i >= 0; i--) {
        for (let j = n - 1; j > i; j--) x[i] -= l[j][i] * x[j];
        x[i] /= l[i][i];
      }
      return x.map((v, i) => v / scale[i]);
    };
  }

  // 各時点で、その時点より前のデータだけを使って前処理と学習をやり直す。
  function fitLag(series, end, { lags, ridge, window }) {
    const start = window ? Math.max(0, end - window) : 0;
    const response = series.slice(start + lags, end);
    const level = mean(response);
    const centered = response.map(x => x - level);
    const means = [], scales = [], latest = [];
    const columns = seq(lags, j => {
      const values = series.slice(start + lags - j - 1, end - j - 1);
      const center = mean(values), deltas = values.map(x => x - center);
      const scale = Math.sqrt(totalSquares(deltas) / values.length);
      means.push(center);
      scales.push(scale);
      latest.push(series[end - j - 1]);
      return deltas.map(d => scale > 1e-10 ? d / scale : 0);
    });
    const gram = columns.map((x, i) => columns.map((y, j) => dot(x, y) + (i === j ? ridge : 0)));
    const solve = factor(gram);
    if (!solve) throw new Error("リッジ係数を大きくして再計算してください。");
    const weights = solve(columns.map(x => dot(x, centered)));
    const effects = weights.map((w, i) => scales[i] > 1e-10 ? w * (latest[i] - means[i]) / scales[i] : 0);
    const raw = level + sum(effects);
    return { prediction: clamp(raw, 0, 100), raw, latest, level, means, scales, effects, weights, start };
  }

  register({
    id: "score-forecast", title: "得点の時系列予測と精度検証",
    action: "次回を予測して過去の誤差を検証",
    description: "自分の過去の得点から次回の目安を計算し、過去の各回で直前の点や移動平均よりもよく当たったか検証します。",
    keywords: "自己回帰 リッジ回帰 学習記録 成績 テスト 正答率 バックテスト RMSE MAE",
    fields: [
      area("history", "自分の得点と満点（古い順）", "1行に 得点,満点。できるだけ同じ難易度・同じ間隔の試験を8〜240回。氏名は不要です。", { rows: 8, maxLength: 20000 }),
      num("maximum", "次回の満点", 1, 100000, { initial: "100" }),
    ],
    advanced: [
      ints("lags", "直前何回を説明変数にするか", 1, 8, 2),
      num("ridge", "リッジ係数 λ", 0.0001, 100000, { initial: "2", hint: "大きいほど過去の各回に掛ける係数を0に近づけます。" }),
      ints("holdout", "末尾から検証に回す回数", 2, 100, 3),
      ints("window", "学習に使う直近の回数", 0, 240, 0, "0は全履歴。検証に使う各時点でも同じ条件にします。"),
    ],
    example: {
      history: "26,50\n54,100\n57,100\n29,50\n64,100\n62,100\n34,50\n71,100\n72,100\n38,50\n74,100\n72,100\n76,100\n39,50\n81,100\n83,100\n42,50\n86,100\n84,100\n87,100",
      maximum: "100", lags: "2", ridge: "2", holdout: "8", window: "0",
    },
  }, v => {
    const actual = rows(v.history, "得点", 240).map((row, i) => {
      const parts = split(row);
      if (parts.length !== 2) throw new Error((i + 1) + "行目は得点と満点の2列にしてください。");
      const maximum = value(parts[1], (i + 1) + "行目の満点", 1, 100000);
      return 100 * (value(parts[0], (i + 1) + "行目の得点", 0, maximum) / maximum);
    });
    const n = actual.length, first = n - v.holdout;
    const minimum = 2 * v.lags + 1;
    if (n < 8 || first < minimum) throw new Error("現在の設定では少なくとも" + Math.max(8, minimum + v.holdout) + "回の記録が必要です。検証回数や説明変数も調整できます。");
    if (v.window && v.window < minimum) throw new Error("学習期間は0か" + minimum + "回以上にしてください。");
    const entry = (end, fit) => [end + 1, end < n ? actual[end] : dash, fit.prediction, actual[end - 1], mean(fit.latest), fit.start + 1, end];
    const history = seq(v.holdout, i => entry(first + i, fitLag(actual, first + i, v)));
    const errors = history.map(([, x, y, prev, rolling]) => [y - x, prev - x, rolling - x]);
    const method = ["リッジ", "直前の得点率", v.lags + "回移動平均"];
    const metrics = transpose(errors).map((e, i) => [method[i], mean(e.map(Math.abs)), Math.sqrt(totalSquares(e) / e.length), mean(e), Math.max(...e.map(Math.abs))]);
    const fit = fitLag(actual, n, v);
    history.push(entry(n, fit));
    const compare = metrics.slice(1).sort((a, b) => a[1] - b[1])[0];
    const gap = metrics[0][1] - compare[1];
    const review = Math.abs(gap) < 0.005 ? "はほぼ同じです。" :
      "はリッジが" + fmt(Math.abs(gap), 3) + "ポイント" + (gap < 0 ? "小さくなりました。" : "大きくなりました。");
    const clipped = fit.raw === fit.prediction ? "" : "計算上の予測は" + fmt(fit.raw, 5) + "%で、範囲の端に補正しました。";
    return {
      title: "本人の練習記録による次回の目安",
      metrics: [["次回の予測点", fmt(fit.prediction / 100 * v.maximum, 4) + " / " + v.maximum],
        ["予測得点率", percent(fit.prediction / 100)], ["検証回数", v.holdout + "回"], ["平均絶対誤差", fmt(metrics[0][1], 4) + "pt"]],
      text: "検証区間で「" + compare[0] + "」と比べた平均絶対誤差" + review + clipped,
      exhibit: { actual, history, method },
      tables: [
        sheet("過去の1回先予測の誤差（ポイント）", ["方法", "平均絶対誤差", "二乗平均平方根", "平均誤差", "最大絶対誤差"], metrics),
        sheet("その回の直前で行った予測（得点率%）", ["回", "実績", ...method, "学習開始回", "学習終了回"], history),
        sheet("次回の予測の内訳（ポイント）", ["過去", "直近の値", "学習平均", "標準偏差", "標準化後の係数", "予測への加算"],
          fit.weights.map((w, i) => [i + 1 + "回前", fit.latest[i], fit.means[i], fit.scales[i], w, fit.effects[i]])),
      ],
      note: "学習期間の目的変数の平均" + fmt(fit.level, 5) + "に各項の加算分を足します。予測は0〜100%に収めます。誤差は予測−実績です。問題の難易度や学習時間の変化を含まないため、進路・合否判定には使用しないでください。",
    };
  });

  // 実対称行列の巡回 Jacobi 法。固有ベクトルの符号は絶対値最大の要素で統一。
  function eigenPairs(covariance) {
    const n = covariance.length, a = covariance.map(row => row.slice());
    const vectors = seq(n, i => seq(n, j => Number(i === j)));
    const trace = sum(a.map((row, i) => row[i]));
    for (let sweep = 0; sweep < 60; sweep++) {
      let changed = false;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) <= 1e-15 * trace) continue;
        changed = true;
        const u = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const tan = (u < 0 ? -1 : 1) / (Math.abs(u) + Math.hypot(1, u));
        const c = 1 / Math.hypot(1, tan), s = c * tan;
        a[p][p] -= tan * a[p][q];
        a[q][q] += tan * a[p][q];
        a[p][q] = a[q][p] = 0;
        for (let k = 0; k < n; k++) {
          if (k !== p && k !== q) {
            const x = a[k][p], y = a[k][q];
            a[k][p] = a[p][k] = c * x - s * y;
            a[k][q] = a[q][k] = s * x + c * y;
          }
          const v = vectors[k][p], w = vectors[k][q];
          vectors[k][p] = c * v - s * w;
          vectors[k][q] = s * v + c * w;
        }
      }
      if (!changed) {
        return transpose(vectors).map((column, j) => {
          const largest = column.reduce((big, v) => Math.abs(v) > Math.abs(big) ? v : big, 0);
          const axis = largest < 0 ? column.map(v => -v) : column;
          return { axis, variance: a[j][j] < 1e-13 * trace ? 0 : a[j][j] };
        }).sort((x, y) => y.variance - x.variance);
      }
    }
    throw new Error("主成分が収束しませんでした。列の単位や標準化を確認してください。");
  }
  const labExample = "試料,厚さ,質量,たわみ,硬さ\nA01,2.1,20,6.5,41\nA02,1.9,18,7.1,44\nA03,2.3,24,6.4,47\nA04,2.1,21,7.3,40\nB01,3.4,30,4.8,78\nB02,3.8,34,4.1,85\nB03,3.7,35,4.3,82\nB04,3.5,31,4.9,76\nC01,4.6,58,2.1,54\nC02,5.1,62,1.9,52\nC03,4.9,60,1.6,55\nC04,5.2,68,1.3,59";
  register({
    id: "pca-map", title: "主成分分析とバイプロット",
    description: "複数の測定項目を少数の軸にまとめ、試料の位置と各項目の方向、残した成分からの復元誤差を調べます。",
    keywords: "多変量解析 PCA 次元削減 共分散 固有値 寄与率 主成分負荷量 スクリープロット",
    action: "主成分と試料の位置を求める",
    fields: [dataField],
    advanced: [scaling, num("target", "残したい累積寄与率（%）", 1, 100, { initial: "90" })],
    example: { data: labExample, scaling: "standard", target: "90" },
  }, v => {
    const { ids, samples, names } = matrix(v.data);
    const { data, means, sd, divisors } = prepare(samples, names, v.scaling);
    const columns = transpose(data), n = data.length;
    const covariance = columns.map(x => columns.map(y => dot(x, y) / (n - 1)));
    const pairs = eigenPairs(covariance);
    const total = sum(pairs.map(p => p.variance));
    const nonzero = pairs.filter(p => p.variance > 0).length;
    let cumulative = 0;
    const stats = pairs.map(({ variance }, i) => {
      const share = 100 * variance / total;
      cumulative = Math.min(100, cumulative + share);
      return ["PC" + (i + 1), variance, share, cumulative];
    });
    const keep = stats.findIndex(row => row[3] >= v.target - 1e-10) + 1;
    const axes = pairs.map(p => p.axis);
    const scores = data.map(row => pairs.map(p => p.variance ? dot(row, p.axis) : 0));
    const reconstruction = scores.map(s => names.map((_, j) => sum(s.slice(0, keep).map((z, k) => z * axes[k][j]))));
    const residuals = reconstruction.map((row, i) => data[i].map((x, j) => x - row[j]));
    const q = residuals.map(totalSquares);
    const labels = stats.map(row => row[0]);
    const loadings = names.map((name, i) => [name, ...pairs.map(({ variance, axis }) =>
      variance ? clamp(Math.sqrt(variance) * axis[i] / Math.sqrt(covariance[i][i]), -1, 1) : dash)]);
    const byColumn = names.map((name, j) => [name, means[j], sd[j], Math.sqrt(totalSquares(residuals.map(r => r[j])) / n) * divisors[j]]);
    const bySample = scores.map((s, i) => [ids[i], ...s, q[i], ...reconstruction[i].map((z, j) => z * divisors[j] + means[j])]);
    const message = keep === nonzero ? "変動がある全成分を使って復元します。" :
      "最初の" + keep + "成分で復元したとき、残った二乗誤差が最も大きい試料は「" + ids[q.indexOf(Math.max(...q))] + "」です。";
    const warning = nonzero === 1 ? "変動は1軸に集中し、他の成分の向きは解釈できません。"
      : pairs.some((p, i) => i > 0 && p.variance && pairs[i - 1].variance - p.variance <= total * 1e-7) ?
        "ほぼ等しい固有値があるため個別の軸の方向は安定しません。" : "";
    return {
      title: "主成分への投影とデータの復元",
      metrics: [["試料", n + "件"], ["有効な軸", nonzero + " / " + names.length], ["残す成分数", keep], ["累積寄与率", fmt(stats[keep - 1][3], 6) + "%"]],
      text: message + warning,
      exhibit: { ids, names, axes, scores, stats, keep, q },
      tables: [
        sheet("各軸で説明できる変動", ["主成分", "固有値", "寄与率 %", "累積 %"], stats),
        sheet("主成分負荷量（元の変数との相関）", ["変数", ...labels], loadings),
        sheet("固有ベクトル（得点の計算用）", ["変数", ...labels], names.map((name, j) => [name, ...axes.map(a => a[j])])),
        sheet("試料の主成分得点と復元値", ["ID", ...labels, "残差二乗和", ...names.map(x => x + " 復元")], bySample),
        sheet("変数ごとの復元誤差（元の単位）", ["変数", "平均", "標本標準偏差", "復元RMSE"], byColumn),
      ],
      note: (v.scaling === "standard" ? "標準化して相関行列を" : "中心化し標本共分散行列を") +
        "分解しました。残差二乗和は前処理後の尺度です。復元誤差は学習した標本上の誤差で、異常を示す判定ではありません。分散0の主成分の相関は計算できません。",
    };
  });

  function distance2(x, y) {
    let total = 0;
    for (let j = 0; j < x.length; j++) total += sq(x[j] - y[j]);
    return total;
  }
  // k-means++。既存の最寄り中心までの距離の二乗に比例して初期点を選ぶ。
  function initCenters(data, k, random) {
    const centers = [data[Math.floor(random() * data.length)]];
    const nearest = data.map(() => Infinity);
    while (centers.length < k) {
      const recent = centers.at(-1);
      for (let i = 0; i < data.length; i++) nearest[i] = Math.min(nearest[i], distance2(data[i], recent));
      let t = random() * sum(nearest);
      let next = -1;
      for (let i = 0; i < data.length; i++) {
        if (!nearest[i]) continue;
        next = i;
        t -= nearest[i];
        if (t < 0) break;
      }
      if (next < 0) throw new Error("互いに異なる観測値の数を増やすか、クラスタ数を減らしてください。");
      centers.push(data[next]);
    }
    return centers;
  }
  function partition(data, k, random) {
    let centers = initCenters(data, k, random);
    const labels = data.map(() => -1);
    let cycles = 0, settled = false;
    while (cycles < 80) {
      cycles++;
      const counts = zeros(k), costs = [];
      let changed = false;
      for (let i = 0; i < data.length; i++) {
        let best = labels[i] < 0 ? 0 : labels[i];
        let loss = distance2(data[i], centers[best]);
        for (let c = 0; c < k; c++) {
          const d = distance2(data[i], centers[c]);
          if (d < loss) { loss = d; best = c; }
        }
        if (labels[i] !== best) changed = true;
        labels[i] = best;
        counts[best]++;
        costs.push(loss);
      }
      if (!changed) { settled = true; break; }
      // 空の群が生じたときは、2件以上の群から最も離れた点を移す。
      for (let c = 0; c < k; c++) if (!counts[c]) {
        let move = -1;
        for (let i = 0; i < data.length; i++) {
          if (counts[labels[i]] > 1 && (move < 0 || costs[i] > costs[move])) move = i;
        }
        counts[labels[move]]--;
        labels[move] = c;
        counts[c]++;
      }
      centers = seq(k, () => zeros(data[0].length));
      data.forEach((row, i) => row.forEach((x, j) => { centers[labels[i]][j] += x; }));
      centers = centers.map((row, i) => row.map(s => s / counts[i]));
    }
    const sorted = seq(k, c => c).sort((a, b) => {
      for (let j = 0; j < centers[a].length; j++) if (centers[a][j] !== centers[b][j]) return centers[a][j] - centers[b][j];
      return a - b;
    });
    const costs = data.map((row, i) => distance2(row, centers[labels[i]]));
    return { centers: sorted.map(c => centers[c]), labels: labels.map(c => sorted.indexOf(c)), cycles, settled, costs, sse: sum(costs) };
  }

  function silhouettes(distances, result) {
    const { centers, labels } = result;
    const sizes = zeros(centers.length);
    labels.forEach(c => sizes[c]++);
    const details = distances.map((row, i) => {
      const groups = zeros(sizes.length), c = labels[i];
      row.forEach((d, j) => { groups[labels[j]] += d; });
      const a = sizes[c] > 1 ? groups[c] / (sizes[c] - 1) : 0;
      let b = Infinity, next = -1;
      groups.forEach((d, j) => {
        if (j === c || d / sizes[j] >= b) return;
        b = d / sizes[j];
        next = j;
      });
      const score = sizes[c] === 1 || !Math.max(a, b) ? 0 : (b - a) / Math.max(a, b);
      return { a, b, next, score };
    });
    return { sizes, details, average: mean(details.map(item => item.score)) };
  }

  register({
    id: "cluster-lab", title: "クラスタリングと分離度の診断",
    description: "数値の近い試料を分類し、中心や境界付近の点を図で確認。群の数を変えたときのまとまりを比較します。",
    keywords: "k-means++ k平均法 教師なし学習 シルエット係数 エルボー法 群分け",
    action: "グループを求めて分離度を比較",
    fields: [dataField, ints("groups", "詳しく調べるクラスタ数 k", 2, 8, 3)],
    advanced: [scaling, ints("maximum", "比較する k の上限", 2, 8, 6, "異なる点の数と行数−1を上限とします。指定したkは必ず調べます。"),
      ints("restarts", "初期値を変えて試す回数", 1, 8, 5), seed],
    example: { data: labExample, groups: "3", scaling: "standard", maximum: "6", restarts: "5", seed: "137" },
  }, v => {
    const { ids, samples, names } = matrix(v.data);
    const { data, means, divisors } = prepare(samples, names, v.scaling);
    const limit = Math.min(new Set(data.map(row => row.join(","))).size, data.length - 1);
    if (v.groups > limit) throw new Error("クラスタ数は異なる点の数以下で、全行数より小さくしてください。");
    const max = Math.min(limit, Math.max(v.groups, v.maximum));
    const distances = data.map(row => data.map(other => Math.sqrt(distance2(row, other))));
    const summary = [];
    let result;
    for (let k = 2; k <= max; k++) {
      const random = generator((v.seed - 1 + k * 15731) % 2147483646 + 1);
      let best;
      for (let trial = 0; trial < v.restarts; trial++) {
        const candidate = partition(data, k, random);
        if (!best || candidate.sse < best.sse) best = candidate;
      }
      const diagnostics = silhouettes(distances, best);
      summary.push([k, best.sse, diagnostics.average, Math.min(...diagnostics.sizes), best.cycles, best.settled ? "収束" : "上限"]);
      if (k === v.groups) result = { ...best, ...diagnostics };
    }
    const { centers, sizes, costs, labels, details, average } = result;
    const original = centers.map(center => center.map((x, j) => means[j] + x * divisors[j]));
    const scores = details.map(d => d.score);
    const byGroup = seq(v.groups, c => {
      const members = scores.filter((_, i) => labels[i] === c);
      return [c + 1, sizes[c], mean(members), sum(costs.filter((_, i) => labels[i] === c)), ...original[c]];
    });
    const suggestion = summary.reduce((best, row) => row[2] > best[2] ? row : best);
    const notes = [];
    if (!result.settled) notes.push("今回の反復は上限に達し、中心と所属が安定していません。");
    if (sizes.includes(1)) notes.push("1件だけの群があります。");
    return {
      title: "k-means++ で初期化した k 平均法",
      metrics: [["表示中", v.groups + "群"], ["平均シルエット", fmt(average, 5)], ["負の点", scores.filter(x => x < 0).length + "件"],
        ["比較中の最高値", "k = " + suggestion[0]]],
      text: notes.join("") + "負の値は自分の群より他の群に平均距離が近い点です。平均シルエットが高いほど群が分かれていますが、群数は目的や標本数も考慮して決めてください。",
      exhibit: { ids, names, samples, labels, original, scores, summary },
      tables: [
        sheet("群の数と評価", ["k", "群内二乗和", "平均シルエット", "最小群の件数", "反復", "状態"], summary),
        sheet("群の中心（元の単位）", ["群", "件数", "平均シルエット", "群内二乗和", ...names], byGroup),
        sheet("試料別の診断", ["ID", "群", "中心距離", "群内平均 a", "隣の群", "群間平均 b", "シルエット"], details.map(({ a, b, next, score }, i) =>
          [ids[i], labels[i] + 1, Math.sqrt(costs[i]), a, next + 1, b, score])),
      ],
      note: (v.scaling === "standard" ? "標準化後" : "元の単位") + "の全変数のユークリッド距離を使用します。各kで" + v.restarts +
        "回試し、群内二乗和が最小の結果を表示します。1試行80反復までで大域的な最小値は保証されません。1件だけの群のシルエットは0とします。",
    };
  });

  // クラスごとの件数に応じて分け、検証用データを分割候補の探索に混ぜない。
  function stratify(classes, categories, validation, random) {
    const train = [], test = [];
    for (const label of categories) {
      const group = classes.flatMap((s, i) => s === label ? [i] : []);
      if (group.length < 2) throw new Error("分類「" + label + "」には学習用と検証用の最低2件が必要です。");
      for (let i = group.length - 1; i >= 1; i--) {
        const j = Math.floor(random() * (i + 1));
        [group[i], group[j]] = [group[j], group[i]];
      }
      const size = clamp(Math.round(validation * group.length / 100), 1, group.length - 1);
      test.push(...group.slice(0, size));
      train.push(...group.slice(size));
    }
    return { train, test: new Set(test) };
  }
  function impurity(counts, n, method) {
    const p = counts.map(c => c / n);
    return method === "gini" ? 1 - totalSquares(p) : -sum(p.map(f => f ? f * Math.log2(f) : 0));
  }

  function buildTree(samples, codes, classCount, train, v) {
    const nodes = [], importance = zeros(samples[0].length);
    function grow(index, depth) {
      const size = index.length, counts = zeros(classCount);
      for (const i of index) counts[codes[i]]++;
      const prediction = counts.indexOf(Math.max(...counts));
      const node = { index: nodes.length, depth, size, counts, prediction, impurity: impurity(counts, size, v.criterion) };
      nodes.push(node);
      if (depth >= v.depth || size < v.leaf * 2 || node.impurity === 0) return node.index;
      let split;
      // 各数値列を並べ、境界が動いた分だけクラスの度数を更新する。
      for (let j = 0; j < importance.length; j++) {
        const order = index.slice().sort((a, b) => samples[a][j] - samples[b][j]);
        const left = zeros(classCount), right = counts.slice();
        for (let pos = 1; pos <= size - v.leaf; pos++) {
          const i = order[pos - 1];
          left[codes[i]]++;
          right[codes[i]]--;
          const x = samples[i][j], y = samples[order[pos]][j];
          if (pos < v.leaf || x === y) continue;
          const loss = (pos * impurity(left, pos, v.criterion) + (size - pos) * impurity(right, size - pos, v.criterion)) / size;
          const gain = Math.max(0, node.impurity - loss);
          if (gain < v.gain || (split && gain <= split.gain + 1e-14)) continue;
          const mid = x + (y - x) / 2;
          split = { variable: j, threshold: mid < y ? mid : x, gain };
        }
      }
      if (split) {
        const { variable, threshold, gain } = split;
        const low = [], high = [];
        index.forEach(i => (samples[i][variable] <= threshold ? low : high).push(i));
        importance[variable] += gain * size / train.length;
        Object.assign(node, split, { left: grow(low, depth + 1), right: grow(high, depth + 1) });
      }
      return node.index;
    }
    grow(train, 0);
    return { nodes, importance };
  }

  function predictTree(nodes, values) {
    const path = [0];
    for (;;) {
      const node = nodes[path.at(-1)];
      if (node.variable === undefined) {
        return { path, prediction: node.prediction, fraction: node.counts[node.prediction] / node.size };
      }
      path.push(values[node.variable] <= node.threshold ? node.left : node.right);
    }
  }
  register({
    id: "tree-lab", title: "決定木の学習と判定経路",
    action: "木を学習して別の試料で検証",
    description: "測定値から試料を分類する規則を学習し、検証用データでの誤分類や新しい試料がたどる枝を追跡します。",
    keywords: "CART 分類器 機械学習 混同行列 ジニ不純度 情報利得 エントロピー 特徴量重要度 F1",
    fields: [
      area("data", "分類付きの観測表", "見出しの次から ID,数値1,数値2,…,分類名。数値列は1〜12列。2〜8分類、各2件以上で合計240行まで。試料の分類演習用です。", { rows: 9, maxLength: 70000 }),
    ],
    advanced: [
      area("queries", "判定したい新しい試料", "見出し・分類名を除いた ID,数値1,数値2,… の順で50件まで。例　X01,28,5.1", { rows: 3, maxLength: 12000 }),
      select("criterion", "分割の評価基準", [["gini", "ジニ不純度"], ["entropy", "エントロピー（底2）"]]),
      ints("validation", "各分類から検証に回す割合（%）", 5, 50, 25, "四捨五入して最低1件を学習対象から外します。"),
      ints("depth", "分岐の最大深さ", 1, 6, 4),
      ints("leaf", "各葉に残す最小件数", 1, 40, 2),
      num("gain", "各節点で必要な不純度の減少量", 0, 1, { initial: "0.0001", hint: "0では直後に不純度が減らない分岐も許します。" }),
      seed,
    ],
    example: {
      data: "試料,温度,振動,運転状態\nA01,22,1.8,通常\nA02,24,1.2,通常\nA03,30,1.6,通常\nA04,26,2.0,通常\nA05,27,1.4,通常\nA06,35,2.1,通常\nB01,44,2.2,発熱\nB02,46,1.7,発熱\nB03,39,1.7,発熱\nB04,40,2.4,発熱\nB05,49,3.1,発熱\nB06,45,1.9,発熱\nC01,26,4.9,振動大\nC02,36,5.2,振動大\nC03,30,4.3,振動大\nC04,41,3.8,振動大\nC05,31,5.4,振動大\nC06,28,4.6,振動大",
      queries: "X01,28,5.1\nX02,46,2.4", criterion: "gini", validation: "25", depth: "4", leaf: "2", gain: "0.0001", seed: "137",
    },
  }, v => {
    const { ids, samples, names, classes } = matrix(v.data, true);
    const labels = [...new Set(classes)].sort();
    if (labels.length < 2 || labels.length > 8) throw new Error("分類名は2〜8種類です。");
    const codes = classes.map(label => labels.indexOf(label));
    const { train, test } = stratify(classes, labels, v.validation, generator(v.seed));
    if (v.leaf > train.length) throw new Error("最小件数が学習用のデータ数を超えています。");
    const { nodes, importance } = buildTree(samples, codes, labels.length, train, v);
    const confusion = labels.map(() => zeros(labels.length));
    const traced = [], results = [];
    let correctTrain = 0;
    function classify(id, row, actual, section) {
      const trace = predictTree(nodes, row);
      const route = trace.path.map(n => n + 1).join("→");
      const predicted = labels[trace.prediction];
      traced.push({ id, row, section, actual, ...trace });
      results.push([id, section, actual < 0 ? dash : labels[actual], predicted, trace.fraction * 100, route]);
      return trace.prediction;
    }
    if (v.queries) {
      const used = new Set(ids);
      rows(v.queries, "新規試料", 50).forEach((line, i) => {
        const [id, ...columns] = split(line);
        token(id, "新規ID");
        if (columns.length !== names.length) throw new Error("新規試料の数値列は" + names.length + "列です。分類名は含めません。");
        if (used.has(id)) throw new Error("新規ID「" + id + "」が別の行と重複しています。");
        used.add(id);
        classify(id, numbers(columns, "新規試料の" + (i + 1) + "行目"), -1, "新規");
      });
    }
    for (const i of test) {
      const prediction = classify(ids[i], samples[i], codes[i], "検証");
      confusion[codes[i]][prediction]++;
    }
    for (const i of train) if (classify(ids[i], samples[i], codes[i], "学習") === codes[i]) correctTrain++;
    const scores = labels.map((name, i) => {
      const hits = confusion[i][i], positives = sum(confusion[i]), calls = sum(confusion.map(r => r[i]));
      return [name, positives, calls, calls ? hits / calls : dash, hits / positives, 2 * hits / (positives + calls)];
    });
    const accuracy = sum(confusion.map((r, i) => r[i])) / test.size;
    const total = sum(importance);
    const rules = nodes.map(n => [n.index + 1, n.depth, n.size, labels[n.prediction], n.impurity,
      names[n.variable] ?? dash, n.threshold === undefined ? dash : String(n.threshold),
      n.left === undefined ? dash : n.left + 1, n.right === undefined ? dash : n.right + 1, ...n.counts]);
    return {
      title: "数値による二分決定木と未学習データの判定",
      metrics: [["検証正解率", percent(accuracy)], ["学習正解率", percent(correctTrain / train.length)],
        ["検証マクロF1", fmt(mean(scores.map(r => r[5])), 5)], ["検証件数", test.size], ["葉の数", nodes.filter(n => n.variable === undefined).length]],
      text: (nodes.length === 1 ? "条件を満たす分岐がなく、多数派だけを予測しています。" : "") +
        "学習" + train.length + "件で作った同じ木を検証と新規判定に使います。分類の同数時は分類名の文字コード順です。",
      exhibit: { names, labels, nodes, traced },
      tables: [
        sheet("混同行列（検証のみ）", ["実際 ＼ 予測", ...labels], labels.map((name, i) => [name, ...confusion[i]])),
        sheet("検証時の分類別指標", ["分類", "実際", "予測", "適合率", "再現率", "F1"], scores),
        sheet("判定の詳細", ["試料", "用途", "実際", "予測", "葉内の支持率 %", "節点順"], results),
        sheet("分岐の規則と学習時の分類件数", ["番号", "深さ", "件数", "予測", "不純度", "変数", "しきい値", "以下", "超", ...labels], rules),
        sheet("変数の重要度", ["変数", "不純度減少の寄与", "全体比 %"], names.map((name, i) => [name, importance[i], total ? 100 * importance[i] / total : dash])),
      ],
      note: "支持率は到達した葉の学習データでの割合です。信頼度を保証しません。少数データや同じ対象の反復測定では検証値が偏ります。試料の分類演習専用で、個人の評価や実機制御には使用できません。",
    };
  });

  const families = {
    decay: { title: "指数緩和", formula: "y = C + A exp(−(x−xmin)/T)", params: ["C", "A", "T"] },
    sigmoid: { title: "ロジスティック", formula: "y = C + A / (1 + exp(−(x−M)/W))", params: ["C", "A", "M", "W"] },
    gaussian: { title: "ガウス型", formula: "y = C + A exp(−(x−M)²/(2W²))", params: ["C", "A", "M", "W"] },
  };

  // x を [0,1] に移し、幅は対数で扱う。∂f/∂θ を解析的に計算する。
  function basis(model, x, p) {
    const width = Math.exp(p.at(-1)), a = p[1];
    if (model === "decay") {
      const z = x / width, h = Math.exp(-z);
      return [1, h, a * h * z];
    }
    const z = (x - p[2]) / width;
    const h = model === "sigmoid" ? 1 / (1 + Math.exp(-z)) : Math.exp(-sq(z) / 2);
    const d = model === "sigmoid" ? -a * h * (1 - h) : a * h * z;
    return [1, h, d / width, d * z];
  }
  function observations(v) {
    let weighted;
    const pairs = rows(v.pairs, "測定値", 240).map((line, i) => {
      const s = split(line), name = "測定値の" + (i + 1) + "行目";
      if (i === 0) weighted = s.length === 3;
      if (s.length !== (weighted ? 3 : 2)) throw new Error(name + "の列数を確認してください。全行を2列または3列で統一します。");
      const x = numeric(s[0], name + "のx"), y = numeric(s[1], name + "のy");
      const w = weighted ? value(s[2], name + "の重み", 1e-5, 1e5) : 1;
      return { x, y, w };
    });
    const count = families[v.family].params.length;
    if (pairs.length <= count || new Set(pairs.map(p => p.x)).size < count) {
      throw new Error("このモデルには" + (count + 1) + "件以上で、異なるxが" + count + "種類以上必要です。");
    }
    const xmin = Math.min(...pairs.map(p => p.x));
    const xmax = Math.max(...pairs.map(p => p.x)), span = xmax - xmin;
    const mass = sum(pairs.map(p => p.w));
    const base = pairs[0].y;
    const offset = base + sum(pairs.map(p => p.w * (p.y - base))) / mass;
    const scale = Math.sqrt(sum(pairs.map(p => p.w * sq(p.y - offset))) / mass);
    if (scale <= 1e-13 * Math.abs(offset) || span <= 1e-13 * Math.abs(xmin)) {
      throw new Error("xとyに十分な変化が必要です。値が大きい場合は基準値を引くか、単位を変更してください。");
    }
    const data = pairs.map(p => ({ t: (p.x - xmin) / span, y: (p.y - offset) / scale, w: p.w / mass }));
    return { data, pairs, offset, scale, mass, span, xmin, xmax };
  }

  // 形状を仮定したときの最小二乗直線から C, A を得て、複数の初期値を比較する。
  function startingPoints(v, obs) {
    const { data, offset, scale, span, xmin } = obs;
    if (v.initials) {
      const p = numbers(split(v.initials), "初期値");
      if (p.length !== families[v.family].params.length) throw new Error("初期値の数を選択したモデルに合わせてください。");
      p[0] = (p[0] - offset) / scale;
      p[1] /= scale;
      if (p.length === 4) p[2] = (p[2] - xmin) / span;
      const width = p.at(-1) / span;
      if (width < 1e-4 || width > 1e4 || p.length === 4 && (p[2] < -1 || p[2] > 2)) {
        throw new Error("幅は観測範囲の0.0001〜10,000倍、中心は観測範囲から前後1区間以内にしてください。");
      }
      p[p.length - 1] = Math.log(width);
      return [p];
    }
    const estimates = [];
    for (const center of (v.family === "decay" ? [0] : [0.15, 0.5, 0.85])) {
      for (const width of (v.family === "decay" ? [0.02, 0.1, 0.3, 1, 4] : [0.06, 0.2, 0.5])) {
        const p = v.family === "decay" ? [0, 0, Math.log(width)] : [0, 0, center, Math.log(width)];
        const shape = data.map(d => basis(v.family, d.t, p)[1]);
        const average = sum(data.map((d, i) => d.w * shape[i]));
        const variance = sum(data.map((d, i) => d.w * sq(shape[i] - average)));
        if (variance < 1e-12) continue;
        p[1] = sum(data.map((d, i) => d.w * (shape[i] - average) * d.y)) / variance;
        p[0] = -p[1] * average;
        estimates.push(p);
      }
    }
    if (!estimates.length) throw new Error("初期値を計算できません。測定点の偏りや重みを確認してください。");
    return estimates;
  }
  function normalEquations(model, data, p) {
    const size = p.length, gram = seq(size, () => zeros(size)), gradient = zeros(size);
    let loss = 0;
    for (const sample of data) {
      const J = basis(model, sample.t, p);
      const residual = sample.y - (p[0] + p[1] * J[1]);
      loss += sample.w * sq(residual);
      for (let i = 0; i < size; i++) {
        gradient[i] += sample.w * J[i] * residual;
        for (let j = 0; j <= i; j++) gram[i][j] += sample.w * J[i] * J[j];
      }
    }
    for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) gram[i][j] = gram[j][i];
    return { loss, gram, gradient };
  }
  function lm(v, data, start) {
    let p = start, state = normalEquations(v.family, data, p), lambda = 0.001;
    let status = "反復上限", converged = false;
    const history = [state.loss];
    for (let cycle = 0; cycle < v.iterations; cycle++) {
      if (state.gradient.every((g, i) => Math.abs(g) <= 1e-9 * Math.sqrt(state.gram[i][i] + 1e-16))) {
        converged = true;
        status = "勾配基準で収束";
        break;
      }
      const adjusted = state.gram.map((row, i) => row.map((x, j) => i === j ? x + lambda * (x + 1e-8) : x));
      const solve = factor(adjusted);
      if (!solve) { status = "行列が不安定"; break; }
      const delta = solve(state.gradient);
      const candidate = p.map((x, j) => x + delta[j]);
      if (candidate.length === 4) candidate[2] = clamp(candidate[2], -1, 2);
      candidate[p.length - 1] = clamp(candidate.at(-1), Math.log(1e-4), Math.log(1e4));
      const next = normalEquations(v.family, data, candidate);
      if (next.loss < state.loss) {
        state = next;
        p = candidate;
        lambda = Math.max(1e-12, lambda / 3);
      } else lambda *= 10;
      history.push(state.loss);
      if (lambda > 1e12) { status = "改善が停止"; break; }
    }
    const edge = (p.length === 4 && (p[2] <= -1 || p[2] >= 2)) || Math.abs(p.at(-1)) >= Math.log(1e4) - 1e-9;
    if (edge) { status = "推定範囲の端"; converged = false; }
    return { p, state, history, status, converged };
  }
  function inferErrors(fit, n) {
    if (!fit.converged) return null;
    const solve = factor(fit.state.gram), count = fit.p.length;
    if (!solve) return null;
    const variance = fit.state.loss / (n - count);
    // 変数の単位に依存しない尺度で、情報行列のほぼ特異な場合を除く。
    const inv = seq(count, i => solve(seq(count, j => +(i === j))));
    if (inv.some((r, i) => !Number.isFinite(r[i]) || r[i] <= 0 || r[i] * fit.state.gram[i][i] > 1e9)) return null;
    return inv.map(r => r.map(x => x * variance));
  }

  register({
    id: "curve-fit", title: "非線形回帰とパラメータ推定",
    description: "指数緩和・ロジスティック・ガウス型の曲線を測定値に当てはめ、残差や推定の不確かさ、反復の収束を調べます。",
    keywords: "最小二乗法 モデル同定 実験データ LM法 Levenberg Marquardt 残差分析",
    action: "曲線を当てはめて収束を確認",
    fields: [
      select("family", "モデル", Object.entries(families).map(([key, m]) => [key, m.title + "　" + m.formula])),
      area("pairs", "観測データ", "x,y または x,y,重み の形式で全行を統一。見出しなし、最大240件。重みは正の数で、通常は省略します。", { rows: 8, maxLength: 24000 }),
    ],
    advanced: [
      input("initials", "初期値を固定して1回だけ試す", { hint: "指数は C,A,T。他は C,A,M,W の順にカンマ区切り。TとWは正。空欄で複数の初期値から自動選択。" }),
      ints("iterations", "初期値ごとの反復上限", 1, 150, 80),
      input("predict", "曲線から推定する x", { hint: "観測範囲内で最大30点。例　0.5,2.5,5.5" }),
    ],
    example: { family: "decay", pairs: "0,80.4\n1,65.6\n2,53.2\n3,46.7\n4,40.9\n5,36.5\n6,34.5\n7,32.2\n8,30.8\n9,29.9\n10,29.5\n12,28.3", initials: "", iterations: "80", predict: "0.5,2.5,5.5" },
  }, v => {
    const model = families[v.family], obs = observations(v);
    const { data, pairs, scale, offset, mass, xmin, xmax, span } = obs;
    const requested = v.predict ? split(v.predict) : [];
    if (requested.length > 30) throw new Error("曲線から推定するxは30点までです。");
    const query = requested.map(s => value(s, "推定するx", xmin, xmax));
    const trials = startingPoints(v, obs).map(p => lm(v, data, p));
    const fit = trials.reduce((a, b) => b.state.loss < a.state.loss ? b : a);
    const { p, state, history } = fit;
    const width = Math.exp(p.at(-1)) * span;
    const params = [offset + scale * p[0], scale * p[1], ...(p.length === 4 ? [xmin + p[2] * span] : []), width];
    const units = [scale, scale, ...(p.length === 4 ? [span] : []), width];
    const covariance = inferErrors(fit, pairs.length);
    const estimation = model.params.map((name, i) =>
      [name, params[i], covariance ? units[i] * Math.sqrt(covariance[i][i]) : dash]);
    function evaluate(x) {
      const grad = basis(v.family, (x - xmin) / span, p);
      const y = params[0] + params[1] * grad[1];
      const se = covariance ? scale * Math.sqrt(Math.max(0, dot(grad, covariance.map(row => dot(row, grad))))) : dash;
      return [x, y, se];
    }
    const predictions = query.map(evaluate);
    const fitted = pairs.map(({ x, y, w }) => {
      const prediction = evaluate(x)[1], residual = y - prediction;
      return [x, y, prediction, residual, w, w * sq(residual)];
    });
    // 等間隔のスライダーに加え、幅が狭いピークと急な変化の近くを細かく描く。
    const curve = seq(121, i => evaluate(i === 120 ? xmax : xmin + span * i / 120));
    const center = p.length === 4 ? params[2] : xmin;
    const detail = width < span / 20 ? seq(129, i => center + width * (i - 64) / 8)
      .filter(x => x >= xmin && x <= xmax).map(evaluate) : [];
    const sse = loss => loss * mass * sq(scale);
    const trace = history.map(sse);
    const tables = [sheet("推定値と局所線形近似の標準誤差", ["パラメータ", "推定値", "標準誤差"], estimation)];
    if (predictions.length) tables.push(sheet("指定点での平均応答", ["x", "推定値", "標準誤差"], predictions));
    tables.push(
      sheet("実測と残差", ["x", "実測 y", "回帰値", "残差", "重み", "重み×残差²"], fitted),
      sheet("初期値ごとの推移", ["試行", "初期二乗和", "最終二乗和", "反復", "終了理由", "採用"], trials.map((t, i) =>
        [i + 1, sse(t.history[0]), sse(t.state.loss), t.history.length - 1, t.status, t === fit ? "○" : ""])),
      sheet("採用した試行の反復履歴", ["反復", "重み付き残差二乗和"], trace.map((y, i) => [i, y])),
    );
    return {
      title: model.title + "の重み付き非線形最小二乗法",
      metrics: [["状態", fit.status], ["重み付き R²", fmt(1 - state.loss, 6)], ["重み付き RMSE", fmt(Math.sqrt(state.loss) * scale, 6)],
        ["試行", trials.length + "通り"]],
      text: model.formula + (v.family === "decay" ? "（xmin = " + xmin + "）" : "") + "。\n" +
        (fit.converged ? "最小の残差二乗和を得た試行を表示します。" : "収束を確認できません。暫定値です。モデル、初期値、観測範囲を見直してください。") +
        (covariance ? "" : "パラメータの識別や収束に不確かさがあるため標準誤差を省略しています。"),
      exhibit: { fitted, curve, detail, trace, status: fit.status },
      tables,
      note: "残差は実測−回帰値です。重みは誤差分散に反比例し、誤差は互いに独立と仮定します。標準誤差は解の近くで線形近似した目安です。局所解の可能性があり、決定係数だけでモデルを選ばないでください。",
    };
  });

  Object.defineProperty(tools, "factor", { value: factor });
  if (node) module.exports = tools;
  else window.manabi.models = tools;
})();
