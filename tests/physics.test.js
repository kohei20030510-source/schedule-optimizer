"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const project = require("../workshops/project.js");
const tools = require("../tools/physics.js");
const { csv } = require("../export.js");

function sample(id) {
  const tool = tools.find(t => t.id === id);
  return overrides => tool.run(Object.freeze({ ...tool.example, ...overrides }));
}

function near(x, y, tolerance = 1e-8) {
  assert.ok(Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(y)), x + " ≈ " + y);
}

const metric = (r, i) => parseFloat(r.metrics[i][1]);
function invalid(run, cases) {
  for (const values of cases) assert.throws(() => run(values), Error, JSON.stringify(values));
}

for (const tool of tools) {
  test("工学 ／ " + tool.title + "の初期値・入力検証・保存復元・CSV", () => {
    const t = project.integrated(tool, "engineering");
    const base = Object.fromEntries(tool.fields.map(f => [f.key, t.example[f.key]]));
    const empty = Object.fromEntries(tool.advanced.map(f => [f.key, ""]));
    assert.deepEqual(Object.keys(t.example), t.fields.map(f => f.key));
    const run = sample(tool.id);
    for (const { key, type, min, max } of t.fields) {
      if (Object.hasOwn(base, key)) invalid(run, [{ [key]: "" }]);
      if (type === "number") invalid(run, [{ [key]: min - 1 }, { [key]: max + 1 }, { [key]: "NaN" }]);
      if (type === "select") invalid(run, [{ [key]: "other" }]);
    }
    assert.deepEqual(run({ ...base, ...empty }), tool.run({ ...project.blankValues(t), ...base }));
    const saved = new project.Book(project.frame(t.example, "条件1", 123));
    const restored = project.restore(t, JSON.parse(JSON.stringify(saved.data())));
    const result = project.execute(t, restored.current);
    assert.deepEqual(result, run());
    assert.ok(result.exhibit && result.title && result.note && result.text);
    assert.doesNotMatch(JSON.stringify(result), /NaN|Infinity|undefined|null/);
    for (const table of result.tables) {
      assert.equal(csv(table).trimEnd().split("\n").length, table.rows.length + 1);
      for (const row of table.rows) assert.equal(row.length, table.headers.length);
    }
  });
}

const mesh = sample("elastic-mesh");
test("平面応力 ／ 一様引張の厳密解。ポアソン収縮・全要素応力・エネルギーを検算", () => {
  for (const [nx, ny, nu] of [[2, 2, 0.1], [7, 5, -0.3], [24, 14, 0.33]]) {
    const r = mesh({ fx: 4000, fy: 0, hole: 0, support: "roller", nx, ny, nu });
    const stress = 4000 / (80 * 4), strain = stress / 70000;
    near(metric(r, 2), 4000 * (160 * strain) / 2);
    assert.equal(r.exhibit.triangles.length, nx * ny * 2);
    for (const { x, y, ux, uy } of r.exhibit.points) {
      near(ux, x * strain);
      near(uy, -nu * y * strain);
    }
    for (const { sx, sy, tau, vm } of r.exhibit.triangles) {
      near(sx, stress);
      near(sy, 0);
      near(tau, 0);
      near(vm, stress);
    }
  }
});

test("平面応力 ／ 開口付き板の合力・モーメント、線形性、無荷重と不正形状", () => {
  for (const load of ["tip", "line"]) {
    const r = mesh({ load });
    const twice = mesh({ fx: 8000, fy: -1500, load });
    near(metric(twice, 0), 2 * metric(r, 0));
    near(metric(twice, 2), 4 * metric(r, 2));
    let x = 0, y = 0, moment = 0;
    for (const [, px, py, , , rx, ry] of r.tables[1].rows) {
      if (rx === "―") continue;
      x += rx;
      y += ry;
      moment += px * ry - py * rx;
    }
    near(x, -4000);
    near(y, 750);
    near(moment, 750 * 160 + (load === "tip" ? 80 : 40) * 4000);
  }
  assert.ok(mesh({ fx: 0, fy: 0 }).metrics.every(([, val]) => parseFloat(val) === 0));
  invalid(mesh, [{ hole: 7 }, { width: 0.1 }, { nx: 6.5 }]);
});

const cavity = sample("cavity-flow");
test("流れ ／ 静止初期条件・質量保存・ふたの向きと速度圧力場の鏡映", () => {
  const n = 17;
  const a = cavity({ grid: n, steps: 501 });
  const b = cavity({ grid: n, steps: 501, direction: "left" });
  assert.ok(a.exhibit.frames[0].magnitude.every(x => x < 1e-12));
  for (const row of a.tables[1].rows) near(row[5], 0, 1e-12);
  assert.equal(a.exhibit.frames.at(-1).step, 501);
  for (const [f, frame] of a.exhibit.frames.entries()) {
    const mirror = b.exhibit.frames[f];
    near(frame.pressure.reduce((v, x) => v + x, 0), 0);
    for (let k = 0; k < n * n; k++) {
      const q = k + n - 1 - 2 * (k % n);
      near(frame.u[k], -mirror.u[q]);
      near(frame.v[k], mirror.v[q]);
      near(frame.pressure[k], mirror.pressure[q]);
    }
  }
});

