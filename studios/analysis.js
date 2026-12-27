(function () {
  "use strict";

  const example = {
    questions: [
      "計算,A,5", "計算,B,5", "方程式,C,10", "方程式,A,10", "方程式,D,10",
      "関数,B,10", "関数,C,10", "関数,D,10", "図形,A,15", "図形,C,15",
    ].join("\n"),
    responses: [
      "S01,A,B,C,A,D,B,C,D,A,B", "S02,A,B,C,B,D,B,A,D,A,C", "S03,A,B,C,A,A,B,B,B,A,-",
      "S04,A,B,C,A,D,B,C,D,A,C", "S05,A,B,C,A,D,D,A,D,D,B", "S06,A,D,B,A,D,A,B,D,A,B",
      "S07,A,B,C,A,D,B,D,D,A,C", "S08,A,D,C,A,D,B,A,D,B,B", "S09,A,B,C,D,B,B,A,D,A,C",
      "S10,B,B,A,A,D,C,C,B,-,-", "S11,A,B,B,A,D,B,C,D,A,B", "S12,C,B,D,B,C,B,A,A,-,-",
    ].join("\n"),
  };
  const limits = { questions: 6000, responses: 150000 };

  // 全角の英数字だけ半角にそろえる。大文字と小文字や数式の上付き文字は区別する。
  function normalize(value) {
    return value.trim().replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  }

  function rows(text, label, header) {
    // 行末のタブは、最後の設問が無解答であることを示すので残す。
    const lines = text.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
    while (lines.at(-1) === "") lines.pop();
    const sizeError = `${label}のデータは見出しを除いて1〜100行で入力してください。`;
    if (!text.trim() || lines.length > 101) throw new Error(sizeError);
    const data = lines.map(line => line.split(line.includes("\t") ? "\t" : /[,，]/).map(normalize));
    if (data[0].length === header.length && header.every((name, i) => data[0][i] === name)) data.shift();
    if (data.length < 1 || data.length > 100) throw new Error(sizeError);
    data.forEach((cells, i) => {
      if (cells.length !== header.length) throw new Error(`${label}の${i + 1}件目は${cells.length}列です。${header.length}列で入力してください。`);
    });
    return data;
  }

  function parse(data) {
    if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length !== 2 ||
        Object.entries(limits).some(([key, max]) => !Object.hasOwn(data, key) ||
          typeof data[key] !== "string" || data[key].length > max || /[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(data[key].replace(/^\uFEFF/, "")))) {
      throw new Error("採点データの形式、文字数または使用できない制御文字を確認してください。");
    }
    const questions = rows(data.questions, "設問", ["単元", "正解", "配点"]).map(([unit, key, points], index) => {
      const n = index + 1;
      if (!unit || unit.length > 24) throw new Error(`問${n}の単元は1〜24文字で入力してください。`);
      if (!key || key === "-" || key.length > 12) throw new Error(`問${n}の正解は「-」を除く1〜12文字で入力してください。`);
      if (!/^\d+$/.test(points) || +points < 1 || +points > 1000) throw new Error(`問${n}の配点は1〜1,000の整数で入力してください。`);
      return { name: `問${n}`, unit, key, points: Number(points) };
    });
    const ids = new Set();
    const people = rows(data.responses, "解答", ["ID", ...questions.map(q => q.name)]).map(([id, ...answers], i) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(id)) {
        throw new Error(`解答の${i + 1}件目に匿名IDを付けてください。英数字で始まる20文字以内の英数字・ハイフン・下線が使えます。`);
      }
      if (ids.has(id.toLowerCase())) throw new Error(`解答の${i + 1}件目のIDが重複しています。`);
      ids.add(id.toLowerCase());
      const long = answers.findIndex(a => a.length > 12);
      if (long >= 0) throw new Error(`解答の${i + 1}件目の問${long + 1}を12文字以内にしてください。`);
      return { id, answers: answers.map(a => a === "-" ? "" : a) };
    });
    return { questions, people };
  }

  function stats(scores, total) {
    const sorted = [...scores].sort((a, b) => a - b);
    const n = scores.length;
    const mean = scores.reduce((sum, score) => sum + score, 0) / n;
    const variance = scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / n;
    const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
    const bins = [0, 0, 0, 0, 0];
    for (const score of scores) bins[Math.min(4, Math.floor(5 * score / total))]++;
    return { mean, median, sd: Math.sqrt(variance), min: sorted[0], max: sorted[n - 1], bins };
  }

  // 個人用の印刷・CSV・画面には、選択した1人のデータだけから作った結果を渡す。
  function report({ questions, people }, selected = "") {
    const group = selected ? people.filter(person => person.id === selected) : people;
    if (group.length === 0) throw new Error("選択したIDが見つかりません。");
    const total = questions.reduce((sum, q) => sum + q.points, 0);
    const units = new Map();
    const items = questions.map(q => {
      const unit = units.get(q.unit) || { name: q.unit, max: 0, earned: 0, missed: [] };
      unit.max += q.points;
      units.set(unit.name, unit);
      return { ...q, correct: 0, blank: 0, errors: new Map() };
    });

    const scores = group.map(({ id, answers }) => {
      let score = 0;
      let correct = 0;
      let blank = 0;
      items.forEach((item, i) => {
        const answer = answers[i];
        if (answer === item.key) {
          correct++;
          score += item.points;
          item.correct++;
          units.get(item.unit).earned += item.points;
        } else if (!answer) {
          blank++;
          item.blank++;
        } else {
          item.errors.set(answer, (item.errors.get(answer) || 0) + 1);
        }
      });
      return { id, score, correct, blank, wrong: items.length - correct - blank };
    });

    const n = group.length;
    const questionRows = items.map(({ name, unit, key, points, correct, blank, errors }, index) => {
      if (selected) {
        const answer = group[0].answers[index];
        if (!correct) units.get(unit).missed.push(name);
        return [name, unit, points, answer || "―", key, correct ? "正解" : blank ? "無解答" : "誤答"];
      }
      const common = [...errors].sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([value, count]) => `${value}（${count}人）`).join("、");
      return [name, unit, points, key, percent(correct, n), n - correct - blank, blank, common || "―"];
    });
    const summary = [...units.values()].map(unit => ({
      ...unit, average: unit.earned / n, ratio: unit.earned / (unit.max * n), loss: unit.max * n - unit.earned,
    }));
    const priority = selected ? summary.filter(u => u.loss).sort((a, b) => b.loss - a.loss) : [];
    const result = {
      selected, total, count: n, scores, units: summary,
      questions: {
        headers: selected ? ["設問", "単元", "配点", "解答", "正解", "判定"] :
          ["設問", "単元", "配点", "正解", "正答率", "誤答数", "無解答数", "主な誤答"],
        rows: questionRows,
      },
      review: priority.map(u => [u.name, u.loss, u.missed.join("、")]),
    };
    if (!selected) result.statistics = stats(scores.map(s => s.score), total);
    return result;
  }

  function percent(value, total) {
    return `${(100 * value / total).toFixed(1)}%`;
  }

  function mount(root, ui) {
    const { el, btn } = ui;
    let source;
    let parsed;
    const actions = el("section", "panel screen analysis-actions");
    const view = el("select", "report-select");
    const editor = el("section", "panel screen analysis-editor");
    editor.hidden = true;
    const output = el("div", "report-pages");
    const badge = el("span", "sample-badge", "入力例");
    const error = el("p", "warning");
    error.setAttribute("role", "alert");
    error.hidden = true;

    function button(text, icon, click, className = "btn") {
      const control = btn(text, className, click);
      if (icon) control.prepend(ui.icon(icon));
      return control;
    }

    function heading(parent, title, table, name) {
      const row = el("div", "row report-heading");
      row.append(el("h2", "", title));
      if (table) {
        row.append(button("CSV保存", "csv", () => {
          ui.save(`${name}.csv`, ui.csv(table), "text/csv;charset=utf-8");
        }, "bare screen"));
      }
      parent.append(row);
    }

    function tablePanel(title, table, name, openPersonal) {
      const panel = el("section", "panel " + name);
      heading(panel, title, table, name);
      const scroll = el("div", "table-scroll");
      const grid = el("table");
      grid.setAttribute("aria-label", title);
      const header = grid.createTHead().insertRow();
      for (const label of table.headers) {
        const th = el("th", "", label);
        th.scope = "col";
        header.append(th);
      }
      const body = grid.createTBody();
      for (const row of table.rows) {
        const tr = body.insertRow();
        for (const value of row) tr.insertCell().textContent = value;
        if (name === "personal-answers") tr.lastChild.className = row.at(-1) === "正解" ? "good" : "revise";
        if (openPersonal) {
          const cell = tr.firstChild;
          const link = btn(row[0], "person-link", () => openPersonal(row[0]));
          link.setAttribute("aria-label", `${row[0]}の復習レポート`);
          cell.replaceChildren(link);
        }
      }
      scroll.append(grid);
      panel.append(scroll);
      return panel;
    }

    function metrics(list) {
      const dl = el("dl", "metrics");
      for (const [label, value] of list) {
        const cell = el("div");
        cell.append(el("dt", "", label), el("dd", "", value));
        dl.append(cell);
      }
      return dl;
    }

    function chartBar(ratio, vertical) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("class", vertical ? "column" : "stripe");
      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("width", vertical ? 100 : ratio * 100);
      rect.setAttribute("height", vertical ? ratio * 100 : 100);
      if (vertical) rect.setAttribute("y", 100 - ratio * 100);
      svg.append(rect);
      return svg;
    }

    function histogram(bins) {
      const panel = el("section", "panel");
      heading(panel, "得点率別の人数");
      const plot = el("div", "distribution");
      const peak = Math.max(...bins);
      bins.forEach((count, i) => {
        const bar = el("div");
        bar.append(el("strong", "", `${count}人`), chartBar(count / peak, true), el("span", "", `${i * 20}%〜`));
        plot.append(bar);
      });
      panel.append(plot, el("p", "hint", "20%刻みで集計します。最後の区間は満点を含みます。"));
      return panel;
    }

    function unitPanel(result) {
      const { selected, units } = result;
      const table = {
        headers: ["単元", selected ? "得点" : "平均点", "配点", "得点率"],
        rows: units.map(unit => [unit.name, Number(unit.average.toFixed(2)), unit.max, percent(unit.ratio, 1)]),
      };
      const panel = el("section", "panel");
      heading(panel, "単元別の得点率", table, selected ? "personal-units" : "class-units");
      for (const unit of units) {
        const area = el("div", "unit-score");
        const line = el("div", "row");
        const points = selected ? `${unit.average}点` : `平均${unit.average.toFixed(1)}点`;
        line.append(el("span", "", unit.name), el("span", "unit-total", `${points} / ${unit.max}点`),
          el("strong", "", percent(unit.ratio, 1)));
        area.append(line, chartBar(unit.ratio, false));
        panel.append(area);
      }
      return panel;
    }

    function reviewPanel(result) {
      const panel = el("section", "panel");
      heading(panel, "解き直しの順番");
      const list = el("ol", "revision-list");
      for (const [unit, lost, missed] of result.review) {
        const row = el("li");
        row.append(el("strong", "", `${unit}（${lost}点分）`), el("div", "", missed));
        list.append(row);
      }
      if (result.review.length) {
        panel.append(el("p", "hint", "失点の多い単元から、次の問題を解き直しましょう。"), list);
      } else {
        panel.append(el("p", "hint", "全問正解です。解き方を自分の言葉で説明してみましょう。"));
      }
      return panel;
    }

    function render() {
      const data = report(parsed, view.value);
      const { selected, scores, questions, total, statistics: s } = data;
      const summary = el("section", "panel score-summary");
      const title = selected ? `復習レポート　ID ${selected}` : "全体の集計";
      const headline = el("div", "row report-heading");
      const size = `${questions.rows.length}問・${total}点満点`;
      headline.append(el("h2", "", title), el("span", "hint", selected ? size : `${scores.length}人・${size}`));
      summary.append(headline);
      const charts = el("div", "analysis-charts");
      const person = scores[0];
      if (selected) {
        summary.append(metrics([["得点", `${person.score} 点`], ["得点率", percent(person.score, total)],
          ["正解", `${person.correct} 問`], ["誤答", `${person.wrong} 問`], ["無解答", `${person.blank} 問`]]));
        charts.append(unitPanel(data), reviewPanel(data));
      } else {
        summary.append(metrics([["平均点", s.mean.toFixed(1)], ["中央値", s.median.toFixed(1)], ["標準偏差", s.sd.toFixed(1)],
          ["最低点", s.min], ["最高点", s.max]]));
        charts.append(histogram(s.bins), unitPanel(data));
      }
      const details = tablePanel(selected ? "設問ごとの結果" : "設問別の正答率と誤答傾向",
        questions, selected ? "personal-answers" : "class-questions");
      output.replaceChildren(summary, charts, details);
      if (!selected) {
        details.append(el("p", "hint", "誤答数に無解答は含みません。主な誤答は多い順に最大3種類、同数なら解答一覧の出現順です。"));
        const table = {
          headers: ["匿名ID", "得点", "得点率", "正解数", "誤答数", "無解答数"],
          rows: scores.map(v => [v.id, v.score, percent(v.score, total), v.correct, v.wrong, v.blank]),
        };
        const people = tablePanel("受験者ごとの結果", table, "class-scores", id => {
          view.value = id;
          render();
          view.focus();
          actions.scrollIntoView({ block: "start" });
        });
        people.append(el("p", "hint screen", "匿名IDを選ぶと、その人の復習レポートに切り替わります。"));
        output.append(people, el("p", "hint", "標準偏差は受験者全員を母集団として計算しています。単元別の得点率には設問の配点を反映しています。"));
      }
    }

    function input(label, hint) {
      const area = el("label", "data-field", label);
      const text = el("textarea");
      text.rows = 8;
      text.spellcheck = false;
      text.autocomplete = "off";
      area.append(text, el("span", "hint", hint));
      fields.append(area);
      return text;
    }

    function fill(data) {
      questions.value = data.questions;
      responses.value = data.responses;
      error.hidden = true;
    }

    function edit(open) {
      editor.hidden = !open;
      actions.hidden = open;
      output.hidden = open;
      if (open) {
        fill(source);
        questions.focus();
      } else {
        questions.value = "";
        responses.value = "";
        view.focus();
      }
    }

    function load(data, isExample) {
      const model = parse(data);
      source = { questions: data.questions, responses: data.responses };
      badge.hidden = !isExample;
      parsed = model;
      const all = el("option", "", "全体レポート");
      all.value = "";
      view.replaceChildren(all);
      for (const { id } of parsed.people) {
        const option = el("option", "", `個人別　${id}`);
        option.value = id;
        view.append(option);
      }
      view.value = "";
      render();
    }

    const tools = el("div", "toolbar");
    const selectLabel = el("label", "view-label", "表示");
    selectLabel.append(view);
    view.addEventListener("change", render);
    tools.append(selectLabel, badge, button("データを編集", "", () => edit(true)),
      button("印刷", "print", () => window.print()));
    const files = el("div", "toolbar");
    files.append(button("全員分のJSON保存", "csv", () => ui.backup("analysis", source)),
      button("JSON読込", "", () => ui.restore("analysis", data => {
        if (!actions.isConnected || !window.confirm("現在の採点データを読み込んだ内容で置き換えますか？")) return;
        load(data, false);
        ui.announce("採点データを読み込みました。");
      })));
    const controls = el("div", "row action-line");
    controls.append(tools, files);
    actions.append(controls, el("p", "hint", "印刷とCSVは表示中のレポートのみ。JSONには全員の解答を含むため、共有先や保管場所にご注意ください。"));

    heading(editor, "採点データを編集");
    editor.append(el("p", "hint", "氏名や学籍番号は使わず、仮のIDを付けてください。見出しなしで1行ずつ入力するか、表計算ソフトから複数列を貼り付けます。"));
    const fields = el("div", "input-grid");
    const questions = input("設問ごとの単元・正解・配点",
      "例　計算,A,5。設問順に100問まで。配点は1〜1,000の整数です。");
    const responses = input("匿名ID・問1・問2・… の解答",
      "例　S01,A,B,-。100人まで。無解答は空欄か「-」。末尾の空欄も区切りを残してください。");
    const buttons = el("div", "toolbar");
    buttons.append(button("集計する", "", () => {
      try {
        const data = { questions: questions.value, responses: responses.value };
        load(data, data.questions === example.questions && data.responses === example.responses);
        edit(false);
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
      }
    }, "btn primary"), btn("キャンセル", "btn", () => edit(false)),
      btn("入力例に戻す", "bare", () => fill(example)),
      btn("入力をクリア", "bare", () => fill({ questions: "", responses: "" })));
    editor.append(fields, el("p", "hint", "タブまたはカンマ区切り。解答は12文字までで、全角英数字を半角に揃えて照合します。大文字と小文字は区別します。"), error, buttons);
    root.append(actions, editor, output);
    load(example, true);
  }

  if (typeof module !== "undefined" && module.exports) module.exports = { parse, report, example };
  else window.manabi.analysis = mount;
})();
