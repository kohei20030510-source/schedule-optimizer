(function () {
  "use strict";
  const ns = "http://www.w3.org/2000/svg";
  const ink = "#173e42", blue = "#245994", teal = "#047866", orange = "#bd4b1b", dim = "#617575";
  const fmt = (x, count = 5) => String(Number(x.toPrecision(count)));
  const clip = (v, min, max) => Math.max(min, Math.min(max, v));
  const range = n => Array.from({ length: n }, (_, i) => i);
  function draw(svg, tag, attrs, text = "") {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    if (svg) svg.append(el);
    return el;
  }
  function line(svg, x1, y1, x2, y2, stroke, width = 1.5, extra = {}) {
    return draw(svg, "line", { x1, y1, x2, y2, stroke, "stroke-width": width, ...extra });
  }
  function text(svg, x, y, content, anchor = "middle", size = 16, fill = ink, weight = 400) {
    return draw(svg, "text", { x, y, "text-anchor": anchor, "font-size": size, fill, "font-weight": weight }, content);
  }
  function panel(title, height, subtitle = "") {
    const svg = draw(null, "svg", { viewBox: "0 0 720 " + height, role: "img", "aria-label": title + " " + subtitle,
      "font-family": "sans-serif", "stroke-linejoin": "round", fill: "none", stroke: "none" });
    draw(svg, "rect", { width: 720, height, fill: "#ffffff" });
    text(svg, 20, 34, title, "start", 21, ink, 700);
    text(svg, 700, 34, subtitle, "end", 16, dim);
    return svg;
  }
  function pointer(svg, event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  }

  const coldHot = [[35, 45, 108], [37, 111, 171], [65, 183, 185], [239, 222, 114], [239, 136, 62], [169, 39, 48]];
  const diverging = [[36, 60, 133], [70, 165, 202], [244, 245, 235], [249, 165, 100], [177, 43, 51]];
  function palette(stops) {
    return range(101).map(i => {
      const x = i * (stops.length - 1) / 100, lo = Math.min(Math.floor(x), stops.length - 2);
      const channels = stops[lo].map((v, k) => Math.round(v + (stops[lo + 1][k] - v) * (x - lo)));
      return "rgb(" + channels.join(",") + ")";
    });
  }
  const sequence = palette(coldHot), diverge = palette(diverging);
  function legend(svg, min, max, unit, x, top, length, signed = false) {
    const colors = signed ? diverge : sequence;
    const bottom = top + length;
    text(svg, x - 2, top - 17, unit, "start", 15, ink, 600);
    const constant = max === min;
    if (constant) {
      draw(svg, "rect", { x, y: top, width: 21, height: length, fill: colors[50] });
      text(svg, x + 32, top + length / 2, fmt(min), "start");
    } else {
      colors.forEach((fill, i) => draw(svg, "rect", {
        x, y: bottom - (i + 1) * length / 101, width: 21, height: length / 101 + 0.4, fill,
      }));
      for (let i = 0; i <= 4; i++) {
        const y = bottom - length * i / 4;
        line(svg, x + 21, y, x + 28, y, dim, 1);
        text(svg, x + 34, y + 5, fmt(min + i / 4 * (max - min), 4), "start", 15);
      }
    }
    return a => colors[constant ? 50 : clip(Math.round((a - min) / (max - min) * 100), 0, 100)];
  }

  // 選択した時刻・成分のままで書き出す。表示専用の選択は実験データから独立。
  function controls(id, ui) {
    const { el, btn } = ui;
    const box = el("section", "phys-panel");
    const toolbar = el("div", "phys-tools screen"), actions = el("div", "phys-actions screen");
    const canvas = el("div", "phys-graphs"), readout = el("div", "phys-probe");
    const tip = el("p", "hint screen");
    readout.setAttribute("role", "status");
    const printRows = el("input");
    printRows.type = "checkbox";
    const include = el("label", "phys-check");
    include.append(printRows, "印刷に全データ表を含める");
    const buttons = el("div", "phys-save");
    actions.append(include, buttons);
    const zoom = el("label", "phys-zoom screen");
    const magnify = el("input");
    magnify.type = "checkbox";
    magnify.onchange = () => canvas.classList.toggle("phys-wide", magnify.checked);
    zoom.append(magnify, "図を拡大して横にスクロール");
    box.append(toolbar, zoom, canvas, readout, tip, actions);
    function field(caption, control, out) {
      const wrap = el("label", out ? "phys-slide" : "phys-select");
      control.setAttribute("aria-label", caption);
      wrap.append(el("span", "", caption), control);
      if (out) wrap.append(out);
      toolbar.append(wrap);
    }
    function menu(title, options, initial, change) {
      const select = el("select");
      for (const [key, label] of options) select.add(new Option(label, key));
      select.value = initial;
      select.onchange = () => change(select.value);
      field(title, select);
      return select;
    }
    function slider(title, start, end, initial, change, label = String) {
      const input = el("input");
      input.type = "range";
      input.min = start;
      input.max = end;
      input.value = initial;
      const out = el("output", "", label(initial));
      field(title, input, out);
      function update(x) {
        input.value = String(x);
        out.textContent = label(x);
        input.setAttribute("aria-valuetext", label(x));
      }
      update(initial);
      input.oninput = () => {
        update(Number(input.value));
        change(Number(input.value));
      };
      return update;
    }
    function show(graphs, details) {
      if (buttons.childElementCount !== graphs.length) {
        buttons.replaceChildren(...graphs.map((_, index) => {
          const label = graphs.length > 1 ? "図" + (index + 1) + "をSVG保存" : "図をSVG保存";
          return btn(label, "btn", () => ui.save(id + "-" + (index + 1) + ".svg",
            new XMLSerializer().serializeToString(canvas.children[index]), "image/svg+xml;charset=utf-8"));
        }));
      }
      canvas.replaceChildren(...graphs);
      readout.replaceChildren(...details.map(([label, value]) => {
        const part = el("div");
        part.append(el("span", "", label), el("strong", "", value));
        return part;
      }));
    }
    return { box, toolbar, tip, menu, slider, show };
  }

  function solid(v, ui) {
    const { triangles, points, width, height } = v;
    const options = [["vm", "相当応力"], ["sx", "垂直応力 σx"], ["sy", "垂直応力 σy"], ["tau", "せん断応力 τxy"], ["move", "節点変位の平均"]];
    let key = "vm", level = 1, chosen = 0;
    const auto = v.maxDisplacement ? Math.min(1e6, 0.11 * Math.min(width, height) / v.maxDisplacement) : 1;
    ui.menu("表示量", options, key, next => { key = next; render(); });
    ui.menu("変形倍率", [["0", "変形前"], ["1", "見やすく拡大"], ["2", "実寸"]], "1", next => { level = Number(next); render(); });
    const set = ui.slider("要素番号", 1, triangles.length, chosen + 1, pos => { chosen = pos - 1; render(); });
    ui.tip.textContent = "図の三角形を押して応力を読み取れます。点線枠は変形前の外形です。";
    function render() {
      const gain = [0, auto, 1][level];
      const values = triangles.map(t => t[key]);
      const signed = !["vm", "move"].includes(key);
      const max = Math.max(...values.map(Math.abs));
      const min = signed ? -max : 0;
      const unit = key === "move" ? "mm" : "MPa";
      const moved = points.map(p => [p.x + p.ux * gain, p.y + p.uy * gain]);
      const xs = moved.map(p => p[0]), ys = moved.map(p => p[1]);
      const lowX = Math.min(0, ...xs), highX = Math.max(width, ...xs);
      const lowY = Math.min(0, ...ys), highY = Math.max(height, ...ys);
      const scale = Math.min(465 / (highX - lowX), 280 / (highY - lowY));
      const px = x => 283 + (x - 0.5 * (lowX + highX)) * scale;
      const py = y => 220 - (y - 0.5 * (lowY + highY)) * scale;
      const svg = panel(options.find(p => p[0] === key)[1] + "の分布", 442, "変形表示 " + fmt(gain, 4) + " 倍");
      const color = legend(svg, min, max, unit, 572, 96, 244, signed);
      let focus;
      triangles.forEach((t, index) => {
        const corners = t.ids.map(n => px(moved[n][0]).toFixed(3) + "," + py(moved[n][1]).toFixed(3)).join(" ");
        if (index === chosen) focus = corners;
        draw(svg, "polygon", { points: corners, fill: color(t[key]), stroke: "#ffffff", "stroke-opacity": 0.75,
          "stroke-width": 0.85, "data-triangle": index });
      });
      draw(svg, "rect", { x: px(0), y: py(height), width: width * scale, height: height * scale,
        stroke: ink, "stroke-dasharray": "5 3", "stroke-width": 1.4, "pointer-events": "none" });
      for (const [width, stroke] of [[4.2, "#fff"], [2.4, ink]]) {
        draw(svg, "polygon", { points: focus, stroke, "stroke-width": width, "pointer-events": "none" });
      }
      line(svg, px(0) - 5, py(0), px(0) - 5, py(height), ink, 3);
      text(svg, 20, 398, "左辺　" + (v.support === "clamp" ? "固定" : "水平固定・左下は両方向固定"), "start", 16);
      text(svg, 20, 423, "右辺　" + (v.load === "line" ? "分布荷重" : "右上集中荷重") + "　Fx " + fmt(v.fx) + " N　Fy " + fmt(v.fy) + " N", "start", 16);
      text(svg, 700, 423, "要素 " + (chosen + 1), "end", 16, ink, 600);
      svg.onclick = event => {
        const id = event.target.getAttribute("data-triangle");
        if (id === null) return;
        chosen = Number(id);
        set(chosen + 1);
        render();
      };
      const t = triangles[chosen];
      ui.show([svg], [["要素 " + (chosen + 1) + " の節点", t.ids.map(i => i + 1).join("・")], ["相当応力", fmt(t.vm) + " MPa"],
        ["σx", fmt(t.sx) + " MPa"], ["σy", fmt(t.sy) + " MPa"], ["τxy", fmt(t.tau) + " MPa"], ["平均変位量", fmt(t.move) + " mm"]]);
    }
    render();
  }

  function fieldMap(data, ui) {
    const { nx, ny, frames, edges } = data;
    const thermal = !!edges, maxFrame = frames.length - 1;
    const choices = [["magnitude", "速さ / U"], ["u", "水平速度 u/U"], ["v", "鉛直速度 v/U"], ["pressure", "相対圧力"]];
    let index = maxFrame, key = thermal ? "temp" : "magnitude", arrows = true;
    let i = Math.floor(nx / 2), j = Math.floor(ny / 2);
    if (!thermal) {
      ui.menu("表示量", choices, key, next => { key = next; render(); });
      ui.menu("流れの向き", [["on", "矢印を表示"], ["off", "矢印なし"]], "on", next => { arrows = next === "on"; render(); });
    }
    const label = t => thermal ? fmt(frames[t].time) + " 秒" : frames[t].step + " 回";
    ui.slider(thermal ? "時刻" : "反復", 0, maxFrame, index, next => { index = next; render(); }, label);
    const setX = ui.slider("列（左から）", 1, nx, i + 1, next => { i = next - 1; render(); });
    const setY = ui.slider("行（下から）", 1, ny, j + 1, next => { j = next - 1; render(); });
    ui.tip.textContent = "図の中を押して観測点を動かせます。色の範囲は全時刻で共通です。" +
      (thermal ? "図は縦横別の縮尺です。" : "矢印の長さは小さい速度でも向きが分かるよう速さの平方根に比例させています。");
    const ranges = new Map();
    for (const name of thermal ? ["temp"] : choices.map(c => c[0])) {
      let lo = Infinity, hi = -Infinity;
      frames.forEach(f => {
        lo = Math.min(lo, ...f[name]);
        hi = Math.max(hi, ...f[name]);
      });
      if (!thermal && name !== "magnitude") {
        hi = Math.max(Math.abs(lo), Math.abs(hi));
        lo = -hi;
      }
      ranges.set(name, [lo, hi]);
    }
    function render() {
      const frame = frames[index], values = frame[key], probe = j * nx + i;
      const width = thermal ? 468 : 384, height = thermal ? 312 : 384;
      const dx = width / nx, dy = height / ny, left = 286 - width / 2, top = 96;
      const x = a => left + dx * a, y = b => top + height - dy * b;
      const title = thermal ? "板の温度分布" : choices.find(([name]) => name === key)[1];
      const svg = panel(title, top + height + 68, thermal ? label(index) : label(index) + "　tU/L = " + fmt(frame.time));
      const [min, max] = ranges.get(key);
      const color = legend(svg, min, max, thermal ? "℃" : key === "pressure" ? "相対圧力" : "速度比",
        562, top + 36, height - 68, !thermal && key !== "magnitude");
      if (thermal) {
        const side = n => n === "断熱" ? n : fmt(n, 4) + "℃";
        text(svg, 286, 74, "上 " + side(edges[3]) + "　　横幅 " + fmt(data.width) + " mm", "middle", 15);
        text(svg, 286, y(0) + 25, "下 " + side(edges[2]) + "　　高さ " + fmt(data.height) + " mm", "middle", 15);
        text(svg, 286, y(0) + 50, "左 " + side(edges[0]) + "　／　右 " + side(edges[1]), "middle", 15);
      } else {
        const from = data.sign === 1 ? left : x(nx), to = data.sign === 1 ? x(nx) : left;
        line(svg, from, top - 13, to, top - 13, ink, 3);
        line(svg, to - data.sign * 12, top - 20, to, top - 13, ink, 3);
        text(svg, 286, top - 24, "上壁の移動方向");
        text(svg, left, y(0) + 24, "0");
        text(svg, x(nx), y(0) + 24, "1");
        text(svg, 286, y(0) + 24, "x/L");
        text(svg, left - 16, y(ny) + 4, "1");
        text(svg, left - 16, y(0) + 4, "0");
        text(svg, left - 34, y(ny / 2), "y/L");
        text(svg, 286, y(0) + 51, "観測点 (" + fmt((i + 0.5) / nx, 4) + ", " + fmt((j + 0.5) / ny, 4) + ")", "middle", 15);
      }
      // 同色セルを一つのパスにまとめる。辺の白筋は整数画素へ吸着させて避ける。
      const paths = new Map();
      values.forEach((value, k) => {
        const fill = color(value);
        const path = "M" + x(k % nx).toFixed(4) + " " + y(Math.floor(k / nx) + 1).toFixed(4) +
          "h" + dx.toFixed(4) + "v" + dy.toFixed(4) + "h-" + dx.toFixed(4) + "z";
        paths.set(fill, (paths.get(fill) || "") + path);
      });
      paths.forEach((d, fill) => draw(svg, "path", { d, fill, "shape-rendering": "crispEdges" }));
      draw(svg, "rect", { x: left, y: top, width, height, stroke: ink });
      if (!thermal && arrows) {
        const step = Math.ceil(nx / 13), stop = Math.floor((step - 1) / 2);
        let path = "";
        for (let row = ny - 1 - stop; row >= 0; row -= step) for (let col = stop; col < nx; col += step) {
          const k = row * nx + col, speed = frame.magnitude[k];
          if (speed < 1e-4) continue;
          const length = Math.sqrt(speed) * dx * step * 0.85;
          const u = frame.u[k] / speed, v = -frame.v[k] / speed;
          const startX = x(col + 0.5) - u * length / 2, startY = y(row + 0.5) - v * length / 2;
          const head = Math.min(length / 2, 5);
          path += "M" + startX + " " + startY + "l" + u * length + " " + v * length +
            "m" + (-u + v / 2) * head + " " + (-v - u / 2) * head +
            "l" + (u - v / 2) * head + " " + (v + u / 2) * head +
            "l" + (-u - v / 2) * head + " " + (-v + u / 2) * head;
        }
        if (path) {
          draw(svg, "path", { d: path, stroke: "#142c49", "stroke-width": 3.2, "stroke-linecap": "round" });
          draw(svg, "path", { d: path, stroke: "#fff", "stroke-width": 1.4, "stroke-linecap": "round" });
        }
      }
      const p = x(i + 0.5), q = y(j + 0.5);
      draw(svg, "circle", { cx: p, cy: q, r: 6.5, fill: ink, stroke: "white", "stroke-width": 2.5 });
      draw(svg, "circle", { cx: p, cy: q, r: 2, fill: "white" });
      svg.setAttribute("data-probe", "true");
      svg.onclick = event => {
        const pos = pointer(svg, event);
        if (pos.x < left || pos.x > x(nx) || pos.y < top || pos.y > y(0)) return;
        i = clip(Math.floor((pos.x - left) / dx), 0, nx - 1);
        j = clip(Math.floor((y(0) - pos.y) / dy), 0, ny - 1);
        setX(i + 1);
        setY(j + 1);
        render();
      };
      const location = thermal ? [["x", fmt((i + 0.5) * data.width / nx) + " mm"], ["y", fmt((j + 0.5) * data.height / ny) + " mm"],
        ["温度", fmt(frame.temp[probe]) + " ℃"], ["初期からの変化", fmt(frame.temp[probe] - frames[0].temp[probe]) + " K"]] :
        [["x/L", fmt((i + 0.5) / nx)], ["y/L", fmt((j + 0.5) / ny)], ["u/U", fmt(frame.u[probe])],
          ["v/U", fmt(frame.v[probe])], ["速さ / U", fmt(frame.magnitude[probe])], ["相対圧力", fmt(frame.pressure[probe])]];
      ui.show([svg], location);
    }
    render();
  }

  function plot({ title, unit, series, times, vertical, selected, choose, steps = false }) {
    const svg = panel(title, 388, "時刻 " + fmt(times[selected]) + " " + unit);
    const data = series.flatMap(line => line.values);
    let low = Math.min(...data), high = Math.max(...data);
    if (high - low <= 1e-12 * Math.abs(high)) {
      const span = Math.abs(high) || 1;
      low -= span / 2;
      high += span / 2;
    }
    const margin = (high - low) * 0.06;
    low -= margin;
    high += margin;
    const x = t => 120 + 550 * t / times.at(-1), y = a => 320 - 224 * (a - low) / (high - low);
    const shifted = new Set(range(5).map(i => fmt(low + (high - low) * i / 4, 4))).size < 5;
    if (shifted) text(svg, 120, 85, "基準 " + fmt(low, 9) + " との差", "start", 14, dim);
    range(5).forEach(i => {
      const tick = low + (high - low) * i / 4, t = times.at(-1) * i / 4;
      line(svg, 120, y(tick), 670, y(tick), "#d0e1da", 1.3);
      line(svg, x(t), 96, x(t), 320, "#d0e1da", 1.3);
      text(svg, 109, y(tick) + 5, fmt(shifted ? tick - low : tick, 4), "end", 15);
      text(svg, x(t), 345, fmt(t, 4), "middle", 15);
    });
    text(svg, 395, 375, "時間（" + unit + "）");
    if (low < 0 && high > 0) line(svg, 120, y(0), 670, y(0), "#849e9d");
    if (vertical) line(svg, x(vertical), 96, x(vertical), 320, dim, 1.8, { "stroke-dasharray": "3 3" });
    for (const [index, item] of series.entries()) {
      const sx = 120 + index * 176;
      const pattern = { "stroke-dasharray": item.dash || "none" };
      line(svg, sx, 56, sx + 32, 56, item.color, 3.5, pattern);
      text(svg, sx + 41, 62, item.label, "start", 16, item.color, 600);
      const path = item.values.map((a, i) => {
        const px = x(times[i]).toFixed(2), py = y(a).toFixed(2);
        if (!i) return "M" + px + "," + py;
        return steps ? "H" + px + "V" + py : "L" + px + "," + py;
      }).join("");
      draw(svg, "path", { d: path, stroke: item.color, "stroke-width": 3, ...pattern });
    }
    line(svg, x(times[selected]), 96, x(times[selected]), 320, ink, 1.8);
    for (const item of series) draw(svg, "circle", { cx: x(times[selected]), cy: y(item.values[selected]), r: 5.3,
      stroke: "white", "stroke-width": 2, fill: item.color });
    svg.setAttribute("data-probe", "true");
    svg.onclick = event => {
      const pos = pointer(svg, event);
      const t = (pos.x - 120) / 550 * times.at(-1);
      const k = Math.round((t - times[0]) / (times[1] - times[0]));
      choose(clip(k, 0, times.length - 1));
    };
    return svg;
  }

  function controller(v, ui) {
    const choices = [["1", "出力"], ["3", "操作量"], ["5", "目標との偏差"]];
    const times = v.points.map(p => p[0]);
    let key = 1, index = Math.floor(times.length / 2);
    ui.menu("比較する波形", choices, "1", value => { key = Number(value); render(); });
    const set = ui.slider("観測点", 0, times.length - 1, index, choose, i => fmt(times[i]) + " 秒");
    function choose(next) {
      index = next;
      set(index);
      render();
    }
    ui.tip.textContent = "グラフを押すと、その時刻の値が読めます。" + (v.onset ? "縦の点線は外乱の開始です。" : "");
    function render() {
      const series = [
        { label: "手動", values: v.points.map(p => p[key]), color: orange, dash: "8 6" },
        { label: "探索", values: v.points.map(p => p[key + 1]), color: teal },
      ];
      if (key === 1) series.push({ label: "目標", values: times.map(() => v.target), color: blue, dash: "2 6" });
      const svg = plot({ title: choices.find(c => +c[0] === key)[1] + "の比較", unit: "秒", times, series, vertical: v.onset,
        selected: index, choose, steps: key === 3 });
      const p = v.points[index];
      ui.show([svg], [["手動の出力", fmt(p[1])], ["探索の出力", fmt(p[2])], ["手動の偏差", fmt(p[5])], ["探索の偏差", fmt(p[6])],
        ["手動の操作量", fmt(p[3])], ["探索の操作量", fmt(p[4])], ["入力外乱", fmt(p[7])], ["操作の上限", "±" + fmt(v.limit)]]);
    }
    render();
  }

  function symbol(svg, type, x, y, forward) {
    const paths = {
      R: "M-17 0h4l3 -6 5 12 5 -12 5 12 5 -12 3 6h4",
      L: "M-17 0h1a4 7 0 0 1 8 0a4 7 0 0 1 8 0a4 7 0 0 1 8 0a4 7 0 0 1 8 0h1",
      C: "M-17 0h14m0-10v20M3-10v20m0-10h14",
      V: "M-17 0h5m24 0h5M-9 0h7m-3.5-3.5v7M2 0h7",
      I: "M-17 0h5m24 0h5M-8 0H8L3 -4M8 0L3 4",
    };
    draw(svg, "rect", { x: x - 17, y: y - 14, width: 34, height: 28, fill: "white" });
    if (type === "V" || type === "I") draw(svg, "circle", { cx: x, cy: y, r: 12, stroke: ink, "stroke-width": 1.8 });
    draw(svg, "path", { transform: "translate(" + x + " " + y + ") scale(" + forward + " 1)", d: paths[type], stroke: ink, "stroke-width": 1.9 });
  }

  function wiring(v, point, highlight, pick) {
    const y = k => 100 + k * 39, x = i => 110 + 465 * i / (v.nodes.length - 1);
    const svg = panel("節点と素子の接続", y(v.parts.length) + 36, fmt(point.t) + " ms");
    text(svg, 19, 67, "素子", "start", 15, dim);
    text(svg, 701, 67, "電流 A", "end", 15, dim);
    v.nodes.forEach((label, i) => {
      const focus = highlight === "V" + i;
      const color = !focus ? dim : teal;
      line(svg, x(i), 78, x(i), y(v.parts.length) - 21, focus ? teal : "#a2b4ba", focus ? 4 : 2.2);
      const title = text(svg, x(i), 67, label, "middle", 15, color, 600);
      if (label.length > 5) {
        title.setAttribute("textLength", "49");
        title.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
      if (i) draw(svg, "rect", { x: x(i) - 28, y: 43, width: 56, height: 38, fill: "transparent", "data-wave": "V" + i });
    });
    v.parts.forEach((part, i) => {
      const a = x(part.a), b = x(part.b), row = y(i), mid = (a + b) / 2;
      const focus = highlight === "I" + i;
      const stroke = focus ? orange : ink;
      const sign = Math.sign(b - a);
      const name = text(svg, 16, row + 5, part.id, "start", 15, stroke, focus ? 700 : 500);
      if (part.id.length > 7) {
        name.setAttribute("textLength", "75");
        name.setAttribute("lengthAdjust", "spacingAndGlyphs");
      }
      line(svg, a, row, b, row, "white", 6);
      line(svg, a, row, b, row, stroke, focus ? 3.6 : 2.2);
      symbol(svg, part.type, mid, row, sign);
      for (const site of [a, b]) draw(svg, "circle", { cx: site, cy: row, r: 4, fill: stroke });
      draw(svg, "path", { d: "M" + (a + sign * 7) + " " + (row - 4) + "l" + sign * 5 + " 4l" + (-sign * 5) + " 4",
        stroke, "stroke-width": 2 });
      text(svg, 701, row + 5, fmt(point.currents[i], 4), "end", 15, stroke, 600);
      draw(svg, "rect", { x: 10, y: row - 18, width: 700, height: 36, fill: "transparent", "data-wave": "I" + i });
    });
    svg.onclick = event => {
      const id = event.target.getAttribute("data-wave");
      if (id) pick(id);
    };
    text(svg, 18, y(v.parts.length) + 12, "縦線は節点ごとの配線。● は接続、矢印は電流の正方向です。", "start", 16);
    return svg;
  }

  function circuit(v, ui) {
    const times = v.samples.map(s => s.t);
    let selected = "V" + v.index, index = v.samples.length - 1;
    const items = v.nodes.slice(1).map((name, i) => ["V" + (i + 1), "節点 " + name + " の電位"]);
    v.parts.forEach((p, i) => items.push(["I" + i, p.id + " の電流"]));
    const menu = ui.menu("観測する波形", items, selected, pick);
    function pick(next) {
      selected = menu.value = next;
      render();
    }
    const set = ui.slider("時刻", 0, times.length - 1, index, choose, k => fmt(times[k]) + " ms");
    function choose(next) {
      index = next;
      set(index);
      render();
    }
    ui.tip.textContent = "接続図の節点名や素子の行を押すと、波形を切り替えられます。波形を押すと接続図の電流も変わります。最初の点は出力1刻み後です。";
    function render() {
      const voltage = selected[0] === "V", k = Number(selected.slice(1)), point = v.samples[index];
      const label = voltage ? v.nodes[k] : v.parts[k].id;
      const title = voltage ? "節点電位（V）" : "枝電流（A）";
      const values = v.samples.map(p => voltage ? p.volts[k] : p.currents[k]);
      const svg = plot({ title, times, selected: index, unit: "ms", choose, series: [{ label, values, color: voltage ? teal : orange }] });
      const item = v.parts[k];
      const details = voltage ? [["節点 " + label, fmt(point.volts[k]) + " V"], ["基準節点", "0 V"]] :
        [["電流 " + label, fmt(point.currents[k]) + " A"], ["枝電圧", fmt(point.volts[item.a] - point.volts[item.b]) + " V"],
          ["正の向き", v.nodes[item.a] + " → " + v.nodes[item.b]]];
      details.push(["標本の最小値", fmt(Math.min(...values))], ["標本の最大値", fmt(Math.max(...values))]);
      ui.show([svg, wiring(v, point, selected, pick)], details);
    }
    render();
  }

  const views = { "elastic-mesh": solid, "cavity-flow": fieldMap, "thermal-plate": fieldMap, "pid-tuning": controller, "circuit-lab": circuit };
  window.manabi.physicsView = (id, data, api) => {
    const ui = controls(id, api);
    views[id](data, ui);
    return ui.box;
  };
})();