test("流れ ／ 右向きの上壁近くは右流、中央は逆流。偶数格子では2列を補間", () => {
  const r = cavity();
  const { nx, frames } = r.exhibit;
  const final = frames.at(-1);
  const row = r.tables[0].rows[nx / 2];
  const k = nx * nx / 2 + nx / 2;
  near(row[1], (final.u[k - 1] + final.u[k]) / 2);
  assert.ok(row[1] < -0.1 && row[2] > 0);
  assert.ok(r.tables[0].rows.at(-1)[1] > 0.7);
  const short = cavity({ grid: 16, steps: 100, re: 10 });
  assert.match(short.note, /密度偏差/);
  // 1ステップで隣接セルまでなので、5ステップでは底側11行に運動が届かない。
  const fifth = short.exhibit.frames[1];
  assert.equal(fifth.step, 5);
  assert.ok(fifth.magnitude.slice(0, 16 * 11).every(speed => speed < 1e-12));
  assert.ok(fifth.u.at(-8) > 0);
  invalid(cavity, [{ grid: 20.1 }, { steps: 4001 }]);
});

const thermal = sample("thermal-plate");
test("熱伝導 ／ 全断熱で平均保存と均一化。奇数分割・半径0で中心も初期一様", () => {
  const opts = { left: "-", right: "−", nx: 11, ny: 9, duration: 1e6 };
  const frames = thermal(opts).exhibit.frames;
  const sum = arr => arr.reduce((a, b) => a + b, 0);
  const total = sum(frames[0].temp);
  for (const { temp } of frames) near(sum(temp), total);
  for (const t of frames.at(-1).temp) near(t, total / 99);
  for (const f of thermal({ ...opts, radius: 0 }).exhibit.frames) assert.ok(f.temp.every(x => x === 20));
});

test("熱伝導 ／ 左右を温度固定、上下を断熱した定常解と全セルで一致", () => {
  const r = thermal({ duration: 1e6, left: "100", right: "−20" });
  for (const [, , x, , temp] of r.tables[1].rows) near(temp, 100 - 120 * x / 150);
  invalid(thermal, [{ top: "３度" }, { radius: 0.01 }, { width: 10000 }]);
});

// 固有値や固有ベクトルを使わず、短時間の差分を陽解法と比較する。
test("熱伝導 ／ 4辺16通りの境界を別実装の陽的な時間積分で照合", () => {
  const nx = 5, ny = 4;
  for (let mask = 0; mask < 16; mask++) {
    const edges = [65, 35, 0, -10].map((t, i) => mask & (1 << i) ? String(t) : "-");
    const [left, right, bottom, top] = edges;
    const r = thermal({ left, right, bottom, top, width: 5, height: 4, nx, ny,
      initial: 20, alpha: 1, duration: 0.05, radius: 1.2, hot: 50 });
    let grid = r.exhibit.frames[0].temp;
    const flux = (ambient, cell) => ambient === "-" ? 0 : 2 * (Number(ambient) - cell);
    const count = 1000;
    for (let m = 0; m < count; m++) {
      grid = grid.map((t, k) => {
        const west = k % nx === 0 ? flux(left, t) : grid[k - 1] - t;
        const east = k % nx === nx - 1 ? flux(right, t) : grid[k + 1] - t;
        const south = k < nx ? flux(bottom, t) : grid[k - nx] - t;
        const north = k >= nx * (ny - 1) ? flux(top, t) : grid[k + nx] - t;
        return t + 0.05 * (west + east + south + north) / count;
      });
    }
    const final = r.exhibit.frames.at(-1).temp;
    for (const [k, v] of grid.entries()) assert.ok(Math.abs(v - final[k]) < 0.001);
  }
});


const tune = sample("pid-tuning");
test("PID ／ 端数むだ時間の指数応答、むだ時間なしの離散P制御の漸化式", () => {
  const manual = { kp: 1, ki: 0, kd: 0, tau: 1, target: 1, gain: 1, horizon: 2, load: 0 };
  const d = 0.152;
  const delayed = tune({ ...manual, delay: d });
  for (const [t, y] of delayed.exhibit.points) {
    if (t > 2 * d) break;
    near(y, 1 - Math.exp(-Math.max(t - d, 0)), 1e-12);
  }
  const direct = tune({ ...manual, delay: 0 });
  const ratio = 2 * Math.exp(-2 / 600) - 1;
  for (const [i, [, y]] of direct.exhibit.points.entries()) near(y, (1 - ratio ** i) / 2, 1e-12);
  const edge = tune({ ...manual, delay: 0.2, tau: 0.1, horizon: 0.3 });
  near(edge.exhibit.points.at(-1)[1], 1 - Math.exp(-1));
});

