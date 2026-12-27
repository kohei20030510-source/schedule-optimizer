(function () {
  "use strict";

  const project = window.manabi.project;
  const $ = id => document.getElementById(id);

  function workspace(ui) {
    const { el, btn, announce, clear, show } = ui;
    const books = new Map();
    const widgets = window.manabi.learning(ui);
    const toolbar = $("project-bar");
    const name = $("work-name");
    const compareArea = $("compare-area");
    const choice = $("variant");
    let book;
    let tool;

    const input = field => $("field-" + field.key);
    const values = () => Object.fromEntries(tool.fields.map(f => [f.key, input(f).value]));
    function refresh() {
      $("undo").disabled = !book.past.length;
      $("redo").disabled = !book.future.length;
      $("pin").disabled = !book.current.seed || book.variants.length >= project.maxVariants;
      const sample = tool.fields.every(f => book.current.values[f.key] === tool.example[f.key]);
      $("work-status").textContent = book.current.seed ? (sample ? "入力例" : "計算済み") : "編集中";
      $("variants").textContent = "比較 (" + book.variants.length + ")";
      $("variants").disabled = !book.variants.length;
      $("compare-now").disabled = !book.current.seed;
      $("changes").replaceChildren();
    }

    function options(selected = 0) {
      choice.replaceChildren(...book.variants.map((frame, i) =>
        new Option((i + 1) + "　" + (frame.name.trim() || "名称なし"), String(i))));
      choice.value = String(selected);
      if (!book.variants.length) compareArea.hidden = true;
      $("variants").setAttribute("aria-expanded", String(!compareArea.hidden));
    }

    function paint(result) {
      if (!result) clear("入力を終えたら「" + tool.action + "」で結果を更新してください。");
      else {
        show(result);
        widgets($("work-widgets"), result, tool, book, refresh);
      }
      refresh();
    }

    function populate() {
      const frame = book.current;
      name.value = frame.name;
      for (const field of tool.fields) {
        const control = input(field);
        control.removeAttribute("aria-invalid");
        control.value = frame.values[field.key];
      }
      paint(project.execute(tool, frame));
    }

    function open(selected) {
      tool = selected;
      toolbar.hidden = false;
      compareArea.hidden = true;
      if (!books.has(tool.id)) {
        books.set(tool.id, new project.Book(project.frame(tool.example, "", project.newSeed())));
      }
      book = books.get(tool.id);
      options();
      populate();
    }

    function close() {
      tool = book = undefined;
      toolbar.hidden = compareArea.hidden = true;
      name.value = "";
      choice.replaceChildren();
      $("changes").replaceChildren();
    }

    function edit() {
      book.edit(values());
      clear("入力内容が変わりました。「" + tool.action + "」で結果を更新できます。");
      refresh();
    }

    function run() {
      const next = book.apply(tool, values());
      paint(next);
    }

    function travel(back) {
      book.travel(back);
      populate();
      announce(back ? "元に戻しました。" : "やり直しました。");
    }

    name.oninput = () => { book.current.name = name.value; };
    $("undo").onclick = () => travel(true);
    $("redo").onclick = () => travel(false);
    $("reset").onclick = () => {
      book.change(project.frame(project.blankValues(tool)));
      populate();
    };
    $("sample").onclick = () => {
      book.change(project.frame(tool.example, "", project.newSeed()));
      populate();
    };
    $("clear-extra").onclick = () => {
      const initial = project.blankValues(tool);
      for (const f of tool.extension.fields) input(f).value = initial[f.key];
      edit();
    };
    $("new-work").onclick = () => {
      if (!window.confirm("このツールの入力・学習記録・残した案・操作履歴をすべて消去して、新しく始めますか？")) return;
      book = new project.Book(project.frame(project.blankValues(tool)));
      books.set(tool.id, book);
      options();
      populate();
      name.focus();
      announce("新しい作業を開始しました。");
    };
    $("save-work").onclick = () => {
      const data = book.data();
      if (tool.fields.some(f => input(f).validity.badInput)) {
        announce("入力中の数値か日時を確定してから保存してください。");
        return;
      }
      try {
        const payload = new Blob([JSON.stringify(data, null, 2)]);
        if (payload.size > 4500000) throw new Error("作業ファイルが大きいため、不要な案を減らしてから保存してください。");
        project.restore(tool, data);
        ui.backup(tool.id, data);
      } catch (error) { announce(error.message); }
    };
    $("load-work").onclick = () => {
      const current = book;
      ui.restore(tool.id, data => {
        if (current !== book) return;
        const imported = project.restore(tool, data);
        if (!window.confirm("現在の入力・残した案・操作履歴を、ファイルの内容に置き換えますか？")) return;
        book = imported;
        books.set(tool.id, book);
        compareArea.hidden = true;
        options();
        populate();
        announce("作業を読み込みました。");
      });
    };
    $("pin").onclick = () => {
      book.pin();
      compareArea.hidden = false;
      options(book.variants.length - 1);
      refresh();
      announce("案を残しました。入力を変えて再計算すると比較できます。");
    };
    $("variants").onclick = () => {
      compareArea.hidden = !compareArea.hidden;
      $("variants").setAttribute("aria-expanded", String(!compareArea.hidden));
    };
    $("use-variant").onclick = () => {
      book.use(Number(choice.value));
      populate();
      announce("選んだ案を開きました。");
    };
    $("delete-variant").onclick = () => {
      if (!window.confirm("この案を一覧から削除しますか？ 削除は元に戻せません。")) return;
      book.variants.splice(Number(choice.value), 1);
      options();
      refresh();
    };
    choice.onchange = () => $("changes").replaceChildren();
    $("compare-now").onclick = () => {
      const diff = project.compare(tool, book.variants[Number(choice.value)], book.current);
      const info = diff.rows.length ? "入力・集計・表の差分 " + diff.rows.length + "件" : "入力・集計・表に違いはありません。";
      const changes = $("changes");
      changes.replaceChildren(el("p", "hint", info));
      if (!diff.rows.length) return;
      const download = btn("差分をCSV保存", "bare", () => ui.save(tool.id + "-diff.csv", ui.csv(diff), "text/csv;charset=utf-8"));
      const scroll = el("div", "table-scroll");
      const table = el("table");
      const head = table.createTHead().insertRow();
      for (const label of diff.headers) head.append(el("th", "", label));
      const body = table.createTBody();
      for (const row of diff.rows.slice(0, 100)) {
        const tr = body.insertRow();
        for (const cell of row) {
          const text = String(cell);
          tr.insertCell().textContent = text.length > 250 ? text.slice(0, 250) + "…" : text;
        }
      }
      scroll.append(table);
      changes.append(download, scroll, el("p", "hint", "画面は先頭100件・各250文字までです。CSVは全文を含みます。"));
    };
    function importText(control, field) {
      const picker = el("input");
      picker.type = "file";
      picker.accept = field.accept || ".txt,.csv,.tsv,text/plain,text/csv,text/tab-separated-values";
      picker.onchange = async () => {
        const file = picker.files[0];
        if (!file) return;
        const limit = field.maxLength ?? 10000;
        try {
          if (file.size > 4 * limit + 3) throw new Error("ファイルが大きすぎます。");
          const bytes = await file.arrayBuffer();
          if (!control.isConnected) return;
          const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
          if (!text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) {
            throw new Error("空のファイルや制御文字は使用できません。");
          }
          if (text.length > limit) throw new Error(limit.toLocaleString("ja-JP") + "文字以内にしてください。");
          if (control.value && !window.confirm("「" + field.label + "」をファイルの内容に置き換えますか？")) return;
          control.value = text;
          control.dispatchEvent(new Event("input", { bubbles: true }));
          control.focus();
          announce("区切りや見出しを確認してから結果を更新してください。");
        } catch (error) {
          if (control.isConnected) announce(error instanceof TypeError ? "UTF-8のテキストファイルを選んでください。" : error.message);
        }
      };
      picker.click();
    }
    return { open, close, edit, run, importText, discard: () => books.clear() };
  }

  window.manabi.workspace = workspace;
})();
