(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, table, value } = node ? require("./common.js") : window.manabi.common;
  const fmt = n => Number(n.toFixed(7));
  const degree = 180 / Math.PI;

  // 回転中心を原点とする。スライダは直線 y=e を通り、クランクピンより右の組立枝をとる。
  function state({ radius: r, length: l, offset: e, rpm }, angle) {
    const theta = angle / degree, speed = rpm * 2 * Math.PI / 60;
    const a = r * Math.cos(theta), b = r * Math.sin(theta), u = e - b;
    const q = Math.sqrt((l - u) * (l + u));
    return {
      angle, a, b, x: a + q, inclination: degree * Math.atan2(u, q),
      velocity: (-b + u * a / q) * speed / 1000,
      acceleration: (-a - u * b / q - a * a * l * l / (q ** 3)) * speed ** 2 / 1000,
    };
  }
  function run(v) {
    const radius = value(v.radius, "クランク半径", 1, 500);
    const length = value(v.length, "連接棒長", 2, 2000);
    const rpm = value(v.rpm, "回転数", 1, 20000);
    const offset = value(v.offset || "0", "オフセット", -500, 500);
    const start = value(v.start || "0", "初期角", 0, 360);
    const step = value(v.step || "15", "出力刻み", 1, 90, true);
    if (360 % step) throw new Error("角度刻みは360の約数にしてください。");
    if (length <= radius + Math.abs(offset)) throw new Error("全周で回転できるように、連接棒を半径とオフセットの絶対値の合計より長くしてください。");
    if (length > radius * 25) throw new Error("図の縮尺のため、連接棒長はクランク半径の25倍以内にしてください。");
    const config = { radius, length, rpm, offset, start };
    const position = d => Math.sqrt((d - offset) * (d + offset));
    const inner = position(length - radius), outer = position(length + radius);
    const dead = [Math.asin(offset / (length + radius)) * degree, 180 + Math.asin(offset / (length - radius)) * degree];
    const points = Array.from({ length: 721 }, (_, i) => state(config, i / 2));
    const peak = prop => Math.max(...points.map(p => Math.abs(p[prop])));
    const initial = state(config, start);
    const result = points.filter((_, i) => i % (step * 2) === 0).map(p => [p.angle, fmt(p.x), fmt(p.x - inner), fmt(p.velocity), fmt(p.acceleration), fmt(p.inclination)]);
    return {
      title: "スライダクランクの運動解析",
      metrics: [["ストローク", fmt(outer - inner) + " mm"], ["1回転", fmt(60 / rpm) + " s"], ["最大速度の目安", fmt(peak("velocity")) + " m/s"]],
      exhibit: { ...config, inner, outer, dead, points },
      tables: [
        table("初期状態と死点", ["位置", "角度（°）", "x（mm）", "速度（m/s）", "加速度（m/s²）"], [initial, ...dead.map(t => state(config, (t + 360) % 360))].map((p, i) =>
          [["初期", "外側死点", "内側死点"][i], fmt(p.angle), fmt(p.x), fmt(p.velocity), fmt(p.acceleration)])),
        table("回転角別の運動", ["角度（°）", "x（mm）", "内側からの変位（mm）", "速度（m/s）", "加速度（m/s²）", "棒の傾き（°）"], result),
      ],
      note: "回転中心を原点、反時計回りを正とします。拘束式を時間で2回微分して速度・加速度を求めています。最大速度は0.5°刻みの標本値です。リンクを剛体とし、摩擦・質量・衝突・応力は扱いません。",
    };
  }
  const item = {
    id: "slider-crank", title: "3Dスライダクランクの運動解析", action: "機構と運動曲線を更新",
    description: "回転を往復運動に変える機構を立体で動かし、死点、変位、速度、加速度を角度ごとに読み取ります。",
    keywords: "機械力学 ピストン 連接棒 3次元 アニメーション オフセット",
    fields: [
      num("radius", "クランク半径（mm）", 1, 500),
      num("length", "連接棒のピン間距離（mm）", 2, 2000),
      num("rpm", "一定回転数（rpm）", 1, 20000),
    ],
    advanced: [
      num("offset", "スライダの中心線の高さ（mm）", -500, 500, { initial: "0", hint: "回転中心を基準とし、上向きが正です。" }),
      num("start", "初期角（°）", 0, 360, { initial: "45" }),
      num("step", "表の角度刻み（°）", 1, 90, { step: 1, initial: "15", hint: "360の約数を指定します。" }),
    ],
    example: { radius: "35", length: "110", rpm: "600", offset: "12", start: "55", step: "15" },
    run,
  };
  if (node) { module.exports = [item]; module.exports.state = state; }
  else { window.manabi.mechanism = [item]; window.manabi.crankState = state; }
})();
