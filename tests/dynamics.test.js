"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const project = require("../workshops/project.js");
const tools = require("../tools/dynamics.js");
const { csv } = require("../export.js");
const rad = Math.PI / 180, g = 9.80665;
const metric = (r, i) => parseFloat(r.metrics[i][1]);

function sample(id) {
  const tool = tools.find(t => t.id === id);
  return args => tool.run(Object.freeze({ ...tool.example, ...args }));
}
function near(x, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(x - expected) <= tolerance * Math.max(1, Math.abs(expected)), x + " ≈ " + expected);
}
function invalid(run, cases) {
  for (const args of cases) assert.throws(() => run(args), Error, JSON.stringify(args));
}

for (const tool of tools) {
  test("工学・物理 ／ " + tool.title + "の既定値、入力検証、保存・復元、表の出力", () => {
    const t = project.integrated(tool, "engineering");
    const run = sample(tool.id);
    const base = Object.fromEntries(tool.fields.map(f => [f.key, tool.example[f.key]]));
    const blank = Object.fromEntries(tool.advanced.map(f => [f.key, ""]));
    assert.deepEqual(t.fields.map(f => f.key), Object.keys(t.example));
    assert.deepEqual(run(blank), tool.run({ ...project.blankValues(t), ...base }));
    for (const { key, min, max, type } of t.fields) {
      if (Object.hasOwn(base, key)) invalid(run, [{ [key]: "" }]);
      if (type === "select") invalid(run, [{ [key]: "wrong" }]);
      if (type === "number") invalid(run, [{ [key]: min - 1 }, { [key]: max + 1 }, { [key]: "NaN" }]);
    }
    const book = new project.Book(project.frame(tool.example, "検算用", 28));
    const restored = project.restore(t, JSON.parse(JSON.stringify(book.data())));
    const result = project.execute(t, restored.current);
    assert.deepEqual(result, run());
    assert.ok(result.exhibit && result.title && result.note && result.text);
    assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|undefined|null/);
    for (const table of result.tables) {
      assert.equal(csv(table).trimEnd().split("\n").length, table.rows.length + 1);
      assert.ok(table.rows.every(row => row.length === table.headers.length));
    }
  });
}

const pendulum = sample("double-pendulum");
test("二重振り子 ／ 静止解、先端差0、幾何拘束とエネルギー保存", () => {
  const still = pendulum({ a: 0, b: 0, offset: 0, duration: 1 });
  assert.ok(still.exhibit.frames.every(f => f.p.energy === 0 && f.p.y === -1.85 && f.gap === 0));
  const frames = pendulum({ duration: 4, dt: 0.5, offset: 0 }).exhibit.frames;
  for (const { p, gap } of frames) {
    near(Math.hypot(p.x1, p.y1), 1);
    near(Math.hypot(p.x - p.x1, p.y - p.y1), 0.85);
    near(p.energy, frames[0].p.energy, 1e-9);
    near(gap, 0);
  }
});

test("二重振り子 ／ 等長・等質量の微小振幅の低次固有解と一致、左右反転で軌跡も反転", () => {
  const a = 0.001, b = Math.SQRT2 * a;
  const pair = sign => pendulum({ a: a * sign, b: b * sign, l2: 1, m2: 1, duration: 3, offset: 0 }).exhibit.frames;
  const other = pair(-1), w = Math.sqrt((2 - Math.SQRT2) * g);
  for (const [i, { t, p }] of pair(1).entries()) {
    near(p.a, a * Math.cos(w * t), 1e-10);
    near(p.b, b * Math.cos(w * t), 1e-10);
    near(p.x, -other[i].p.x);
    near(p.y, other[i].p.y);
  }
});

const modes = sample("spring-modes");
test("連成ばね ／ 等しい質点・ばね2自由度の厳密な固有値、符号、初期エネルギーと時刻歴", () => {
  const r = modes({ chain: "1 100 12 0\n1 100 0 0", right: 100 });
  const [first, second] = r.exhibit.modes;
  near(first.w, 10);
  near(second.w, Math.sqrt(300));
  near(first.shape[0], first.shape[1]);
  near(second.shape[0], -second.shape[1]);
  near(metric(r, 2), 100 * 0.012 ** 2);
  for (const { t, x } of r.exhibit.frames) {
    const common = 6 * Math.cos(10 * t), opposite = 6 * Math.cos(Math.sqrt(300) * t);
    near(x[0], common + opposite);
    near(x[1], common - opposite);
  }
});

