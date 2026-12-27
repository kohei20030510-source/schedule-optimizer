(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const classroom = node ? require("../tools/classroom.js") : window.manabi.classroom;
  const plan = classroom.find(tool => tool.id === "meeting-planner").plan;

  const pad = n => String(n).padStart(2, "0");
  const minutes = time => Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]);
  const clock = total => pad(Math.floor(total / 60)) + ":" + pad(total % 60);
  const normalize = text => text.normalize("NFKC").trim();

  function generate({ date, start, duration, gap, count, rooms }, existing = [], reserved = []) {
    const ids = normalize(rooms).split(/[、,\s]+/);
    if (!date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) throw new Error("日付と開始時刻を指定してください。");
    if (!Number.isInteger(count) || count < 1 || count * ids.length + existing.length > 120) {
      throw new Error("既存の枠と合わせて1〜120枠になるよう、部屋数と回数を設定してください。");
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440 ||
        !Number.isInteger(gap) || gap < 0 || gap > 240) throw new Error("面談は1〜1440分、休憩は0〜240分の整数で指定してください。");
    if (new Set(ids).size !== ids.length || ids.some(id => !/^[a-zA-Z0-9][\w-]{0,19}$/.test(id))) {
      throw new Error("部屋IDは20字以内の英数字で重複なく指定してください。");
    }
    const taken = new Set([...reserved, ...existing.map(s => s.id)]);
    const added = [];
    let next = 1;
    for (let i = 0; i < count; i++) {
      const begin = minutes(start) + i * (duration + gap);
      if (begin + duration > 1440) throw new Error("面談が翌日になります。回数や開始時刻を見直してください。");
      for (const room of ids) {
        while (taken.has("S" + next)) next++;
        added.push({ id: "S" + next++, date, time: clock(begin), room });
      }
    }
    return added;
  }

  function sample() {
    const shared = { start: "16:00", duration: 25, gap: 5, count: 3, rooms: "R1 R2" };
    const first = generate({ ...shared, date: "2027-02-01" });
    const next = generate({ ...shared, date: "2027-02-02", count: 2 }, first);
    const prefs = [[1, 2, 3], [1, 7], [2, 3], [4, 5], [5, 6], [6, 4, 8], [7, 8], [3, 7], [9, 8], [2, 1]];
    const requests = prefs.map((choices, i) => ({ id: "A" + pad(i + 1), choices: choices.map(n => "S" + n) }));
    return { slots: [...first, ...next], requests, duration: 25, locked: { A02: "S1" } };
  }

  function readTime(value) {
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error("開始時刻を24時間表記で入力してください（例 9:30）。");
    return value.padStart(5, "0");
  }

  function parseRows(raw, kind) {
    const text = raw.normalize("NFKC").replace(/^[\r\n]+|[\r\n]+$/g, "");
    if (!text.trim()) return [];
    const lines = text.split(/\r?\n/);
    if (lines.length > 120) throw new Error("面談枠と申込はそれぞれ120件までです。");
    return lines.map((line, i) => {
      const values = (/[\t、,]/.test(line) ? line.split(/[\t、,]/) : line.trim().split(/ +/)).map(v => v.trim());
      if (values.includes("")) throw new Error(`${kind}の${i + 1}行目に空欄があります。`);
      const [id, ...parts] = values;
      if (kind === "申込") return { id, choices: parts };
      if (parts.length !== 3) throw new Error(`面談枠の${i + 1}行目を「枠ID 日付 時刻 部屋ID」の順にしてください。`);
      const [date, time, room] = parts;
      return { id, date, time: readTime(time), room };
    });
  }

  function checkData(raw, previous) {
    if (!Number.isInteger(raw?.duration) || !Array.isArray(raw.slots) || !Array.isArray(raw.requests) ||
        raw.slots.length > 120 || raw.requests.length > 120 || !raw.locked || typeof raw.locked !== "object" ||
        Array.isArray(raw.locked) || Object.keys(raw.locked).length > 120) throw new Error("保存内容の形式が正しくありません。");
    const valid = value => typeof value === "string" && value.length > 0 && value.length <= 20;
    const slots = raw.slots.map(s => {
      if (!s || ![s.id, s.date, s.time, s.room].every(valid)) throw new Error("面談枠の形式を確認してください。");
      return { id: s.id, date: s.date, time: readTime(s.time), room: s.room };
    });
    const requests = raw.requests.map(r => {
      if (!r || !valid(r.id) || !Array.isArray(r.choices) || r.choices.length > 120 ||
          !r.choices.every(valid)) throw new Error("申込または希望順位の形式を確認してください。");
      return { id: r.id, choices: [...r.choices] };
    });
    if (!Object.entries(raw.locked).every(([id, slot]) => valid(id) && valid(slot))) {
      throw new Error("固定枠の形式を確認してください。");
    }
    const data = { duration: raw.duration, slots, requests, locked: { ...raw.locked } };
    const result = plan(data);
    if (previous) {
      const before = new Map(previous.slots.map(s => [s.id, s]));
      const after = new Map(slots.map(s => [s.id, s]));
      for (const [id, slot] of Object.entries(previous.locked)) {
        if (data.locked[id] !== slot) continue;
        const a = before.get(slot);
        const b = after.get(slot);
        if (a.date !== b.date || a.time !== b.time || a.room !== b.room || previous.duration !== data.duration) {
          throw new Error(`枠「${slot}」は固定済みです。日時・部屋・面談時間を変更するには、申込「${id}」の固定を解除してください。`);
        }
      }
    }
    return { data, result };
  }

  // 変更前後の比較は匿名の申込ID単位で行う。日付や部屋の変更も拾う。
  function differences(previous, current) {
    function mapping(state) {
      const slots = new Map(state.data.slots.map(s => [s.id, s]));
      const byId = new Map(state.data.requests.map(r => [r.id, "未決定"]));
      for (const { id, slot } of state.result.assignments) {
        const s = slots.get(slot);
        byId.set(id, `${s.date} ${s.time}〜${clock(minutes(s.time) + state.data.duration)} ${s.room}`);
      }
      return byId;
    }
    const before = mapping(previous);
    const after = mapping(current);
    const ids = new Set([...before.keys(), ...after.keys()]);
    return [...ids].filter(id => before.get(id) !== after.get(id))
      .map(id => [id, before.get(id) ?? "新規", after.get(id) ?? "取消"]);
  }

  const slotText = slots => slots.map(s => [s.id, s.date, s.time, s.room].join(" ")).join("\n");
  const requestText = requests => requests.map(r => [r.id, ...r.choices].join(" ")).join("\n");

  function mount(root, ui) {
    const { el, btn, save, csv, announce } = ui;
    const { ics, message } = window.manabi.calendar;
    let state = checkData(sample());
    let undo = [];
    let redo = [];
    let view = "schedule";
    let recipient = "";
    let changes = [];
    let dirty = false;

    function discardDraft() {
      return !dirty || window.confirm("未反映の変更が消えます。画面を切り替えますか？");
    }

    function update(raw, target = view) {
      const next = checkData(raw, state.data);
      changes = differences(state, next);
      undo = [...undo.slice(-19), state];
      redo = [];
      state = next;
      view = target;
      recipient = "";
      render();
      announce(`再計算しました。日時・部屋の変更は${changes.length}件です。`);
    }

    function travel(from, to) {
      if (!from.length || !discardDraft()) return;
      to.push(state);
      const next = from.pop();
      changes = differences(state, next);
      state = next;
      recipient = "";
      if (view === "letter") view = "schedule";
      render();
    }

    function load(raw, ask = true) {
      const next = checkData(raw);
      if (ask && !window.confirm("現在の面談データと操作履歴を消去し、内容を入れ替えますか？")) return;
      undo = [];
      recipient = "";
      redo = [];
      changes = [];
      state = next;
      view = "schedule";
      render();
    }

    function table(headers, rows) {
      const scroll = el("div", "table-scroll");
      const grid = el("table");
      const head = grid.createTHead().insertRow();
      for (const title of headers) head.append(el("th", "", title));
      const body = grid.createTBody();
      for (const row of rows) {
        const tr = body.insertRow();
        for (const value of row) tr.insertCell().append(value);
      }
      scroll.append(grid);
      return scroll;
    }

    function guarded(host, action) {
      const warning = el("p", "warning");
      warning.setAttribute("role", "alert");
      warning.hidden = true;
      host.append(warning);
      return () => {
        warning.hidden = true;
        try { action(); }
        catch (err) {
          warning.textContent = err.message;
          warning.hidden = false;
          warning.scrollIntoView({ block: "nearest" });
        }
      };
    }

    function editor() {
      const layout = el("div", "meeting-editor");
      const generator = el("section", "panel");
      const edit = el("section", "panel");
      const { data } = state;
      let fresh = false;
      function input(parent, label, type, value, hint) {
        const control = el(type === "textarea" ? "textarea" : "input");
        if (type !== "textarea") control.type = type;
        else control.rows = 7;
        control.value = value;
        control.autocomplete = "off";
        control.spellcheck = false;
        const field = el("label", "", label);
        field.append(control);
        if (hint) field.append(el("span", "hint", hint));
        parent.append(field);
        return control;
      }
      generator.append(el("h2", "", "面談枠をまとめて追加"));
      const date = input(generator, "面談日", "date", data.slots.at(-1).date);
      const start = input(generator, "開始時刻", "time", "17:30");
      const gap = input(generator, "面談間の休憩（分）", "number", 5);
      const count = input(generator, "部屋あたりの回数", "number", 3);
      const rooms = input(generator, "部屋ID", "text", "R1 R2", "複数の場合は空白で区切ります。");
      edit.append(el("h2", "", "面談条件と申込の編集"));
      const duration = input(edit, "1回の面談時間（分・全枠共通）", "number", data.duration);
      const slots = input(edit, "面談枠", "textarea", slotText(data.slots), "枠ID 日付 開始時刻 部屋ID の順で1行1枠。例　S1 2027-02-01 16:00 R1");
      const requests = input(edit, "申込IDと希望する枠ID", "textarea", requestText(data.requests),
        "例　A01 S1 S3 なら第1希望はS1、第2希望はS3。氏名は使用せず、IDは英数字で入力してください。各欄は最大120行。表計算ソフトから貼り付けられます。");
      const locks = input(edit, "申込IDと固定する枠ID（任意）", "textarea",
        Object.entries(data.locked).map(pair => pair.join(" ")).join("\n"), "1行に1組。空欄にすると固定をすべて解除します。");
      locks.rows = 2;
      function assemble() {
        const fixed = parseRows(locks.value, "申込");
        if (fixed.some(row => row.choices.length !== 1) || new Set(fixed.map(r => r.id)).size !== fixed.length) {
          throw new Error("固定する枠は1申込につき1つだけ指定してください。");
        }
        return { slots: parseRows(slots.value, "面談枠"), duration: Number(duration.value),
          requests: parseRows(requests.value, "申込"), locked: Object.fromEntries(fixed.map(r => [r.id, r.choices[0]])) };
      }
      generator.append(btn("面談枠に追加", "btn", guarded(generator, () => {
        if (!gap.value) throw new Error("休憩時間を入力してください。");
        const list = parseRows(slots.value, "面談枠");
        // 削除直後の枠番号と、申込・固定欄で参照中の番号は別の日時に使わない。
        const reserved = fresh ? [] : data.slots.map(s => s.id);
        for (const field of [requests, locks]) {
          for (const row of parseRows(field.value, "申込")) reserved.push(...row.choices);
        }
        const extra = generate({ date: date.value, start: start.value, duration: Number(duration.value),
          gap: Number(gap.value), count: Number(count.value), rooms: rooms.value }, list, reserved);
        const combined = list.concat(extra);
        plan({ slots: combined, requests: [{ id: "test", choices: [combined[0].id] }], duration: Number(duration.value) });
        slots.value = slotText(combined);
        slots.scrollTop = slots.scrollHeight;
        announce(`${extra.length}枠を追加しました。再計算すると日程表に反映されます。`);
      })));
      generator.append(el("p", "hint", "同じ部屋の時間帯は重複できません。複数の部屋を並行して使う場合は、部屋ごとに担当者を確保してください。"));
      const clear = btn("新しい面談を作る", "bare", () => {
        if (!window.confirm("編集中の欄を空にします。再計算すると前の面談データと履歴も消去されます。新規作成しますか？")) return;
        fresh = true;
        slots.value = requests.value = locks.value = "";
        date.focus();
      });
      const actions = el("div", "toolbar");
      const apply = btn("割り当てを再計算", "btn primary", guarded(edit, () => {
        if (fresh) load(assemble(), false);
        else update(assemble(), "schedule");
      }));
      actions.append(apply, btn("変更を取り消す", "btn", () => { view = "schedule"; render(); }));
      edit.append(actions);
      generator.append(clear);
      layout.append(generator, edit);
      return layout;
    }

    function schedule(container) {
      const { data, result } = state;
      const assigned = new Map(result.assignments.map(a => [a.slot, a]));
      const slots = [...data.slots].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time) || a.room.localeCompare(b.room, "ja", { numeric: true }));
      const rows = slots.map(s => {
        const a = assigned.get(s.id);
        return [s.date, s.time + "〜" + clock(minutes(s.time) + data.duration), s.room, s.id,
          a?.id ?? "空き", a ? "第" + a.rank + "希望" : "—", a ? (a.locked ? "固定済み" : "自動") : "—"];
      });
      const headers = ["日付", "時間", "部屋", "枠ID", "申込ID", "順位", "状態"];
      const top = el("div", "toolbar screen");
      top.append(btn("予定表CSV", "btn", () => save("meetings.csv", csv({ headers, rows }), "text/csv;charset=utf-8")),
        btn("カレンダー用ICS", "btn", () => save("meetings.ics", ics(data, result.assignments), "text/calendar;charset=utf-8")),
        btn("日程表を印刷", "btn", () => window.print()));
      container.append(el("h2", "", "面談日程表"), top, table(headers, rows.map(row => {
        const cells = [...row];
        cells[4] = el("span", row[4] === "空き" ? "vacant" : "booked", row[4]);
        return cells;
      })));
      if (result.waiting.length) {
        const pending = result.waiting.map(r => [r.id, r.reason]);
        container.append(el("h3", "", "再調整が必要な申込"), table(["申込ID", "未決定の理由"], pending));
      }
      container.append(el("p", "hint", "申込数を優先し、次に希望順位の合計を最小にしています。ICSは日本時間で、決定した面談のみを書き出します。"));
    }

    function adjust(container) {
      const { data, result } = state;
      const byId = new Map(result.assignments.map(a => [a.id, a]));
      const bySlot = new Map(result.assignments.map(a => [a.slot, a.id]));
      const slots = new Map(data.slots.map(s => [s.id, s]));
      const rows = [];
      const menus = new Map();
      const options = el("div", "toolbar");
      container.append(el("h2", "", "決定済みの予約を固定"), el("p", "hint", "固定する希望枠を選び、再計算してください。「自動」の申込だけが再調整の対象になります。複数人を同時に変更できます。"));
      for (const r of data.requests) {
        const menu = el("select");
        menu.setAttribute("aria-label", r.id + "の固定枠");
        menu.add(new Option("自動", ""));
        const assigned = byId.get(r.id);
        for (const id of r.choices) {
          const slot = slots.get(id);
          const owner = bySlot.get(id);
          const label = owner && owner !== r.id ? "（" + owner + "）" : "";
          menu.add(new Option(`${id}　${slot.date.slice(5)} ${slot.time} ${slot.room}${label}`, id));
        }
        menu.value = assigned?.locked ? assigned.slot : "";
        menu.onchange = () => { dirty = true; };
        menus.set(r.id, menu);
        rows.push([r.id, r.choices.join(" → "), assigned ? assigned.slot : "未決定", menu]);
      }
      options.append(btn("割り当てを固定して再計算", "btn primary", guarded(container, () => {
        const locked = Object.fromEntries([...menus].filter(([, menu]) => menu.value).map(([id, menu]) => [id, menu.value]));
        update({ ...data, locked }, "schedule");
      })), btn("全員の現状を選択", "btn", () => {
        dirty = true;
        for (const [id, menu] of menus) menu.value = byId.get(id)?.slot ?? "";
      }), btn("すべて自動に戻す", "bare", () => {
        dirty = true;
        menus.forEach(menu => { menu.value = ""; });
      }));
      container.append(table(["申込ID", "希望順", "現在の枠", "固定する枠"], rows), options);
    }

    function correspondence(container) {
      const { data, result } = state;
      container.append(el("h2", "screen", "面談日時のご案内"));
      const chooser = el("select");
      chooser.setAttribute("aria-label", "連絡する申込ID");
      chooser.add(new Option("申込IDを選択", ""));
      for (const a of result.assignments) chooser.add(new Option(a.id + "　" + a.slot, a.id));
      if (result.assignments.some(a => a.id === recipient)) chooser.value = recipient;
      const draft = el("textarea", "screen");
      draft.rows = 11;
      draft.setAttribute("aria-label", "連絡文");
      const printed = el("div", "letter print-only");
      draft.placeholder = "連絡する申込IDを選ぶと、その人の案内文が表示されます。";
      function select() {
        if (!discardDraft()) {
          chooser.value = recipient;
          return;
        }
        dirty = false;
        recipient = chooser.value;
        const booking = result.assignments.find(a => a.id === recipient);
        draft.disabled = !booking;
        for (const action of actions.querySelectorAll("button")) action.disabled = !booking;
        draft.value = booking ? message(data, booking) : "";
        printed.textContent = draft.value;
      }
      chooser.onchange = select;
      draft.oninput = () => { dirty = true; printed.textContent = draft.value; };
      const actions = el("div", "toolbar screen");
      actions.append(chooser, btn("文面をコピー", "btn", async () => {
        try {
          await navigator.clipboard.writeText(draft.value);
          announce("文面をコピーしました。");
        } catch {
          draft.select();
          announce("選択した文章を手動でコピーしてください。");
        }
      }), btn("個別の予定を保存", "btn", () => {
        const booking = result.assignments.find(a => a.id === recipient);
        save("appointment.ics", ics(data, [booking]), "text/calendar;charset=utf-8");
      }), btn("文面を印刷", "btn", () => window.print()));
      select();
      container.append(actions, draft, printed, el("p", "hint screen", "文面は直接編集できます。別の申込や画面に切り替えると編集は消え、保存ファイルにも含まれません。宛先と内容を確認してからお使いください。自動送信はしません。"));
    }

    function render() {
      dirty = false;
      root.replaceChildren();
      if (view === "edit") {
        root.append(editor());
        return;
      }
      const { data, result } = state;
      const controls = el("div", "toolbar screen tools");
      const back = btn("元に戻す", "bare", () => travel(undo, redo));
      const next = btn("やり直す", "bare", () => travel(redo, undo));
      back.disabled = !undo.length;
      next.disabled = !redo.length;
      controls.append(btn("面談枠・申込を編集", "btn primary", () => { if (discardDraft()) { view = "edit"; render(); } }), back, next,
        btn("保存", "btn", () => ui.backup("meetings", data)), btn("読込", "btn", () => ui.restore("meetings", load)),
        btn("入力例に戻す", "bare", () => load(sample())));
      const overview = el("dl", "metrics screen");
      const metrics = [["決定 / 申込", result.assignments.length + " / " + data.requests.length + " 組"],
        ["第1希望", result.assignments.filter(a => a.rank === 1).length + " 組"], ["固定済み", Object.keys(data.locked).length + " 組"],
        ["未決定", result.waiting.length + " 組"], ["空き枠", result.free.length + " 枠"]];
      for (const [title, value] of metrics) {
        const part = el("div", title === "未決定" && result.waiting.length ? "attention" : "");
        part.append(el("dt", "", title), el("dd", "", value));
        overview.append(part);
      }
      const tabs = el("div", "toolbar screen tabs");
      const panel = el("section", "panel meeting-output");
      const views = [
        ["schedule", "日程表", schedule], ["adjust", "固定・再調整", adjust], ["letter", "個別連絡", correspondence],
        ["diff", `変更点（${changes.length}）`, area => area.append(el("h2", "", "直前の操作による変更"),
          changes.length ? table(["申込ID", "変更前", "変更後"], changes) : el("p", "hint", "変更された日程はありません。"))],
      ];
      for (const [id, label, display] of views) {
        const control = btn(label, "bare", () => {
          if (view === id || !discardDraft()) return;
          view = id;
          render();
        });
        control.setAttribute("aria-pressed", view === id);
        tabs.append(control);
        if (view === id) display(panel);
      }
      root.append(controls, overview, tabs, panel, el("p", "hint screen", "保存対象は再計算済みの面談枠・申込・固定設定です。個人情報を含めず、作業後は保存ファイルを安全な場所で管理してください。"));
    }
    render();
  }

  if (node) module.exports = { generate, parseRows, checkData, sample, differences };
  else window.manabi.meetings = mount;
})();
