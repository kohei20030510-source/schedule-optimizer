(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows, day, iso, clock, time, round } =
    node ? require("./common.js") : window.manabi.common;

  const yen = n => n.toLocaleString("ja-JP") + " 円";
  const int = (raw, label, min, max) => value(raw, label, min, max, true);
  const sum = (items, amount) => items.reduce((total, x) => total + amount(x), 0);
  const allDay = (date, title, description) => ({ date: iso(date), title, description });
  const asOf = () => input("asOf", "集計基準日", { type: "date" });
  const option = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { step: 1, optional: true, initial: String(initial), hint });
  const ledger = (key, label, hint, count = 4, optional = false) =>
    area(key, label, hint, { rows: count, optional, maxLength: 60000 });

  function read(text, name, limit, widths, parse) {
    return rows(text, name, limit).map((line, i) => {
      const at = `${name}の${i + 1}行目`;
      const normalized = line.normalize("NFKC");
      const tab = normalized.includes("\t");
      const comma = !tab && /[,、]/.test(normalized);
      const delimiter = tab ? "\t" : comma ? /[,、]/ : / +/;
      const parts = normalized.split(delimiter).map(part => part.trim());
      if (!widths.includes(parts.length) || parts.some(s => !s || /[\p{Cc}\p{Cf}]/u.test(s))) {
        throw new Error(`${at}は${widths.join("列または")}列です。空欄や区切り文字を確認してください。`);
      }
      return parse(parts, at, comma);
    });
  }

  function code(id, at) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(id)) {
      throw new Error(at + "のIDは英数字で始め、英数字・ハイフン・下線を使って20字以内にしてください。");
    }
    return id;
  }

  function unique(map, id, data, at) {
    if (map.has(id)) throw new Error(at + "は既に登録されています。重複を確認してください。");
    map.set(id, data);
  }

  function find(map, id, at) {
    if (!map.has(id)) throw new Error(`${at}の「${id}」は一覧にありません。`);
    return map.get(id);
  }

  function checkPast(text, at, today) {
    const date = day(text, at);
    if (date > today) throw new Error(at + "に基準日より後の記録があります。");
    return date;
  }

  function output(result, tasks, events = []) {
    if (tasks.length) result.tasks = tasks;
    if (events.length) result.events = events;
    return result;
  }

  function invoices(v) {
    const today = day(v.asOf, "集計基準日");
    const lead = int(v.alertDays || "3", "確認期間", 0, 365);
    const mode = v.allocation || "hold";
    if (!["hold", "oldest"].includes(mode)) throw new Error("請求IDのない入金の扱いを選んでください。");
    const bills = new Map();
    read(v.invoices, "請求", 200, [4], ([id, person, date, amount], at) => {
      const total = int(amount, at + "の金額", 1, 1000000000);
      unique(bills, code(id, at), { id, person: code(person, at), due: day(date, at), total, balance: total }, at);
    });
    const sorted = [...bills.values()].sort((a, b) => a.due - b.due);
    const receipts = new Map();
    if (v.payments) read(v.payments, "入金", 300, [4, 5], ([id, person, date, amount, target = "-"], at, comma) => {
      if (comma && /^\d{3}$/.test(target)) {
        throw new Error(at + "の金額と請求IDの境界が曖昧です。桁区切りを外し、列は空白かタブで区切ってください。");
      }
      if (target !== "-") code(target, at);
      unique(receipts, code(id, at), { id, person: code(person, at), date: checkPast(date, at, today),
        amount: int(amount, at + "の金額", 1, 1000000000), target }, at);
    });

    // 先に請求番号が明示された入金を充当し、残った請求だけを自動配分する。
    const payments = [...receipts.values()].sort((a, b) =>
      Number(a.target === "-") - Number(b.target === "-") || a.date - b.date);
    const allocations = [], held = [], tasks = [], events = [];
    for (const p of payments) {
      const direct = p.target !== "-";
      const bill = bills.get(p.target);
      const candidates = direct ? [bill] : sorted;
      let reason = "";
      if (direct && !bill) reason = "請求IDが未登録";
      else if (direct && bill.person !== p.person) reason = "生徒IDが不一致";
      else if (!direct && mode === "hold") reason = "請求IDなし";
      let balance = p.amount;
      if (!reason) for (const b of candidates) {
        if (b.person !== p.person || !b.balance) continue;
        const applied = Math.min(balance, b.balance);
        balance -= applied;
        b.balance -= applied;
        allocations.push([p.id, iso(p.date), b.id, p.person, applied]);
        if (!balance) break;
      }
      if (balance) {
        held.push([p.id, p.person, p.target, balance, reason || "充当先なし・超過"]);
        tasks.push(`入金 ${p.id} の未充当額 ${yen(balance)} の扱いを確認する`);
      }
    }
    const unpaid = sum(sorted, b => b.balance);
    const paid = sum(sorted, b => b.total - b.balance);
    const billRows = sorted.map(b => {
      const until = b.due - today;
      if (b.balance) {
        if (until <= lead) tasks.push(`請求 ${b.id} の未入金 ${yen(b.balance)} を確認する`);
        if (until >= 0) events.push(allDay(b.due, "入金確認 " + b.id, "入金記録と照合"));
      }
      const status = !b.balance ? "入金済み" : until < 0 ? `${-until}日超過` : until === 0 ? "本日期限" : `残り${until}日`;
      return [b.id, b.person, iso(b.due), b.total, b.total - b.balance, b.balance, status];
    });
    const tables = [table("期限順の請求一覧（円）", ["請求ID", "生徒ID", "期限", "請求額", "充当額", "残額", "状況"], billRows)];
    if (held.length) tables.push(table("確認が必要な入金", ["入金ID", "生徒ID", "指定先", "未充当額（円）", "理由"], held));
    if (allocations.length) tables.push(table("消し込み明細", ["入金ID", "入金日", "請求ID", "生徒ID", "充当額（円）"], allocations));
    return output({
      title: "請求と入金の照合結果", metrics: [["充当済み", yen(paid)], ["未入金", yen(unpaid)], ["未充当", yen(sum(held, h => h[3]))]],
      text: `請求総額は${yen(paid + unpaid)}、うち期限を過ぎた残額は${yen(sum(sorted.filter(b => b.due < today), b => b.balance))}です。`,
      tables, note: "請求IDの指定を優先します。指定先の残額を超えた分、IDが一致しない分は自動で振り替えません。返金や口座への操作は行いません。",
    }, tasks, events);
  }

  function inventory(v) {
    const today = day(v.asOf, "集計基準日");
    const lead = int(v.leadDays, "納品までの日数", 0, 180);
    const period = int(v.coverDays || "14", "納品後の日数", 1, 180);
    const safety = int(v.reserve || "0", "確保する予備", 0, 10000);
    const arrival = iso(today + lead);
    const until = iso(today + lead + period);
    const stock = new Map();
    read(v.items, "在庫", 100, [6], ([id, now, held, use, price, lot], at) => {
      unique(stock, code(id, at), {
        id, free: int(now, at + "の在庫", 0, 100000) - int(held, at + "の取置数", 0, 100000),
        use: int(use, at + "の週使用数", 0, 10000), price: int(price, at + "の単価", 0, 100000),
        lot: int(lot, at + "の発注単位", 1, 10000), incoming: new Map(),
      }, at);
    });
    if (v.incoming) read(v.incoming, "入荷予定", 300, [3], ([id, date, copies], at) => {
      const item = find(stock, id, at);
      const d = day(date, at) - today;
      if (d < 1 || d > lead + period) throw new Error(at + "の入荷日は基準日翌日から予測終了日までです。");
      item.incoming.set(d, (item.incoming.get(d) ?? 0) + int(copies, at + "の入荷数", 1, 100000));
    });

    const forecast = [], orders = [], tasks = [];
    for (const item of stock.values()) {
      // 各日の始めに入荷し、その日の終了までに週使用量の経過日数分を消費する。
      let minimum = Infinity, incoming = 0, firstShortage = null, urgent = 0, rest;
      for (let d = 0; d <= lead + period; d++) {
        incoming += item.incoming.get(d) ?? 0;
        rest = item.free + incoming - Math.ceil(item.use * d / 7);
        if (rest < 0 && firstShortage === null) firstShortage = iso(today + d);
        if (d < lead) urgent = Math.max(urgent, -rest);
        else minimum = Math.min(minimum, rest);
      }
      const lots = Math.ceil(Math.max(0, safety - minimum) / item.lot);
      const quantity = lots * item.lot;
      forecast.push([item.id, item.free, incoming, firstShortage ?? "なし", urgent, rest + quantity]);
      if (urgent) tasks.push(`${item.id} の納品前の不足分（最大${urgent}冊）を手配する`);
      if (quantity) {
        orders.push([item.id, lots, item.lot, quantity, item.price, item.price * quantity]);
        tasks.push(`${item.id} の発注候補 ${quantity}冊と納期を確認する`);
      }
    }
    const cost = sum(orders, o => o[5]);
    const urgentCount = forecast.filter(f => f[4]).length;
    const budget = v.budget ? int(v.budget, "予算", 0, 1000000000000) : null;
    const tables = [table("在庫の見通し（冊）", ["教材ID", "取置後", "入荷予定", "未発注時の初回不足日", "納品前の最大不足", "発注後の期末残"], forecast)];
    if (orders.length) tables.unshift(table("発注候補", ["教材ID", "口数", "冊／口", "発注冊数", "単価（円）", "金額（円）"], orders));
    const margin = budget === null ? "" : budget < cost ? `予算を${yen(cost - budget)}超過します。` : `予算残は${yen(budget - cost)}です。`;
    return output({
      title: orders.length ? "教材の発注候補と不足予測" : urgentCount ? "納品前に不足する教材があります" : "追加発注の必要はありません",
      metrics: [["発注候補", sum(orders, o => o[3]) + " 冊"], ["見積額", yen(cost)], ["納品前に不足", urgentCount + " 点"]],
      text: `新規の納品予定日は${arrival}、予測終了日は${until}です。${margin}`,
      tables, note: "週使用数を日割りし、累計の端数を切り上げます。納品日以降に予備を確保できる最小の発注単位で計算します。先に不足分を手配したら在庫を更新してください。",
    }, tasks, orders.length ? [allDay(today + lead, "教材の入荷確認", `${orders.length}種類の納品を確認`)] : []);
  }

  function loans(v) {
    const today = day(v.asOf, "集計基準日");
    const lead = int(v.remind || "3", "事前確認日数", 0, 60);
    const records = new Map();
    read(v.loans, "貸出記録", 300, [5], ([id, asset, user, from, to], at) => {
      const start = checkPast(from, at, today);
      const due = day(to, at);
      if (due < start) throw new Error(at + "の返却期限が貸出日より前です。");
      unique(records, code(id, at), { id, asset: code(asset, at), user: code(user, at), start, due, original: due }, at);
    });
    if (v.extensions) read(v.extensions, "延長", 300, [2], ([id, date], at) => {
      const loan = find(records, id, at);
      const revised = day(date, at);
      if (loan.due !== loan.original || revised <= loan.original) throw new Error(at + "には元の期限より後の最終期限を1回だけ指定してください。");
      loan.due = revised;
    });
    if (v.returns) read(v.returns, "返却記録", 300, [2], ([id, date], at) => {
      const loan = find(records, id, at);
      const back = checkPast(date, at, today);
      if (back < loan.start || loan.back !== undefined) throw new Error(at + "の返却日または重複を確認してください。");
      loan.back = back;
    });
    const latest = new Map();
    // 同日に複数回貸した備品は、当日中に返却されたものを先に確認する。
    const sorted = [...records.values()].sort((a, b) => a.start - b.start || (a.back ?? today + 1) - (b.back ?? today + 1));
    for (const l of sorted) {
      const previous = latest.get(l.asset);
      if (previous && (previous.back === undefined || previous.back > l.start)) {
        throw new Error(`備品「${l.asset}」の貸出期間が重複しています（${previous.id}、${l.id}）。`);
      }
      latest.set(l.asset, l);
    }

    const tasks = [], events = [], borrowers = new Map();
    const details = sorted.sort((a, b) => a.due - b.due).map(l => {
      const active = l.back === undefined;
      const late = Math.max(0, (l.back ?? today) - l.due);
      if (active) {
        if (!borrowers.has(l.user)) borrowers.set(l.user, []);
        borrowers.get(l.user).push(l);
        if (l.due - today <= lead) tasks.push(`${l.user} に ${l.asset} の返却予定を確認する（期限 ${iso(l.due)}）`);
        if (l.due >= today) events.push(allDay(l.due, "返却確認 " + l.asset, "貸出中の備品を確認"));
      }
      const status = active ? (late ? "期限超過" : today === l.due ? "本日期限" : "貸出中") : "返却済み";
      return [l.id, l.asset, l.user, iso(l.start), iso(l.due), active ? "—" : iso(l.back), status, late];
    });
    const outstanding = sorted.filter(l => l.back === undefined);
    const totals = [...borrowers].map(([id, items]) => [id, items.length, items.filter(l => l.due < today).length,
      iso(items[0].due), items.map(l => l.asset).join("、")]);
    const tables = [table("返却期限順の記録", ["貸出ID", "備品ID", "借主ID", "貸出日", "有効期限", "返却日", "状態", "超過日数"], details)];
    if (totals.length) tables.unshift(table("借主別の未返却一覧", ["借主ID", "未返却", "超過", "最初の期限", "備品ID"], totals));
    return output({
      title: "貸出状況と返却の確認",
      metrics: [["貸出中", outstanding.length + " 件"], ["期限超過", outstanding.filter(l => l.due < today).length + " 件"], ["返却済み", (sorted.length - outstanding.length) + " 件"]],
      tables, note: "期限当日は超過に含めません。延長がある場合は変更後の期限で判定します。同日の返却と再貸出は返却が先とみなします。",
    }, tasks, events);
  }

  function trials(v) {
    const today = day(v.asOf, "集計基準日");
    const response = int(v.contactDays || "1", "初回連絡までの日数", 0, 90);
    const follow = int(v.followDays || "3", "再連絡までの日数", 0, 90);
    const cases = new Map();
    read(v.leads, "問合せ", 200, [4], ([id, date, topic, staff], at) => {
      if (topic.length > 24) throw new Error(at + "の教科は24文字以内です。");
      unique(cases, code(id, at), { id, staff: code(staff, at), topic, received: checkPast(date, at, today), state: "未連絡" }, at);
    });
    if (v.history) {
      const history = read(v.history, "対応履歴", 1000, [3, 4], ([id, date, action, scheduled], at) => {
        const item = find(cases, id, at);
        const when = checkPast(date, at, today);
        if (when < item.received) throw new Error(at + "は受付前の日付です。");
        if (!["連絡", "予約", "変更", "取消", "実施", "入塾", "見送り"].includes(action)) throw new Error(at + "の対応区分を確認してください。");
        const booking = ["予約", "変更"].includes(action);
        if (booking !== Boolean(scheduled)) throw new Error(at + "では予約・変更のときだけ末尾に体験日を指定してください。");
        const reserved = booking ? day(scheduled, at) : undefined;
        if (booking && reserved < when) throw new Error(at + "の体験日が対応日より前です。");
        return { item, when, action, reserved, at };
      }).sort((a, b) => a.when - b.when);

      for (const { item, when, action, reserved, at } of history) {
        if (item.closed) throw new Error(at + "は対応終了後の履歴です。");
        if (action === "連絡") {
          if (item.state === "未連絡") item.state = "連絡済み";
        } else if (action === "入塾" || action === "見送り") {
          item.state = action;
          item.closed = true;
        } else if (action === "実施") {
          if (item.attended) throw new Error(at + "は体験実施の重複です。");
          if (item.booking !== undefined && when !== item.booking) {
            throw new Error(at + "の実施日が予約日と異なります。日程の変更があれば実施の前に「変更」を記録してください。");
          }
          item.state = "体験済み";
          item.attended = true;
          delete item.booking;
        } else {
          if (item.attended || (action === "予約") !== (item.booking === undefined)) {
            throw new Error(at + "の予約状態と対応区分が一致しません。");
          }
          item.booking = reserved;
          item.state = action === "取消" ? "予約取消" : "予約中";
        }
        item.last = when;
      }
    }
    const report = [], tasks = [], events = [], staff = new Map();
    for (const c of cases.values()) {
      if (!staff.has(c.staff)) staff.set(c.staff, [c.staff, 0, 0, 0, 0]);
      const summary = staff.get(c.staff);
      summary[1]++;
      if (c.attended) summary[2]++;
      if (c.state === "入塾") summary[3]++;
      let next = "完了", target = null;
      if (!c.closed) {
        if (c.booking !== undefined) {
          target = c.booking;
          next = target < today ? "実施状況の確認" : "体験授業";
        } else {
          target = c.last === undefined ? c.received + response : c.last + follow;
          next = c.attended ? "体験後の連絡" : c.last === undefined ? "初回連絡" : "日程の再確認";
        }
        if (target <= today) {
          summary[4]++;
          tasks.push(`${c.staff}・${c.id} の${next}`);
        }
        if (target >= today) events.push(allDay(target, next + " " + c.id, "担当 " + c.staff));
      }
      report.push([c.id, c.staff, c.topic, c.state, next, target === null ? "—" : iso(target),
        target === null ? "—" : target < today ? "要確認" : target === today ? "本日" : "予定"]);
    }
    report.sort((a, b) => a[5] < b[5] ? -1 : a[5] > b[5] ? 1 : 0);
    return output({
      title: "体験授業と次の対応", metrics: [["問合せ", cases.size + " 件"], ["本日までの確認", tasks.length + " 件"], ["入塾", report.filter(r => r[3] === "入塾").length + " 件"]],
      tables: [
        table("次回対応順の一覧", ["問合せID", "担当ID", "教科", "進捗", "次の対応", "対応日", "確認"], report),
        table("担当別の状況", ["担当ID", "受付", "体験実施", "入塾", "要確認・本日"], [...staff.values()]),
      ],
      note: "1件につき体験1回を想定します。予約日を過ぎても「実施」の記録がなければ確認対象です。連絡日の目安は暦日で計算します。",
    }, tasks, events);
  }

  function applications(v) {
    const today = day(v.asOf, "集計基準日");
    const current = time(v.atTime, "基準時刻");
    const buffer = int(v.buffer || "3", "準備日数", 0, 90);
    const blackout = new Set(v.holidays ? v.holidays.split(/[\s,、，]+/).map(s => day(s, "準備できない日")) : []);
    const weekdays = "日月火水木金土";
    const off = new Set((v.offDays || "").replace(/[\s,、，]/g, ""));
    if (off.size >= 7 || [...off].some(d => !weekdays.includes(d))) throw new Error("準備できない曜日を「土日」のように指定し、週に1日以上は空けてください。");
    const available = d => !blackout.has(d) && !off.has(weekdays[((d + 4) % 7 + 7) % 7]);
    const records = new Map();
    read(v.deadlines, "手続き", 200, [6], ([id, school, task, date, hour, method], at) => {
      if (task.length > 20 || method.length > 20) throw new Error(at + "の手続き名と条件は各20文字以内です。");
      const due = day(date, at);
      const cutoff = hour === "-" ? null : time(hour, at);
      let prepare = due;
      let remaining = buffer;
      while (remaining > 0) {
        prepare--;
        if (available(prepare)) remaining--;
      }
      unique(records, code(id, at), { id, school: code(school, at), task, method, due, cutoff, prepare, dependencies: [] }, at);
    });
    const completed = new Set();
    if (v.completed) for (const id of v.completed.normalize("NFKC").split(/[\s,、]+/)) {
      find(records, id, "完了済みID");
      if (completed.has(id)) throw new Error("完了済みIDが重複しています。");
      completed.add(id);
    }
    if (v.links) read(v.links, "前提手続き", 400, [2], ([after, before], at) => {
      const next = find(records, after, at);
      find(records, before, at);
      if (next.dependencies.includes(before)) throw new Error(at + "の前提手続きが重複しています。");
      next.dependencies.push(before);
    });
    const visiting = new Set(), visited = new Set();
    function visit(id) {
      if (visited.has(id)) return;
      if (visiting.has(id)) throw new Error(`手続き「${id}」の前提が循環しています。`);
      visiting.add(id);
      for (const dependency of records.get(id).dependencies) visit(dependency);
      visiting.delete(id);
      visited.add(id);
    }
    for (const id of records.keys()) visit(id);

    const sorted = [...records.values()].sort((a, b) => a.due - b.due || (a.cutoff ?? 1440) - (b.cutoff ?? 1440));
    const tasks = [], events = [], agenda = [], conflicts = [];
    let expired = 0;
    for (const a of sorted) {
      const done = completed.has(a.id);
      const past = a.due < today || (a.due === today && a.cutoff !== null && a.cutoff < current);
      const missing = a.dependencies.filter(id => !completed.has(id));
      if (done && missing.length) throw new Error(`完了済みの「${a.id}」に未完了の前提があります。完了欄を確認してください。`);
      for (const id of missing) {
        const pre = records.get(id);
        const later = pre.due > a.due || (pre.due === a.due && a.cutoff !== null && (pre.cutoff ?? 1440) >= a.cutoff);
        conflicts.push([a.id, id, iso(pre.due), later ? "先に済ませる時刻を確認" : "完了待ち"]);
      }
      const status = done ? "完了" : past ? "期限経過" : a.due === today ? "本日期限" :
        missing.length ? "前提あり" : a.prepare <= today ? "準備開始" : "予定";
      const cutoff = a.cutoff === null ? "時刻要確認" : clock(a.cutoff);
      agenda.push([a.id, a.school, a.task, iso(a.due), cutoff, a.method, iso(a.prepare), status]);
      if (done) continue;
      if (past) expired++;
      const name = a.school + " " + a.task + "（" + a.id + "）";
      tasks.push(name + (past ? " の対応可否を確認する" : " を確認する") + (missing.length ? "　先に " + missing.join("、") : ""));
      if (past) continue;
      if (a.prepare >= today && a.prepare < a.due) events.push(allDay(a.prepare, "準備 " + name, "要項と必要書類を確認"));
      const deadline = allDay(a.due, "期限 " + name, a.method + " " + cutoff);
      if (a.cutoff !== null) Object.assign(deadline, { start: cutoff, duration: 1 });
      events.push(deadline);
    }
    const tables = [table("手続きの期限順一覧", ["ID", "志望先", "手続き", "期限", "時刻", "条件", "準備開始", "状況"], agenda)];
    if (conflicts.length) tables.push(table("先に済ませる手続き", ["後続ID", "前提ID", "前提の期限", "確認事項"], conflicts));
    return output({
      title: "出願・納付の進行表", metrics: [["未完了", tasks.length + " 件"], ["未完了で期限経過", expired + " 件"], ["完了", completed.size + " 件"]],
      text: "入力した期限は当該年度の最新の募集要項で再確認してください。必着・消印有効の区別や振込の受付時間に注意してください。",
      tables, note: "入力した日本時間の期限は動かさず、準備日だけを指定した曜日・日付を除いて逆算します。時刻未指定の期限は当日中は本日期限として扱います。出願や納付の操作は行いません。",
    }, tasks, events);
  }

  function waitlist(v) {
    const courses = new Map();
    read(v.courses, "講座", 100, [2], ([id, n], at) => {
      const capacity = int(n, at + "の定員", 0, 10000);
      unique(courses, code(id, at), { id, capacity, next: capacity, applicants: new Map() }, at);
    });
    read(v.entries, "申込", 500, [2], ([course, id], at) => {
      const c = find(courses, course, at);
      unique(c.applicants, code(id, at), { id, original: c.applicants.size + 1, cancelled: false }, at);
    });
    if (v.cancellations) read(v.cancellations, "取消", 500, [2], ([course, id], at) => {
      const person = find(find(courses, course, at).applicants, id, at);
      if (person.cancelled) throw new Error(at + "は二重取消です。");
      person.cancelled = true;
    });
    const changes = new Map();
    if (v.newLimits) read(v.newLimits, "定員変更", 100, [2], ([id, n], at) => {
      const c = find(courses, id, at);
      unique(changes, id, int(n, at + "の変更後定員", 0, 10000), at);
      c.next = changes.get(id);
    });
    const deadline = v.replyBy ? day(v.replyBy, "回答期限") : null;
    const summary = [], details = [], promotions = [], tasks = [], events = [];
    for (const c of courses.values()) {
      let active = 0, promoted = 0, cancelled = 0;
      for (const p of c.applicants.values()) {
        const initial = p.original <= c.capacity;
        if (p.cancelled) cancelled++;
        else active++;
        const assigned = !p.cancelled && active <= c.next;
        if (!p.cancelled && initial && !assigned) throw new Error(`${c.id} の変更後定員が既存の受講者数を下回ります。取消と定員を確認してください。`);
        if (!initial && assigned) {
          promoted++;
          promotions.push([c.id, p.id, p.original - c.capacity, v.replyBy || "未設定"]);
          tasks.push(`${c.id} の ${p.id} に繰り上げを案内し、回答を確認する`);
        }
        const status = p.cancelled ? "取消" : assigned ? (initial ? "受講継続" : "繰り上げ") : `待ち${active - c.next}番`;
        details.push([c.id, p.id, p.original, initial ? "受講" : `待ち${p.original - c.capacity}番`, status]);
      }
      if (promoted && deadline !== null) events.push(allDay(deadline, "繰り上げ回答確認 " + c.id, `${promoted}件の回答を確認`));
      summary.push([c.id, c.next, Math.min(active, c.next), Math.max(0, c.next - active), Math.max(0, active - c.next), promoted, cancelled]);
    }
    const tables = [table("講座別の残席", ["講座", "定員", "受講予定", "空席", "待機", "繰り上げ", "取消"], summary)];
    if (promotions.length) tables.push(table("繰り上げの連絡先一覧", ["講座", "申込ID", "元の待ち順", "回答期限"], promotions));
    tables.push(table("全申込の変更前後", ["講座", "申込ID", "受付順", "変更前", "変更後"], details));
    return output({
      title: "講座別の受付結果", metrics: [["繰り上げ", promotions.length + " 件"], ["待機", sum(summary, s => s[4]) + " 件"], ["空席", sum(summary, s => s[3]) + " 席"]],
      tables, note: "講座ごとに入力順を受付順として扱います。繰り上げ候補の席を確保した案です。辞退の連絡があれば取消欄に追加して再計算してください。",
    }, tasks, events);
  }

  // 円の小数第2位までを整数に直し、合算後にだけ円単位へ丸める。
  function price(raw, name) {
    const text = typeof raw === "string" ? raw.normalize("NFKC") : "";
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) throw new Error(name + "は小数第2位までの金額で入力してください。");
    return Math.round(value(text, name, 0, 1000) * 100);
  }

  function printEstimate(v) {
    const mono = price(v.mono, "白黒の単価");
    const color = price(v.color, "カラーの単価");
    const paper = price(v.paper, "用紙の単価");
    const extra = int(v.extra || "0", "予備部数", 0, 1000);
    const available = v.stock ? int(v.stock, "用紙の在庫", 0, 1000000000) : null;
    const pack = int(v.pack || "500", "用紙1包の枚数", 1, 10000);
    const budget = v.budget ? int(v.budget, "予算", 0, 1000000000000) : null;
    const jobs = new Map();
    read(v.jobs, "資料", 100, [4], ([id, n, copies, coloured], at) => {
      const pages = int(n, at + "の原稿ページ数", 1, 1000);
      const sets = int(copies, at + "の部数", 1, 5000) + extra;
      const c = int(coloured, at + "のカラーページ数", 0, pages);
      unique(jobs, code(id, at), [id, sets, (pages - c) * sets, c * sets, pages * sets, Math.ceil(pages / 2) * sets, pages % 2 * sets], at);
    });
    const detail = [...jobs.values()];
    const total = column => sum(detail, row => row[column]);
    const ink = total(2) * mono + total(3) * color;
    const tasks = detail.map(([id, sets, , , , , blanks]) =>
      `${id} を${sets}部印刷する` + (blanks ? "（両面の場合は部ごとに最終裏面を空ける）" : ""));
    const scenarios = [["片面", total(4)], ["両面", total(5)]].map(([kind, sheets]) => {
      const expense = Math.round((ink + paper * sheets) / 100);
      const packs = available === null ? "—" : Math.ceil(Math.max(0, sheets - available) / pack);
      return [kind, sheets, ink / 100, sheets * paper / 100, expense, packs, budget === null ? "—" : budget - expense];
    });
    return output({
      title: "片面・両面の印刷見積もり",
      metrics: [["予備込みの部数", total(1) + " 部"], ["両面で節約できる紙", total(4) - total(5) + " 枚"], ["費用差", yen(scenarios[0][4] - scenarios[1][4])]],
      tables: [
        table("印刷方式ごとの見積もり", ["方式", "用紙（枚）", "印刷代（円）", "用紙代（円）", "合計（円）", "追加購入（包）", "予算残（円）"], scenarios),
        table("資料別の印刷指示", ["資料ID", "部数", "白黒面", "カラー面", "片面（枚）", "両面（枚）", "両面時の空白面"], detail),
      ],
      note: "白黒・カラーは印刷面ごと、用紙は消費枚数で計算し、合計を円単位に四捨五入します。空白面の印刷料は含みません。購入包数は在庫を差し引いた補充の目安です。予算残が負なら超過です。",
    }, tasks);
  }

  function collection(v) {
    const today = day(v.asOf, "集計基準日");
    const remind = int(v.remind || "3", "期限前の確認日数", 0, 60);
    const students = new Map();
    read(v.roster, "対象者", 200, [2], ([id, group], at) => unique(students, code(id, at), code(group, at), at));
    const forms = new Map();
    read(v.documents, "配布物", 20, [2, 3], ([id, due, group = "-"], at) => {
      if (group !== "-" && ![...students.values()].includes(group)) throw new Error(at + "のクラスが対象者にありません。");
      unique(forms, code(id, at), { id, due: day(due, at), group, records: new Map() }, at);
    });
    if (v.log) read(v.log, "回収記録", 4000, [4, 5], ([doc, id, sent, back, status], at) => {
      const f = find(forms, doc, at);
      const group = find(students, id, at);
      if (f.group !== "-" && f.group !== group) throw new Error(at + "は配布対象のクラスではありません。");
      const delivery = checkPast(sent, at, today);
      const returned = back === "-" ? null : checkPast(back, at, today);
      if (returned !== null && returned < delivery) throw new Error(at + "の回収日が配布日より前です。");
      if (status && (returned === null || !["受理", "不備"].includes(status))) {
        throw new Error(at + "の確認結果は回収済みの場合に限り「受理」「不備」のいずれかです。");
      }
      unique(f.records, id, { sent, back, state: returned === null ? "未提出" : status || "未確認" }, at);
    });

    const details = [], totals = [], events = [], follow = new Map();
    for (const f of forms.values()) {
      const counts = { 未配布: 0, 未提出: 0, 未確認: 0, 不備: 0, 受理: 0 };
      for (const [id, group] of students) {
        if (f.group !== "-" && f.group !== group) continue;
        const record = f.records.get(id);
        const state = record?.state ?? "未配布";
        counts[state]++;
        const pending = state !== "受理";
        const action = ({ 未配布: "配布", 未提出: "提出の確認", 未確認: "内容の確認", 不備: "再提出の依頼", 受理: "完了" })[state];
        const near = pending && f.due - today <= remind;
        const flag = !pending ? "完了" : f.due < today ? "期限経過" : near ? "期限間近" : "進行中";
        if (pending && (state !== "未提出" || near)) {
          if (!follow.has(id)) follow.set(id, []);
          follow.get(id).push(f.id + "の" + action);
        }
        details.push([f.id, group, id, record?.sent ?? "—", record?.back ?? "—", state, action, flag]);
      }
      const n = sum(Object.values(counts), count => count);
      totals.push([f.id, iso(f.due), n, counts.未配布, counts.未提出, counts.未確認, counts.不備, counts.受理, round(100 * counts.受理 / n, 1) + "%"]);
      if (counts.受理 < n && f.due >= today) events.push(allDay(f.due, "回収期限 " + f.id, "未受理の書類を確認"));
    }
    const tasks = [...follow].map(([id, items]) => id + "　" + items.join("、"));
    return output({
      title: "配布から受理までの照合",
      metrics: [["対象書類", details.length + " 件"], ["受理済み", sum(totals, t => t[7]) + " 件"], ["対応対象", tasks.length + " 人"]],
      tables: [
        table("配布物別の集計", ["配布物", "期限", "対象", "未配布", "未提出", "未確認", "不備", "受理", "受理率"], totals),
        table("対象者との照合結果", ["配布物", "クラス", "生徒ID", "配布日", "回収日", "状態", "次の対応", "進捗"], details),
      ],
      note: "記録のない対象者は未配布です。未提出のみ期限が近づくと対応対象に加えます。「受理」は事務上の確認完了を示し、同意の有無は判定しません。",
    }, tasks, events);
  }

  const tools = [
    {
      id: "invoice-match", title: "請求と入金の消し込み",
      description: "分割入金や一括払いを請求と照合し、未入金や振り分け先のない金額を確認します。",
      keywords: "月謝 未収金 売掛金 振込 消込 過入金 滞納", action: "入金を照合する",
      fields: [
        asOf(),
        ledger("invoices", "請求一覧", "請求ID 生徒ID 支払期限 金額（円）の順に1行1件。例　B01 S01 2027-04-10 8000"),
        ledger("payments", "入金一覧", "入金ID 生徒ID 入金日 金額（円） 請求ID。金額に桁区切りを使わず、列は空白かタブで区切ります。指定先なしは「-」、入金なしは空欄です。", 4, true),
      ],
      advanced: [
        select("allocation", "請求IDのない入金", [["hold", "保留して確認"], ["oldest", "同じ生徒の期限が早い請求から充当"]], { optional: true }),
        option("alertDays", "期限の何日前から確認するか", 0, 365, 3),
      ],
      example: {
        asOf: "2027-04-12",
        invoices: "B01 S01 2027-04-10 8000\nB02 S01 2027-04-21 3000\nB03 S02 2027-04-10 9000\nB04 S03 2027-04-15 4000",
        payments: "P01 S01 2027-04-08 9000 -\nP02 S01 2027-04-09 1000 B01\nP03 S02 2027-04-10 9500 B03",
        allocation: "oldest", alertDays: "3",
      },
      run: invoices,
    },
    {
      id: "stock-order", title: "教材の在庫と発注",
      description: "取置分と入荷予定を反映し、教材が足りなくなる日と発注単位ごとの必要数を求めます。",
      keywords: "在庫管理 テキスト 注文 納品 欠品 予算", action: "発注数を試算する",
      fields: [
        asOf(),
        ledger("items", "教材別の在庫", "教材ID 在庫冊数 取置数 週の使用冊数 1冊の単価（円） 発注単位（冊）。在庫冊数には取置分も含めます。"),
        num("leadDays", "新規発注から納品までの日数", 0, 180, { step: 1, initial: "7" }),
      ],
      advanced: [
        option("coverDays", "納品後に備える日数", 1, 180, 14),
        option("reserve", "各教材の予備（冊）", 0, 10000, 0),
        ledger("incoming", "発注済みの入荷予定", "教材ID 入荷日 冊数を1行ずつ。基準日翌日から予測終了日までの分だけを入力します。", 2, true),
        num("budget", "今回の発注予算（円）", 0, 1000000000000, { step: 1, optional: true }),
      ],
      example: {
        asOf: "2027-04-01", items: "M01 10 2 7 800 5\nE01 4 1 7 600 10\nJ01 20 3 2 500 5", leadDays: "7",
        coverDays: "14", reserve: "2", incoming: "M01 2027-04-05 5\nE01 2027-04-12 10", budget: "13000",
      },
      run: inventory,
    },
    {
      id: "loan-tracker", title: "貸出と返却の管理",
      description: "貸し出した教材や備品の返却・延長を記録し、二重貸出と期限超過を確認します。",
      keywords: "貸出管理 図書 タブレット 延滞 借用", action: "貸出状況を確認する",
      fields: [
        asOf(),
        ledger("loans", "貸出記録", "貸出ID 備品ID 借主ID 貸出日 返却期限の順です。同じ備品の再貸出には新しい貸出IDを使います。"),
        ledger("returns", "返却記録", "貸出ID 返却日の順です。例　L01 2027-04-08。返却がない場合は空欄です。", 2, true),
      ],
      advanced: [
        ledger("extensions", "期限の延長", "貸出ID 延長後の返却期限の順です。同じ貸出IDには最終期限だけを入力します。", 2, true),
        option("remind", "期限の何日前から確認するか", 0, 60, 3),
      ],
      example: {
        asOf: "2027-04-12", loans: "L01 TB1 S01 2027-04-01 2027-04-07\nL02 TB1 S02 2027-04-08 2027-04-14\nL03 BK2 S02 2027-04-02 2027-04-09\nL04 BK1 S03 2027-04-03 2027-04-11",
        returns: "L01 2027-04-08", extensions: "L04 2027-04-21", remind: "3",
      },
      run: loans,
    },
    {
      id: "trial-followup", title: "体験授業の進捗管理",
      description: "問い合わせから体験授業、入塾までの履歴をまとめ、次の対応日を担当別に確認します。",
      keywords: "問い合わせ 問合せ 入会 面談 体験予約 追客 連絡", action: "次の対応を確認する",
      fields: [
        asOf(),
        ledger("leads", "問い合わせ一覧", "問合せID 受付日 教科 担当IDを1行ずつ。氏名や電話番号は使わないでください。"),
        ledger("history", "対応履歴", "問合せID 対応日 区分を1行ずつ。区分は連絡・予約・変更・取消・実施・入塾・見送り。予約と変更だけ末尾に体験日を加えます。", 6, true),
      ],
      advanced: [
        option("contactDays", "受付から初回連絡までの日数", 0, 90, 1),
        option("followDays", "最終対応から再連絡までの日数", 0, 90, 3, "体験授業を実施した後も同じ日数を使います。"),
      ],
      example: {
        asOf: "2027-04-12", leads: "Q01 2027-04-03 数学 T1\nQ02 2027-04-07 英語 T1\nQ03 2027-04-09 国語 T2\nQ04 2027-04-11 数学 T2",
        history: "Q01 2027-04-04 予約 2027-04-06\nQ01 2027-04-06 実施\nQ01 2027-04-09 入塾\nQ02 2027-04-08 予約 2027-04-09\nQ02 2027-04-09 実施\nQ03 2027-04-10 予約 2027-04-14",
        contactDays: "1", followDays: "3",
      },
      run: trials,
    },
    {
      id: "application-deadlines", title: "出願・納付の期限管理",
      description: "出願や入学金の納付期限から準備日を逆算し、先に済ませる手続きを整理します。",
      keywords: "受験 締切 必着 消印有効 振込 併願 入試", action: "手続きの予定を作る",
      fields: [
        asOf(),
        input("atTime", "基準時刻（日本時間）", { type: "time", initial: "09:00" }),
        ledger("deadlines", "手続き一覧", "手続きID 志望先ID 手続き名 期限日 時刻 条件の順です。時刻不明は「-」。入力例は架空です。必ず当該年度の募集要項を確認してください。"),
      ],
      advanced: [
        input("completed", "完了済みの手続きID", { optional: true, hint: "空白で区切ります。例　D01 D02" }),
        ledger("links", "前提となる手続き", "「後の手続きID 先の手続きID」の順です。例　D02 D01 ならD01を先に済ませます。", 3, true),
        option("buffer", "準備を始める日数（期限の何日前か）", 0, 90, 3),
        input("offDays", "準備できない曜日", { optional: true, hint: "例　土日。期限日は変更しません。" }),
        input("holidays", "その他の準備できない日", { optional: true, hint: "日付を空白で区切ります。祝日の自動判定はありません。" }),
      ],
      example: {
        asOf: "2027-01-06", atTime: "13:00",
        deadlines: "D01 U1 出願登録 2027-01-06 17:00 Web\nD02 U1 検定料 2027-01-08 15:00 振込\nD03 U1 必要書類 2027-01-13 - 必着\nD04 U2 入学金 2027-01-14 12:00 振込",
        completed: "D01", links: "D02 D01\nD03 D02", buffer: "3", offDays: "土日", holidays: "2027-01-11",
      },
      run: applications,
    },
    {
      id: "course-waitlist", title: "講座の定員と繰り上げ",
      description: "講座ごとの受付順を使い、取消や定員変更後の残席と繰り上げ対象者を確認します。",
      keywords: "キャンセル待ち 講習 空席 申込 先着順 繰上げ", action: "繰り上げを確認する",
      fields: [
        ledger("courses", "講座と当初の定員", "講座ID 定員の順です。例　C01 2", 2),
        ledger("entries", "受付順の申込", "講座ID 申込IDの順です。取消した人を含め、早く受け付けた人から1行ずつ入力します。", 6),
        ledger("cancellations", "申込の取消", "講座ID 申込IDを1行ずつ。取消がなければ空欄です。", 2, true),
      ],
      advanced: [
        ledger("newLimits", "定員の変更", "講座ID 変更後の定員の順です。受講継続者を待機に戻す変更はできません。", 2, true),
        input("replyBy", "繰り上げの回答期限", { type: "date", optional: true }),
      ],
      example: {
        courses: "C01 2\nC02 1", entries: "C01 A01\nC01 A02\nC02 A03\nC01 A04\nC01 A05\nC02 A01",
        cancellations: "C01 A02", newLimits: "C02 2", replyBy: "2027-07-10",
      },
      run: waitlist,
    },
    {
      id: "print-estimate", title: "印刷部数と費用の見積もり",
      description: "資料別の予備部数やカラー面を反映し、片面・両面の費用と必要な用紙を比較します。",
      keywords: "コピー プリント 印刷代 用紙 補充 枚数 予算", action: "印刷費を見積もる",
      fields: [
        ledger("jobs", "印刷する資料", "資料ID 原稿ページ数 部数 1部のカラーページ数の順です。白黒のみなら最後は0です。"),
        num("mono", "白黒1面の印刷料（円）", 0, 1000, { step: 0.01 }),
        num("color", "カラー1面の印刷料（円）", 0, 1000, { step: 0.01 }),
        num("paper", "用紙1枚の単価（円）", 0, 1000, { step: 0.01, hint: "印刷料に用紙代が含まれる場合は0にします。単価例は架空です。" }),
      ],
      advanced: [
        option("extra", "各資料の予備部数", 0, 1000, 0),
        num("stock", "手元の用紙（枚）", 0, 1000000000, { step: 1, optional: true }),
        option("pack", "用紙1包の枚数", 1, 10000, 500),
        num("budget", "予算（円）", 0, 1000000000000, { step: 1, optional: true }),
      ],
      example: { jobs: "P01 5 30 1\nP02 2 30 0\nP03 3 5 3", mono: "1.5", color: "8", paper: "0.8", extra: "2", stock: "150", pack: "500", budget: "900" },
      run: printEstimate,
    },
    {
      id: "form-collection", title: "配布物と同意書の回収確認",
      description: "名簿と配布・回収記録を照合し、未配布、未提出、不備のある書類を見つけます。",
      keywords: "提出 受理 書類 配布先 名簿 クラス 回収率", action: "回収記録を照合する",
      fields: [
        asOf(),
        ledger("roster", "対象者一覧", "生徒ID クラスIDを1行ずつ入力します。実名は使わないでください。"),
        ledger("documents", "配布物と期限", "配布物ID 期限 対象クラスIDの順です。全員対象の場合はクラスIDを省きます。", 2),
        area("log", "配布と回収の記録", "配布物ID 生徒ID 配布日 回収日 確認結果の順です。回収日は未提出なら「-」。結果は回収後に受理・不備のいずれかを追加します。", { rows: 5, optional: true, maxLength: 300000 }),
      ],
      advanced: [option("remind", "未提出を確認する日数（期限の何日前から）", 0, 60, 3)],
      example: {
        asOf: "2027-04-12", roster: "S01 A\nS02 A\nS03 B\nS04 B", documents: "F1 2027-04-15\nF2 2027-04-20 A",
        log: "F1 S01 2027-04-01 2027-04-07 受理\nF1 S02 2027-04-01 -\nF1 S03 2027-04-01 2027-04-10 不備\nF2 S01 2027-04-08 2027-04-11\nF2 S02 2027-04-08 -",
        remind: "3",
      },
      run: collection,
    },
  ];

  if (node) module.exports = tools;
  else window.manabi.office = tools;
})();
