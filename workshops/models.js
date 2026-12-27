(function () {
  "use strict";

  const ink = "#193a37", green = "#007866", red = "#bf5321", blue = "#315dab", grey = "#667a78";
  const palette = [green, blue, red, "#9657a1", "#8b661c", "#098397", "#b22d62", "#454649"];
  const fmt = (x, digits = 5) => typeof x === "number" ? String(Number(x.toPrecision(digits))) : x;
  const short = (text, n) => Array.from(text).length > n ? Array.from(text).slice(0, n - 1).join("") + "…" : text;
  const pc = index => "PC" + (index + 1);

  function draw(svg, tag, attributes, value = "") {
    const item = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, v] of Object.entries(attributes)) item.setAttribute(name, v);
    item.textContent = value;
    if (svg) svg.append(item);
    return item;
  }
  const text = (svg, x, y, label, color = ink, anchor = "middle", size = 15) =>
    draw(svg, "text", { x, y, fill: color, "text-anchor": anchor, "font-size": size }, label);
  const line = (svg, x1, y1, x2, y2, color, width = 1, dash = "") =>
    draw(svg, "line", { x1, y1, x2, y2, stroke: color, "stroke-width": width, "stroke-dasharray": dash || "none" });
  function panel(title, height = 370) {
    const svg = draw(null, "svg", { viewBox: "0 0 664 " + height, role: "img", "aria-label": title, fill: ink,
      stroke: "none", "font-size": 15, "font-family": "sans-serif" });
    draw(svg, "rect", { width: 664, height, fill: "#fff" });
    text(svg, 20, 30, title, ink, "start", 18).setAttribute("font-weight", "bold");
    return svg;
  }

  function integerTicks(xs) {
    const steps = Math.min(xs.length - 1, 5);
    return steps ? Array.from({ length: steps + 1 }, (_, i) => xs[Math.round((xs.length - 1) * i / steps)]) : xs;
  }
  function axis(values, bounds) {
    const low = Math.min(...values), high = Math.max(...values);
    const pad = high === low ? Math.abs(high) * 0.1 || 1 : 0.09 * (high - low);
    const [min, max] = bounds || [low - pad, high + pad];
    let ticks = Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
    const offset = new Set(ticks.map(v => fmt(v, 4))).size < ticks.length ? min : 0;
    if (!offset && !bounds) {
      const raw = (max - min) / 5, scale = 10 ** Math.floor(Math.log10(raw));
      const step = scale * [1, 2, 2.5, 5, 10].find(s => s >= raw / scale);
      const first = Math.ceil(min / step), last = Math.floor(max / step);
      if (last - first >= 2) ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
    }
    return { min, max, offset, ticks, fraction: v => (v - min) / (max - min) };
  }
  function plot({ title, xName, yName, xs, ys, xBounds, yBounds, xTicks, keys = [] }) {
    const svg = panel(title);
    const x = axis(xs, xBounds), y = axis(ys, yBounds);
    const px = v => 106 + 512 * x.fraction(v);
    const py = v => 301 - 236 * y.fraction(v);
    const tick = (t, a) => fmt(Math.abs(t) < 1e-12 * (a.max - a.min) ? 0 : t - a.offset, 4);
    const caption = (name, a) => a.offset ? short(name, 14) + "（" + fmt(a.offset, 10) + "からの差）" : name;
    text(svg, 16, 55, caption(yName, y), grey, "start", 14);
    text(svg, 362, 354, caption(xName, x), grey);
    keys.forEach(([name, color], i) => {
      const pos = 654 - 102 * (keys.length - i);
      draw(svg, "circle", { cx: pos, cy: 25, r: 5, fill: color });
      text(svg, pos + 11, 30, name, ink, "start", 14);
    });
    for (const t of xTicks || x.ticks) {
      line(svg, px(t), 65, px(t), 301, "#dce5e4");
      text(svg, px(t), 325, tick(t, x), grey, "middle", 14);
    }
    for (const t of y.ticks) {
      line(svg, 106, py(t), 618, py(t), "#dce5e4");
      text(svg, 97, py(t) + 5, tick(t, y), grey, "end", 14);
    }
    if (x.min <= 0 && x.max >= 0) line(svg, px(0), 65, px(0), 301, "#9cacab");
    if (y.min <= 0 && y.max >= 0) line(svg, 106, py(0), 618, py(0), "#9cacab");
    function path(points, color, dashed = false) {
      draw(svg, "polyline", { points: points.map(([x, y]) => px(x) + "," + py(y)).join(" "), fill: "none",
        "stroke-dasharray": dashed ? "6 4" : "none", stroke: color, "stroke-width": 2.3, "stroke-linejoin": "round" });
    }
    function mark(x, y, color, name, action, active = false) {
      const cx = px(x), cy = py(y);
      if (active) draw(svg, "circle", { cx, cy, r: 9, fill: "none", stroke: color, "stroke-width": 2 });
      const dot = draw(svg, "circle", { cx, cy, r: active ? 5.7 : 4.4, fill: color, stroke: "#fff", "stroke-width": 1.1 });
      if (name) draw(dot, "title", {}, name);
      if (action) {
        dot.setAttribute("cursor", "pointer");
        dot.onclick = action;
      }
    }
    return { svg, px, py, mark, path };
  }

  // 図の表示設定だけを差し替える。学習した結果、保存データ、表は変えない。
  function view(id, modes, { el, btn, save }) {
    const root = el("figure", "model-view");
    const top = el("div", "model-modes screen");
    const options = el("div", "model-options screen");
    const frame = el("div", "model-drawing");
    frame.setAttribute("tabindex", "0");
    frame.setAttribute("aria-label", "図の表示領域");
    const detail = el("p", "model-detail");
    detail.setAttribute("aria-live", "polite");
    const foot = el("div", "model-foot");
    const note = el("figcaption", "hint");
    foot.append(note, btn("図をSVG保存", "btn screen", () => {
      const data = new XMLSerializer().serializeToString(frame.firstElementChild);
      save(id + "-" + (mode + 1) + ".svg", data, "image/svg+xml;charset=utf-8");
    }));
    root.append(top, options, frame, detail, foot);
    let mode = 0, render;
    const tabs = modes.map((name, i) => btn(name, "", () => { mode = i; refresh(); }));
    top.append(...tabs);
    const fields = [];
    function refresh() {
      tabs.forEach((b, i) => b.setAttribute("aria-pressed", String(i === mode)));
      for (const { wrapper, visible } of fields) wrapper.hidden = !visible.includes(mode);
      options.hidden = fields.every(({ wrapper }) => wrapper.hidden);
      const { svg, caption, reading } = render(mode);
      frame.replaceChildren(svg);
      detail.textContent = reading;
      note.textContent = caption;
    }
    function picker(title, labels, initial = 0, visible = [0]) {
      const wrapper = el("label", "", title);
      const select = el("select");
      select.setAttribute("aria-label", title);
      labels.forEach((name, i) => select.add(new Option(name, String(i))));
      select.selectedIndex = initial;
      wrapper.append(select);
      fields.push({ wrapper, visible });
      options.append(wrapper);
      select.onchange = refresh;
      return select;
    }
    function linkAxis(a, b) {
      let previous = a.selectedIndex;
      a.onchange = () => {
        if (a.value === b.value) b.selectedIndex = previous === a.selectedIndex ? (previous + 1) % b.length : previous;
        previous = a.selectedIndex;
        refresh();
      };
    }
    function axes(labels) {
      const a = picker("横軸", labels, 0), b = picker("縦軸", labels, 1);
      linkAxis(a, b);
      linkAxis(b, a);
      return [a, b];
    }
    function range(title, count, start, visible = [0]) {
      const wrapper = el("label", "model-slider", title);
      const control = el("input");
      control.type = "range";
      control.setAttribute("aria-label", title);
      control.min = 0;
      control.max = count - 1;
      control.value = start;
      control.oninput = refresh;
      fields.push({ wrapper, visible });
      wrapper.append(control);
      options.append(wrapper);
      return control;
    }
    function focus(control, i) {
      return () => {
        control.value = String(i);
        refresh();
      };
    }
    function build(fn) {
      render = fn;
      refresh();
      return root;
    }
    return { picker, range, axes, focus, build };
  }

  function forecast(id, d, ui) {
    const v = view(id, ["得点の推移", "検証誤差"], ui);
    const { actual, history, method } = d;
    const selected = v.range("検証する回を選択", history.length, history.length - 1, [0, 1]);
    const start = history[0][0];
    const baseline = v.picker("比較対象", method.slice(1), 0, [0, 1]);
    return v.build(mode => {
      const compare = baseline.selectedIndex + 3;
      selected.max = history.length - mode - 1;
      const i = +selected.value;
      const [session, observed, predicted] = history[i];
      selected.setAttribute("aria-valuetext", session + "回目");
      const reference = history[i][compare];
      const points = history.slice(0, history.length - mode);
      const xs = mode ? points.map(r => r[0]) : actual.map((_, j) => j + 1).concat(actual.length + 1);
      const first = points.map(r => [r[0], r[2] - (mode ? r[1] : 0)]);
      const second = points.map(r => [r[0], r[compare] - (mode ? r[1] : 0)]);
      const ys = [...first, ...second].map(r => r[1]);
      const keys = [["リッジ", green], ["比較対象", red]];
      if (!mode) keys.unshift(["実績", blue]);
      const graph = plot({ title: mode ? "予測と実績の差" : "過去の検証と次の予測", keys, xs, ys: mode ? [...ys, 0] : [...ys, ...actual],
        xName: "試験の回", xTicks: integerTicks(xs), yName: mode ? "誤差（ポイント）" : "得点率（%）" });
      const { svg, px, path, mark } = graph;
      const active = px(session);
      line(svg, active, 65, active, 301, "#a7b9b8", 1.8, "3 4");
      if (!mode) {
        path(actual.map((y, j) => [j + 1, y]), blue);
        actual.forEach((y, j) => mark(j + 1, y, blue, (j + 1) + "回目", j + 1 >= start ? v.focus(selected, j + 1 - start) : null, j + 1 === session));
      }
      path(second, red, true);
      path(first, green);
      for (const [data, color] of [[second, red], [first, green]]) {
        data.forEach(([x, y], j) => mark(x, y, color, x + "回目　" + fmt(y), v.focus(selected, j), j === i));
      }
      const stamp = mode ? "pt" : "%";
      const show = x => fmt(x - (mode ? observed : 0), 4) + stamp;
      return {
        svg,
        reading: session + "回目　" + (observed === "―" ? "次回の目安" : "実績 " + fmt(observed) + "%") +
          " ／ リッジ " + show(predicted) + " ／ " + method[compare - 2] + " " + show(reference),
        caption: mode ? "予測から実績を引いた値です。最後の点は実績がある最終回です。" :
          start + "回目から1回ずつ進めて検証。点またはスライダーで各回の値を確認できます。",
      };
    });
  }

  function contribution(d) {
    const xs = d.stats.map((_, i) => i + 1);
    const { svg, px, py, path, mark } = plot({
      title: "各主成分と累積寄与率", xName: "主成分の番号", yName: "割合（%）", xs, ys: [0, 100],
      xBounds: [0.5, xs.length + 0.5], xTicks: xs, yBounds: [0, 100], keys: [["寄与率", green], ["累積", red]],
    });
    const width = 280 / xs.length;
    d.stats.forEach(([name, , value], i) => {
      const bar = draw(svg, "rect", { x: px(i + 1) - width / 2, y: py(value), width, height: Math.max(0, py(0) - py(value)), fill: i < d.keep ? green : "#88c3b7" });
      draw(bar, "title", {}, name + "　" + fmt(value) + "%");
    });
    path(xs.map((x, i) => [x, d.stats[i][3]]), red);
    xs.forEach((x, i) => mark(x, d.stats[i][3], red, fmt(d.stats[i][3]) + "%"));
    return { svg, reading: "最初の" + d.keep + "成分で " + fmt(d.stats[d.keep - 1][3]) + "% を説明します。",
      caption: "濃い棒が復元に使う主成分です。累積寄与率は左から順に成分を増やした場合の値です。" };
  }

  function pca(id, d, ui) {
    const v = view(id, ["バイプロット", "寄与率"], ui);
    const [horizontal, vertical] = v.axes(d.axes.map((_, i) => pc(i) + (d.stats[i][1] ? "" : "（分散0）")));
    const point = v.picker("試料", d.ids, 0);
    const variable = v.picker("強調する矢印", d.names.map((name, i) => (i + 1) + "　" + name), 0);
    return v.build(mode => {
      if (mode) return contribution(d);
      const a = horizontal.selectedIndex, b = vertical.selectedIndex;
      const focus = point.selectedIndex, chosen = variable.selectedIndex;
      const xs = d.scores.map(row => row[a]), ys = d.scores.map(row => row[b]);
      const aspect = 512 / 236;
      let ry = Math.max(...xs.map(x => Math.abs(x / aspect)), ...ys.map(Math.abs)) || 1;
      ry *= 1.2;
      const rx = ry * aspect;
      const axisLabel = j => pc(j) + "（" + fmt(d.stats[j][2], 4) + "%）";
      const { svg, mark, px, py } = plot({ title: "試料の得点と変数の方向", xs, ys, xName: axisLabel(a), yName: axisLabel(b),
        xBounds: [-rx, rx], yBounds: [-ry, ry], keys: [["試料", blue], ["選択変数", red]] });
      xs.forEach((x, j) => mark(x, ys[j], blue, d.ids[j], v.focus(point, j), focus === j));
      const scale = 0.81 * ry;
      const coefficient = (axis, j) => d.stats[axis][1] ? d.axes[axis][j] : 0;
      for (const j of [...d.names.keys()].sort((i, j) => Number(i === chosen) - Number(j === chosen))) {
        const x = px(scale * coefficient(a, j)), y = py(scale * coefficient(b, j));
        if (Math.hypot(x - px(0), y - py(0)) < 1) continue;
        const angle = Math.atan2(y - py(0), x - px(0));
        const color = j === chosen ? red : "#859895";
        const group = draw(svg, "g", { cursor: "pointer" });
        group.onclick = v.focus(variable, j);
        draw(group, "title", {}, d.names[j]);
        line(group, px(0), py(0), x, y, color, j === chosen ? 2.8 : 1.7);
        for (const dir of [-0.5, 0.5]) line(group, x, y, x - 8 * Math.cos(angle + dir), y - 8 * Math.sin(angle + dir), color, 2);
        if (j === chosen) {
          const label = text(group, x + 10 * Math.sign(Math.cos(angle)), y + 3, short(d.names[j], 10), color,
            Math.cos(angle) >= 0 ? "start" : "end");
          label.setAttribute("stroke", "white");
          label.setAttribute("stroke-width", 4);
          label.setAttribute("paint-order", "stroke");
        }
      }
      return {
        svg, reading: d.ids[focus] + "　得点 (" + fmt(xs[focus]) + ", " + fmt(ys[focus]) + ") ／ " + d.names[chosen] + " の係数 (" +
          fmt(d.axes[a][chosen]) + ", " + fmt(d.axes[b][chosen]) + ")",
        caption: "矢印は固有ベクトルの係数を共通倍率 " + fmt(scale, 4) + " で表示。" +
          (d.stats[a][1] && d.stats[b][1] ? "図の2軸の変更は表の復元成分数には影響しません。" : "分散0の軸では方向を解釈できないため、その方向に矢印を伸ばしません。"),
      };
    });
  }

  function cluster(id, d, ui) {
    const v = view(id, ["散布図", "分離度", "群数の比較"], ui);
    const [horizontal, vertical] = v.axes(d.names);
    const point = v.picker("試料", d.ids, 0, [0, 1]);
    const metric = v.picker("比較する指標", ["平均シルエット", "群内二乗和"], 0, [2]);
    return v.build(mode => {
      if (mode === 2) {
        const column = metric.selectedIndex === 0 ? 2 : 1;
        const xs = d.summary.map(r => r[0]), ys = d.summary.map(r => r[column]);
        const label = metric.selectedOptions[0].textContent;
        const { svg, path, mark } = plot({ title: "クラスタ数と" + label, xName: "クラスタ数 k", yName: label, xs, ys,
          xBounds: [xs[0] - 0.4, xs.at(-1) + 0.4], xTicks: xs });
        path(xs.map((x, i) => [x, ys[i]]), green);
        const chosen = d.original.length;
        xs.forEach((x, i) => mark(x, ys[i], green, "k=" + x + "　" + fmt(ys[i]), null, x === chosen));
        return { svg, reading: "表示中の k = " + chosen + "　" + label + " " + fmt(ys[xs.indexOf(chosen)]),
          caption: column === 2 ? "平均シルエットが大きいほど、群同士が分かれている目安です。" : "群数を増やしたときの群内二乗和の減り方を見比べます。" };
      }
      const focus = point.selectedIndex;
      const reading = d.ids[focus] + "　群" + (d.labels[focus] + 1) + " ／ シルエット " + fmt(d.scores[focus], 4);
      if (mode === 1) {
        const order = [...d.ids.keys()].sort((a, b) => d.labels[a] - d.labels[b] || d.scores[b] - d.scores[a]);
        const { svg, px, py } = plot({ title: "試料ごとのシルエット", xs: order, ys: d.scores, xName: "群ごとに値が大きい順",
          yName: "シルエット", xBounds: [0.5, order.length + 0.5], yBounds: [-1, 1], xTicks: [] });
        const width = 450 / order.length;
        order.forEach((i, index) => {
          const y = py(d.scores[i]), x = px(index + 1);
          const bar = draw(svg, "rect", { x: x - width / 2, y: Math.min(py(0), y), width, height: Math.max(1, Math.abs(py(0) - y)),
            fill: palette[d.labels[i]], cursor: "pointer", stroke: focus === i ? ink : "none", "stroke-width": 2 });
          draw(bar, "title", {}, d.ids[i] + "　" + fmt(d.scores[i]));
          bar.onclick = v.focus(point, i);
          if (focus === i) text(svg, x, 324, "▲", ink);
        });
        return { svg, reading, caption: "下向きの棒は、他の群に平均距離が近い試料です。棒または試料の一覧から選んで確認できます。" };
      }
      const a = horizontal.selectedIndex, b = vertical.selectedIndex;
      const xs = d.samples.map(row => row[a]), ys = d.samples.map(row => row[b]);
      const { svg, px, py, mark } = plot({ title: "試料と各群の中心", xs, ys, xName: d.names[a], yName: d.names[b] });
      const target = d.original[d.labels[focus]];
      line(svg, px(xs[focus]), py(ys[focus]), px(target[a]), py(target[b]), grey, 1.6, "4 4");
      xs.forEach((x, i) => mark(x, ys[i], palette[d.labels[i]], d.ids[i], v.focus(point, i), i === focus));
      d.original.forEach((row, i) => {
        const x = px(row[a]), y = py(row[b]);
        const label = text(svg, x + 10, y - 6, String(i + 1), palette[i], "start", 16);
        label.setAttribute("stroke", "white");
        label.setAttribute("stroke-width", 4);
        label.setAttribute("paint-order", "stroke");
        line(svg, x, y - 8, x, y + 8, ink, 2.6).setAttribute("pointer-events", "none");
        line(svg, x - 8, y, x + 8, y, ink, 2.6).setAttribute("pointer-events", "none");
      });
      return {
        svg, reading: reading + " ／ 座標 (" + fmt(xs[focus]) + ", " + fmt(ys[focus]) + ")",
        caption: "＋と番号が群の中心です。軸は元の単位で2変数だけを表示し、分類には全変数を使います。",
      };
    });
  }

  function confusion(d) {
    const counts = d.labels.map(() => d.labels.map(() => 0));
    for (const r of d.traced) if (r.section === "検証") counts[r.actual][r.prediction]++;
    const n = d.labels.length, size = Math.min(78, 388 / n);
    const svg = panel("検証の混同行列　行が実際・列が予測", 114 + size * n);
    const maximum = Math.max(...counts.flat());
    let correct = 0;
    for (let i = 0; i < n; i++) {
      correct += counts[i][i];
      const y = 75 + i * size;
      text(svg, 156, y + size / 2 + 5, (i + 1) + " " + short(d.labels[i], 8), ink, "end");
      text(svg, 168 + (i + 0.5) * size, 63, String(i + 1));
      for (let j = 0; j < n; j++) {
        const x = 168 + j * size, count = counts[i][j], opacity = count / maximum;
        const rect = draw(svg, "rect", { x, y, width: size - 3, height: size - 3, rx: 6, fill: i === j ? green : red,
          "fill-opacity": 0.04 + 0.96 * opacity });
        draw(rect, "title", {}, d.labels[i] + " → " + d.labels[j] + "　" + count + "件");
        text(svg, x + size / 2, y + size / 2 + 5, count, opacity > 0.69 ? "white" : ink, "middle", 18);
      }
    }
    return { svg, reading: "検証データ " + counts.flat().reduce((a, b) => a + b, 0) + " 件のうち " + correct + " 件が一致",
      caption: "列と行の番号は同じ分類です。対角線は一致した件数、他は誤分類。色の濃さは件数を表します。" };
  }

  function tree(id, d, ui) {
    const v = view(id, ["判定経路", "混同行列"], ui);
    const selected = v.picker("経路をたどる試料", d.traced.map(r => r.section + "　" + r.id + "　→ " + d.labels[r.prediction]));
    return v.build(mode => {
      if (mode) return confusion(d);
      const row = d.traced[selected.selectedIndex];
      const steps = row.path.map(k => d.nodes[k]);
      const svg = panel("節点をたどる　" + short(row.id, 16), 76 + 89 * steps.length);
      const decision = [];
      steps.forEach((node, i) => {
        const top = 52 + i * 89, leaf = node.variable === undefined;
        if (i) line(svg, 189, top - 28, 189, top, green, 2);
        draw(svg, "rect", { x: 16, y: top, width: 353, height: 64, rx: 10, stroke: green, fill: leaf ? green : "#eef8f4" });
        const branch = node.index + 1 + "　";
        if (leaf) {
          text(svg, 31, top + 26, branch + "予測　" + short(d.labels[node.prediction], 14), "white", "start", 17);
          text(svg, 31, top + 49, "学習例 " + node.size + "件中 " + node.counts[node.prediction] + "件", "white", "start");
          return;
        }
        const yes = steps[i + 1].index === node.left;
        const alt = d.nodes[yes ? node.right : node.left];
        const name = d.names[node.variable];
        const test = row.row[node.variable] + (yes ? " ≤ " : " > ") + node.threshold;
        decision.push(name + " " + test);
        text(svg, 31, top + 25, branch + short(name, 16), ink, "start", 16);
        text(svg, 31, top + 48, short(test, 35), green, "start", 15);
        line(svg, 369, top + 32, 413, top + 32, grey, 1.5, "5 3");
        draw(svg, "rect", { x: 413, y: top, width: 236, height: 64, rx: 9, fill: "#edf1f3" });
        text(svg, 425, top + 25, (yes ? "超" : "以下") + "なら節点" + (alt.index + 1), grey, "start");
        text(svg, 425, top + 48, short(d.labels[alt.prediction], 8) + "　" + alt.counts[alt.prediction] + "/" + alt.size + "件", ink, "start", 14);
      });
      const observed = row.actual < 0 ? "" : " ／ 実際 " + d.labels[row.actual];
      return {
        svg, reading: row.section + "　" + row.id + "　予測 " + d.labels[row.prediction] + observed + " ／ 葉内の支持率 " + fmt(100 * row.fraction) + "%",
        caption: decision.length ? "左が通った経路、右が別の枝です。判定　" + decision.join(" → ") : "条件に合う分岐がなく、最初の節点で判定しています。",
      };
    });
  }

  function fit(id, d, ui) {
    const v = view(id, ["当てはめ", "残差", "収束の履歴"], ui);
    const cursor = v.range("推定する位置", d.curve.length, 60);
    const sample = v.picker("測定行", d.fitted.map(([x], i) => i + 1 + "　x = " + x), 0, [1]);
    return v.build(mode => {
      if (mode === 2) {
        const xs = d.trace.map((_, i) => i);
        const floor = (d.trace[0] || 1) * 1e-15;
        const ys = d.trace.map(x => Math.log10(Math.max(floor, x)));
        const { svg, path, mark } = plot({ title: "採用した試行の誤差", xs, ys, xTicks: integerTicks(xs), xName: "反復回数", yName: "重み付き残差二乗和の常用対数" });
        path(ys.map((y, i) => [i, y]), green);
        ys.forEach((y, i) => mark(i, y, green, "反復" + i + "　" + fmt(d.trace[i])));
        return { svg, reading: d.status + "　残差二乗和 " + fmt(d.trace[0]) + " → " + fmt(d.trace.at(-1)),
          caption: "二乗和は対数目盛のため " + fmt(floor, 3) + " 以下を同じ高さにそろえます。横ばいの区間は更新が進んでいない状態です。" };
      }
      const residual = mode === 1;
      const ys = d.fitted.map(r => r[residual ? 3 : 1]);
      const xs = d.fitted.map(r => r[0]);
      const profile = d.detail.length ? d.curve.concat(d.detail).sort((a, b) => a[0] - b[0]) : d.curve;
      const { svg, path, px, mark } = plot({ title: residual ? "残差と偏り" : "測定値と推定曲線", xs,
        ys: residual ? [0, ...ys] : [...ys, ...profile.map(r => r[1])], xName: "x", yName: residual ? "実測 − 回帰値" : "y",
        keys: residual ? [] : [["実測", blue], ["回帰", green]] });
      if (residual) {
        const index = sample.selectedIndex, r = d.fitted[index];
        const min = Math.min(...xs), max = Math.max(...xs);
        path([[min, 0], [max, 0]], grey, true);
        xs.forEach((x, i) => mark(x, ys[i], ys[i] >= 0 ? blue : red, (i + 1) + "行目", v.focus(sample, i), i === index));
        return { svg, reading: "実測 " + fmt(r[1]) + " ／ 回帰 " + fmt(r[2]) + " ／ 残差 " + fmt(r[3]) + " ／ 重み " + fmt(r[4]),
          caption: "0の上下に系統的な偏りやばらつきの広がりがないか、個々の点で確認してください。" };
      }
      const [x, y, se] = d.curve[Number(cursor.value)];
      cursor.setAttribute("aria-valuetext", "x = " + fmt(x));
      path(profile, green);
      line(svg, px(x), 65, px(x), 301, grey, 1.6, "3 4");
      xs.forEach((value, i) => mark(value, ys[i], blue, "実測 " + fmt(ys[i])));
      mark(x, y, green, "", null, true);
      return { svg, reading: "x = " + fmt(x) + " ／ 回帰値 " + fmt(y) + " ／ 平均応答の標準誤差 " + fmt(se),
        caption: d.status + "。スライダーで観測範囲を120等分した位置を調べられます。正確なxは詳細設定で指定できます。" };
    });
  }

  const modes = { "score-forecast": forecast, "pca-map": pca, "cluster-lab": cluster, "tree-lab": tree, "curve-fit": fit };
  window.manabi.modelCharts = { view, plot, panel, draw, line, text, short, fmt, integerTicks, palette };
  window.manabi.modelsView = (id, data, ui) => modes[id](id, data, ui);
})();
