(function () {
  "use strict";
  const { icon, csv, plainText } = window.manabi;
  const categories = {
    all: "すべて", pro: "新着30本", classroom: "塾の運営", office: "塾の事務", teaching: "授業づくり",
    study: "英語・教材", math: "数学演習", campus: "大学・工学", college: "履修・研究", engineering: "工学演習",
  };
  const { classroom, operations, study, materials, math, campus } = window.manabi;
  const sets = { classroom: classroom.concat(operations), study: study.concat(materials), math, campus };
  const collections = Object.entries(sets).map(([group, items]) => items.map(tool =>
    window.manabi.project.attach({ ...tool, group }, window.manabi[group + "Workshop"][tool.id])));
  function integratedGroup(source, group, release) {
    return window.manabi[source].map(tool => window.manabi.project.integrated({ ...tool, release }, group));
  }
  // 計算は既存の保存・比較処理を共用し、図と操作は分野別モジュールが担当する。
  function labGroup(source, group, release) {
    return integratedGroup(source, group, release).map(tool => ({ ...tool, view: window.manabi[source + "View"] }));
  }
  const programs = [
    ["branch", "office", "塾の実務"],
    ["pedagogy", "teaching", "授業・教材"],
    ["computing", "campus", "情報科学"],
    ["inference", "college", "統計・研究"],
    ["dynamics", "engineering", "工学・物理"],
  ].map(([file, group, label]) => ({
    key: "pro-" + file, label, items: labGroup(file, group, "pro-" + file),
  }));
  const advanced = [
    { key: "advanced-academy", label: "塾・演習", items: [
      ...labGroup("academy", "classroom", "advanced-academy"),
      ...labGroup("scanner", "teaching", "advanced-academy"),
    ] },
    { key: "advanced-logic", label: "数式・最適化", items: labGroup("logic", "campus", "advanced-logic") },
    { key: "advanced-models", label: "機械学習", items: labGroup("models", "college", "advanced-models") },
    { key: "advanced-physics", label: "工学実験", items: [
      ...labGroup("physics", "engineering", "advanced-physics"),
      ...labGroup("mechanism", "engineering", "advanced-physics"),
    ] },
  ];
  const additions = [
    ["school", "office", "塾の現場"],
    ["lessons", "teaching", "教科指導"],
    ["undergrad", "college", "学生生活"],
    ["research", "college", "調査・分析"],
    ["design", "engineering", "工学・設計"],
  ].map(([file, group, label]) => ({
    key: "plus-" + file, label, items: integratedGroup(file, group, "plus-" + file),
  }));
  const editions = new Map([["pro", programs], ["advanced", advanced], ["plus", additions]]);
  const parent = new Map();
  for (const [key, groups] of editions) {
    parent.set(key, key);
    for (const group of groups) parent.set(group.key, key);
  }
  const isAdvanced = group => parent.get(group) === "advanced";
  const archive = new Map([["latest", "以前に追加した17本"], ["new", "以前に追加した32本"]]);
  const previous = ["office", "teaching", "college", "engineering"].map(key => integratedGroup(key, key, "new"));
  const latest = [
    integratedGroup("desk", "office", "latest"),
    integratedGroup("seminar", "college", "latest"),
    integratedGroup("lab", "engineering", "latest"),
  ];
  collections.unshift(...previous);
  const featured = [
    { id: "meetings", group: "classroom", title: "面談管理", keywords: "三者面談 希望調整 時間割 連絡 予約",
      description: "複数の面談室で希望を調整し、確定した枠を残して再配置します。" },
    { id: "analysis", group: "study", title: "テスト分析レポート", keywords: "集計 正答率 成績 分析 採点 テスト",
      description: "答案をまとめて採点し、単元別の達成度と一人ずつの復習内容を確認します。" },
    { id: "paper", group: "math", title: "数学テスト編集室", keywords: "ミックス 問題作成 配点 解説 生成 印刷",
      description: "12分野から大問を組み合わせ、配点と解答欄を指定して印刷します。" },
    { id: "note-pdf", group: "teaching", release: "latest", title: "板書・ノートのPDF化",
      keywords: "黒板 手書き スキャン 講義ノート 授業資料 画像 写真 配布 PDF まとめる 並べ替え",
      description: "写真を回転・切り抜きして並べ、見出しとページ番号付きのA4資料を作れます。" },
  ].map(tool => ({ ...tool, studio: true }));
  const drafts = new Map();
  const tools = [...featured];
  // 既存の並びを保ち、新着は分野ごとに交互に並べる。
  for (const groups of [...Array.from(editions.values(), groups => groups.map(group => group.items)), latest, collections]) {
    const length = Math.max(...groups.map(group => group.length));
    for (let i = 0; i < length; i++) {
      for (const group of groups) if (group[i]) tools.push(group[i]);
    }
  }
  const isRelease = group => parent.has(group) || archive.has(group);
  const byId = new Map(tools.map(tool => [tool.id, tool]));
  const $ = id => document.getElementById(id);
  const brand = "まなびの道具箱";
  const storeKey = "manabi-favorites-v1";
  let currentTool;
  let activeGroup = "all";
  let favoritesOnly = false;
  let lastList = "";
  let lastScroll = 0;
  let noticeTimer;

  function element(tag, className = "", text = "") {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = text;
    return el;
  }

  function button(label, className, onClick) {
    const control = element("button", className, label);
    control.type = "button";
    control.addEventListener("click", onClick);
    return control;
  }

  function announce(message) {
    clearTimeout(noticeTimer);
    $("notice").textContent = message;
    noticeTimer = setTimeout(() => { $("notice").textContent = ""; }, 3200);
  }

  function loadFavorites() {
    try {
      const ids = JSON.parse(localStorage.getItem(storeKey) || "[]");
      return new Set(ids.filter(id => byId.has(id)));
    } catch {
      return new Set();
    }
  }

  const favorites = loadFavorites();
  function favoriteButton(tool) {
    const control = button("", "mark", () => {
      if (favorites.has(tool.id)) favorites.delete(tool.id);
      else favorites.add(tool.id);
      try {
        localStorage.setItem(storeKey, JSON.stringify([...favorites]));
      } catch {
        announce("このブラウザではお気に入りは画面を閉じるまで有効です。");
      }
      $("saved-count").textContent = favorites.size;
      if (favoritesOnly && !currentTool) renderCards();
      update();
    });

    function update() {
      const saved = favorites.has(tool.id);
      control.setAttribute("aria-pressed", saved);
      control.title = tool.title + (saved ? "をお気に入りから外す" : "をお気に入りに追加");
      control.setAttribute("aria-label", control.title);
    }
    control.append(icon("bookmark"));
    update();
    return control;
  }

  function badge(tool) {
    const tile = element("span", "tile");
    tile.append(icon(tool.id));
    return tile;
  }

  function makeCard(tool) {
    const card = element("div", "card " + tool.group);
    const link = element("a");
    link.href = "#" + tool.id;
    const top = element("div", "category", categories[tool.group]);
    top.prepend(badge(tool));
    if (parent.get(tool.release) === "pro") top.append(element("span", "new-tag fresh-tag", "新着"));
    else if (isAdvanced(tool.release)) top.append(element("span", "new-tag", "応用"));
    const title = element("h2", "", tool.title);
    title.append(icon("arrow"));
    link.append(top, title, element("p", "", tool.extension?.summary ?? tool.description));
    card.append(link, favoriteButton(tool));
    return card;
  }

  const normalize = str => str.normalize("NFKC").toLowerCase();
  function renderCards() {
    const query = favoritesOnly ? "" : $("query").value.trim();
    const terms = normalize(query).split(/\s+/);
    const selected = tools.filter(tool => {
      if (favoritesOnly && !favorites.has(tool.id)) return false;
      if (editions.has(activeGroup)) {
        if (parent.get(tool.release) !== activeGroup) return false;
      } else if (isRelease(activeGroup)) {
        if (tool.release !== activeGroup) return false;
      } else if (activeGroup !== "all" && tool.group !== activeGroup) return false;
      const haystack = normalize([categories[tool.group], tool.title, tool.keywords, tool.description].join(" "));
      return terms.every(term => haystack.includes(term));
    });
    $("search-info").hidden = !query;
    $("match-count").textContent = `「${query}」の検索結果　${selected.length}件`;
    const cards = $("cards");
    const edition = parent.get(activeGroup);
    const lab = isAdvanced(activeGroup), fresh = edition === "pro";
    $("catalog").classList.toggle("pro-catalog", fresh);
    $("intro-pro").hidden = !fresh;
    $("catalog").classList.toggle("advanced-catalog", lab);
    $("hero-title").textContent = fresh ? "新着ツール" : lab ? "応用ツール" : "授業と自習の";
    $("hero-end").textContent = fresh ? "30本" : lab ? "20本" : "便利ツール";
    $("intro-text").hidden = lab || fresh;
    $("intro-advanced").hidden = !lab;
    $("archive-info").hidden = !archive.has(activeGroup) && edition !== "plus";
    $("release-title").textContent = archive.get(activeGroup) || "以前に追加した50本";
    $("new-groups").hidden = !edition;
    for (const link of $("new-groups").children) {
      link.hidden = link.dataset.edition !== edition;
      link.setAttribute("aria-current", String(link.hash === "#" + activeGroup));
    }
    const highlight = tool => tool.studio && !isRelease(activeGroup);
    $("featured").replaceChildren(...selected.filter(highlight).map(makeCard));
    cards.replaceChildren(...selected.filter(tool => !highlight(tool)).map(makeCard));
    if (selected.length) return;
    const empty = element("div", "empty");
    empty.append(icon(favoritesOnly ? "bookmark" : "search"));
    if (favoritesOnly && !favorites.size) {
      empty.append(element("h2", "", "お気に入りはまだありません"),
        element("p", "", "よく使うツールの右上にあるしおりを押すと、ここに表示されます。"));
      const link = element("a", "btn", "一覧を見る");
      link.href = "#home";
      empty.append(link);
    } else {
      empty.append(element("h2", "", "該当するツールが見つかりませんでした"),
        button("絞り込みを解除", "btn", () => {
          $("query").value = "";
          chooseGroup("all");
        }));
    }
    cards.append(empty);
  }

  function chooseGroup(group) {
    if (!favoritesOnly && (isRelease(group) || isRelease(activeGroup))) {
      lastList = isRelease(group) ? group : "home";
      history.replaceState(null, "", "#" + lastList);
    }
    setGroup(group);
  }

  function setGroup(group) {
    activeGroup = group;
    for (const control of $("filters").children) {
      control.setAttribute("aria-pressed", control.dataset.group === (parent.get(group) ?? group));
    }
    renderCards();
  }

  function buildField(field) {
    const block = element("div", "field");
    const { key, type, label, hint, optional, options, rows, placeholder, min, max } = field;
    const caption = element("label", "", label);
    caption.htmlFor = "field-" + key;
    if (optional) caption.append(element("span", "", "任意"));
    const input = element(type === "select" || type === "textarea" ? type : "input");
    if (input.tagName === "INPUT") input.type = type;
    if (rows) input.rows = rows;
    if (placeholder) input.placeholder = placeholder;
    if (type === "number") input.step = field.step ?? "any";
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
    if (options) for (const [value, text] of options) input.add(new Option(text, value));
    input.required = !optional;
    input.id = caption.htmlFor;
    input.name = key;
    input.autocomplete = "off";
    if (field.raster) block.append(caption, window.manabi.mountRaster(input, ui));
    else if (input.tagName === "TEXTAREA") {
      const row = element("div", "row input-title");
      const loadText = button("ファイル入力", "bare", () => work.importText(input, field));
      loadText.setAttribute("aria-label", label + "にファイルから入力");
      row.append(caption, loadText);
      block.append(row, input);
    } else block.append(caption, input);
    if (hint) {
      const help = element("p", "hint", hint);
      help.id = "hint-" + key;
      input.setAttribute("aria-describedby", help.id);
      block.append(help);
    }
    return block;
  }

  function validateFields() {
    for (const field of currentTool.fields) {
      const input = $("field-" + field.key);
      const value = input.value.trim();
      const limit = field.maxLength ?? 10000;
      let message;
      if (input.validity.badInput) message = "正しい形式で入力してください。";
      else if (input.required && !value) message = "入力してください。";
      else if (input.value.length > limit) {
        message = `入力の上限は${limit.toLocaleString("ja-JP")}文字です。内容を短くしてください。`;
      }
      else if (input.validity.rangeOverflow || input.validity.rangeUnderflow) {
        message = `${field.min}～${field.max}の範囲で入力してください。`;
      } else if (!input.validity.valid) {
        message = field.step === 1 ? "整数で入力してください。" : "入力内容を確認してください。";
      }
      if (message) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
        throw new Error("「" + field.label + "」の入力欄　" + message);
      }
    }
  }

  function save(filename, data, type) {
    const link = element("a");
    link.href = URL.createObjectURL(new Blob([data], { type }));
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }

  function download(table, index) {
    save(`${currentTool.id}-${index + 1}.csv`, csv(table), "text/csv;charset=utf-8");
  }

  function backup(id, data) {
    const payload = JSON.stringify({ app: "manabi-tools", id, version: 1, data }, null, 2);
    save(`manabi-${id}.json`, payload, "application/json;charset=utf-8");
  }

  function restore(id, read, maxMB = 5) {
    const picker = element("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      try {
        if (file.size > maxMB * 1000000) throw new Error(maxMB + " MB以内の保存ファイルを選んでください。");
        const payload = JSON.parse(await file.text());
        if (payload?.app !== "manabi-tools" || payload.id !== id || payload.version !== 1 || !payload.data) {
          throw new Error("このツールで保存したファイルを選んでください。");
        }
        if (currentTool?.id !== id) return;
        read(payload.data);
      } catch (error) {
        announce(error instanceof SyntaxError ? "JSON形式の保存ファイルを選んでください。" : error.message);
      }
    };
    picker.click();
  }

  const ui = { el: element, btn: button, icon, announce, save, csv, backup, restore };

  const recording = window.manabi.recording(ui);
  const work = window.manabi.workspace({ ...ui, clear: clearResult, show: showResult });

  function resultTable(table, index) {
    const section = element("section", "sheet");
    const top = element("div", "row");
    const visible = { ...table };
    const save = button("CSV保存", "bare", () => download(visible, index));
    save.prepend(icon("csv"));
    const title = table.title || currentTool.title;
    if (table.title) top.append(element("h4", "", table.title));
    save.setAttribute("aria-label", title + "をCSV保存");
    top.append(save);
    section.append(top);
    const wrap = element("div", "table-scroll");
    const grid = element("table");
    const head = grid.createTHead().insertRow();
    for (const heading of table.headers) {
      const cell = element("th", "", heading);
      cell.scope = "col";
      head.append(cell);
    }
    const body = grid.createTBody();
    const lines = table.rows.map(row => {
      const tr = body.insertRow();
      for (const cell of row) tr.insertCell().textContent = cell;
      return tr;
    });
    if (table.rows.length >= 8) {
      const filter = element("div", "row-filter screen");
      const search = element("input");
      search.type = "search";
      search.autocomplete = "off";
      search.placeholder = "この表を絞り込む";
      search.setAttribute("aria-label", title + "を絞り込む");
      const info = element("span");
      info.setAttribute("role", "status");
      const haystacks = table.rows.map(row => normalize(row.join(" ")));
      search.oninput = () => {
        const terms = normalize(search.value.trim()).split(/\s+/);
        visible.rows = table.rows.filter((row, i) => {
          lines[i].hidden = !terms.every(term => haystacks[i].includes(term));
          return !lines[i].hidden;
        });
        info.textContent = visible.rows.length + " / " + lines.length + "行　表の出力は表示中の行のみ";
      };
      search.oninput();
      filter.append(search, info);
      section.append(filter);
    }
    wrap.append(grid);
    section.append(wrap);
    return { section, visible };
  }

  function barChart({ title, rows, unit, minimumScale = 1 }) {
    const figure = element("figure", "work-bars");
    figure.append(element("figcaption", "", title));
    const max = Math.max(minimumScale, ...rows.map(([, n]) => n));
    for (const [label, number] of rows) {
      const line = element("div");
      const bar = element("progress");
      bar.max = max;
      bar.value = number;
      bar.setAttribute("aria-label", label);
      const amount = number.toLocaleString("ja-JP", { maximumSignificantDigits: 10 });
      line.append(element("span", "", label), bar, element("span", "", amount + (unit || "")));
      figure.append(line);
    }
    return figure;
  }

  async function copyResult(data, details) {
    const first = $("result").firstChild;
    const showAnswers = details.open;
    const text = plainText(data, showAnswers);
    try {
      await navigator.clipboard.writeText(text);
      announce("結果をコピーしました。");
    } catch {
      if (first !== $("result").firstChild || showAnswers !== details.open) return;
      const box = element("textarea", "manual-copy");
      box.value = text;
      box.readOnly = true;
      box.setAttribute("aria-label", "コピー用のテキスト");
      $("result").querySelector(".manual-copy")?.remove();
      $("result").prepend(box);
      box.select();
      announce("選択したテキストを手動でコピーしてください。");
    }
  }

  function resultText(text, splitQuestions, answerLines = 0) {
    const body = element("div", "body-text");
    if (splitQuestions) {
      // Keep a short question or its solution together when printing.
      const blocks = text.split(/\n\n(?=問\d+)/);
      if (blocks.length <= 6) body.classList.add("spacious");
      for (const block of blocks) {
        const question = element("p", "question", block);
        for (let i = 0; i < answerLines; i++) question.append(element("span", "writing-line"));
        body.append(question);
      }
    } else {
      body.textContent = text;
    }
    return body;
  }

  function scatter({ points, line }) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 550 280");
    svg.setAttribute("class", "scatter");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "実測値を丸、回帰直線を実線で示した散布図。値は下の表に記載。");
    const add = (tag, attrs, text = "") => {
      const node = document.createElementNS(svg.namespaceURI, tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      node.textContent = text;
      svg.append(node);
    };
    const [left, right] = line.map(point => point[0]);
    const heights = [...points, ...line].map(point => point[1]);
    const min = Math.min(...heights);
    const max = Math.max(...heights);
    const bottom = min === max ? min - 1 : min;
    const top = min === max ? max + 1 : max;
    const x = v => 90 + (v - left) / (right - left) * 410;
    const y = v => 230 - (v - bottom) / (top - bottom) * 205;
    const tick = n => Number(n.toPrecision(4)).toString();
    for (let i = 0; i <= 4; i++) {
      const px = 90 + i * 410 / 4;
      const py = 230 - i * 205 / 4;
      add("path", { d: `M90 ${py}H500 M${px} 25V230`, stroke: "#d8e2df" });
      add("text", { x: px, y: 254, "text-anchor": "middle" }, tick(left + (right - left) * i / 4));
      add("text", { x: 78, y: py + 4, "text-anchor": "end" }, tick(bottom + (top - bottom) * i / 4));
    }
    add("text", { x: 521, y: 234 }, "x");
    add("text", { x: 86, y: 13 }, "y");
    add("path", { d: `M90 ${y(line[0][1])}L500 ${y(line[1][1])}`, stroke: "#bf6420", "stroke-width": 2.5 });
    for (const [a, b] of points) add("circle", { cx: x(a), cy: y(b), r: 4.4, fill: "#166754", stroke: "#fff" });
    const figure = element("figure", "plot");
    figure.append(svg, element("figcaption", "hint", "丸は実測値、実線は回帰直線を表します。"));
    return figure;
  }

  function showResult(data) {
    const result = $("result");
    $("error").hidden = true;
    $("error").textContent = "";
    result.replaceChildren();
    $("actions").hidden = false;
    if (data.title) result.append(element("h3", "", data.title));
    if (data.answers) {
      const line = element("div", "print-only student", "日付　　　月　　　日　　　　　氏名");
      line.append(element("span"));
      result.append(line);
    }
    if (data.metrics) {
      const metrics = element("dl", "metrics");
      for (const [label, value] of data.metrics) {
        const item = element("div");
        item.append(element("dt", "", label), element("dd", "", value));
        metrics.append(item);
      }
      result.append(metrics);
    }
    if (data.exhibit) {
      const display = element("section", "lab-view");
      display.setAttribute("aria-label", currentTool.title + "の操作と表示");
      display.append(currentTool.view(currentTool.id, data.exhibit, ui));
      result.append(display);
    }
    if (data.text) result.append(resultText(data.text, currentTool.group === "math", data.answerLines));
    if (data.extract) result.append(button(data.extract, "btn screen", () => copyResult({ text: data.text }, details)));
    if (data.plot) result.append(scatter(data.plot));
    if (data.curves) {
      data.curves.forEach((chart, i) => result.append(window.manabi.visuals.graph(chart, svg =>
        save(currentTool.id + "-" + (i + 1) + ".svg", svg, "image/svg+xml;charset=utf-8"))));
    }
    if (data.truss) result.append(window.manabi.visuals.truss(data.truss, svg =>
      save(currentTool.id + ".svg", svg, "image/svg+xml;charset=utf-8")));
    if (data.cues) result.append(recording.chapters(data.cues));
    if (data.timetable) result.append(window.manabi.timetable(data.timetable, ui));
    if (data.manuscript) result.append(window.manabi.visuals.manuscript(data.manuscript));
    if (data.bars?.rows.length) result.append(barChart(data.bars));
    const tables = (data.tables || []).map(resultTable);
    result.append(...tables.map(t => t.section));
    if (data.note) result.append(element("p", "note", data.note));
    const details = element("details");
    if (data.answers) {
      const toggle = element("summary", "", "解答を表示");
      const label = currentTool.group === "math" ? data.title + "　解答" : "解答";
      details.append(toggle, element("h3", "print-only", label), resultText(data.answers, currentTool.group === "math"));
      details.ontoggle = () => {
        toggle.textContent = details.open ? "解答を閉じる" : "解答を表示";
        result.querySelector(".manual-copy")?.remove();
      };
      result.append(details, element("p", "hint screen", "解答を開くと、コピーと印刷に解答も含まれます。"));
    }
    $("copy").onclick = () => copyResult({ ...data, tables: tables.map(t => t.visible) }, details);
  }

  function clearResult(message) {
    $("work-widgets").replaceChildren();
    $("result").replaceChildren(element("p", "empty", message));
    $("actions").hidden = true;
    $("copy").onclick = null;
    $("error").hidden = true;
    $("error").textContent = "";
  }

  function calculate(interactive) {
    $("error").hidden = true;
    try {
      validateFields();
      work.run();
      if (interactive) {
        if (window.matchMedia("(max-width: 800px)").matches) $("output").scrollIntoView();
        $("result").focus({ preventScroll: true });
        announce("結果を更新しました。");
      }
    } catch (error) {
      clearResult("入力内容を修正してから、もう一度お試しください。");
      $("error").textContent = error.message;
      $("error").hidden = false;
      $("error").scrollIntoView({ block: "nearest" });
    }
  }

  function openTool(tool) {
    $("back").href = "#" + (lastList || "home");
    $("back").lastElementChild.textContent = favoritesOnly ? "お気に入りに戻る" : parent.get(lastList) === "pro" ? "新着一覧に戻る" : isAdvanced(lastList) ? "応用一覧に戻る" : "一覧に戻る";
    const head = $("tool-head");
    head.className = "row " + tool.group;
    const text = element("div");
    const heading = element("h1", "", tool.title);
    heading.tabIndex = -1;
    text.append(element("div", "category", categories[tool.group]), heading,
      element("p", "", tool.extension?.summary ?? tool.description));
    head.replaceChildren(badge(tool), text, favoriteButton(tool));
    $("studio-area").hidden = !tool.studio;
    $("simple").hidden = !!tool.studio;
    if (tool.studio) {
      if (!drafts.has(tool.id)) {
        const root = element("div", "studio " + tool.id);
        root.id = "studio";
        $("studio-area").replaceChildren(root);
        window.manabi[tool.id](root, ui);
        drafts.set(tool.id, root);
      } else {
        $("studio-area").replaceChildren(drafts.get(tool.id));
      }
      heading.focus({ preventScroll: true });
      return;
    }
    $("simple").classList.toggle("lab-workspace", !!tool.view);
    const extra = tool.extension.fields;
    $("fields").replaceChildren(...tool.fields.slice(0, tool.fields.length - extra.length).map(buildField));
    $("advanced-fields").replaceChildren(...extra.map(buildField));
    $("run").replaceChildren(tool.action, icon("arrow"));
    if (tool.id === "audio-notes") recording.mount($("fields"));
    work.open(tool);
    heading.focus({ preventScroll: true });
  }

  function route() {
    const hash = location.hash.slice(1);
    const tool = byId.get(hash);
    const returning = currentTool && !tool ? currentTool.id : "";
    if (!currentTool && tool) lastScroll = window.scrollY;
    $("studio-area").replaceChildren();
    recording.pause();
    work.close();
    $("fields").replaceChildren();
    $("advanced-fields").replaceChildren();
    clearResult("");
    currentTool = tool;
    $("workspace").hidden = !tool;
    $("catalog").hidden = !!tool;
    $("notice").textContent = "";
    $("saved").classList.toggle("active", hash === "saved");
    if (tool) {
      document.title = tool.title + " | " + brand;
      openTool(tool);
      window.scrollTo(0, 0);
      return;
    }
    $("tool-head").replaceChildren();
    favoritesOnly = hash === "saved";
    document.title = favoritesOnly ? "お気に入り | " + brand : brand + " | 授業と自習の便利ツール";
    document.querySelector(".hero").hidden = favoritesOnly;
    $("favorites-head").hidden = !favoritesOnly;
    const list = favoritesOnly ? "saved" : isRelease(hash) ? hash : "home";
    if (lastList !== list) {
      activeGroup = isRelease(list) ? list : "all";
      $("query").value = "";
      lastScroll = 0;
    }
    lastList = list;
    setGroup(activeGroup);
    if (returning) $("catalog").querySelector(`a[href="#${returning}"]`)?.focus({ preventScroll: true });
    window.scrollTo(0, returning ? lastScroll : 0);
  }

  for (const holder of document.querySelectorAll("[data-icon]")) holder.replaceWith(icon(holder.dataset.icon));
  for (const [key, label] of Object.entries(categories)) {
    const filter = button(label, "filter", () => chooseGroup(key));
    filter.dataset.group = key;
    filter.prepend(icon(key));
    $("filters").append(filter);
  }
  for (const [edition, groups] of editions) {
    for (const { key, label, items } of [{ key: edition, label: "全分野" }, ...groups]) {
      const link = element("a", "", label);
      link.href = "#" + key;
      link.dataset.edition = edition;
      if (items) link.append(element("span", "", String(items.length)));
      $("new-groups").append(link);
    }
  }
  $("saved-count").textContent = favorites.size;
  $("help").onclick = () => $("guide").showModal();
  $("discard").onclick = () => {
    if (!window.confirm("このタブの全ツールの入力・採点結果・作業履歴を消去しますか？ お気に入りと保存したファイル、クリップボードの内容は残ります。")) return;
    $("guide").close();
    recording.discard();
    drafts.clear();
    work.discard();
    $("query").value = "";
    lastScroll = 0;
    lastList = "";
    history.replaceState(null, "", "#home");
    route();
    announce("このタブの作業内容を消去しました。");
  };
  for (const close of document.querySelectorAll(".close, #guide a")) close.onclick = () => $("guide").close();
  $("query").oninput = renderCards;
  $("clear-search").onclick = () => {
    $("query").value = "";
    renderCards();
    $("query").focus();
  };
  document.addEventListener("keydown", event => {
    if (event.key === "/" && !currentTool && !favoritesOnly && !$("guide").open && event.target !== $("query")
        && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      $("query").focus();
    }
  });
  $("editor").oninput = event => {
    event.target.removeAttribute("aria-invalid");
    work.edit();
  };
  $("editor").onsubmit = event => {
    event.preventDefault();
    calculate(true);
  };
  $("print").onclick = () => window.print();
  history.scrollRestoration = "manual";
  window.addEventListener("hashchange", route);
  route();
})();
