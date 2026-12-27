(function () {
  "use strict";
  const { abs, hypot, PI, cos, sin, max, min } = Math;
  const ns = "http://www.w3.org/2000/svg";
  const ink = "#193a47", muted = "#526b73", green = "#00776e", gold = "#c45d19", blue = "#355fa4", red = "#b53b4c";
  const pale = "#f4f8fa", grid = "#d7e4e7";
  const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const fmt = (x, n = 5) => String(Number(x.toPrecision(n)));
  const clip = (x, a, b) => min(b, max(a, x));
  const point = (x, y) => x.toFixed(2) + "," + y.toFixed(2);
  function draw(svg, kind, attrs) {
    const child = document.createElementNS(ns, kind);
    for (const [key, v] of Object.entries(attrs)) child.setAttribute(key, v);
    if (svg) svg.append(child);
    return child;
  }
  function text(svg, x, y, value, align = "middle", size = 16, fill = ink, bold = false) {
    const label = draw(svg, "text", { x, y, "font-size": size, fill, "font-weight": bold ? 650 : 400, "text-anchor": align });
    label.textContent = value;
    return label;
  }
  function line(svg, x1, y1, x2, y2, stroke, width = 1.5, dash = "none") {
    draw(svg, "line", { x1, y1, x2, y2, stroke, "stroke-width": width, "stroke-dasharray": dash });
  }
  function dot(svg, cx, cy, r, fill, stroke = "#ffffff", width = 1.6) {
    return draw(svg, "circle", { cx, cy, r, fill, stroke, "stroke-width": width });
  }
  function rect(svg, x, y, width, height, fill, rx = 0) {
    return draw(svg, "rect", { x, y, width, height, rx, fill });
  }
  function path(svg, d, stroke, width = 2, dash = "none") {
    if (d) return draw(svg, "path", { d, stroke, "stroke-width": width, "stroke-dasharray": dash });
  }
  const route = pts => pts.length ? "M" + pts.map(p => point(...p)).join("L") : "";
  function arrow(svg, x, y, u, v, stroke, width = 2) {
    const length = hypot(u, v);
    if (length < 0.001) return;
    const h = min(9, length * 0.4) / length;
    line(svg, x, y, x + u, y + v, stroke, width);
    path(svg, route([[-u + v / 2, -v - u / 2], [0, 0], [-u - v / 2, -v + u / 2]]
      .map(([a, b]) => [x + u + a * h, y + v + b * h])), stroke, width);
  }
  function panel(title, detail, height) {
    const svg = draw(null, "svg", { viewBox: "0 0 720 " + height, role: "img", "aria-label": title + " " + detail,
      "font-family": "sans-serif", "stroke-linejoin": "round", "stroke-linecap": "round", fill: "none", stroke: "none" });
    rect(svg, 0, 0, 720, height, "#fff");
    text(svg, 20, 33, title, "start", 21, ink, true);
    text(svg, 700, 33, detail, "end", 16, muted);
    return svg;
  }
  function tap(svg, x, y, width, height, action) {
    const target = rect(svg, x, y, width, height, "transparent");
    target.setAttribute("data-pick", "true");
    target.onclick = event => {
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      action(p.x, p.y);
    };
  }
  function nearest(items, value, key) {
    let lo = 0, hi = items.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (items[mid][key] < value) lo = mid;
      else hi = mid;
    }
    return abs(items[lo][key] - value) <= abs(items[hi][key] - value) ? lo : hi;
  }
  function key(svg, x, y, color, label, dash = "none") {
    line(svg, x, y - 5, x + 28, y - 5, color, 3, dash);
    text(svg, x + 36, y, label, "start", 16, color, true);
  }

  function controls(id, api) {
    const { el, btn } = api;
    const box = el("section", "dyn-card");
    const bar = el("div", "dyn-options screen"), timeline = el("div", "dyn-timeline screen");
    const canvas = el("div", "dyn-canvas"), details = el("div", "dyn-details");
    const footer = el("div", "dyn-footer screen"), help = el("p", "hint screen");
    const checkbox = (label, cls) => {
      const field = el("label", cls + " screen"), input = el("input");
      input.type = "checkbox";
      field.append(input, label);
      return [field, input];
    };
    const [zoom, magnify] = checkbox("図を拡大して横にスクロール", "dyn-zoom");
    magnify.onchange = () => canvas.classList.toggle("dyn-wide", magnify.checked);
    const [print] = checkbox("印刷に表を含める", "dyn-print");
    footer.append(print, btn("図をSVG保存", "btn", () => {
      const xml = new XMLSerializer().serializeToString(canvas.firstElementChild);
      api.save(id + ".svg", xml, "image/svg+xml;charset=utf-8");
    }));
    box.append(bar, timeline, zoom, canvas, details, help, footer);
    function menu(label, options, change, parent = bar) {
      const field = el("label", "dyn-menu");
      const input = el("select");
      input.setAttribute("aria-label", label);
      for (const [value, caption] of options) input.add(new Option(caption, value));
      input.onchange = () => change(input.value);
      field.append(label, input);
      parent.append(field);
      return input;
    }
    function slider(label, start, end, change, parent = bar) {
      const field = el("label", "dyn-slide"), input = el("input"), output = el("output");
      input.type = "range";
      input.min = start;
      input.max = end;
      input.setAttribute("aria-label", label);
      input.oninput = () => change(Number(input.value));
      field.append(label, input, output);
      parent.append(field);
      return (value, caption = value) => {
        input.value = value;
        input.setAttribute("aria-valuetext", caption);
        output.textContent = caption;
      };
    }
    function show(svg, values) {
      canvas.replaceChildren(svg);
      details.replaceChildren(...values.map(([label, val]) => {
        const part = el("div");
        part.append(el("span", "", label), el("strong", "", String(val)));
        return part;
      }));
    }
    function motion(getFrames, render, start, hint) {
      help.textContent = "再生ボタンや時刻のつまみで動かせます。グラフを押すとその時刻に移ります。" + hint;
      let rate = 1, current = start, handle = 0;
      const button = btn("再生", "btn dyn-play", toggle);
      timeline.append(button);
      const slide = slider("時刻", 0, getFrames().length - 1, seek, timeline);
      menu("速さ", [["1", "等速"], ["0.5", "0.5倍"], ["0.25", "0.25倍"], ["0.1", "0.1倍"], ["2", "2倍"], ["4", "4倍"]], v => {
        rate = Number(v);
        if (handle) { stop(); toggle(); }
      }, timeline);
      function update(i) {
        current = i;
        const frames = getFrames();
        slide(i, fmt(frames[i].t) + " 秒");
        render(frames, i, seek);
      }
      function stop() {
        cancelAnimationFrame(handle);
        handle = 0;
        button.textContent = "再生";
      }
      function seek(i) {
        stop();
        update(i);
      }
      function toggle() {
        if (handle) return stop();
        const frames = getFrames(), last = frames.length - 1;
        if (current === last) update(0);
        const from = frames[current].t, origin = performance.now();
        button.textContent = "停止";
        function tick(now) {
          if (!box.isConnected || document.hidden) return stop();
          const t = from + max(0, now - origin) * rate / 1000;
          const i = nearest(frames, t, "t");
          if (i !== current) update(i);
          if (t >= frames[last].t) return stop();
          handle = requestAnimationFrame(tick);
        }
        handle = requestAnimationFrame(tick);
      }
      update(start);
      return (index = current) => seek(index);
    }
    return { box, menu, slider, show, motion, help };
  }

  // 複数の時系列を同じ軸で表示する。下の透明な選択領域から最寄りの標本を探す。
  function history(svg, frames, i, series, label, seek, top = 390) {
    const left = 110, right = 680, bottom = top + 140;
    const first = frames[0].t, end = frames.at(-1).t;
    const data = series.map(s => frames.map(s.read)).flat();
    let lo = min(...data), hi = max(...data);
    const margin = hi - lo < 1e-10 * max(1, abs(hi)) ? (abs(hi) || 1) * 0.1 : (hi - lo) * 0.1;
    lo = lo >= 0 && hi > 0 ? max(0, lo - margin) : lo - margin;
    hi += margin;
    const x = t => left + (t - first) / (end - first) * (right - left);
    const y = v => bottom - (v - lo) / (hi - lo) * (bottom - top);
    text(svg, 21, top - 20, label, "start", 16, muted, true);
    const relative = first !== 0 && end - first < 0.02 * abs(first);
    for (let j = 0; j <= 4; j++) {
      const t = first + j * (end - first) / 4;
      line(svg, x(t), top, x(t), bottom, grid, 1);
      text(svg, x(t), bottom + 23, fmt(relative ? t - first : t, 4), "middle", 15);
    }
    for (let j = 0; j <= 2; j++) {
      const v = lo + j * (hi - lo) / 2;
      line(svg, left, y(v), right, y(v), grid, 1.3);
      text(svg, left - 9, y(v) + 5, fmt(v, 4), "end", 15);
    }
    if (lo < 0 && hi > 0) line(svg, left, y(0), right, y(0), "#8fa6b0");
    for (const [j, s] of series.entries()) {
      key(svg, 320 + j * 195, top - 20, s.color, s.name, s.dash);
      path(svg, route(frames.map(f => [x(f.t), y(s.read(f))])), s.color, 2.6, s.dash);
    }
    const cursor = x(frames[i].t);
    line(svg, cursor, top, cursor, bottom, ink, 1.7);
    for (const s of series) dot(svg, cursor, y(s.read(frames[i])), 5.2, s.color);
    text(svg, (left + right) / 2, bottom + 46, relative ? first + " 秒からの経過（秒）" : "時刻（秒）", "middle", 15, muted);
    tap(svg, left - 4, top, right - left + 8, bottom + 25 - top, px =>
      seek(nearest(frames, first + (px - left) / (right - left) * (end - first), "t")));
  }
  const curve = (name, read, color = green, dash = "none") => ({ name, read, color, dash });

  function pendulum(v, ui) {
    const { frames, reach } = v, scale = 137 / reach;
    const xy = (x, y) => [245 + x * scale, 196 - y * scale];
    let choice = "gap", trace = "tail";
    ui.menu("グラフ", [["gap", "先端の距離"], ["angle", "棒2の角度"], ["energy", "エネルギー"], ["error", "保存誤差"]], x => { choice = x; refresh(); });
    ui.menu("軌跡", [["tail", "直近の軌跡"], ["all", "開始時から"], ["none", "非表示"]], x => { trace = x; refresh(); });
    const refresh = ui.motion(() => frames, render, 310, "破線が初期角をずらした比較用です。");
    function render(frames, i, seek) {
      const { p, q, gap, t } = frames[i];
      const svg = panel("二重振り子", fmt(t) + " 秒", 594);
      dot(svg, 245, 196, 137, pale, grid);
      line(svg, 245, 59, 245, 333, "#b4c8d0", 1.5, "3 5");
      for (const [name, color, dash] of [["q", gold, "6 5"], ["p", green, "none"]]) {
        const f = frames[i][name];
        const from = trace === "tail" ? max(0, i - 85) : 0;
        if (trace !== "none") {
          const trail = frames.slice(from, i + 1).map(r => xy(r[name].x, r[name].y));
          path(svg, route(trail), color, 2, dash).setAttribute("opacity", 0.58);
        }
        path(svg, route([xy(0, 0), xy(f.x1, f.y1), xy(f.x, f.y)]), color, 4, dash);
        dot(svg, ...xy(f.x1, f.y1), 8, color);
        dot(svg, ...xy(f.x, f.y), 10, color);
      }
      dot(svg, ...xy(0, 0), 6, ink);
      key(svg, 425, 103, green, "基準");
      key(svg, 555, 103, gold, "比較", "6 5");
      text(svg, 425, 157, "先端間の距離", "start", 16, muted);
      text(svg, 425, 196, fmt(gap) + " m", "start", 27, ink, true);
      text(svg, 425, 243, "棒2の角度", "start", 16, muted);
      text(svg, 425, 271, fmt(p.b) + "°", "start", 19, green, true);
      text(svg, 555, 271, fmt(q.b) + "°", "start", 19, gold, true);
      const plots = {
        gap: ["先端間の距離（m）", [curve("距離", f => f.gap)]],
        angle: ["棒2の角度（°）", [curve("基準", f => f.p.b), curve("比較", f => f.q.b, gold, "6 5")]],
        energy: ["基準のエネルギー（J）", [curve("運動", f => f.p.kinetic), curve("位置", f => f.p.potential, blue, "6 5")]],
        error: ["初期値との差（J）", [curve("基準", f => f.p.energy - frames[0].p.energy),
          curve("比較", f => f.q.energy - frames[0].q.energy, gold, "6 5")]],
      };
      const [label, series] = plots[choice];
      history(svg, frames, i, series, label, seek);
      ui.show(svg, [["基準の θ₁", fmt(p.a) + "°"], ["基準の θ₂", fmt(p.b) + "°"], ["運動", fmt(p.kinetic) + " J"],
        ["位置", fmt(p.potential) + " J"], ["合計", fmt(p.energy) + " J"], ["比較の合計", fmt(q.energy) + " J"]]);
    }
  }

  function springs(v, ui) {
    const { m, k, frames, modes } = v;
    let mode = -1, mass = 0, visible = frames;
    const choices = modes.map((o, j) => [j, (j + 1) + "次　" + fmt(o.hz, 4) + " Hz"]);
    ui.menu("表示", [[-1, "自由応答"], ...choices], x => {
      mode = Number(x);
      const hz = modes[mode]?.hz;
      visible = hz ? frames.map((_, i) => ({ t: 2 * i / (hz * (frames.length - 1)) })) : frames;
      refresh(0);
    });
    ui.menu("観測点", m.map((_, i) => [i, "質点 " + (i + 1)]), x => { mass = Number(x); refresh(); });
    const largest = max(...frames.flatMap(f => f.x.map(abs))) || 1;
    const refresh = ui.motion(() => visible, render, 60, "各振動モードは2周期分を表示し、形状の最大絶対値を1にそろえます。0 Hzは一定の形状です。ばね図の変位は縮尺を調整しています。");
    function render(frames, i, seek) {
      const modeOnly = mode >= 0, o = modes[mode], current = frames[i];
      const read = (f, j) => modeOnly ? o.shape[j] * cos(o.w * f.t) : f.x[j];
      const values = m.map((_, j) => read(current, j));
      const title = modeOnly ? (mode + 1) + "次モード　" + fmt(o.hz) + " Hz" : "自由振動の重ね合わせ";
      const svg = panel(title, fmt(current.t) + " 秒", 594);
      const spacing = 654 / (m.length + 1), base = j => 33 + spacing * (j + 1);
      const scale = modeOnly ? 1 : largest;
      const x = j => base(j) + (values[j] || 0) / scale * spacing * 0.22;
      rect(svg, 21, 63, 678, 135, pale, 10);
      for (let j = 0; j < k.length; j++) {
        if (!k[j]) continue;
        const a = x(j - 1), b = x(j);
        const pts = list(17, q => [a + (b - a) * q / 16, 120 + (q === 0 || q === 16 ? 0 : q % 2 ? 7 : -7)]);
        path(svg, route(pts), muted, 2);
        if (!j || j === m.length) line(svg, j ? b : a, 87, j ? b : a, 153, ink, 5);
      }
      line(svg, 30, 266, 690, 266, grid);
      const points = values.map((a, j) => [base(j), 266 - 52 * a / scale]);
      path(svg, route(points), green, 2.5);
      for (const [j, a] of values.entries()) {
        const color = j === mass ? gold : green;
        line(svg, base(j), 79, base(j), 157, "#96abb1", 1.4, "3 5");
        const w = min(spacing * 0.39, 22 + 20 * Math.sqrt(m[j] / max(...m)));
        rect(svg, x(j) - w / 2, 103, w, 34, color, 5);
        text(svg, x(j), 125, j + 1, "middle", 15, "#fff", true);
        const caption = fmt(a, 3);
        const label = text(svg, base(j), 181, caption, "middle", 14, color, true);
        if (caption.length * 9 > spacing - 3) {
          label.setAttribute("textLength", spacing - 6);
          label.setAttribute("lengthAdjust", "spacingAndGlyphs");
        }
        dot(svg, ...points[j], 5.6, color);
      }
      history(svg, frames, i, [curve("質点 " + (mass + 1), f => read(f, mass), gold)], modeOnly ? "モードの相対変位" : "変位（mm）", seek);
      const selected = modeOnly ? [["振動数", fmt(o.hz) + " Hz"], ["モード形状", fmt(o.shape[mass])],
        ["相対変位", fmt(values[mass])]] : [["変位", fmt(values[mass]) + " mm"], ["最大絶対変位", fmt(max(...frames.map(f => abs(f.x[mass])))) + " mm"]];
      ui.show(svg, [["質点 " + (mass + 1), fmt(m[mass]) + " kg"], ...selected]);
    }
  }

  function plane(svg, points, equal, unit) {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const cx = (min(...xs) + max(...xs)) / 2, cy = (min(...ys) + max(...ys)) / 2;
    let w = (max(...xs) - min(...xs)) * 1.1 || 1;
    let h = (max(...ys) - min(...ys)) * 1.1 || 1;
    if (equal) {
      const scale = max(w / 545, h / 219);
      w = 545 * scale;
      h = 219 * scale;
    }
    const x = a => 389.5 + 545 * (a - cx) / w;
    const y = b => 191.5 - 219 * (b - cy) / h;
    const xy = (a, b) => [x(a), y(b)];
    rect(svg, 117, 82, 545, 219, pale);
    for (let i = 0; i <= 4; i++) {
      const a = cx + (i - 2) * w / 4, b = cy + (i - 2) * h / 4;
      line(svg, x(a), 82, x(a), 301, grid, 1);
      line(svg, 117, y(b), 662, y(b), grid, 1);
      text(svg, x(a), 324, fmt(a, 5), "middle", 15);
      text(svg, 106, y(b) + 5, fmt(b, 5), "end", 15);
    }
    if (abs(cy) < h / 2) line(svg, 117, y(0), 662, y(0), "#879fa5", 1.4);
    if (abs(cx) < w / 2) line(svg, x(0), 82, x(0), 301, "#879fa5", 1.4);
    text(svg, 389, 346, "x（" + unit + "）", "middle", 15, muted);
    text(svg, 18, 63, "y（" + unit + "）", "start", 15, muted);
    return { xy, scale: 545 / w };
  }

  function flight(v, ui) {
    const { frames, reference, wind } = v;
    const bounds = [...frames.map(f => [f.x, f.y]), ...reference];
    let relative = false, equal = false;
    ui.menu("速度", [["ground", "地面に対する速度"], ["air", "空気に対する速度"]], x => { relative = x === "air"; refresh(); });
    ui.menu("軌道の縮尺", [["fit", "縦横別に拡大"], ["equal", "縦横同じ"]], x => { equal = x === "equal"; refresh(); });
    const refresh = ui.motion(() => frames, render, 128, "真空の球が先に着地した場合は着地点に留めます。");
    function render(frames, i, seek) {
      const f = frames[i];
      const svg = panel("ボールの軌道", "風速 " + fmt(wind) + " m/s　" + fmt(f.t) + " 秒", 594);
      key(svg, 244, 63, green, "空気中");
      key(svg, 396, 63, blue, "真空", "6 5");
      text(svg, 689, 63, equal ? "同じ縮尺" : "縦横別の縮尺", "end", 15, muted);
      const { xy } = plane(svg, bounds, equal, "m");
      path(svg, route(reference.map(p => xy(...p))), blue, 2.6, "6 5");
      path(svg, route(frames.map(f => xy(f.x, f.y))), "#9bcec7", 2.4);
      path(svg, route(frames.slice(0, i + 1).map(f => xy(f.x, f.y))), green, 3.5);
      dot(svg, ...xy(f.x0, f.y0), 6.5, blue);
      dot(svg, ...xy(f.x, f.y), 9, green);
      const u = f.u - (relative ? wind : 0);
      history(svg, frames, i, [curve("水平", f => f.u - (relative ? wind : 0)), curve("鉛直", f => f.w, gold, "7 4")],
        relative ? "対気速度（m/s）" : "対地速度（m/s）", seek);
      ui.show(svg, [["x", fmt(f.x) + " m"], ["高さ", fmt(f.y) + " m"], ["水平速度", fmt(u) + " m/s"],
        ["鉛直速度", fmt(f.w) + " m/s"], ["対地速さ", fmt(hypot(f.u, f.w)) + " m/s"], ["対気速さ", fmt(f.relative) + " m/s"]]);
    }
  }

  function arm(v, ui) {
    const { frames, outer, inner } = v;
    const xy = (x, y) => [228 + x * 142 / outer, 195 - y * 142 / outer];
    let rates = false;
    ui.menu("グラフ", [["angles", "関節角度"], ["rates", "関節角速度"]], x => { rates = x === "rates"; refresh(); });
    const refresh = ui.motion(() => frames, render, Math.floor(frames.length / 3), "経路上の点を押しても姿勢を選べます。");
    function render(frames, i, seek) {
      const f = frames[i];
      const svg = panel("2関節の姿勢と経路", fmt(f.t) + " 秒", 594);
      dot(svg, 228, 195, 142, "#eff7f6", "#b2cbc8");
      dot(svg, 228, 195, inner / outer * 142, "#fff", "#b2cbc8");
      arrow(svg, 66, 195, 329, 0, "#a5b7bc", 1.5);
      arrow(svg, 228, 350, 0, -303, "#a5b7bc", 1.5);
      text(svg, 408, 200, "x");
      text(svg, 244, 55, "y");
      path(svg, route(v.path.map(p => xy(...p))), "#7e9da0", 2, "6 4");
      path(svg, route(frames.slice(0, i + 1).map(r => xy(r.x, r.y))), gold, 3);
      for (const p of v.path) dot(svg, ...xy(...p), 4.6, gold);
      const [ex, ey] = xy(f.ex, f.ey), [x, y] = xy(f.x, f.y);
      line(svg, 228, 195, ex, ey, green, 13);
      line(svg, ex, ey, x, y, blue, 10);
      dot(svg, 228, 195, 10, ink);
      dot(svg, ex, ey, 8, "#ffffff", ink, 3);
      dot(svg, x, y, 7, gold);
      key(svg, 455, 92, green, "第1関節");
      key(svg, 455, 136, blue, "第2関節");
      key(svg, 455, 180, gold, "通過した軌跡");
      text(svg, 455, 232, "伸び切り・折り返しの指標", "start", 15, muted);
      text(svg, 455, 261, "|sin θ₂| = " + fmt(f.leverage), "start", 18, ink, true);
      rect(svg, 455, 280, 205, 9, grid, 4);
      rect(svg, 455, 280, 205 * f.leverage, 9, green, 4);
      text(svg, 455, 316, "0 で特異姿勢", "start", 15, muted);
      tap(svg, 72, 46, 312, 300, (x, y) => {
        const distances = frames.map(p => {
          const [a, b] = xy(p.x, p.y);
          return hypot(x - a, y - b);
        });
        seek(distances.indexOf(min(...distances)));
      });
      history(svg, frames, i, [curve("第1関節", f => rates ? f.rate1 : f.q1), curve("第2関節", f => rates ? f.rate2 : f.q2, blue, "6 4")],
        rates ? "角速度（°/s）" : "関節角（°）", seek);
      ui.show(svg, [["手先 x", fmt(f.x) + " mm"], ["手先 y", fmt(f.y) + " mm"], ["θ₁", fmt(f.q1) + "°"], ["θ₂", fmt(f.q2) + "°"],
        ["ω₁", fmt(f.rate1) + " °/s"], ["ω₂", fmt(f.rate2) + " °/s"]]);
    }
  }

  function track(v, ui) {
    const { frames } = v;
    let smooth = false, display = "r", keep = true;
    ui.menu("95%円", [["state", "逐次推定"], ["smooth", "平滑化"]], x => { smooth = x === "smooth"; refresh(); });
    ui.menu("下のグラフ", [["r", "95%半径"], ["x", "位置 x"], ["y", "位置 y"], ["vx", "速度 vx"], ["vy", "速度 vy"]], x => {
      display = x;
      refresh();
    });
    ui.menu("表示範囲", [["all", "棄却点を含む"], ["accepted", "棄却点を除く"]], x => { keep = x === "all"; refresh(); });
    const refresh = ui.motion(() => frames, render, Math.floor(frames.length / 2), "上の図で推定軌跡を押すと最寄りの標本を表示します。");
    function render(frames, i, seek) {
      const f = frames[i], mode = smooth ? "smooth" : "state", radius = smooth ? f.smoothRadius : f.radius;
      const center = f[mode].map(p => p[0]);
      const svg = panel("位置と推定の不確かさ", fmt(f.t) + " 秒　" + f.status, 594);
      key(svg, 127, 63, green, "逐次");
      key(svg, 255, 63, gold, "平滑化", "6 5");
      text(svg, 426, 63, "● 測定", "start", 16, blue);
      if (keep) text(svg, 551, 63, "× 棄却", "start", 16, red);
      const valid = frames.filter(f => f.x !== "-" && (keep || f.status !== "棄却"));
      const points = valid.map(f => [f.x, f.y]);
      for (const frame of frames) {
        points.push(frame.state.map(x => x[0]), frame.smooth.map(x => x[0]));
        const r = smooth ? frame.smoothRadius : frame.radius;
        for (const sign of [-1, 1]) points.push(frame[mode].map(x => x[0] + sign * r));
      }
      const { xy, scale } = plane(svg, points, true, "m");
      const current = xy(...center);
      const circle = dot(svg, ...current, scale * radius, smooth ? gold : green, smooth ? gold : green);
      circle.setAttribute("fill-opacity", 0.13);
      for (const [name, color, dash] of [["state", green, "none"], ["smooth", gold, "6 5"]]) {
        path(svg, route(frames.map(f => xy(f[name][0][0], f[name][1][0]))), color, 2.7, dash);
      }
      for (const obs of valid) {
        const [x, y] = xy(obs.x, obs.y);
        if (obs.status === "棄却") {
          line(svg, x - 5, y - 5, x + 5, y + 5, red, 3);
          line(svg, x - 5, y + 5, x + 5, y - 5, red, 3);
        } else dot(svg, x, y, 4.3, blue);
      }
      dot(svg, ...current, 6.5, smooth ? gold : green);
      tap(svg, 117, 82, 545, 219, (px, py) => {
        const distances = frames.map(frame => {
          const [x, y] = xy(frame[mode][0][0], frame[mode][1][0]);
          return hypot(px - x, py - y);
        });
        seek(distances.indexOf(min(...distances)));
      });
      const axis = display.endsWith("x") ? 0 : 1, component = display.startsWith("v") ? 1 : 0;
      const label = component ? "速度 " + display + "（m/s）" : "位置 " + display + "（m）";
      history(svg, frames, i, [curve("逐次", f => display === "r" ? f.radius : f.state[axis][component]),
        curve("平滑化", f => display === "r" ? f.smoothRadius : f.smooth[axis][component], gold, "6 5")],
        display === "r" ? "95%半径（m）" : label, seek);
      ui.show(svg, [["記録", f.status], ["x", fmt(center[0]) + " m"], ["y", fmt(center[1]) + " m"],
        ["95%半径", fmt(radius) + " m"], ["vx", fmt(f[mode][0][1]) + " m/s"], ["vy", fmt(f[mode][1][1]) + " m/s"],
        ["標準化距離", f.distance === "―" ? "―" : fmt(f.distance)]]);
    }
  }


  // 波長を帯域ごとのRGBで近似。測色ではなく2波長の位置関係を伝える表示。
  function spectral(lambda) {
    if (lambda < 445) return [(445 - lambda) / 65, 0.08, 1];
    if (lambda < 490) return [0, 0.08 + 0.92 * (lambda - 445) / 45, 1];
    if (lambda < 510) return [0, 1, (510 - lambda) / 20];
    if (lambda < 580) return [(lambda - 510) / 70, 1, 0];
    if (lambda < 645) return [1, (645 - lambda) / 65, 0];
    return [1, 0, 0];
  }
  function optics(v, ui) {
    const { samples, weights, wavelengths } = v;
    const colors = wavelengths.map(spectral);
    let index = 400, exponent = 0.42, log = false;
    ui.menu("明線の表示", [["0.42", "弱い光を強調"], ["1", "強度に比例"]], val => { exponent = Number(val); render(); });
    ui.menu("縦軸", [["lin", "線形"], ["db", "対数（dB）"]], val => { log = val === "db"; render(); });
    const update = ui.slider("位置", 0, samples.length - 1, set);
    ui.help.textContent = "縞やグラフを押して観測位置を選べます。色は波長の目安です。対数表示は中心を0 dBとし、−60 dBで下限を切ります。";
    function set(i) {
      index = i;
      render();
    }
    function render() {
      const f = samples[index];
      update(index, fmt(f.x) + " mm");
      const svg = panel("干渉縞と相対強度", v.count + "本　幅 " + fmt(v.width) + " µm　間隔 " + fmt(v.pitch) + " µm", 495);
      const x = i => 92 + 570 * i / 800;
      const y = a => log ? 214 - 200 * (10 * Math.log10(max(1e-6, a))) / 60 : 414 - 200 * a;
      key(svg, 92, 70, blue, wavelengths[0] + " nm", "5 4");
      key(svg, 293, 70, gold, wavelengths[1] + " nm", "2 4");
      key(svg, 490, 70, ink, "合成");
      rect(svg, 81, 84, 592, 90, "#081526", 7);
      // 連続する同色領域をひとまとめにして保存用SVGのサイズを抑える。
      const bands = new Map();
      samples.forEach(({ a, b }, i) => {
        const rgb = colors[0].map((c, j) => {
          const intensity = c * a * weights[0] + colors[1][j] * b * weights[1];
          return Math.round(255 * max(0, intensity) ** exponent);
        });
        const fill = "rgb(" + rgb.join() + ")";
        bands.set(fill, (bands.get(fill) || "") + "M" + point(x(i) - 0.36, 92) + "h.72v74h-.72z");
      });
      for (const [fill, d] of bands) draw(svg, "path", { d, fill, "shape-rendering": "crispEdges" });
      text(svg, 20, 199, log ? "dB" : "強度", "start", 15);
      for (let i = 0; i <= 4; i++) {
        const y0 = 414 - 50 * i, x0 = x(i * 200);
        line(svg, 92, y0, 662, y0, grid);
        line(svg, x0, 214, x0, 414, grid);
        text(svg, 80, y0 + 5, log ? -60 + 15 * i : i / 4, "end", 15);
        text(svg, x0, 438, fmt(samples[i * 200].x, 4), "middle", 15);
      }
      text(svg, 377, 470, "スクリーン上の位置（mm）");
      const layers = [[s => s.a * weights[0], blue, "5 4"], [s => s.b * weights[1], gold, "2 4"], [s => s.intensity, ink, "none"]];
      for (const [read, color, dash] of layers) path(svg, route(samples.map((s, i) => [x(i), y(read(s))])), color, 2.1, dash);
      const cursor = x(index);
      path(svg, route([[cursor - 6, 181], [cursor, 174], [cursor + 6, 181]]), red, 3);
      line(svg, cursor, 192, cursor, 414, red, 1.6, "5 4");
      dot(svg, cursor, y(f.intensity), 5.4, red);
      tap(svg, 87, 82, 582, 337, px => set(clip(Math.round((px - 92) * 800 / 570), 0, 800)));
      ui.show(svg, [["角度", fmt(f.angle) + "°"], ["光源1の寄与", fmt(f.a * weights[0])],
        ["光源2の寄与", fmt(f.b * weights[1])], ["合成強度", fmt(f.intensity)]]);
    }
    render();
  }

  function field(v, ui) {
    const { cells, grid: n, span, charges, lines } = v;
    const samples = cells.filter(c => !c.masked);
    const valid = name => samples.map(c => abs(c[name])).sort((a, b) => a - b);
    const positive = [[233, 243, 249], [81, 172, 180], [0, 103, 103], [22, 44, 85]];
    const bipolar = [[30, 72, 143], [93, 165, 220], [244, 246, 238], [238, 152, 92], [170, 38, 71]];
    function colorScale(name) {
      const sorted = valid(name);
      const base = sorted[sorted.length >> 1] || sorted.at(-1) || 1;
      const limit = Math.asinh(sorted.at(-1) / base) || 1;
      const signed = name === "V", palette = signed ? bipolar : positive;
      const colors = list(121, i => {
        const t = i * (palette.length - 1) / 120, lo = min(Math.floor(t), palette.length - 2);
        const values = palette[lo].map((c, j) => Math.round(c + (palette[lo + 1][j] - c) * (t - lo)));
        return "rgb(" + values.join() + ")";
      });
      function fill(cell) {
        if (cell.masked) return "#a4b4bc";
        const ratio = Math.asinh(cell[name] / base) / limit;
        return colors[Math.round(signed ? (ratio + 1) * 60 : ratio * 120)];
      }
      return { colors, fill, tick: t => base * Math.sinh((signed ? t * 2 - 1 : t) * limit) };
    }
    const scales = { V: colorScale("V"), magnitude: colorScale("magnitude") };
    const dx = 440 / n, x = a => 293 + a / v.dx * dx, y = b => 274 - b / v.dx * dx;
    const xy = (a, b) => [x(a), y(b)];
    let col = n >> 1, row = n >> 1, name = "V", overlay = lines.length ? "lines" : "arrows";
    ui.menu("背景", [["V", "電位"], ["magnitude", "電場の大きさ"]], key => { name = key; render(); });
    ui.menu("重ねる図", [[overlay, lines.length ? "電気力線" : "電場の向き"], ...(lines.length ? [["arrows", "電場の向き"]] : []),
      ["none", "背景だけ"]], val => { overlay = val; render(); });
    const setCol = ui.slider("列", 1, n, i => { col = i - 1; render(); });
    const setRow = ui.slider("行", 1, n, i => { row = i - 1; render(); });
    ui.help.textContent = "図を押して格子点を選べます。背景は小さい値も見えるように逆双曲線正弦で色分けします。電場の矢印は向きだけを表します。";
    const backgrounds = new Map();
    function background() {
      const id = name + overlay;
      if (backgrounds.has(id)) return backgrounds.get(id);
      const scale = scales[name];
      const svg = panel(name === "V" ? "電位の分布" : "電場の大きさ", "格子間隔 " + fmt(v.dx, 4) + " cm", 554);
      const paths = new Map();
      for (const f of cells) {
        const fill = scale.fill(f);
        const size = dx.toFixed(3);
        paths.set(fill, (paths.get(fill) || "") + "M" + point(x(f.x) - dx / 2, y(f.y) - dx / 2) +
          "h" + size + "v" + size + "h-" + size + "z");
      }
      for (const [fill, d] of paths) draw(svg, "path", { d, fill, "shape-rendering": "crispEdges" });
      line(svg, x(-span), y(0), x(span), y(0), "#677f88", 1, "3 6");
      line(svg, x(0), y(-span), x(0), y(span), "#677f88", 1, "3 6");
      for (const a of [-span, 0, span]) {
        text(svg, x(a), 515, fmt(a, 4));
        text(svg, 64, y(a) + 5, fmt(a, 4), "end", 15);
      }
      text(svg, 293, 542, "x（cm）");
      text(svg, 33, 244, "y（cm）", "middle", 14);
      if (overlay === "lines") {
        const tracks = lines.map(pts => route(pts.map(p => xy(...p)))).join("");
        path(svg, tracks, "#ffffff", 3.6);
        path(svg, tracks, ink, 1.55);
        for (const pts of lines) {
          if (pts.length < 8) continue;
          const k = pts.length >> 1;
          const [a, b] = xy(...pts[k - 1]), [c, d] = xy(...pts[k + 2]);
          arrow(svg, a, b, c - a, d - b, ink, 2.2);
        }
      } else if (overlay === "arrows") {
        const stride = Math.ceil(n / 13);
        for (let a = 0; a < n; a += stride) for (let b = 0; b < n; b += stride) {
          const f = cells[a + b * n];
          if (!f.magnitude) continue;
          const length = dx * stride * 0.55;
          const u = f.ex / f.magnitude * length, w = -f.ey / f.magnitude * length;
          for (const [color, width] of [["white", 4], [ink, 1.9]]) arrow(svg, x(f.x) - u / 2, y(f.y) - w / 2, u, w, color, width);
        }
      }
      for (const [a, b, q] of charges) {
        dot(svg, x(a), y(b), 10.5, q > 0 ? red : blue, "#fff", 2.2);
        text(svg, x(a), y(b) + 5, q > 0 ? "+" : "−", "middle", 17, "#fff", true);
      }
      text(svg, 558, 90, name === "V" ? "電位 V" : "電場 V/m", "start", 16, muted, true);
      scale.colors.forEach((fill, i) => rect(svg, 560, 112 + (120 - i) * 2.5, 22, 3.1, fill));
      for (let i = 0; i <= 6; i++) {
        const py = 414 - i * 50;
        line(svg, 582, py, 588, py, muted);
        text(svg, 592, py + 5, fmt(scale.tick(i / 6), 4), "start", 14.5);
      }
      text(svg, 558, 456, "＋　正電荷", "start", 16, red, true);
      text(svg, 558, 485, "−　 負電荷", "start", 16, blue, true);
      text(svg, 558, 514, "灰色は除外", "start", 15, muted);
      backgrounds.set(id, svg);
      return svg;
    }
    function render() {
      const f = cells[col + row * n], svg = background().cloneNode(true);
      setCol(col + 1);
      setRow(row + 1);
      dot(svg, x(f.x), y(f.y), 8, "none", "#fff", 5);
      dot(svg, x(f.x), y(f.y), 8, "none", ink, 2);
      tap(svg, 73, 54, 440, 440, (a, b) => {
        col = clip(Math.floor((a - 73) / dx), 0, n - 1);
        row = clip(Math.floor((494 - b) / dx), 0, n - 1);
        render();
      });
      const info = [["x", fmt(f.x) + " cm"], ["y", fmt(f.y) + " cm"]];
      if (f.masked) info.push(["電荷の近傍", "除外"]);
      else info.push(["電位", fmt(f.V) + " V"], ["電場", fmt(f.magnitude) + " V/m"],
        ["Ex", fmt(f.ex) + " V/m"], ["Ey", fmt(f.ey) + " V/m"]);
      ui.show(svg, info);
    }
    render();
  }

  const views = { "double-pendulum": pendulum, "spring-modes": springs, "ball-flight": flight, "slit-optics": optics,
    "electric-field": field, "robot-arm": arm, "kalman-track": track };
  window.manabi.dynamicsView = (id, data, api) => {
    const ui = controls(id, api);
    views[id](data, ui);
    return ui.box;
  };
})();
