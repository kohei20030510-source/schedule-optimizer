(function () {
  "use strict";
  const { draw, line, text, panel, palette, fmt } = window.manabi.modelCharts;
  const [green, blue, coral] = palette;
  function controls({ el, btn, save }) {
    function pick(label, names, onChange) {
      const control = el("select");
      control.setAttribute("aria-label", label);
      control.replaceChildren(...names.map((name, i) => new Option(name, i)));
      control.onchange = () => onChange(control.selectedIndex);
      return control;
    }
    function range(label, max, start, update) {
      const input = el("input");
      input.setAttribute("aria-label", label);
      input.type = "range";
      input.min = "0"; input.max = max; input.value = start;
      input.oninput = () => update(Number(input.value));
      return input;
    }
    function download(name, current) {
      return btn("図をSVG保存", "btn screen", () => {
        const svg = current();
        if (svg) save(name + ".svg", new XMLSerializer().serializeToString(svg), "image/svg+xml;charset=utf-8");
      });
    }
    function row(...items) {
      const wrap = el("div", "edu-row screen");
      wrap.append(...items);
      return wrap;
    }
    return { pick, range, download, row };
  }
  window.manabi.labControls = controls;

  function booklets({ versions, seed }, ui) {
    const { el, btn, save } = ui, { row, pick } = controls(ui);
    const root = el("div", "edu-panel screen");
    const preview = el("div", "edu-preview"), key = el("p", "edu-reading");
    const tab = pick("冊子の版", versions.map(f => f.name + "版"), render);
    const chosen = () => versions[tab.selectedIndex];
    function paper(f) {
      const page = el("section", "edu-paper");
      page.append(el("h3", "", "解答用問題冊子　" + f.name + "版　No. " + seed),
        el("p", "", "受験ID　　　　　　　　　　得点　　　　　／ " + f.questions.length));
      f.questions.forEach((q, i) => {
        const box = el("div", "edu-item");
        box.append(el("p", "", "問" + (i + 1) + "　" + q.body));
        const list = el("div", "edu-options");
        q.answers.forEach((a, k) => list.append(el("span", "", "ABCDE"[k] + ".　" + a)));
        box.append(list);
        page.append(box);
      });
      return page;
    }
    function render() {
      preview.replaceChildren(paper(chosen()));
      key.textContent = chosen().name + "版の正解　" + chosen().key;
    }
    function printForms(versions) {
      const stack = el("div", "edu-print");
      stack.append(...versions.map(paper));
      document.body.append(stack);
      window.addEventListener("afterprint", () => stack.remove(), { once: true });
      window.print();
      if (!matchMedia("print").matches) stack.remove();
    }
    root.append(row(tab, btn("この版を配布用に印刷", "btn", () => printForms([chosen()])),
      btn("全版を配布用に印刷", "btn", () => printForms(versions))), preview, key,
      row(btn("この版の問題文を保存", "btn", () => {
        save("form-" + chosen().name + "-" + seed + ".txt", preview.innerText, "text/plain;charset=utf-8");
      })), el("p", "hint", "配布用の印刷・問題文保存には正解と成績を含みません。上の通常印刷は講師用です。"));
    render();
    return root;
  }

  function equate({ curve, at, maxA, maxB }, ui) {
    const { el } = ui, { range, download, row } = controls(ui);
    const root = el("div", "edu-panel"), reading = el("output", "edu-reading");
    const svg = panel("得点換算と再標本化の中央95%　（点）", 410);
    const X = a => 62 + 563 * a / maxA, Y = b => 344 - 280 * b / maxB;
    for (let i = 0; i <= 4; i++) {
      const a = i * maxA / 4, b = i * maxB / 4;
      line(svg, X(a), 64, X(a), 344, "#e2e9e7");
      line(svg, 62, Y(b), 625, Y(b), "#e2e9e7");
      text(svg, X(a), 369, a);
      text(svg, 53, Y(b) + 5, b, "#466963", "end");
    }
    const pts = (data, j) => data.map(p => X(p[0]) + "," + Y(p[j])).join(" ");
    draw(svg, "polygon", { points: pts(curve, 3) + " " + pts(curve.toReversed(), 4), fill: "#bee9e2", opacity: .76 });
    line(svg, X(0), Y(0), X(maxA), Y(maxB), blue, 2, "6 6");
    draw(svg, "polyline", { points: pts(curve, 2), fill: "none", stroke: green, "stroke-width": 3 });
    text(svg, 340, 398, "元の模試の得点（点）");
    const cursor = draw(svg, "g", {});
    const slider = range("元の模試の得点", maxA, at, show);
    function show(i) {
      const [, p, b, low, high] = curve[i];
      cursor.replaceChildren();
      line(cursor, X(i), Y(0), X(i), Y(b), coral, 2);
      draw(cursor, "circle", { cx: X(i), cy: Y(b), r: 6, fill: coral, stroke: "white", "stroke-width": 2 });
      reading.textContent = i + "点 → " + b + "点　推定幅 " + low + "〜" + high + "点　下から " + p + "%";
      slider.setAttribute("aria-valuetext", reading.textContent);
    }
    svg.onclick = e => {
      const r = svg.getBoundingClientRect();
      slider.value = Math.round(((e.clientX - r.left) * 664 / r.width - 62) * maxA / 563);
      slider.oninput();
    };
    root.append(svg, reading, row(slider, download("score-link", () => svg)),
      el("p", "hint", "縦軸は換算先の得点。緑は順位による換算、青の破線は満点の比だけで換算した値です。図を押すと換算点を読めます。"));
    show(at);
    return root;
  }

  function groups({ topics, students, ranked }, ui) {
    const { el, btn, csv, save } = ui, { row, pick, download } = controls(ui);
    if (!ranked.length) return el("p", "hint", "最低人数と最低リフトを見直してください。下表で各組の人数を確認できます。");
    const root = el("div", "edu-panel");
    const lhs = r => r.lhs.map(i => topics[i]).join("＋");
    const menu = pick("誤答条件と確認項目", ranked.map((r, i) => (i + 1) + "　" + lhs(r) + " → " + topics[r.i]), render);
    const kind = pick("抽出する受験者", ["条件と対象を両方誤答", "条件だけ誤答", "対象を誤答し条件を満たさない"], render);
    const graph = el("div"), result = el("div", "edu-names");
    let selection;
    function render() {
      const r = ranked[menu.selectedIndex];
      const svg = panel("「" + Array.from(topics[r.i]).slice(0, 20).join("") + "」の誤答率", 226);
      const list = [["条件に該当", r.hit, r.given], ["非該当", Math.round(r.base * students.length) - r.hit, students.length - r.given],
        ["全員", Math.round(r.base * students.length), students.length]];
      list.forEach(([label, a, b], i) => {
        const y = i * 53 + 60;
        text(svg, 106, y + 18, label, "#365553", "end");
        draw(svg, "rect", { x: 122, y, width: 364, height: 25, rx: 3, fill: "#edf0f4" });
        if (b) draw(svg, "rect", { x: 122, y, width: 364 * a / b, height: 25, rx: 3, fill: palette[i] });
        text(svg, 498, y + 18, b ? a + "/" + b + " (" + fmt(100 * a / b, 3) + "%)" : "対象なし", "#244240", "start");
      });
      graph.replaceChildren(svg, el("p", "hint", "条件　" + lhs(r) + " をすべて誤答　／　リフト " + fmt(r.ratio, 4) + "倍"));
      selection = students.filter(p => {
        const first = (p.mask & r.mask) === r.mask, target = !!(p.mask & (1 << r.i));
        return [first && target, first && !target, !first && target][kind.selectedIndex];
      });
      result.replaceChildren(el("strong", "", selection.length + "人"), ...selection.map(s => el("span", "", s.id)));
    }
    root.append(row(menu), graph, row(kind), result, row(btn("抽出名簿をCSV保存", "btn", () => {
      const r = ranked[menu.selectedIndex];
      save("support-group.csv", csv({ headers: ["受験ID", "誤答条件", "対象項目", "抽出条件"],
        rows: selection.map(s => [s.id, lhs(r), topics[r.i], kind.selectedOptions[0].textContent]) }), "text/csv;charset=utf-8");
    }), download("error-rules", () => graph.firstChild)));
    render();
    return root;
  }

  function board({ free, steps, extent }, ui) {
    const { el, btn } = ui, { row, pick, range, download } = controls(ui);
    const { construct, commands } = window.manabi.board;
    const root = el("div", "edu-panel");
    const svg = draw(null, "svg", { role: "img", "aria-label": "動かせる幾何作図", viewBox: "0 0 600 600", "font-family": "sans-serif",
      stroke: "none", class: "geo-board" });
    const active = structuredClone(free);
    const message = el("p", "edu-reading"), distance = el("output", "edu-reading");
    const guide = el("p", "hint", "緑の点をドラッグして作図を試します。下の手順欄で命令を追加できます。「入力に反映」で移動結果を表と保存対象に反映します。");
    const status = el("p", "hint");
    status.setAttribute("role", "status");
    const scale = 277 / extent;
    const X = u => 300 + u * scale, Y = v => 300 - v * scale;
    const cursor = range("表示する作図手順", steps.length, steps.length, () => render(true));
    const current = () => Number(cursor.value);
    const shift = d => { cursor.value = current() + d; render(true); };
    let shapes = [], drag;
    const left = pick("測る始点", [], measure), right = pick("測る終点", [], measure);
    const operation = pick("追加する命令", Object.keys(commands), updateChoices);
    const first = pick("参照する図形1", [], () => {}), second = pick("参照する図形2", [], () => {});
    const branch = pick("交点の枝", ["+", "-"], () => {});
    const name = el("input");
    name.placeholder = "新しい名前";
    name.setAttribute("aria-label", "図形の名前");
    name.maxLength = 6;
    const append = btn("手順を追加", "btn", () => apply(true));
    function choose(control, type, fallback) {
      const value = control.value;
      const matching = shapes.filter(s => type === "curve" ? s.type !== "point" : s.type === type);
      control.replaceChildren(...matching.map(s => new Option(s.name, s.name)));
      if (matching.length) control.value = matching.find(s => s.name === value)?.name ?? matching[fallback]?.name ?? matching[0].name;
    }
    function updateChoices() {
      const cmd = operation.selectedOptions[0].textContent;
      const [a, b] = commands[cmd];
      choose(first, a, 0);
      choose(second, b, a === b ? 1 : 0);
      branch.hidden = cmd !== "交点";
      append.disabled = !first.options.length || !second.options.length || steps.length >= 40 || current() !== steps.length;
    }
    function measure() {
      const a = shapes.find(s => s.name === left.value), b = shapes.find(s => s.name === right.value);
      distance.textContent = a && b ? "距離 " + fmt(Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]), 7) : "";
    }
    function apply(add) {
      const changes = [...steps];
      if (add) {
        const cmd = operation.selectedOptions[0].textContent;
        if (!name.value.trim()) { status.textContent = "新しい図形の名前を入力してください。"; name.focus(); return; }
        const entry = [cmd, name.value.trim(), first.value, second.value];
        if (cmd === "交点") entry.push(branch.selectedIndex ? "-" : "+");
        changes.push(entry);
      }
      try { construct(active, changes); }
      catch (e) { status.textContent = e.message; return; }
      document.getElementById("field-points").value = active.map(s => [s.name, ...s.p].join(",")).join("\n");
      document.getElementById("field-steps").value = changes.map(s => s.join(" ")).join("\n");
      document.getElementById("run").click();
    }
    function render(rebuild) {
      const k = current();
      message.textContent = k + " / " + steps.length + "　" + (k ? steps[k - 1].join("　") : "自由点");
      const visible = steps.slice(0, k);
      status.textContent = "";
      let invalid = false;
      try { shapes = construct(active, visible); }
      catch (e) {
        // 交点が存在しないときも自由点を動かして不整合を直せるようにする。
        status.textContent = e.message;
        invalid = true;
        shapes = construct(active, []);
      }
      svg.replaceChildren();
      draw(svg, "rect", { width: 600, height: 600, fill: "#fff" });
      const tick = Math.ceil(extent / 10);
      for (let i = 0; i <= extent; i += tick) {
        for (const u of i ? [i, -i] : [0]) {
          line(svg, X(u), 0, X(u), 600, u ? "#e7eff0" : "#abc2c2");
          line(svg, 0, Y(u), 600, Y(u), u ? "#e7eff0" : "#abc2c2");
        }
      }
      text(svg, 9, 21, "1目盛 " + tick, "#516d6a", "start", 14);
      shapes.forEach((s, i) => {
        if (s.type === "point") return;
        const [a, b] = s.p, c = i === shapes.length - 1 ? coral : s.type === "circle" ? "#378b89" : blue;
        if (s.type === "circle") {
          draw(svg, "circle", { cx: X(a), cy: Y(b), r: scale * s.r, fill: "none", stroke: c, "stroke-width": 2 });
          text(svg, X(a), Y(b + s.r) - 7, s.name, c, "middle", 17);
        } else {
          const [dx, dy] = s.u;
          // 基準点を表示中心に近い位置へ移してから直線を延長する。
          const dot = a * dx + b * dy;
          const x = X(a - dx * dot), y = Y(b - dy * dot);
          line(svg, x - dx * 500, y + dy * 500, x + dx * 500, y - dy * 500, c, 2.3);
          text(svg, x + dx * 231 + dy * 14, y - dy * 231 + dx * 14, s.name, c, "middle", 17);
        }
      });
      shapes.filter(s => s.type === "point").forEach(s => {
        const [a, b] = s.p;
        const circle = draw(svg, "circle", { cx: X(a), cy: Y(b), r: s.free ? 10 : 6,
          fill: s.free ? green : coral, stroke: "white", "stroke-width": 2 });
        draw(circle, "title", {}, s.name + " (" + fmt(a) + ", " + fmt(b) + ")");
        text(svg, X(a) + (a > extent * .8 ? -16 : 15), Y(b) + (b > extent * .86 ? 21 : -11), s.name,
          "#1e4144", a > extent * .8 ? "end" : "start", 19);
      });
      if (rebuild || invalid || left.options.length !== shapes.filter(s => s.type === "point").length) {
        choose(left, "point", 0); choose(right, "point", 1);
        updateChoices();
      }
      measure();
    }
    function coordinates(e) {
      const rect = svg.getBoundingClientRect();
      return [(e.clientX - rect.left) * 600 / rect.width, (e.clientY - rect.top) * 600 / rect.height];
    }
    svg.onpointerdown = e => {
      const [x, y] = coordinates(e);
      const d = p => Math.hypot(X(p[0]) - x, Y(p[1]) - y);
      drag = active.reduce((a, b) => d(a.p) < d(b.p) ? a : b);
      if (d(drag.p) > 25) { drag = null; return; }
      svg.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    svg.onlostpointercapture = () => { drag = null; };
    svg.onpointermove = e => {
      if (!drag) return;
      const [x, y] = coordinates(e);
      const coord = v => Math.max(-extent, Math.min(extent, Number((v / scale).toFixed(2))));
      drag.p = [coord(x - 300), coord(300 - y)];
      render(false);
    };
    root.append(message, svg, row(btn("前の手順", "btn", () => shift(-1)), cursor, btn("次の手順", "btn", () => shift(1))),
      row("長さ", left, "〜", right, distance), guide,
      row(btn("入力に反映", "btn", () => apply(false)), btn("点を戻す", "btn", () => {
        active.forEach((s, i) => { s.p = free[i].p; }); render(true);
      }), download("construction", () => svg)), row(operation, first, second, branch, name, append), status);
    render(true);
    return root;
  }
  const views = { "exam-forms": booklets, "score-link": equate, "error-rules": groups, "compass-board": board };
  window.manabi.pedagogyView = (id, data, ui) => views[id](data, ui);
})();
