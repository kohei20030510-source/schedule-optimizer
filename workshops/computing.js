(function () {
  "use strict";
  const { draw, line, panel, text, palette } = window.manabi.modelCharts;
  const { bits, segmentName, extractTree } = window.manabi.csEngine;
  const controls = window.manabi.labControls;
  const [green, blue, coral] = palette;
  // 画像はファイル名やEXIFを持ち込まず、縮小後のRGBだけを既存の作業形式に乗せる。
  window.manabi.mountRaster = function (input, { el, btn, announce }) {
    const root = el("div", "edu-row cs-upload");
    const file = el("input");
    file.type = "file"; file.accept = "image/jpeg,image/png"; file.hidden = true;
    file.setAttribute("aria-label", "実験用の画像を選ぶ");
    input.hidden = true;
    const status = el("span", "hint");
    status.setAttribute("role", "status");
    let serial = 0;
    function notify(raw) {
      input.value = raw;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      status.textContent = "";
    }
    file.onchange = async () => {
      const selection = file.files[0];
      file.value = "";
      if (!selection) return;
      const ticket = ++serial, before = input.value;
      status.textContent = "読込中";
      let image;
      try {
        if (selection.size > 16000000 || !["image/jpeg", "image/png"].includes(selection.type)) throw new Error("16MB以内のJPEG・PNGを選んでください。");
        image = await createImageBitmap(selection);
        if (!input.isConnected || serial !== ticket || before !== input.value) return;
        const ratio = Math.min(1, 320 / Math.max(image.width, image.height));
        const canvas = el("canvas");
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        const { width, height } = canvas, c = canvas.getContext("2d");
        c.fillStyle = "#fff"; c.fillRect(0, 0, width, height);
        c.imageSmoothingQuality = "high";
        c.drawImage(image, 0, 0, width, height);
        const bytes = c.getImageData(0, 0, width, height).data;
        let s = "";
        for (let i = 0; i < bytes.length; i += 4) s += String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2]);
        notify(width + ":" + height + ":" + btoa(s));
        document.getElementById("run").click();
      } catch (err) {
        status.textContent = err.name === "InvalidStateError" ? "画像を読めませんでした。" : err.message;
        announce(status.textContent);
      } finally { image?.close(); }
    };
    root.append(input, file, btn("画像を選ぶ", "btn", () => file.click()), btn("見本に戻す", "bare", () => {
      serial++;
      notify("");
      document.getElementById("run").click();
    }), status);
    return root;
  };

  function cpu({ trace, initial, program }, ui) {
    const { el, btn } = ui, { pick, range, row } = controls(ui);
    const root = el("div", "edu-panel");
    const current = el("p", "edu-reading"), display = el("div", "cs-registers");
    const binary = el("div", "cs-binary");
    const selected = pick("ビット列を表示するレジスタ", Array.from({ length: 8 }, (_, i) => "R" + i), render);
    const memory = el("div", "cs-memory");
    const flag = el("p", "hint");
    const listing = el("div", "cs-list");
    const target = pick("次に停止する条件", ["次の書き込み", "次の分岐命令", "次の出力", "桁あふれ"], () => {});
    const go = range("命令の実行回数", trace.length, 1, render);
    const move = n => { go.value = n; render(); };
    function jump() {
      const tests = [s => s.write != null, s => s.source.startsWith("J"), s => s.source.startsWith("OUT"), s => s.event.includes("桁あふれ")];
      const next = trace.findIndex((s, i) => i >= Number(go.value) && tests[target.selectedIndex](s));
      if (next < 0) return ui.announce("この先に条件を満たす命令はありません。");
      move(next + 1);
    }
    function render() {
      const i = Number(go.value), s = trace[i - 1], prev = trace[i - 2];
      const regs = s?.registers ?? Array(8).fill(0), state = [...initial];
      for (let j = 0; j < i; j++) if (trace[j].write != null) state[trace[j].address] = trace[j].write;
      current.textContent = i + " / " + trace.length + "　" + (s ? s.source + "　" + s.event : "実行前");
      flag.textContent = "次のPC　" + (i < trace.length ? trace[i].current : "―") + "　比較フラグ　" + ["＜", "＝", "＞"][(s?.cmp ?? 0) + 1];
      const start = Math.max(0, Math.min(program.length - 5, (s?.current ?? 0) - 2));
      listing.replaceChildren(...program.slice(start, start + 5).map((p, j) => el("div",
        s?.current === start + j ? "active" : "", String(start + j).padStart(3, "0") + "　" + p.source)));
      display.replaceChildren(...regs.map((n, j) => {
        const cell = btn("", "", () => { selected.selectedIndex = j; render(); });
        cell.append(el("small", "", "R" + j), el("strong", "", n));
        cell.classList.toggle("changed", n !== (prev?.registers[j] ?? 0));
        cell.setAttribute("aria-pressed", String(selected.selectedIndex === j));
        return cell;
      }));
      const val = regs[selected.selectedIndex];
      binary.textContent = bits(val).match(/..../g).join(" ") + "　0x" + (val & 65535).toString(16).toUpperCase().padStart(4, "0");
      memory.replaceChildren(...state.map((value, k) => {
        const cell = el("span", k === s?.address ? "changed" : "");
        cell.append(el("small", "", "[" + k + "]"), el("b", "", value));
        return cell;
      }));
    }
    root.append(current, listing, row(btn("前へ", "btn", () => move(+go.value - 1)), go,
      btn("次へ", "btn", () => move(+go.value + 1))), row(target, btn("条件まで進む", "btn", jump), btn("先頭", "bare", () => move(0))),
      flag, display, row(selected, binary), el("p", "hint", "橙は値が変わったレジスタとアクセスした番地です。"), memory);
    render();
    return root;
  }

  function dispatcher({ results }, ui) {
    const { el, btn } = ui, { range, pick, row, download } = controls(ui);
    const root = el("div", "edu-panel"), figure = el("div"), reading = el("p", "edu-reading"), waits = el("p", "hint");
    const mode = pick("スケジューリング方式", results.map(r => r.name), reset);
    const step = range("実行区間", 0, 0, render);
    function reset() {
      step.max = results[mode.selectedIndex].timeline.length - 1;
      step.value = 0;
      render();
    }
    function render() {
      const { tasks, timeline, name } = results[mode.selectedIndex];
      const k = Number(step.value), current = timeline[k];
      const from = Math.max(0, Math.min(k - 6, timeline.length - 14));
      const segments = timeline.slice(from, from + 14);
      const a = segments[0].start, b = segments.at(-1).end;
      const X = t => 106 + (t - a) * 527 / (b - a);
      const groups = [...new Set(segments.map(segmentName))];
      const svg = panel(name + "　時刻 " + a + "〜" + b, groups.length * 41 + 128);
      const Y = i => 68 + 41 * i;
      groups.forEach((id, i) => {
        text(svg, 96, Y(i) + 18, id, "#23483f", "end", id.length > 8 ? 11 : 15);
        draw(svg, "rect", { x: 106, y: Y(i), width: 527, height: 28, fill: "#eff4f6" });
      });
      segments.forEach((s, j) => {
        const id = segmentName(s), i = groups.indexOf(id);
        const color = s.task ? palette[tasks.findIndex(t => t.id === id) % palette.length] : "#899798";
        const rect = draw(svg, "rect", { x: X(s.start), y: Y(i), width: Math.max(.9, X(s.end) - X(s.start)), height: 28,
          fill: color, stroke: s === current ? "#172d37" : "white", "stroke-width": s === current ? 3 : .6 });
        draw(rect, "title", {}, id + "　" + s.start + "〜" + s.end);
        rect.onclick = () => { step.value = from + j; render(); };
      });
      const t0 = current.start;
      line(svg, X(t0), 51, X(t0), Y(groups.length), coral, 2);
      text(svg, X(t0), 58, t0, coral);
      for (let i = 0; i <= 4; i++) text(svg, X(a + (b - a) * i / 4), Y(groups.length) + 13, a + (b - a) * i / 4);
      figure.replaceChildren(svg);
      reading.textContent = (k + 1) + " / " + timeline.length + "　" + segmentName(current) + "　" + t0 + "〜" + current.end;
      const waiting = tasks.filter(t => t.arrival <= t0 && t.end > t0 && current.task !== t.id);
      waits.textContent = "区間開始時の待機中　" + (waiting.map(t => t.id).join("、") || "なし");
    }
    const move = d => { step.value = Number(step.value) + d; render(); };
    root.append(row(mode, download("dispatch", () => figure.firstChild)), figure, reading, waits,
      row(btn("前の区間", "btn", () => move(-1)), step, btn("次の区間", "btn", () => move(1))),
      el("p", "hint", "横軸は時刻。枠のある区間が選択中です。前後を含め最大14区間を表示し、灰色で切替と待機を示します。棒を押して選択できます。"));
    reset();
    return root;
  }

  function forest(data, ui) {
    const { root: start, words, cells } = data;
    const { el, btn } = ui, { row, download } = controls(ui);
    const root = el("div", "edu-panel"), figure = el("div", "cs-scroll"), grid = el("div", "cs-scroll");
    const reading = el("p", "edu-reading");
    const symbol = el("select");
    symbol.setAttribute("aria-label", "根の記号");
    symbol.onchange = () => { rank.value = "1"; show(); };
    const rank = el("input"), count = el("span");
    rank.setAttribute("aria-label", "木の番号"); rank.inputMode = "numeric"; rank.maxLength = 120;
    const controlsRow = row(symbol, rank, count, btn("木を開く", "btn", show), btn("次の木", "btn", () => {
      const current = /^\d+$/.test(rank.value) ? BigInt(rank.value) : 0n;
      rank.value = String(current % BigInt(selected().count) + 1n);
      show();
    }));
    let index;
    const buttons = [];
    function choose(i) {
      index = i;
      const cell = cells[i];
      symbol.replaceChildren(...cell.trees.map(t => new Option(t.head, t.head)));
      if (cell.trees.some(t => t.head === start)) symbol.value = start;
      rank.value = "1";
      controlsRow.hidden = !cell.trees.length;
      show();
    }
    function selected() { return cells[index].trees[symbol.selectedIndex]; }
    function show() {
      const cell = cells[index], node = selected();
      figure.replaceChildren();
      buttons.forEach((b, i) => { b.setAttribute("aria-pressed", String(i === index)); b.classList.remove("branch"); });
      reading.textContent = (cell.i + 1) + "〜" + (cell.i + cell.length) + "語目　" + words.slice(cell.i, cell.i + cell.length).join(" ");
      if (!node) { reading.textContent += "　導出なし"; return; }
      count.textContent = "/ " + node.count;
      if (!/^\d+$/.test(rank.value) || BigInt(rank.value) < 1n || BigInt(rank.value) > BigInt(node.count)) {
        reading.textContent = "木の番号は1〜" + node.count + "です。";
        return;
      }
      const tree = extractTree(data, index, node.head, rank.value);
      const height = t => t.children ? 1 + Math.max(...t.children.map(height)) : 1;
      const depth = height(tree);
      const gap = Math.max(100, ...words.slice(cell.i, cell.i + cell.length).map(w =>
        Array.from(w).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 9 : 16), 20)));
      const width = Math.max(308, gap * cell.length);
      const svg = draw(null, "svg", { role: "img", "aria-label": "構文木", viewBox: "0 0 " + width + " " + (depth * 63 + 58),
        width, height: depth * 63 + 58, "font-family": "sans-serif", stroke: "none" });
      draw(svg, "rect", { width, height: depth * 63 + 58, fill: "#fff" });
      function drawTree(t, level) {
        buttons[t.index].classList.add("branch");
        const x = (t.from - cell.i + t.length / 2) * width / cell.length, y = 32 + level * 63;
        if (t.children) {
          for (const child of t.children) {
            const cx = (child.from - cell.i + child.length / 2) * width / cell.length;
            line(svg, x, y + 14, cx, y + 49, "#76a6a0", 2);
            drawTree(child, level + 1);
          }
        } else {
          line(svg, x, y + 15, x, 11 + depth * 63, "#b9c7d2", 1.5, "4 4");
          text(svg, x, 34 + depth * 63, t.token, blue, "middle", 16);
        }
        draw(svg, "rect", { x: x - 38, y: y - 15, width: 76, height: 30, rx: 9, fill: t === tree ? coral : green });
        text(svg, x, y + 5, t.name, "#fff");
      }
      drawTree(tree, 0);
      figure.append(svg);
    }
    let at = 0;
    for (let n = 1; n <= words.length; n++) {
      const line = el("div", "cs-chart-row");
      for (let i = 0; i + n <= words.length; i++) {
        const key = at++, c = cells[key];
        const b = btn("", "", () => choose(key));
        b.append(el("small", "", (i + 1) + "〜" + (i + n)), el("span", "", c.trees.map(t => t.head).join(" ") || "―"));
        b.title = words.slice(i, i + n).join(" ");
        buttons.push(b); line.append(b);
      }
      grid.prepend(line);
    }
    root.append(reading, controlsRow, figure, row(btn("文全体", "btn", () => choose(cells.length - 1)),
      download("parse-tree", () => figure.firstChild)),
      el("p", "hint", "下の表で語の範囲を選べます。緑のマスは表示中の木で使った区間です。図や表が大きいときは縦横にスクロールできます。"), grid);
    choose(cells.length - 1);
    return root;
  }

  function paletteLab({ source, variants, colors, codes }, ui) {
    const { el, btn, save } = ui, { row, range, pick } = controls(ui);
    const { width, height, rgb } = source;
    const root = el("div", "edu-panel");
    const canvas = el("canvas", "cs-raster"), read = el("p", "edu-reading");
    canvas.width = width; canvas.height = height;
    canvas.setAttribute("aria-label", "原画像と減色の境界");
    const ctx = canvas.getContext("2d");
    const swatches = el("div", "cs-colors");
    const method = pick("処理方法", ["最近色で置換", "誤差拡散"], () => { view(); rebuild(); });
    method.selectedIndex = 1;
    const split = range("原画像との境界（%）", 100, 40, view);
    // 画像保存では比較境界を描かず、選択中の方式で全画素を書き出す。
    function pixels(c, x0) {
      const buffer = c.createImageData(width, height);
      const { indices } = variants[method.selectedIndex];
      for (let i = 0; i < indices.length; i++) {
        const x = i % width, color = colors[indices[i]];
        for (let j = 0; j < 3; j++) buffer.data[4 * i + j] = x < x0 ? rgb[3 * i + j] : color[j];
        buffer.data[4 * i + 3] = 255;
      }
      c.putImageData(buffer, 0, 0);
    }
    function view() {
      const x = Math.round(split.value * width / 100);
      pixels(ctx, x);
      if (x > 0 && x < width) { ctx.fillStyle = "white"; ctx.fillRect(x, 0, 1, height); }
      const info = variants[method.selectedIndex];
      read.textContent = "左が元画像 " + split.value + "%　／　右が処理後　平均二乗誤差 " + info.mse;
    }
    function rebuild() {
      swatches.replaceChildren(...codes.map((code, i) => {
        const button = btn("", "btn", () => {
          // 抽出した全色は専用ボタンで適用し、単色は記号だけ選択できる。
          selection.value = code;
          selection.focus(); selection.select();
        });
        const sample = draw(null, "svg", { viewBox: "0 0 16 16", "aria-hidden": true });
        draw(sample, "rect", { width: 16, height: 16, rx: 3, fill: code, stroke: "none" });
        button.append(sample, code);
        button.title = variants[method.selectedIndex].usage[i] + "画素";
        return button;
      }));
    }
    const selection = el("input");
    selection.readOnly = true; selection.value = codes[0]; selection.setAttribute("aria-label", "選択色のHEX");
    const apply = btn("全色を指定色に反映", "btn", () => {
      document.getElementById("field-swatches").value = codes.join(" ");
      document.getElementById("field-method").value = "fixed";
      document.getElementById("field-colors").value = colors.length;
      document.getElementById("run").click();
    });
    apply.disabled = colors.length < 2;
    function download() {
      const result = el("canvas"); result.width = width; result.height = height;
      pixels(result.getContext("2d"), 0);
      const tag = method.selectedIndex ? "dither" : "nearest";
      result.toBlob(blob => { if (blob) save(tag + ".png", blob, "image/png"); });
    }
    canvas.onclick = e => {
      const box = canvas.getBoundingClientRect();
      const imageWidth = Math.min(box.width, box.height * width / height);
      split.value = (e.clientX - box.left - (box.width - imageWidth) / 2) * 100 / imageWidth;
      view();
    };
    root.append(row(method, btn("処理後をPNG保存", "btn", download)), canvas, read, row(split),
      el("p", "hint", "境界は図を押しても動かせます。色を押すと記号を選択できます。PNGには処理後の画像だけを含めます。"),
      swatches, row(selection, apply));
    view(); rebuild();
    return root;
  }
  const views = { "chip-step": cpu, "os-dispatch": dispatcher, "parse-forest": forest, "pixel-palette": paletteLab };
  window.manabi.computingView = (id, data, ui) => views[id](data, ui);
})();
