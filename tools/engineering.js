(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, area, select, table, value, rows } = node ? require("./common.js") : window.manabi.common;

  const tau = 2 * Math.PI;
  const fmt = n => Number(n.toPrecision(9));
  const sum = numbers => numbers.reduce((total, number) => total + number, 0);
  const ordered = numbers => [...new Set(numbers)].sort((a, b) => a - b);
  const curve = (title, xLabel, yLabel, points) => ({ title, xLabel, yLabel, points });
  const opt = (key, label, min, max, initial = "", props = {}) =>
    num(key, label, min, max, { initial, optional: true, ...props });

  function split(line) {
    const text = line.normalize("NFKC").replaceAll("−", "-");
    const delimiter = text.includes("\t") ? "\t" : /[,、]/.test(text) ? /[,、]/ : / +/;
    return text.split(delimiter).map(s => s.trim());
  }

  function data(raw, label, limit, columns) {
    return rows(raw, label, limit).map((line, i) => {
      const parts = split(line);
      const name = `${label}の${i + 1}行目`;
      if (parts.length !== columns.length) throw new Error(`${name}は${columns.length}列で入力してください。`);
      return columns.map((rule, j) => {
        const position = `${name}の${j + 1}列目`;
        return typeof rule === "function" ? rule(parts[j], position) : value(parts[j], position, ...rule);
      });
    });
  }

  function grid(low, high, divisions) {
    return Array.from({ length: divisions + 1 }, (_, i) =>
      i === divisions ? high : low + (high - low) * i / divisions);
  }

  // 各支点には集中荷重と分布荷重の合力を距離の比で配分する。
  function beam(v) {
    const length = value(v.span, "支点間距離", 0.001, 1e4);
    const uniform = value(v.uniform, "全長の分布荷重", 0, 1e6);
    const points = v.loads ? data(v.loads, "集中荷重", 30, [[0, length], [1e-6, 1e6]]) : [];
    const distributed = v.partial ? data(v.partial, "部分分布荷重", 10, [[0, length], [0, length], [1e-6, 1e6]]) : [];
    if (uniform) distributed.unshift([0, length, uniform]);
    if (!points.length && !distributed.length) throw new Error("集中荷重か分布荷重を1つ以上指定してください。");
    const sections = value(v.divisions || "12", "分割数", 2, 80, true);
    const probe = v.probe ? value(v.probe, "確認位置", 0, length) : null;
    const forces = points.map(([x, load], i) => [`集中${i + 1}`, x, load]);
    for (const [i, [from, to, intensity]] of distributed.entries()) {
      if (from >= to) throw new Error("部分分布荷重の終点は始点より右に指定してください。");
      forces.push([`分布${i + 1}`, (from + to) / 2, intensity * (to - from)]);
    }
    const reactions = forces.map(([kind, x, force]) =>
      [kind, x, force, force * (length - x) / length, force * x / length]);
    const left = sum(reactions.map(row => row[3]));
    const right = sum(reactions.map(row => row[4]));

    // 切断位置の左側にある荷重を集計する。集中荷重の直前と直後は別のせん断力になる。
    const at = x => {
      let before = left;
      let jump = 0;
      let moment = left * x;
      for (const [position, p] of points) {
        if (position < x) {
          before -= p;
          moment -= p * (x - position);
        } else if (position === x) jump += p;
      }
      for (const [a, b, w] of distributed) {
        const width = Math.max(0, Math.min(b, x) - a);
        before -= w * width;
        moment -= w * width * (x - a - width / 2);
      }
      const clean = n => Math.abs(n) < (left + right) * 1e-13 ? 0 : n;
      return [x, x === 0 ? 0 : clean(before), x === length ? 0 : clean(before - jump),
        x === length ? 0 : Math.max(0, moment)];
    };

    const breaks = ordered([0, length, ...points.map(p => p[0]), ...distributed.flatMap(([a, b]) => [a, b])]);
    const positions = [...breaks, ...grid(0, length, sections)];
    if (probe !== null) positions.push(probe);
    // 分布荷重の強さが一定の区間ではせん断力が線形に変わる。格子点以外の極値も抽出する。
    for (let i = 1; i < breaks.length; i++) {
      const a = breaks[i - 1], b = breaks[i];
      const start = at(a)[2], end = at(b)[1];
      if (start > 0 && end < 0) positions.push(a + start * (b - a) / (start - end));
    }
    const values = ordered(positions).map(at);
    const peak = values.reduce((max, row) => row[3] > max[3] ? row : max);
    const shear = values.flatMap(([x, a, b]) => a === b ? [[x, fmt(a)]] : [[x, fmt(a)], [x, fmt(b)]]);
    const result = values.map(([x, a, b, m]) => [x, fmt(a), fmt(b), fmt(m), x === probe ? "指定位置" : ""]);
    return {
      title: "支点反力と梁の断面力",
      metrics: [["反力 A", fmt(left) + " kN"], ["反力 B", fmt(right) + " kN"],
        ["最大曲げモーメント", fmt(peak[3]) + " kN·m"], ["最大となる位置の一例", fmt(peak[0]) + " m"]],
      text: "Aを左端、Bを右端とします。各荷重の合力とAからの距離の積を合計し、支点間距離で割るとBの反力になります。",
      tables: [
        table("反力の内訳", ["荷重", "作用位置 m", "合力 kN", "Aの分担 kN", "Bの分担 kN"],
          reactions.map(([kind, ...numbers]) => [kind, ...numbers.map(fmt)])),
        table("各断面での値", ["位置 m", "左直前 V kN", "右直後 V kN", "M kN·m", "備考"], result)
      ],
      curves: [
        curve("せん断力図", "位置 x（m）", "V（kN）", shear),
        curve("曲げモーメント図", "位置 x（m）", "M（kN·m）", values.map(([x, , , m]) => [x, fmt(m)]))
      ],
      note: "静的な鉛直下向き荷重のみ。左側の上向き合力と下に凸の曲げを正とします。分布荷重は重ね合わせ、支点の外側は0で示します。図は計算点を結んだ近似です。たわみや強度の判定は含みません。"
    };
  }

  function resistors(v) {
    if (!["voltage", "current"].includes(v.source)) throw new Error("電源の種類を選んでください。");
    const source = value(v.sourceValue, "電源の値", 0, 1e6);
    const lead = value(v.seriesR || "0", "追加直列抵抗", 0, 1e9);
    const limit = v.reference ? value(v.reference, "比較する電力", 1e-9, 1e9) : null;
    const banks = rows(v.banks, "抵抗値", 30).map((line, i) => {
      const resistances = split(line).map(r => value(r, `抵抗値の${i + 1}行目`, 1e-6, 1e9));
      return { resistances, total: 1 / sum(resistances.map(r => 1 / r)) };
    });
    if (sum(banks.map(b => b.resistances.length)) > 30) throw new Error("入力できる抵抗は合計30本までです。");
    const equivalent = sum(banks.map(b => b.total)) + lead;
    const amps = v.source === "voltage" ? source / equivalent : source / 1000;
    const volts = amps * equivalent;
    const parts = [];
    let ceiling = Infinity;
    const groups = banks.map(({ resistances, total }, i) => {
      const potential = amps * total;
      for (const [j, ohms] of resistances.entries()) {
        const current = potential / ohms;
        const power = potential * current;
        const part = [`R${i + 1}-${j + 1}`, ohms, fmt(potential), fmt(current * 1000), fmt(power * 1000)];
        if (limit !== null) {
          part.push(power * 1000 > limit * (1 + 1e-13) ? "超過" : "以下");
          ceiling = Math.min(ceiling, Math.sqrt(limit / 1000 * ohms) * equivalent / total);
        }
        parts.push(part);
      }
      return [i + 1, fmt(total), fmt(potential), fmt(potential * amps * 1000)];
    });
    if (lead) groups.push(["追加直列", lead, fmt(amps * lead), fmt(amps ** 2 * lead * 1000)]);
    const headers = ["抵抗", "Ω", "電圧 V", "電流 mA", "電力 mW"];
    const metrics = [["合成抵抗", fmt(equivalent) + " Ω"], ["電源電圧", fmt(volts) + " V"],
      ["全電流", fmt(amps * 1000) + " mA"], ["総電力", fmt(amps * volts * 1000) + " mW"]];
    if (limit !== null) {
      headers.push("比較値");
      metrics.push(["入力抵抗のいずれかが比較値に達する電圧", fmt(ceiling) + " V"]);
    }
    return {
      title: "並列ブロックを直列につないだ回路", metrics,
      text: "各行の合成抵抗は抵抗値の逆数の和を逆数にして求めます。各ブロックに流れ込む全電流は同じです。",
      tables: [table("直列部分ごとの内訳", ["行", "合成抵抗 Ω", "電圧降下 V", "電力 mW"], groups),
        table("各抵抗の電流と電力", headers, parts)],
      bars: { title: "入力した抵抗の消費電力", unit: "mW", rows: parts.map(row => [row[0], row[4]]) },
      note: "理想的な直流回路です。比較電力は各行に記入した抵抗にだけ適用し、追加直列抵抗には適用しません。発熱や許容電力の安全判定はできません。"
    };
  }

  const sweepFields = [
    opt("start", "周波数範囲の下限（Hz）", 0, 1e9),
    opt("end", "周波数範囲の上限（Hz）", 1e-9, 1e9),
    opt("steps", "周波数範囲の分割数", 4, 80, "24", { step: 1 })
  ];
  function sweep(v, from, to, landmarks, minimum) {
    if (!!v.start !== !!v.end) throw new Error("周波数の範囲を指定するときは下限と上限を両方入力してください。");
    const low = v.start ? value(v.start, "下限周波数", minimum, 1e9) : from;
    const high = v.end ? value(v.end, "上限周波数", 1e-9, 1e9) : to;
    if (low >= high) throw new Error("周波数範囲の上限を下限より大きくしてください。");
    const steps = value(v.steps || "24", "分割数", 4, 80, true);
    const frequencies = ordered([...grid(low, high, steps), ...landmarks.filter(x => x >= low && x <= high)]);
    // 共振が鋭いと表示用の丸めだけで振幅が変わるため、周波数は計算後に整える。
    return frequencies;
  }

  function rlc(v) {
    const r = value(v.resistance, "抵抗", 0.01, 1e6);
    const l = value(v.inductance, "インダクタンス", 0.001, 1e5) / 1000;
    const c = value(v.capacitance, "静電容量", 0.0001, 1e5) / 1e6;
    const voltage = value(v.voltage, "電圧実効値", 1e-6, 1e5);
    const frequency = value(v.frequency, "周波数", 1e-9, 1e9);
    const f0 = 1 / (tau * Math.sqrt(l * c));
    const bandwidth = r / (tau * l);
    const upper = Math.hypot(f0, bandwidth / 2) + bandwidth / 2;
    const lower = f0 ** 2 / upper;
    function response(f) {
      const omega = tau * f;
      const xl = omega * l;
      const xc = 1 / (omega * c);
      const reactance = f === f0 ? 0 : xl - xc;
      const impedance = Math.hypot(r, reactance);
      const current = voltage / impedance;
      return { xl, xc, impedance, current, phase: Math.atan2(reactance, r) * 360 / tau,
        watts: current ** 2 * r, powerFactor: r / impedance };
    }
    const point = response(frequency);
    const frequencies = sweep(v, Math.min(f0 / 4, lower * 0.8), Math.max(2 * f0, upper * 1.2),
      [frequency, lower, f0, upper], 1e-9);
    const samples = frequencies.map(f => {
      const rec = response(f);
      return [Number(f.toPrecision(13)), fmt(rec.impedance), fmt(rec.current), fmt(rec.phase), fmt(rec.powerFactor), fmt(rec.watts)];
    });
    return {
      title: "直列RLCの共振と電力",
      metrics: [["共振周波数", fmt(f0) + " Hz"], ["電流実効値", fmt(point.current) + " A"],
        ["有効電力", fmt(point.watts) + " W"], ["電圧に対する電流の遅れ", fmt(point.phase) + "°"]],
      text: "共振周波数は 1/(2π√LC) です。誘導性と容量性のリアクタンスが打ち消し合うと、直列回路の電流が最大になります。",
      tables: [
        table(`${frequency} Hz での各素子`, ["素子", "抵抗・リアクタンスの大きさ Ω", "電圧実効値 V"],
          [["R", r], ["L", point.xl], ["C", point.xc]].map(([name, z]) => [name, fmt(z), fmt(z * point.current)])),
        table("共振特性", ["下側半電力点 Hz", "上側半電力点 Hz", "帯域幅 Hz", "Q", "最大電流 A"],
          [[lower, upper, bandwidth, f0 / bandwidth, voltage / r].map(fmt)]),
        table("周波数ごとの応答", ["周波数 Hz", "|Z| Ω", "電流 A", "遅れ角 °", "力率", "電力 W"], samples)
      ],
      curves: [curve("電流の周波数応答", "周波数（Hz）", "電流実効値（A）", samples.map(row => [row[0], row[2]]))],
      note: "正弦波の定常状態で電圧・電流は実効値です。電流が電圧より進む場合の遅れ角は負です。抵抗以外の損失や寄生成分は無視します。"
    };
  }


  function vibration(v) {
    const mass = value(v.mass, "質量", 0.001, 1e6);
    const k = value(v.stiffness, "ばね定数", 0.001, 1e10);
    const force = value(v.force, "加振力", 1e-6, 1e8);
    const frequency = value(v.frequency, "加振周波数", 0, 1e7);
    const omega0 = Math.sqrt(k / mass);
    const natural = omega0 / tau;
    function model(damping) {
      const c = value(damping, "粘性減衰係数", 1e-4, 1e9);
      const zeta = c / (2 * mass * omega0);
      const peak = zeta < Math.SQRT1_2 ? natural * Math.sqrt(1 - 2 * zeta ** 2) : 0;
      function response(hz) {
        const omega = tau * hz;
        const ratio = hz / natural;
        const elastic = 1 - ratio ** 2;
        const viscous = 2 * zeta * ratio;
        const gain = 1 / Math.hypot(elastic, viscous);
        const displacement = force / k * gain;
        return {
          displacement: displacement * 1000, gain, lag: Math.atan2(viscous, elastic) * 360 / tau,
          velocity: displacement * omega, acceleration: displacement * omega ** 2,
          transmitted: displacement * Math.hypot(k, c * omega)
        };
      }
      return { c, zeta, peak, response };
    }
    const main = model(v.damping);
    const cases = [main];
    if (v.alternative) cases.push(model(v.alternative));
    const frequencies = sweep(v, 0, natural * 2, [frequency, natural, ...cases.map(c => c.peak)], 0);
    const samples = frequencies.map(f => {
      const point = main.response(f);
      const row = [Number(f.toPrecision(13)), fmt(point.displacement), fmt(point.gain), fmt(point.lag), fmt(point.transmitted)];
      if (cases[1]) row.push(fmt(cases[1].response(f).displacement));
      return row;
    });
    const headers = ["周波数 Hz", "変位 mm", "応答倍率", "遅れ角 °", "伝達力 N"];
    const responseChart = curve("変位の周波数応答", "加振周波数（Hz）", "変位振幅（mm）", samples.map(row => [row[0], row[1]]));
    if (cases[1]) {
      headers.push("比較変位 mm");
      responseChart.series = [
        { label: "指定", points: responseChart.points },
        { label: "比較", points: samples.map(row => [row[0], row[5]]) }
      ];
    }
    const compare = cases.map(({ c, zeta, peak, response }) =>
      [c, fmt(zeta), peak ? fmt(peak) : "静的最大", fmt(response(peak).displacement),
        fmt(response(frequency).displacement), fmt(response(frequency).transmitted)]);
    const point = main.response(frequency);
    return {
      title: "正弦波で加振したときの定常振幅",
      metrics: [["非減衰固有振動数", fmt(natural) + " Hz"], ["減衰比 ζ", fmt(main.zeta)],
        ["指定周波数の変位振幅", fmt(point.displacement) + " mm"]],
      text: "静たわみ F/k に応答倍率をかけると変位振幅が求まります。速度と加速度の振幅は、変位振幅に角周波数を1回、2回かけた値です。",
      tables: [
        table(`${frequency} Hz での応答`, ["変位 mm", "速度 m/s", "加速度 m/s²", "位相遅れ °"],
          [[point.displacement, point.velocity, point.acceleration, point.lag].map(fmt)]),
        table("減衰条件の比較", ["減衰 N·s/m", "ζ", "ピーク Hz", "最大変位 mm", "指定時 mm", "指定時の伝達力 N"], compare),
        table("周波数ごとの応答", headers, samples)
      ],
      curves: [responseChart],
      note: "固定端につながる線形ばねと粘性減衰器に質量を取り付け、質量に直接正弦波の力を加えるモデルです。振幅は片振幅で、過渡応答は含みません。ζが1/√2以上なら変位は0 Hzで最大です。"
    };
  }

  // Darcyの管摩擦係数。乱流時は y = 1/√f とおき、Colebrook式を二分法で解く。
  function friction(re, relative) {
    if (re < 2300) return 64 / re;
    if (re < 4000) return null;
    let low = 0;
    let high = 100;
    for (let i = 0; i < 60; i++) {
      const y = (low + high) / 2;
      if (y + 2 * Math.log10(relative / 3.7 + 2.51 * y / re) > 0) high = y;
      else low = y;
    }
    return 1 / ((low + high) / 2) ** 2;
  }

  function pipe(v) {
    const diameter = value(v.diameter, "管内径", 0.1, 1e4) / 1000;
    const length = value(v.length, "直管長さ", 0.001, 1e5);
    const density = value(v.density, "密度", 1, 3e4);
    const viscosity = value(v.viscosity, "粘度", 0.001, 1e6) / 1000;
    const flow = value(v.flow, "体積流量", 1e-6, 1e6);
    const roughness = value(v.roughness || "0", "絶対粗さ", 0, 500) / 1000;
    const local = value(v.localK || "0", "局所損失係数", 0, 1e4);
    const rise = value(v.rise || "0", "出口の高さ", -1e4, 1e4);
    if (roughness / diameter > 0.05) throw new Error("相対粗さが0.05以下となる条件を指定してください。");
    const g = 9.80665;
    const elevation = density * g * rise / 1000;
    function estimate(rate) {
      const velocity = (rate / 60000) / (Math.PI * diameter ** 2 / 4);
      const re = density * velocity * diameter / viscosity;
      const f = friction(re, roughness / diameter);
      const pressure = density * velocity ** 2 / 2000;
      const minor = local * pressure;
      const regime = re < 2300 ? "層流" : re < 4000 ? "遷移域" : "乱流";
      if (f === null) return { rate, velocity, re, regime, minor, f };
      const straight = f * length / diameter * pressure;
      return { rate, velocity, re, regime, minor, f, straight, loss: straight + minor };
    }
    const point = estimate(flow);
    if (point.re > 5e7) throw new Error("比較範囲でレイノルズ数が1億を超えます。単位と入力条件を確認してください。");
    const samples = Array.from({ length: 8 }, (_, i) => estimate(flow * (i + 1) / 4));
    const comparison = samples.map(p => [fmt(p.rate), fmt(p.velocity), fmt(p.re), p.regime,
      p.f === null ? "—" : fmt(p.f), p.f === null ? "—" : fmt(p.loss), p.f === null ? "—" : fmt(p.loss + elevation)]);
    const curves = [];
    for (const regime of ["層流", "乱流"]) {
      const points = samples.filter(p => p.regime === regime).map(p => [fmt(p.rate), fmt(p.loss)]);
      if (points.length > 1) curves.push(curve(regime + "での圧力損失", "流量（L/min）", "損失（kPa）", points));
    }
    const known = point.f !== null;
    return {
      title: "円管の流れと入口・出口の圧力差",
      metrics: [["流速", fmt(point.velocity) + " m/s"], ["レイノルズ数", fmt(point.re)],
        ["流れ", point.regime], ["全圧力損失", known ? fmt(point.loss) + " kPa" : "算出保留"]],
      text: "直管の損失は f × (長さ / 内径) × ρv²/2、局所損失は K × ρv²/2 です。入口圧力 − 出口圧力には高さの差による圧力も加えます。",
      tables: [
        table("指定流量の内訳", ["直管 kPa", "局所 kPa", "高低差分 kPa", "入口 − 出口 kPa", "損失水頭 m"],
          [[known ? fmt(point.straight) : "—", fmt(point.minor), fmt(elevation),
            known ? fmt(point.loss + elevation) : "—", known ? fmt(point.loss * 1000 / (density * g)) : "—"]]),
        table("流量を25〜200%に変えた場合", ["L/min", "m/s", "Re", "流れ", "摩擦係数 f", "損失 kPa", "圧力差 kPa"], comparison)
      ],
      curves,
      note: "満管・定常・非圧縮・一定内径の十分に発達した流れを仮定。Darcyの摩擦係数はReが2300未満で64/Re、4000以上でColebrook式を使います。遷移域は直管損失を算出しません。"
    };
  }

  function wall(v) {
    const inside = value(v.inside, "室内温度", -273.15, 2e3);
    const outside = value(v.outside, "室外温度", -273.15, 2e3);
    const surface = value(v.surface, "壁の面積", 1e-4, 1e6);
    const layers = data(v.layers, "壁の層", 20, [[1e-4, 1e5], [1e-5, 1e5]]);
    const parts = [];
    if (v.innerFilm) parts.push(["室内側表面", 0, 1 / value(v.innerFilm, "室内側熱伝達率", 0.01, 1e6)]);
    layers.forEach(([thickness, lambda], i) => parts.push(["層" + (i + 1), thickness, thickness / 1000 / lambda]));
    if (v.outerFilm) parts.push(["室外側表面", 0, 1 / value(v.outerFilm, "室外側熱伝達率", 0.01, 1e6)]);
    const total = sum(parts.map(p => p[2]));
    const flux = (inside - outside) / total;
    const trace = [[0, inside]];
    let x = 0;
    let cumulative = 0;
    const temperatures = parts.map(([name, thickness, resistance], i) => {
      cumulative += resistance;
      x += thickness;
      const before = trace.at(-1)[1];
      const after = i === parts.length - 1 ? outside : fmt(inside - flux * cumulative);
      trace.push([fmt(x), after]);
      return [name, fmt(x), fmt(resistance), fmt(100 * resistance / total), before, after];
    });
    const metrics = [["熱貫流率 U", fmt(1 / total) + " W/(m²·K)"], ["熱流束", fmt(flux) + " W/m²"],
      ["壁全体の熱流量", fmt(flux * surface) + " W"]];
    const tables = [
      table("内側から各層を通った後の温度", ["区間", "位置 mm", "熱抵抗 m²·K/W", "割合 %", "前 ℃", "後 ℃"], temperatures)
    ];
    const lambda = value(v.insulation || "0.04", "追加材の熱伝導率", 1e-5, 1e5);
    if (v.targetU) {
      const target = value(v.targetU, "目標熱貫流率", 0.001, 1e4);
      const thickness = Math.max(0, 1 / target - total) * lambda * 1000;
      metrics.push(["目標U以下にする追加厚さ", fmt(thickness) + " mm"]);
    }
    const extra = value(v.added || "0", "追加する厚さ", 0, 1e5);
    if (extra) {
      const u = 1 / (total + extra / 1000 / lambda);
      tables.push(table("断熱材を追加した場合", ["追加厚さ mm", "U W/(m²·K)", "熱流量 W", "熱流量の絶対値の減少 W"],
        [[extra, fmt(u), fmt((inside - outside) * surface * u), fmt(Math.abs(inside - outside) * surface * (1 / total - u))]]));
    }
    return {
      title: "平らな多層壁を通る熱の移動", metrics, tables,
      curves: [curve("壁内の温度分布", "室内側からの位置（mm）", "温度（℃）", trace)],
      text: "各層の熱抵抗は厚さ（m）÷ 熱伝導率です。表面の熱伝達抵抗を含めた合計の逆数がUになります。",
      note: "定常一次元の熱伝導で物性値は一定。室内から室外への熱流を正とします。熱伝達率を空欄にした側は壁面温度を直接指定します。熱橋や放射、結露は扱いません。"
    };
  }


  function microns(raw, label) {
    const mm = value(raw, label, -1e5, 1e5);
    const result = Math.round(mm * 1000);
    if (result / 1000 !== mm) throw new Error(label + "は小数第3位までのmm値にしてください。");
    return result;
  }

  // 符号付きの寸法連鎖を整数μmで評価し、組立公差の判定には丸め値を使わない。
  function toleranceStack(v) {
    const inputs = data(v.parts, "構成寸法", 30, [[-100, 100, true], microns, microns, microns]);
    const parts = inputs.map(([c, nominal, lower, upper], i) => {
      if (!c || nominal < 0 || lower > upper || nominal + lower < 0) {
        throw new Error(`${i + 1}行目の係数は0以外にし、寸法が負にならないよう上下の許容差を指定してください。`);
      }
      const from = c * (nominal + lower);
      const to = c * (nominal + upper);
      return { c, nominal, lower, upper, lo: Math.min(from, to), hi: Math.max(from, to) };
    });
    const center = sum(parts.map(p => p.nominal * p.c));
    const low = sum(parts.map(p => p.lo));
    const high = sum(parts.map(p => p.hi));
    const midpoint = (low + high) / 2;
    const square = parts.map(p => ((p.hi - p.lo) / 2) ** 2);
    const variance = sum(square);
    const rss = Math.sqrt(variance);
    const mm = x => x / 1000;
    const metrics = [["組立基準寸法", mm(center) + " mm"], ["最小値", mm(low) + " mm"], ["最大値", mm(high) + " mm"]];
    const budget = parts.map((p, i) => [
      i + 1, p.c, mm(p.c * p.nominal), mm(p.lo), mm(p.hi), variance ? fmt(100 * square[i] / variance) : 0
    ]);
    const tables = [
      table("組立寸法の範囲", ["評価方法", "中心 mm", "片幅 mm", "下限 mm", "上限 mm"],
        [["最悪条件", mm(midpoint), mm((high - low) / 2), mm(low), mm(high)],
          ["二乗和平方根", mm(midpoint), fmt(mm(rss)), fmt(mm(midpoint - rss)), fmt(mm(midpoint + rss))]]),
      table("各項の寄与", ["行", "係数", "基準 mm", "最小 mm", "最大 mm", "二乗寄与率 %"], budget)
    ];
    if (!!v.targetLow !== !!v.targetHigh) throw new Error("組立寸法の目標は下限と上限の両方を指定してください。");
    if (v.targetLow) {
      const goalLow = microns(v.targetLow, "目標下限");
      const goalHigh = microns(v.targetHigh, "目標上限");
      if (goalLow > goalHigh) throw new Error("組立寸法の目標下限は上限以下にしてください。");
      const fits = low >= goalLow && high <= goalHigh;
      metrics.push(["最悪条件の判定", fits ? "目標内" : "範囲外"]);
      const reverse = parts.map((p, i) => {
        const allowedLow = goalLow - (low - p.lo);
        const allowedHigh = goalHigh - (high - p.hi);
        const minDeviation = Math.ceil((p.c > 0 ? allowedLow : allowedHigh) / p.c) - p.nominal;
        const maxDeviation = Math.floor((p.c > 0 ? allowedHigh : allowedLow) / p.c) - p.nominal;
        const lo = Math.max(minDeviation, p.lower);
        const hi = Math.min(maxDeviation, p.upper);
        return lo > hi ? [i + 1, "—", "—", "この項だけでは不可"]
          : [i + 1, mm(lo), mm(hi), lo === hi ? "一点のみ" : "条件を満たす範囲"];
      });
      tables.push(table("ほかの項を固定し、この項の許容差だけを狭める場合", ["行", "下の許容差 mm", "上の許容差 mm", "結果"], reverse));
    }
    return {
      title: "組立寸法の最悪条件と統計的な幅", metrics, tables,
      bars: { title: "各項の二乗寄与率", unit: "%", minimumScale: 100, rows: budget.map(row => ["項" + row[0], row[5]]) },
      text: "組立寸法は係数と寸法の積の合計です。引き算の項では、寸法の上限が組立寸法の最小値に寄与します。",
      note: "二乗和平方根は各寸法が独立、許容域の中央が平均、各片幅が標準偏差の同じ倍数とした目安です。保証範囲は最悪条件で確認します。係数は同じ寸法を何倍するかを表し、独立の部品は行を分けてください。"
    };
  }

  const uncertaintyTypes = {
    u: ["標準", 1], rect: ["一様", Math.sqrt(3)], tri: ["三角", Math.sqrt(6)], k2: ["拡張 k=2", 2]
  };
  function distribution(text, label) {
    if (!Object.hasOwn(uncertaintyTypes, text)) throw new Error(label + "は u、rect、tri、k2 のいずれかです。");
    return text;
  }

  function uncertainty(v) {
    const k = value(v.factor, "包含係数", 0.01, 100);
    const offset = value(v.offset || "0", "定数項", -1e9, 1e9);
    const terms = data(v.sources, "要因", 29,
      [[-1e9, 1e9], [-1e6, 1e6], [0, 1e9], distribution])
      .map(([x, c, size, type], i) => {
        if (Math.abs(c) < 1e-12 || (size && size < 1e-12)) {
          throw new Error(`要因の${i + 1}行目は感度係数の絶対値を10⁻¹²以上、幅を0または10⁻¹²以上にしてください。`);
        }
        const [label, divisor] = uncertaintyTypes[type];
        return { label: `${i + 1} ${label}`, x, c, u: size / divisor };
      });
    const coefficient = value(v.sampleWeight || "1", "測定平均の感度係数", -1e6, 1e6);
    if (v.observations) {
      const raw = v.observations.normalize("NFKC").replaceAll("−", "-").trim().split(/\s*[,、]\s*|\s+/);
      if (raw.length < 2 || raw.length > 500) throw new Error("繰り返し測定は2〜500個の数値で指定してください。");
      if (Math.abs(coefficient) < 1e-12) throw new Error("測定平均の感度係数は絶対値10⁻¹²以上にしてください。");
      const measurements = raw.map((x, i) => value(x, `測定値の${i + 1}番目`, -1e9, 1e9));
      const n = measurements.length;
      const offsets = measurements.map(x => x - measurements[0]);
      const mean = sum(offsets) / n;
      const u = Math.sqrt(sum(offsets.map(x => (x - mean) ** 2)) / ((n - 1) * n));
      terms.push({ label: `測定平均（${n}回）`, x: measurements[0] + mean, u, c: coefficient });
    }
    const estimate = offset + sum(terms.map(t => t.x * t.c));
    const variances = terms.map(t => (t.u * t.c) ** 2);
    const total = sum(variances);
    const standard = Math.sqrt(total);
    const expanded = k * standard;
    const budget = terms.map((t, i) => [t.label, fmt(t.x), t.c, fmt(t.u), fmt(t.c * t.x),
      fmt(Math.abs(t.c) * t.u), total ? fmt(variances[i] * 100 / total) : 0]);
    const metrics = [["推定値", fmt(estimate)], ["合成標準不確かさ", fmt(standard)], ["拡張不確かさ", fmt(expanded)]];
    const tables = [
      table("不確かさの内訳", ["要因", "入力値", "感度", "標準 u", "値への寄与", "|感度| × u", "分散比 %"], budget),
      table("設定した包含係数による範囲", ["k", "推定値 − U", "推定値 ＋ U"], [[k, fmt(estimate - expanded), fmt(estimate + expanded)]])
    ];
    if (v.target) {
      const limit = value(v.target, "目標の拡張不確かさ", 0, 1e12);
      metrics.push(["目標との比較", expanded <= limit * (1 + 1e-14) ? "目標内" : "目標超過"]);
      const allowed = (limit / k) ** 2;
      const revised = terms.map((t, i) => {
        const remaining = sum(variances.filter((_, j) => i !== j));
        const slack = allowed - remaining;
        const feasible = slack >= -allowed * 1e-14;
        const cap = Math.sqrt(Math.max(0, slack)) / Math.abs(t.c);
        return [t.label, fmt(t.u), feasible ? fmt(cap) : "単独では不可", fmt(k * Math.sqrt(remaining))];
      });
      tables.push(table("1要因だけを見直す場合", ["要因", "現在の標準 u", "許容する最大 u", "この要因を0としたU"], revised));
    }
    return {
      title: "線形モデルの不確かさの合成", metrics, tables,
      bars: { title: "各要因の分散への寄与率", unit: "%", minimumScale: 100, rows: budget.map(row => [row[0], row[6]]) },
      text: "推定値は定数項と各入力値 × 感度係数の和です。独立な標準不確かさの寄与を二乗して足し、平方根を取ってから包含係数 k をかけます。",
      note: "入力値と不確かさの単位を各行でそろえ、積が共通の出力単位になる感度係数を使います。相関は考慮しません。k=2でも常に95%の包含確率になるとは限りません。"
    };
  }


  const tools = [
    {
      id: "beam", title: "単純支持梁の反力と断面力",
      description: "集中荷重と分布荷重を組み合わせ、せん断力図と曲げモーメント図を作ります。",
      keywords: "材料力学 はり 支点 反力 曲げ モーメント SFD BMD", action: "反力と断面力を求める",
      fields: [
        num("span", "支点間距離（m）", 0.001, 1e4),
        num("uniform", "全長にかかる等分布荷重（kN/m）", 0, 1e6, { initial: "0" }),
        area("loads", "集中荷重", "左端からの位置 m,下向き荷重 kN を1行1組。例　2,10。30組まで。", { optional: true })
      ],
      advanced: [
        area("partial", "部分的な等分布荷重", "始点 m,終点 m,強さ kN/m を1行1組。全長の荷重に加算します。10組まで。", { optional: true }),
        opt("probe", "値を確認する位置（左端からのm）", 0, 1e4),
        opt("divisions", "図の分割数", 2, 80, "12", { step: 1, hint: "集中荷重の位置や曲げモーメントの極大点も自動で追加します。" })
      ],
      example: { span: "6", uniform: "2", loads: "2,10\n5,4", partial: "3,5,3", probe: "3.2", divisions: "12" },
      run: beam
    },
    {
      id: "resistors", title: "直並列回路の電流と電力",
      description: "並列部分を直列につないだ回路で、各抵抗の電流・電圧と消費電力を比較します。",
      keywords: "電気回路 オーム 直流 合成抵抗 分圧 分流", action: "各抵抗の電力を求める",
      fields: [
        select("source", "与える電源", [["voltage", "定電圧（V）"], ["current", "定電流（mA）"]]),
        num("sourceValue", "電源の値（選択した単位）", 0, 1e6),
        area("banks", "抵抗値（Ω）", "同じ行の抵抗は並列、行どうしは直列です。1行目に100,200、2行目に330なら (100 Ω ∥ 200 Ω) ＋ 330 Ω。合計30本まで。")
      ],
      advanced: [
        opt("seriesR", "追加直列抵抗（Ω）", 0, 1e9, "0", { hint: "電源の内部抵抗などを直列に加える場合に使います。" }),
        opt("reference", "各抵抗で比較する消費電力（mW）", 1e-9, 1e9)
      ],
      example: { source: "voltage", sourceValue: "9", banks: "100,200\n330\n470,470", seriesR: "5", reference: "50" },
      run: resistors
    },
    {
      id: "rlc", title: "直列RLC回路の周波数応答",
      description: "交流電流の変化をグラフ化し、共振周波数と半電力点、位相差を求めます。",
      keywords: "電気回路 交流 インピーダンス 共振 コンデンサ コイル 力率", action: "共振と電流を調べる",
      fields: [
        num("resistance", "抵抗 R（Ω）", 0.01, 1e6),
        num("inductance", "インダクタンス L（mH）", 0.001, 1e5),
        num("capacitance", "静電容量 C（μF）", 0.0001, 1e5),
        num("voltage", "交流電圧の実効値（V）", 1e-6, 1e5),
        num("frequency", "確認する周波数（Hz）", 1e-9, 1e9)
      ],
      advanced: [{ ...sweepFields[0], min: 1e-9, hint: "上下限とも空欄なら共振周波数に合わせて設定します。" }, sweepFields[1], sweepFields[2]],
      example: { resistance: "22", inductance: "10", capacitance: "1", voltage: "5", frequency: "1200", start: "500", end: "2600", steps: "20" },
      run: rlc
    },
    {
      id: "vibration", title: "ばね振動系の周波数応答",
      description: "1自由度系の変位振幅と伝達力を計算し、減衰条件の違いを比較します。",
      keywords: "機械力学 ばね ダンパ 減衰 振動 共振 変位", action: "振幅と位相を求める",
      fields: [
        num("mass", "質量（kg）", 0.001, 1e6), num("stiffness", "ばね定数（N/m）", 0.001, 1e10),
        num("damping", "粘性減衰係数（N·s/m）", 1e-4, 1e9, { hint: "発散する無減衰共振を除くため、正の値を指定します。" }),
        num("force", "加振力の片振幅（N）", 1e-6, 1e8), num("frequency", "加振周波数（Hz）", 0, 1e7)
      ],
      advanced: [opt("alternative", "比較する減衰係数（N·s/m）", 1e-4, 1e9),
        { ...sweepFields[0], hint: "上下限とも空欄なら0から固有振動数の2倍までを調べます。" }, sweepFields[1], sweepFields[2]],
      example: { mass: "2", stiffness: "800", damping: "8", force: "5", frequency: "3", alternative: "20", start: "0", end: "7", steps: "20" },
      run: vibration
    },
    {
      id: "pipe", title: "管内流れと圧力損失",
      description: "円管の流れを層流・遷移域・乱流に分け、流量ごとの圧力損失を比較します。",
      keywords: "流体力学 配管 レイノルズ 摩擦係数 Darcy Colebrook", action: "流れと圧力損失を比較する",
      fields: [
        num("diameter", "管内径（mm）", 0.1, 1e4), num("length", "直管長さ（m）", 0.001, 1e5),
        num("flow", "体積流量（L/min）", 1e-6, 1e6), num("density", "密度（kg/m³）", 1, 3e4),
        num("viscosity", "粘度（mPa·s）", 0.001, 1e6, { hint: "動粘度とは単位が異なります。温度条件をそろえてください。" })
      ],
      advanced: [
        opt("roughness", "絶対粗さ（mm）", 0, 500, "0"),
        opt("localK", "局所損失係数 K の合計", 0, 1e4, "0"),
        opt("rise", "入口から見た出口の高さ（m）", -1e4, 1e4, "0", { hint: "出口の方が低いときは負の値を指定します。" })
      ],
      example: { diameter: "25", length: "12", flow: "36", density: "998", viscosity: "1", roughness: "0.015", localK: "3", rise: "1.5" },
      run: pipe
    },
    {
      id: "wall", title: "多層壁の熱抵抗と温度",
      description: "壁の層ごとの熱抵抗と境界温度を求め、目標に必要な断熱材の厚さを逆算します。",
      keywords: "熱力学 伝熱 熱貫流率 断熱 熱伝導 熱流束", action: "温度分布と熱流量を求める",
      fields: [
        num("inside", "室内側の温度（℃）", -273.15, 2e3), num("outside", "室外側の温度（℃）", -273.15, 2e3),
        num("surface", "壁の面積（m²）", 1e-4, 1e6),
        area("layers", "層の構成", "室内側から順に、厚さ mm,熱伝導率 W/(m·K) を1行1層。例　50,0.04。20層まで。")
      ],
      advanced: [
        opt("innerFilm", "室内側の熱伝達率（W/(m²·K)）", 0.01, 1e6, "", { hint: "空欄なら室内側の温度を壁面温度として使います。" }),
        opt("outerFilm", "室外側の熱伝達率（W/(m²·K)）", 0.01, 1e6, "", { hint: "空欄なら室外側の温度を壁面温度として使います。" }),
        opt("insulation", "追加材の熱伝導率（W/(m·K)）", 1e-5, 1e5, "0.04"),
        opt("added", "追加する厚さ（mm）", 0, 1e5, "0"),
        opt("targetU", "目標とする熱貫流率 U（W/(m²·K)）", 0.001, 1e4)
      ],
      example: { inside: "20", outside: "5", surface: "12", layers: "12,0.2\n40,0.04\n100,1.5", innerFilm: "8", outerFilm: "20", insulation: "0.04", added: "30", targetU: "0.5" },
      run: wall
    },
    {
      id: "tolerance-stack", title: "寸法公差の積み上げ",
      description: "組立寸法の上下限を算出し、目標を満たすために見直せる部品を調べます。",
      keywords: "機械 製図 組立 公差解析 寸法連鎖 RSS", action: "組立寸法の範囲を求める",
      fields: [area("parts", "組立を構成する寸法", "係数,基準寸法,下の許容差,上の許容差。係数は0以外の整数で、引く項は負にします。寸法はmm、小数第3位まで。30行まで。")],
      advanced: [
        opt("targetLow", "組立寸法の目標下限（mm）", -1e5, 1e5),
        opt("targetHigh", "組立寸法の目標上限（mm）", -1e5, 1e5, "", { hint: "上下限を両方指定すると各項の許容差を逆算します。" })
      ],
      example: { parts: "1,100,-0.08,0.12\n-1,60,-0.04,0.04\n-1,39.5,-0.03,0.03", targetLow: "0.38", targetHigh: "0.65" },
      run: toleranceStack
    },
    {
      id: "uncertainty", title: "測定不確かさの合成",
      description: "感度係数と分布をもとに不確かさを合成し、改善効果の大きい要因を調べます。",
      keywords: "計測 実験 標準不確かさ 拡張不確かさ 感度 分散 包含係数", action: "不確かさを合成する",
      fields: [
        area("sources", "測定量と不確かさの要因",
          "入力値,感度係数,幅,種類 の順に29行まで。u は標準不確かさ、rect は一様分布の半幅、tri は三角分布の半幅、k2 は包含係数2の拡張不確かさ。例　0,1,0.01,rect"),
        num("factor", "出力の包含係数 k", 0.01, 100, { initial: "2" })
      ],
      advanced: [
        opt("offset", "出力に加える定数", -1e9, 1e9, "0"),
        area("observations", "追加する繰り返し測定", "2〜500個を空白か改行で区切ります。平均と平均の標準不確かさを1要因として加えます。同じ値を上の欄に重複入力しないでください。", { optional: true, rows: 3 }),
        opt("sampleWeight", "測定平均の感度係数", -1e6, 1e6, "1"),
        opt("target", "目標の拡張不確かさ U", 0, 1e12)
      ],
      example: { sources: "0.003,1,0.008,k2\n0,1,0.005,rect\n0,-1,0.002,tri", factor: "2", offset: "0", observations: "25.011 25.015 25.012 25.014 25.013", sampleWeight: "1", target: "0.009" },
      run: uncertainty
    }
  ];

  if (node) module.exports = tools;
  else window.manabi.engineering = tools;
})();
