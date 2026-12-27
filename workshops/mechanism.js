(function () {
  "use strict";
  // 平行投影と深度バッファを用いた小さなソフトウェアレンダラー。
  // 表示中の寸法に合わせた実座標を使い、クランクとロッドは各ピンを中心に回転させる。
  function renderer(canvas, config) {
    const { width, height } = canvas, context = canvas.getContext("2d");
    const raster = context.createImageData(width, height);
    const pixels = raster.data, depth = new Float32Array(width * height);
    const { radius: r, inner, outer, offset: e } = config;
    const gauge = Math.min(r, inner / 1.3);
    const left = -1.6 * r, right = outer + 1.25 * r;
    const top = Math.max(1.6 * r, e + r), bottom = Math.min(-1.6 * r, e - r);
    const scale = Math.min(width / (right - left), height / (top - bottom)) * 0.9;
    let c, s, u, v;
    function project(x, y, z) {
      x -= (left + right) / 2;
      y -= (top + bottom) / 2;
      const z1 = z * c - x * s;
      return [width / 2 + scale * (x * c + z * s), height / 2 - scale * (y * u - z1 * v), scale * (z1 * u + y * v)];
    }
    function triangle(p, q, t, color) {
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
      const ax = t[0] - p[0], ay = t[1] - p[1], az = t[2] - p[2];
      const nx = dy * az - dz * ay, ny = dz * ax - dx * az, nz = dx * ay - dy * ax;
      if (Math.abs(nz) < 1e-8) return;
      const l = (-0.33 * nx - 0.64 * ny + 0.69 * nz) * Math.sign(nz) / Math.hypot(nx, ny, nz);
      const light = 0.58 + 0.55 * Math.max(0, l);
      const gloss = 80 * Math.max(0, l) ** 10;
      const red = color[0] * light + gloss, green = color[1] * light + gloss, blue = color[2] * light + gloss;
      const x0 = Math.max(0, Math.ceil(Math.min(p[0], q[0], t[0]))), x1 = Math.min(width - 1, Math.floor(Math.max(p[0], q[0], t[0])));
      const y0 = Math.max(0, Math.ceil(Math.min(p[1], q[1], t[1]))), y1 = Math.min(height - 1, Math.floor(Math.max(p[1], q[1], t[1])));
      for (let y = y0; y <= y1; y++) {
        const a = (y - p[1]) * ax, b = (y - p[1]) * dx;
        let i = y * width + x0;
        for (let x = x0; x <= x1; x++, i++) {
          const h = ((x - p[0]) * ay - a) / nz;
          if (h < -1e-9 || h > 1.00000001) continue;
          const k = (b - (x - p[0]) * dy) / nz;
          if (k < -1e-9 || h + k > 1.00000001) continue;
          const z = p[2] + h * dz + k * az;
          if (depth[i] >= z) continue;
          depth[i] = z;
          pixels[4 * i] = red; pixels[4 * i + 1] = green; pixels[4 * i + 2] = blue; pixels[4 * i + 3] = 255;
        }
      }
    }
    function solid(outline, back, front, color) {
      const lo = outline.map(([x, y]) => project(x, y, back));
      const hi = outline.map(([x, y]) => project(x, y, front));
      for (let i = 0; i < hi.length; i++) {
        const j = (i + 1) % hi.length;
        triangle(lo[i], hi[i], hi[j], color);
        triangle(lo[i], lo[j], hi[j], color);
        if (i > 0 && j) {
          triangle(hi[0], hi[i], hi[j], color);
          triangle(lo[0], lo[i], lo[j], color);
        }
      }
    }
    function block(x, y, w, h, z, d, color) {
      solid([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], z, z + d, color);
    }
    function disc(x, y, rad, z, d, color, n = 36) {
      solid(Array.from({ length: n }, (_, k) => {
        const angle = k / n * Math.PI * 2;
        return [x + Math.cos(angle) * rad, y + Math.sin(angle) * rad];
      }), z, z + d, color);
    }
    function bar(x, y, a, b, rad, z, d, color) {
      const ratio = rad / Math.hypot(a - x, b - y);
      const dx = (y - b) * ratio, dy = (a - x) * ratio;
      solid([[x - dx, y - dy], [a - dx, b - dy], [a + dx, b + dy], [x + dx, y + dy]], z, z + d, color);
    }
    const teal = [24, 130, 115], dark = [38, 67, 73], alloy = [168, 193, 198], silver = [217, 229, 229];
    const gold = [237, 164, 62], bronze = [181, 100, 29], blue = [64, 103, 172];
    return ({ a, b, x }, yaw, tilt) => {
      c = Math.cos(yaw); s = Math.sin(yaw); u = Math.cos(tilt); v = Math.sin(tilt);
      pixels.fill(0); depth.fill(-Infinity);
      const g = gauge, span = outer - inner + 1.55 * g;
      for (const direction of [-1, 1]) {
        block(inner - 0.76 * g, e + (direction === 1 ? .46 : -.61) * g, span, .15 * g, -.39 * g, .76 * g, alloy);
        block(inner - 0.76 * g, e + (direction === 1 ? .46 : -.51) * g, span, .05 * g, .36 * g, .04 * g, dark);
      }
      disc(0, 0, 1.21 * r, -.75 * g, .2 * g, dark, 72);
      disc(0, 0, 1.15 * r, -.55 * g, .08 * g, teal, 72);
      disc(0, 0, .8 * r, -.47 * g, .04 * g, [35, 102, 97]);
      bar(0, 0, a, b, .205 * g, -.42 * g, .22 * g, teal);
      disc(0, 0, .32 * g, -.44 * g, .38 * g, alloy);
      disc(0, 0, .2 * g, -.06 * g, .09 * g, dark, 6);
      block(x - .61 * g, e - .45 * g, 1.22 * g, .9 * g, -.32 * g, .68 * g, blue);
      for (const side of [-.51, .41]) block(x + side * g, e - .44 * g, .1 * g, .88 * g, .36 * g, .045 * g, silver);
      bar(a, b, x, e, .145 * g, .41 * g, .21 * g, gold);
      bar(a, b, x, e, .063 * g, .62 * g, .02 * g, bronze);
      for (const [px, py] of [[a, b], [x, e]]) {
        disc(px, py, .19 * g, -.48 * g, .91 * g, alloy);
        disc(px, py, .265 * g, .4 * g, .29 * g, gold);
        disc(px, py, .18 * g, .69 * g, .055 * g, dark);
        disc(px, py, .13 * g, .745 * g, .07 * g, silver, 6);
        disc(px, py, .061 * g, .815 * g, .015 * g, dark, 6);
      }
      context.putImageData(raster, 0, 0);
    };
  }

  window.manabi.mechanismView = function (id, config, { el, btn, save }) {
    const panel = el("section", "crank-view");
    const scene = el("canvas", "crank-scene");
    scene.width = 960;
    scene.height = 450;
    scene.setAttribute("aria-label", "回転軸、連接棒とスライダ。ドラッグで視点を回転");
    const render = renderer(scene, config);
    const graph = el("canvas");
    graph.width = 880;
    graph.height = 246;
    const ctx = graph.getContext("2d");
    let yaw = -.27, pitch = .43, angle = config.start, frame, previous;
    const timer = el("select");
    timer.setAttribute("aria-label", "観察用の1回転の時間");
    for (const sec of [2, 4, 8, 16]) timer.add(new Option("1回転 " + sec + "秒", sec));
    timer.value = "4";
    const metric = el("select");
    metric.setAttribute("aria-label", "運動曲線の表示量");
    for (const [key, name] of [["x", "位置（mm）"], ["velocity", "速度（m/s）"], ["acceleration", "加速度（m/s²）"]]) metric.add(new Option(name, key));
    const slider = el("input");
    slider.type = "range"; slider.min = "0"; slider.max = "360"; slider.step = "0.1";
    slider.setAttribute("aria-label", "クランク角（度）");
    const readout = el("div", "crank-readout");
    const labels = ["回転角（°）", "位置（mm）", "速度（m/s）", "加速度（m/s²）"];
    const numbers = labels.map(label => {
      const item = el("div", "", label);
      const number = el("strong"); item.append(number); readout.append(item);
      return number;
    });
    function drawGraph(state) {
      const key = metric.value;
      const values = config.points.map(p => p[key]);
      const low = Math.min(...values), high = Math.max(...values);
      const y = t => 200 - 165 * (t - low) / (high - low);
      const x = t => 118 + t * 2;
      ctx.clearRect(0, 0, 880, 246);
      ctx.font = "20px sans-serif"; ctx.fillStyle = "#46615c"; ctx.textAlign = "right";
      for (const t of [low, (low + high) / 2, high]) {
        ctx.fillText(String(Number(t.toPrecision(4))), 103, y(t) + 6);
        ctx.fillStyle = "#dce6e4"; ctx.fillRect(118, y(t), 720, 1.5); ctx.fillStyle = "#46615c";
      }
      ctx.textAlign = "center";
      for (let t = 0; t <= 360; t += 90) ctx.fillText(t + "°", x(t), 233);
      ctx.beginPath();
      config.points.forEach((p, i) => ctx.lineTo(x(p.angle), y(values[i])));
      ctx.strokeStyle = "#157967"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#ce661e"; ctx.fillRect(x(angle) - 1, 27, 2, 174);
      ctx.beginPath(); ctx.arc(x(angle), y(state[key]), 7, 0, Math.PI * 2); ctx.fill();
    }
    function draw() {
      const state = window.manabi.crankState(config, angle);
      render(state, yaw, pitch);
      drawGraph(state);
      slider.value = angle;
      [angle, state.x, state.velocity, state.acceleration].forEach((t, i) => { numbers[i].textContent = String(Number(t.toFixed(3))); });
    }
    function pause() {
      cancelAnimationFrame(frame);
      frame = null; previous = null;
      toggle.textContent = "再生";
    }
    function move(t) {
      pause();
      angle = t;
      draw();
    }
    function tick(stamp) {
      if (!panel.isConnected || document.hidden) return pause();
      if (previous == null || stamp - previous >= 32) {
        if (previous != null) angle = (angle + (stamp - previous) * .36 / Number(timer.value)) % 360;
        draw();
        previous = stamp;
      }
      frame = requestAnimationFrame(tick);
    }
    const toggle = btn("再生", "btn", () => {
      if (frame) return pause();
      toggle.textContent = "一時停止";
      frame = requestAnimationFrame(tick);
    });
    function preset(a, b) { yaw = a; pitch = b; draw(); }
    const controls = el("div", "crank-actions screen");
    controls.append(toggle, timer, btn("内側死点", "btn", () => move((config.dead[1] + 360) % 360)),
      btn("外側死点", "btn", () => move((config.dead[0] + 360) % 360)));
    slider.oninput = () => move(Number(slider.value));
    metric.onchange = draw;
    let drag;
    scene.onpointerdown = e => {
      scene.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw, pitch };
    };
    scene.onlostpointercapture = () => { drag = null; };
    scene.onpointermove = e => {
      if (!drag) return;
      const clamp = v => Math.max(-1.24, Math.min(1.24, v));
      preset(clamp(drag.yaw + (e.clientX - drag.x) / 160), clamp(drag.pitch - (e.clientY - drag.y) / 160));
    };
    graph.onclick = e => {
      const box = graph.getBoundingClientRect();
      move(Math.max(0, Math.min(360, ((e.clientX - box.left) * graph.width / box.width - 118) / 2)));
    };
    const views = el("div", "crank-actions screen");
    views.append(btn("正面", "btn", () => preset(0, 0)), btn("斜め", "btn", () => preset(-.27, .43)),
      btn("図をPNG保存", "btn", () => scene.toBlob(blob => { if (blob) save("crank.png", blob, "image/png"); })), metric);
    panel.append(scene, controls, slider, readout, views, graph,
      el("p", "hint", "図をドラッグして視点を回転。再生時間は観察用です。速度と加速度は設定した毎分回転数で求め、部材の太さは模式的に表示しています。"));
    draw();
    return panel;
  };
})();
