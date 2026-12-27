(function () {
  "use strict";
  const ns = "http://www.w3.org/2000/svg";
  function draw(parent, tag, attrs, text = "") {
    const el = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    el.textContent = text;
    if (parent) parent.append(el);
    return el;
  }
  function sheet(w, h, label) {
    return draw(null, "svg", {
      viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": label,
      fill: "#213b37", stroke: "none", "font-family": "sans-serif", "font-size": 14,
    });
  }
  function axis(values, count, expand = false) {
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      const padding = Math.abs(min) * 0.1 || 1;
      min -= padding;
      max += padding;
    }
    // 縦軸の範囲のみ外側に広げ、読み取りやすい目盛で極値を挟む。
    if (expand) {
      const raw = (max - min) / count;
      const base = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 2.5, 5, 10].find(n => n * base >= raw) * base;
      const low = Math.floor(min / step);
      const high = Math.ceil(max / step);
      if (Number.isSafeInteger(low) && Number.isSafeInteger(high) && high > low) {
        min = low * step;
        max = high * step;
        count = high - low;
      }
    }
    const span = max - min;
    const ticks = Array.from({ length: count + 1 }, (_, i) => min + i / count * span);
    // 表示桁数を増やしても目盛が重なる場合は、基準値からの差を目盛にする。
    const label = n => Math.abs(n) < span * 1e-12 ? "0" : String(Number(n.toPrecision(5)));
    const offset = new Set(ticks.map(label)).size !== ticks.length || ticks.some(t => label(t).length > 10) ? min : 0;
    return { min, max, ticks, labels: ticks.map(n => label(n - offset)), offset, fraction: n => (n - min) / span };
  }

  function downloadable(svg, title, download) {
    const figure = document.createElement("figure");
    figure.className = "line-figure";
    const save = document.createElement("button");
    save.className = "btn screen";
    save.type = "button";
    save.textContent = "グラフをSVGで保存";
    save.setAttribute("aria-label", title + "をSVGで保存");
    save.onclick = () => download(new XMLSerializer().serializeToString(svg));
    figure.append(svg, save);
    return figure;
  }

  function graph(chart, download) {
    const series = chart.series || [{ points: chart.points }];
    const points = series.flatMap(line => line.points);
    const x = axis(points.map(p => p[0]), 4);
    const y = axis(points.map(p => p[1]), 5, true);
    const px = n => 104 + 552 * x.fraction(n);
    const py = n => 347 - 270 * y.fraction(n);
    const axisLabel = (text, scale) => scale.offset ? text + "　基準 " + scale.offset + " からの差" : text;
    const svg = sheet(724, 414, chart.title);
    const text = (x, y, s, anchor = "middle", extra = {}) =>
      draw(svg, "text", { x, y, "text-anchor": anchor, ...extra }, s);
    const path = (d, stroke, width = 1, extra = {}) =>
      draw(svg, "path", { d, stroke, "stroke-width": width, fill: "none", ...extra });
    draw(svg, "rect", { width: 724, height: 414, fill: "white" });
    text(24, 29, chart.title, "start", { "font-size": 20, "font-weight": "bold" });
    text(22, 59, axisLabel(chart.yLabel, y), "start");
    text(380, 400, axisLabel(chart.xLabel, x));
    x.ticks.forEach((v, i) => {
      path("M" + px(v) + " 77V347", "#cddbd8");
      text(px(v), 370, x.labels[i]);
    });
    y.ticks.forEach((v, i) => {
      path("M104 " + py(v) + "H656", "#cddbd8");
      text(95, py(v) + 5, y.labels[i], "end");
    });
    if (x.min <= 0 && x.max >= 0) path("M" + px(0) + " 77V347", "#5f706c", 1.7);
    if (y.min <= 0 && y.max >= 0) path("M104 " + py(0) + "H656", "#5f706c", 1.7);
    series.forEach(({ label, points }, i) => {
      const color = ["#107662", "#c55522", "#3c58b4", "#883793"][i];
      const dash = { "stroke-dasharray": ["none", "10 5", "3 4", "11 4 3 4"][i] };
      if (label) {
        path("M" + (388 + i * 80) + " 24h38", color, 3, dash);
        text(441 + i * 80, 29, label);
      }
      const line = points.map(([a, b]) => px(a).toFixed(3) + "," + py(b).toFixed(3)).join(" ");
      draw(svg, "polyline", { points: line, stroke: color, "stroke-width": 3, "stroke-linejoin": "round", fill: "none", ...dash });
    });
    for (const [a, b] of chart.markers || []) {
      draw(svg, "circle", { cx: px(a), cy: py(b), r: 4.8, stroke: "white", "stroke-width": 1.6, fill: "#1d3130" });
    }
    return downloadable(svg, chart.title, download);
  }

  function truss({ nodes, members }, download) {
    const title = "部材の軸力と変形";
    const svg = sheet(724, 430, title);
    const width = values => Math.max(...values) - Math.min(...values);
    const x = nodes.map(n => n.x), y = nodes.map(n => n.y);
    const span = Math.max(width(x), width(y));
    const maxMovement = Math.max(...nodes.map(n => Math.hypot(n.ux, n.uy)));
    const gain = maxMovement ? Number((span * 0.08 / maxMovement).toPrecision(3)) : 1;
    const displaced = nodes.map(n => ({ x: n.x + gain * n.ux, y: n.y + gain * n.uy }));
    x.push(...displaced.map(n => n.x));
    y.push(...displaced.map(n => n.y));
    const scale = Math.min(588 / width(x), 280 / width(y));
    const cx = (Math.min(...x) + Math.max(...x)) / 2;
    const cy = (Math.min(...y) + Math.max(...y)) / 2;
    const project = n => [362 + (n.x - cx) * scale, 233 - (n.y - cy) * scale];
    const initial = new Map(nodes.map(n => [n.id, project(n)]));
    const moved = new Map(nodes.map((n, i) => [n.id, project(displaced[i])]));
    const line = (start, end, stroke, dashed = false) => draw(svg, "line", {
      x1: start[0], y1: start[1], x2: end[0], y2: end[1], stroke,
      "stroke-width": dashed ? 2 : 4, "stroke-dasharray": dashed ? "6 4" : "none",
    });
    draw(svg, "rect", { width: 724, height: 430, fill: "white" });
    draw(svg, "text", { x: 18, y: 32, "font-size": 20, "font-weight": "bold" }, title);
    const colors = ["#126b85", "#c45123", "#a3aaa9", "#5e477d"];
    ["引張", "圧縮", "ほぼゼロ", "変形後"].forEach((name, i) => {
      const start = 284 + 108 * i;
      line([start, 26], [start + 29, 26], colors[i], i === 3);
      draw(svg, "text", { x: start + 36, y: 31 }, name);
    });
    for (const { from, to, force } of members) {
      const color = colors[force > 0 ? 0 : force < 0 ? 1 : 2];
      const member = line(initial.get(from), initial.get(to), color);
      draw(member, "title", {}, from + "–" + to + "　" + force + " kN");
    }
    if (maxMovement) {
      for (const { from, to } of members) line(moved.get(from), moved.get(to), colors[3], true);
      for (const [cx, cy] of moved.values()) draw(svg, "circle", { cx, cy, r: 3.5, fill: colors[3] });
    }
    for (const [id, [a, b]] of initial) {
      const joint = draw(svg, "circle", { cx: a, cy: b, r: 5, fill: "white", stroke: "#233e36", "stroke-width": 2 });
      draw(joint, "title", {}, id);
      draw(svg, "text", {
        x: a, y: b < 233 ? b - 13 : b + 23, "font-size": 15, "font-weight": "bold",
        "text-anchor": "middle", stroke: "#fff", "stroke-width": 4, "paint-order": "stroke",
      }, id);
    }
    const info = maxMovement ? "破線は変位を " + gain + " 倍して表示" : "節点の変位はゼロ";
    draw(svg, "text", { x: 18, y: 417 }, info + "　／　実際の変位と軸力は下表を参照");
    return downloadable(svg, title, download);
  }

  function manuscript({ pages, heading, height, width }) {
    const holder = document.createElement("div");
    holder.className = "manuscript";
    pages.forEach((columns, index) => {
      const page = (index + 1) + " / " + pages.length;
      const svg = sheet(800, 982, "原稿用紙 " + page);
      draw(svg, "text", { x: 20, y: 42, "font-size": 22 }, heading);
      draw(svg, "text", { x: 780, y: 42, "font-size": 18, "text-anchor": "end" }, page);
      const cell = 34;
      const pitch = 38;
      const left = (800 - pitch * width) / 2;
      const top = 80;
      for (let c = 0; c < width; c++) {
        const x = left + pitch * (width - c - 1);
        let lines = "M" + x + " " + top + "h34v" + (cell * height) + "h-34z";
        for (let i = 1; i < height; i++) lines += "M" + x + " " + (top + i * cell) + "h34";
        draw(svg, "path", { d: lines, fill: "none", stroke: "#608e7c", "stroke-width": 1 });
        for (const [r, chars] of (columns[c] || []).entries()) {
          const y = top + r * cell + cell / 2;
          const joined = Array.from(chars).length > 1 && /[、。，．！？）」』】〉》〕］]$/.test(chars);
          draw(svg, "text", {
            x: x + cell / 2, y, "writing-mode": "vertical-rl", "text-anchor": "middle", "font-size": joined ? 16 : 24,
            "font-family": "serif", "text-orientation": "upright",
          }, chars);
        }
      }
      draw(svg, "text", { x: 20, y: 800, "font-size": 17 }, height + "字 × " + width + "行");
      draw(svg, "text", { x: 20, y: 855, "font-size": 18 }, "コメント");
      draw(svg, "path", { d: "M20 899H780M20 951H780", stroke: "#8faa9f", "stroke-width": 1 });
      holder.append(svg);
    });
    return holder;
  }
  window.manabi.visuals = { graph, manuscript, truss };
})();
