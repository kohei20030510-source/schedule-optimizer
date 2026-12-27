"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const mechanism = require("../tools/mechanism.js");
const [crank] = mechanism;
const run = params => crank.run({ ...crank.example, ...params });
const near = (a, b, error = 1e-9) => assert.ok(Math.abs(a - b) <= error, a + " ≠ " + b);

test("オフセットなしのストローク、死点、周期、回転角別の出力", () => {
  const out = run({ offset: "0", step: "1" });
  const { inner, outer, dead } = out.exhibit;
  assert.deepEqual(dead, [0, 180]);
  assert.equal(inner, 75);
  assert.equal(outer, 145);
  assert.equal(out.metrics[0][1], "70 mm");
  assert.equal(out.metrics[1][1], "0.1 s");
  assert.equal(out.tables[1].rows.length, 361);
  near(out.tables[1].rows[90][3], -0.035 * 20 * Math.PI, 1e-7);
});

test("全角度で棒の長さを保ち、正負のオフセットで内外死点の速度は0", () => {
  for (const e of [-74, -20, 0, 33, 74]) {
    const cfg = run({ offset: String(e) }).exhibit;
    for (const { x, a, b } of cfg.points) {
      near(Math.hypot(x - a, e - b), cfg.length);
      assert.ok(x <= cfg.outer + 1e-9 && x >= cfg.inner - 1e-9);
    }
    cfg.dead.forEach((angle, index) => {
      const p = mechanism.state(cfg, angle);
      near(p.velocity, 0);
      near(p.x, index ? cfg.inner : cfg.outer);
    });
  }
});

test("速度と加速度を変位の時間差分で検算し、回転数への比例・二乗則を確認", () => {
  const cfg = run({ offset: "-25" }).exhibit;
  const dt = 0.000005, step = cfg.rpm * 6 * dt;
  for (let theta = 0; theta < 360; theta += 5) {
    const now = mechanism.state(cfg, theta);
    const left = mechanism.state(cfg, theta - step), right = mechanism.state(cfg, theta + step);
    near(now.velocity, (right.x - left.x) / (2 * dt * 1000), 1e-6);
    near(now.acceleration, (right.x + left.x - 2 * now.x) / (dt ** 2 * 1000), 0.0001);
    const faster = mechanism.state({ ...cfg, rpm: cfg.rpm * 2 }, theta);
    near(faster.velocity, now.velocity * 2);
    near(faster.acceleration, now.acceleration * 4);
  }
});

test("機構が全周回らない寸法、無効な回転数・角度・刻みを拒む", () => {
  for (const data of [{ offset: "75" }, { offset: "-75" }, { rpm: "" }, { rpm: "0" }, { start: "361" }, { length: "999" }, { step: "7" }]) {
    assert.throws(() => run(data));
  }
});
