(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, select, area, table, rows, value } = node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const { sin, cos, hypot, sqrt, abs, PI } = Math;
  const rad = PI / 180, gravity = 9.80665;
  const list = (n, fn) => Array.from({ length: n }, (_, k) => fn(k));
  const sum = a => a.reduce((s, v) => s + v, 0);
  const maxAbs = a => Math.max(...a.map(abs));
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const option = (key, label, min, max, initial, hint = "", step = "any") =>
    num(key, label, min, max, { initial: String(initial), hint, step });

  function round(n) {
    if (!Number.isFinite(n)) throw new Error("計算可能な範囲を超えました。入力値の大きさを確認してください。");
    return Number(n.toPrecision(9)) || 0;
  }
  const unit = (x, label) => round(x) + " " + label;
  const report = (title, headers, data) =>
    table(title, headers, data.map(r => r.map(x => typeof x === "number" ? round(x) : x)));

  function register(spec, compute) {
    const run = values => {
      const args = {};
      for (const f of [...spec.fields, ...spec.advanced]) {
        let v = values[f.key];
        if (v === undefined || v === "") {
          if (!spec.advanced.includes(f)) throw new Error(f.label + "を入力してください。");
          v = f.initial ?? f.options?.[0][0];
        }
        if (f.type === "number") args[f.key] = value(v, f.label, f.min, f.max, f.step === 1);
        else {
          if (typeof v !== "string" || v.length > 10000) throw new Error(f.label + "の形式か長さを確認してください。");
          if (f.options && !f.options.some(([id]) => v === id)) throw new Error(f.label + "を選択してください。");
          args[f.key] = v;
        }
      }
      return compute(args);
    };
    tools.push({ ...spec, run });
  }

  function parse(text, label, limit, columns) {
    return rows(text, label, limit).map((line, i) => {
      const normalized = line.normalize("NFKC").replaceAll("−", "-").replaceAll("、", ",");
      const parts = normalized.includes(",") ? normalized.split(",").map(s => s.trim()) : normalized.split(/\s+/);
      const where = (i + 1) + "行目の";
      if (parts.length !== columns.length) throw new Error(where + label + "は" + columns.length + "列にしてください。");
      return parts.map((s, j) => {
        const [name, low, high, missing] = columns[j];
        return missing && s === "-" ? "-" : value(s, where + name, low, high);
      });
    });
  }

  // 非線形運動を4次ルンゲクッタ法で1ステップだけ進める。
  function step(state, h, rhs) {
    const stage = (k, scale) => rhs(state.map((s, i) => s + h * scale * k[i]));
    const a = rhs(state), b = stage(a, 0.5), c = stage(b, 0.5), d = stage(c, 1);
    return state.map((x, i) => x + h * (a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6);
  }

  function pendulum(v) {
    const { l1, l2, m1, m2, duration } = v;
    const total = m1 + m2, ratio = m2 / total;
    const scale = gravity * (total * l1 + m2 * l2);
    function rhs([a, b, u, w]) {
      const s = sin(a - b), c = cos(a - b);
      const left = -gravity * sin(a) - ratio * l2 * w * w * s;
      const right = -gravity * sin(b) + l1 * u * u * s;
      const acc = (left - ratio * c * right) / (1 - ratio * c * c);
      return [u, w, acc / l1, (right - c * acc) / l2];
    }
    function observe([a, b, u, w]) {
      const x1 = l1 * sin(a), y1 = -l1 * cos(a);
      const x = x1 + l2 * sin(b), y = y1 - l2 * cos(b);
      const kinetic = 0.5 * (total * (l1 * u) ** 2 + m2 * (l2 * w) ** 2) + m2 * l1 * l2 * u * w * cos(a - b);
      const potential = gravity * (m1 * (l1 + y1) + m2 * (l1 + l2 + y));
      return { a: a / rad, b: b / rad, u, w, x1, y1, x, y, kinetic, potential, energy: kinetic + potential };
    }
    let base = [v.a * rad, v.b * rad, v.u, v.w];
    let other = [base[0], (v.b + v.offset) * rad, v.u, v.w];
    const reference = observe(base), alternate = observe(other);
    const samples = 480, substeps = Math.ceil(duration / (samples * v.dt / 1000));
    const h = duration / samples / substeps;
    let drift = 0, separation = 0;
    const frames = list(samples + 1, i => {
      if (i) for (let k = 0; k < substeps; k++) {
        base = step(base, h, rhs);
        other = step(other, h, rhs);
      }
      const p = observe(base), q = observe(other), gap = hypot(p.x - q.x, p.y - q.y);
      drift = Math.max(drift, abs(p.energy - reference.energy), abs(q.energy - alternate.energy));
      if (!(drift <= scale * 0.001)) throw new Error("エネルギーのずれが大きいため停止しました。刻みか時間、質量比を小さくしてください。");
      separation = Math.max(separation, gap);
      return { t: duration * i / samples, p, q, gap };
    });
    return {
      title: "2組の振り子の運動と初期条件の差",
      metrics: [["初期エネルギー", unit(reference.energy, "J")], ["最大エネルギー差", unit(drift, "J")],
        ["先端の最大距離", unit(separation, "m")], ["実際の刻み", unit(h * 1000, "ms")]],
      text: "2本目だけ初期角を " + v.offset + "° ずらした場合と比較します。エネルギー差は各系の初期値からのずれで、両方の記録点の最大値です。",
      tables: [
        report("基準の角度と力学的エネルギー", ["秒", "θ₁ °", "θ₂ °", "ω₁ rad/s", "ω₂ rad/s", "運動 J", "位置 J", "合計 J"],
          frames.map(({ t, p }) => [t, p.a, p.b, p.u, p.w, p.kinetic, p.potential, p.energy])),
        report("先端の座標と比較", ["秒", "x m", "y m", "比較 x m", "比較 y m", "距離 m", "比較の合計 J"],
          frames.map(({ t, p, q, gap }) => [t, p.x, p.y, q.x, q.y, gap, q.energy])),
      ],
      exhibit: { frames, reach: l1 + l2 },
      note: "棒は質量なし、錘は質点、摩擦なし。支点を原点、右と上を正、両棒が真下のときを位置エネルギー0とします。4次ルンゲクッタ法を使います。エネルギーがほぼ保存されても長時間後の位置には誤差が蓄積します。",
    };
  }
  register({
    id: "double-pendulum", title: "二重振り子の非線形運動",
    description: "初期角を少しずらした2組を同時に動かし、先端の軌跡とエネルギー保存を調べます。",
    keywords: "非線形力学 数値積分 カオス 初期値鋭敏性 ルンゲクッタ ラグランジュ",
    action: "2組の運動を計算",
    fields: [num("l1", "棒1の長さ（m）", 0.2, 4), num("l2", "棒2の長さ（m）", 0.2, 4),
      num("m1", "中間の質量（kg）", 0.2, 5), num("m2", "先端の質量（kg）", 0.2, 5),
      num("a", "棒1の初期角（°）", -180, 180, { hint: "両方とも鉛直下を0°、そこから右へ回る向きを正とします。" }),
      num("b", "棒2の初期角（°）", -180, 180), num("duration", "計算時間（秒）", 0.1, 20)],
    advanced: [option("offset", "比較用に棒2に足す角度（°）", -20, 20, 0.5),
      option("u", "棒1の初期角速度（rad/s）", -8, 8, 0), option("w", "棒2の初期角速度（rad/s）", -8, 8, 0),
      option("dt", "最大刻み（ms）", 0.5, 5, 2, "各出力間隔を等分するように調整します。")],
    example: { l1: "1", l2: "0.85", m1: "1", m2: "0.8", a: "125", b: "-38", duration: "12", offset: "0.5", u: "0", w: "0", dt: "2" },
  }, pendulum);

  // 対称行列の最大の非対角項を平面回転で反復消去し、列に固有ベクトルを得る。
  function jacobi(A) {
    const n = A.length;
    const V = list(n, i => list(n, j => Number(i === j)));
    const scale = Math.max(...A.map((r, i) => r[i]));
    for (let k = 0; k < 80 * n * n; k++) {
      let p = 0, q = 1;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (abs(A[i][j]) > abs(A[p][q])) [p, q] = [i, j];
      }
      if (abs(A[p][q]) < 1e-14 * scale) {
        return list(n, j => ({ lambda: A[j][j], vector: V.map(row => row[j]) })).sort((a, b) => a.lambda - b.lambda);
      }
      const theta = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]);
      const c = cos(theta), s = sin(theta), old = A[p][q];
      for (let i = 0; i < n; i++) {
        const x = V[i][p], y = V[i][q];
        V[i][p] = c * x - s * y;
        V[i][q] = s * x + c * y;
        if (i === p || i === q) continue;
        const a = A[i][p], b = A[i][q];
        A[p][i] = A[i][p] = c * a - s * b;
        A[q][i] = A[i][q] = s * a + c * b;
      }
      const a = A[p][p], b = A[q][q];
      A[p][p] = c * c * a - 2 * s * c * old + s * s * b;
      A[q][q] = s * s * a + 2 * s * c * old + c * c * b;
      A[q][p] = A[p][q] = 0;
    }
    throw new Error("固有値が収束しません。質量や剛性の比を見直してください。");
  }

  function springs(v) {
    const items = parse(v.chain, "質点", 10, [["質量", 0.05, 100], ["ばね定数", 0, 10000],
      ["変位", -500, 500], ["速度", -1000, 1000]]);
    const n = items.length;
    if (n < 2 || items.some((r, i) => i && r[1] < 0.1)) throw new Error("質点は2個以上、質点間のばね定数は0.1 N/m以上にしてください。");
    const m = items.map(r => r[0]), k = [...items.map(r => r[1]), v.right];
    if (k.some(x => x > 0 && x < 0.1)) throw new Error("端のばね定数は0または0.1 N/m以上にしてください。");
    const K = list(n, i => list(n, j => i === j ? k[i] + k[i + 1] : abs(i - j) === 1 ? -k[Math.max(i, j)] : 0));
    const normal = K.map((r, i) => r.map((x, j) => x / sqrt(m[i] * m[j])));
    const free = !k[0] && !k[n];
    let residual = 0;
    const modes = jacobi(normal).map(({ lambda, vector }, id) => {
      const w = free && id === 0 ? 0 : sqrt(lambda);
      const phi = vector.map((x, i) => x / sqrt(m[i]));
      const amplitude = maxAbs(phi);
      const shape = phi.map(x => x / amplitude);
      const project = col => sum(phi.map((x, i) => x * m[i] * items[i][col]));
      const position = project(2), velocity = project(3);
      for (let i = 0; i < n; i++) {
        const err = sum(K[i].map((x, j) => x * shape[j])) - w * w * m[i] * shape[i];
        residual = Math.max(residual, abs(err));
      }
      const energy = 0.5e-6 * ((w * position) ** 2 + velocity ** 2);
      return { phi, shape, w, hz: w / (2 * PI), energy, position, velocity };
    });
    const total = sum(modes.map(r => r.energy));
    const duration = v.cycles / modes.at(-1).hz;
    const frames = list(481, j => {
      const t = duration * j / 480;
      const modal = modes.map(({ position, velocity, w }) => position * cos(w * t) + velocity * (w ? sin(w * t) / w : t));
      const x = m.map((_, i) => sum(modes.map((mode, a) => mode.phi[i] * modal[a])));
      return { t, x };
    });
    const names = m.map((_, i) => "質点" + (i + 1));
    return {
      title: "モード形状と自由振動の重ね合わせ",
      metrics: [["自由度", n], ["最低振動数", unit(modes[0].hz, "Hz")], ["初期エネルギー", unit(total, "J")],
        ["最大残差", unit(residual, "N/m")]],
      text: "最高振動数の " + v.cycles + " 周期分を計算します。" + (free ? "両端が自由なので0 Hzの剛体並進を含みます。" : "") +
        "残差は最大成分を1とした形状に対する Kφ − ω²Mφ の最大絶対成分です。",
      tables: [
        report("各モードの振動数とエネルギー", ["次数", "Hz", "rad/s", "周期 秒", "J", "割合 %"],
          modes.map((o, i) => [i + 1, o.hz, o.w, o.hz ? 1 / o.hz : "並進", o.energy, total ? 100 * o.energy / total : "―"])),
        report("固有モードの形状（最大絶対値1）", ["次数", ...names], modes.map((o, i) => [i + 1, ...o.shape])),
        report("自由応答の変位（mm）", ["秒", ...names], frames.map(f => [f.t, ...f.x])),
      ],
      exhibit: { frames, modes, m, k },
      note: "1方向の微小振動、線形ばね、減衰・外力なしを仮定します。質量で規格化した対称行列をヤコビ法で解きます。固有ベクトル全体の符号は任意です。",
    };
  }
  register({
    id: "spring-modes", title: "連成ばねの固有モード解析",
    description: "ばねでつないだ複数の質点の振動数と形状を求め、初期変位・速度による自由振動を再構成します。",
    keywords: "振動工学 多自由度 機械力学 固有値 固有ベクトル ヤコビ法 モード解析",
    action: "固有振動と自由応答を求める",
    fields: [area("chain", "質量kg　左のばねN/m　初期変位mm　初速度mm/s",
      "左から順に2〜10行。空白かカンマで区切ります。1行目のばねは左壁との接続です。両端のばねは0なら自由端です。", { rows: 5 })],
    advanced: [option("right", "右壁とのばね定数（N/m）", 0, 10000, 100),
      option("cycles", "最高振動数での表示周期数", 1, 40, 8, "", 1)],
    example: { chain: "1 100 10 0\n1.5 80 0 0\n1 150 -5 0\n1.2 100 0 25", right: "100", cycles: "8" },
  }, springs);

  function flight(v) {
    const angle = v.angle * rad, vx = v.speed * cos(angle), vy = v.speed * sin(angle);
    const factor = 0.5 * v.rho * PI * (v.diameter / 2000) ** 2 / (v.mass / 1000);
    const rhs = ([, , u, w]) => {
      const relative = u - v.wind;
      const force = factor * hypot(relative, w);
      return [u, w, -force * (v.drag * relative + v.lift * w), -gravity + force * (v.lift * relative - v.drag * w)];
    };
    const initial = [0, v.height, vx, vy];
    const vacuumTime = (vy + sqrt(vy * vy + 2 * gravity * v.height)) / gravity;
    const vacuum = t => [vx * t, v.height + vy * t - gravity * t ** 2 / 2];
    // 同じステップ内での着地・頂点は状態を再積分して交点を二分探索する。
    function event(state, h, key) {
      let lo = 0, hi = h;
      for (let k = 0; k < 35; k++) {
        const mid = (lo + hi) / 2;
        if (step(state, mid, rhs)[key] > 0) lo = mid;
        else hi = mid;
      }
      return { offset: hi, state: step(state, hi, rhs) };
    }
    function simulate(h) {
      let state = initial, top = initial[1], peakTime = 0;
      for (let i = 0; i < 30 / h; i++) {
        const next = step(state, h, rhs);
        if (state[3] > 0 && next[3] <= 0) {
          const peak = event(state, h, 3);
          if (peak.state[1] > top) { top = peak.state[1]; peakTime = i * h + peak.offset; }
        }
        if (next[1] <= 0) {
          const landing = event(state, h, 1);
          return { end: i * h + landing.offset, final: landing.state, peakTime, top };
        }
        if (!next.every(Number.isFinite)) break;
        state = next;
      }
      throw new Error("30秒以内の着地を確認できません。風、揚力係数、ボールの寸法を見直してください。");
    }
    const coarse = simulate(0.005), { end, final, peakTime, top } = simulate(0.0025);
    const frames = [];
    // 等間隔の標本を補間せず、各出力時刻まで直前の内部ステップから積分する。
    let state = initial, done = 0;
    for (let i = 0; i <= 300; i++) {
      const t = end * i / 300;
      while ((done + 1) * 0.0025 <= t) { state = step(state, 0.0025, rhs); done++; }
      const [x, y, u, w] = i === 300 ? final : step(state, t - done * 0.0025, rhs);
      const [x0, y0] = vacuum(Math.min(t, vacuumTime));
      frames.push({ t, x, y: Math.max(0, y), u, w, x0, y0: Math.max(0, y0), relative: hypot(u - v.wind, w) });
    }
    const reference = list(201, i => vacuum(vacuumTime * i / 200));
    const polar = s => Math.atan2(s[3], s[2]) / rad;
    return {
      title: "着地と最高点の比較",
      metrics: [["着地位置 x", unit(final[0], "m")], ["滞空時間", unit(end, "秒")],
        ["最高点", unit(top, "m")], ["着地位置の刻み比較", unit(abs(final[0] - coarse.final[0]), "m")]],
      text: "無風・真空での着地位置と比べて " + unit(final[0] - vx * vacuumTime, "m") +
        " の差があります。風速は右向きが正です。刻みを5 msから2.5 msに半減したときの着地位置の差も示します。",
      tables: [
        report("着地と頂点", ["条件", "着地 x m", "滞空 秒", "最高点 m", "最高点の時刻 秒", "着地速さ m/s", "着地角 °"],
          [["空気中", final[0], end, top, peakTime, hypot(final[2], final[3]), polar(final)],
            ["真空", vx * vacuumTime, vacuumTime, v.height + vy ** 2 / (2 * gravity), vy / gravity,
              hypot(vx, vy - gravity * vacuumTime), polar([0, 0, vx, vy - gravity * vacuumTime])]]),
        report("空気中の飛行記録", ["秒", "x m", "y m", "vx m/s", "vy m/s", "速さ m/s", "対気速さ m/s"],
          frames.map(f => [f.t, f.x, f.y, f.u, f.w, hypot(f.u, f.w), f.relative])),
      ],
      exhibit: { frames, reference, vacuumTime, wind: v.wind },
      note: "ボールの中心を質点とし、高さ0で着地とします。抗力は対気速度の逆向き、正の揚力は対気速度を反時計回りに90°回した向きです。各係数と水平風は一定で、回転の減衰やバウンドは扱いません。",
    };
  }
  register({
    id: "ball-flight", title: "風と空気抵抗のあるボールの軌道",
    description: "ボールの寸法と質量から抗力と揚力を計算し、飛行中の速度や着地位置を真空中の軌道と比べます。",
    keywords: "スポーツ力学 放物運動 投射 サッカー 風 マグヌス効果 ルンゲクッタ",
    action: "軌道と着地を計算",
    fields: [num("mass", "ボールの質量（g）", 40, 1000), num("diameter", "直径（mm）", 30, 260),
      num("speed", "初速（m/s）", 1, 50), num("angle", "水平からの仰角（°）", 1, 89),
      num("height", "開始時の高さ（m）", 0, 5), num("wind", "風速（m/s、追い風が正）", -15, 15)],
    advanced: [option("drag", "抗力係数", 0, 1, 0.35), option("lift", "揚力係数", -0.5, 0.5, 0),
      option("rho", "空気密度（kg/m³）", 0, 1.5, 1.2, "0なら真空です。")],
    example: { mass: "430", diameter: "220", speed: "24", angle: "32", height: "0.1", wind: "-3",
      drag: "0.32", lift: "0.12", rho: "1.2" },
  }, flight);

  const sinc = a => abs(a) < 1e-8 ? 1 : sin(a) / a;
  function optics(v) {
    const { count, width, pitch, wavelength, second, share, distance, orders } = v;
    if (width > pitch) throw new Error("スリット幅は中心間隔以下にしてください。");
    const wavelengths = [wavelength, second];
    const weights = [1 - share / 100, share / 100];
    const active = wavelengths.filter((_, i) => weights[i] > 0);
    const min = Math.min(...active), max = Math.max(...active);
    const span = orders * max / (pitch * 1000);
    if (span > 0.8) throw new Error("観測範囲が広すぎます。表示次数を下げるかスリット間隔を広げてください。");
    const screen = s => 1000 * distance * s / sqrt(1 - s * s);
    const half = screen(span);
    function profile(s, lambda) {
      const path = pitch * 1000 * s / lambda;
      const envelope = sinc(PI * path * width / pitch) ** 2;
      // 整数次数付近で0/0を避ける。振幅の符号は強度の二乗で消える。
      const phase = PI * (path - Math.round(path));
      return envelope * (sinc(count * phase) / sinc(phase)) ** 2;
    }
    const n = 800;
    const samples = list(n + 1, i => {
      const x = (i - n / 2) * half / (n / 2), s = x / hypot(distance * 1000, x);
      const a = profile(s, wavelength), b = profile(s, second);
      return { x, angle: Math.asin(s) / rad, a, b, intensity: weights[0] * a + weights[1] * b };
    });
    const peaks = [];
    wavelengths.forEach((lambda, i) => {
      if (!weights[i]) return;
      for (let m = 0; m <= Math.floor(span * pitch * 1000 / lambda + 1e-10); m++) {
        const s = m * lambda / (pitch * 1000);
        if (count === 1 && m) continue;
        const strength = profile(s, lambda);
        peaks.push([i + 1, lambda, m, screen(s), Math.asin(s) / rad, strength, strength < 1e-12 ? "欠級" : "―"]);
      }
    });
    const aperture = (count - 1) * pitch + width;
    const fresnel = (aperture * 1e-6) ** 2 / (min * 1e-9 * distance);
    const detail = (screen(span) * 2 / n) / (distance * min / (pitch * count));
    return {
      title: "スクリーン上の相対強度と回折次数",
      metrics: [["表示半幅", unit(half, "mm")], ["全開口の幅", unit(aperture, "µm")],
        ["開口幅² / (λL)", round(fresnel)], ["標本間隔", unit(2 * half / n, "mm")]],
      text: (fresnel > 0.1 ? "遠方近似に注意が必要です。距離を増やすか開口幅を小さくしてください。" : "") +
        (detail > 0.25 ? " 細い明線を見落とす場合があります。表示次数を下げてください。" : "") +
        " 2色は互いに干渉しないものとし、中心の合計を1として強度を足します。負の次数は左右対称です。",
      tables: [
        report("各波長の位相がそろう位置（単独強度）", ["光源", "λ nm", "次数", "位置 mm", "角度 °", "相対強度", "判定"], peaks),
        report("スクリーン上の強度", ["位置 mm", "角度 °", "光源1単独", "光源2単独", "合成"],
          samples.map(f => [f.x, f.angle, f.a, f.b, f.intensity])),
      ],
      exhibit: { samples, wavelengths, weights, count, width, pitch },
      note: "平行光の垂直入射、等間隔で同じ幅のスリット、フラウンホーファー回折を仮定します。位相のそろう位置と回折包絡を掛けた実際の局所最大はずれる場合があります。開口幅²/(λL)には有効な最短波長を使います。",
    };
  }
  register({
    id: "slit-optics", title: "多重スリットの回折と干渉",
    description: "単スリットの包絡と複数のスリットの干渉を重ね、2波長の明線のずれや欠級を調べます。",
    keywords: "光学 ヤングの実験 回折格子 回折縞 干渉縞 可視光",
    action: "干渉縞を計算",
    fields: [num("count", "スリットの本数", 1, 20, { step: 1 }), num("width", "スリット幅（µm）", 0.2, 200),
      num("pitch", "中心間隔（µm）", 1, 500), num("wavelength", "光源1の波長（nm）", 380, 750),
      num("distance", "スクリーンまでの距離（m）", 0.1, 100)],
    advanced: [option("second", "光源2の波長（nm）", 380, 750, 635),
      option("share", "中心での光源2の割合（%）", 0, 100, 0),
      option("orders", "表示する片側の次数", 1, 10, 4, "点灯している最長波長が基準です。単スリットでも中心間隔を表示範囲の計算に使います。", 1)],
    example: { count: "5", width: "10", pitch: "40", wavelength: "520", distance: "4", second: "635", share: "35", orders: "4" },
  }, optics);

  // 3次元クーロン場の z = 0 断面。位置の入力単位はcm、電荷量はnC。
  function electrostatic(v) {
    const { span, grid } = v;
    if (grid % 2 === 0) throw new Error("原点に格子点を置くため、分割点の数は奇数にしてください。");
    const charges = parse(v.charges, "点電荷", 8, [["x座標", -span, span], ["y座標", -span, span], ["電荷量", -1000, 1000]]);
    const dx = 2 * span / (grid - 1), radius = dx * 0.58;
    charges.forEach(([x, y, q], i) => {
      if (q === 0) throw new Error((i + 1) + "行目の電荷量が0です。不要な行は削除してください。");
      if (charges.slice(0, i).some(([a, b]) => hypot(a - x, b - y) < 2 * dx)) {
        throw new Error("電荷同士は格子間隔の2倍以上離してください。分割を細かくするか範囲を狭めてください。");
      }
    });
    function field(x, y) {
      let V = 0, ex = 0, ey = 0;
      for (const [a, b, q] of charges) {
        const u = x - a, w = y - b, r = sqrt(u * u + w * w);
        if (r <= radius) return { x, y, masked: true };
        const volts = 898.75517923 * q / r;
        V += volts;
        ex += 100 * u * volts / (r * r);
        ey += 100 * w * volts / (r * r);
      }
      return { x, y, V, ex, ey, magnitude: hypot(ex, ey) };
    }
    const center = (grid - 1) / 2;
    const cells = list(grid * grid, k => field((k % grid - center) * dx, (Math.floor(k / grid) - center) * dx));
    const data = cells.filter(c => !c.masked);
    function direction(x, y) {
      if (abs(x) > span || abs(y) > span) return;
      const f = field(x, y);
      if (!f.magnitude) return;
      return [f.ex / f.magnitude, f.ey / f.magnitude];
    }
    const lines = [];
    for (const [a, b, q] of charges) {
      if ((q > 0) !== (v.seeds === "positive")) continue;
      const h = Math.sign(q) * 0.36 * dx;
      for (let i = 0; i < v.rays; i++) {
        const angle = 2 * PI * i / v.rays;
        let x = a + dx * 0.84 * cos(angle), y = b + dx * 0.84 * sin(angle);
        const line = [];
        for (let j = 0; j < 5 * grid; j++) {
          const d = direction(x, y);
          if (!d) break;
          line.push([x, y]);
          const mid = direction(x + d[0] * h / 2, y + d[1] * h / 2);
          if (!mid) break;
          x += mid[0] * h;
          y += mid[1] * h;
        }
        if (line.length > 2) lines.push(q > 0 ? line : line.reverse());
      }
    }
    const points = data.map(f => [f.x, f.y, f.V, f.ex, f.ey, f.magnitude]);
    const voltages = data.map(f => f.V);
    const highest = Math.max(...data.map(f => f.magnitude));
    return {
      title: "点電荷の電位分布と電場",
      metrics: [["電荷量の合計", unit(sum(charges.map(r => r[2])), "nC")], ["格子上の最低電位", unit(Math.min(...voltages), "V")],
        ["格子上の最高電位", unit(Math.max(...voltages), "V")], ["格子上の最大電場", unit(highest, "V/m")]],
      text: "格子間隔は " + unit(dx, "cm") + "、各電荷から半径 " + unit(radius, "cm") + " 以内の格子点を除外します。" +
        (!lines.length ? "選んだ符号からは電気力線を描けません。詳細設定の描画開始点を変えてください。" : ""),
      tables: [
        report("x軸上の電位と電場", ["x cm", "電位 V", "Ex V/m", "Ey V/m", "大きさ V/m"],
          points.filter(p => abs(p[1]) < dx / 2).map(([x, , ...rest]) => [x, ...rest])),
        report("有効な格子点", ["x cm", "y cm", "電位 V", "Ex V/m", "Ey V/m", "大きさ V/m"], points),
      ],
      exhibit: { span, grid, dx, cells, charges, lines },
      note: "真空中の3次元点電荷の電場を、全電荷がある平面で評価します。電位の基準は無限遠です。電気力線は単位ベクトルを中点法で追跡し、範囲外や電荷付近、規定の長さで止めます。本数は電荷量に比例しません。",
    };
  }
  register({
    id: "electric-field", title: "点電荷の電位と電気力線",
    description: "正負の点電荷を平面上に配置し、電位の正負や電場の大きさ、電気力線の向きを調べます。",
    keywords: "電磁気 クーロンの法則 静電気 電気双極子 電場ベクトル ポテンシャル",
    action: "電位と電気力線を求める",
    fields: [area("charges", "x（cm）　y（cm）　電荷量（nC）", "空白かカンマで区切り、1行1個で8個まで。座標は観測範囲内に指定します。"),
      num("span", "原点から各辺までの距離（cm）", 0.1, 1000)],
    advanced: [option("grid", "一辺の格子点数（奇数）", 21, 49, 35, "", 1),
      select("seeds", "力線の描画開始点", [["positive", "正電荷から順方向"], ["negative", "負電荷から逆方向"]]),
      option("rays", "1電荷あたりの描画本数", 4, 20, 12, "", 1)],
    example: { charges: "-4 0 2\n4 0 -2", span: "10", grid: "35", seeds: "positive", rays: "12" },
  }, electrostatic);

  function arm(v) {
    const { l1, l2, branch, duration } = v;
    const path = parse(v.path, "経由点", 13, [["x座標", -4000, 4000], ["y座標", -4000, 4000]]);
    if (path.length < 2) throw new Error("始点と終点の2行以上が必要です。");
    const inner = abs(l1 - l2), outer = l1 + l2, tol = outer * 1e-12;
    for (const [i, p] of path.entries()) {
      const r = hypot(...p);
      if (r < inner - tol || r > outer + tol) throw new Error((i + 1) + "行目の点はアームが届く範囲外です。");
    }
    const segments = path.slice(1).map(([x, y], i) => {
      const [a, b] = path[i], dx = x - a, dy = y - b;
      const length = hypot(dx, dy);
      if (length < tol) throw new Error((i + 1) + "区間目の始点と終点が同じです。");
      const t = clamp(-(a * dx + b * dy) / (length * length), 0, 1);
      const near = hypot(a + t * dx, b + t * dy);
      if (near < inner - tol || near < tol) throw new Error((i + 1) + "区間目が可動域の内側の穴か原点を通ります。経由点を追加してください。");
      return { a, b, dx, dy, length, near };
    });
    const length = sum(segments.map(s => s.length));
    const per = 48, frames = [], routes = [];
    const sign = branch === "positive" ? 1 : -1;
    let previous = 0, maxError = 0, maxRate = 0;
    for (const [i, seg] of segments.entries()) {
      const { a, b, dx, dy, near } = seg;
      routes.push([i + 1, seg.length, near, Math.max(0, near - inner), seg.length * 1.875 / duration]);
      for (let j = i ? 1 : 0; j <= per; j++) {
        const u = j / per, s = u ** 3 * (10 + u * (-15 + 6 * u));
        const x = a + dx * s, y = b + dy * s;
        const c = (x * x + y * y - l1 * l1 - l2 * l2) / (2 * l1 * l2);
        const elbow = sign * Math.acos(clamp(c, -1, 1));
        let shoulder = Math.atan2(y, x) - Math.atan2(l2 * sin(elbow), l1 + l2 * cos(elbow));
        shoulder += 2 * PI * Math.round((previous - shoulder) / (2 * PI));
        previous = shoulder;
        const ex = l1 * cos(shoulder), ey = l1 * sin(shoulder);
        const error = hypot(ex + l2 * cos(shoulder + elbow) - x, ey + l2 * sin(shoulder + elbow) - y);
        maxError = Math.max(maxError, error);
        const prev = frames.at(-1), q1 = shoulder / rad, q2 = elbow / rad;
        const rate1 = prev ? (q1 - prev.q1) * per / duration : 0, rate2 = prev ? (q2 - prev.q2) * per / duration : 0;
        maxRate = Math.max(maxRate, abs(rate1), abs(rate2));
        frames.push({ t: (i + u) * duration, x, y, ex, ey, q1, q2, rate1, rate2, leverage: abs(sin(elbow)), error });
      }
    }
    const margin = Math.min(...segments.map(s => s.near - inner), ...path.map(p => outer - hypot(...p)));
    return {
      title: "2関節の角度と手先の軌跡",
      metrics: [["総経路長", unit(length, "mm")], ["全時間", unit(duration * segments.length, "秒")],
        ["最大標本角速度", unit(maxRate, "°/s")], ["順運動学の最大誤差", unit(maxError, "mm")]],
      text: "可動域は半径 " + inner + "〜" + outer + " mm。手先と可動域の境界との最短距離は " + unit(Math.max(0, margin), "mm") + " です。" +
        (margin <= tol ? " 経路に特異姿勢が含まれ、関節速度が急変する可能性があります。" : ""),
      tables: [
        report("直線区間の到達性", ["区間", "長さ mm", "最小半径 mm", "内側余裕 mm", "手先の最高速 mm/s"], routes),
        report("各標本での角度と検算", ["秒", "x mm", "y mm", "θ₁ °", "θ₂ °", "ω₁ °/s", "ω₂ °/s", "|sin θ₂|", "誤差 mm"],
          frames.map(f => [f.t, f.x, f.y, f.q1, f.q2, f.rate1, f.rate2, f.leverage, f.error])),
      ],
      exhibit: { frames, inner, outer, path },
      note: "θ₁は右向きが0°、θ₂は第1リンクからの相対角です。反時計回りを正とします。各経由点で停止する5次補間を使い、角速度は直前の標本との差から求めます。干渉、トルク、関節の機械的な制限は扱いません。実機の制御には使えません。",
    };
  }
  register({
    id: "robot-arm", title: "平面ロボットアームの逆運動学",
    description: "手先の経路が届く範囲にあるかを区間ごとに判定し、2関節の角度と角速度を計算します。",
    keywords: "ロボット工学 リンク ヤコビアン 特異姿勢 順運動学 軌道計画",
    action: "経路を確認して角度を計算",
    fields: [num("l1", "第1リンクの長さ（mm）", 1, 2000), num("l2", "第2リンクの長さ（mm）", 1, 2000),
      area("path", "経由点の x　y（mm）", "原点は回転軸。右がx正、上がy正。空白かカンマ区切りで2〜13点を入力します。")],
    advanced: [select("branch", "第2関節の曲げ方", [["positive", "反時計回り（θ₂ ≧ 0）"], ["negative", "時計回り（θ₂ ≦ 0）"]]),
      option("duration", "1区間の時間（秒）", 0.05, 60, 1.5)],
    example: { l1: "250", l2: "180", path: "310 -120\n330 110\n150 270\n-120 260\n-260 50", branch: "positive", duration: "1.5" },
  }, arm);


  // 平面の2軸で同じ誤差モデルを仮定し、位置・速度の2×2共分散を共有する。
  const mv = (A, x) => A.map(([a, b]) => a * x[0] + b * x[1]);
  const transpose = A => [[A[0][0], A[1][0]], [A[0][1], A[1][1]]];
  const product = (A, B) => A.map(row => mv(transpose(B), row));
  const sandwich = (A, P) => product(product(A, P), transpose(A));
  const add = (A, B) => A.map((row, i) => row.map((x, j) => x + B[i][j]));
  function inverse(P) {
    const [[a, b], [c, d]] = P;
    const det = a * d - b * c;
    if (!(det > 1e-13 * a * d)) throw new Error("共分散の計算精度が不足します。時刻間隔とノイズ設定を見直してください。");
    return [[d / det, -b / det], [-c / det, a / det]];
  }
  function tracking(v) {
    const axis = name => [name, -1e5, 1e5, true];
    const observations = parse(v.data, "測定記録", 300, [["時刻", 0, 1e5], axis("x"), axis("y")]);
    if (observations.length < 2) throw new Error("測定記録は2行以上必要です。");
    const [start, x0, y0] = observations[0];
    if (x0 === "-" || y0 === "-") throw new Error("先頭行には両方の座標が必要です。");
    const R = v.sigma ** 2, q = v.process;
    const frames = [];
    function record(t, x, y, state, P, status, distance = "―") {
      const radius = sqrt(-2 * Math.log(0.05) * P[0][0]);
      frames.push({ t, x, y, state, radius, status, distance, P });
    }
    record(start, x0, y0, [[x0, v.vx], [y0, v.vy]], [[R, 0], [0, v.uncertainty ** 2]], "初期");
    let skipped = 0, rejected = 0;
    for (const [t, x, y] of observations.slice(1)) {
      const prev = frames.at(-1), dt = t - prev.t;
      if (!(dt > 0 && dt <= 120)) throw new Error((frames.length + 1) + "行目の時刻は前の行より大きく、差は120秒以内にしてください。");
      if ((x === "-") !== (y === "-")) throw new Error("欠測は両方の座標に - を指定してください。");
      const F = [[1, dt], [0, 1]];
      const Q = [[q * dt ** 3 / 3, q * dt * dt / 2], [q * dt * dt / 2, q * dt]];
      const predicted = prev.state.map(p => mv(F, p));
      const P = add(sandwich(F, prev.P), Q);
      prev.next = { F, Q, P, predicted };
      if (x === "-") {
        skipped++;
        record(t, x, y, predicted, P, "欠測");
        continue;
      }
      const residual = [x - predicted[0][0], y - predicted[1][0]];
      const innovation = P[0][0] + R;
      const distance = hypot(...residual) / sqrt(innovation);
      if (v.gate && distance > v.gate) {
        rejected++;
        record(t, x, y, predicted, P, "棄却", distance);
        continue;
      }
      const gain = [P[0][0] / innovation, P[1][0] / innovation];
      const corrected = predicted.map((p, i) => p.map((a, j) => a + gain[j] * residual[i]));
      // Joseph形式で計算し、分散の差し引きによる桁落ちを抑える。
      const remaining = [[1 - gain[0], 0], [-gain[1], 1]];
      const noise = gain.map(u => gain.map(w => u * w * R));
      record(t, x, y, corrected, add(sandwich(remaining, P), noise), "採用", distance);
    }

    // Rauch–Tung–Striebel平滑化。次の時刻の推定値を使って遡る。
    const last = frames.at(-1);
    last.smooth = last.state;
    let covariance = last.P;
    last.smoothRadius = last.radius;
    for (let i = frames.length - 2; i >= 0; i--) {
      const frame = frames[i], next = frames[i + 1];
      const { F, Q, P, predicted } = frame.next;
      const gain = q === 0 ? [[1, -F[0][1]], [0, 1]] : product(product(frame.P, transpose(F)), inverse(P));
      frame.smooth = frame.state.map((state, axis) => {
        const delta = mv(gain, next.smooth[axis].map((x, j) => x - predicted[axis][j]));
        return state.map((x, j) => x + delta[j]);
      });
      const remaining = product(gain, F).map((r, a) => r.map((x, b) => Number(a === b) - x));
      covariance = add(sandwich(remaining, frame.P), sandwich(gain, add(Q, covariance)));
      frame.smoothRadius = sqrt(-2 * Math.log(0.05) * covariance[0][0]);
    }
    const accepted = frames.length - skipped - rejected;
    return {
      title: "測定値・逐次推定・平滑化の比較",
      metrics: [["初期含む採用", accepted], ["欠測", skipped], ["棄却", rejected], ["最終の95%半径", unit(last.radius, "m")]],
      text: "時刻 " + unit(start, "秒") + " から " + unit(last.t, "秒") + " まで等速モデルで予測します。" +
        (accepted === 1 ? " 初期値以外の観測を反映できていません。" : "") +
        " 欠測と棄却の時刻は予測だけで進みます。平滑化は後から得た情報も使って過去の推定を更新します。",
      tables: [
        report("測定の採否と逐次推定", ["秒", "観測 x m", "観測 y m", "標準化距離", "採否", "x m", "y m", "vx m/s", "vy m/s", "95%半径 m"],
          frames.map(f => [f.t, f.x, f.y, f.distance, f.status, f.state[0][0], f.state[1][0], f.state[0][1], f.state[1][1], f.radius])),
        report("全記録での平滑化", ["秒", "x m", "y m", "vx m/s", "vy m/s", "95%半径 m"],
          frames.map(f => [f.t, f.smooth[0][0], f.smooth[1][0], f.smooth[0][1], f.smooth[1][1], f.smoothRadius])),
      ],
      exhibit: { frames: frames.map(({ t, x, y, state, smooth, radius, smoothRadius, status, distance }) =>
        ({ t, x, y, state, smooth, radius, smoothRadius, status, distance })) },
      note: "各軸の誤差は独立で同じ分散を持つ正規分布を仮定します。最初の位置は測定値、初期位置の標準偏差は測定誤差とします。95%半径はモデル上の2次元位置の目安です。棄却を行う場合や等速仮定が合わない場合に被覆率は保証されません。",
    };
  }
  register({
    id: "kalman-track", title: "カルマンフィルタでの位置推定",
    description: "時刻と平面座標の記録から、欠測や外れ値を考慮して位置と速度を推定し、平滑化した軌跡と比べます。",
    keywords: "状態推定 センサ融合 観測誤差 カルマンフィルター 共分散 RTS マハラノビス距離",
    action: "位置と速度を推定",
    fields: [area("data", "時刻（秒）　x（m）　y（m）", "空白かカンマで区切り2〜300行。時刻は昇順、間隔は120秒まで。欠測は「3 - -」のように時刻だけを数値にします。", { rows: 9 }),
      num("sigma", "位置測定の標準偏差（m）", 0.01, 100),
      num("process", "加速度雑音の強度（m²/s³）", 0, 100, { hint: "速度の分散が1秒あたりに増える量。0なら完全な等速モデルです。" })],
    advanced: [option("vx", "初期速度 vx（m/s）", -1000, 1000, 0), option("vy", "初期速度 vy（m/s）", -1000, 1000, 0),
      option("uncertainty", "初期速度の標準偏差（m/s）", 0.01, 100, 3),
      option("gate", "採用する標準化距離の上限", 0, 20, 3.5, "予測と測定の差を合成標準偏差で割った距離がこの値を超えると棄却します。0なら棄却しません。")],
    example: { data: "0 0.2 0.1\n1 1.4 0.7\n2 2.1 1.8\n3 3.7 1.7\n4 - -\n5 6.1 3.2\n6 9.7 -0.4\n7 8.0 4.5\n8 9.4 4.3\n9.5 11.5 4.1\n11 13 3.9\n12 14.2 3.5",
      sigma: "0.45", process: "0.06", vx: "1", vy: "0.5", uncertainty: "1", gate: "3.5" },
  }, tracking);

  if (node) module.exports = tools;
  else window.manabi.dynamics = tools;
})();