test("連成ばね ／ 両端自由の剛体並進と質量直交、入力不備を確認", () => {
  const r = modes({ chain: "2,0,20,3\n3,100,20,3\n1,30,20,3", right: 0 });
  near(metric(r, 1), 0);
  near(metric(r, 2), 0.5 * 6 * 0.003 ** 2);
  const { frames, modes: basis, m } = r.exhibit;
  for (const { t, x } of frames) for (const p of x) near(p, 20 + 3 * t);
  for (const a of basis) for (const b of basis) {
    near(m.reduce((s, mass, j) => s + mass * a.phi[j] * b.phi[j], 0), Number(a === b));
  }
  invalid(modes, [{ chain: "1 10 0 0" }, { chain: "1 1 1 1\n1 0 0 0" }, { chain: "1,1,,1,1\n1,1,2,3" }, { right: 0.05 }]);
});

const flight = sample("ball-flight");
test("ボール ／ 真空中の放物運動の全標本、初速に対する射程と着地速度", () => {
  const speed = 20, angle = 45, u = speed / Math.SQRT2;
  const r = flight({ speed, angle, rho: 0, height: 0, wind: 12 });
  near(metric(r, 0), speed ** 2 / g);
  near(metric(r, 1), 2 * u / g);
  near(metric(r, 2), 0.5 * u * u / g);
  for (const { t, x, y, w } of r.exhibit.frames) {
    near(x, u * t);
    near(y, u * t - 0.5 * g * t ** 2);
    near(w, u - g * t);
  }
  near(r.tables[0].rows[0][5], speed);
});

test("ボール ／ 空気抵抗で力学的エネルギーが低下、揚力だけなら保存。追い風と向かい風の比較", () => {
  const energy = f => 0.5 * (f.u ** 2 + f.w ** 2) + g * f.y;
  const drag = flight({ wind: 0 }).exhibit.frames.map(energy);
  assert.ok(drag.slice(1).every((x, i) => x < drag[i]));
  const lift = flight({ wind: 0, drag: 0 }).exhibit.frames.map(energy);
  lift.forEach(x => near(x, lift[0]));
  assert.ok(metric(flight({ wind: 5, lift: 0 }), 0) > metric(flight({ wind: -5, lift: 0 }), 0));
});

const optics = sample("slit-optics");
test("光学 ／ 中央極大、鏡映、欠級、2波長の強度の重み付き和", () => {
  const r = optics();
  const { samples } = r.exhibit;
  near(samples[400].intensity, 1);
  for (const [k, f] of samples.entries()) {
    near(f.intensity, 0.65 * f.a + 0.35 * f.b);
    near(f.intensity, samples[800 - k].intensity);
    assert.ok(f.intensity >= 0 && f.intensity <= 1 + 1e-12);
  }
  const lines = r.tables[0].rows;
  assert.deepEqual(lines.filter(r => r[6] === "欠級").map(row => row[2]), [4, 4]);
  near(lines[1][3], 4000 * Math.tan(Math.asin(520 / 40000)));
});
test("光学 ／ 二重スリットを独立したcos²干渉項で検算、幅・本数・表示範囲の制約", () => {
  const { samples } = optics({ count: 2, share: 0 }).exhibit;
  for (const { x, intensity } of samples) {
    const beta = Math.PI * 40000 / 520 * x / Math.hypot(4000, x);
    const amplitude = beta === 0 ? 1 : Math.sin(beta / 4) / (beta / 4);
    near(intensity, (amplitude * Math.cos(beta)) ** 2);
  }
  invalid(optics, [{ width: 60 }, { count: 2.1 }, { width: 1, pitch: 1, orders: 5 }]);
});

const electrostatic = sample("electric-field");
test("電場 ／ 単一電荷の逆二乗則と電位、近傍の除外、等電位線上での一致", () => {
  const { cells, lines } = electrostatic({ charges: "0 0 1", grid: 21, rays: 8 }).exhibit;
  assert.equal(cells.filter(c => c.masked).length, 1);
  assert.equal(lines.length, 8);
  for (const f of cells) {
    if (f.masked) continue;
    const r = Math.hypot(f.x, f.y) / 100;
    near(f.V, 8.9875517923 / r);
    near(f.magnitude, 8.9875517923 / (r * r));
    near(f.ex * f.y - f.ey * f.x, 0);
  }
});
test("電場 ／ 双極子の中央電位、場の向きと重ね合わせ、力線の向き、格子制約", () => {
  for (const seeds of ["positive", "negative"]) {
    const { lines, cells } = electrostatic({ seeds }).exhibit;
    const center = cells[(cells.length - 1) / 2];
    near(center.V, 0);
    near(center.ey, 0);
    near(center.ex, 8.9875517923 * 4 / 0.04 ** 2);
    const axis = lines.find(pts => pts.every(([, y]) => Math.abs(y) < 1e-10) && pts.every(([x]) => Math.abs(x) < 4));
    assert.ok(axis);
    for (let j = 1; j < axis.length; j++) assert.ok(axis[j][0] > axis[j - 1][0]);
  }
  invalid(electrostatic, [{ grid: 22 }, { charges: "0 0 0" }, { charges: "1 1 2\n1 1 1" }, { charges: "11 0 1" }]);
});