test("PID ／ 目標と外乱、飽和、PI限定、評価式と探索結果を照合", () => {
  const r = tune();
  const [hand, auto] = r.tables[0].rows;
  assert.ok(auto[4] < hand[4]);
  const { points, target } = r.exhibit;
  for (const [i, row] of points.entries()) near(row[7], i < 360 ? 0 : -0.25);
  for (let k = 0; k < 2; k++) {
    let iae = 0, movement = 0, peak = 0;
    for (let i = 0; i < points.length; i++) {
      const row = points[i];
      peak = Math.max(peak, row[1 + k]);
      movement += Math.abs(row[3 + k] - (points[i - 1]?.[3 + k] ?? 0));
      iae += Math.abs(target - row[1 + k]) * (24 / 600) * (i === 0 || i === 600 ? 0.5 : 1);
    }
    const cost = iae / 24 + 0.8 * Math.max(0, peak - 1) + 0.01 * movement * 1.2;
    near(r.tables[0].rows[k][4], cost);
    near(r.tables[0].rows[k][5], iae);
  }
  const saturated = tune({ target: 100, kind: "pi", limit: 0.5 });
  assert.match(saturated.text, /維持できない/);
  assert.equal(metric(saturated, 2), 0);
  for (const [, , , u, v] of saturated.exhibit.points) assert.ok(Math.max(Math.abs(u), Math.abs(v)) <= 0.5);
  invalid(tune, [{ delay: 16 }, { horizon: 3 }, { horizon: 91 }]);
});

const circuit = sample("circuit-lab");
const steady = net => circuit({ net, duration: 1, steps: 100, pulse: 0 });
test("回路 ／ 分圧・電流の符号、電流源とコンデンサで直流解だけが特異な場合", () => {
  const r = steady("V1, in, 0, 6\nR1 in out 100\nR2 out 0 200");
  assert.deepEqual(r.tables[0].rows[2], ["out", 4, 4]);
  const wide = circuit({ net: "Ｖ１　ｏｕｔ　０　３", observe: "ｏｕｔ", pulse: 0 });
  near(metric(wide, 0), 3);
  for (const s of r.exhibit.samples) {
    near(s.currents[0], -0.02);
    near(s.currents[1], 0.02);
    near(s.currents[2], 0.02);
  }
  const ramp = steady("I1 0 out 0.001\nC1 out 0 1");
  assert.match(ramp.text, /特異/);
  assert.equal(ramp.tables[0].rows[1][2], "―");
  for (const s of ramp.exhibit.samples) {
    near(s.volts[1], s.t);
    near(s.currents[1], 0.001);
  }
});

test("回路 ／ RC充放電・RL電流の後退オイラー解を全時刻で確認、刻みを細かくすると差が縮む", () => {
  const net = "V1 in 0 1\nR1 in out 1000\nC1 out 0 1";
  const rc = circuit({ net, duration: 1, steps: 100, pulse: 0.5 });
  const rl = steady("V1 in 0 1\nR1 in out 10\nL1 out 0 10");
  const decay = i => (1 + 1 / 200) ** (-2 * i);
  for (let i = 1; i <= 100; i++) {
    const y = i <= 50 ? 1 - decay(i) : (1 - decay(50)) * decay(i - 50);
    near(rc.exhibit.samples[i - 1].volts[2], y);
    near(rl.exhibit.samples[i - 1].currents[2], (1 - decay(i)) / 10);
  }
  const refined = circuit({ net, duration: 1, steps: 200, pulse: 0.5 });
  assert.ok(metric(refined, 2) < metric(rc, 2));
  near(rl.tables[1].rows[2][4], 0.1);
  near(rc.tables[0].rows[2][2], 1);
});

test("回路 ／ 逆極性・複数電源の電流収支と入力不備、未接地、特異回路を確認", () => {
  const r = steady("V1 0 in 2\nI1 0 out 2e-3\nR1 in out 1000\nR2 out 0 10");
  near(metric(r, 0), 0);
  near(metric(r, 3), 0);
  const bad = ["", "V1 0 out 2\nv1 out 0 2", "V1 0 out 1\nV2 0 out 2",
    "V1 in 0 1\nR1 a out 50", "V1 in out 1", "I1 out 0 1", "R1 out 0 1",
    "V1 0 out 1\nR1 out 0 -1", "V1 0 out 1\nR1,,out,0,10", "V1 0 0 2", "X1 out 0 2"];
  invalid(circuit, [...bad.map(net => ({ net })), { steps: 40.1 }, { pulse: 12 }, { observe: "0" }]);
});
