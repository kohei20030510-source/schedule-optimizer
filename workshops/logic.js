(function () {
  "use strict";
  const fmt = x => Number(x.toPrecision(5));
  const ns = "http://www.w3.org/2000/svg";
  function chart(title, xmin, xmax, ymin, ymax) {
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("aria-label", title);
    svg.setAttribute("role", "img");
    svg.setAttribute("viewBox", "0 0 640 350");
    function draw(tag, attrs, text) {
      const e = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      if (text != null) e.textContent = text;
      svg.append(e);
      return e;
    }
    draw("rect", { fill: "#f6f9f8", width: 640, height: 350 });
    const x = v => 88 + 506 * (v - xmin) / (xmax - xmin);
    const y = v => 304 - 276 * (v - ymin) / (ymax - ymin);
    for (let i = 0; i <= 4; i++) {
      const u = xmin + (xmax - xmin) * i / 4, v = ymin + (ymax - ymin) * i / 4;
      draw("path", { stroke: "#cfdddc", d: "M88 " + y(v) + "H594 M" + x(u) + " 28V304" });
      draw("text", { x: x(u), y: 329 }, fmt(u));
      draw("text", { x: 80, y: y(v) + 5, "text-anchor": "end" }, fmt(v));
    }
    if (xmin <= 0 && xmax >= 0) draw("path", { d: "M" + x(0) + " 28V304", stroke: "#789493" });
    if (ymin <= 0 && ymax >= 0) draw("path", { d: "M88 " + y(0) + "H594", stroke: "#789493" });
    return { svg, draw, x, y };
  }
  function review({ checks }, { el, btn }) {
    const root = el("div", "proof-list");
    const panel = el("div", "proof-inspect");
    const list = el("div", "proof-steps");
    const targets = checks.map((step, i) => {
      const button = btn("", step.lost || step.added ? "check-step" : "", () => show(i));
      button.append(el("span", "", i + 1), el("span", "", step.label), el("small", "", step.status));
      list.append(button);
      return button;
    });
    function show(index) {
      const s = checks[index];
      targets.forEach((button, i) => button.setAttribute("aria-pressed", String(index === i)));
      panel.replaceChildren(el("h4", "", index + 1 + "行目の検算"), el("p", "", "分母を払って整理　" + s.form),
        el("p", "", "除外する値　" + s.excluded), el("p", "", "実数解　" + s.solutions));
      if (index) {
        panel.append(el("p", "hint", s.ref + "行目の実数解　" + checks[s.ref - 1].solutions));
        if (s.lost) panel.append(el("p", "proof-loss", "失った解　" + s.lost + "　0になる式で割っていないか確認しましょう。"));
        if (s.added) panel.append(el("p", "proof-loss", "増えた解　" + s.added + "　元の式の分母や両辺の符号を確認しましょう。"));
      }
    }
    show(Math.max(0, checks.findIndex(s => s.lost || s.added)));
    root.append(el("p", "hint screen", "行を選ぶと、式の整理と除外される値を確認できます。"), list, panel);
    return root;
  }
  function slope({ points, current }, { el }) {
    const root = el("div", "math-plot");
    const area = el("div");
    const output = el("output");
    const options = el("div", "screen math-controls");
    const slide = el("input");
    slide.type = "range";
    slide.min = "0";
    slide.max = String(points.length - 1);
    slide.setAttribute("aria-label", "グラフ上の接点");
    const show = el("input");
    show.type = "checkbox";
    const label = el("label");
    label.append(show, " 導関数も表示");
    const [start, end] = [points[0][0], points.at(-1)[0]];
    const clamp = n => Math.max(0, Math.min(400, n));
    slide.value = clamp(Math.round(400 * (current[0] - start) / (end - start)));
    let pos = current;
    function render() {
      const [x0, y0, gradient] = pos;
      const values = points.flatMap(p => p.slice(1, show.checked ? 3 : 2)).filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b);
      const height = 1.15 * (values[Math.floor(values.length * 0.97)] || 1);
      if (height > 1e80 || height < 1e-80) {
        area.replaceChildren(el("p", "hint", "グラフの値の桁が大きすぎます。範囲や単位を変えてください。"));
        return;
      }
      const { svg, draw, x, y } = chart("関数と接線", start, end, -height, height);
      svg.classList.add("slope-target");
      function path(index, color) {
        let d = "", open = false;
        for (const p of points) {
          const v = p[index];
          if (!Number.isFinite(v) || Math.abs(v) > height) { open = false; continue; }
          d += (open ? "L" : "M") + x(p[0]) + " " + y(v);
          open = true;
        }
        draw("path", { d, fill: "none", stroke: color, "stroke-width": 3 });
      }
      path(1, "#136b5a");
      if (show.checked) path(2, "#5854b5");
      if (x0 >= start && x0 <= end && y0 != null && Math.abs(y0) <= height) {
        if (gradient != null) {
          const b = gradient ? [(-height - y0) / gradient + x0, (height - y0) / gradient + x0] : [start, end];
          const left = Math.max(start, Math.min(...b)), right = Math.min(end, Math.max(...b));
          draw("line", { x1: x(left), x2: x(right), y1: y(y0 + (left - x0) * gradient),
            y2: y(y0 + (right - x0) * gradient), stroke: "#c56224", "stroke-width": 2.5 });
        }
        draw("circle", { cx: x(x0), cy: y(y0), r: 5, stroke: "#fff", fill: "#b7500e" });
      }
      svg.onclick = e => {
        const box = svg.getBoundingClientRect();
        slide.value = clamp(Math.round(400 * ((e.clientX - box.left) / box.width * 640 - 88) / 506));
        slide.oninput();
      };
      area.replaceChildren(svg);
      output.textContent = "x = " + fmt(x0) + "　関数値 " + (y0 == null ? "―" : fmt(y0)) + "　傾き " + (gradient == null ? "―" : fmt(gradient));
    }
    slide.oninput = () => { pos = points[Number(slide.value)]; render(); };
    show.onchange = render;
    options.append(slide, label);
    root.append(area, output, options, el("p", "hint", "緑は関数、橙は接線、紫は導関数です。図を押すかスライダーで試せます。極端な値は描画範囲外です。下の検算は入力欄の接点を使います。"));
    render();
    return root;
  }

  // ほかの変数を解の値に固定し、2次元矩形を制約の半平面で順に切り取る。
  function clip(poly, a, b, c) {
    const result = [];
    const dist = ([x, y]) => a * x + b * y - c;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const u = dist(p), v = dist(q);
      if (u <= 1e-8) result.push(p);
      if ((u <= 1e-8) !== (v <= 1e-8)) result.push(p.map((t, j) => t + u / (u - v) * (q[j] - t)));
    }
    return result;
  }
  function polytope({ names, upper, choice, limits, cost, integral, relaxedOnly, pending }, { el }) {
    const root = el("div", "math-plot"), display = el("div");
    if (!choice) return el("p", "hint", "実行可能領域は空です。下限と上限が両立しているか確認してください。");
    const options = el("div", "screen math-controls");
    const axes = ["横軸", "縦軸"].map((title, i) => {
      const select = el("select");
      select.setAttribute("aria-label", title);
      names.forEach((name, k) => select.add(new Option(name, k)));
      select.value = String(i);
      select.onchange = () => {
        if (axes[1 - i].value === select.value) axes[1 - i].value = String((Number(select.value) + 1) % names.length);
        render();
      };
      const label = el("label", "", title);
      label.append(select);
      options.append(label);
      return select;
    });
    const caption = el("p", "hint");
    function render() {
      const [i, j] = axes.map(a => Number(a.value));
      const w = upper[i], h = upper[j];
      let polygon = [[0, 0], [w, 0], [w, h], [0, h]];
      const rules = limits.map(({ coef, bound }) => {
        const c = bound - coef.reduce((s, a, k) => s + (k === i || k === j ? 0 : a * choice[k]), 0);
        polygon = clip(polygon, coef[i], coef[j], c);
        return [coef[i], coef[j], c];
      });
      const { svg, draw, x, y } = chart("連続緩和の実行可能領域", 0, w, 0, h);
      draw("polygon", { points: polygon.map(([u, v]) => x(u) + "," + y(v)).join(" "), fill: "#afe4cf", stroke: "#087661", "stroke-width": 2.5 });
      const lattice = integral && (w + 1) * (h + 1) <= 1500;
      if (lattice) {
        for (let a = 0; a <= w; a++) for (let b = 0; b <= h; b++) {
          if (rules.every(([u, v, c]) => a * u + b * v <= c + 1e-8)) draw("circle", { cx: x(a), cy: y(b), r: 2.7, fill: "#166357" });
        }
      }
      const u = choice[i], v = choice[j];
      const total = u * cost[i] + v * cost[j];
      const line = [];
      if (cost[j]) for (const a of [0, w]) line.push([a, (total - a * cost[i]) / cost[j]]);
      if (cost[i]) for (const b of [0, h]) line.push([(total - b * cost[j]) / cost[i], b]);
      const valid = line.filter(([a, b]) => a >= -1e-7 && b >= -1e-7 && a <= w + 1e-7 && b <= h + 1e-7);
      draw("polyline", { points: valid.map(p => x(p[0]) + "," + y(p[1])).join(" "), stroke: "#ac5926", "stroke-dasharray": "6 5", "stroke-width": 2, fill: "none" });
      draw("circle", { cx: x(u), cy: y(v), r: 6, stroke: "#fff", fill: "#cc5b14", "stroke-width": 2 });
      display.replaceChildren(svg);
      const status = relaxedOnly ? (pending ? "整数解は未取得です。" : "整数解はありません。") + "連続緩和の解を示します。" : "";
      caption.textContent = status + "横 " + names[i] + " = " + fmt(u) + "　縦 " + names[j] + " = " + fmt(v)
        + "。緑は連続量で許される範囲、橙は表示中の配分とその等目的線です。"
        + (names.length > 2 ? "他の変数は表示中の配分に固定しています。" : "")
        + (lattice ? "緑の点は整数候補です。" : "");
    }
    options.hidden = names.length === 2;
    root.append(options, display, caption);
    render();
    return root;
  }
  window.manabi.logicView = (id, data, ui) => ({
    "equation-audit": review, "symbolic-slope": slope, "linear-program": polytope,
  })[id](data, ui);
})();
