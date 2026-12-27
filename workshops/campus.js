(function () {
  "use strict";

  const extensions = {};
  const number = (key, label, min, max, initial = "", step = "any") =>
    ({ key, label, type: "number", min, max, initial, step, optional: true });
  const integer = (key, label, min, max, initial = "") => number(key, label, min, max, initial, 1);
  const list = (key, label, hint) =>
    ({ key, label, hint, type: "textarea", rows: 3, maxLength: 6000, optional: true });
  const table = (title, headers, rows) => ({ title, headers, rows });
  const fmt = n => Number(n.toPrecision(10));
  const percent = fraction => fmt(100 * fraction) + "%";

  function numeric(token, label, min, max, step) {
    const n = Number(token);
    if (!/^[+-]?(?:\d*\.?\d+|\d+\.)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(n)
        || n < min || n > max || (step === 1 && !Number.isInteger(n))
        || (n === 0 && /[1-9]/.test(token.split(/e/i)[0]))) {
      throw new Error(`${label}は${min}〜${max}の${step === 1 ? "整数" : "数値"}で入力してください。`);
    }
    return n;
  }

  // 1列なら数値リスト、複数列なら各行を同じ形式で読み込む。
  function series(raw, label, min, max, limit, step = "any") {
    if (!raw) return [];
    const cells = raw.normalize("NFKC").split(/\s*[,、]\s*|\s+/);
    if (cells.length > limit) throw new Error(`${label}は${limit}個まで入力できます。`);
    return cells.map((token, i) => numeric(token, `${label}の${i + 1}番目`, min, max, step));
  }

  function records(raw, label, limits, limit = 20) {
    if (!raw) return [];
    const lines = raw.normalize("NFKC").split(/\r?\n/);
    if (lines.length > limit) throw new Error(`${label}は${limit}行までです。`);
    return lines.map((line, i) => {
      const cells = line.split(/[,、\t]/.test(line) ? /[,、\t]/ : / +/).map(s => s.trim());
      if (cells.length !== limits.length) throw new Error(`${label}の${i + 1}行目は${limits.length}列で入力してください。`);
      return cells.map((token, j) => numeric(token, `${label}の${i + 1}行${j + 1}列目`, ...limits[j]));
    });
  }

  function define(id, summary, fields, example, refine) {
    extensions[id] = {
      summary, fields, example,
      refine(values, result, tool) {
        const parsed = { ...values };
        for (const field of fields) {
          const { key, type, label, initial, min, max, step } = field;
          const input = values[key] ?? "";
          if (typeof input !== "string" || input.length > (field.maxLength || 100)) {
            throw new Error(label + "の形式か長さを確認してください。");
          }
          const raw = input.trim() || initial || "";
          parsed[key] = type === "number" ? (raw ? numeric(raw, label, min, max, step) : null) : raw;
          if (type === "select" && !field.options.some(([value]) => value === raw)) {
            throw new Error(label + "を選んでください。");
          }
        }
        result.tables ??= [];
        for (const t of result.tables) t.title ||= tool.title + "の内訳";
        refine(parsed, result, tool);
        return result;
      }
    };
  }

  const sheets = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841] };
  define("scale", "部品の外形が用紙に収まる尺度と向きを探し、複数の寸法をまとめて換算します。", [
    number("height", "外形の高さ（換算前と同じ単位、mm）", 0.000001, 1e9),
    { key: "sheet", label: "用紙", type: "select", options: Object.keys(sheets).map(k => [k, k]), initial: "A4", optional: true },
    number("margin", "用紙の四辺に取る余白（mm）", 0, 100, "15"),
    list("dimensions", "ほかの寸法（mm）", "同じ尺度で換算する値を空白か改行で区切ります。100個まで。")
  ], { height: "95", sheet: "A4", margin: "20", dimensions: "12 28 64 125" }, (v, r) => {
    const ratio = Number(v.drawing) / Number(v.real);
    const convert = v.direction === "draw" ? ratio : 1 / ratio;
    const lengths = [Number(v.length), ...series(v.dimensions, "寸法", 0.000001, 1e9, 100)];
    r.tables.push(table("寸法の対応表", ["番号", "換算前（mm）", "換算後（mm）"],
      lengths.map((x, i) => [i + 1, x, fmt(x * convert)])));
    if (v.height === null) return;
    const actual = v.direction === "draw" ? 1 : 1 / ratio;
    const width = Number(v.length) * actual;
    const height = v.height * actual;
    const [short, long] = sheets[v.sheet].map(side => side - v.margin * 2);
    const rows = [["縦", short, long], ["横", long, short]].map(([direction, x, y]) => {
      const limit = Math.min(x / width, y / height);
      const options = [[10, 1], [5, 1], [2, 1], [1, 1], [1, 2], [1, 5], [1, 10], [1, 20], [1, 50], [1, 100], [1, 200], [1, 500], [1, 1000]];
      const best = options.find(([a, b]) => a / b <= limit * (1 + 1e-14));
      return [direction, fmt(x), fmt(y), ratio <= limit * (1 + 1e-14) ? "収まる" : "はみ出す",
        best ? best.join("：") : "候補なし"];
    });
    r.tables.push(table(v.sheet + "の配置比較", ["向き", "有効幅 mm", "有効高 mm", "指定尺度", "最大の候補"], rows));
    r.metrics.push(["図面の幅 × 高さ", `${fmt(width * ratio)} × ${fmt(height * ratio)} mm`]);
    r.note += " 換算前の長さを外形の幅とし、高さも同じ向きに換算します。尺度候補は10：1〜1：1000の13種。寸法線・表題欄のスペースは余白に含めてください。";
    r.tasks = ["用紙の向きと尺度を決める", "寸法線と表題欄が重ならないか確認する", "実寸で試し刷りし、基準寸法を測る"];
  });

  define("fit", "必要な寸法差から軸径の範囲を逆算し、測った穴と軸を組ごとに検査します。", [
    integer("minGap", "必要な最小差（穴 − 軸、μm）", -2e6, 2e6),
    integer("maxGap", "許容する最大差（穴 − 軸、μm）", -2e6, 2e6),
    list("inspections", "実測した穴径と軸径（mm）", "1行に1組、穴径,軸径 の順。小数第3位まで、100組まで。")
  ], { minGap: "5", maxGap: "35", inspections: "30.010,29.990\n30.022,29.985\n30.020,29.981" }, (v, r) => {
    const base = Math.round(Number(v.base) * 1000);
    const [hMin, hMax, sMin, sMax] = ["holeMin", "holeMax", "shaftMin", "shaftMax"].map(k => base + Number(v[k]));
    if ((v.minGap === null) !== (v.maxGap === null) || v.minGap > v.maxGap) {
      throw new Error("最小差と最大差は両方指定し、最小差を最大差以下にしてください。");
    }
    const target = v.minGap !== null;
    const mm = x => (x / 1000).toFixed(3);
    if (target) {
      const lower = Math.max(1, hMax - v.maxGap);
      const upper = hMin - v.minGap;
      const feasible = lower <= upper;
      const ok = feasible && sMin >= lower && sMax <= upper;
      r.metrics.push(["現在の公差で全組が目標内か", ok ? "目標内" : "保証できない"]);
      r.tables.push(table("穴の許容範囲を変えない場合", ["軸径の下限 mm", "軸径の上限 mm", "軸の最大公差 μm"],
        [feasible ? [mm(lower), mm(upper), upper - lower] : ["条件を満たす軸なし", "—", "—"]]));
      r.note += " 軸径は最大穴径 − 最大差以上、最小穴径 − 最小差以下が条件です。最小の正の軸径は0.001 mmとします。";
    }
    const measured = records(v.inspections, "実測値", [[0.001, 101000], [0.001, 101000]], 100);
    if (!measured.length) return;
    const revisit = [];
    const rows = measured.map(([hole, shaft], i) => {
      const h = Math.round(hole * 1000);
      const s = Math.round(shaft * 1000);
      if (h / 1000 !== hole || s / 1000 !== shaft) throw new Error(`実測値の${i + 1}行目は小数第3位までにしてください。`);
      const issues = [];
      if (h < hMin || h > hMax) issues.push("穴");
      if (s < sMin || s > sMax) issues.push("軸");
      if (target && (h - s < v.minGap || h - s > v.maxGap)) issues.push("寸法差");
      if (issues.length) revisit.push(`${i + 1}組目の${issues.join("・")}を再確認する`);
      return [i + 1, mm(h), mm(s), h - s, issues.length ? issues.join("・") + "が範囲外" : "範囲内"];
    });
    r.tables.push(table("実測検査", ["組", "穴径 mm", "軸径 mm", "差 μm", "判定"], rows));
    r.metrics.push(["要確認", `${revisit.length} / ${rows.length} 組`]);
    if (revisit.length) r.tasks = revisit;
  });

  function percentile(sorted, p) {
    const pos = (sorted.length - 1) * p;
    const i = Math.floor(pos);
    return sorted[i] + (sorted[i + 1] - sorted[i]) * (pos - i);
  }

  define("statistics", "測定値の分布を可視化し、外れ値候補と許容範囲を外れた測定を別々に確認します。", [
    integer("bins", "ヒストグラムの階級数", 1, 20, "6"),
    number("lower", "許容下限", -1e12, 1e12), number("upper", "許容上限", -1e12, 1e12)
  ], { bins: "5", lower: "10.09", upper: "10.14" }, (v, r) => {
    if (v.lower !== null && v.upper !== null && v.lower > v.upper) throw new Error("許容下限は上限以下にしてください。");
    const data = v.samples.trim().replaceAll("，", ",").split(/\s*,\s*|\s+/).map(Number);
    const sorted = [...data].sort((x, y) => x - y);
    const q1 = percentile(sorted, 0.25);
    const q3 = percentile(sorted, 0.75);
    const limit = 1.5 * (q3 - q1);
    const start = sorted[0];
    const end = sorted.at(-1);
    const boundaries = [start];
    const width = (end - start) / v.bins;
    for (let i = 1; i < v.bins; i++) {
      // 0.1 + 0.2 のような二進表現の誤差で、境界上の値が下の階級に入らないようにする。
      const boundary = start + width * i;
      const decimal = Number(boundary.toPrecision(15));
      const x = Math.abs(decimal - boundary) <= width * 1e-9 ? decimal : boundary;
      if (x > boundaries.at(-1) && x < end) boundaries.push(x);
    }
    const counts = boundaries.map(() => 0);
    let outside = 0;
    let unusual = 0;
    const flagged = [];
    data.forEach((x, i) => {
      const bin = boundaries.findLastIndex(lower => x >= lower);
      counts[bin]++;
      const anomaly = x < q1 - limit || x > q3 + limit;
      const reject = (v.lower !== null && x < v.lower) || (v.upper !== null && x > v.upper);
      if (reject) outside++;
      if (anomaly) unusual++;
      if (reject || anomaly) flagged.push([i + 1, x, anomaly ? "候補" : "—", reject ? "範囲外" : "—"]);
    });
    const histogram = counts.map((n, i) => [i + 1, boundaries[i], boundaries[i + 1] ?? end, n, percent(n / data.length)]);
    r.tables.push(table("分布の目安", ["第1四分位数", "第3四分位数", "外れ値の下側境界", "上側境界"],
      [[q1, q3, q1 - limit, q3 + limit].map(fmt)]),
    table("階級別の度数（上端は最後の階級だけ含む）", ["階級", "下端", "上端", "件数", "割合"], histogram));
    r.bars = { title: "階級別の度数", unit: "件", rows: counts.map((n, i) => [`階級${i + 1}`, n]) };
    r.metrics.push(["外れ値候補", unusual + " 件"]);
    if (v.lower !== null || v.upper !== null) r.metrics.push(["許容範囲外", outside + " 件"]);
    if (flagged.length) {
      r.tables.push(table(`再確認する測定（全${flagged.length}件、先頭100件）`,
        ["入力順", "測定値", "外れ値", "許容範囲"], flagged.slice(0, 100)));
      r.tasks = ["記録・単位・機器の設定を照合する", "再測定の要否とその理由を記録する"];
    }
    r.note += " 四分位数は両端を含む線形補間です。中央50%の幅の1.5倍を上下に広げ、外側の値を候補としました。自動除外はしません。";
  });

  define("demand", "予算や価格を変えたときの最適消費量と、元の満足度を保つために必要な予算を計算します。", [
    list("scenarios", "別の予算と単価（円）", "1行に 予算,Xの単価,Yの単価。20案まで。"),
    number("targetUtility", "目標効用", 1e-9, 1e12)
  ], { scenarios: "1200,200,120\n1500,150,150", targetUtility: "6" }, (v, r) => {
    const a = Number(v.share);
    const m = Number(v.budget);
    const px = Number(v.priceX);
    const py = Number(v.priceY);
    const cases = [[m, px, py], ...records(v.scenarios, "別案", [[1, 1e9], [0.01, 1e9], [0.01, 1e9]])];
    const perYen = (p, q) => (a / p) ** a * ((1 - a) / q) ** (1 - a);
    const utility = m * perYen(px, py);
    const effect = [];
    const rows = cases.map(([budget, p, q], i) => {
      const unit = perYen(p, q);
      const label = i ? "案" + i : "現在";
      const x = a * budget / p;
      const compensated = i ? m * ((p / px) ** a * (q / py) ** (1 - a)) : m;
      const hicksX = a * compensated / p;
      effect.push([label, fmt(compensated), fmt(compensated - budget), fmt(hicksX - a * m / px),
        fmt(x - hicksX), fmt(x - a * m / px)]);
      return [label, budget, p, q, fmt(x), fmt((1 - a) * budget / q), fmt(budget * unit)];
    });
    r.tables.push(table("条件ごとの需要", ["条件", "予算", "X価格", "Y価格", "X数量", "Y数量", "効用"], rows),
      table("基準効用を保つ予算と財Xの数量変化", ["条件", "必要予算", "必要額 − 予算", "代替効果", "所得効果", "変化計"], effect));
    if (v.targetUtility !== null) {
      const target = cases.map(([budget, p, q], i) => {
        const needed = v.targetUtility / perYen(p, q);
        return [rows[i][0], fmt(needed), fmt(a * needed / p), fmt((1 - a) * needed / q), fmt(needed - budget)];
      });
      r.tables.push(table("目標効用 " + v.targetUtility + " の最小支出", ["条件", "必要予算", "X数量", "Y数量", "必要額 − 予算"], target));
    }
    r.note += ` ヒックス分解では現在の効用 ${fmt(utility)} を保って価格だけを変えます。そこから各案への数量差を所得効果とし、予算変更も含めます。金額は円です。`;
  });

  define("growth", "複数期の実質GDPを比較し、目標の実質成長率に必要な次期名目GDPを逆算します。", [
    list("periods", "今期より後の名目GDPとデフレーター", "同じ間隔の期間を古い順に、1行に 名目GDP,デフレーター。28期まで。"),
    number("targetGrowth", "次期の目標実質成長率（%）", -99.99, 10000, "2"),
    number("nextIndex", "次期に想定するデフレーター", 0.01, 1e6)
  ], { periods: "556,107\n580,110", targetGrowth: "2", nextIndex: "113" }, (v, r) => {
    const periods = [[Number(v.previous), Number(v.before)], [Number(v.current), Number(v.after)],
      ...records(v.periods, "追加期間", [[0.0001, 1e12], [0.01, 1e6]], 28)];
    const real = periods.map(([amount, index]) => amount * 100 / index);
    const growth = ratio => percent(Math.abs(ratio - 1) < 4 * Number.EPSILON ? 0 : ratio - 1);
    const rows = periods.map(([amount, index], i) => [
      i === 0 ? "前期" : i === 1 ? "今期" : `今期＋${i - 1}期`, amount, index, fmt(real[i]),
      i ? growth(real[i] / real[i - 1]) : "—", growth(real[i] / real[0])
    ]);
    r.tables.push(table("実質GDPの推移", ["期間", "名目GDP", "指数", "実質GDP", "直前期比", "前期からの累計"], rows));
    r.bars = { title: "実質GDP", unit: "", rows: rows.map(row => [row[0], row[3]]) };
    const last = real.at(-1);
    const average = (last / real[0]) ** (1 / (real.length - 1));
    r.metrics.push(["全区間の幾何平均成長率", growth(average)]);
    const target = last * (1 + v.targetGrowth / 100);
    const index = v.nextIndex ?? periods.at(-1)[1];
    const estimates = [0.98, 1, 1.02].map(factor => {
      const amount = target * index * factor / 100;
      return [fmt(index * factor), fmt(target), fmt(amount), growth(amount / periods.at(-1)[0])];
    });
    r.tables.push(table(`最終期の次に実質 ${v.targetGrowth}% 成長する条件`,
      ["想定指数", "目標実質GDP", "必要名目GDP", "必要名目成長率"], estimates));
    r.note += " 逆算の基準は入力した最後の期です。想定指数の上下2％も比較します。未指定なら最終期の指数を用います。";
  });

  function milestones(due, lead) {
    const date = new Date(due + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(date.getTime())
        || date.toISOString().slice(0, 10) !== due || due < "1901-01-01") {
      throw new Error("提出日は1901年以降の実在する日を指定してください。");
    }
    return [[lead, "構成と参考文献を整理"], [Math.ceil(lead / 2), "初稿を確認"], [0, "レポートを提出"]]
      .map(([days, title]) => ({
        title, description: "レポートの提出準備",
        date: new Date(date.getTime() - days * 86400000).toISOString().slice(0, 10)
      }));
  }

  define("report", "長い文や行ごとの文字数を確認し、提出日から逆算した日程をカレンダーに保存できます。", [
    integer("sentenceLimit", "長文として確認する文字数", 10, 1000, "80"),
    { key: "deadline", label: "提出日", type: "date", optional: true },
    integer("leadDays", "提出の何日前から準備するか", 2, 180, "7")
  ], { sentenceLimit: "25", deadline: "2027-06-28", leadDays: "7" }, (v, r) => {
    const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });
    const sentences = new Intl.Segmenter("ja", { granularity: "sentence" });
    const lines = v.body.trim().split(/\r\n?|\n/);
    const long = [];
    const totals = [];
    const block = Math.ceil(lines.length / 30);
    lines.forEach((line, i) => {
      if (!(i % block)) totals.push([i + 1, Math.min(lines.length, i + block), 0, 0, 0]);
      const row = totals.at(-1);
      for (const { segment } of sentences.segment(line)) {
        const chars = [...graphemes.segment(segment)].map(g => g.segment);
        const size = v.mode === "spaces" ? chars.length : chars.filter(c => !/^\s+$/u.test(c)).length;
        row[2] += size;
        if (!segment.trim()) continue;
        row[3]++;
        if (size >= v.sentenceLimit) {
          row[4]++;
          long.push([i + 1, row[3], size, chars.slice(0, 30).join("") + (chars.length > 30 ? "…" : "")]);
        }
      }
    });
    r.tables.push(table("行ごとの文章量", ["開始行", "終了行", "字数", "文の数", "長文"], totals));
    r.bars = { title: "文章量の配分", unit: "字", rows: totals.map(([start, end, count]) =>
      [start === end ? start + "行" : `${start}〜${end}行`, count]) };
    if (long.length) {
      r.tables.push(table(`${v.sentenceLimit}字以上の文（全${long.length}件、先頭50件）`,
        ["行", "区間内の文番号", "文字数", "冒頭"], long.slice(0, 50)));
    }
    r.tasks = ["課題で求められた問いに答えているか確認する", "引用箇所と参考文献を照合する",
      "数値の単位と図表番号を確認する", "指定のファイル形式と提出先を確認する"];
    if (long.length) r.tasks.unshift(`${long.length}件の長い文を読み直し、必要なら文を分ける`);
    if (v.deadline) {
      r.events = milestones(v.deadline, v.leadDays);
      r.tables.push(table("提出までの日程", ["日付", "作業"], r.events.map(e => [e.date, e.title])));
    }
    r.note += " 行番号は本文前後の空白を除いた後のものです。各行を句読点などで文に分け、長さを点検します。日程は休日を含む暦日で逆算します。";
  });

  // t = √ν tan θ と置くと密度は cos(θ)^(ν−1) に比例する。
  // 0からθまでの積分を漸化式で求め、両側95%の境界を二分探索する。
  function tCritical95(df) {
    function integral(theta) {
      const sin = Math.sin(theta);
      const cos = Math.cos(theta);
      let area = df % 2 ? theta : sin;
      for (let m = df % 2 ? 2 : 3; m < df; m += 2) {
        area = (sin * cos ** (m - 1) + (m - 1) * area) / m;
      }
      return area;
    }
    let lower = 0;
    let upper = Math.PI / 2;
    const threshold = 0.95 * integral(upper);
    for (let i = 0; i < 50; i++) {
      const mid = (lower + upper) / 2;
      if (integral(mid) < threshold) lower = mid;
      else upper = mid;
    }
    return Math.sqrt(df) * Math.tan((lower + upper) / 2);
  }

  define("regression", "新しいxでの予測区間と、測定したyから逆算したxを求め、外挿や影響の大きな観測を確認します。", [
    list("predictX", "予測したい x", "空白や改行で区切ります。30個まで。"),
    list("calibrateY", "逆算したい y", "検量線から x を求めます。空白や改行で区切り、30個まで。")
  ], { predictX: "2.5 4.5 8", calibrateY: "5 10" }, (v, r) => {
    const predictX = series(v.predictX, "予測するx", -1e9, 1e9, 30);
    const calibrateY = series(v.calibrateY, "逆算するy", -1e9, 1e9, 30);
    const { slope, points, line } = r.plot;
    const [lo, hi] = line.map(([x]) => x);
    const n = points.length;
    const [x0, y0] = points[0];
    const dx = points.reduce((s, [x]) => s + (x - x0), 0) / n;
    const dy = points.reduce((s, [, y]) => s + (y - y0), 0) / n;
    const centered = x => (x - x0) - dx;
    const sxx = points.reduce((s, [x]) => s + centered(x) ** 2, 0);
    const leverage = x => 1 / n + centered(x) ** 2 / sxx;
    const predicted = x => y0 + (dy + slope * centered(x));
    const range = x => x < lo || x > hi ? "外挿" : "範囲内";
    const errors = points.map(([x, y]) => (y - y0) - dy - slope * centered(x));
    const sse = errors.reduce((s, e) => s + e * e, 0);
    const sigma = n > 2 ? Math.sqrt(sse / (n - 2)) : null;
    const critical = n > 2 ? tCritical95(n - 2) : null;
    if (n > 2) {
      r.metrics.push(["残差標準誤差", fmt(sigma)]);
      const width = critical * sigma / Math.sqrt(sxx);
      r.tables.push(table("傾きの推定", ["傾き", "標準誤差", "95%下限", "95%上限"],
        [[slope, sigma / Math.sqrt(sxx), slope - width, slope + width].map(fmt)]));
    }
    if (predictX.length) {
      const rows = predictX.map(x => {
        const y = predicted(x);
        const interval = k => {
          if (sigma === null) return "算出不可";
          const width = critical * sigma * Math.sqrt(leverage(x) + k);
          return `${fmt(y - width)} 〜 ${fmt(y + width)}`;
        };
        return [x, fmt(y), interval(0), interval(1), range(x)];
      });
      r.tables.push(table("指定したxでの推定", ["x", "予測値", "平均の95%信頼区間", "個別の95%予測区間", "範囲"], rows));
    }
    if (calibrateY.length) {
      const rows = calibrateY.map(y => {
        if (!slope) return [y, "傾きが0", "逆算不可"];
        const x = x0 + (dx + ((y - y0) - dy) / slope);
        return Number.isFinite(x) ? [y, fmt(x), range(x)] : [y, "数値範囲外", "逆算不可"];
      });
      r.tables.push(table("回帰直線からの逆算", ["y", "対応するx", "範囲"], rows));
    }
    if (n > 2) {
      const resolution = 32 * Number.EPSILON * Math.max(...points.map(([, y]) => Math.abs(y - y0)));
      const diagnostics = points.map(([x], i) => {
        const h = leverage(x);
        const d = sigma > resolution && h < 1 - 1e-12 ? (errors[i] / sigma) ** 2 * h / (2 * (1 - h) ** 2) : null;
        const flags = [];
        if (h > 4 / n || h >= 1 - 1e-12) flags.push("高いレバレッジ");
        if (d > 4 / n) flags.push("影響大");
        return [i + 1, x, fmt(h), d === null ? "—" : fmt(d), flags.join("・")];
      }).filter(row => row[4]);
      if (diagnostics.length) {
        r.tables.push(table("再確認する観測", ["行", "x", "レバレッジ", "Cookの距離", "目安"], diagnostics));
        r.tasks = diagnostics.map(([i]) => `${i}行目の入力と測定条件を原記録と照合する`);
      }
    }
    r.note += " 区間推定は独立・等分散の正規誤差を仮定し、3点以上で表示します。4/nを超えるレバレッジやCookの距離などは再確認の目安です。観測を自動除外しません。逆算は直線の点推定で、外挿や小さな傾きには注意してください。";
  });

  define("unit-converter", "複数の測定値と許容幅を同じ単位系に換算し、結果の有効数字をそろえます。", [
    list("batch", "追加する測定値", "入力と同じ単位を使い、空白や改行で区切ります。50個まで。"),
    number("tolerance", "共通の許容幅（±、換算前の単位）", 0, 1e12),
    integer("significant", "追加表の有効数字", 1, 12, "5")
  ], { batch: "1.2 2.8 3.5", tolerance: "0.05", significant: "4" }, (v, r, tool) => {
    const { category, factors } = tool.factorsFor(v.unit);
    const values = [Number(v.quantity), ...series(v.batch, "測定値", category === "密度" ? 0 : -1e12, 1e12, 50)];
    if (category === "密度" && values.some(x => x < v.tolerance)) {
      throw new Error("許容幅を引くと密度が負になります。測定値と許容幅を確認してください。");
    }
    const digits = n => n.toPrecision(v.significant);
    const rows = values.flatMap((x, i) => factors.map(([unit, factor]) => {
      const core = [i + 1, x, unit, digits(x * factor)];
      if (v.tolerance === null) return core;
      return [...core, digits((x - v.tolerance) * factor), digits((x + v.tolerance) * factor)];
    }));
    const headers = ["番号", "入力 " + v.unit, "出力単位", "換算値"];
    if (v.tolerance !== null) headers.push("下限", "上限");
    r.tables.push(table("測定値ごとの換算表", headers, rows));
    r.note += " 追加表は換算後に指定した有効数字に丸めます。上下限は丸める前の入力値に許容幅を加減して換算します。表示値だけで合否を決めないでください。";
  });

  define("rotation", "減速比と伝達効率を変えて出力軸を比較し、目標トルクに必要な入力動力を逆算します。", [
    list("gears", "減速比と効率（%）", "1行に 入力回転数÷出力回転数,効率。各案は独立です。20案まで。"),
    number("targetTorque", "出力軸で必要なトルク（N·m）", 0, 1e9)
  ], { gears: "2,95\n4,90\n8,85", targetTorque: "32" }, (v, r) => {
    const speed = Number(v.speed);
    const omega = 2 * Math.PI * speed / 60;
    const torque = v.known === "power" ? Number(v.amount) * 1000 / omega : Number(v.amount);
    const power = v.known === "power" ? Number(v.amount) : omega * torque / 1000;
    const cases = [[1, 100], ...records(v.gears, "減速比と効率", [[0.001, 1e4], [0.01, 100]])];
    const reverse = [];
    const rows = cases.map(([ratio, efficiency], i) => {
      const eta = efficiency / 100;
      const output = torque * ratio * eta;
      const label = i ? "案" + i : "直結";
      if (v.targetTorque !== null) {
        const input = v.targetTorque / (ratio * eta);
        reverse.push([label, fmt(input), fmt(input * omega / 1000), fmt(output - v.targetTorque),
          output >= v.targetTorque ? "到達" : "不足"]);
      }
      return [label, ratio, efficiency, fmt(speed / ratio), fmt(output), fmt(power * eta), fmt(power * (1 - eta))];
    });
    r.tables.push(table("出力軸の比較", ["案", "減速比", "効率 %", "rpm", "N·m", "出力 kW", "損失 kW"], rows));
    r.bars = { title: "出力トルク", unit: "N·m", rows: rows.map(row => [row[0], row[4]]) };
    if (reverse.length) r.tables.push(table("目標トルクからの逆算", ["案", "必要入力 N·m", "必要入力 kW", "出力余裕 N·m", "目標"], reverse));
    r.note += " 比較表では入力軸の回転速度を一定とし、出力トルクは入力トルク × 減速比 × 効率とします。起動特性や定格の適否は別に確認してください。";
  });

  define("break-even", "販売条件を複数案で比較し、目標利益に必要な個数と予定数での最低売価を逆算します。", [
    integer("profitGoal", "目標利益（円）", 0, 1e9, "0"),
    integer("capacity", "販売できる上限（個）", 0, 1e7),
    list("offers", "ほかの販売案", "1行に 固定費,売価,1個の変動費,販売予定数。整数で20案まで。")
  ], { profitGoal: "5000", capacity: "60", offers: "11000,600,200,35\n9000,420,220,55" }, (v, r) => {
    const offers = [[v.fixed, v.price, v.cost, v.plan].map(Number),
      ...records(v.offers, "販売案", [[0, 1e9, 1], [1, 1e6, 1], [0, 1e6, 1], [0, 1e7, 1]])];
    const scenarios = [];
    const goals = offers.map(([fixed, price, cost, plan], i) => {
      const label = i ? "案" + i : "現在";
      const margin = price - cost;
      const amount = fixed + v.profitGoal;
      const minimum = amount === 0 ? 0 : margin > 0 ? Math.ceil(amount / margin) : null;
      const unitPrice = plan ? Math.max(1, cost + Math.ceil(amount / plan)) : "販売数0";
      const profit = plan * margin - fixed;
      const limit = v.capacity;
      const possible = minimum !== null && (limit === null || minimum <= limit);
      const status = !possible ? "到達不可" : limit !== null && plan > limit ? "予定数が上限超" :
        profit >= v.profitGoal ? "目標内" : "未達";
      scenarios.push([label, fixed, price, cost, plan, profit, profit - v.profitGoal]);
      return [label, minimum ?? "不可", unitPrice, limit === null ? "未指定" : Math.max(0, margin) * limit - fixed, status];
    });
    r.tables.push(table("計画の比較（金額は円）", ["案", "固定費", "売価", "変動費／個", "個数", "利益", "目標との差"], scenarios),
      table("目標利益の達成条件", ["案", "最小個数", "予定数での最低売価", "上限内の最大利益", "現行売価の判定"], goals));
    r.note += " 最小個数と最低売価は別々に逆算し、端数を切り上げます。上限内の最大利益には販売数0も含めます。";
  });

  define("gpa", "追加で履修する単位数と見込み評価点を比較し、目標GPAに必要な平均評価点を逆算します。", [
    number("targetGpa", "目標GPA（小数第2位まで）", 0, 10),
    list("future", "履修計画ごとの単位数と平均評価点", "1行に 今後の算入単位数,予想する平均評価点。各案は独立で、小数第2位まで。20案まで。")
  ], { targetGpa: "3.5", future: "4,3.5\n8,3.8\n12,4" }, (v, r) => {
    const limit = Number(v.ceiling);
    const scaled = n => Math.round(n * 100);
    const valid = n => scaled(n) / 100 === n;
    if (v.targetGpa !== null && (v.targetGpa > limit || !valid(v.targetGpa))) {
      throw new Error("目標GPAは評価点の上限以下で、小数第2位までにしてください。");
    }
    const courses = r.tables[0].rows;
    const units = courses.reduce((s, row) => s + scaled(row[1]), 0);
    const weighted = courses.reduce((s, row) => s + scaled(row[1]) * scaled(row[2]), 0);
    const target = v.targetGpa === null ? null : scaled(v.targetGpa);
    const ceiling = scaled(limit) / 100 > limit ? scaled(limit) - 1 : scaled(limit);
    if (target !== null) {
      const shortfall = target * units - weighted;
      let need = "到達不可";
      if (shortfall <= 0) need = "0 単位";
      else if (ceiling > target) need = Math.ceil(shortfall / (ceiling - target)) / 100 + " 単位";
      r.metrics.push(["今後すべて上限なら必要な単位数", need]);
    }
    const plans = records(v.future, "履修計画", [[0.01, 500], [0, limit]]);
    if (plans.length) {
      const rows = plans.map(([credit, grade], i) => {
        if (!valid(credit) || !valid(grade)) throw new Error(`履修計画の${i + 1}行目は小数第2位までにしてください。`);
        const nextUnits = units + scaled(credit);
        const nextWeighted = weighted + scaled(credit) * scaled(grade);
        const projected = Math.floor((2 * nextWeighted + nextUnits) / (2 * nextUnits)) / 100;
        const row = [i + 1, credit, grade, projected.toFixed(2)];
        if (target === null) return row;
        const required = Math.max(0, Math.ceil((target * nextUnits - weighted) / scaled(credit)));
        return [...row, required > ceiling ? "到達不可" : (required / 100).toFixed(2),
          nextWeighted >= target * nextUnits ? "到達" : "未達"];
      });
      const headers = ["案", "追加単位", "見込平均", "予想GPA"];
      if (target !== null) headers.push("必要平均", "目標");
      r.tables.push(table("履修計画の比較", headers, rows));
      r.bars = { title: "見込みGPA", unit: "", rows: rows.map(([i, , , gpa]) => ["案" + i, Number(gpa)]) };
    }
    r.note += " 目標判定には丸め前のGPAを使います。必要な単位数と平均評価点は0.01単位で切り上げた理論値です。";
  });

  define("required-score", "試験独自の最低点と複数の目標を考慮し、模試ごとの不足点を確認します。", [
    integer("examFloor", "試験独自の最低素点", 0, 10000, "0"),
    list("thresholds", "比べたい総合点（100点満点）", "0〜100の整数を空白や改行で区切ります。15個まで。"),
    list("attempts", "模試の素点（古い順）", "本番と同じ満点で、整数を空白や改行で区切ります。30回まで。")
  ], { examFloor: "45", thresholds: "60 70 90 95", attempts: "62 71 68 77" }, (v, r) => {
    const [max, goal, earned, weight] = [v.max, v.goal, v.earned, v.weight].map(Number);
    if (v.examFloor > max) throw new Error("試験独自の最低素点を試験の満点以下にしてください。");
    const goals = [...new Set([goal, ...series(v.thresholds, "総合点", 0, 100, 15, 1)])].sort((a, b) => a - b);
    const required = t => Math.max(v.examFloor, Math.ceil((t - earned) * max / weight));
    const need = required(goal);
    r.tables.push(table("最低素点を含む達成条件", ["目標総合点", "必要素点", "必要得点率", "許される失点"],
      goals.map(t => {
        const n = required(t);
        return n > max ? [t, "到達不可", "—", "—"] : [t, n, percent(n / max), max - n];
      })));
    if (v.examFloor) {
      r.title = "試験の最低点も考慮した必要点数";
      r.metrics[0] = ["必要な素点", need > max ? "到達不可" : `${need} / ${max}`];
      r.tables[0].title = "総合点だけで見た判定（試験の最低点を除く）";
    }
    const attempts = series(v.attempts, "模試の素点", 0, max, 30, 1);
    if (attempts.length) {
      const rows = attempts.map((x, i) => [i + 1, x, fmt(earned + x * weight / max),
        x < v.examFloor ? "最低点未満" : x < need ? "総合点不足" : "到達",
        need > max ? "到達不可" : Math.max(0, need - x)]);
      r.tables.push(table("模試の振り返り", ["回", "素点", "総合点", "目標判定", "不足素点"], rows));
      r.bars = { title: "模試の素点", unit: "点", rows: rows.map(([i, x]) => [`第${i}回`, x]) };
      r.metrics.push(["目標到達回数", `${attempts.filter(x => x >= need).length} / ${attempts.length} 回`]);
    }
    r.note = "総合点 = 確定点 ＋ 素点 ÷ 満点 × 配点。総合点を丸める前に判定し、必要素点を整数に切り上げ、試験の最低点と比べて高い方を採用します。出席要件は別途確認してください。";
  });

  if (typeof module !== "undefined" && module.exports) module.exports = extensions;
  else window.manabi.campusWorkshop = extensions;
})();
