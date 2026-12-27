(function () {
  "use strict";

  function learning(ui) {
    const { el, btn, csv, save } = ui;
    const actions = () => el("div", "work-actions");
    function checklist(host, tasks, book, refresh) {
      const panel = el("section", "work-panel");
      const top = actions();
      const count = el("strong");
      const pending = el("input");
      pending.type = "checkbox";
      const filter = el("label", "check-line");
      filter.append(pending, "未完了のみ");
      const list = el("div", "checklist");
      const download = btn("進捗CSV", "bare", () => {
        const completed = new Set(book.current.progress.done);
        const rows = tasks.map((task, i) => [i + 1, task, completed.has(i) ? "完了" : "未完了"]);
        save("tasks.csv", csv({ headers: ["番号", "作業", "進捗"], rows }), "text/csv;charset=utf-8");
      });
      top.append(count, filter, download);
      function update() {
        const done = book.current.progress.done;
        count.textContent = "完了 " + done.length + " / " + tasks.length;
        for (const row of list.children) row.hidden = pending.checked && row.firstChild.checked;
      }
      pending.onchange = update;
      tasks.forEach((task, index) => {
        const row = el("label", "check-line");
        const box = el("input");
        box.type = "checkbox";
        box.checked = book.current.progress.done.includes(index);
        box.onchange = () => {
          const progress = book.current.progress;
          const done = new Set(progress.done);
          if (box.checked) done.add(index);
          else done.delete(index);
          book.update({ ...progress, done: [...done] });
          refresh();
          update();
        };
        row.append(box, el("span", "", task));
        list.append(row);
      });
      update();
      panel.append(top, list);
      host.append(panel);
    }

    function study(host, cards, book, refresh) {
      const panel = el("section", "work-panel practice");
      const bar = actions();
      const score = el("strong");
      const toggle = btn("1問ずつ練習", "btn", () => {
        area.hidden = !area.hidden;
        toggle.setAttribute("aria-expanded", String(!area.hidden));
        toggle.textContent = area.hidden ? "練習を再開" : "練習を閉じる";
        if (!area.hidden) render();
      });
      toggle.setAttribute("aria-expanded", "false");
      const area = el("div", "practice-area");
      area.hidden = true;
      const topic = el("p", "hint");
      const question = el("div", "practice-question");
      const navigation = actions();
      const picker = el("select");
      picker.setAttribute("aria-label", "練習問題を選択");
      const hintText = el("p", "hint");
      const showHint = btn("ヒント", "bare", () => { hintText.hidden = !hintText.hidden; });
      const response = el("textarea");
      response.rows = 2;
      response.maxLength = 1000;
      response.autocomplete = "off";
      response.setAttribute("aria-label", "自分の解答");
      response.placeholder = "自分の解答や式（紙で解く場合は空欄で進めます）";
      const details = el("div", "practice-answer");
      const answer = el("strong");
      const solution = el("p");
      const reveal = btn("答え合わせ", "btn", () => {
        details.hidden = false;
        reveal.hidden = true;
      });
      const points = el("input");
      points.type = "number";
      points.min = "0";
      points.step = "1";
      points.setAttribute("aria-label", "部分点");
      const partial = btn("点で記録", "bare", () => {
        if (points.value && points.reportValidity()) register(Number(points.value));
        else if (!points.value) points.focus();
      });
      const grading = actions();
      grading.append(btn("正解", "btn done", () => register(active().points ?? 1)),
        btn("要復習", "btn", () => register(0)), points, partial);
      details.append(answer, solution, el("p", "hint", "解き方と照らし合わせ、自分で採点してください。"), grading);
      const status = el("p", "hint");
      status.setAttribute("role", "status");
      const summary = el("div", "practice-summary");
      const progress = () => book.current.progress;
      const active = () => cards[progress().position];
      const full = cards.reduce((total, card) => total + (card.points ?? 1), 0);
      const previous = btn("前へ", "bare", () => move(-1));
      const next = btn("次へ", "bare", () => move(1));
      const review = btn("要復習を解き直す", "bare", () => {
        const pos = progress().position;
        const missed = progress().marks.filter(m => m.score < (cards[m.index].points ?? 1)).map(m => m.index);
        select(missed.find(i => i > pos) ?? missed[0]);
      });
      function select(index) {
        if (index === undefined) return;
        book.current.progress = { ...progress(), position: index };
        render();
      }
      function move(delta) {
        select((progress().position + cards.length + delta) % cards.length);
      }
      picker.onchange = () => select(Number(picker.value));
      navigation.append(previous, picker, next, review);
      response.oninput = () => {
        const p = progress();
        book.current.progress = { ...p, responses: { ...p.responses, [p.position]: response.value } };
        book.future = [];
        refresh();
      };
      function register(value) {
        const i = progress().position;
        book.update(window.manabi.project.grade(progress(), i, response.value, value, cards.length));
        refresh();
        render();
        status.textContent = "問" + (i + 1) + "に" + value + "点を記録しました。";
      }
      function exportScores() {
        const marks = new Map(progress().marks.map(m => [m.index, m]));
        const rows = cards.map((card, i) => {
          const mark = marks.get(i);
          return [i + 1, card.topic ?? "", card.question, mark?.response ?? "", card.answer,
            card.points ?? 1, mark?.first ?? "", mark?.score ?? "", mark?.attempts ?? 0];
        });
        save("practice.csv", csv({ headers: ["問", "形式", "問題", "採点時の解答", "正答", "配点", "初回", "直近", "採点回数"], rows }),
          "text/csv;charset=utf-8");
      }
      function render() {
        const p = progress();
        const marks = new Map(p.marks.map(m => [m.index, m]));
        const total = p.marks.reduce((sum, m) => sum + m.score, 0);
        score.textContent = `採点 ${marks.size}/${cards.length}問　${total}/${full}点`;
        const card = active();
        const groups = new Map();
        const entries = [];
        let missed = 0;
        cards.forEach((item, i) => {
          const mark = marks.get(i);
          const max = item.points ?? 1;
          const label = !mark ? "未採点" : mark.score === max ? "正解" : "要復習";
          if (mark && mark.score !== max) missed++;
          entries.push(new Option("問" + (i + 1) + "　" + label, String(i)));
          const name = item.topic || "全体";
          if (!groups.has(name)) groups.set(name, { count: 0, checked: 0, points: 0, full: 0 });
          const group = groups.get(name);
          group.count++;
          group.full += max;
          if (mark) {
            group.checked++;
            group.points += mark.score;
          }
        });
        summary.replaceChildren();
        for (const [name, g] of groups) {
          summary.append(el("p", "hint", `${name}　${g.checked}/${g.count}問採点　${g.points}/${g.full}点`));
        }
        review.disabled = !missed;
        review.textContent = `要復習を解き直す（${missed}）`;
        picker.replaceChildren(...entries);
        picker.value = String(p.position);
        const last = marks.get(p.position);
        topic.textContent = [card.topic, last ? `前回 ${last.score}点 ／ ${last.attempts}回採点` : ""].filter(Boolean).join("　");
        question.textContent = "問" + (p.position + 1) + "　" + card.question;
        response.value = p.responses[p.position] ?? "";
        showHint.hidden = !card.hint;
        hintText.textContent = card.hint || "";
        hintText.hidden = true;
        details.hidden = true;
        reveal.hidden = false;
        answer.textContent = "正答　" + card.answer;
        solution.textContent = card.explanation || "";
        points.hidden = partial.hidden = !(card.points > 1);
        points.max = String(card.points ?? 1);
        points.placeholder = "0〜" + points.max;
        points.value = "";
        status.textContent = "";
      }
      bar.append(toggle, score, btn("解答・採点CSV", "bare", exportScores));
      area.append(navigation, topic, question, showHint, hintText, response, reveal, details, status, summary);
      panel.append(bar, area);
      render();
      host.append(panel);
    }

    function widgets(host, result, tool, book, refresh) {
      host.replaceChildren();
      if (result.events?.length) {
        const line = actions();
        line.append(btn("予定をICS保存", "btn", () => {
          try {
            const contents = window.manabi.calendar.scheduleICS(tool.id, result.events, book.current.seed);
            save(tool.id + ".ics", contents, "text/calendar;charset=utf-8");
          } catch (err) { ui.announce(err.message); }
        }), el("span", "hint", `日本時間・${result.events.length}件。登録前に内容をご確認ください。`));
        host.append(line);
      }
      if (result.practice?.length) study(host, result.practice, book, refresh);
      if (result.tasks?.length) checklist(host, result.tasks, book, refresh);
    }
    return widgets;
  }
  window.manabi.learning = learning;
})();
