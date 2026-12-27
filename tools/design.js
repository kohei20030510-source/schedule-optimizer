(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows } = node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const sum = values => values.reduce((a, b) => a + b, 0);
  const grid = (n, step) => Array.from({ length: n + 1 }, (_, i) => step(i / n, i));
  const deg = Math.PI / 180;
  const dash = "―";
  const setting = (key, label, min, max, initial, hint = "") => num(key, label, min, max, { initial: String(initial), hint });
  function fmt(n) {
    if (!Number.isFinite(n)) throw new Error("計算範囲を超えました。単位と桁数を確認してください。");
    return Number(n.toPrecision(10)) || 0;
  }
  const units = (n, label) => fmt(n) + " " + label;
  const plot = (title, xLabel, yLabel, points) => ({ title, xLabel, yLabel, points });
  const series = (label, data, i) => ({ label, points: data.map(row => [row[0], row[i]]) });
  const clean = (n, scale) => Math.abs(n) < Math.abs(scale) * 1e-13 ? 0 : n;
  const numberTable = (title, headers, data) => table(title, headers,
    data.map(row => row.map(n => typeof n === "number" ? fmt(n) : n)));

  // 数値と選択肢は画面・保存ファイル・単体テストで同じ制限を使う。
  function register(spec, calculate) {
    const controls = [...spec.fields, ...spec.advanced];
    function run(values) {
      const args = {};
      for (const field of controls) {
        const { key, label, type, min, max, options } = field;
        let raw = values[key];
        if (raw === undefined || raw === "") {
          if (!spec.advanced.includes(field)) throw new Error(label + "を入力してください。");
          raw = field.initial ?? options?.[0][0] ?? "";
        }
        if (type === "number") args[key] = value(raw, label, min, max, field.step === 1);
        else {
          if (type === "select" && !options.some(([id]) => id === raw)) throw new Error(label + "を選び直してください。");
          if (typeof raw !== "string" || raw.length > (field.maxLength ?? 10000)) throw new Error(label + "が長すぎます。");
          args[key] = raw;
        }
      }
      return calculate(args);
    }
    tools.push({ ...spec, run });
  }

  function split(line) {
    const normalized = line.normalize("NFKC").replaceAll("−", "-");
    const sep = normalized.includes("\t") ? "\t" : /[,、]/.test(normalized) ? /[,、]/ : / +/;
    return normalized.split(sep).map(s => s.trim());
  }

  // 範囲指定の列は数値、null は識別子や選択記号。
  function read(raw, label, limits, cap = 100) {
    return rows(raw, label, cap).map((line, i) => {
      const cells = split(line);
      const where = label + "の" + (i + 1) + "行目";
      if (cells.length !== limits.length || cells.includes("")) throw new Error(where + "は空欄なしで" + limits.length + "列です。");
      return cells.map((cell, j) => limits[j] ? value(cell, where + (j + 1) + "列目", ...limits[j]) : cell);
    });
  }

  register({
    id: "section-properties", title: "組立断面の図心と断面二次モーメント",
    description: "長方形を組み合わせて、図心・断面係数と各部の寄与を求めます。指定した軸への移動も計算します。",
    keywords: "材料力学 断面二次半径 平行軸の定理 H形鋼 T形鋼 L形鋼 断面相乗モーメント", action: "断面の性質を求める",
    fields: [area("parts", "長方形の配置（mm）", "左下のx,左下のy,幅,高さ。右と上が正です。重なりを避けて100個まで入力します。")],
    advanced: [setting("axisX", "比較する縦軸のx座標（mm）", -1e6, 1e6, 0), setting("axisY", "比較する横軸のy座標（mm）", -1e6, 1e6, 0)],
    example: { parts: "0,0,100,8\n46,8,8,134\n-20,142,140,8", axisX: "50", axisY: "75" },
  }, v => {
    const xy = [-1e6, 1e6], size = [0.001, 1e6];
    const parts = read(v.parts, "長方形", [xy, xy, size, size]).map(([x, y, b, h]) =>
      ({ x, y, b, h, a: b * h, cx: x + b / 2, cy: y + h / 2 }));
    const overlap = (a, b, c, d) => Math.min(a + b, c + d) - Math.max(a, c) >
      Number.EPSILON * 4 * Math.max(Math.abs(a), b, Math.abs(c), d);
    parts.forEach((p, i) => {
      for (let j = 0; j < i; j++) {
        const q = parts[j];
        if (overlap(p.x, p.b, q.x, q.b) && overlap(p.y, p.h, q.y, q.h)) {
          throw new Error((j + 1) + "行目と" + (i + 1) + "行目の長方形が重なっています。");
        }
      }
    });
    const total = sum(parts.map(p => p.a));
    const mean = key => sum(parts.map(p => p.a * p[key])) / total;
    const x = mean("cx"), y = mean("cy");
    const items = parts.map((p, i) => [i + 1, p.a, p.cx, p.cy, p.a * (p.h ** 2 / 12 + (p.cy - y) ** 2),
      p.a * (p.b ** 2 / 12 + (p.cx - x) ** 2), p.a * (p.cx - x) * (p.cy - y)]);
    const [ix, iy, ixy] = [4, 5, 6].map(i => sum(items.map(r => r[i])));
    const z = (moment, distance) => moment / Math.max(...parts.map(distance));
    return {
      title: "組立断面の図心と軸ごとの特性",
      metrics: [["面積", units(total, "mm²")], ["図心 x", units(x, "mm")], ["図心 y", units(y, "mm")],
        ["図心軸 Ix", units(ix, "mm⁴")], ["図心軸 Iy", units(iy, "mm⁴")]],
      text: "図心は面積で重み付けした平均です。各長方形の自身の図心まわりの値に、面積 × 軸間距離² を足します。",
      tables: [
        numberTable("図心軸への寄与", ["部分", "面積 mm²", "図心x mm", "図心y mm", "Ix mm⁴", "Iy mm⁴", "Ixy mm⁴"], items),
        numberTable("図心軸と外縁", ["軸", "二次半径 mm", "正側の断面係数 mm³", "負側の断面係数 mm³"], [
          ["x（上下）", Math.sqrt(ix / total), z(ix, p => p.y + p.h - y), z(ix, p => y - p.y)],
          ["y（左右）", Math.sqrt(iy / total), z(iy, p => p.x + p.b - x), z(iy, p => x - p.x)],
        ]),
        numberTable("軸の比較", ["基準点", "x mm", "y mm", "Ix mm⁴", "Iy mm⁴", "Ixy mm⁴"], [
          ["図心", x, y, ix, iy, ixy],
          ["指定点", v.axisX, v.axisY, ix + total * (y - v.axisY) ** 2, iy + total * (x - v.axisX) ** 2,
            ixy + total * (x - v.axisX) * (y - v.axisY)],
        ]),
      ],
      note: "同一材料の幾何学的な断面特性です。Ixy は ∫xy dA の符号を使います。図心軸が主軸でないとき、単純な M/Z だけでは曲げ応力を求められません。",
    };
  });

  register({
    id: "stress-plane", title: "平面応力の変換と主応力",
    description: "応力成分を任意の向きに変換し、主方向や最大せん断応力と角度ごとの変化を確認します。",
    keywords: "材料力学 応力変換 モールの応力円 ミーゼス 斜面", action: "応力を変換する",
    fields: [
      num("sx", "x方向の垂直応力（MPa）", -1e6, 1e6), num("sy", "y方向の垂直応力（MPa）", -1e6, 1e6),
      num("tau", "せん断応力 τxy（MPa）", -1e6, 1e6, { hint: "正のx面で正のy方向に働くときが正です。" }),
      num("angle", "面の法線をx軸から反時計回りに測った角度（°）", -3600, 3600),
    ],
    advanced: [select("spacing", "角度表の刻み", [["15", "15°"], ["5", "5°"], ["1", "1°"]]),
      setting("offset", "角度表の開始角（°）", -360, 360, 0)],
    example: { sx: "80", sy: "20", tau: "40", angle: "30", spacing: "15", offset: "0" },
  }, v => {
    const m = (v.sx + v.sy) / 2, d = (v.sx - v.sy) / 2, r = Math.hypot(d, v.tau);
    const angle = Math.atan2(v.tau, d) / (2 * deg);
    const vm = Math.hypot(m, Math.sqrt(3) * r);
    function at(a) {
      const c = Math.cos(2 * a * deg), s = Math.sin(2 * a * deg), q = d * c + v.tau * s;
      return [a, clean(m + q, vm), clean(m - q, vm), clean(v.tau * c - d * s, r)];
    }
    const chosen = at(v.angle);
    const sweep = grid(180, (_, i) => at(v.offset + i));
    return {
      title: "面の向きによる応力成分の変化",
      metrics: [["指定面の垂直応力", units(chosen[1], "MPa")], ["指定面のせん断応力", units(chosen[3], "MPa")],
        ["面内の最大主応力", units(m + r, "MPa")], ["ミーゼス相当応力", units(vm, "MPa")]],
      text: "モールの円の中心は " + units(m, "MPa") + "、半径は " + units(r, "MPa") + " です。面外の主応力 0 も含む最大せん断応力は " +
        units((Math.max(0, m + r) - Math.min(0, m - r)) / 2, "MPa") + " です。",
      curves: [{ title: "角度と応力", xLabel: "法線の角度（°）", yLabel: "応力（MPa）", series: [series("σx′", sweep, 1), series("σy′", sweep, 2), series("τ′", sweep, 3)] }],
      tables: [
        numberTable("指定面と主方向", ["面", "法線角 °", "σx′ MPa", "σy′ MPa", "τ′ MPa"], [
          ["指定", ...chosen], ["面内の最大主応力", r ? angle : "任意", m + r, m - r, 0],
          ["面内の最小主応力", r ? angle + 90 : "任意", m - r, m + r, 0], ["面内の最大せん断", r ? angle - 45 : "任意", m, m, r],
        ]),
        numberTable("半回転分の応力変換", ["法線角 °", "σx′ MPa", "σy′ MPa", "τ′ MPa"], sweep.filter((_, i) => i % Number(v.spacing) === 0)),
      ],
      note: "引張を正とする平面応力状態です。主方向は180°ごとに同じで、円の半径が0のときは定まりません。",
    };
  });

  register({
    id: "shaft-twist", title: "段付き軸のねじり",
    description: "途中にトルクが作用する中実・中空軸の内力、表面応力と回転角を固定端から順に計算します。",
    keywords: "材料力学 丸軸 極断面二次モーメント せん断弾性係数 ねじり角", action: "ねじり角を求める",
    fields: [area("segments", "固定端から並べた区間", "長さ mm,外径 mm,内径 mm,横弾性係数 GPa,区間右端の外力トルク N·m。中実の内径は0、逆向きは負で100区間まで。")],
    advanced: [setting("load", "全トルクの倍率", -100, 100, 1), setting("limit", "比較用の表面応力（MPa、0で比較なし）", 0, 1e6, 0)],
    example: { segments: "120,40,16,80,120\n280,30,0,80,-40\n100,24,0,80,60", load: "1", limit: "20" },
  }, v => {
    const parts = read(v.segments, "区間", [[0.01, 1e6], [0.01, 1e5], [0, 1e5], [0.01, 1e4], [-1e8, 1e8]]);
    let total = 0;
    const torque = Array(parts.length);
    for (let i = parts.length - 1; i >= 0; i--) {
      total += parts[i][4] * v.load;
      torque[i] = total;
    }
    let angle = 0, x = 0, energy = 0, peak = 0;
    const points = [[0, 0]];
    const segments = parts.map(([l, d, inner, g], i) => {
      if (d - inner < 1e-6) throw new Error((i + 1) + "行目の外径は内径より0.000001 mm以上大きくしてください。");
      const j = Math.PI * (d - inner) * (d + inner) * (d * d + inner * inner) / 32;
      const t = torque[i], tau = Math.abs(t) * 500 * d / j;
      const twist = t * l / (g * j);
      x += l;
      angle += twist / deg;
      energy += t * twist / 2;
      peak = Math.max(peak, tau);
      points.push([x, angle]);
      return [i + 1, x, t, j, tau, twist / deg, angle, !v.limit ? dash : tau > v.limit ? "超過" : "以下"];
    });
    return {
      title: "軸のねじりと内力の分布",
      metrics: [["固定端の反力トルク", units(-total, "N·m")], ["自由端の回転角", units(angle, "°")],
        ["最大せん断応力", units(peak, "MPa")], ["ひずみエネルギー", units(energy, "J")]],
      text: "各断面の右側の外力トルクを符号付きで合計し、区間ごとの回転角 TL/(GJ) を積み上げます。",
      curves: [{ ...plot("固定端からの回転角", "位置（mm）", "回転角（°）", points), markers: points }],
      tables: [numberTable("区間ごとの内力と右端位置", ["区間", "位置 mm", "内力 N·m", "J mm⁴", "|τ| MPa", "区間角 °", "累積角 °", "比較"], segments)],
      note: "片端固定、円形断面の線形弾性ねじりです。段差の応力集中、キー溝、曲げや疲労を考慮していません。比較は入力値に対するもので安全判定ではありません。",
    };
  });

  register({
    id: "bearing-duty", title: "変動荷重と軸受の定格寿命",
    description: "運転パターンごとの回転数で荷重を重み付けし、目標寿命に必要な基本動定格荷重と比較します。",
    keywords: "転がり軸受 ベアリング 玉 ころ L10 機械要素", action: "等価荷重と寿命を求める",
    fields: [
      select("type", "軸受の種類", [["ball", "玉軸受"], ["roller", "ころ軸受"]]),
      num("rating", "基本動定格荷重 C（kN）", 0.001, 1e6),
      area("duty", "繰り返す運転パターン", "各条件の動等価荷重 kN,回転速度 rpm,継続時間 分。最大100行。停止中の時間を含める場合は回転速度を0にします。"),
    ],
    advanced: [setting("target", "目標寿命（パターン中の停止を含む時間）", 1, 1e8, 10000),
      setting("factor", "全荷重の倍率", 0.01, 100, 1)],
    example: { type: "ball", rating: "24", duty: "2.5,1500,30\n5,900,10\n3,0,20", target: "20000", factor: "1.1" },
  }, v => {
    const p = v.type === "ball" ? 3 : 10 / 3;
    const pattern = read(v.duty, "運転条件", [[0.0001, 1e6], [0, 1e6], [0.001, 1e6]]);
    const turns = pattern.map(([, rpm, time]) => rpm * time);
    const rev = sum(turns), minutes = sum(pattern.map(row => row[2]));
    if (!(rev > 0)) throw new Error("回転する条件を少なくとも1件入力してください。");
    const damage = pattern.map(([force], i) => turns[i] * (force * v.factor) ** p);
    const total = sum(damage);
    const eq = (total / rev) ** (1 / p), speed = rev / minutes;
    const life = 1e6 * (v.rating / eq) ** p;
    const hours = life / (60 * speed), required = eq * (v.target * 60 * speed / 1e6) ** (1 / p);
    const ratios = damage.map((n, i) => ["条件" + (i + 1), fmt(100 * n / total)]);
    return {
      title: "運転条件を繰り返したときの基本定格寿命",
      metrics: [["等価荷重", units(eq, "kN")], ["平均回転速度", units(speed, "rpm")], ["L10", units(life, "回転")],
        ["L10h", units(hours, "h")], ["目標に必要な C", units(required, "kN")]],
      text: "指数 p = " + (p === 3 ? "3" : "10/3") + "。回転数割合で荷重の p 乗を平均します。目標 " + v.target +
        " 時間に対する寿命の比は " + units(hours / v.target, "倍") + " です。",
      bars: { title: "疲労への寄与率", unit: "%", minimumScale: 100, rows: ratios },
      tables: [numberTable("運転1周期の内訳", ["条件", "荷重 kN（補正後）", "時間 分", "回転数", "回転割合 %", "疲労寄与 %"],
        pattern.map(([force, , time], i) => [i + 1, force * v.factor, time, turns[i], 100 * turns[i] / rev, ratios[i][1]]))],
      note: "定格寿命は同一条件で90%が転がり疲労による損傷を起こさずに回る目安です。停止中の静的損傷、潤滑、異物、取付状態や極端な荷重は別に評価してください。",
    };
  });

  // ε-NTU 法。同じ熱容量流量となる極限と、小さな伝熱面積でも精度を保つ。
  function exchanger(ntu, ratio, parallel) {
    if (parallel) return -Math.expm1(-ntu * (1 + ratio)) / (1 + ratio);
    if (ratio === 1) return ntu / (1 + ntu);
    const term = -Math.expm1(-ntu * (1 - ratio));
    return term / (1 - ratio + ratio * term);
  }

  function requiredNTU(e, ratio, parallel) {
    // 目標と漸近値が丸め誤差の範囲で重なるときは、有限な面積を返さない。
    if ((parallel ? e * (1 + ratio) : e) >= 1 - 4 * Number.EPSILON) return null;
    if (parallel) return -Math.log1p(-e * (1 + ratio)) / (1 + ratio);
    if (ratio === 1) return e / (1 - e);
    return Math.log1p(e * (1 - ratio) / (1 - e)) / (1 - ratio);
  }

  register({
    id: "heat-exchanger", title: "熱交換器の出口温度と必要面積",
    description: "両流体の温度・流量・比熱から並流と向流の交換熱量を比較し、目標出口温度に必要な面積を逆算します。",
    keywords: "伝熱工学 熱通過率 有効度 温度効率 NTU 熱容量流量", action: "並流と向流を比較する",
    fields: [
      area("streams", "入口温度と流体の条件", "高温側・低温側の順に2行。入口温度 ℃,質量流量 kg/s,定圧比熱 kJ/(kg·K) を入力します。", { rows: 2 }),
      num("u", "熱通過率 U（W/(m²·K)）", 0.001, 1e6), num("surface", "伝熱面積（m²）", 0.0001, 1e5),
      num("target", "低温側の目標出口温度（℃）", -273.14, 1e4),
    ],
    advanced: [setting("fouling", "追加する汚れの熱抵抗（m²·K/W）", 0, 1, 0, "入力したUに含まれない抵抗だけを指定します。")],
    example: { streams: "85,0.8,4.18\n20,0.6,4.18", u: "900", surface: "6", target: "60", fouling: "0.0001" },
  }, v => {
    const data = read(v.streams, "流体", [[-273.14, 1e4], [1e-5, 1e5], [0.001, 1e3]], 2);
    if (data.length !== 2 || data[0][0] <= data[1][0]) throw new Error("1行目を高温、2行目を低温の入口条件にしてください。");
    const [[hot, mh, ch], [cold, mc, cc]] = data;
    if (v.target < cold) throw new Error("目標温度は低温側の入口温度以上にしてください。");
    const h = mh * ch, c = mc * cc;
    const min = Math.min(h, c), ratio = min / Math.max(h, c);
    const u = 1 / (1 / v.u + v.fouling);
    const scale = u / (min * 1000), max = min * (hot - cold);
    const goal = (v.target - cold) * c / max;
    const compare = [true, false].map(parallel => {
      const e = exchanger(v.surface * scale, ratio, parallel);
      const q = e * max, need = requiredNTU(goal, ratio, parallel);
      return [parallel ? "並流" : "向流", 100 * e, q, hot - q / h, cold + q / c,
        need === null ? "有限面積では不可" : need / scale, (cold - v.target) + q / c];
    });
    const graph = grid(100, f => {
      const a = 2 * v.surface * f;
      return [a, ...[true, false].map(parallel => cold + max * exchanger(a * scale, ratio, parallel) / c)];
    });
    return {
      title: "熱交換の有効度と目標温度の比較",
      metrics: [["並流の低温出口", units(compare[0][4], "℃")], ["向流の低温出口", units(compare[1][4], "℃")],
        ["有効な熱通過率", units(u, "W/(m²·K)")], ["NTU", fmt(v.surface * scale)]],
      text: "熱容量流量は高温側 " + units(h, "kW/K") + "、低温側 " + units(c, "kW/K") + "。熱交換量の理論上限は " +
        units(max, "kW") + " です。目標との差は低温側の出口温度から " + v.target + " ℃ を引いた値です。",
      curves: [{ title: "面積と低温側出口", xLabel: "伝熱面積（m²）", yLabel: "温度（℃）",
        series: [series("並流", graph, 1), series("向流", graph, 2)] }],
      tables: [numberTable("同一面積での比較と目標面積", ["流れ", "有効度 %", "熱流量 kW", "高温出口 ℃", "低温出口 ℃", "必要面積 m²", "目標差 K"], compare)],
      note: "定常、単相、比熱と熱通過率一定、外部への熱損失なしの理想的な並流・向流です。相変化や多パスには対応しません。",
    };
  });

  register({
    id: "gas-cycle", title: "理想気体の状態変化と熱収支",
    description: "定積・定圧・等温・断熱の各過程をつなぎ、状態量、仕事、熱量とサイクルの収支を検算します。",
    keywords: "熱力学 第一法則 オットーサイクル 熱効率 圧縮 膨張 エントロピー", action: "状態変化を追う",
    fields: [
      num("p", "初期の絶対圧力（kPa）", 0.001, 1e7), num("volume", "初期体積（L）", 1e-5, 1e7),
      num("temp", "初期温度（K）", 1, 1e5),
      area("steps", "過程と終点の値", "過程,終点を1行ずつ。定積だけは終点温度 K、定圧・等温・断熱は終点体積 L を指定します。30過程まで。"),
    ],
    advanced: [setting("gamma", "比熱比 κ", 1.01, 2, 1.4, "全過程で共通とします。")],
    example: { p: "100", volume: "1", temp: "300", steps: "断熱,0.125\n定積,1800\n断熱,1\n定積,300", gamma: "1.4" },
  }, v => {
    const steps = read(v.steps, "過程", [null, [1e-5, 1e7]], 30);
    const nr = v.p * v.volume / v.temp, cv = nr / (v.gamma - 1);
    let t = v.temp, volume = v.volume;
    const states = [[0, "初期", v.p, volume, t]], balance = [];
    const path = [[volume, v.p]];
    steps.forEach(([type, end], i) => {
      const label = (i + 1) + "行目の";
      if (!["定積", "定圧", "等温", "断熱"].includes(type)) throw new Error(label + "過程は定積・定圧・等温・断熱のいずれかです。");
      const nextV = type === "定積" ? volume : end;
      const ratio = nextV / volume;
      const nextT = { 定積: end, 定圧: t * ratio, 等温: t, 断熱: t * ratio ** (1 - v.gamma) }[type];
      const pressure = nr * nextT / nextV;
      if (nextT < 0.01 || nextT > 1e7 || pressure < 1e-8 || pressure > 1e12) throw new Error(label + "終点温度か圧力が計算範囲外です。");
      const du = cv * (nextT - t);
      const work = { 定積: 0, 定圧: nr * (nextT - t), 等温: nr * t * Math.log(ratio), 断熱: -du }[type];
      const entropy = type === "断熱" ? 0 : cv * Math.log(nextT / t) + nr * Math.log(ratio);
      // 体積の小さい側で急になる等温線・断熱線は、対数体積を等分して描く。
      if (type === "等温" || type === "断熱") {
        const power = type === "等温" ? 1 : v.gamma;
        const startP = states.at(-1)[2];
        for (let j = 1; j < 96; j++) {
          const scale = ratio ** (j / 96);
          path.push([volume * scale, startP / scale ** power]);
        }
      }
      path.push([nextV, pressure]);
      states.push([i + 1, type, pressure, nextV, nextT]);
      balance.push([i + 1, type, du + work, work, du, entropy]);
      volume = nextV;
      t = nextT;
    });
    const closed = Math.abs(t / v.temp - 1) <= 1e-9 && Math.abs(volume / v.volume - 1) <= 1e-9;
    const heat = sum(balance.map(row => Math.max(row[2], 0))), out = -sum(balance.map(row => Math.min(row[2], 0)));
    const net = clean(sum(balance.map(row => row[3])), sum(balance.map(row => Math.abs(row[3]))));
    const metrics = [["吸熱", units(heat, "J")], ["放熱", units(out, "J")], ["正味仕事", units(net, "J")],
      ["内部エネルギー変化", units(cv * (t - v.temp), "J")]];
    if (closed && heat > 0 && out > 0 && net > 0 && net < heat) metrics.push(["熱効率", units(100 * net / heat, "%")]);
    return {
      title: closed ? "初期状態に戻るサイクルの熱収支" : "初期状態から終点までの熱収支",
      metrics,
      text: "気体が受け取る熱と気体が外にする仕事が正です。ΔU = Q − W を各過程で確認できます。" +
        (closed ? "終点と初期状態は相対差10⁻⁹以内です。" : "終点で初期状態に戻っていないため、熱効率を表示しません。"),
      curves: [{ ...plot("気体の状態変化", "体積（L）", "絶対圧（kPa）", path), markers: states.map(row => [row[3], row[2]]) }],
      tables: [numberTable("各過程の終点", ["番号", "過程", "絶対圧 kPa", "体積 L", "温度 K"], states),
        numberTable("熱力学第一法則の検算", ["番号", "過程", "熱 Q J", "仕事 W J", "ΔU J", "ΔS J/K"], balance)],
      note: "固定量の理想気体を準静的に変化させます。比熱一定、断熱過程は可逆とし、摩擦・漏れ・相変化を含みません。",
    };
  });

  function stepResponse(z) {
    if (z < 1) {
      const b = Math.sqrt((1 - z) * (1 + z));
      return x => 1 - Math.exp(-z * x) * (Math.cos(b * x) + (z / b) * Math.sin(b * x));
    }
    if (z === 1) return x => 1 - (1 + x) * Math.exp(-x);
    const b = Math.sqrt((z - 1) * (z + 1)), fast = z + b, slow = 1 / fast;
    return x => 1 - Math.exp(-slow * x) * (1 - slow * Math.expm1(-2 * b * x) / (2 * b));
  }

  // 単調な区間で境界を二分する。図のサンプル点に依存せず応答時間を求める。
  function crossing(response, target, left, right) {
    const rising = response(left) < target;
    for (let i = 0; i < 65; i++) {
      const mid = (left + right) / 2;
      if ((response(mid) < target) === rising) left = mid;
      else right = mid;
    }
    return right;
  }

  register({
    id: "servo-step", title: "二次遅れ系のステップ応答",
    description: "制御系の減衰比を変えて、立上り時間・行き過ぎ量・整定時間をグラフで比較します。",
    keywords: "制御工学 フィードバック 過減衰 臨界減衰 オーバーシュート 過渡応答", action: "応答を比較する",
    fields: [
      num("omega", "固有角周波数 ωn（rad/s）", 0.001, 1e6),
      num("damping", "減衰比 ζ", 0.02, 20),
      num("final", "定常値（初期値は0）", 0.0001, 1e6),
    ],
    advanced: [setting("other", "比較する減衰比", 0.02, 20, 1), setting("band", "整定の許容幅（定常値の±%）", 0.1, 20, 2)],
    example: { omega: "8", damping: "0.3", final: "1", other: "0.7", band: "2" },
  }, v => {
    const cases = [v.damping, v.other].map(z => {
      const response = stepResponse(z);
      const peak = z < 1 ? Math.PI / Math.sqrt((1 - z) * (1 + z)) : null;
      const overshoot = peak ? Math.exp(-z * peak) : 0;
      const firstEnd = Math.min(peak ?? Infinity, 30 * Math.max(1, z));
      const reach = fraction => crossing(response, fraction, 0, firstEnd) / v.omega;
      const band = v.band / 100;
      // まだ許容帯を外れる最後の極値を求め、その直後の交点からは許容帯内。
      let k = 0;
      if (peak) while (Math.exp(-z * (k + 1) * peak) > band) k++;
      const start = k ? k * peak : 0;
      const settled = crossing(response, k % 2 ? 1 + band : 1 - band, start, start + firstEnd) / v.omega;
      return { z, response, peak, overshoot, settled, low: reach(0.1), high: reach(0.9) };
    });
    const first = cases[0];
    const stop = 1.4 * Math.max(...cases.map(c => Math.max(c.high, c.settled)));
    const graph = grid(1200, f => [stop * f, ...cases.map(c => v.final * c.response(v.omega * stop * f))]);
    return {
      title: "二次系のステップ応答と時間指標",
      metrics: [["立上り（10〜90%）", units(first.high - first.low, "s")], ["行き過ぎ量", units(100 * first.overshoot, "%")],
        ["整定時間", units(first.settled, "s")], ["最大値（極限を含む）", fmt(v.final * (1 + first.overshoot))]],
      text: "定常値の ±" + v.band + "% に入って以後出ない時刻を整定時間とします。表の時間はグラフの刻みと独立に計算します。",
      curves: [{ title: "減衰比による変化", xLabel: "時間（s）", yLabel: "出力", series: [
        series("指定", graph, 1), series("比較", graph, 2),
        { label: "上限", points: [0, stop].map(x => [x, v.final * (1 + v.band / 100)]) },
        { label: "下限", points: [0, stop].map(x => [x, v.final * (1 - v.band / 100)]) },
      ] }],
      tables: [numberTable("応答の比較", ["条件", "ζ", "10%到達 s", "90%到達 s", "立上り s", "第1ピーク s", "行き過ぎ %", "整定 s"],
        cases.map((c, i) => [i ? "比較" : "指定", c.z, c.low, c.high, c.high - c.low, c.peak ? c.peak / v.omega : dash, 100 * c.overshoot, c.settled])),
        numberTable("表示区間を60等分した応答", ["時間 s", "指定", "比較"], graph.filter((_, i) => i % 20 === 0))],
      note: "分母が s² + 2ζωn s + ωn² で分子は定数の安定な二次系です。むだ時間や零点は含みません。ζ が1以上のとき有限時間にピークはありません。",
    };
  });

  register({
    id: "power-factor", title: "交流負荷の合成と力率改善",
    description: "遅れと進みの負荷を合成し、目標力率に必要なコンデンサ容量と線電流の変化を比較します。",
    keywords: "交流電力 皮相電力 無効電力 三相 スター デルタ 単相 位相", action: "電力と補償量を求める",
    fields: [
      select("system", "電源と補償コンデンサの結線", [["single", "単相"], ["star", "平衡三相・Y結線"], ["delta", "平衡三相・Δ結線"]]),
      num("volts", "線間電圧の実効値（V）", 0.1, 1e5),
      num("hz", "周波数（Hz）", 0.1, 1e5),
      area("loads", "並列負荷の内訳", "有効電力 kW,力率の絶対値（0.01〜1）,遅れ または 進み。三相は3相分の合計電力を1行にします。100行まで。"),
      num("goal", "目標力率（遅れ）", 0.01, 1),
    ],
    advanced: [setting("capacity", "比較用コンデンサの1相分の容量（μF）", 0, 1e8, 0, "0なら比較用の行を省きます。")],
    example: { system: "delta", volts: "200", hz: "60", loads: "4,0.7,遅れ\n2.5,0.8,遅れ\n1.5,0.95,進み", goal: "0.95", capacity: "100" },
  }, v => {
    const tangent = pf => Math.sqrt((1 - pf) * (1 + pf)) / pf;
    const detail = read(v.loads, "負荷", [[0.0001, 1e6], [0.01, 1], null]).map(([p, pf, side], i) => {
      if (!["遅れ", "進み"].includes(side)) throw new Error((i + 1) + "行目の位相は遅れか進みで指定してください。");
      return [i + 1, p, p * tangent(pf) * (side === "進み" ? -1 : 1), p / pf, pf, side];
    });
    const p = sum(detail.map(row => row[1])), q = clean(sum(detail.map(row => row[2])), p);
    const needed = Math.max(0, clean(q - p * tangent(v.goal), p));
    const factor = 2 * Math.PI * v.hz * v.volts ** 2 * (v.system === "delta" ? 3 : 1) / 1e9;
    const current = s => s * 1000 / (v.volts * (v.system === "single" ? 1 : Math.sqrt(3)));
    function state(name, qc) {
      const net = clean(q - qc, p);
      const s = Math.hypot(p, net);
      return [name, qc / factor, qc, net, s, p / s, net === 0 ? "一致" : net > 0 ? "遅れ" : "進み", current(s)];
    }
    const before = state("補償前", 0), after = state("必要量", needed);
    const compare = [before, after];
    if (v.capacity) compare.push(state("比較用", v.capacity * factor));
    return {
      title: "合成した交流電力と補償前後の比較",
      metrics: [["合計有効電力", units(p, "kW")], ["合成力率", fmt(before[5])], ["必要な補償量", units(needed, "kvar")],
        ["1相あたりの必要容量", units(after[1], "μF")], ["補償後の線電流", units(after[7], "A")]],
      text: q < 0 ? "合成負荷は進みです。コンデンサを追加すると進みが増すので必要量を0としています。" :
        needed === 0 ? "遅れ力率はすでに目標以上です。" : "電源側の線電流が " + units(before[7] - after[7], "A") + " 減る計算です。",
      tables: [numberTable("コンデンサによる補償", ["条件", "容量 μF/相", "補償 kvar", "正味 kvar", "皮相 kVA", "力率", "位相", "線電流 A"], compare),
        numberTable("負荷の内訳", ["行", "有効 kW", "無効 kvar", "皮相 kVA", "力率", "位相"], detail)],
      note: "無効電力は遅れを正とします。正弦波・理想電源・損失のないコンデンサでの演習です。高調波や開閉過渡、耐圧、安全規格を含む機器選定には使えません。",
    };
  });

  register({
    id: "capacitor-cycle", title: "コンデンサの充放電としきい値",
    description: "電源と抵抗が切り替わるRC回路で、電圧の推移、しきい値を通る時刻と区間ごとの損失を追います。",
    keywords: "電気回路 時定数 過渡現象 蓄積エネルギー 矩形波 スイッチ", action: "充放電を追う",
    fields: [
      num("cap", "静電容量（μF）", 0.0001, 1e6),
      num("initial", "コンデンサの初期電圧（V）", -1e4, 1e4),
      area("pattern", "切り替え順の電源条件", "電源電圧 V,直列抵抗 kΩ,継続時間 ms。放電は電源電圧を0にします。20区間まで。"),
      num("threshold", "通過を調べる電圧（V）", -1e4, 1e4),
    ],
    advanced: [num("cycles", "パターンの繰り返し回数", 1, 10, { step: 1, initial: "1" })],
    example: { cap: "10", initial: "0", pattern: "5,1,20\n0,2,25", threshold: "2.5", cycles: "3" },
  }, v => {
    const pattern = read(v.pattern, "電源条件", [[-1e4, 1e4], [0.001, 1e6], [0.0001, 1e6]], 20);
    let start = 0, volts = v.initial, loss = 0;
    const points = [[0, volts]], intervals = [], crossings = [], markers = [];
    for (let cycle = 1; cycle <= v.cycles; cycle++) {
      pattern.forEach(([source, r, duration], i) => {
        const tau = r * v.cap;
        const delta = source - volts;
        const at = t => t / tau < 0.5 ? volts - delta * Math.expm1(-t / tau) : source - delta * Math.exp(-t / tau);
        const next = at(duration);
        const heat = -0.5 * v.cap * delta ** 2 * Math.expm1(-2 * duration / tau);
        loss += heat;
        const id = cycle + "周目 " + (i + 1);
        // 左開右閉。区間開始時の一致と無限時間後の漸近値を通過とみなさない。
        if (delta && (v.threshold > volts && v.threshold < source || v.threshold < volts && v.threshold > source)) {
          const f = (v.threshold - volts) / delta;
          const dt = tau * (f < 0.5 ? -Math.log1p(-f) : Math.log(Math.abs(delta)) - Math.log(Math.abs(source - v.threshold)));
          if (dt <= duration * (1 + 1e-13)) {
            const time = start + Math.min(dt, duration);
            crossings.push([id, delta > 0 ? "上昇" : "下降", time, time - start]);
            markers.push([time, v.threshold]);
          }
        }
        for (let j = 1; j < 32; j++) {
          const t = Math.min(duration, 15 * tau) * (j / 32) ** 2;
          points.push([start + t, at(t)]);
        }
        start += duration;
        intervals.push([id, start, tau, volts, next, delta / r, heat]);
        points.push([start, next]);
        volts = next;
      });
    }
    return {
      title: "スイッチ切り替え時の電圧とエネルギー",
      metrics: [["終了時刻", units(start, "ms")], ["最終電圧", units(volts, "V")], ["通過回数", crossings.length],
        ["抵抗の総損失", units(loss, "μJ")], ["最終蓄積エネルギー", units(v.cap * volts ** 2 / 2, "μJ")]],
      text: "時定数 τ = RC。切り替え前の終端電圧を次の区間の初期値に使います。通過時刻は " + v.threshold + " V に達する解析解です。",
      curves: [{ title: "充放電波形", xLabel: "時間（ms）", yLabel: "電圧（V）", markers, series: [
        { label: "電圧", points }, { label: "基準", points: [[0, v.threshold], [start, v.threshold]] },
      ] }],
      tables: [numberTable("しきい値への到達", ["区間", "向き", "通算時刻 ms", "区間開始から ms"], crossings.length ? crossings : [[dash, "通過なし", dash, dash]]),
        numberTable("区間ごとの充放電", ["区間", "終了 ms", "時定数 ms", "開始 V", "終了 V", "初期電流 mA", "損失 μJ"], intervals)],
      note: "初期時刻での一致と電源電圧に漸近するだけの場合は通過回数に含めません。理想的な電圧源、抵抗、コンデンサを使い、漏れや寄生要素は扱いません。",
    };
  });

  // 2～4入力なので、各変数を 0・1・不問 とする全候補は最大81通り。
  function minimize(n, truth, free) {
    const size = 2 ** n;
    const candidates = [];
    for (let fixed = 0; fixed < size; fixed++) {
      for (let bits = 0; bits < size; bits++) {
        if ((bits & fixed) !== bits) continue;
        let covered = 0;
        for (let j = 0; j < size; j++) if ((j & fixed) === bits) covered |= 1 << j;
        if (!(covered & truth) || (covered & ~(truth | free))) continue;
        const names = Array.from("ABCD".slice(0, n)).flatMap((letter, j) => {
          const bit = 1 << (n - 1 - j);
          return fixed & bit ? [bits & bit ? letter : letter + "′"] : [];
        });
        candidates.push({ covered, term: names.join("") || "1", count: names.length });
      }
    }
    const primes = candidates.filter(c => !candidates.some(d => c !== d && (c.covered & d.covered) === c.covered));
    const memo = new Map([[0, { groups: [], letters: 0 }]]);
    function solve(remaining) {
      if (memo.has(remaining)) return memo.get(remaining);
      const first = remaining & -remaining;
      let best;
      for (const p of primes) {
        if (!(p.covered & first)) continue;
        const sub = solve(remaining & ~p.covered);
        const groups = [p, ...sub.groups], letters = p.count + sub.letters;
        if (!best || groups.length < best.groups.length || groups.length === best.groups.length && letters < best.letters) {
          best = { groups, letters };
        }
      }
      memo.set(remaining, best);
      return best;
    }
    return solve(truth);
  }

  register({
    id: "karnaugh", title: "カルノー図と論理式の簡単化",
    description: "2〜4変数の真理値表からカルノー図を作り、任意項を利用した最小積和形を各入力で検算します。",
    keywords: "デジタル回路 論理回路 ブール代数 最小項 ドントケア AND OR NOT", action: "論理式を整理する",
    fields: [
      select("digits", "変数の数（左が最上位）", [["2", "2変数 A B"], ["3", "3変数 A B C"], ["4", "4変数 A B C D"]]),
      input("ones", "出力が1になる番号", { hint: "2進の入力を10進でカンマ区切り。例　011は3。1になる入力がないときは「なし」。" }),
    ],
    advanced: [input("free", "出力が0でも1でもよい番号", { hint: "任意項の番号をカンマ区切り。空欄なら指定なし。" })],
    example: { digits: "4", ones: "0,2,5,7,8,10,13", free: "15" },
  }, v => {
    const n = Number(v.digits), size = 2 ** n;
    function bits(raw) {
      if (!raw || raw === "なし") return 0;
      let mask = 0;
      for (const part of split(raw)) {
        const i = value(part, "入力番号", 0, size - 1, true);
        if (mask & (1 << i)) throw new Error("入力番号 " + i + " が重複しています。");
        mask |= 1 << i;
      }
      return mask;
    }
    const truth = bits(v.ones), free = bits(v.free);
    if (truth & free) throw new Error("1の番号と任意項に同じ番号があります。");
    const { groups, letters } = minimize(n, truth, free);
    const result = groups.reduce((mask, g) => mask | g.covered, 0);
    const indices = Array.from({ length: size }, (_, i) => i);
    const names = "ABCD".slice(0, n);
    const binary = (i, len) => i.toString(2).padStart(len, "0");
    const gray = len => len === 1 ? [0, 1] : [0, 1, 3, 2];
    const left = Math.floor(n / 2), right = n - left;
    const literal = i => free & (1 << i) ? "X" : truth >> i & 1;
    const covered = mask => indices.filter(i => mask & (1 << i)).join(", ") || dash;
    const tables = [table("カルノー図（出力 / 番号）", [names.slice(0, left) + " ＼ " + names.slice(left), ...gray(right).map(j => binary(j, right))],
      gray(left).map(row => [binary(row, left), ...gray(right).map(col => {
        const i = (row << right) + col;
        return literal(i) + " / " + i;
      })]))];
    if (groups.length) tables.push(table("採用したグループ", ["積項", "1の番号", "利用したX"], groups.map(g =>
      [g.term, covered(g.covered & truth), covered(g.covered & free)])));
    tables.push(table("全入力での検算", ["番号", ...names, "指定", "式の値", "照合"], indices.map(i => [
      i, ...binary(i, n), literal(i), result >> i & 1, free & (1 << i) ? "任意" : (truth ^ result) & (1 << i) ? "不一致" : "一致",
    ])));
    return {
      title: "F = " + (groups.map(g => g.term).join(" + ") || "0"),
      metrics: [["積項数", groups.length], ["変数の延べ数", letters], ["入力の組", size]], tables,
      text: "文字の右の ′ は否定、並べた文字は論理積、+ は論理和です。X は0にも1にもできる任意項です。",
      note: "積項数を最小にし、同数なら変数の延べ数が少ない積和形を1つ選びます。図の上下端と左右端はそれぞれ隣り合っています。",
    };
  });

  function thousandths(raw, label, min, max) {
    const n = value(raw, label, min, max);
    const integer = Math.round(1000 * n);
    if (integer / 1000 !== n) throw new Error(label + "は小数第3位までで指定してください。");
    return integer;
  }

  // 刃幅を各部品に加算し、計画上は整数のμmで扱う。まず長い順に端材が最小になる母材に詰める。
  function planCuts(sizes, available) {
    const bins = [];
    for (const piece of sizes) {
      let target = null;
      for (const bin of bins) {
        if (piece <= bin.left && (!target || bin.left < target.left)) target = bin;
      }
      if (!target) {
        target = { left: available, pieces: [] };
        bins.push(target);
      }
      target.left -= piece;
      target.pieces.push(piece);
    }
    let lower = Math.max(Math.ceil(sum(sizes) / available), sizes.filter(x => x * 2 > available).length);
    if (lower === bins.length || sizes.length > 40) return { plan: bins, lower };
    // 同じ残量の母材は交換可能。固定の探索予算に達したら最後に確認できた下限までを返す。
    let remaining = 80000;
    while (lower < bins.length && remaining > 0) {
      const trial = Array.from({ length: lower }, () => ({ left: available, pieces: [] }));
      function fit(index) {
        if (index === sizes.length) return true;
        if (--remaining <= 0) return false;
        const tried = new Set();
        const piece = sizes[index];
        for (const bin of trial) {
          if (piece > bin.left || tried.has(bin.left)) continue;
          tried.add(bin.left);
          bin.left -= piece;
          bin.pieces.push(piece);
          if (fit(index + 1)) return true;
          bin.pieces.pop();
          bin.left += piece;
          if (remaining <= 0) return false;
        }
        return false;
      }
      if (fit(0)) return { plan: trial, lower };
      if (remaining > 0) lower++;
    }
    return { plan: bins, lower };
  }

  register({
    id: "stock-cut", title: "棒材の切り出し計画",
    description: "棒材の定尺、刃幅、端部の余白を考慮して必要本数を見積もり、切断順と残材の一覧を作ります。",
    keywords: "加工実習 工作 材料取り カットリスト 歩留まり 切断ロス 端材", action: "切り出し順を決める",
    fields: [
      num("length", "母材1本の長さ（mm）", 0.001, 1e6),
      area("pieces", "切り出す寸法と本数", "完成長さ mm,本数。長さはすべて小数第3位まで。同一材料で100行、合計300本まで。"),
    ],
    advanced: [
      setting("kerf", "1本ごとの切りしろ（mm）", 0, 1e4, 0, "最後の1本にも加算します。"),
      setting("trim", "母材の片端ごとに除く長さ（mm）", 0, 1e5, 0, "端面仕上げの刃幅を含めます。"),
      setting("reuse", "残材を保管する最小長さ（mm）", 0, 1e6, 0),
    ],
    example: { length: "2000", pieces: "875,4\n660,3\n400,3\n295,2", kerf: "2.5", trim: "5", reuse: "250" },
  }, v => {
    const length = thousandths(v.length, "母材の長さ", 0.001, 1e6);
    const kerf = thousandths(v.kerf, "切りしろ", 0, 1e4);
    const trim = thousandths(v.trim, "端部の余白", 0, 1e5);
    const reuse = thousandths(v.reuse, "最小長さ", 0, 1e6);
    const available = length - 2 * trim;
    if (available <= 0) throw new Error("母材から両端を除いた長さが0以下です。");
    const sizes = [];
    for (const [size, count] of read(v.pieces, "切り出し寸法", [null, [1, 300, true]])) {
      const piece = thousandths(size, "完成長さ", 0.001, 1e6) + kerf;
      if (piece > available) throw new Error(size + " mm は切りしろを含めると母材の有効長を超えます。");
      if (sizes.length + count > 300) throw new Error("切り出し本数は合計300本以内です。");
      for (let i = 0; i < count; i++) sizes.push(piece);
    }
    sizes.sort((a, b) => b - a);
    const { plan, lower } = planCuts(sizes, available);
    const parts = sum(sizes) - kerf * sizes.length;
    const order = [];
    const summary = plan.map(({ pieces, left }, i) => {
      let cursor = trim;
      const list = pieces.map((n, j) => {
        const size = (n - kerf) / 1000;
        order.push([i + 1, j + 1, size, cursor / 1000, (cursor + n - kerf) / 1000, (cursor + n) / 1000]);
        cursor += n;
        return size;
      });
      return [i + 1, list.join(" ＋ "), pieces.length, pieces.length * kerf / 1000, left / 1000, left === 0 ? dash : left >= reuse ? "保管" : "短尺"];
    });
    return {
      title: plan.length === lower ? "最小本数での材料取り" : "材料取りの候補（最小本数は未確定）",
      metrics: [["母材", plan.length + "本"], ["完成品", sizes.length + "本"], ["製品歩留まり", units(100 * parts / (length * plan.length), "%")],
        ["残材合計", units(sum(plan.map(bin => bin.left)) / 1000, "mm")]],
      text: "確認済みの下限は " + lower + " 本です。完成長さの合計 " + parts / 1000 + " mm、切りしろ " +
        sizes.length * kerf / 1000 + " mm、両端除去 " + 2 * plan.length * trim / 1000 + " mm。位置は切断前の母材の左端を0とします。",
      tables: [table("母材ごとの割り付け", ["母材", "切り出す長さ mm", "本数", "切りしろ mm", "残材 mm", "区分"], summary),
        table("切り出し順と位置", ["母材", "順", "完成長 mm", "始点 mm", "終点 mm", "刃幅後 mm"], order)],
      tasks: summary.map(row => "母材" + row[0] + "の寸法・本数を照合（" + row[2] + "本、残材 " + row[4] + " mm）"),
      note: "各完成品に切りしろ1回分を確保します。40本以内では候補の改善を探索します。寸法公差や固定に必要な余長は別途見込んでください。",
    };
  });

  function station(raw) {
    const name = raw.normalize("NFKC").trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.ー-]{0,23}$/u.test(name)) throw new Error("地点名は文字か数字で始め、空白を含めず24文字以内にしてください。");
    return name;
  }

  // 正の辺長を持つ小規模な経路網。入力順での再現性を保ち、同距離なら辺数の少ない経路を残す。
  function routes(graph, start, closed, omit = null) {
    const best = new Map([[start, { cost: 0, hops: 0 }]]);
    const fixed = new Set();
    const better = (a, b) => !b || a.cost < b.cost || (a.cost === b.cost && a.hops < b.hops);
    while (true) {
      let node, record;
      for (const [key, candidate] of best) {
        if (!fixed.has(key) && better(candidate, record)) {
          node = key;
          record = candidate;
        }
      }
      if (!record) break;
      fixed.add(node);
      for (const { to, cost, id } of graph.get(node)) {
        if (closed.has(id) || id === omit || fixed.has(to)) continue;
        const candidate = { cost: record.cost + cost, hops: record.hops + 1, via: node, id };
        if (better(candidate, best.get(to))) best.set(to, candidate);
      }
    }
    return best;
  }

  function traceRoute(best, end) {
    const route = [];
    for (let name = end; name; name = best.get(name).via) route.push([name, best.get(name)]);
    return route.reverse();
  }

  register({
    id: "path-finder", title: "経路網の最短ルート探索",
    description: "地点と区間費用から最短経路を調べ、通行止めによる増加量や各区間を避けた場合の迂回路を比較します。",
    keywords: "離散数学 情報工学 ダイクストラ Dijkstra 経路探索 グラフ理論 通学 動線", action: "経路と迂回路を調べる",
    fields: [
      area("edges", "区間の一覧", "始点,終点,正の費用。時間・距離など同じ単位で小数第3位まで。地点名は空白なし。120地点、400区間まで。", { rows: 7, maxLength: 40000 }),
      input("from", "出発地"), input("to", "目的地"),
      select("mode", "区間の方向", [["both", "双方向"], ["one", "入力した方向のみ"]]),
    ],
    advanced: [input("blocked", "通行止めにする行番号", { hint: "1始まり、複数ならカンマ区切り。双方向なら両側が通れなくなります。" }),
      select("unit", "費用の単位", [["cost", "費用（単位なし）"], ["min", "分"], ["km", "km"], ["yen", "円"]])],
    example: { edges: "駅,東門,5\n駅,西門,4\n東門,食堂,3\n西門,食堂,3\n食堂,講義棟,4\n東門,講義棟,9\n西門,講義棟,12",
      from: "駅", to: "講義棟", mode: "both", blocked: "4", unit: "min" },
  }, v => {
    const edges = read(v.edges, "区間", [null, null, null], 400);
    const start = station(v.from), goal = station(v.to);
    const graph = new Map(), closed = new Set();
    edges.forEach(([rawA, rawB, rawCost], i) => {
      const a = station(rawA), b = station(rawB);
      const cost = thousandths(rawCost, (i + 1) + "行目の費用", 0.001, 1e8);
      if (a === b) throw new Error((i + 1) + "行目の始点と終点を別にしてください。");
      if (!graph.has(a)) graph.set(a, []);
      if (!graph.has(b)) graph.set(b, []);
      graph.get(a).push({ to: b, cost, id: i + 1 });
      if (v.mode === "both") graph.get(b).push({ to: a, cost, id: i + 1 });
    });
    if (graph.size > 120) throw new Error("地点は120か所以内です。");
    if (start === goal || !graph.has(start) || !graph.has(goal)) throw new Error("出発地と目的地は区間に含まれる異なる地点にしてください。");
    if (v.blocked) for (const item of split(v.blocked)) closed.add(value(item, "通行止めの行番号", 1, edges.length, true));
    const unit = { cost: "", min: " 分", km: " km", yen: " 円" }[v.unit];
    const base = routes(graph, start, new Set());
    const best = closed.size ? routes(graph, start, closed) : base;
    const describe = record => record ? record.cost / 1000 + unit : "到達不可";
    const full = map => traceRoute(map, goal).map(([name]) => name).join(" → ");
    const route = best.has(goal) ? traceRoute(best, goal) : [];
    const detours = route.slice(1).map(([name, { id, via }]) => {
      const alt = routes(graph, start, closed, id);
      const found = alt.get(goal);
      return [id, via + " → " + name, describe(found), found ? (found.cost - best.get(goal).cost) / 1000 : dash, found ? full(alt) : dash];
    });
    const tables = [];
    if (route.length) {
      tables.push(table("最短経路の内訳", ["地点", "到着に使う行番号", "区間費用" + unit, "累積費用" + unit],
        route.map(([name, item], i) => [name, item.id ?? dash, i ? (item.cost - route[i - 1][1].cost) / 1000 : 0, item.cost / 1000])));
      tables.push(table("さらに1区間ずつ使えなくした場合", ["行番号", "除外区間", "総費用", "増加" + unit, "迂回路"], detours));
    }
    tables.push(table("出発地から全地点への最短費用", ["地点", "閉鎖前", "現在", "直前の地点"],
      Array.from(graph.keys(), name => [name, describe(base.get(name)), describe(best.get(name)), best.get(name)?.via ?? dash])));
    const metrics = [["現在の最短費用", describe(best.get(goal))], ["閉鎖前", describe(base.get(goal))], ["到達地点（出発地を含む）", best.size + " / " + graph.size]];
    if (route.length) metrics.push(["閉鎖による増加", (best.get(goal).cost - base.get(goal).cost) / 1000 + unit]);
    return {
      title: route.length ? "出発地から目的地への最短ルート" : "現在の条件では目的地へ到達できません",
      metrics, tables,
      text: (route.length ? full(best) + "。" : "区間の向きと通行止めを確認してください。") +
        (closed.size && base.has(goal) ? "閉鎖前の経路は " + full(base) + " です。" : ""),
      note: "ダイクストラ法で総費用を最小にします。同じ費用なら区間数の少ない経路を優先し、同数なら先に見つけたものを表示します。乗換待ちや時間変動は含みません。",
    };
  });

  if (node) module.exports = tools;
  else window.manabi.design = tools;
})();
