(function () {
  "use strict";
  const maxSheets = 20;
  const maxEdge = 2200;
  const maxData = 32000000;
  const orientations = ["portrait", "landscape"];
  const sizes = { compact: [1100, 0.78], standard: [1654, 0.88], fine: [2030, 0.94] };
  const blank = () => ({ title: "", orientation: "portrait", perPage: 1, size: "standard", numbers: true, photos: [] });
  const defaults = () => ({ angle: 0, crop: [0, 0, 0, 0], mono: false });
  const thumbnails = new WeakMap();
  const jpegPrefix = "data:image/jpeg;base64,";

  // ヘッダーから画像の大きさを確認してからブラウザに展開させる。
  function dimensions(data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const fail = () => { throw new Error("JPEGかPNGの画像を選んでください。変換前のHEICは開けません。"); };
    if (data.length < 24) return fail();
    if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(12) === 0x49484452) {
      return [view.getUint32(16), view.getUint32(20)];
    }
    if (view.getUint16(0) !== 0xffd8) return fail();
    let i = 2;
    while (i + 9 <= data.length && data[i] === 255) {
      if (data[i + 1] === 255) { i++; continue; }
      const marker = data[i + 1];
      const length = view.getUint16(i + 2);
      if (length < 2 || i + 2 + length > data.length) return fail();
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) return [view.getUint16(i + 7), view.getUint16(i + 5)];
      if (marker === 0xda || marker === 0xd9) break;
      i += 2 + length;
    }
    return fail();
  }

  function validate(job) {
    const check = ok => { if (!ok) throw new Error("作業ファイルの画像または設定を確認してください。"); };
    check(job && typeof job.title === "string" && job.title.length <= 48 && !/[\x00-\x1f]/.test(job.title));
    check(orientations.includes(job.orientation) && [1, 2].includes(job.perPage) && typeof job.numbers === "boolean");
    check(typeof job.size === "string" && Object.hasOwn(sizes, job.size));
    check(Array.isArray(job.photos) && job.photos.length <= maxSheets);
    let total = 0;
    const photos = job.photos.map(item => {
      check(item && [0, 90, 180, 270].includes(item.angle) && typeof item.mono === "boolean");
      check(Array.isArray(item.crop) && item.crop.length === 4 && item.crop.every(n => Number.isInteger(n) && n >= 0 && n <= 45));
      check(typeof item.data === "string" && item.data.startsWith(jpegPrefix));
      total += item.data.length;
      if (total > maxData) throw new Error("画像の合計容量が上限を超えました。追加する枚数を減らしてください。");
      return { angle: item.angle, crop: item.crop.slice(), mono: item.mono, data: item.data };
    });
    return { title: job.title, orientation: job.orientation, perPage: job.perPage, size: job.size, numbers: job.numbers, photos };
  }

  function rotate(photo, clockwise) {
    photo.angle = (photo.angle + (clockwise ? 90 : 270)) % 360;
    if (clockwise) photo.crop.unshift(photo.crop.pop());
    else photo.crop.push(photo.crop.shift());
  }

  function fit(width, height, photo, rect) {
    const [w, h] = photo.angle % 180 ? [height, width] : [width, height];
    const [top, right, bottom, left] = photo.crop.map(n => n / 100);
    const visibleW = (1 - left - right) * w;
    const visibleH = (1 - top - bottom) * h;
    const scale = Math.min(rect.w / visibleW, rect.h / visibleH);
    const x = rect.x + (rect.w - visibleW * scale) / 2;
    const y = rect.y + (rect.h - visibleH * scale) / 2;
    return { x, y, w: visibleW * scale, h: visibleH * scale, scale,
      cx: x + (0.5 - left) * w * scale, cy: y + (0.5 - top) * h * scale };
  }

  function layout(job, edge) {
    const long = Math.round(edge * 297 / 210);
    const horizontal = job.orientation === "landscape";
    const [width, height] = horizontal ? [long, edge] : [edge, long];
    const margin = Math.round(edge * 0.045);
    const header = job.title.trim() || job.numbers ? Math.round(edge * 0.062) : 0;
    const gap = Math.round(edge * 0.025);
    const cols = horizontal ? job.perPage : 1;
    const rows = horizontal ? 1 : job.perPage;
    const w = (width - 2 * margin - (cols - 1) * gap) / cols;
    const h = (height - 2 * margin - header - (rows - 1) * gap) / rows;
    const slots = Array.from({ length: job.perPage }, (_, i) => ({
      x: margin + (i % cols) * (w + gap), y: margin + header + Math.floor(i / cols) * (h + gap), w, h,
    }));
    return { width, height, margin, header, slots };
  }

  // 紙面ごとに完成したJPEGを1枚だけ格納する。ファイル名や撮影時の付加情報は出力しない。
  function buildPdf(images, horizontal) {
    if (!images.length || images.length > maxSheets) throw new Error("画像を1〜20枚選択してください。");
    const [w, h] = horizontal ? [841.89, 595.28] : [595.28, 841.89];
    const chunks = [];
    const index = [0];
    let offset = 0;
    const encoder = new TextEncoder();
    function append(data) {
      const bytes = typeof data === "string" ? encoder.encode(data) : data;
      chunks.push(bytes);
      offset += bytes.size ?? bytes.byteLength;
    }
    function object(id, content, stream) {
      index[id] = offset;
      append(id + " 0 obj\n<< " + content);
      if (stream) {
        append(" /Length " + (stream.size ?? stream.byteLength) + " >>\nstream\n");
        append(stream);
        append("\nendstream");
      } else append(" >>");
      append("\nendobj\n");
    }
    append("%PDF-1.4\n");
    append(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object(1, "/Type /Catalog /Pages 2 0 R");
    const kids = images.map((_, i) => (3 + 3 * i) + " 0 R");
    object(2, "/Type /Pages /Count " + kids.length + " /Kids [" + kids.join(" ") + "]");
    images.forEach(({ jpeg, width, height }, i) => {
      const id = 3 + i * 3;
      object(id, "/Type /Page /Parent 2 0 R /MediaBox [0 0 " + w + " " + h +
        "] /Resources << /XObject << /PageImage " + (id + 1) + " 0 R >> >> /Contents " + (id + 2) + " 0 R");
      object(id + 1, "/Type /XObject /Subtype /Image /Width " + width + " /Height " + height +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", jpeg);
      object(id + 2, "", encoder.encode("q\n" + w + " 0 0 " + h + " 0 0 cm\n/PageImage Do\nQ"));
    });
    const start = offset;
    append("xref\n0 " + index.length + "\n0000000000 65535 f \n");
    for (const n of index.slice(1)) append(String(n).padStart(10, "0") + " 00000 n \n");
    append("trailer\n<< /Size " + index.length + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF\n");
    return new Blob(chunks, { type: "application/pdf" });
  }

  function canvas(width, height, exporting = false) {
    const paper = exporting && typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height) : document.createElement("canvas");
    paper.width = width;
    paper.height = height;
    const ctx = paper.getContext("2d", { alpha: false });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    return ctx;
  }

  // 長辺2,200pxの全画像を一覧用に同時展開せず、小さな見本だけを保持する。
  function thumbnail(photo, source) {
    const ratio = Math.min(1, 176 / Math.max(source.width, source.height));
    const ctx = canvas(Math.max(1, Math.round(source.width * ratio)), Math.max(1, Math.round(source.height * ratio)));
    ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
    thumbnails.set(photo, ctx.canvas.toDataURL("image/jpeg", 0.8));
    return photo;
  }

  async function photoFromFile(file) {
    if (file.size > 16000000) throw new Error("画像は1枚16 MB以内にしてください。");
    const [w, h] = dimensions(new Uint8Array(await file.arrayBuffer()));
    if (!w || !h || w * h > 50000000 || Math.max(w, h) > 16000) {
      throw new Error("画像を5,000万画素、長辺16,000ピクセル以内にしてください。");
    }
    const image = await createImageBitmap(file);
    try {
      const ratio = Math.min(1, maxEdge / Math.max(image.width, image.height));
      const ctx = canvas(Math.max(1, Math.round(image.width * ratio)), Math.max(1, Math.round(image.height * ratio)));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height);
      return thumbnail({ ...defaults(), data: ctx.canvas.toDataURL("image/jpeg", 0.92) }, ctx.canvas);
    } finally {
      image.close();
    }
  }

  function readPhoto(photo) {
    const encoded = photo.data.slice(jpegPrefix.length);
    let data;
    if (Uint8Array.fromBase64) data = Uint8Array.fromBase64(encoded);
    else {
      const binary = atob(encoded);
      data = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
    }
    const [w, h] = dimensions(data);
    if (!w || !h || w > maxEdge || h > maxEdge || data[0] !== 255) throw new Error("保存画像の形式が一致しません。");
    return createImageBitmap(new Blob([data], { type: "image/jpeg" }));
  }

  function paint(ctx, img, photo, rect) {
    const box = fit(img.width, img.height, photo, rect);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.translate(box.cx, box.cy);
    ctx.rotate(photo.angle * Math.PI / 180);
    ctx.scale(box.scale, box.scale);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
    if (photo.mono) {
      const x = Math.floor(box.x), y = Math.floor(box.y);
      const pixels = ctx.getImageData(x, y, Math.ceil(box.w) + 1, Math.ceil(box.h) + 1);
      const p = pixels.data;
      for (let i = 0; i < p.length; i += 4) {
        const v = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
        p[i] = p[i + 1] = p[i + 2] = v;
      }
      ctx.putImageData(pixels, x, y);
    }
  }

  const sheetCount = job => Math.ceil(job.photos.length / job.perPage);
  async function render(job, page, edge, exporting = false) {
    const { width, height, margin, header, slots } = layout(job, edge);
    const ctx = canvas(width, height, exporting);
    if (header) {
      const y = margin + edge * 0.022;
      ctx.fillStyle = "#253d38";
      ctx.font = "600 " + Math.round(edge * 0.023) + "px sans-serif";
      ctx.fillText(job.title.trim(), margin, y, width - margin * 2 - (job.numbers ? edge * 0.14 : 0));
      if (job.numbers) {
        ctx.font = Math.round(edge * 0.019) + "px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText((page + 1) + " / " + sheetCount(job), width - margin, y);
      }
      ctx.fillStyle = "#9dbcb2";
      ctx.fillRect(margin, y + edge * 0.015, width - 2 * margin, Math.max(1, edge * 0.0013));
    }
    for (const [i, slot] of slots.entries()) {
      const photo = job.photos[page * job.perPage + i];
      if (!photo) break;
      const img = await readPhoto(photo);
      try { paint(ctx, img, photo, slot); } finally { img.close(); }
    }
    return ctx.canvas;
  }

  function demo() {
    const job = { ...blank(), title: "物理　斜方投射の観察", perPage: 2 };
    for (const i of [0, 1]) {
      const ctx = canvas(1120, 630);
      ctx.fillStyle = i ? "#fffdf5" : "#1e5149";
      ctx.fillRect(0, 0, 1120, 630);
      ctx.strokeStyle = i ? "#e0e5dd" : "#326259";
      ctx.lineWidth = 1.5;
      for (let y = 42; y < 630; y += 42) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1120, y); ctx.stroke();
      }
      const ink = i ? "#253d51" : "#f4f8eb";
      ctx.fillStyle = ink;
      ctx.font = "bold 41px sans-serif";
      ctx.fillText(i ? "02　測定結果をグラフで確かめる" : "01　水平方向と鉛直方向に分ける", 55, 83);
      ctx.font = "34px sans-serif";
      if (i) {
        ctx.fillText("時刻 t（s）", 75, 182);
        ctx.fillText("水平距離 x（m）", 355, 182);
        ctx.fillText("高さ y（m）", 758, 182);
        ctx.strokeStyle = "#50837c"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(62, 210); ctx.lineTo(1050, 210); ctx.stroke();
        for (let j = 0; j < 5; j++) {
          const t = j / 2;
          const y = 294 + j * 60;
          ctx.fillText(t.toFixed(1), 120, y);
          ctx.fillText((6 * t).toFixed(1), 456, y);
          ctx.fillText((9.8 * t - 4.9 * t * t).toFixed(3), 820, y);
        }
      } else {
        ctx.fillText("x = 6t", 75, 200);
        ctx.fillText("y = 9.8t − 4.9t²", 75, 274);
        ctx.fillText("最高点　t = 1 s", 75, 411);
        ctx.fillText("到達距離　12 m", 75, 485);
        ctx.strokeStyle = "#e8f4ee"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(492, 150); ctx.lineTo(492, 522); ctx.lineTo(1060, 522); ctx.stroke();
        ctx.strokeStyle = "#f2d183"; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(492, 522); ctx.quadraticCurveTo(756, -95, 1020, 522); ctx.stroke();
        ctx.fillText("y", 452, 165); ctx.fillText("x", 1048, 565);
        ctx.fillStyle = "#f2d183"; ctx.beginPath(); ctx.arc(756, 213.5, 10, 0, 2 * Math.PI); ctx.fill();
      }
      job.photos.push(thumbnail({ ...defaults(), data: ctx.canvas.toDataURL("image/jpeg", 0.92) }, ctx.canvas));
    }
    return job;
  }

  function mount(root, ui) {
    const { el, btn } = ui;
    let job = demo();
    const exampleTitle = job.title;
    let example = true;
    let selected = 0;
    let revision = 0;
    let debounce;
    let busy = false;
    const current = () => job.photos[selected];
    const page = () => Math.floor(selected / job.perPage);
    const status = el("p", "note-status");
    status.setAttribute("role", "status");
    const bar = el("div", "toolbar note-bar");
    const grid = el("div", "note-grid");
    const editor = el("section", "panel");
    const output = el("section", "panel note-output");
    grid.append(editor, output);
    root.append(bar, status, grid);

    const control = (caption, node) => {
      const label = el("label", "note-field", caption);
      label.append(node);
      return label;
    };
    const toggle = (caption, node) => {
      const label = el("label", "note-toggle");
      node.type = "checkbox";
      label.append(node, caption);
      return label;
    };
    const pick = pairs => {
      const node = el("select");
      for (const [value, text] of pairs) node.add(new Option(text, value));
      return node;
    };
    const info = el("span", "note-count");
    const sample = btn("入力例", "bare", () => {
      if (confirmDiscard()) replace(demo(), true);
    });
    const reset = btn("新規", "bare", () => {
      if (confirmDiscard()) replace(blank(), false);
    });
    const open = btn("作業を読込", "btn", () => ui.restore("note-pdf", data => {
      if (!confirmDiscard()) return;
      process("画像を確認中…", async () => {
        const next = validate(data);
        for (const photo of next.photos) {
          const img = await readPhoto(photo);
          try { thumbnail(photo, img); } finally { img.close(); }
        }
        replace(next, false);
        return "保存した写真と設定を読み込みました。";
      });
    }, 33));
    const save = btn("作業を保存", "btn", () => ui.backup("note-pdf", validate(job)));
    const pdf = btn("PDFを作成", "btn note-action", exportPdf);
    pdf.prepend(ui.icon("csv"));
    bar.append(info, sample, reset, open, save, pdf);

    const upload = el("input");
    upload.type = "file";
    upload.multiple = true;
    upload.accept = ".jpg,.jpeg,.png,image/jpeg,image/png";
    upload.hidden = true;
    upload.onchange = () => {
      addFiles([...upload.files]);
      upload.value = "";
    };
    bar.insertBefore(btn("写真を追加", "btn note-quick", () => upload.click()), pdf);
    const drop = btn("写真を選択・追加", "note-drop", () => upload.click());
    drop.prepend(ui.icon("note-pdf"));
    drop.append(el("span", "", "JPEG・PNGを複数選択、またはここにドロップ"));
    drop.ondragover = event => {
      event.preventDefault();
      if (!busy) drop.classList.add("dragging");
    };
    drop.ondragleave = () => drop.classList.remove("dragging");
    drop.ondrop = event => {
      event.preventDefault();
      drop.classList.remove("dragging");
      addFiles([...event.dataTransfer.files]);
    };
    const hint = el("p", "hint");
    const strip = el("div", "note-strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "写真の順序と選択");
    editor.append(el("h2", "", "写真と並び順"), upload, drop, hint, strip);

    const edit = el("div", "note-edit");
    const editHead = el("div", "row");
    const name = el("h3");
    const del = btn("この写真を削除", "bare note-remove", () => {
      if (!window.confirm((selected + 1) + "枚目を作業から削除しますか？")) return;
      job.photos.splice(selected, 1);
      selected = Math.max(0, Math.min(job.photos.length - 1, selected));
      refresh();
    });
    editHead.append(name, del);
    const previous = btn("前へ移動", "btn", () => move(-1));
    const next = btn("後へ移動", "btn", () => move(1));
    const actions = el("div", "toolbar");
    const turn = clockwise => { rotate(current(), clockwise); refresh(); };
    actions.append(previous, next, btn("左回転", "btn", () => turn(false)), btn("右回転", "btn", () => turn(true)));
    const crop = el("div", "note-crop");
    const sliders = ["上", "右", "下", "左"].map((side, i) => {
      const label = el("label");
      const amount = el("span");
      const field = el("input");
      field.type = "range";
      field.min = "0";
      field.max = "45";
      field.setAttribute("aria-label", side + "の切り抜き（%）");
      field.oninput = () => {
        current().crop[i] = field.valueAsNumber;
        amount.textContent = field.value + "%";
        preview();
      };
      label.append(side, field, amount);
      crop.append(label);
      return { field, amount };
    });
    const mono = el("input");
    mono.onchange = () => { current().mono = mono.checked; preview(); };
    const editFoot = el("div", "row");
    editFoot.append(toggle("この写真を白黒にする", mono), btn("編集を戻す", "bare", () => {
      Object.assign(current(), defaults());
      refresh();
    }));
    edit.append(editHead, actions, el("p", "hint", "切り抜く割合を四辺ごとに調整できます。"), crop, editFoot);
    const title = el("input");
    title.maxLength = 48;
    title.placeholder = "例　力学演習　第3回";
    title.oninput = () => { job.title = title.value; preview(); };
    const options = el("div", "note-options");
    const orientation = pick([["portrait", "A4 縦"], ["landscape", "A4 横"]]);
    const count = pick([[1, "1枚ずつ"], [2, "2枚ずつ"]]);
    const numbers = el("input");
    const size = pick([["compact", "軽量"], ["standard", "標準"], ["fine", "高精細"]]);
    options.append(control("用紙", orientation), control("1ページに", count), control("画質", size));
    options.onchange = () => {
      job.orientation = orientation.value;
      job.perPage = Number(count.value);
      job.size = size.value;
      refresh();
    };
    numbers.onchange = () => { job.numbers = numbers.checked; preview(); };
    editor.append(edit, el("h2", "note-settings", "用紙と見出し"), control("見出し（任意）", title), options,
      toggle("ページ番号を入れる", numbers),
      el("p", "hint", "作業用JSONには切り抜き前の写真も含まれます。共有には完成したPDFをお使いください。"));

    const top = el("div", "row");
    const movePage = delta => {
      selected = (page() + delta) * job.perPage;
      refresh();
    };
    const back = btn("前のページ", "bare", () => movePage(-1));
    const forward = btn("次のページ", "bare", () => movePage(1));
    const position = el("span");
    const paging = el("div", "toolbar note-paging");
    paging.append(back, position, forward);
    top.append(el("h2", "", "仕上がり"), paging);
    const viewer = el("div", "note-viewer");
    const description = el("p", "hint", "画像のPDFです。文字認識は行いません。プレビューを押すと拡大できます。");
    const zoom = el("dialog", "note-zoom");
    const closeZoom = btn("閉じる", "btn", () => zoom.close());
    zoom.append(closeZoom);
    zoom.onclose = () => zoom.querySelector("canvas")?.remove();
    output.append(top, viewer, description, zoom);

    function confirmDiscard() {
      return !job.photos.length || window.confirm("現在の写真と設定を置き換えますか？ 未保存の編集は失われます。");
    }
    function replace(nextJob, isExample) {
      status.classList.remove("warning");
      job = nextJob;
      example = isExample;
      selected = 0;
      status.textContent = "";
      refresh();
    }
    function move(delta) {
      const to = selected + delta;
      [job.photos[to], job.photos[selected]] = [current(), job.photos[to]];
      selected = to;
      refresh();
    }
    function showError(error) {
      status.textContent = error.name === "Error" ? error.message : "画像を開けません。形式と容量を確認してください。";
      status.classList.add("warning");
    }
    async function process(message, operation) {
      if (busy) return;
      busy = true;
      status.classList.remove("warning");
      status.textContent = message;
      bar.inert = grid.inert = true;
      try {
        status.textContent = await operation();
      } catch (error) {
        showError(error);
      } finally {
        busy = false;
        bar.inert = grid.inert = false;
      }
    }
    function addFiles(files) {
      if (!files.length) return;
      process("写真を読み込み中…", async () => {
        const photos = example ? [] : job.photos.slice();
        const first = photos.length;
        if (first + files.length > maxSheets) throw new Error("写真は合計20枚までです。");
        let bytes = photos.reduce((n, item) => n + item.data.length, 0);
        for (const [i, file] of files.entries()) {
          status.textContent = "読み込み中　" + (i + 1) + " / " + files.length;
          const photo = await photoFromFile(file);
          bytes += photo.data.length;
          if (bytes > maxData) throw new Error("画像が大きすぎます。追加する枚数を減らしてください。");
          photos.push(photo);
        }
        // すべて正常に読み込めたら入力例を置き換える。途中で失敗した場合は編集内容を保持する。
        if (example && job.title === exampleTitle) job.title = "";
        job.photos = photos;
        example = false;
        selected = first;
        refresh();
        return files.length + "枚を追加しました。写真を選んで順番や向きを調整できます。";
      });
    }

    function preview() {
      const id = ++revision;
      clearTimeout(debounce);
      viewer.setAttribute("aria-busy", String(!!job.photos.length));
      if (!busy && !status.classList.contains("warning")) status.textContent = "";
      if (!job.photos.length) {
        viewer.replaceChildren(el("p", "empty", "写真を選ぶと、ここに用紙のイメージが表示されます。"));
        return;
      }
      debounce = setTimeout(async () => {
        try {
          const sheet = await render(validate(job), page(), 880);
          if (revision !== id) return;
          const button = btn("", "note-sheet", async () => {
            try {
              const large = await render(validate(job), page(), 1440);
              if (revision !== id || !root.isConnected || zoom.open) return;
              zoom.append(large);
              zoom.showModal();
            } catch (error) { showError(error); }
          });
          button.setAttribute("aria-label", (page() + 1) + "ページ目の拡大表示");
          button.append(sheet);
          viewer.replaceChildren(button);
        } catch (error) {
          if (revision === id) {
            viewer.replaceChildren();
            showError(error);
          }
        } finally {
          if (revision === id) viewer.setAttribute("aria-busy", "false");
        }
      }, 60);
    }

    function refresh() {
      const n = job.photos.length;
      info.textContent = (example ? "入力例　" : "") + n + "枚 ／ " + sheetCount(job) + "ページ";
      hint.textContent = "最大20枚・1枚16 MBまで。" + (example ? "最初の追加で入力例を置き換えます。" : "写真を選ぶと編集できます。");
      save.disabled = pdf.disabled = !n;
      edit.hidden = strip.hidden = paging.hidden = description.hidden = !n;
      strip.replaceChildren(...job.photos.map((photo, i) => {
        const item = btn("", "note-thumb", () => {
          selected = i;
          refresh();
          strip.children[i].focus({ preventScroll: true });
        });
        item.setAttribute("aria-pressed", i === selected);
        item.setAttribute("aria-label", (i + 1) + "枚目を編集");
        const img = el("img");
        img.src = thumbnails.get(photo);
        img.alt = "";
        img.className = "rot-" + photo.angle;
        item.append(img, el("span", "", String(i + 1)));
        return item;
      }));
      if (n) {
        const thumb = strip.children[selected];
        strip.scrollLeft = thumb.offsetLeft - (strip.clientWidth - thumb.offsetWidth) / 2;
        name.textContent = (selected + 1) + "枚目の編集";
        previous.disabled = selected === 0;
        next.disabled = selected === n - 1;
        sliders.forEach(({ field, amount }, i) => {
          field.value = current().crop[i];
          amount.textContent = field.value + "%";
        });
        mono.checked = current().mono;
        position.textContent = (page() + 1) + " / " + sheetCount(job);
        back.disabled = !page();
        forward.disabled = page() + 1 >= sheetCount(job);
      }
      title.value = job.title;
      orientation.value = job.orientation;
      count.value = job.perPage;
      size.value = job.size;
      numbers.checked = job.numbers;
      preview();
    }

    function exportPdf() {
      process("PDFを準備中…", async () => {
        const snapshot = validate(job);
        const [edge, quality] = sizes[snapshot.size];
        const images = [];
        for (let i = 0; i < sheetCount(snapshot); i++) {
          status.textContent = "PDFを作成中　" + (i + 1) + " / " + sheetCount(snapshot);
          const sheet = await render(snapshot, i, edge, true);
          const jpeg = sheet.convertToBlob
            ? await sheet.convertToBlob({ type: "image/jpeg", quality })
            : await new Promise(resolve => sheet.toBlob(resolve, "image/jpeg", quality));
          if (!jpeg || jpeg.type !== "image/jpeg") throw new Error("画像の変換に失敗しました。画質を下げてお試しください。");
          images.push({ jpeg, width: sheet.width, height: sheet.height });
          sheet.width = 0;
        }
        const result = buildPdf(images, snapshot.orientation === "landscape");
        if (!root.isConnected) return "出力を中止しました。";
        ui.save("manabi-notes.pdf", result, "application/pdf");
        return images.length + "ページのPDFを作成しました（" + Math.ceil(result.size / 1000).toLocaleString("ja-JP") + " KB）。";
      });
    }
    refresh();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { blank, defaults, dimensions, validate, rotate, fit, layout, buildPdf };
  } else window.manabi["note-pdf"] = mount;
})();