const arm = sample("robot-arm");
test("ロボット ／ 直角の2解、順運動学による復元、外周の特異点と5次補間", () => {
  for (const branch of ["positive", "negative"]) {
    const r = arm({ l1: 100, l2: 100, path: "100 100\n200 0", duration: 2, branch });
    const frames = r.exhibit.frames;
    near(frames[0].q1, branch === "positive" ? 0 : 90);
    near(frames[0].q2, branch === "positive" ? 90 : -90);
    near(frames[24].x, 150);
    near(frames.at(-1).leverage, 0);
    assert.match(r.text, /特異/);
    for (const f of frames) {
      const a = f.q1 * rad, b = (f.q1 + f.q2) * rad;
      near(f.x, 100 * (Math.cos(a) + Math.cos(b)));
      near(f.y, 100 * (Math.sin(a) + Math.sin(b)));
    }
  }
});
test("ロボット ／ 境界をまたぐ連続角、経由点間だけが可動域外になる場合も拒否", () => {
  const { frames } = arm({ path: "-300 10\n-300 -10" }).exhibit;
  for (let j = 1; j < frames.length; j++) assert.ok(Math.abs(frames[j].q1 - frames[j - 1].q1) < 1);
  invalid(arm, [{ path: "300 0\n-300 0" }, { path: "300 60\n-300 60" }, { path: "300 0\n300 0" },
    { path: "44 0\n300 0" }, { path: "300 0\n431 0" }, { path: "1 1\n-1 -1", l1: 2, l2: 2 }]);
});

const track = sample("kalman-track");
test("推定 ／ 完全等速・棄却なしで全記録による重み付き直線回帰がRTS平滑化と一致", () => {
  // 事前分布にある初期速度0、標準偏差1を回帰の正則化項に含める。
  const obs = [[0, 1, -1], [1, 3, 0], [2.5, 5.2, 1.5], [5, 10, 5]];
  const data = obs.map(row => row.join(",")).join("\n");
  const { frames } = track({ data, sigma: 1, uncertainty: 1, process: 0, gate: 0, vx: 0, vy: 0 }).exhibit;
  const sum = fn => obs.reduce((a, r) => a + fn(r), 0);
  const n = obs.length, a = sum(r => r[0]), b = sum(r => r[0] ** 2) + 1;
  const d = n * b - a ** 2;
  for (const f of frames) {
    for (const j of [1, 2]) {
      const c = sum(r => r[j]), e = sum(r => r[0] * r[j]);
      const intercept = (b * c - a * e) / d, slope = (n * e - a * c) / d;
      near(f.smooth[j - 1][0], intercept + slope * f.t);
      near(f.smooth[j - 1][1], slope);
    }
    const variance = (b - 2 * a * f.t + n * f.t * f.t) / d;
    near(f.smoothRadius, Math.sqrt(-2 * Math.log(0.05) * variance));
  }
});
test("推定 ／ 1ステップ予測・補正の手計算と平滑化後の不確かさ", () => {
  const { frames } = track({ data: "0 0 0\n2 8 1", sigma: 1, uncertainty: 1, process: 3, gate: 0, vx: 1, vy: 0 }).exhibit;
  // h = 2 の予測位置分散は 1 + 4 + 8 = 13、位置と速度の共分散は 2 + 6 = 8。
  const f = frames.at(-1);
  near(f.state[0][0], 2 + 6 * 13 / 14);
  near(f.state[0][1], 1 + 6 * 8 / 14);
  near(f.state[1][0], 13 / 14);
  near(f.distance, Math.sqrt(37 / 14));
  near(frames[0].smooth[0][0], 6 / 14);
  near(frames[0].smoothRadius, Math.sqrt(-2 * Math.log(0.05) * 13 / 14));
  assert.deepEqual(f.smooth, f.state);
});
test("推定 ／ 欠測と棄却は予測のみ。時刻や片方だけの欠測を検証", () => {
  const r = track();
  assert.equal(metric(r, 1), 1);
  assert.equal(metric(r, 2), 1);
  const { frames } = r.exhibit;
  for (const [i, f] of frames.entries()) {
    assert.ok(f.smoothRadius <= f.radius + 1e-10);
    if (!["欠測", "棄却"].includes(f.status)) continue;
    for (let k = 0; k < 2; k++) {
      const [p, u] = frames[i - 1].state[k];
      near(f.state[k][0], p + (f.t - frames[i - 1].t) * u);
      near(f.state[k][1], u);
    }
  }
  invalid(track, ["0 1 2", "0 - -\n1 2 3", "0 0 0\n1 0 -", "0 0 0\n0 0 0", "0 0 0\n121 1 1"].map(data => ({ data })));
});
