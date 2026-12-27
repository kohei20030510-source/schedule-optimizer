(function () {
  "use strict";
  const engine = window.manabi.sheetReader;
  const { anchors, center, bits, tag, letters } = engine;
  function template({ n, count }) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 1000 1414");
    svg.setAttribute("width", "210mm");
    svg.setAttribute("height", "297mm");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "配布用マークシート");
    function add(name, props, value) {
      const element = document.createElementNS(svg.namespaceURI, name);
      for (const [key, val] of Object.entries(props)) element.setAttribute(key, val);
      if (value != null) element.textContent = value;
      svg.append(element);
    }
    const text = (x, y, value, size = 22, align = "middle") => add("text", {
      x, y, "font-size": size, "font-family": "sans-serif", "text-anchor": align, fill: "#142621", stroke: "none",
    }, value);
    const mark = ([x, y], w) => add("rect", { x: x - w / 2, y: y - w / 2, width: w, height: w, fill: "black", stroke: "none" });
    add("rect", { width: 1000, height: 1414, fill: "#fff", stroke: "none" });
    for (const p of anchors) mark(p, 37);
    text(118, 85, "解答用紙　" + n + "問・" + count + "択", 29, "start");
    text(581, 85, "受験ID", 22);
    add("path", { d: "M630 92H874", stroke: "#36413e", "stroke-width": 2 });
    text(500, 125, "正しい記号の下の丸を、黒い鉛筆で濃く塗りつぶしてください。", 20);
    [...bits(n, count)].forEach((b, i) => { if (b === "1") mark(tag(i), 22); });
    for (let column = 0; column < Math.ceil(n / 20); column++) {
      const start = column * 20;
      for (let k = 0; k < count; k++) text(center(start, k)[0], 222, letters[k], 25);
      text(center(start, 0)[0] - 66, 222, "問", 22);
    }
    for (let q = 0; q < n; q++) {
      const [left, y] = center(q, 0);
      if (q % 2 === 0) add("rect", { x: left - 94, y: y - 24, width: 128 + (count - 1) * 62, height: 48, rx: 6, fill: "#f0f4f3", stroke: "none" });
      text(left - 66, y + 8, q + 1);
      for (let k = 0; k < count; k++) {
        add("circle", { cx: center(q, k)[0], cy: y, r: 15, stroke: "#35413f", "stroke-width": 2.2, fill: "white" });
      }
    }
    text(500, 1346, "まなびの道具箱　　四隅と上部の黒い印を消さないでください。", 18);
    return svg;
  }

  window.manabi.scannerView = function (id, config, { el, btn, save, announce }) {
    const root = el("div", "scan-view screen"), paper = template(config);
    const supply = el("div", "scan-btns");
    const preview = el("details", "scan-template");
    preview.append(el("summary", "", "配布用紙の見本"), paper);
    function printBlank() {
      const page = el("div", "scan-print");
      page.append(paper.cloneNode(true));
      document.body.append(page);
      const dispose = () => page.remove();
      window.addEventListener("afterprint", dispose, { once: true });
      window.print();
      if (page.isConnected && !matchMedia("print").matches) dispose();
    }
    supply.append(btn("白紙の用紙を印刷", "btn", printBlank), btn("用紙をSVG保存", "btn", () => {
      save("sheet-" + config.n + "-" + config.count + ".svg", new XMLSerializer().serializeToString(paper), "image/svg+xml");
    }));
    const file = el("input");
    file.type = "file";
    file.hidden = true;
    file.accept = "image/jpeg,image/png";
    const actions = el("div", "scan-btns");
    const status = el("p", "hint");
    status.setAttribute("role", "status");
    const canvas = el("canvas");
    canvas.setAttribute("aria-label", "解答用紙の四隅とマーク位置");
    const ctx = canvas.getContext("2d");
    const answer = el("input"), student = el("input");
    student.placeholder = "例 S03";
    student.autocomplete = answer.autocomplete = "off";
    student.maxLength = 24;
    answer.maxLength = config.n;
    const readout = el("div", "scan-correction");
    const review = el("div", "scan-review");
    const label = el("label", "", "受験ID");
    label.append(student);
    const text = el("label", "", "解答を確認・修正（無答は -、保留は ?）");
    text.append(answer);
    const list = el("div", "scan-picks");
    const zoom = el("canvas", "scan-strip");
    zoom.width = 576;
    zoom.height = 96;
    const diagnosis = el("p", "hint");
    const manual = btn("四隅を手動指定", "btn", () => {
      if (allowDiscard("手動で指定し直す")) startManual();
    });
    const auto = btn("自動で検出", "bare", () => {
      if (allowDiscard("再検出する")) analyze(engine.detect(image));
    });
    const instructions = el("p", "hint", "用紙を縦向きにし、四隅の黒い四角と上部の識別欄を含むように撮影します。写真は保存・送信されません。");
    actions.append(btn("答案写真を選ぶ", "btn", () => file.click()), file);
    const process = el("div", "scan-work");
    const calibration = el("div", "scan-btns");
    calibration.append(manual, auto, btn("画像を外す", "bare", () => {
      if (allowDiscard("画像を外す")) clear();
    }));
    process.append(calibration, canvas, review);
    process.hidden = true;
    const picture = el("canvas");
    const source = picture.getContext("2d", { willReadFrequently: true });
    let image, scan, chosen, corners, revision = 0;
    function allowDiscard(action) {
      if (!engine.hasPendingEdits(scan, student.value, answer.value)) return true;
      return window.confirm(action + "と、採点表に追加していない修正内容は失われます。続けますか？");
    }

    // 入力欄の変更で共通画面が再描画される前に、未登録の補正を破棄するか確認する。
    // 結果の表示が替わったら、写真を含むクロージャとイベントの参照を外す。
    const editor = document.getElementById("editor");
    const original = new Map([...editor.elements].map(field => [field, field.value]));
    const cancel = new AbortController();
    const events = { capture: true, signal: cancel.signal };
    const watcher = new MutationObserver(() => {
      if (root.isConnected) return;
      cancel.abort();
      watcher.disconnect();
    });
    watcher.observe(document.getElementById("result"), { childList: true });
    function guard(event) {
      if (!root.isConnected || allowDiscard("入力や設定を変更する")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "input" && original.has(event.target)) event.target.value = original.get(event.target);
    }
    editor.addEventListener("input", guard, events);
    editor.addEventListener("submit", guard, events);
    for (const id of ["reset", "sample", "clear-extra"]) document.getElementById(id).addEventListener("click", guard, events);

    function clear() {
      revision++;
      process.hidden = true;
      status.textContent = file.value = answer.value = student.value = "";
      image = scan = corners = null;
      canvas.width = picture.width = zoom.width = 0;
    }
    function paint() {
      ctx.drawImage(picture, 0, 0);
      const size = Math.max(2, Math.min(image.width, image.height) / 225);
      for (const [x, y] of (scan?.points || corners || [])) {
        ctx.strokeStyle = "#1598e5";
        ctx.lineWidth = size;
        ctx.strokeRect(x - size * 6, y - size * 6, size * 12, size * 12);
      }
      scan?.lines.forEach(({ bubbles }, i) => {
        const selected = answer.value[i]?.toUpperCase();
        for (const [k, { point: [x, y] }] of bubbles.entries()) {
          if (i !== chosen && selected !== "?" && selected !== letters[k]) continue;
          ctx.lineWidth = size * 0.76;
          ctx.strokeStyle = selected === "?" ? "#e05d08" : selected === letters[k] ? "#059974" : "#3e78bf";
          ctx.beginPath(); ctx.arc(x, y, size * 4, 0, 2 * Math.PI); ctx.stroke();
        }
      });
    }
    function startManual() {
      scan = null;
      corners = [];
      review.hidden = true;
      paint();
      status.textContent = "用紙の左上、右上、右下、左下の順に、黒い四角の中心を押してください。";
    }
    canvas.onclick = ev => {
      const rect = canvas.getBoundingClientRect();
      const p = [(ev.clientX - rect.left) / rect.width * image.width, (ev.clientY - rect.top) / rect.height * image.height];
      if (scan) {
        let best = Infinity, index = 0;
        scan.lines.forEach((line, i) => line.bubbles.forEach(({ point }) => {
          const delta = Math.hypot(p[0] - point[0], p[1] - point[1]);
          if (delta < best) { best = delta; index = i; }
        }));
        focus(index);
        return;
      }
      corners.push(p);
      if (corners.length === 4) analyze(corners);
      else {
        paint();
        status.textContent = "次は用紙の" + ["", "右上", "右下", "左下"][corners.length] + "の黒い四角です。";
      }
    };
    function focus(i) {
      chosen = i;
      paint();
      const line = scan.lines[i];
      diagnosis.textContent = "問" + (i + 1) + "　" + line.reason + "　" + line.bubbles.map((b, j) => letters[j] + " " + b.darkness + "%").join(" / ");
      const project = engine.transform(scan.points);
      const [left, top] = center(i, 0);
      const detail = zoom.getContext("2d");
      zoom.width = 576;
      const pixels = detail.createImageData(zoom.width, zoom.height);
      for (let y = 0; y < zoom.height; y++) for (let x = 0; x < zoom.width; x++) {
        const [u, v] = project(left - 31 + x * 62 * config.count / zoom.width, top - 25 + 50 * y / zoom.height);
        const value = image.gray[Math.floor(v) * image.width + Math.floor(u)] ?? 255;
        const k = (y * zoom.width + x) * 4;
        pixels.data[k] = pixels.data[k + 1] = pixels.data[k + 2] = value;
        pixels.data[k + 3] = 255;
      }
      detail.putImageData(pixels, 0, 0);
      for (const [index, button] of [...list.children].entries()) {
        button.setAttribute("aria-pressed", String(i === index));
        button.textContent = (index + 1) + " " + (answer.value[index] || "―");
        button.classList.toggle("scan-flag", ["?", "-"].includes(answer.value[index]));
      }
    }
    answer.onchange = () => focus(chosen);
    function analyze(points) {
      try {
        scan = engine.inspect(image, points, config);
        review.hidden = false;
        answer.value = scan.lines.map(x => x.selected).join("");
        list.replaceChildren(...scan.lines.map((_, i) => btn("", "btn", () => focus(i))));
        focus(Math.max(0, answer.value.search(/[?-]/)));
        status.textContent = "読み取りました。番号を押すと該当行を拡大できます。すべての解答を原本と照合してください。";
      } catch (e) {
        startManual();
        status.textContent = e.message + " 黒い四角を左上から時計回りに押してください。";
      }
    }
    file.onchange = async () => {
      const selected = file.files[0];
      if (!selected) return;
      file.value = "";
      if (!allowDiscard("別の写真を開く")) return;
      const serial = ++revision;
      status.textContent = "画像を読み込んでいます。";
      let bitmap;
      try {
        if (selected.size > 16e6 || !["image/jpeg", "image/png"].includes(selected.type)) throw new Error("16MB以下のJPEGまたはPNGを選択してください。");
        bitmap = await createImageBitmap(selected);
        if (!root.isConnected || serial !== revision) return;
        const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
        if (Math.min(bitmap.width, bitmap.height) * scale < 360) throw new Error("解答用紙を大きく、鮮明に撮影してください。");
        canvas.width = picture.width = Math.round(scale * bitmap.width);
        canvas.height = picture.height = Math.round(scale * bitmap.height);
        const { width, height } = picture;
        source.fillStyle = "#fff";
        source.fillRect(0, 0, width, height);
        source.drawImage(bitmap, 0, 0, width, height);
        const rgba = source.getImageData(0, 0, width, height).data;
        const gray = new Uint8ClampedArray(width * height);
        for (let j = 0, i = 0; j < gray.length; j++, i += 4) gray[j] = (rgba[i] + 2 * rgba[i + 1] + rgba[i + 2]) / 4;
        image = { gray, width, height };
        student.value = "";
        process.hidden = false;
        analyze(engine.detect(image));
      } catch (error) {
        if (serial !== revision) return;
        clear();
        status.textContent = error.name === "InvalidStateError" ? "画像を開けません。別の写真を選んでください。" : error.message;
      } finally {
        bitmap?.close();
      }
    };
    function accept() {
      const code = student.value.trim(), marks = answer.value.trim().normalize("NFKC").toUpperCase();
      const destination = document.getElementById("field-responses");
      try {
        destination.value = engine.appendResponse(destination.value, code, marks, config);
      } catch (error) {
        status.textContent = error.message;
        if (error.message.includes("受験ID")) student.focus();
        else answer.focus();
        return announce(error.message);
      }
      cancel.abort();
      destination.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("run").click();
    }
    const correction = el("div", "scan-btns");
    for (const mark of letters.slice(0, config.count) + "-?") {
      correction.append(btn(mark, "btn", () => {
        if (answer.value.length !== config.n) return announce("解答の文字数を確認してください。");
        const array = [...answer.value];
        array[chosen] = mark;
        answer.value = array.join("");
        focus(Math.min(chosen + 1, config.n - 1));
      }));
    }
    readout.append(text, label,
      el("p", "hint", "受験IDと修正した解答は、採点表に追加して初めて［作業を保存］の対象になります。追加前に画面を離れると消えます。"),
      btn("この答案を採点表に追加", "btn primary", accept));
    review.append(list, diagnosis, zoom, correction, readout);
    root.append(supply, preview, instructions, actions, status, process);
    return root;
  };
})();
