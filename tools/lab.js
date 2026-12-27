(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows } = node ? require("./common.js") : window.manabi.common;

  const sum = values => values.reduce((total, n) => total + n, 0);
  const opt = (key, label, min, max, initial = "", props = {}) =>
    num(key, label, min, max, { optional: true, initial, ...props });
  const unitField = (key, label) => input(key, label, { optional: true, maxLength: 14, hint: "単位記号を14文字以内で指定できます。" });
  const curve = (title, xLabel, yLabel, points) => ({ title, xLabel, yLabel, points });
  const timeUnits = [["s", "秒（s）"], ["ms", "ミリ秒（ms）"], ["us", "マイクロ秒（μs）"]];
  const seconds = key => ({ s: 1, ms: 1e-3, us: 1e-6 })[choice(key, ["s", "ms", "us"], "時間の単位")];

  function fmt(n) {
    if (!Number.isFinite(n)) throw new Error("計算の範囲を超えました。単位や値の桁を確認してください。");
    return Number(n.toPrecision(10));
  }

  function choice(key, choices, label) {
    if (!choices.includes(key)) throw new Error(label + "を選び直してください。");
    return key;
  }

  function unit(text, fallback = "単位未指定") {
    if (!text) return fallback;
    if (text.length > 14 || /[\p{Cc}\p{Cf}]/u.test(text)) throw new Error("単位は改行を含めず14文字以内にしてください。");
    return text;
  }

  function split(line) {
    const text = line.normalize("NFKC").replaceAll("−", "-");
    const separator = text.includes("\t") ? "\t" : /[,、]/.test(text) ? /[,、]/ : / +/;
    return text.split(separator).map(s => s.trim());
  }

  function measured(raw, label) {
    const n = value(raw, label, -1e12, 1e12);
    if (n && Math.abs(n) < 1e-40) throw new Error(label + "の絶対値が小さすぎます。単位を変えてください。");
    return n;
  }

  function list(raw, label, limit) {
    const lines = rows(raw, label, limit);
    const items = lines.length === 1 ? split(lines[0]) : lines.map((line, i) => {
      const fields = split(line);
      if (fields.length !== 1) throw new Error(`${label}の${i + 1}行目を確認してください。複数行では1列だけ入力します。`);
      return fields[0];
    });
    if (items.length > limit) throw new Error(`${label}は${limit}個以内です。`);
    return items.map((s, i) => measured(s, `${label}の${i + 1}番目`));
  }

  function columns(raw, label, count, limit) {
    return rows(raw, label, limit).map((line, i) => {
      const fields = split(line);
      if (fields.length !== count || fields.includes("")) throw new Error(`${label}の${i + 1}行目は空欄なしの${count}列です。`);
      return fields;
    });
  }

  function pairs(raw, label, limit) {
    const points = columns(raw, label, 2, limit).map((pair, i) =>
      pair.map((n, j) => measured(n, `${label}の${i + 1}行目${j + 1}列目`)));
    if (points.length < 2) throw new Error(label + "には2点以上必要です。");
    return points;
  }

  function ascending(points, label) {
    if (points.some(([x], i) => i && x <= points[i - 1][0])) throw new Error(label + "は重複を避け、小さい順にしてください。");
  }

  // x が校正点と一致すれば、その点の値を丸めずに使う。区間外では端の2点を参照する。
  function interpolate(points, x) {
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (x < points[mid][0]) hi = mid;
      else lo = mid;
    }
    const [a, ya] = points[lo], [b, yb] = points[hi];
    const y = x === a ? ya : x === b ? yb : ya + (yb - ya) * ((x - a) / (b - a));
    return { y, a, b };
  }

  function calibrate(v) {
    const data = pairs(v.calibration, "校正表", 200).sort(([a], [b]) => a - b);
    ascending(data, "センサの読み値");
    const inverse = choice(v.direction, ["forward", "inverse"], "換算方向") === "inverse";
    const readings = list(v.readings, "換算する値", 1000);
    const extend = choice(v.outside || "skip", ["skip", "extend"], "範囲外の扱い") === "extend";
    const sensor = `読み値（${unit(v.sensorUnit)}）`;
    const standard = `基準値（${unit(v.standardUnit)}）`;
    const [xLabel, yLabel] = inverse ? [standard, sensor] : [sensor, standard];
    const points = inverse ? data.map(([x, y]) => [y, x]) : data;
    if (inverse) {
      if (points[0][0] > points.at(-1)[0]) points.reverse();
      if (points.some(([x], i) => i && x <= points[i - 1][0])) {
        throw new Error("逆変換には、読み値に対して基準値が一方向に増加または減少する校正表が必要です。");
      }
    }
    const segments = points.slice(1).map(([x, y], i) => {
      const [a, b] = points[i];
      const k = (y - b) / (x - a);
      return [a, x, b, y, fmt(k), fmt(b - k * a)];
    });
    const low = points[0][0], high = points.at(-1)[0];
    let outside = 0;
    const converted = readings.map((x, i) => {
      const out = x < low || x > high;
      if (out) outside++;
      if (out && !extend) return [i + 1, x, "―", "範囲外", "―", "―"];
      const { y, a, b } = interpolate(points, x);
      return [i + 1, x, fmt(y), out ? "外挿" : x === a || x === b ? "校正点" : "補間", a, b];
    });
    return {
      title: inverse ? "基準値からセンサの読み値を逆算" : "校正表で測定値を換算",
      metrics: [["校正点", data.length], ["範囲内", readings.length - outside], [extend ? "外挿" : "換算対象外", outside]],
      text: `${xLabel}の校正範囲は ${low} ～ ${high} です。入力を x、出力を y とし、区間ごとに y = 傾き × x ＋ 切片 で求めます。`,
      curves: [{ ...curve("校正点を結ぶ換算曲線", xLabel, yLabel, points), markers: points }],
      tables: [
        table("入力順の換算結果", ["番号", xLabel, yLabel, "処理", "参照区間の下端", "上端"], converted),
        table("区間ごとの換算係数", ["入力下端", "入力上端", "下端の出力", "上端の出力", "傾き", "切片"], segments),
      ],
      note: "隣り合う校正点の間で直線を仮定します。外挿は端の直線を延ばした参考値です。ヒステリシスや校正値の不確かさは含みません。",
    };
  }

  // 不等間隔の3点を通る二次式を微分する。両端はそれぞれ最初・最後の3点を使う。
  function derivative(points, index, scale) {
    const start = Math.max(0, Math.min(index - 1, points.length - 3));
    const [[a, x], [b, y], last] = points.slice(start, start + 3);
    const left = (y - x) / (b - a);
    if (!last) return left / scale;
    const [c, z] = last;
    const right = (z - y) / (c - b);
    const t = points[index][0];
    return (left + (right - left) * ((t - a + (t - b)) / (c - a))) / scale;
  }

  function calculus(v) {
    const source = pairs(v.data, "時系列", 2000);
    ascending(source, "時刻");
    const scale = seconds(v.timeUnit);
    const signal = unit(v.unit);
    const time = `時刻（${v.timeUnit === "us" ? "μs" : v.timeUnit}）`;
    const start = v.from ? measured(v.from, "開始時刻") : source[0][0];
    const end = v.to ? measured(v.to, "終了時刻") : source.at(-1)[0];
    if (start < source[0][0] || end > source.at(-1)[0] || start >= end) {
      throw new Error("測定範囲内で開始時刻を終了時刻より小さくしてください。");
    }
    const zero = measured(v.baseline || "0", "差し引く基準値");
    const points = [[start, interpolate(source, start).y], ...source.filter(([t]) => start < t && t < end),
      [end, interpolate(source, end).y]].map(([t, y]) => [t, y - zero]);
    let integral = 0, positive = 0, negative = 0, squared = 0;
    const detail = points.map(([t, y], i) => {
      let area = 0;
      if (i) {
        const [t0, a] = points[i - 1];
        const dt = (t - t0) * scale;
        area = (a + y) * dt / 2;
        integral += area;
        squared += dt * (a * a + a * y + y * y) / 3;
        if (a * y < 0) {
          // ゼロ交差点で区間を分割し、正負の面積を相殺前の値で残す。
          const factor = dt / (2 * Math.abs(y - a));
          positive += Math.max(a, y) ** 2 * factor;
          negative -= Math.min(a, y) ** 2 * factor;
        } else if (area >= 0) positive += area;
        else negative += area;
      }
      return [t, fmt(y), fmt(derivative(points, i, scale)), fmt(area), fmt(integral)];
    });
    const duration = (end - start) * scale;
    const areaUnit = `(${signal})·s`, rateUnit = `(${signal})/s`;
    return {
      title: "指定区間の積分と変化率",
      metrics: [["積分", `${fmt(integral)} ${areaUnit}`], ["経過時間", `${fmt(duration)} s`],
        ["時間平均", fmt(integral / duration)], ["実効値", fmt(Math.sqrt(squared / duration))]],
      text: "区間の両端が測定点の間にあれば直線補間します。補正値から得た時間平均と実効値は測定値と同じ単位です。",
      curves: [
        curve("基準値を引いた波形", time, signal, detail.map(([t, y]) => [t, y])),
        curve("累積積分", time, areaUnit, detail.map(row => [row[0], row[4]])),
        curve("各時刻の変化率", time, rateUnit, detail.map(row => [row[0], row[2]])),
      ],
      tables: [
        table("基準値を境に分けた積分", ["開始", "終了", "正の面積", "負の面積（符号付き）", "絶対値の積分", "単位"],
          [[start, end, fmt(positive), fmt(negative), fmt(positive - negative), areaUnit]]),
        table("時間ごとの計算", [time, `補正値 ${signal}`, `微分 ${rateUnit}`, `前点からの積分 ${areaUnit}`, `累積 ${areaUnit}`], detail),
      ],
      note: "時刻を秒に直し、積分は台形則、実効値は区分直線の二乗積分から求めます。微分は区間内の隣接3点を通る二次式を使います。2点のみなら割線の傾きです。微分では測定ノイズが強調されます。",
    };
  }

  // 任意長のDFT。角度の整数インデックスを周期で折り返すと、三角関数の評価は各N回で済む。
  function oneSided(samples, frequency, hann) {
    const n = samples.length;
    const cosine = samples.map((_, j) => Math.cos(2 * Math.PI * j / n));
    const sine = samples.map((_, j) => Math.sin(2 * Math.PI * j / n));
    const window = cosine.map(c => hann ? (1 - c) / 2 : 1);
    const weighted = samples.map((s, j) => s * window[j]);
    const norm = sum(window);
    const floor = Math.max(...samples.map(Math.abs)) * 1e-12;
    const bins = [];
    for (let k = 0; k <= Math.floor(n / 2); k++) {
      let real = 0, imag = 0;
      for (let j = 0; j < n; j++) {
        const index = (k * j) % n;
        real += weighted[j] * cosine[index];
        imag -= weighted[j] * sine[index];
      }
      const amplitude = Math.hypot(real, imag) * (k === 0 || k * 2 === n ? 1 : 2) / norm;
      const phase = Math.atan2(imag, real) * 180 / Math.PI;
      bins.push([k, k * frequency / n, amplitude > floor ? amplitude : 0, amplitude > floor ? fmt(phase) : "―"]);
    }
    return bins;
  }

  function peakBins(samples, bins, { fs, hann, threshold, limit }) {
    // 定数のハン窓による第1成分は交流ピークに含めない。スペクトル自体は変更しない。
    if (samples.every(x => x === samples[0])) return [];
    const tied = (a, b) => Math.abs(a - b) <= 1e-12 * Math.max(a, b);
    const peaks = [];
    let unwindowed;
    for (let k = 1; k < bins.length; k++) {
      const start = k, amplitude = bins[k][2];
      while (k + 1 < bins.length && tied(amplitude, bins[k + 1][2])) k++;
      if (!amplitude || (amplitude < threshold && !tied(amplitude, threshold))) continue;
      if (start > 1 && amplitude <= bins[start - 1][2]) continue;
      if (k + 1 < bins.length && amplitude <= bins[k + 1][2]) continue;
      let peak = start;
      // ハン窓ではナイキスト成分とその隣が同じ片振幅になることがある。
      // 連続した同率の極大は、窓を掛ける前の成分が最も大きな周波数で代表させる。
      if (hann && start < k) {
        unwindowed ??= oneSided(samples, fs, false);
        for (let j = start + 1; j <= k; j++) {
          const a = unwindowed[j][2], b = unwindowed[peak][2];
          if (a > b && !tied(a, b)) peak = j;
        }
      }
      peaks.push(bins[peak]);
    }
    return peaks.sort((a, b) => tied(a[2], b[2]) ? a[0] - b[0] : b[2] - a[2]).slice(0, limit);
  }

  function spectrum(v) {
    const data = list(v.samples, "波形", 2048);
    const n = data.length;
    if (n < 4) throw new Error("波形には等間隔のデータが4点以上必要です。");
    const dt = value(v.interval, "標本間隔", 1e-9, 1e6) * seconds(v.timeUnit);
    const fs = 1 / dt, resolution = fs / n;
    const label = unit(v.unit);
    const remove = choice(v.dc || "remove", ["remove", "keep"], "直流成分") === "remove";
    const hann = choice(v.window || "hann", ["hann", "rect"], "窓関数") === "hann";
    const limit = value(v.peaks || "5", "ピーク数", 1, 30, true);
    const threshold = value(v.threshold || "0", "最小振幅", 0, 1e13);
    const offsets = data.map(x => x - data[0]);
    const center = sum(offsets) / n;
    const samples = remove ? offsets.map(x => x - center) : data;
    const bins = oneSided(samples, fs, hann);
    const peaks = peakBins(samples, bins, { fs, hann, threshold, limit });
    const headers = ["番号 k", "周波数 Hz", `片振幅 ${label}`, "位相 °"];
    const display = ([k, f, amplitude, phase]) => [k, fmt(f), fmt(amplitude), phase];
    const tables = [];
    if (peaks.length) tables.push(table("直流を除くピーク候補", headers, peaks.map(display)));
    tables.push(table("片側スペクトル", headers, bins.map(display)));
    const wave = data.map((x, j) => [j, fmt(j * dt), x, fmt(samples[j])]);
    tables.push(table("解析に使った波形", ["番号", "経過時間 s", `入力 ${label}`, `窓を掛ける前 ${label}`], wave));
    return {
      title: peaks.length ? "周波数ごとの片振幅とピーク候補" : "指定条件で交流ピークは検出されませんでした",
      metrics: [["最大ピーク", peaks.length ? `${fmt(peaks[0][1])} Hz` : "なし"],
        ["ピークの片振幅", peaks.length ? `${fmt(peaks[0][2])} ${label}` : "―"],
        ["周波数刻み", `${fmt(resolution)} Hz`], ["入力の平均", `${fmt(data[0] + center)} ${label}`]],
      text: `${n}点、標本化周波数 ${fmt(fs)} Hz、ナイキスト周波数 ${fmt(fs / 2)} Hz。${remove ? "平均を差し引いてから" : "平均を残して"}${hann ? "周期ハン窓" : "矩形窓"}を掛け、振幅を窓係数の和で補正しました。`,
      curves: [
        { ...curve("片側振幅スペクトル", "周波数（Hz）", `片振幅（${label}）`, bins.map(([, f, a]) => [fmt(f), fmt(a)])),
          markers: peaks.map(([, f, a]) => [fmt(f), fmt(a)]) },
        curve("標本点を結んだ入力波形", "経過時間（s）", label, wave.map(([, t, x]) => [t, x])),
      ],
      tables,
      note: "位相は先頭を時刻0とした余弦基準です。直流と偶数点のナイキスト成分は2倍しません。ハン窓で隣り合う極大が同率なら、窓を掛ける前の振幅で代表点を選びます。平均を残すと低周波にも直流の影響が出ます。折り返しや周波数の漏れは補正しません。",
    };
  }

  function nodeId(id) {
    if (!/^[A-Za-z0-9_-]{1,12}$/.test(id)) throw new Error("節点IDには英数字・ハイフン・下線を12文字以内で使ってください。");
    return id;
  }

  // 自由度だけを取り出して対角で正規化し、正定値性を確かめながらコレスキー分解する。
  function solveFree(matrix, load, fixed) {
    const free = load.map((_, i) => i).filter(i => !fixed[i]);
    const scale = free.map(i => Math.sqrt(matrix[i][i]));
    const unstable = "拘束不足・部材配置による不安定性か、剛性の極端な偏りがあります。節点と支点を確認してください。";
    if (scale.some(s => !s)) throw new Error(unstable);
    const lower = free.map((r, i) => free.slice(0, i + 1).map((c, j) => matrix[r][c] / (scale[i] * scale[j])));
    const x = free.map((r, i) => load[r] / scale[i]);
    for (let i = 0; i < free.length; i++) {
      for (let j = 0; j <= i; j++) {
        let coefficient = lower[i][j];
        for (let k = 0; k < j; k++) coefficient -= lower[i][k] * lower[j][k];
        if (i === j && !(coefficient > 1e-11)) throw new Error(unstable);
        lower[i][j] = i === j ? Math.sqrt(coefficient) : coefficient / lower[j][j];
      }
      for (let k = 0; k < i; k++) x[i] -= lower[i][k] * x[k];
      x[i] /= lower[i][i];
    }
    const displacements = load.map(() => 0);
    for (let i = free.length - 1; i >= 0; i--) {
      for (let k = i + 1; k < free.length; k++) x[i] -= lower[k][i] * x[k];
      x[i] /= lower[i][i];
      displacements[free[i]] = x[i] / scale[i];
    }
    return displacements;
  }

  function truss(v) {
    const factor = value(v.factor || "1", "荷重倍率", -100, 100);
    const limit = v.limit ? value(v.limit, "比較する変位", 0, 1e8) : null;
    const index = new Map();
    const fixed = [];
    const nodes = columns(v.nodes, "節点", 4, 50).map(([id, a, b, lock], i) => {
      if (index.has(id)) throw new Error(`節点ID「${id}」が重複しています。`);
      index.set(nodeId(id), 2 * i);
      const x = value(a, "x座標", -1e7, 1e7), y = value(b, "y座標", -1e7, 1e7);
      choice(lock, ["-", "X", "Y", "XY"], "節点の拘束（-、X、Y、XY）");
      fixed.push(lock.includes("X"), lock.includes("Y"));
      return { id, x, y, lock };
    });
    if (new Set(nodes.map(p => `${p.x},${p.y}`)).size !== nodes.length) throw new Error("同じ座標に複数の節点があります。");
    function locate(id) {
      if (!index.has(id)) throw new Error(`節点「${id}」が一覧にありません。`);
      return index.get(id);
    }
    const load = fixed.map(() => 0);
    const loaded = new Set();
    for (const [id, fx, fy] of columns(v.loads, "節点荷重", 3, 50)) {
      const i = locate(id);
      if (loaded.has(id)) throw new Error("節点荷重は同じ節点の分を合計して1行にしてください。");
      loaded.add(id);
      load[i] = measured(fx, "水平荷重") * factor;
      load[i + 1] = measured(fy, "鉛直荷重") * factor;
    }
    const matrix = fixed.map(() => load.map(() => 0));
    const connected = new Set(), edges = new Set();
    const members = columns(v.members, "部材", 3, 150).map(([from, to, raw]) => {
      const i = locate(from), j = locate(to);
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      if (edges.has(key)) throw new Error("同じ節点の組を結ぶ部材が重複しています。");
      edges.add(key);
      connected.add(from);
      connected.add(to);
      const ea = value(raw, "軸剛性 EA", 1e-6, 1e12);
      const dx = nodes[j / 2].x - nodes[i / 2].x;
      const dy = nodes[j / 2].y - nodes[i / 2].y;
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) throw new Error("部材長を0.000001 mm以上にしてください。");
      const c = dx / length, s = dy / length;
      const projection = [-c, -s, c, s], axes = [i, i + 1, j, j + 1];
      for (let r = 0; r < 4; r++) for (let col = 0; col < 4; col++) {
        matrix[axes[r]][axes[col]] += ea / length * projection[r] * projection[col];
      }
      return { from, to, length, ea, axes, projection };
    });
    if (connected.size !== nodes.length) throw new Error("部材に接続されていない節点があります。");
    const displacement = solveFree(matrix, load, fixed);
    const residual = load.map(p => -p);
    let energy = 0, tension = 0, compression = 0;
    // 拘束点に直接加えた力は変形を生じないので、自由度の残差判定の基準から外す。
    const freeLoad = sum(load.map((p, i) => fixed[i] ? 0 : Math.abs(p)));
    const memberRows = members.map(({ from, to, length, ea, axes, projection }) => {
      const extension = sum(axes.map((axis, i) => displacement[axis] * projection[i]));
      const force = ea * extension / length;
      axes.forEach((axis, i) => residual[axis] += force * projection[i]);
      energy += extension * force / 2;
      const axial = Math.abs(force) <= 1e-12 * freeLoad ? 0 : force;
      tension = Math.max(tension, axial);
      compression = Math.max(compression, -axial);
      return [from, to, fmt(length), ea, fmt(extension), fmt(axial), axial > 0 ? "引張" : axial < 0 ? "圧縮" : "ほぼゼロ"];
    });
    const reactions = residual.map((r, i) => fixed[i] ? r : 0);
    const maxError = Math.max(...residual.map((r, i) => fixed[i] ? 0 : Math.abs(r)));
    if (!(maxError <= 1e-7 * freeLoad)) throw new Error("節点で力がつり合いません。部材の向き・剛性・支点を確認してください。");
    let maxMove = 0;
    const nodeRows = nodes.map(({ id, lock }, i) => {
      const j = 2 * i;
      const move = Math.hypot(displacement[j], displacement[j + 1]);
      maxMove = Math.max(maxMove, move);
      const row = [id, lock, fmt(displacement[j]), fmt(displacement[j + 1]), fmt(move),
        fmt(load[j]), fmt(load[j + 1]), fmt(reactions[j]), fmt(reactions[j + 1])];
      if (limit !== null) row.push(move > limit * (1 + 1e-12) ? "超過" : "以下");
      return row;
    });
    const balance = forces => [
      sum(nodes.map((_, i) => forces[2 * i])), sum(nodes.map((_, i) => forces[2 * i + 1])),
      sum(nodes.map(({ x, y }, i) => x * forces[2 * i + 1] - y * forces[2 * i])),
    ];
    const applied = balance(load), support = balance(reactions);
    const headers = ["節点", "拘束", "ux mm", "uy mm", "合成変位 mm", "荷重x kN", "荷重y kN", "反力x kN", "反力y kN"];
    if (limit !== null) headers.push(`${limit} mmと比較`);
    return {
      title: "平面トラスの変形と節点のつり合い",
      truss: {
        nodes: nodes.map((p, i) => ({ ...p, ux: displacement[2 * i], uy: displacement[2 * i + 1] })),
        members: memberRows.map(([from, to, , , , force]) => ({ from, to, force })),
      },
      metrics: [["最大合成変位", `${fmt(maxMove)} mm`], ["最大引張力", `${fmt(tension)} kN`],
        ["最大圧縮力の大きさ", `${fmt(compression)} kN`], ["ひずみエネルギー", `${fmt(energy)} J`]],
      text: `荷重倍率は${factor}倍です。自由な方向について、節点ごとのつり合い残差の最大値は ${fmt(maxError)} kN です。部材力は引張が正、圧縮が負です。`,
      tables: [
        table("節点変位と支点反力", headers, nodeRows),
        table("部材ごとの伸びと軸力", ["始点", "終点", "長さ mm", "EA kN", "伸び mm", "軸力 kN", "状態"], memberRows),
        table("全体のつり合い", ["対象", "外力", "支点反力", "合計（残差）"],
          ["水平 kN", "鉛直 kN", "原点回り kN·mm"].map((name, i) => [name, fmt(applied[i]), fmt(support[i]), fmt(applied[i] + support[i])])),
      ],
      note: "ピン接合、微小変形、線形弾性の静解析です。拘束した方向の変位は0です。部材の交差点は節点を設けない限り接続しません。座屈・曲げ・自重を含めず、安全性や耐荷力は判定できません。",
    };
  }

  function gearOptions(raw) {
    const teeth = new Set();
    if (!raw) throw new Error("利用できる歯数を入力してください。");
    for (const token of split(raw)) {
      const match = /^(\d+)(?:-(\d+))?$/.exec(token);
      if (!match) throw new Error("歯数は整数か「18-24」のような範囲で指定してください。");
      const start = value(match[1], "歯数", 4, 500, true);
      const end = value(match[2] || match[1], "歯数", start, 500, true);
      for (let n = start; n <= end; n++) teeth.add(n);
      if (teeth.size > 48) throw new Error("歯数は48種類までです。範囲を絞ってください。");
    }
    return [...teeth].sort((a, b) => a - b);
  }

  function coprime(a, b) {
    while (b) [a, b] = [b, a % b];
    return a === 1;
  }

  function gears(v) {
    const options = gearOptions(v.teeth);
    const compound = choice(v.stages, ["single", "compound"], "段数") === "compound";
    const target = value(v.target, "目標比", 0.00001, 1e5);
    const m = value(v.module, "モジュール", 0.01, 100);
    const min = value(v.minCenter || "0", "最小軸間距離", 0, 50000);
    const max = value(v.maxCenter || "50000", "最大軸間距離", min, 50000);
    const tolerance = value(v.tolerance || "1", "許容誤差", 0, 100);
    const speed = value(v.rpm || "1000", "入力回転速度", 0, 1e6);
    const count = value(v.count || "10", "表示件数", 1, 30, true);
    const hunting = choice(v.hunting || "all", ["all", "coprime"], "歯数の組") === "coprime";
    const pairs = [];
    for (const driver of options) for (const driven of options) {
      const center = m * (driver + driven) / 2;
      if (center < min * (1 - 1e-14) || center > max * (1 + 1e-14) || (hunting && !coprime(driver, driven))) continue;
      pairs.push({ driver, driven, center });
    }
    if (!pairs.length) throw new Error("条件を満たす歯車の組がありません。歯数、軸間距離、互いに素の条件を確認してください。");
    let checked = 0, passed = 0;
    const best = [];
    // 同じ2組の段入れ替えは全体の比が同じ。組み合わせを1回だけ調べ、上位だけ残す。
    for (let i = 0; i < pairs.length; i++) {
      const a = pairs[i];
      for (let j = i; j < (compound ? pairs.length : i + 1); j++) {
        const b = compound ? pairs[j] : null;
        const ratio = a.driven * (b?.driven ?? 1) / (a.driver * (b?.driver ?? 1));
        const relative = 100 * (ratio - target) / target;
        const error = Math.abs(relative);
        const pass = error <= tolerance + 1e-12;
        checked++;
        if (pass) passed++;
        if (best.length === count && error > best[count - 1].error) continue;
        const span = Math.max(a.center, b?.center ?? 0);
        const total = a.center + (b?.center ?? 0);
        const at = best.findIndex(other => error < other.error || (error === other.error &&
          (span < other.span || (span === other.span && total < other.total))));
        if (at < 0 && best.length === count) continue;
        best.splice(at < 0 ? best.length : at, 0, { a, b, ratio, relative, error, span, total, pass });
        if (best.length > count) best.pop();
      }
    }
    const headers = ["順位", "1段 駆動歯数", "1段 従動歯数", "1段 軸間 mm"];
    if (compound) headers.push("2段 駆動歯数", "2段 従動歯数", "2段 軸間 mm");
    headers.push("全体比", "誤差 %", "出力 rpm", "許容幅");
    const candidates = best.map(({ a, b, ratio, relative, pass }, i) => {
      const row = [i + 1, a.driver, a.driven, fmt(a.center)];
      if (b) row.push(b.driver, b.driven, fmt(b.center));
      return [...row, fmt(ratio), fmt(relative), fmt(speed / ratio), pass ? "以内" : "外"];
    });
    let rpm = speed;
    const plan = [best[0].a, best[0].b].filter(Boolean).map(({ driver, driven, center }, i) => {
      rpm *= driver / driven;
      return [i + 1, driver, driven, fmt(driver * m), fmt(driven * m), fmt(center), fmt(rpm), i ? "入力と同方向" : "入力と逆方向"];
    });
    return {
      title: passed ? "目標比に近い歯車列の候補" : "許容幅内の候補がありません。近い順に表示します",
      metrics: [["調べた組み合わせ", checked], ["許容幅内", passed], ["最小の絶対誤差率", `${fmt(best[0].error)} %`],
        ["出力の回転方向", compound ? "入力と同方向" : "入力と逆方向"]],
      text: "比は入力回転速度÷出力回転速度です。誤差率の絶対値が小さい順、同じなら最大軸間距離、次に軸間距離の和が小さい順です。各軸間距離はモジュール×歯数和÷2です。",
      tables: [
        table("歯数と軸間距離の比較", headers, candidates),
        table("1位の構成と各段の出力", ["段", "駆動", "従動", "駆動基準円径 mm", "従動基準円径 mm", "軸間 mm", "出力 rpm", "方向"], plan),
      ],
      note: "転位なし、共通モジュールの外歯平歯車で、同じ歯数を複数使える想定です。複合2段では同じ組の段順を入れ替えた案をまとめます。切下げ、干渉、強度や効率は別途確認してください。",
    };
  }

  function elasticFit(points) {
    if (points.length < 3) throw new Error("弾性域には3点以上の測定値を含めてください。");
    const xMean = sum(points.map(([x]) => x)) / points.length;
    const yMean = sum(points.map(([, y]) => y)) / points.length;
    const xx = sum(points.map(([x]) => (x - xMean) ** 2));
    const xy = sum(points.map(([x, y]) => (x - xMean) * (y - yMean)));
    const yy = sum(points.map(([, y]) => (y - yMean) ** 2));
    if (!(xx > 0 && xy > 0 && yy > 0)) throw new Error("選んだ弾性域の傾きが正になりません。範囲や単位を確認してください。");
    const slope = xy / xx;
    return { slope, intercept: yMean - slope * xMean, r2: Math.min(1, xy * xy / (xx * yy)) };
  }

  // 弾性域に当てた直線を指定したひずみ分だけ右へ移し、弾性域の後で最初に横切る点を求める。
  function proofPoint(data, lastElastic, line) {
    for (let i = lastElastic; i < data.length - 1; i++) {
      const [x, y] = data[i], [x1, y1] = data[i + 1];
      const a = y - line(x), b = y1 - line(x1);
      const eps = Math.max(y, y1) * 1e-12;
      if (a > 0 && b <= eps && b < a) {
        const t = b >= 0 ? 1 : a / (a - b);
        return [x + (x1 - x) * t, y + (y1 - y) * t];
      }
    }
    return null;
  }

  function tensile(v) {
    const area0 = value(v.area, "初期断面積", 1e-6, 1e6);
    const gauge = value(v.gauge, "標点距離", 0.001, 1e5);
    const min = value(v.elasticStart || "0", "弾性域の下限", 0, 100);
    const max = value(v.elasticEnd, "弾性域の上限", 1e-8, 100);
    const shift = value(v.offset || "0.2", "オフセット", 1e-6, 100) / 100;
    const raw = pairs(v.test, "試験データ", 2000);
    ascending(raw, "伸び");
    if (raw.some(([x, y]) => x < 0 || y < 0)) throw new Error("伸びと荷重にはゼロ点補正後の非負の値を使ってください。");
    const data = raw.map(([x, y]) => [x / gauge, y / area0]);
    if (min >= max || max > data.at(-1)[0] * 100 * (1 + 1e-12)) throw new Error("弾性域は下限より大きく、実測の最大ひずみ以内の上限を指定してください。");
    const inRange = x => x * 100 >= min * (1 - 1e-12) && x * 100 <= max * (1 + 1e-12);
    const elastic = data.filter(([x]) => inRange(x));
    const { slope, intercept, r2 } = elasticFit(elastic);
    const line = x => intercept + slope * (x - shift);
    const proof = proofPoint(data, data.indexOf(elastic.at(-1)), line);
    const peak = data.reduce((best, row) => row[1] > best[1] ? row : best);
    const detail = data.map(([x, y], i) =>
      [...raw[i], fmt(100 * x), fmt(y), inRange(x) ? "対象" : "―", fmt(line(x)), fmt(y - line(x))]);
    const features = [["最大荷重", fmt(peak[0] * 100), fmt(peak[1]), fmt(peak[1] * area0)]];
    if (proof) features.push(["耐力", fmt(proof[0] * 100), fmt(proof[1]), fmt(proof[1] * area0)]);
    const curves = [curve("公称応力と公称ひずみ", "公称ひずみ（%）", "公称応力（MPa）", detail.map(row => [row[2], row[3]]))];
    curves[0].markers = features.map(([, x, y]) => [x, y]);
    if (proof) {
      // 大きな破断伸びに埋もれる耐力の交点を、実測範囲の内側で拡大する。
      const right = Math.min(proof[0] * 1.1, data.at(-1)[0]);
      const trace = data.filter(([x]) => x < right).map(([x, y]) => [fmt(100 * x), fmt(y)]);
      trace.push([fmt(100 * right), fmt(interpolate(data, right).y)]);
      const left = Math.max(data[0][0], shift - intercept / slope);
      const guide = [left, right].map(x => [fmt(100 * x), fmt(line(x))]);
      curves.push({ ...curve("耐力の交点", "公称ひずみ（%）", "公称応力（MPa）", trace),
        series: [{ label: "実測", points: trace }, { label: "平行線", points: guide }], markers: [curves[0].markers[1]] });
    }
    const metrics = [["ヤング率", `${fmt(slope / 1000)} GPa`], [`${fmt(shift * 100)}%耐力`, proof ? `${fmt(proof[1])} MPa` : "交点なし"],
      ["測定範囲の引張強さ", `${fmt(peak[1])} MPa`], ["弾性域の決定係数", fmt(r2)]];
    if (v.finalGauge) {
      const length = value(v.finalGauge, "破断後の標点距離", gauge, 1e7);
      metrics.push(["破断伸び", `${fmt(100 * (length - gauge) / gauge)} %`]);
    }
    if (v.finalArea) {
      const area = value(v.finalArea, "破断後の最小断面積", 1e-9, area0);
      metrics.push(["絞り", `${fmt(100 * (area0 - area) / area0)} %`]);
    }
    return {
      title: "引張試験で測定した公称応力と公称ひずみ",
      metrics,
      text: `弾性域の${elastic.length}点に直線を当てはめました。${proof ? "耐力は平行移動した直線と測定点を結ぶ線の交点から求めました。" : "実測範囲内に耐力の交点を確認できないため、外挿は行いません。"}`,
      curves,
      tables: [
        table("特性点", ["種類", "ひずみ %", "応力 MPa", "荷重 N"], features),
        table("弾性域の直線と平行移動", ["実測下端 %", "実測上端 %", "点数", "傾き MPa（ひずみは無次元）", "切片 MPa", "移動量 %"],
          [[fmt(100 * elastic[0][0]), fmt(100 * elastic.at(-1)[0]), elastic.length, fmt(slope), fmt(intercept), fmt(shift * 100)]]),
        table("各測定点と耐力を求める直線", ["伸び mm", "荷重 N", "ひずみ %", "応力 MPa", "回帰", "移動後の直線 MPa", "応力との差 MPa"], detail),
      ],
      note: "公称応力は荷重÷初期断面積、ひずみは標点間の伸び÷初期標点距離です。弾性域をグラフで確認してください。試験途中の最大値は最終的な引張強さと異なる場合があります。規格適合や安全性は判定しません。",
    };
  }

  const tools = [
    {
      id: "sensor-calibration", title: "センサ校正表と一括換算",
      description: "校正点を直線で結び、測定値の一括換算や逆算、範囲外の点の確認ができます。",
      keywords: "センサー 実験 補間 外挿 逆変換 変換係数 電圧 温度", action: "校正表で換算する",
      fields: [
        area("calibration", "校正表", "読み値,基準値の順で1行1点、2〜200点。例　1.5,25"),
        select("direction", "換算方向", [["forward", "読み値 → 基準値"], ["inverse", "基準値 → 読み値（逆変換）"]]),
        area("readings", "換算する値", "1列で貼り付けるか、1行にカンマ区切りで入力。1,000個まで。", { maxLength: 40000 }),
      ],
      advanced: [
        unitField("sensorUnit", "センサの読み値の単位"), unitField("standardUnit", "基準値の単位"),
        select("outside", "校正範囲外の値", [["skip", "換算せずに区別"], ["extend", "両端の傾きで外挿（参考値）"]]),
      ],
      example: {
        calibration: "0.5,0\n1.5,25\n2.6,50\n3.8,75\n5.1,100", direction: "forward", readings: "0.45\n0.5\n1.2\n2.05\n3.2\n4.5",
        sensorUnit: "V", standardUnit: "℃", outside: "skip",
      },
      run: calibrate,
    },
    {
      id: "time-calculus", title: "時系列の数値積分と微分",
      description: "不等間隔の記録から区間の積分、変化率、実効値を求めて推移を描きます。",
      keywords: "実験 台形則 差分 面積 微分 積分 力積 電荷 RMS 波形", action: "区間を解析する",
      fields: [
        area("data", "時刻と測定値", "時刻,測定値の順で1行1点。時刻は小さい順で、2〜2,000点。", { rows: 6, maxLength: 100000 }),
        select("timeUnit", "入力時刻の単位", timeUnits),
      ],
      advanced: [
        unitField("unit", "測定値の単位"),
        opt("from", "開始時刻（入力と同じ単位）", -1e12, 1e12, "", { hint: "空欄なら最初の点から解析します。" }),
        opt("to", "終了時刻（入力と同じ単位）", -1e12, 1e12, "", { hint: "空欄なら最後の点まで解析します。" }),
        opt("baseline", "全測定値から引く基準値", -1e12, 1e12, "0"),
      ],
      example: { data: "0,0.2\n2,1.2\n5,3.7\n9,2.2\n12,0.2\n16,-0.8\n20,0.2", timeUnit: "ms", unit: "N", from: "1", to: "18", baseline: "0.2" },
      run: calculus,
    },
    {
      id: "wave-spectrum", title: "波形の周波数スペクトル",
      description: "等間隔の測定波形を周波数に分け、主なピークの片振幅と位相を調べます。",
      keywords: "周波数解析 DFT フーリエ変換 FFT 窓関数 ハン窓 ナイキスト 振動 音響", action: "スペクトルを求める",
      fields: [
        area("samples", "等間隔の測定値", "時刻を除く1列か、1行のカンマ区切りで4〜2,048点。欠測や時刻のずれを補正してから入力してください。", { rows: 5, maxLength: 80000 }),
        num("interval", "隣り合う標本の時間間隔", 1e-9, 1e6),
        select("timeUnit", "時間間隔の単位", timeUnits),
      ],
      advanced: [
        unitField("unit", "測定値の単位"),
        select("dc", "直流成分の扱い", [["remove", "窓を掛ける前に平均を引く"], ["keep", "平均を残す"]]),
        select("window", "窓関数", [["hann", "周期ハン窓"], ["rect", "矩形窓"]]),
        opt("peaks", "ピークの表示件数", 1, 30, "5", { step: 1 }),
        opt("threshold", "ピークに含める最小片振幅", 0, 1e13, "0"),
      ],
      example: {
        samples: "3,1.914214,0,-0.914214,-1,-0.914214,0,1.914214,3,1.914214,0,-0.914214,-1,-0.914214,0,1.914214,3,1.914214,0,-0.914214,-1,-0.914214,0,1.914214,3,1.914214,0,-0.914214,-1,-0.914214,0,1.914214",
        interval: "1.25", timeUnit: "ms", unit: "V", dc: "remove", window: "hann", peaks: "5", threshold: "0.05",
      },
      run: spectrum,
    },
    {
      id: "plane-truss", title: "平面トラスの変位と部材力",
      description: "節点の拘束と荷重、各部材の軸剛性から変形、引張・圧縮、支点反力を調べます。",
      keywords: "構造力学 トラス 剛性法 節点変位 軸力 ピン 支点 つり合い", action: "変位と軸力を求める",
      fields: [
        area("nodes", "節点と拘束", "ID,x座標 mm,y座標 mm,拘束を1行ずつ。拘束は X、Y、XY、自由なら - 。50節点まで。"),
        area("members", "部材と軸剛性", "始点ID,終点ID,EA（kN）。EをGPa、Aをmm²で掛けた値がkNです。150本まで。"),
        area("loads", "節点に加える荷重", "節点ID,水平力 kN,鉛直力 kN。右と上が正です。節点ごとに合計して1行にします。"),
      ],
      advanced: [
        opt("factor", "全荷重の倍率", -100, 100, "1", { hint: "負の値で向きを反転します。" }),
        opt("limit", "合成変位と比較する値（mm）", 0, 1e8),
      ],
      example: { nodes: "A,0,0,XY\nB,6000,0,Y\nC,3000,4000,-", members: "A,B,60000\nA,C,60000\nB,C,60000", loads: "C,0,-16", factor: "1", limit: "1" },
      run: truss,
    },
    {
      id: "gear-search", title: "歯車列の歯数候補探索",
      description: "使える歯数と軸間距離から、目標比に近い歯車の組を1段・複合2段で探します。",
      keywords: "機械設計 平歯車 駆動 従動 増速 減速 軸間距離 モジュール 回転方向", action: "歯数の候補を探す",
      fields: [
        select("stages", "外歯平歯車の段数", [["single", "1段（2軸）"], ["compound", "複合2段（3軸、中間軸上に2枚）"]]),
        input("teeth", "使える歯数", { hint: "例　18-24,30,36,48。4〜500歯、48種類まで。同じ歯数を複数使えます。", maxLength: 500 }),
        num("target", "目標比（入力回転速度÷出力回転速度）", 0.00001, 1e5, { hint: "入力の1/4の速度にするなら4を指定します。" }),
        num("module", "共通モジュール（mm）", 0.01, 100),
      ],
      advanced: [
        opt("minCenter", "各段の軸間距離の下限（mm）", 0, 50000),
        opt("maxCenter", "各段の軸間距離の上限（mm）", 0, 50000),
        opt("tolerance", "目標比に対する許容誤差（±%）", 0, 100, "1"),
        opt("rpm", "入力回転速度（rpm）", 0, 1e6, "1000"),
        select("hunting", "歯数の組", [["all", "すべて"], ["coprime", "各段で歯数が互いに素の組だけ"]]),
        opt("count", "候補の表示件数", 1, 30, "10", { step: 1 }),
      ],
      example: { stages: "compound", teeth: "18-24,30,36,40,48,54,60", target: "5", module: "2", minCenter: "50", maxCenter: "80", tolerance: "0.5", rpm: "1500", hunting: "all", count: "10" },
      run: gears,
    },
    {
      id: "tensile-test", title: "引張試験の応力とひずみ",
      description: "伸びと荷重から公称応力ひずみ曲線を描き、ヤング率、耐力、引張強さを求めます。",
      keywords: "材料力学 弾性係数 伸び 絞り 破断 0.2%耐力 応力ひずみ線図", action: "引張試験を解析する",
      fields: [
        num("area", "初期断面積（mm²）", 1e-6, 1e6), num("gauge", "初期の標点距離（mm）", 0.001, 1e5),
        area("test", "伸びと荷重", "標点間の伸び mm,荷重 Nを1行ずつ、2,000点まで。ゼロ点を補正して伸びが増える順に並べます。", { rows: 7, maxLength: 100000 }),
        num("elasticEnd", "弾性域の上限ひずみ（%）", 1e-8, 100, { hint: "直線に近い範囲から3点以上を選んでください。0.1%なら0.1を入力します。" }),
      ],
      advanced: [
        opt("elasticStart", "弾性域の下限ひずみ（%）", 0, 100, "0"),
        opt("offset", "耐力のオフセット（%）", 1e-6, 100, "0.2"),
        opt("finalGauge", "破断後の標点距離（mm）", 0.001, 1e7),
        opt("finalArea", "破断後の最小断面積（mm²）", 1e-9, 1e6),
      ],
      example: {
        area: "20", gauge: "50", test: "0,0\n0.025,2000\n0.05,4000\n0.075,6000\n0.1,6800\n0.2,7200\n0.5,7500\n2,8100\n5,9000\n8,8200\n10,7000",
        elasticEnd: "0.15", elasticStart: "0", offset: "0.2", finalGauge: "59", finalArea: "13",
      },
      run: tensile,
    },
  ];

  if (node) module.exports = tools;
  else window.manabi.lab = tools;
})();
