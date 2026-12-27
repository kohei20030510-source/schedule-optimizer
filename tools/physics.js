(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows } = node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const zeros = n => new Float64Array(n);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const maxAbs = a => a.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  const small = (x, scale) => Math.abs(x) < 1e-11 * Math.abs(scale) ? 0 : x;
  const option = (key, label, min, max, initial, hint = "", whole = false) =>
    num(key, label, min, max, { initial: String(initial), hint, step: whole ? 1 : "any" });
  const count = (key, label, min, max, initial, hint) => option(key, label, min, max, initial, hint, true);

  function fmt(n) {
    if (!Number.isFinite(n)) throw new Error("計算可能な範囲を超えました。入力条件を見直してください。");
    return Number(n.toPrecision(9)) || 0;
  }
  const units = (n, unit) => fmt(n) + " " + unit;
  function report(title, headers, data) {
    return table(title, headers, data.map(row => row.map(cell => typeof cell === "number" ? fmt(cell) : cell)));
  }
  function register(spec, compute) {
    function run(values) {
      const args = {};
      for (const field of [...spec.fields, ...spec.advanced]) {
        const { key, label, min, max, type, options } = field;
        let v = values[key];
        if (v === undefined || v === "") {
          if (!spec.advanced.includes(field)) throw new Error(label + "を入力してください。");
          v = field.initial ?? options?.[0][0] ?? "";
        }
        if (type === "number") {
          args[key] = value(v, label, min, max, field.step === 1);
          continue;
        }
        if (typeof v !== "string" || v.length > (field.maxLength ?? 10000)) throw new Error(label + "の形式と長さを確認してください。");
        if (options && !options.some(([id]) => v === id)) throw new Error(label + "を選び直してください。");
        args[key] = v;
      }
      return compute(args);
    }
    tools.push({ ...spec, run });
  }

  // 平面応力。節点を縦列ごとに並べ、対称剛性行列の下三角の帯だけを格納する。
  function bandSolve(matrix, force) {
    const n = force.length, width = matrix[0].length - 1;
    const scale = Math.max(...matrix.map(row => row[0]));
    const result = force.slice();
    for (let i = 0; i < n; i++) {
      const row = matrix[i], first = Math.max(0, i - width);
      for (let j = first; j <= i; j++) {
        let v = row[i - j];
        for (let k = first; k < j; k++) v -= row[i - k] * matrix[j][j - k];
        if (i === j) {
          if (!(v > 1e-13 * scale)) throw new Error("剛性行列が不安定です。縦横の比と分割数を見直してください。");
          row[0] = Math.sqrt(v);
        } else row[i - j] = v / matrix[j][0];
      }
      for (let j = first; j < i; j++) result[i] -= row[i - j] * result[j];
      result[i] /= row[0];
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j <= Math.min(i + width, n - 1); j++) result[i] -= matrix[j][j - i] * result[j];
      result[i] /= matrix[i][0];
    }
    return result;
  }

  function elasticMesh(v) {
    const { nx, ny, width, height, thickness, nu, fx, fy } = v;
    const dx = width / nx, dy = height / ny;
    if (Math.max(dx / dy, dy / dx) > 20) throw new Error("要素の縦横比が20を超えます。寸法に合わせて分割数を調整してください。");
    if (v.hole && (v.hole >= nx - 1 || v.hole >= ny - 1)) throw new Error("開口の周囲に上下左右それぞれ1セル以上の余白を残してください。");
    const x0 = Math.floor((nx - v.hole) / 2), y0 = Math.floor((ny - v.hole) / 2);
    const stiffness = 1000 * v.young / (1 - nu * nu), shear = stiffness * (1 - nu) / 2;
    const factor = dx * dy * thickness / 2;
    const points = [], cells = [], ids = new Map();
    let free = 0;
    function vertex(x, y) {
      const key = x * (ny + 1) + y;
      if (!ids.has(key)) {
        const id = points.length;
        ids.set(key, id);
        points.push({ id, x: x * dx, y: y * dy, i: x, j: y, load: [0, 0], reaction: [0, 0] });
      }
      return ids.get(key);
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      if (i >= x0 && i < x0 + v.hole && j >= y0 && j < y0 + v.hole) continue;
      const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i + 1, j + 1), d = vertex(i, j + 1);
      if ((i + j) % 2) cells.push([a, b, d], [b, c, d]);
      else cells.push([a, b, c], [a, c, d]);
    }
    const ordered = points.slice().sort((a, b) => a.i - b.i || a.j - b.j);
    for (const p of ordered) {
      p.dof = [!p.i ? -1 : free++, !p.i && (!p.j || v.support === "clamp") ? -1 : free++];
      if (p.i === nx) {
        const share = v.load === "tip" ? Number(p.j === ny) : (p.j === 0 || p.j === ny ? 0.5 : 1) / ny;
        p.load = [fx * share, fy * share];
      }
    }
    const band = list(free, () => zeros(2 * (ny + 3))), rhs = zeros(free);
    for (const p of points) p.dof.forEach((k, i) => { if (k >= 0) rhs[k] = p.load[i]; });
    const elements = cells.map(ids => {
      const vertices = ids.map(i => points[i]);
      const dof = vertices.flatMap(p => p.dof);
      const strain = [];
      for (let i = 0; i < 3; i++) {
        const a = vertices[(i + 1) % 3], b = vertices[(i + 2) % 3];
        const gx = (a.j - b.j) / dx, gy = (b.i - a.i) / dy;
        strain.push([gx, 0, gy], [0, gy, gx]);
      }
      // strain[i] は B の第 i 列。stress[i] は D B の同じ列。
      const stress = strain.map(([x, y, z]) => [stiffness * (x + nu * y), stiffness * (nu * x + y), shear * z]);
      for (let a = 0; a < 6; a++) {
        const row = dof[a];
        if (row < 0) continue;
        const [x, y, z] = strain[a];
        for (let b = 0; b < 6; b++) {
          const col = dof[b];
          if (col < 0 || col > row) continue;
          band[row][row - col] += factor * (x * stress[b][0] + y * stress[b][1] + z * stress[b][2]);
        }
      }
      return { ids, vertices, dof, strain, stress };
    });
    const solution = bandSolve(band, rhs);
    let maxDisplacement = 0, maxStress = 0;
    for (const p of points) {
      [p.ux, p.uy] = p.dof.map(k => k < 0 ? 0 : solution[k]);
      p.move = Math.hypot(p.ux, p.uy);
      maxDisplacement = Math.max(maxDisplacement, p.move);
    }
    const triangles = elements.map(({ ids, vertices, dof, strain, stress }) => {
      const [sx, sy, tau] = [0, 1, 2].map(k => sum(dof.map((j, a) => j < 0 ? 0 : stress[a][k] * solution[j])));
      strain.forEach(([x, y, z], a) => {
        vertices[Math.floor(a / 2)].reaction[a % 2] += factor * (x * sx + y * sy + z * tau);
      });
      const vm = Math.sqrt(sx * sx - sx * sy + sy * sy + 3 * tau * tau);
      maxStress = Math.max(maxStress, vm);
      return { ids, sx, sy, tau, vm, move: sum(vertices.map(p => p.move)) / 3 };
    });
    let residual = 0;
    const forces = [0, 0];
    const nodes = points.map(p => {
      for (const j of [0, 1]) {
        p.reaction[j] -= p.load[j];
        if (p.dof[j] < 0) forces[j] += p.reaction[j];
        else residual = Math.max(residual, Math.abs(p.reaction[j]));
      }
      return [p.id + 1, p.x, p.y, p.ux, p.uy, ...p.reaction.map((r, j) => p.dof[j] < 0 ? r : "―")];
    });
    const forceScale = Math.max(1, Math.abs(fx), Math.abs(fy));
    const error = Math.max(residual, Math.abs(forces[0] + fx), Math.abs(forces[1] + fy));
    if (error > forceScale * 1e-6) throw new Error("力のつり合い精度が不足します。縦横比を抑えてください。");
    const energy = sum(rhs.map((f, i) => f * solution[i])) / 2;
    const opening = v.hole ? "開口の左下は (" + fmt(x0 * dx) + ", " + fmt(y0 * dy) + ") mm です。" : "";
    return {
      title: "三角形要素の変形と応力分布",
      metrics: [["最大変位", units(maxDisplacement, "mm")], ["最大相当応力", units(maxStress, "MPa")],
        ["ひずみエネルギー", units(energy, "N·mm")], ["つり合い誤差", units(error, "N")]],
      text: points.length + "節点、" + triangles.length + "要素、自由度" + free + "。" + opening +
        " 左辺の反力合計は x方向 " + fmt(small(forces[0], forceScale)) + " N、y方向 " + fmt(small(forces[1], forceScale)) + " N です。",
      tables: [
        report("要素別の応力", ["要素", "3節点", "σx MPa", "σy MPa", "τxy MPa", "相当 MPa"],
          triangles.map((t, i) => [i + 1, t.ids.map(k => k + 1).join("・"), t.sx, t.sy, t.tau, t.vm])),
        report("節点の座標・変位・拘束反力", ["節点", "x mm", "y mm", "ux mm", "uy mm", "Rx N", "Ry N"], nodes),
      ],
      exhibit: { width, height, fx, fy, support: v.support, load: v.load, maxDisplacement,
        points: points.map(({ x, y, ux, uy }) => ({ x, y, ux, uy })), triangles },
      note: (maxDisplacement > Math.min(width, height) * 0.05 ? "変位が大きく、小変形を仮定できるか確認が必要です。" : "") +
        "微小変形・等方線形弾性・平面応力を仮定します。要素内で応力は一定です。集中荷重、固定端、開口角の近くでは応力が分割数に強く依存します。強度判定には使えません。",
    };
  }
  register({
    id: "elastic-mesh", title: "平面応力の有限要素解析",
    description: "板を三角形に分割し、荷重による変形、各要素の応力、支点反力と力のつり合いを確かめます。",
    keywords: "材料力学 弾性 FEM メッシュ 応力集中 ミーゼス ひずみエネルギー 片持ち板", action: "メッシュを作成して解く",
    fields: [
      num("width", "板の横幅（mm）", 0.1, 10000), num("height", "板の高さ（mm）", 0.1, 10000),
      num("thickness", "板厚（mm）", 0.01, 1000), num("young", "ヤング率（GPa）", 0.001, 1000),
      num("nu", "ポアソン比", -0.95, 0.4999),
      num("fx", "右辺の水平荷重（N、右が正）", -1e7, 1e7), num("fy", "右辺の鉛直荷重（N、上が正）", -1e7, 1e7),
    ],
    advanced: [
      select("support", "左辺の拘束", [["clamp", "全節点で x・y 固定"], ["roller", "全節点で x 固定、左下だけ y も固定"]]),
      select("load", "右辺の荷重配分", [["line", "辺全体に一様分布"], ["tip", "右上の1節点に集中"]]),
      count("nx", "横の分割数", 2, 24, 12), count("ny", "縦の分割数", 2, 14, 6),
      count("hole", "中央付近の開口（縦横のセル数）", 0, 12, 0, "0なら穴なし。分割の差が奇数なら半セル左・下寄り。周囲は1セル以上残します。"),
    ],
    example: { width: "160", height: "80", thickness: "4", young: "70", nu: "0.33", fx: "4000", fy: "-750",
      support: "clamp", load: "line", nx: "16", ny: "8", hole: "2" },
  }, elasticMesh);

  // 正方形キャビティ。D2Q9 の分布関数を BGK 緩和した後、隣接格子へ送る。
  // 格子点はセル中心。領域外へ出るリンクでは壁面の中点で反射させる。
  function cavity(v) {
    const n = v.grid, size = n * n, speed = 0.07, sign = v.direction === "right" ? 1 : -1;
    const relaxation = 0.5 + 3 * speed * n / v.re;
    const omega = 1 / relaxation, lid = speed * sign;
    const weights = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
    const cx = [0, 1, 0, -1, 0, 1, -1, -1, 1], cy = [0, 0, 1, 0, -1, 1, 1, -1, -1];
    const reverse = [0, 3, 4, 1, 2, 7, 8, 5, 6];
    const dest = new Int32Array(size * 9), bounce = zeros(size * 9);
    let f = zeros(size * 9), next = zeros(size * 9);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const base = 9 * (j * n + i);
      for (let q = 0; q < 9; q++) {
        const x = i + cx[q], y = j + cy[q];
        f[base + q] = weights[q];
        if (x < 0 || y < 0 || x >= n || y >= n) {
          dest[base + q] = base + reverse[q];
          if (y >= n) bounce[base + q] = -6 * weights[q] * cx[q] * lid;
        } else dest[base + q] = 9 * (y * n + x) + q;
      }
    }
    function advance() {
      for (let k = 0; k < f.length; k += 9) {
        const east = f[k + 1] + f[k + 5] + f[k + 8], west = f[k + 3] + f[k + 6] + f[k + 7];
        const rho = f[k] + f[k + 2] + f[k + 4] + east + west;
        const u = (east - west) / rho;
        const w = (f[k + 2] + f[k + 5] + f[k + 6] - f[k + 4] - f[k + 7] - f[k + 8]) / rho;
        const fixed = 1 - 1.5 * (u * u + w * w);
        for (let q = 0; q < 9; q++) {
          const a = cx[q] * u + cy[q] * w;
          const eq = weights[q] * rho * (fixed + 3 * a + 4.5 * a * a);
          next[dest[k + q]] = f[k + q] + omega * (eq - f[k + q]) + bounce[k + q] * rho;
        }
      }
      [f, next] = [next, f];
    }
    const frames = [], history = [];
    function capture(step) {
      const u = [], w = [], density = [], magnitude = [];
      let mass = 0, change = 0;
      const before = frames.at(-1);
      for (let k = 0; k < size; k++) {
        let rho = 0, ux = 0, uy = 0;
        for (let q = 0; q < 9; q++) {
          const a = f[k * 9 + q];
          rho += a;
          ux += cx[q] * a;
          uy += cy[q] * a;
        }
        if (!(rho > 0.75 && rho < 1.25)) throw new Error("密度が計算範囲を外れました。Reと分割数を見直してください。");
        mass += rho;
        density.push(rho);
        u.push(ux / (speed * rho));
        w.push(uy / (speed * rho));
        magnitude.push(Math.hypot(u[k], w[k]));
        if (before) change = Math.max(change, Math.hypot(before.u[k] - u[k], before.v[k] - w[k]));
      }
      const time = step * speed / n;
      const pressure = density.map(x => (x - mass / size) / (3 * speed * speed));
      const frame = { step, time, u, v: w, pressure, magnitude };
      frames.push(frame);
      history.push([step, time, Math.max(...magnitude), sum(magnitude.map(x => x * x)) / (2 * size),
        change, mass / size - 1, maxAbs(density.map(x => x - 1))]);
    }
    capture(0);
    let done = 0;
    for (let i = 1; i <= 20; i++) {
      const limit = Math.round(v.steps * i / 20);
      while (done < limit) { advance(); done++; }
      capture(done);
    }
    const final = frames.at(-1);
    const center = list(n, i => {
      const a = Math.floor((n - 1) / 2), b = Math.floor(n / 2);
      const y = i * n;
      return [(i + 0.5) / n, (final.u[y + a] + final.u[y + b]) / 2, (final.v[a * n + i] + final.v[b * n + i]) / 2];
    });
    const grid = list(size, k => [((k % n) + 0.5) / n, (Math.floor(k / n) + 0.5) / n,
      final.u[k], final.v[k], final.magnitude[k], final.pressure[k]]);
    const last = history.at(-1);
    return {
      title: "正方形容器の速度場と相対圧力",
      metrics: [["Re", v.re], ["最終無次元時刻", fmt(final.time)], ["最大速さ / U", fmt(last[2])], ["前フレームとの差", fmt(last[4])]],
      text: "上壁だけを" + (sign > 0 ? "右" : "左") + "に動かします。格子単位のふたの速さは0.07、緩和時間は " + fmt(relaxation) +
        " です。中央線が格子点間を通るときは両側の平均を使います。",
      tables: [
        report("最後の中央断面", ["位置 s", "u/U（x=0.5, y=s）", "v/U（x=s, y=0.5）"], center),
        report("反復の推移", ["反復", "tU/L", "最大速さ / U", "平均運動エネルギー比", "最大速度差", "質量変化率", "最大密度偏差"], history),
        report("最終のセル中心値（左下が原点）", ["x/L", "y/L", "u/U", "v/U", "速さ / U", "相対圧力"], grid),
      ],
      exhibit: { nx: n, ny: n, sign, frames },
      note: (history.some(row => row[6] > 0.05) ? "初期値からの密度偏差が5%を超えたセルがあります。圧縮性の影響に注意してください。" : "") +
        "格子ボルツマン法（D2Q9・BGK）の過渡計算です。相対圧力は平均を引いて初期密度とふたの速さの2乗で割った値です。速度差は連続する保存時刻のベクトル差の最大値で、定常到達の保証ではありません。低解像度や上の隅の値は特に注意してください。",
    };
  }
  register({
    id: "cavity-flow", title: "ふた駆動キャビティの流れ",
    description: "上壁を動かした正方形容器の中で渦が育つ様子を、速度ベクトル・相対圧力・中央断面で調べます。",
    keywords: "CFD レイノルズ数 流体力学 数値流体 格子ボルツマン法 D2Q9 速度場 圧力場",
    action: "流れを計算する",
    fields: [num("re", "レイノルズ数 Re = UL/ν", 10, 200, { hint: "U はふたの速さ、L は一辺の長さ、ν は動粘度です。" }),
      select("direction", "ふたの移動方向", [["right", "右向き"], ["left", "左向き"]])],
    advanced: [count("grid", "一辺のセル数", 16, 36, 24), count("steps", "時間ステップ数", 100, 4000, 1600, "20区間に分けて速度・圧力を記録します。")],
    example: { re: "100", direction: "right", grid: "24", steps: "1600" },
  }, cavity);

  // 1次元のセル中心差分を対角化する実直交基底。固定端は奇拡張、断熱端は偶拡張。
  function basis(n, length, start, end) {
    const inv = (n / length) ** 2;
    const mixed = start !== end;
    return list(n, k => {
      const theta = Math.PI * (k + (mixed ? 0.5 : Number(start))) / n;
      const row = list(n, i => (start ? Math.sin : Math.cos)(theta * (i + 0.5)));
      const norm = Math.hypot(...row);
      return { rate: 4 * inv * Math.sin(theta / 2) ** 2, coeff: row.map(a => a / norm) };
    });
  }

  function transform(grid, X, Y, inverse) {
    const nx = X.length, ny = Y.length;
    const temp = zeros(nx * ny), out = zeros(nx * ny);
    for (let j = 0; j < ny; j++) for (let k = 0; k < nx; k++) for (let i = 0; i < nx; i++) {
      temp[j * nx + (inverse ? i : k)] += grid[j * nx + (inverse ? k : i)] * X[k].coeff[i];
    }
    for (let i = 0; i < nx; i++) for (let k = 0; k < ny; k++) for (let j = 0; j < ny; j++) {
      out[(inverse ? j : k) * nx + i] += temp[(inverse ? k : j) * nx + i] * Y[k].coeff[j];
    }
    return out;
  }
  function conduction(v) {
    const { width, height, nx, ny, alpha, initial } = v;
    const [left, right, bottom, top] = ["left", "right", "bottom", "top"].map(key => {
      const text = v[key].normalize("NFKC").trim().replaceAll("−", "-");
      return text === "-" ? null : value(text, "辺の温度", -273.15, 4000);
    });
    const dx = width / nx, dy = height / ny;
    if (Math.max(dx / dy, dy / dx) > 15) throw new Error("セルの縦横比を15以下にするよう、分割数か寸法を調整してください。");
    const X = basis(nx, width, left !== null, right !== null);
    const Y = basis(ny, height, bottom !== null, top !== null);
    const init = zeros(nx * ny), source = zeros(nx * ny);
    const cellTerm = (s, step) => s === null ? 0 : 2 * alpha * (s - initial) / (step * step);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const radius = Math.hypot((i + 0.5 - nx / 2) * dx, (j + 0.5 - ny / 2) * dy);
      if (v.radius > 0 && radius <= v.radius) init[k] = v.hot - initial;
      if (!i) source[k] += cellTerm(left, dx);
      if (i === nx - 1) source[k] += cellTerm(right, dx);
      if (!j) source[k] += cellTerm(bottom, dy);
      if (j === ny - 1) source[k] += cellTerm(top, dy);
    }
    if (v.radius && v.hot !== initial && !maxAbs(init)) throw new Error("初期円の中にセル中心がありません。円の半径か分割数を増やしてください。");
    const A = transform(init, X, Y, false), B = transform(source, X, Y, false);
    const history = [];
    const frames = list(25, index => {
      const time = v.duration * index / 24;
      const spectrum = A.map((a, k) => {
        const rate = alpha * (X[k % nx].rate + Y[Math.floor(k / nx)].rate);
        const loss = -Math.expm1(-rate * time);
        return a * (1 - loss) + B[k] * (rate === 0 ? time : loss / rate);
      });
      const field = index === 0 ? init : transform(spectrum, X, Y, true);
      const temp = Array.from(field, x => x + initial);
      const corners = [Math.ceil(nx / 2) - 1, Math.floor(nx / 2)].flatMap(i =>
        [Math.ceil(ny / 2) - 1, Math.floor(ny / 2)].map(j => temp[j * nx + i]));
      history.push([time, Math.min(...temp), Math.max(...temp), sum(temp) / temp.length, sum(corners) / 4]);
      return { time, temp };
    });
    const final = frames.at(-1).temp, h = history.at(-1);
    const profile = final.map((t, k) => [k % nx + 1, Math.floor(k / nx) + 1, (k % nx + 0.5) * dx, (Math.floor(k / nx) + 0.5) * dy, t]);
    return {
      title: "平板内の温度分布の時間変化",
      metrics: [["最終の最低温度", units(h[1], "℃")], ["最高温度", units(h[2], "℃")], ["平均温度", units(h[3], "℃")],
        ["中心温度", units(h[4], "℃")]],
      text: "フーリエ数 αt / 横幅² = " + fmt(alpha * v.duration / (width * width)) + "。中心温度は中央のセル中心値を使い、分割が偶数の方向では隣接する2列または2行を平均します。",
      tables: [
        report("時刻ごとのセル温度（℃）", ["秒", "最低", "最高", "平均", "中心"], history),
        report("最終の温度場（左下が原点）", ["列", "行", "x mm", "y mm", "温度 ℃"], profile),
      ],
      exhibit: { nx, ny, frames, width, height, edges: [left, right, bottom, top].map(s => s ?? "断熱") },
      note: "熱拡散率一定、内部発熱なし、板の表裏は断熱とした2次元モデルです。セル中心の差分方程式を固有モードに分けて時間発展させます。時間の刻み誤差はありませんが、空間分割や初期円の表現には誤差が残ります。",
    };
  }
  register({
    id: "thermal-plate", title: "平板の非定常熱伝導",
    description: "辺ごとの温度固定と断熱を切り替え、板の温度分布を時刻ごとに確認します。中央だけを加熱した初期状態にも対応します。",
    keywords: "伝熱 熱拡散 方程式 ヒートマップ フーリエ数 断熱 固有値 固有モード",
    action: "温度分布を求める",
    fields: [
      num("width", "横幅（mm）", 1, 10000), num("height", "高さ（mm）", 1, 10000),
      num("alpha", "熱拡散率 α（mm²/s）", 0.001, 1000), num("duration", "終了時刻（秒）", 0.001, 1e6),
      num("initial", "初期温度（℃）", -273.15, 4000),
      ...[["left", "左"], ["right", "右"], ["bottom", "下"], ["top", "上"]].map(([key, label]) =>
        input(key, label + "辺の温度（℃）", { hint: "断熱は - 、固定は −273.15〜4000 の数値です。" })),
    ],
    advanced: [
      option("radius", "中央の初期円の半径（mm）", 0, 10000, 0, "0なら一様温度。円は開始時だけで、その後の加熱はありません。"),
      option("hot", "円内の初期温度（℃）", -273.15, 4000, 100),
      count("nx", "横の分割数", 4, 40, 24), count("ny", "縦の分割数", 4, 40, 16),
    ],
    example: { width: "150", height: "100", alpha: "12", duration: "45", initial: "20", left: "85", right: "10", bottom: "-", top: "-",
      radius: "21", hot: "120", nx: "24", ny: "16" },
  }, conduction);

  // むだ時間付き一次遅れ。区間内の切替時刻の前後で、一定入力への指数応答をつなぐ。
  function tune(v) {
    const { gain, tau, delay, target, limit, horizon } = v;
    // 小数入力で 0.1 + 0.2 のような丸め差が出ても、境界上の条件を受け付ける。
    const exceeds = (a, b) => a - b > Number.EPSILON * Math.max(a, b);
    if (exceeds(delay, 5 * tau)) throw new Error("むだ時間は時定数の5倍以下にしてください。");
    if (exceeds(delay + tau, horizon) || exceeds(horizon, 30 * tau)) throw new Error("終了時刻はむだ時間＋時定数以上、時定数の30倍以下にしてください。");
    const n = 600, dt = horizon / n;
    const lag = Math.floor(delay / dt), extra = Math.max(0, Math.min(dt, delay - lag * dt));
    const older = -Math.expm1(-extra / tau) * Math.exp(-(dt - extra) / tau);
    const newer = -Math.expm1(-(dt - extra) / tau), feedback = Math.exp(-dt / tau);
    const smoothing = Math.exp(-dt / (0.1 * tau));
    const activation = v.load ? Math.round(n * 0.6) : 0;
    const clamp = x => Math.max(-limit, Math.min(limit, x));
    const manual = [v.kp, v.ki, v.kd];
    const effort = zeros(n);
    function simulate([kp, ki, kd], trace = false) {
      let y = 0, priorY = 0, previousCommand = 0, integral = 0, derivative = 0;
      let peak = 0, iae = 0, totalMove = 0, saturation = 0, lastOutside = -1;
      const series = [];
      for (let i = 0; i < n; i++) {
        const error = target - y;
        derivative = smoothing * derivative + (1 - smoothing) * (y - priorY) / dt;
        const partial = kp * error - kd * derivative + integral;
        const command = clamp(partial);
        if (Math.abs(partial) >= limit) saturation++;
        // 飽和を悪化させる向きの積分は停止する。境界をまたぐ最後の増分も制限。
        const change = ki * dt * error;
        if (change > 0) integral += Math.min(change, Math.max(0, limit - partial));
        else if (change < 0) integral += Math.max(change, Math.min(0, -limit - partial));
        totalMove += Math.abs(command - previousCommand);
        previousCommand = command;
        const load = i >= activation ? v.load : 0;
        if (trace) series.push([i * dt, y, command, error, load]);
        if (i >= activation && Math.abs(error) > target * 0.02) lastOutside = i;
        effort[i] = command + load;
        priorY = y;
        y = y * feedback + gain * (older * (effort[i - lag - 1] ?? 0) + newer * (effort[i - lag] ?? 0));
        iae += (Math.abs(error) + Math.abs(target - y)) * dt / 2;
        peak = Math.max(peak, y);
      }
      if (Math.abs(target - y) > target * 0.02) lastOutside = n;
      const excess = Math.max(0, peak / target - 1);
      const cost = iae / (target * horizon) + v.penalty * excess + v.effort * totalMove * gain / target;
      return { series, cost, iae, overshoot: excess * 100, final: y, saturation: saturation / n * 100,
        settled: lastOutside === n ? "未整定" : (Math.max(lastOutside + 1, activation) - activation) * dt };
    }

    // 初期値を複数の帯域から選び、無次元のゲイン近傍を小さくしながら調べる。
    const scale = x => [x[0] / gain, x[1] / (tau * gain), x[2] * tau / gain];
    let best, trials = 0;
    function offer(x) {
      const cost = simulate(scale(x)).cost;
      trials++;
      if (!best || cost < best.cost) best = { x, cost };
    }
    const dValues = v.kind === "pi" ? [0] : [0, 0.05, 0.15];
    for (const p of [0.2, 0.7, 1.5, 3]) for (const i of [0.1, 0.4, 1, 3]) for (const d of dValues) offer([p, i, d]);
    for (let round = 0; round < 10; round++) {
      const [p, i, d] = best.x, width = 0.6 ** round;
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of v.kind === "pi" ? [0] : [-1, 0, 1]) {
        if (!a && !b && !c) continue;
        const x = [p + width * a * 2, i + width * b * 2, d + width * c * 0.15];
        if (x[0] < 0 || x[1] < 0 || x[2] < 0) continue;
        offer(x);
      }
    }
    const tuned = scale(best.x), auto = simulate(tuned, true), hand = simulate(manual, true);
    const points = hand.series.map(([t, y, u, e, load], i) => [t, y, auto.series[i][1], u, auto.series[i][2], e, auto.series[i][3], load]);
    // 操作量は各区間の左端で計算。グラフのみ終了点まで最後の操作量を保持する。
    const last = points.at(-1);
    const end = [horizon, hand.final, auto.final, last[3], last[4], target - hand.final, target - auto.final, last[7]];
    const values = [["手動", manual, hand], ["探索", tuned, auto]];
    const unreachable = Math.max(Math.abs(target / gain), Math.abs(target / gain - v.load)) > limit;
    const note = unreachable ? "設定した操作上限では目標を維持できない区間があります。" : "";
    return {
      title: "手動ゲインと" + (v.kind === "pi" ? "PI" : "PID") + "探索結果の比較",
      metrics: [["探索 Kp", fmt(tuned[0])], ["Ki", fmt(tuned[1])], ["Kd", fmt(tuned[2])], ["比較した候補", trials]],
      text: note + "評価値は平均絶対誤差を目標値で割り、超過率と操作の変化量に重みを掛けて足したものです。小さいほど有利です。" +
        (auto.cost > hand.cost ? " 今回は手動設定が探索案を上回りました。" : "") +
        " 標本間隔 " + fmt(dt) + " 秒、終了時の出力は手動 " + fmt(hand.final) + "、探索 " + fmt(auto.final) + " です。",
      tables: [
        report("並列形のゲインと評価値", ["案", "Kp", "Ki", "Kd", "評価値", "誤差積分 IAE"],
          values.map(([label, gains, result]) => [label, ...gains, result.cost, result.iae])),
        report("全区間のピークと末尾の整定", ["案", "超過率 %", "飽和率 %", "±2%整定 秒", "終端出力", "終端偏差"],
          values.map(([label, , r]) => [label, r.overshoot, r.saturation, r.settled, r.final, target - r.final])),
        report("各標本の応答と操作量（左端）", ["秒", "出力 手動", "出力 探索", "操作 手動", "操作 探索", "偏差 手動", "偏差 探索", "外乱"], points),
      ],
      exhibit: { points: [...points, end], target, limit, onset: activation * dt },
      note: "入力側の外乱は終了時刻の60%から加えます。整定時間は最後の変化から計算終了までの出力標本を対象にします。微分は観測値に低域フィルタを用い、飽和中の積分を制限します。探索は有限候補の近似です。実機設定や安定性の保証には使えません。",
    };
  }
  register({
    id: "pid-tuning", title: "PID自動調整と応答比較",
    description: "むだ時間や操作量の制限を持つ制御対象で、手動調整と自動探索の応答・偏差・飽和時間を比べます。",
    keywords: "制御工学 自動制御 PI調整 PIDチューニング ゲイン シミュレーション ステップ応答 外乱",
    action: "ゲインを探索して比較",
    fields: [
      num("gain", "制御対象の定常ゲイン K", 0.01, 100), num("tau", "時定数 T（秒）", 0.01, 1000),
      num("delay", "むだ時間 L（秒）", 0, 5000, { hint: "時定数の5倍まで。" }),
      num("target", "ステップ目標値", 0.01, 1000),
      num("horizon", "終了時刻（秒）", 0.01, 30000, { hint: "T＋L以上、30T以下。計算は600区間です。" }),
      num("limit", "操作量の上下限（±）", 0.01, 1e5),
    ],
    advanced: [
      select("kind", "探索する制御器", [["pid", "PID（微分なしの候補も含める）"], ["pi", "PI（探索 Kd = 0）"]]),
      option("kp", "比較元の Kp", 0, 1e5, 1), option("ki", "比較元の Ki", 0, 1e5, 0.2), option("kd", "比較元の Kd", 0, 1e5, 0),
      option("load", "途中から加える入力外乱", -1e4, 1e4, 0, "操作量の制限後に加えます。"),
      option("penalty", "超過率の重み", 0, 10, 0.8), option("effort", "操作量の変化への重み", 0, 1, 0.01),
    ],
    example: { gain: "1.2", tau: "3", delay: "0.6", target: "1", horizon: "24", limit: "2", kind: "pid",
      kp: "1", ki: "0.25", kd: "0", load: "-0.25", penalty: "0.8", effort: "0.01" },
  }, tune);

  // 修正節点法。R はコンダクタンス、C は履歴電流付きのコンダクタンス、
  // V・L は枝電流を追加する。0番節点は基準電位のため未知量から外す。
  const devices = {
    V: ["電圧源 V", -1e4, 1e4, 1], I: ["電流源 A", -1e3, 1e3, 1],
    R: ["抵抗 Ω", 0.001, 1e8, 1], L: ["インダクタンス mH", 0.001, 1e5, 0.001], C: ["容量 µF", 0.001, 1e6, 1e-6],
  };
  function parseNet(text) {
    const names = new Set(), nodes = ["0"];
    let grounded = false;
    function nodeNumber(name) {
      if (!/^[a-z0-9_]{1,7}$/i.test(name)) throw new Error("節点名は半角英数字と下線で7文字までです。");
      if (name === "0") grounded = true;
      if (!nodes.includes(name)) nodes.push(name);
      return nodes.indexOf(name);
    }
    const parts = rows(text, "ネットリスト", 16).map((line, i) => {
      const where = (i + 1) + "行目";
      const normalized = line.normalize("NFKC").replaceAll("−", "-").replaceAll("、", ",");
      const columns = normalized.includes(",") ? normalized.split(",").map(x => x.trim()) : normalized.split(/\s+/);
      if (columns.length !== 4) throw new Error(where + "は素子名、始点、終点、値の4列です。");
      const [id, s, t, raw] = columns;
      if (!/^[VIRLC][a-z0-9_]{1,7}$/i.test(id)) throw new Error(where + "の素子名は V1、R1 など2〜8文字の英数字または下線で指定してください。");
      if (names.has(id.toUpperCase())) throw new Error(id + " の素子名が重複しています。");
      names.add(id.toUpperCase());
      const a = nodeNumber(s), b = nodeNumber(t);
      if (a === b) throw new Error(id + "の始点と終点が同じです。");
      const type = id[0].toUpperCase(), [label, min, max, multiplier] = devices[type];
      const amount = value(raw, where + "の" + label, min, max);
      return { id, type, a, b, amount, si: multiplier * amount };
    });
    if (!grounded || nodes.length > 9) throw new Error("基準節点0につなぎ、0以外の節点を8個以内にしてください。");
    if (!parts.some(p => p.type === "I" || p.type === "V")) throw new Error("電圧源か電流源を1つ以上含めてください。");
    let size = nodes.length - 1;
    for (const part of parts) if (part.type === "V" || part.type === "L") part.branch = size++;
    return { parts, nodes, size };
  }

  function factorMatrix(matrix) {
    const n = matrix.length;
    const permutation = list(n, i => i);
    const scale = matrix.map(maxAbs);
    if (scale.includes(0)) return null;
    for (let k = 0; k < n; k++) {
      let p = k;
      for (let i = k + 1; i < n; i++) {
        if (Math.abs(matrix[i][k]) / scale[i] > Math.abs(matrix[p][k]) / scale[p]) p = i;
      }
      if (Math.abs(matrix[p][k]) < 1e-13 * scale[p]) return null;
      [matrix[k], matrix[p]] = [matrix[p], matrix[k]];
      [permutation[k], permutation[p]] = [permutation[p], permutation[k]];
      [scale[k], scale[p]] = [scale[p], scale[k]];
      for (let i = k + 1; i < n; i++) {
        matrix[i][k] /= matrix[k][k];
        for (let j = k + 1; j < n; j++) matrix[i][j] -= matrix[i][k] * matrix[k][j];
      }
    }
    return rhs => {
      const x = Float64Array.from(permutation, p => rhs[p]);
      for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) x[i] -= matrix[i][j] * x[j];
      for (let i = n - 1; i >= 0; i--) {
        for (let j = i + 1; j < n; j++) x[i] -= matrix[i][j] * x[j];
        x[i] /= matrix[i][i];
      }
      return x;
    };
  }

  function network({ nodes, parts, size }, dt) {
    const matrix = list(size, () => zeros(size));
    const source = zeros(size);
    const factor = list(parts.length, k => {
      const { type, si, a, b, branch } = parts[k];
      if (type === "V" || type === "L") {
        if (a) matrix[a - 1][branch] = matrix[branch][a - 1] = 1;
        if (b) matrix[b - 1][branch] = matrix[branch][b - 1] = -1;
        if (type === "V") source[branch] = si;
        else if (dt) matrix[branch][branch] = -si / dt;
        return matrix[branch][branch];
      }
      if (type === "I") {
        if (a) source[a - 1] -= si;
        if (b) source[b - 1] += si;
        return 0;
      }
      const conductance = type === "R" ? 1 / si : dt ? si / dt : 0;
      if (a) matrix[a - 1][a - 1] += conductance;
      if (b) matrix[b - 1][b - 1] += conductance;
      if (a && b) {
        matrix[a - 1][b - 1] -= conductance;
        matrix[b - 1][a - 1] -= conductance;
      }
      return conductance;
    });
    const solve = factorMatrix(matrix);
    if (!solve) return null;
    const history = zeros(parts.length);
    return on => {
      const rhs = on ? source.slice() : zeros(size);
      for (const [k, { type, a, b, branch }] of parts.entries()) {
        if (type === "C") {
          if (a) rhs[a - 1] += history[k];
          if (b) rhs[b - 1] -= history[k];
        } else if (type === "L") rhs[branch] = history[k];
      }
      const x = solve(rhs);
      const volts = [0, ...x.subarray(0, nodes.length - 1)];
      const balance = zeros(nodes.length);
      const currents = parts.map(({ type, a, b, si, branch }, k) => {
        const voltage = volts[a] - volts[b];
        let current;
        if (type === "I") current = on ? si : 0;
        else if (type === "R") current = voltage / si;
        else if (type === "C") {
          current = voltage * factor[k] - history[k];
          history[k] = voltage * factor[k];
        } else {
          current = x[branch];
          if (type === "L") history[k] = current * factor[k];
        }
        balance[a] += current;
        balance[b] -= current;
        return current;
      });
      const error = maxAbs(balance);
      if (!Number.isFinite(error) || error > 1e-7 * Math.max(1, maxAbs(currents))) {
        throw new Error("節点の電流収支が不正確です。素子値の桁や時間の単位を確認してください。");
      }
      return { volts, currents, error };
    };
  }

  function circuit(v) {
    const net = parseNet(v.net);
    const { nodes, parts } = net;
    const index = nodes.indexOf(v.observe.normalize("NFKC").trim());
    if (index < 1) throw new Error("観測節点はネットリストにある0以外の節点名を指定してください。");
    const ms = v.duration / v.steps, dt = ms / 1000;
    const change = v.pulse ? Math.round(v.pulse / ms) : v.steps;
    if (v.pulse && (change < 1 || change >= v.steps)) throw new Error("パルス幅は1刻み以上、終了より1刻み以上前にしてください。");
    const dc = network(net, 0)?.(true);
    const coarse = network(net, dt), fine = network(net, dt / 2);
    if (!coarse || !fine) throw new Error("回路を解けません。接地のない部分や、理想電圧源だけの閉路、素子値の桁を確認してください。");
    let error = 0, delta = 0, peak = 0;
    const samples = list(v.steps, i => {
      const on = i < change;
      const check = coarse(on);
      fine(on);
      const state = fine(on);
      error = Math.max(error, state.error);
      delta = Math.max(delta, Math.abs(check.volts[index] - state.volts[index]));
      peak = Math.max(peak, Math.abs(state.volts[index]));
      return { t: (i + 1) * ms, volts: state.volts, currents: state.currents };
    });
    const final = samples.at(-1);
    const info = "入力は時刻0に一斉投入し、" + (v.pulse ? fmt(change * ms) + " ms直後に全電源を0に戻します。" : "一定に保ちます。");
    const dcInfo = dc ? "DC欄は入力を保ち、コンデンサを開放・コイルを短絡した解です。" : "DC欄は特異なため算出を保留しました。過渡応答だけを示します。";
    return {
      title: "節点電位と枝電流の時間応答",
      metrics: [["観測 " + nodes[index] + " の最終値", units(final.volts[index], "V")], ["観測絶対ピーク", units(peak, "V")],
        ["刻み比較の最大差", units(delta, "V")], ["最大電流収支誤差", units(error, "A")]],
      text: info + dcInfo + " 出力間隔 " + fmt(ms) + " ms、内部刻みはその半分です。",
      tables: [
        report("節点電位と直流解", ["節点", "最終 V", "DC V"], nodes.map((node, k) => [node, final.volts[k], dc ? dc.volts[k] : "―"])),
        report("枝の向きと電流", ["素子", "始点", "終点", "最終 A", "DC A"], parts.map((p, k) =>
          [p.id, nodes[p.a], nodes[p.b], final.currents[k], dc ? dc.currents[k] : "―"])),
        report("各時刻の電位（V）", ["ms", ...nodes.slice(1)], samples.map(s => [s.t, ...s.volts.slice(1)])),
        report("各時刻の電流（A）", ["ms", ...parts.map(p => p.id)], samples.map(s => [s.t, ...s.currents])),
      ],
      exhibit: { nodes, parts, samples, index },
      note: "初期のコンデンサ電圧・コイル電流は0。後退オイラー法で計算し、刻みの異なる2解を観測節点で比べます。数値減衰があるため、刻みを変えて波形を確認してください。理想素子を仮定し、投入瞬間のインパルスは表現できません。",
    };
  }
  register({
    id: "circuit-lab", title: "回路網の直流・過渡解析",
    description: "抵抗、コイル、コンデンサと電源をつなぎ、接続図上の電位・電流を時刻ごとに読み取ります。",
    keywords: "電気回路 電子回路 修正節点法 MNA ネットリスト RLC キルヒホッフ ステップ応答 パルス",
    action: "回路網を解析",
    fields: [
      area("net", "素子名 始点 終点 値", "基準節点は0。RはΩ、LはmH、CはµF、Vは電圧源V、Iは電流源A。電圧は始点−終点、電流は始点→終点を正とします。16素子、0を除いて8節点まで。", { rows: 6 }),
      input("observe", "観測節点の名前", { hint: "例　out　大文字と小文字を区別します。" }),
      num("duration", "観測時間（ms）", 0.001, 100000),
    ],
    advanced: [
      count("steps", "出力する区間の数", 40, 500, 200),
      option("pulse", "入力パルス幅（ms）", 0, 100000, 0, "0なら一定入力。指定値は最も近い出力刻みへ丸めます。"),
    ],
    example: { net: "V1 in 0 5\nR1 in mid 18\nL1 mid out 10\nC1 out 0 10\nR2 out 0 1000", observe: "out", duration: "12", steps: "300", pulse: "6" },
  }, circuit);

  if (node) module.exports = tools;
  else window.manabi.physics = tools;
})();
