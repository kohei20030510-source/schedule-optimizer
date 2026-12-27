(function () {
  "use strict";

  const math = typeof module !== "undefined" && module.exports ? require("../tools/math.js") : window.manabi.math;
  const byId = new Map(math.map(t => [t.id, t]));
  const maxSections = 12;
  const maxSeed = 999999;
  const spaces = [["none", "なし"], ["short", "1行"], ["medium", "3行"], ["long", "6行"]];
  const topicName = id => byId.get(id).title.replace(/の問題作成$/, "");
  const formatOptions = topic => byId.get(topic).fields.find(field => field.key === "kind").options;
  const topics = math.map(t => [t.id, topicName(t.id)]);

  function sample() {
    return {
      title: "数学　単元別確認テスト",
      seed: 128,
      minutes: 20,
      sections: [
        { uid: 1, topic: "equations", kind: "mixed", count: 3, points: 5, space: "medium" },
        { uid: 2, topic: "quadratics", kind: "mixed", count: 3, points: 5, space: "medium" }
      ]
    };
  }

  function exactKeys(value, keys) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  }

  function integer(value, low, high, label) {
    if (!Number.isInteger(value) || value < low || value > high) {
      throw new Error(`${label}は${low}〜${high}の整数で指定してください。`);
    }
  }

  function validate(config) {
    if (!exactKeys(config, ["title", "seed", "minutes", "sections"])) {
      throw new Error("数学テストの設定に不足または余分な項目があります。");
    }
    if (typeof config.title !== "string" || !config.title.trim() || config.title.length > 40
      || /[\x00-\x1f\x7f\u2028\u2029]/.test(config.title)) {
      throw new Error("タイトルは改行を含めず、1〜40文字で入力してください。");
    }
    integer(config.seed, 1, maxSeed, "プリント番号");
    integer(config.minutes, 1, 300, "試験時間（分）");
    if (!Array.isArray(config.sections) || config.sections.length < 1 || config.sections.length > maxSections) {
      throw new Error(`大問を1〜${maxSections}個設定してください。`);
    }
    const ids = new Set();
    for (const [index, section] of config.sections.entries()) {
      const label = `大問${index + 1}の`;
      if (!exactKeys(section, ["uid", "topic", "kind", "count", "points", "space"])) {
        throw new Error(label + "設定項目が正しくありません。");
      }
      integer(section.uid, 1, maxSections, label + "管理番号");
      if (ids.has(section.uid)) throw new Error("大問の管理番号が重複しています。");
      ids.add(section.uid);
      if (!byId.has(section.topic)) throw new Error(label + "分野を選んでください。");
      if (!formatOptions(section.topic).some(([key]) => key === section.kind)) {
        throw new Error(label + "出題形式を選んでください。");
      }
      if (!spaces.some(([key]) => key === section.space)) throw new Error(label + "解答欄を選んでください。");
      integer(section.count, 1, 10, label + "問題数");
      integer(section.points, 1, 100, label + "1問あたりの配点");
    }
  }

  // 数学ツールの出力から設問と解説を対応させる。番号が合わない場合は印刷しない。
  function unpack(result, count) {
    const questions = result.text.split("\n\n");
    const answers = result.answers.split("\n\n");
    const error = new Error("問題と解答の対応を確認できません。出題形式を変更してください。");
    if (questions.length !== count || answers.length !== count) throw error;
    return questions.map((text, i) => {
      const prefix = `問${i + 1}　`;
      if (!text.startsWith(prefix) || !answers[i].startsWith(prefix)) throw error;
      const [answer, work] = answers[i].slice(prefix.length).split("\n");
      if (!answer || !work || !text.slice(prefix.length)) throw error;
      return { question: text.slice(prefix.length), answer, work };
    });
  }

  function compose(config) {
    validate(config);
    const used = new Set();
    const itemsById = new Map();
    // 表示順を変更しても問題を維持する。重複時は再現できる別の番号で不足分を補う。
    const ordered = [...config.sections].sort((a, b) => a.uid - b.uid);
    for (const { uid, topic, kind, count } of ordered) {
      const items = [];
      for (let retry = 0; items.length < count && retry < 30; retry++) {
        const serial = 1 + (config.seed - 1 + (uid - 1) * 104729 + retry * 8191) % maxSeed;
        const result = byId.get(topic).run({ kind, count: String(count), seed: String(serial) });
        for (const item of unpack(result, count)) {
          if (used.has(item.question)) continue;
          used.add(item.question);
          items.push(item);
          if (items.length === count) break;
        }
      }
      if (items.length !== count) {
        throw new Error(`「${topicName(topic)}」で重複しない問題を用意できません。問題数を減らすか出題形式を変えてください。`);
      }
      itemsById.set(uid, items);
    }
    const sections = config.sections.map((s, index) => ({
      ...s, number: index + 1, name: topicName(s.topic), subtotal: s.points * s.count, items: itemsById.get(s.uid)
    }));
    return {
      ...config, title: config.title.trim(), sections, count: used.size,
      total: sections.reduce((sum, section) => sum + section.subtotal, 0)
    };
  }

  function mix(config) {
    validate(config);
    const pool = [...topics];
    let state = config.seed;
    return {
      ...config,
      sections: config.sections.map(section => {
        state = (state * 48271) % 2147483647;
        const [[topic]] = pool.splice(state % pool.length, 1);
        return { ...section, topic, kind: "mixed" };
      })
    };
  }

  function grade(paper, marks) {
    let score = 0;
    let checked = 0;
    const rows = [];
    for (const section of paper.sections) {
      section.items.forEach((item, i) => {
        const value = marks.get(item.question);
        const label = `大問${section.number}（${i + 1}）`;
        if (value !== undefined) {
          integer(value, 0, section.points, label + "の得点");
          checked++;
          score += value;
        }
        rows.push([section.number, section.name, i + 1, section.points, value ?? "未採点", item.answer]);
      });
    }
    return { score, checked, rows };
  }

  function mount(root, ui) {
    const { el, btn, icon, announce } = ui;
    let config = sample();
    let paper;
    let mode = "questions";
    let expanded = 1;
    const marks = new Map();

    function box(className, ...children) {
      const node = el("div", className);
      node.append(...children);
      return node;
    }

    function control(label, action, glyph, className = "btn") {
      const button = btn(label, className, action);
      if (glyph) button.prepend(icon(glyph));
      return button;
    }

    function labelFor(title, input) {
      const label = el("label", "pp-field", title);
      label.append(input);
      return label;
    }

    function numeric(value, min, max, onInput) {
      const input = el("input");
      input.type = "number";
      input.step = "1";
      input.min = min;
      input.max = max;
      input.inputMode = "numeric";
      input.value = Number.isFinite(value) ? value : "";
      input.addEventListener("input", () => onInput(input.valueAsNumber));
      return input;
    }

    function dropdown(options, selected, onChange) {
      const select = el("select");
      for (const [value, label] of options) select.add(new Option(label, value));
      select.value = selected;
      select.addEventListener("change", () => onChange(select.value));
      return select;
    }

    const info = el("div", "pp-totals");
    const warning = el("p", "warning screen");
    warning.setAttribute("role", "alert");
    const settings = el("div", "panel pp-settings");
    const groups = el("div", "pp-groups");
    const book = el("div", "pp-book");
    const marksheet = el("div", "pp-marks screen");
    const preview = el("div", "pp-preview");
    const meter = el("span", "pp-pages");
    const nav = el("div", "pp-switch");
    const save = control("設定を保存", () => ui.backup("paper", config), "csv");
    const load = control("設定を読込", () => ui.restore("paper", data => {
      if (!root.isConnected || !root.contains(preview)) return;
      compose(data);
      replaceConfig(data, "設定を読み込みました。");
    }));
    const example = control("入力例に戻す", () => replaceConfig(sample(), "入力例に戻しました。"), null, "bare");
    const print = control("印刷 / PDF", () => window.print(), "print", "btn pp-print");
    const enlarge = control("拡大", () => {
      const expanded = book.classList.toggle("pp-enlarged");
      enlarge.textContent = expanded ? "全体表示" : "拡大";
      enlarge.setAttribute("aria-pressed", String(expanded));
    });
    const add = control("＋ 大問を追加", addSection, null, "btn pp-add");
    const shuffle = control("分野を自動ミックス", () => {
      if (!paper) return;
      replaceConfig(mix({ ...config, seed: 1 + config.seed % maxSeed }), "分野を重複なく選び、総合演習にしました。");
    });
    const jump = control("プレビューへ", () => preview.scrollIntoView({ block: "start" }), "arrow", "bare pp-jump");
    const composePanel = box("panel pp-compose",
      box("row", el("h2", "", "大問の構成"), shuffle),
      el("p", "hint", "見出しを開いて分野や配点を編集できます。総合演習は3形式を組み合わせます。"),
      groups, add);
    for (const [key, title] of [["questions", "問題"], ["answers", "解答・解説"], ["both", "両方"], ["grade", "採点"]]) {
      const button = control(title, () => {
        mode = key;
        refreshView();
      }, null, "pp-tab");
      button.dataset.mode = key;
      nav.append(button);
    }
    const bar = box("pp-actions screen", nav, box("toolbar", meter, enlarge, print));
    preview.append(bar, book, marksheet);
    const form = box("pp-left screen", settings, composePanel, jump);
    root.replaceChildren(box("pp-head screen", info, box("toolbar", example, load, save)), warning,
      box("pp-layout", form, preview));

    function replaceConfig(next, message) {
      if (marks.size && !window.confirm("現在の採点結果を消去して、設定を変更しますか？")) return;
      config = next;
      marks.clear();
      expanded = config.sections[0].uid;
      mode = "questions";
      renderEditor();
      announce(message);
    }

    function renderEditor() {
      const title = el("input");
      title.maxLength = 40;
      title.value = config.title;
      title.addEventListener("input", () => {
        config.title = title.value;
        update();
      });
      const minutes = numeric(config.minutes, 1, 300, value => {
        config.minutes = value;
        update();
      });
      const seed = numeric(config.seed, 1, maxSeed, value => {
        config.seed = value;
        update();
      });
      const regenerate = control("別の問題に変更", () => {
        if (marks.size && !window.confirm("採点結果を消去して、新しい問題を作りますか？")) return;
        marks.clear();
        config.seed = Number.isInteger(config.seed) && config.seed > 0 ? config.seed % maxSeed + 1 : 1;
        seed.value = config.seed;
        update();
      });
      settings.replaceChildren(
        box("row", el("h2", "", "テストの設定"), regenerate),
        labelFor("タイトル", title),
        box("pp-pair", labelFor("試験時間（分）", minutes), labelFor("プリント番号", seed)),
        el("p", "hint", "同じ構成と番号で問題を再現できます。別の日に使う場合は設定をファイルに保存してください。")
      );
      renderSections();
    }

    function addSection() {
      if (config.sections.length >= maxSections) return;
      const existing = config.sections;
      const topic = topics.find(([id]) => !existing.some(s => s.topic === id))?.[0] || topics[0][0];
      let uid = 1;
      while (existing.some(s => s.uid === uid)) uid++;
      existing.push({ uid, topic, kind: "mixed", count: 2, points: 5, space: "medium" });
      expanded = uid;
      renderSections();
      groups.lastElementChild.querySelector("select").focus();
    }

    function sectionCard(section, index) {
      const title = el("span", "pp-group-title");
      const amount = el("span", "pp-subtotal");
      const heading = el("summary");
      heading.append(el("span", "pp-index", String(index + 1)), title, amount);
      const details = el("details");
      details.open = section.uid === expanded;
      details.addEventListener("toggle", () => {
        if (!root.contains(details)) return;
        if (details.open) expanded = section.uid;
        else if (expanded === section.uid) expanded = null;
      });
      const change = (field, value) => {
        section[field] = value;
        update();
      };
      const kindField = () => dropdown(formatOptions(section.topic), section.kind, v => change("kind", v));
      const kind = labelFor("出題形式", kindField());
      const topic = dropdown(topics, section.topic, value => {
        section.topic = value;
        section.kind = "mixed";
        kind.lastElementChild.replaceWith(kindField());
        update();
      });
      const count = numeric(section.count, 1, 10, v => change("count", v));
      const points = numeric(section.points, 1, 100, v => change("points", v));
      const space = dropdown(spaces, section.space, v => change("space", v));

      function move(direction) {
        const dest = index + direction;
        const sections = config.sections;
        [sections[index], sections[dest]] = [sections[dest], sections[index]];
        expanded = section.uid;
        renderSections();
        groups.children[dest].querySelector("summary").focus();
      }
      const up = control("上へ", () => move(-1), "arrow", "bare pp-up");
      const down = control("下へ", () => move(1), "arrow", "bare pp-down");
      const remove = control("削除", () => {
        if (marks.size && !window.confirm("この大問と採点結果を削除しますか？")) return;
        config.sections.splice(index, 1);
        expanded = config.sections[Math.max(0, index - 1)].uid;
        renderSections();
      }, "x", "bare pp-remove");
      up.disabled = !index;
      down.disabled = index === config.sections.length - 1;
      remove.disabled = config.sections.length === 1;
      details.append(heading, box("pp-section-body",
        box("pp-pair", labelFor("分野", topic), kind),
        box("pp-triple", labelFor("問題数", count), labelFor("点／問", points), labelFor("解答欄", space)),
        box("row pp-move", box("controls", up, down), remove)));
      return details;
    }

    function renderSections() {
      groups.replaceChildren(...config.sections.map(sectionCard));
      add.disabled = config.sections.length >= maxSections;
      update();
    }

    function update() {
      for (const [i, s] of config.sections.entries()) {
        const card = groups.children[i];
        card.querySelector(".pp-group-title").textContent = topicName(s.topic);
        const ok = s.count >= 1 && s.count <= 10 && s.points >= 1 && s.points <= 100
          && Number.isInteger(s.count) && Number.isInteger(s.points);
        card.querySelector(".pp-subtotal").textContent = ok ? `${s.count}問 × ${s.points}点` : "要確認";
      }
      try {
        paper = compose(config);
      } catch (error) {
        paper = null;
        warning.textContent = error.message;
      }
      if (paper && marks.size) {
        const current = new Set(paper.sections.flatMap(s => s.items.map(item => item.question)));
        for (const question of marks.keys()) if (!current.has(question)) marks.delete(question);
      }
      warning.hidden = !!paper;
      save.disabled = shuffle.disabled = !paper;
      info.replaceChildren(...(paper ? [
        el("span", "", `大問 ${paper.sections.length} 題`),
        el("span", "", `全 ${paper.count} 問`),
        el("strong", "", `${paper.total} 点満点`)
      ] : [el("span", "", "入力を確認してください")]));
      refreshView();
    }

    function refreshView() {
      for (const button of nav.children) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
      const grading = mode === "grade";
      print.hidden = enlarge.hidden = grading;
      print.disabled = enlarge.disabled = !paper;
      marksheet.hidden = !grading;
      book.hidden = grading;
      meter.textContent = "";
      marksheet.replaceChildren();
      book.replaceChildren();
      if (!paper) {
        (grading ? marksheet : book).append(el("p", "pp-empty", warning.textContent));
        return;
      }
      if (grading) {
        renderGrading();
        return;
      }
      const pages = [];
      if (mode !== "answers") pages.push(...paginate(false));
      if (mode !== "questions") pages.push(...paginate(true));
      book.append(...pages);
      book.scrollTop = 0;
      book.scrollLeft = 0;
      meter.textContent = `A4・${pages.length}ページ`;
    }

    function pageHeader(answers, first) {
      const label = answers ? "解答・解説" : "問題用紙";
      const header = el("div", "pp-page-header");
      header.append(
        box("pp-running", el("span", "", label), el("span", "", `No. ${paper.seed}　／　${paper.minutes} 分　 全 ${paper.count} 問`)),
        el("div", first ? "pp-test-title" : "pp-mini-title", paper.title));
      if (first && !answers) {
        header.append(box("pp-student", el("span", "", "氏名"), el("span", "pp-name"),
          el("span", "", "得点"), el("span", "pp-score", `／ ${paper.total} 点`)));
      }
      return header;
    }

    function sectionHeading(section, continuation) {
      const description = `${section.name}${continuation ? "（続き）" : ""}`;
      const points = `各 ${section.points} 点　計 ${section.subtotal} 点`;
      return box("pp-paper-group", el("span", "", String(section.number)), el("strong", "", description),
        el("span", "", points));
    }

    function questionNode(item, number, answers, space) {
      const text = answers ? item.answer : item.question;
      const entry = box("pp-item", el("div", "pp-item-no", `(${number})`), el("div", "pp-item-body", text));
      if (answers) {
        entry.classList.add("pp-solution");
        entry.lastElementChild.append(el("p", "", item.work));
      } else if (space !== "none") {
        const lines = box("pp-lines");
        const howMany = { short: 1, medium: 3, long: 6 }[space];
        for (let line = 0; line < howMany; line++) lines.append(el("div"));
        entry.lastElementChild.append(lines);
      }
      return entry;
    }

    // 画面幅によらず、A4の実寸で各小問を計測してから用紙単位で縮小表示する。
    function paginate(answers) {
      const measure = box("pp-measure");
      preview.append(measure);
      const pages = [];
      let body;
      function startPage() {
        body = box("pp-page-body");
        const footer = box("pp-page-foot", el("span", "", answers ? "解答・解説" : "問題用紙"), el("span"));
        const page = box("pp-page", pageHeader(answers, !pages.length), body, footer);
        measure.append(page);
        pages.push(page);
      }
      startPage();
      for (const section of paper.sections) {
        section.items.forEach((item, i) => {
          const heading = i === 0 ? sectionHeading(section, false) : null;
          if (heading) body.append(heading);
          const entry = questionNode(item, i + 1, answers, section.space);
          body.append(entry);
          if (body.scrollHeight > body.clientHeight) {
            entry.remove();
            if (heading) heading.remove();
            startPage();
            body.append(heading || sectionHeading(section, true), entry);
          }
        });
      }
      pages.forEach((page, i) => {
        page.querySelector(".pp-page-foot span:last-child").textContent = `${i + 1} / ${pages.length}`;
      });
      measure.remove();
      return pages;
    }

    function renderGrading() {
      const status = el("div", "pp-grade-status");
      status.setAttribute("role", "status");
      const download = control("採点結果をCSV保存", () => {
        const { rows } = grade(paper, marks);
        ui.save(`score-${paper.seed}.csv`, ui.csv({
          headers: ["大問", "分野", "小問", "配点", "得点", "正答"], rows
        }), "text/csv;charset=utf-8");
      }, "csv");
      const clear = control("次の答案へ", () => {
        if (marks.size && !window.confirm("現在の得点を消去し、次の答案を採点しますか？")) return;
        marks.clear();
        refreshView();
      });
      function summarize() {
        try {
          const { score, checked } = grade(paper, marks);
          status.textContent = `${score} / ${paper.total} 点　　採点済み ${checked} / ${paper.count} 問`;
          status.classList.remove("warning");
          download.disabled = !checked;
        } catch (error) {
          status.textContent = error.message;
          status.classList.add("warning");
          download.disabled = true;
        }
      }
      marksheet.append(status, el("p", "hint",
        "正解・不正解を選ぶか、部分点を入力します。問題を変更すると、変更前の得点は消えます。採点結果は設定ファイルとは別にCSVで保存できます。"),
        box("toolbar pp-grade-actions", download, clear));
      for (const section of paper.sections) {
        marksheet.append(sectionHeading(section, false));
        section.items.forEach((item, i) => {
          const set = value => {
            if (value === undefined) marks.delete(item.question);
            else marks.set(item.question, value);
            correct.setAttribute("aria-pressed", String(value === section.points));
            wrong.setAttribute("aria-pressed", String(value === 0));
            summarize();
          };
          const score = numeric(marks.get(item.question), 0, section.points, value => {
            set(!score.value && !score.validity.badInput ? undefined : value);
          });
          score.setAttribute("aria-label", `大問${section.number}（${i + 1}）の得点`);
          const mark = value => {
            score.value = value;
            set(value);
          };
          const correct = control("正解", () => mark(section.points));
          const wrong = control("不正解", () => mark(0));
          correct.setAttribute("aria-pressed", String(marks.get(item.question) === section.points));
          wrong.setAttribute("aria-pressed", String(marks.get(item.question) === 0));
          marksheet.append(box("pp-grade-row", el("div", "", `(${i + 1})　${item.answer}`),
            box("toolbar", correct, wrong, score, el("span", "", `/ ${section.points} 点`))));
        });
      }
      summarize();
    }

    renderEditor();
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { sample, validate, compose, mix, grade };
  else window.manabi.paper = mount;
})();
