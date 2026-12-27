(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, table, value, rows, day, iso, clock, time, round } =
    node ? require("./common.js") : window.manabi.common;
  const dateField = (key, label) => input(key, label, { type: "date" });
  const timeField = (key, label) => input(key, label, { type: "time" });
  const numberField = (key, label, min, max, initial) => num(key, label, min, max, { step: 1, initial });
  const sheet = (key, label, hint, count = 4, optional = false) =>
    area(key, label, hint, { rows: count, optional, maxLength: 100000 });
  const extra = (key, label, hint, n = 2) => sheet(key, label, hint, n, true);
  const sum = (items, get) => items.reduce((n, item) => n + get(item), 0);
  const count = (items, test) => items.filter(test).length;
  const narrow = s => s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/　/g, " ");
  const span = (start, end) => clock(start) + "〜" + clock(end);
  const byTime = (a, b) => a.start - b.start || a.end - b.end;
  const collides = (a, b, gap = 0) => a.start < b.end + gap && b.start < a.end + gap;
  const list = items => items.join("、") || "—";

  function read(raw, name, width, limit, parse) {
    if (raw?.length > 100000) throw new Error(name + "は10万文字以内で入力してください。");
    return rows(raw, name, limit).map((line, i) => {
      const loc = name + "の" + (i + 1) + "行目";
      const s = narrow(line);
      const cells = s.split(s.includes("\t") ? "\t" : /[,、]/.test(s) ? /[,、]/ : / +/).map(c => c.trim());
      if (cells.length !== width || cells.some(c => !c || c.length > 240 || /[\p{Cc}\p{Cf}]/u.test(c))) {
        throw new Error(loc + "は空欄を作らず" + width + "列で入力してください。1項目は240文字以内です。");
      }
      return parse(cells, loc);
    });
  }

  function code(s, loc) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,19}$/.test(s)) throw new Error(loc + "のIDは英数字で始め、英数字・下線・ハイフンで20文字以内です。");
    return s;
  }

  function nameOf(s, loc) {
    if (!s || s.length > 24 || /^[=+@-]/.test(s) || /[\/\s]/.test(s)) throw new Error(loc + "の名称は空白と / を含めず24文字以内で入力してください。");
    return s;
  }

  function oneOf(s, options, loc) {
    if (!options.includes(s)) throw new Error(loc + "は" + options.join("・") + "から選んでください。");
    return s;
  }

  function multi(s, loc, parse = nameOf) {
    const items = s.split("/").map(item => parse(item, loc));
    if (new Set(items).size !== items.length) throw new Error(loc + "の一覧に重複があります。");
    return items;
  }

  function integer(s, loc, min, max) {
    if (!/^\d+$/.test(narrow(String(s ?? "")))) throw new Error(loc + "は桁区切りなしの整数で指定してください。");
    return value(s, loc, min, max, true);
  }

  function range(from, to, loc) {
    const start = time(from, loc), end = time(to, loc, true);
    if (start >= end) throw new Error(loc + "の終了時刻は開始より後にしてください。");
    return { start, end };
  }

  function add(map, key, record, loc) {
    if (map.has(key)) throw new Error(loc + "で「" + key + "」が重複しています。");
    map.set(key, record);
    return record;
  }

  function get(map, key, loc) {
    if (!map.has(key)) throw new Error(loc + "の「" + key + "」は一覧にありません。");
    return map.get(key);
  }

  function group(map, key) {
    if (!map.has(key)) map.set(key, []);
    return map.get(key);
  }

  function result(title, metrics, tables, note, tasks = [], events = []) {
    const out = { title, metrics, tables: tables.filter(t => t.rows.length), note };
    if (tasks.length) out.tasks = tasks;
    if (events.length) out.events = events;
    return out;
  }

  // 同じ時刻に複数の教室を使う授業を、条件の厳しい順に探索する。
  function rooms(v) {
    day(v.date);
    const gap = integer(v.gap || "0", "入れ替え時間", 0, 120);
    const spaces = new Map(), lessons = new Map();
    const features = (s, loc) => s === "-" ? [] : multi(s, loc);
    read(v.rooms, "教室", 3, 30, ([id, size, eq], loc) => {
      add(spaces, code(id, loc), { id, size: integer(size, loc, 1, 1000), eq: features(eq, loc), blocked: [], booked: [] }, loc);
    });
    if (v.blocked) read(v.blocked, "使用不可", 3, 100, ([id, a, b], loc) => {
      get(spaces, id, loc).blocked.push(range(a, b, loc));
    });
    const bookings = read(v.lessons, "授業", 5, 80, ([id, a, b, n, eq], loc) => {
      const size = integer(n, loc, 1, 1000), need = features(eq, loc), slot = range(a, b, loc);
      const candidates = [...spaces.values()].filter(r => r.size >= size && need.every(e => r.eq.includes(e)) &&
        !r.blocked.some(t => collides(t, slot))).sort((x, y) => x.size - y.size || x.eq.length - y.eq.length);
      return add(lessons, code(id, loc), { id, ...slot, size, need, candidates }, loc);
    });
    const ordered = bookings.filter(b => b.candidates.length)
      .sort((a, b) => a.candidates.length - b.candidates.length || byTime(a, b));
    const plan = new Map();
    let best = new Map(), visits = 0;
    const budget = 12000;
    function search(i) {
      if (plan.size > best.size) best = new Map(plan);
      if (i === ordered.length || plan.size + ordered.length - i <= best.size || visits++ >= budget) return;
      const lesson = ordered[i];
      for (const room of lesson.candidates) {
        if (room.booked.some(t => collides(t, lesson, gap))) continue;
        room.booked.push(lesson);
        plan.set(lesson.id, room);
        search(i + 1);
        plan.delete(lesson.id);
        room.booked.pop();
        if (best.size === ordered.length || visits >= budget) return;
      }
      search(i + 1);
    }
    search(0);
    const tasks = [], events = [];
    const schedule = bookings.sort(byTime).map(l => {
      const room = best.get(l.id);
      if (room) {
        room.booked.push(l);
        events.push({ date: v.date, start: clock(l.start), duration: l.end - l.start, title: l.id + " 教室 " + room.id });
      } else tasks.push(l.id + " の" + (l.candidates.length ? "時間を再調整する" : "定員・設備・使用不可時間を確認する"));
      return [l.id, span(l.start, l.end), l.size, list(l.need), room?.id ?? "未配置", room ? room.size - l.size : "—", list(l.candidates.map(r => r.id))];
    });
    return result(v.date + " の教室使用案", [["配置", best.size], ["未配置", bookings.length - best.size],
      ["使用教室", new Set(best.values()).size]], [
      table("授業別の配置", ["授業", "時間", "人数", "必要設備", "教室", "余席", "単独で使える教室"], schedule),
      table("教室別の掲示表", ["教室", "定員", "利用時間（分）", "時間と授業"], [...spaces.values()].map(r =>
        [r.id, r.size, sum(r.booked, l => l.end - l.start), list(r.booked.map(l => span(l.start, l.end) + " " + l.id))])),
    ], "同じ教室の授業間に" + gap + "分を確保します。使用不可時間との境界には追加しません。" +
      (visits >= budget ? "探索上限に達したため、より多く配置できる場合があります。" : "配置できる授業数を最大にしました。"), tasks, events);
  }

  function studyHall(v) {
    const { start, end } = range(v.open, v.close, "開室時間");
    const seats = integer(v.seats, "座席数", 1, 1000);
    const duration = integer(v.duration || "60", "利用希望時間", 1, 1440);
    const party = integer(v.party || "1", "追加人数", 1, 1000);
    const busy = new Map(), edges = new Set([start, end]);
    function interval(a, b, loc) {
      const slot = range(a, b, loc);
      if (slot.start < start || slot.end > end) throw new Error(loc + "が開室時間外です。");
      edges.add(slot.start);
      edges.add(slot.end);
      return slot;
    }
    const stays = read(v.visits, "利用予定", 3, 500, ([id, a, b], loc) => {
      const own = group(busy, code(id, loc)), stay = interval(a, b, loc);
      if (own.some(s => collides(s, stay))) throw new Error(loc + "で同じ生徒の利用時間が重複しています。");
      own.push(stay);
      return stay;
    });
    const blocked = v.reserved ? read(v.reserved, "席止め", 3, 80, ([a, b, n], loc) =>
      ({ ...interval(a, b, loc), n: integer(n, loc, 1, seats) })) : [];
    const sorted = [...edges].sort((a, b) => a - b);
    const windows = [], shortages = [], details = [];
    let peak = 0, over = 0, available = 0, used = 0;
    for (const [i, a] of sorted.slice(0, -1).entries()) {
      const b = sorted[i + 1], inside = t => t.start <= a && a < t.end;
      const n = count(stays, inside), max = seats - sum(blocked.filter(inside), t => t.n);
      if (max < 0) throw new Error(span(a, b) + " の席止めの合計が座席数を超えています。");
      peak = Math.max(peak, n);
      used += (b - a) * Math.min(n, max);
      available += (b - a) * max;
      if (n > max) {
        over += b - a;
        const last = shortages.at(-1);
        if (last?.end === a) {
          last.end = b;
          last.peak = Math.max(last.peak, n - max);
        } else shortages.push({ start: a, end: b, peak: n - max });
      }
      if (max - n >= party) {
        if (windows.at(-1)?.end === a) windows.at(-1).end = b;
        else windows.push({ start: a, end: b });
      }
      details.push([span(a, b), max, n, Math.max(0, max - n), Math.max(0, n - max)]);
    }
    const viable = windows.filter(t => t.end - t.start >= duration);
    const tasks = shortages.map(t => span(t.start, t.end) + " に不足する最大 " + t.peak + "席を確保する");
    const report = result("自習室の混雑予測", [["最大利用希望", peak + "人"], ["席不足", over + "分"],
      ["延べ席の稼働率", available ? round(100 * used / available, 1) + "%" : "算出不可"], ["追加可能な時間帯", viable.length]], [
      table(party + "人で" + duration + "分利用できる時間帯", ["空き時間", "最早開始", "最終開始"], viable.map(t =>
        [span(t.start, t.end), clock(t.start), clock(t.end - duration)])),
      table("時間帯別の席数", ["時間", "利用可能席", "利用希望", "空席", "不足"], details),
    ], "退室時刻から次の利用が可能です。稼働率は席止めを除く分単位の座席数に対する利用見込みで、定員超過分を含めません。", tasks);
    if (details.length <= 18) report.bars = {
      title: "各時間帯の利用希望者数", rows: details.map(r => [r[0], r[2]]), unit: "人", minimumScale: seats,
    };
    return report;
  }

  function pickup(v) {
    day(v.date);
    const now = time(v.now, "確認時刻"), wait = integer(v.wait || "10", "確認までの時間", 0, 180);
    const students = new Map(), visits = new Map(), revocations = new Map();
    read(v.children, "お迎え予定", 3, 250, ([id, at, adults], loc) => {
      add(students, code(id, loc), { id, at: time(at, loc), adults: multi(adults, loc, code) }, loc);
    });
    if (v.stop) read(v.stop, "本日の引き渡し保留", 2, 250, ([id, who], loc) => {
      const s = get(students, id, loc);
      if (!s.adults.includes(who)) throw new Error(loc + "の方は登録されていません。");
      add(revocations, id + "/" + who, true, loc);
    });
    if (v.log) read(v.log, "受付", 4, 250, ([id, who, at, status], loc) => {
      const t = time(at, loc);
      if (t > now) throw new Error(loc + "が確認時刻より後です。");
      oneOf(status, ["照合中", "引渡済"], loc);
      add(visits, code(id, loc), { who: code(who, loc), at: t, status }, loc);
    });
    const tasks = [], report = [], checks = [];
    let done = 0, flagged = 0;
    for (const id of new Set([...students.keys(), ...visits.keys()])) {
      const s = students.get(id), v = visits.get(id);
      const allowed = s?.adults.filter(who => !revocations.has(id + "/" + who)) || [];
      const alert = !s ? "予定なし" : v && !s.adults.includes(v.who) ? "登録外" :
        v && !allowed.includes(v.who) ? "本日保留" : !allowed.length ? "全員保留" : "";
      const delay = s ? (v?.at ?? now) - s.at : null;
      if (v?.status === "引渡済") done++;
      let action = alert ? (v?.status === "引渡済" ? "責任者に至急報告" : "引き渡し保留・責任者確認") : "";
      if (alert) flagged++;
      else if (v?.status === "照合中") action = "本人確認と当日の連絡を確認";
      else if (!v && delay >= wait) action = "到着予定を確認";
      if (action) {
        tasks.push(id + " " + action);
        checks.push([id, alert || (v ? "照合中" : "未着"), action]);
      }
      report.push([id, s ? clock(s.at) : "—", v?.who ?? "—", v ? clock(v.at) : "—", v?.status ?? "未着",
        alert || (v ? "登録あり" : "—"), delay ?? "—"]);
    }
    return result(v.date + " " + clock(now) + " のお迎え状況", [["引渡済の記録", done], ["登録・保留の要確認", flagged], ["対応事項", tasks.length]], [
      table("優先して確認すること", ["生徒", "理由", "対応"], checks),
      table("お迎え台帳", ["生徒", "予定", "来訪者", "受付", "記録", "登録照合", "予定との差（分）"], report),
    ], "IDの照合だけでは本人確認や引き渡しの許可はできません。必ず教室の手順で本人確認と当日の変更確認を行ってください。", tasks);
  }

  function bus(v) {
    day(v.date);
    const capacity = integer(v.seats, "生徒用座席数", 1, 150);
    const stops = new Map(), riders = new Map();
    let previous = -1;
    const route = read(v.stops, "停留所", 2, 60, ([id, at], loc) => {
      const start = time(at, loc);
      if (start <= previous) throw new Error(loc + "の停留所は時刻順に入力してください。");
      previous = start;
      return add(stops, code(id, loc), { id, start, index: stops.size, on: [], off: [] }, loc);
    });
    read(v.rides, "乗車予定", 3, 300, ([id, a, b], loc) => {
      const from = get(stops, a, loc), to = get(stops, b, loc);
      if (from.index >= to.index) throw new Error(loc + "の降車地点は乗車地点より後にしてください。");
      add(riders, code(id, loc), { id, from, to }, loc);
    });
    if (v.skip) read(v.skip, "取り消し", 1, 300, ([id], loc) => {
      const r = get(riders, id, loc);
      if (r.skip) throw new Error(loc + "の取り消しが重複しています。");
      r.skip = true;
    });
    const roster = [];
    for (const r of riders.values()) {
      const { from, to } = r;
      if (!r.skip) {
        from.on.push(r.id);
        to.off.push(r.id);
      }
      roster.push([r.id, from.id, clock(from.start), to.id, clock(to.start), to.start - from.start, r.skip ? "取消" : "予定"]);
    }
    const aboard = new Set(), tasks = [], segments = [], timeline = [];
    let peak = 0;
    for (const [i, s] of route.entries()) {
      s.off.forEach(id => aboard.delete(id));
      s.on.forEach(id => aboard.add(id));
      peak = Math.max(peak, aboard.size);
      timeline.push([s.id, clock(s.start), list(s.off), list(s.on), aboard.size, Math.max(0, capacity - aboard.size)]);
      if (i === route.length - 1) break;
      const section = s.id + " → " + route[i + 1].id, lack = Math.max(0, aboard.size - capacity);
      if (lack) tasks.push(section + " で " + lack + "人分の移動手段を再手配する");
      segments.push([section, route[i + 1].start - s.start, aboard.size, lack, list([...aboard])]);
    }
    const overCapacity = tasks.length;
    tasks.push("終点で全員の降車と車内を実際に確認する");
    const report = result(v.date + " の送迎予定", [["利用予定", riders.size - count([...riders.values()], r => r.skip)], ["最大同乗", peak],
      ["定員超過区間", overCapacity]], [
      table("停留所での照合順", ["地点", "予定時刻", "降車", "乗車", "発車時人数", "空席"], timeline),
      table("区間別の同乗者", ["区間", "分", "人数", "席不足", "乗車中の生徒"], segments),
      table("生徒別の案内用一覧", ["生徒", "乗車", "時刻", "降車", "着時刻", "分", "状態"], roster),
    ], "1便の予定を降車、乗車の順で集計します。当日の乗降記録と車内の点検は別途必要です。", tasks);
    if (segments.length <= 18) report.bars = {
      title: "区間ごとの乗車人数", rows: segments.map(r => [r[0], r[2]]), unit: "人", minimumScale: capacity,
    };
    return report;
  }

  // 自分の出力をそのまま読み戻せるよう、2列表は見出し付きのCSVにも対応。
  function readExamSheet(raw, label, headers, parse) {
    const lines = rows(raw, label, 501);
    let offset = 0;
    for (const [i, text] of lines.entries()) {
      const loc = label + "の" + (i + 1) + "行目";
      const s = narrow(text);
      const pair = s.split(s.includes("\t") ? "\t" : /[,、]/.test(s) ? /[,、]/ : / +/)
        .map(cell => cell.trim().replace(/^"([^"]*)"$/, "$1"));
      if (!i && pair.length === 2 && pair.every((cell, j) => cell === headers[j])) {
        offset = 1;
        continue;
      }
      if (pair.length !== 2 || i - offset >= 500) throw new Error(loc + "は2列、見出しを除き500行までです。");
      parse(pair, loc);
    }
  }
  const keyHeader = ["生徒", "採点番号"];
  const scoreHeader = ["採点番号", "得点または欠"];

  function examCodes(v) {
    const prefix = narrow(v.prefix || "M");
    if (!/^[A-Za-z][a-zA-Z0-9]{0,7}$/.test(prefix)) throw new Error("番号の先頭は英字から始め、英数字で8文字以内です。");
    const first = integer(v.first || "1", "開始番号", 1, 999999);
    let seed = integer(v.pattern || "31", "並べ方の番号", 1, 999999);
    const students = new Map(), byCode = new Map();
    const people = read(v.students, "受験者", 2, 500, ([id, classroom], loc) =>
      add(students, code(id, loc), { id, classroom: code(classroom, loc) }, loc));
    if (v.issued) readExamSheet(v.issued, "発行済みの対応表", keyHeader, ([id, key], loc) => {
      const s = get(students, id, loc);
      if (students.has(key)) throw new Error(loc + "の採点番号が名簿の生徒IDと同じです。別の番号を使ってください。");
      if (s.key) throw new Error(loc + "の生徒に複数の番号が割り当てられています。");
      add(byCode, code(key, loc), s, loc);
      s.key = key;
    });
    // 発行済みの対応を変えず、未発行者のみに番号を振る。実行ボタンを押しても同じ結果にする。
    const fresh = people.filter(s => !s.key);
    for (let i = fresh.length - 1; i > 0; i--) {
      seed = seed * 48271 % 2147483647;
      const j = Math.floor(seed / 2147483647 * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    let n = first;
    for (const s of fresh) {
      do {
        s.key = prefix + String(n++).padStart(4, "0");
      } while (byCode.has(s.key) || students.has(s.key));
      byCode.set(s.key, s);
    }
    const max = integer(v.max || "100", "満点", 1, 10000);
    const scored = new Map();
    if (v.scores) readExamSheet(v.scores, "採点結果", scoreHeader, ([key, raw], loc) => {
      const s = get(byCode, key, loc);
      if (fresh.includes(s)) throw new Error(loc + "には発行済みの対応表に登録した番号を使ってください。");
      add(scored, key, raw, loc);
      if (!raw) return;
      s.score = raw === "欠" ? "欠席" : integer(raw, loc, 0, max);
    });
    const tasks = [];
    if (fresh.length) tasks.push("内部用の対応表を保存し、発行済み欄へ転記する");
    const missing = people.filter(s => s.score === undefined);
    if (v.scores && missing.length) tasks.push("採点結果がない " + missing.length + "人分を確認する");
    tasks.push("採点係には番号のみの一覧を渡す。対応表と作業ファイルは管理者が保管する");
    return result("匿名採点の番号と内部用対応表", [["新規発行", fresh.length], ["採点済み", count(people, s => typeof s.score === "number")],
      ["欠席", count(people, s => s.score === "欠席")], ["結果未登録", missing.length]], [
      table("採点係用（この表だけを共有）", scoreHeader, [...byCode.keys()].sort().map(k => [k, ""])),
      table("内部用・発行済み欄への転記用", keyHeader, people.map(s => [s.id, s.key])),
      table("内部用・クラス別返却表", ["クラス", "生徒", "採点番号", "結果"], [...people].sort((a, b) =>
        a.classroom.localeCompare(b.classroom, "ja")).map(s => [s.classroom, s.id, s.key, s.score ?? "未登録"])),
    ], "番号は照合作業用です。対応を推測できる可能性があります。画面全体のコピー・印刷や作業ファイルには生徒IDが含まれます。", tasks);
  }

  function answerBags(v) {
    day(v.date);
    const now = time(v.now, "確認時刻"), caution = integer(v.caution || "15", "事前確認", 0, 240);
    const bags = new Map();
    read(v.bags, "答案袋", 5, 200, ([id, a, b, n, t], loc) => {
      const initial = integer(n, loc, 0, 10000);
      if (a === b) throw new Error(loc + "は最初の担当と最終受取先を分けてください。");
      add(bags, code(id, loc), { id, holder: code(a, loc), target: code(b, loc), initial, total: initial, limit: time(t, loc),
        issues: [], steps: [] }, loc);
    });
    if (v.transfers) read(v.transfers, "移管記録", 5, 800, ([id, t, a, b, n], loc) => {
      const bag = get(bags, id, loc), at = time(t, loc);
      if (at > now || a === b) throw new Error(loc + "の記録時刻または移管先を確認してください。");
      bag.steps.push({ at, from: code(a, loc), to: code(b, loc), n: integer(n, loc, 0, 10000) });
    });
    const tasks = [], trail = [], summary = [];
    let arrived = 0;
    for (const b of [...bags.values()].sort((x, y) => x.limit - y.limit)) {
      for (const s of b.steps.sort((x, y) => x.at - y.at)) {
        const flags = [];
        if (b.holder !== s.from) flags.push("直前の保管者 " + b.holder + " と不一致");
        if (s.n !== b.total) flags.push("枚数変化");
        b.issues.push(...flags);
        trail.push([b.id, clock(s.at), s.from, s.to, s.n, s.n - b.total, list(flags)]);
        b.holder = s.to;
        b.total = s.n;
      }
      const received = b.holder === b.target;
      if (received) arrived++;
      const late = (received ? b.steps.at(-1).at : now) - b.limit;
      const state = received ? late > 0 ? "遅延到着" : "到着" : late > 0 ? "期限超過" : -late <= caution ? "期限間近" : "移管待ち";
      if (b.issues.length) tasks.push(b.id + " の受け渡し記録と現物を再確認する");
      if (!received) tasks.push(b.id + " の " + b.target + " への到着を確認する（" + clock(b.limit) + "まで）");
      summary.push([b.id, b.holder, b.target, clock(b.limit), state, b.initial, b.total, b.total - b.initial, b.issues.length]);
    }
    return result(v.date + " の答案の所在と移管履歴", [["到着記録", arrived], ["未到着", bags.size - arrived],
      ["履歴に不整合のある袋", count(summary, r => r[8] > 0)]], [
      table("最新の記録と当初の差", ["袋", "保管者", "受取先", "期限", "状況", "当初", "現在", "枚数差", "不整合"], summary),
      table("受け渡しの経過", ["袋", "時刻", "渡し手", "受け手", "枚数", "直前との差", "要確認"], trail),
    ], "袋単位で時刻順に追跡します。同じ時刻は入力順です。到着後も枚数変化や保管者の不一致は残り、保管者欄は最後の記録を示します。", tasks);
  }

  function callbacks(v) {
    day(v.date);
    const now = time(v.now, "対応開始"), pause = integer(v.pause || "3", "後処理時間", 0, 60);
    const requests = new Map(), busy = new Map();
    const calls = read(v.calls, "折り返し依頼", 6, 250, ([id, staff, a, b, n, rank], loc) =>
      add(requests, code(id, loc), { id, staff: code(staff, loc), ...range(a, b, loc), minutes: integer(n, loc, 1, 240),
        rank: oneOf(rank, ["通常", "優先"], loc), attempts: 0 }, loc));
    if (v.busy) read(v.busy, "対応不可", 3, 300, ([who, a, b], loc) => {
      if (!calls.some(c => c.staff === who)) throw new Error(loc + "の担当は依頼一覧にいません。");
      group(busy, who).push(range(a, b, loc));
    });
    if (v.log) read(v.log, "架電記録", 3, 600, ([id, t, status], loc) => {
      const c = get(requests, id, loc), at = time(t, loc);
      if (at > now || at <= (c.at ?? -1) || c.status === "完了") throw new Error(loc + "の時刻順・完了済み・未来の記録を確認してください。");
      c.at = at;
      c.status = oneOf(status, ["不在", "完了"], loc);
      c.attempts++;
    });
    const ordered = calls.filter(c => c.status !== "完了").sort((a, b) =>
      Number(b.rank === "優先") - Number(a.rank === "優先") || a.end - b.end || a.start - b.start);
    const tasks = [], events = [], assigned = [], pending = [];
    const retry = integer(v.retry || "30", "再架電までの時間", 1, 720);
    for (const c of ordered) {
      const times = group(busy, c.staff);
      let start = Math.max(now, c.start, c.at === undefined ? now : c.at + retry);
      for (const t of times.sort(byTime)) {
        if (start + c.minutes + pause <= t.start) break;
        start = Math.max(start, t.end);
      }
      if (start + c.minutes > c.end || start + c.minutes + pause > 1440) {
        pending.push([c.id, c.staff, c.rank, span(c.start, c.end), c.minutes, c.end <= now ? "時間経過" : "時間不足"]);
        tasks.push(c.id + " の折り返し希望時間を再確認する");
        continue;
      }
      times.push({ start, end: start + c.minutes + pause });
      events.push({ date: v.date, start: clock(start), duration: c.minutes + pause, title: "折り返し " + c.staff, description: "後処理時間を含む" });
      assigned.push([c.id, c.staff, clock(start), clock(start + c.minutes), clock(start + c.minutes + pause), c.rank]);
    }
    assigned.sort((a, b) => a[2].localeCompare(b[2]));
    for (const [id, who, t] of assigned) tasks.push(t + " " + who + " が " + id + " の折り返し結果を記録する");
    return result(v.date + " の折り返し予定", [["手配", assigned.length], ["再調整", pending.length], ["完了済み", calls.length - ordered.length]], [
      table("担当者別の折り返し案", ["依頼", "担当", "電話開始", "通話終了", "後処理終了", "区分"], assigned),
      table("未手配", ["依頼", "担当", "区分", "希望時間帯", "通話分", "理由"], pending),
      table("架電履歴の要約", ["依頼", "回数", "最終架電", "結果"], calls.map(c =>
        [c.id, c.attempts, c.at === undefined ? "—" : clock(c.at), c.status ?? "未架電"])),
    ], "優先区分、希望終了の早い順に空き時間へ配置する案です。電話は希望時間内に収めます。後処理はその外でも可能とし、既往の架電は後処理済みとします。", tasks, events);
  }

  const weekdays = "日月火水木金土";
  const dow = d => weekdays[((d + 4) % 7 + 7) % 7];

  function classCalendar(v) {
    const from = day(v.from, "初日"), to = day(v.to, "最終日");
    if (from > to || to - from > 365) throw new Error("期間は1〜366日で指定してください。");
    const classes = new Map(), holidays = new Map(), changes = new Map();
    read(v.classes, "授業", 5, 30, ([id, days, start, length, target], loc) => {
      if (!/^[日月火水木金土]+$/.test(days) || new Set(days).size !== days.length) throw new Error(loc + "の曜日を「月水」などで指定してください。");
      const minutes = integer(length, loc, 1, 600), at = time(start, loc);
      if (at + minutes > 1440) throw new Error(loc + "は日付をまたいでいます。");
      add(classes, code(id, loc), { id, days, minutes, at, target: integer(target, loc, 1, 366) }, loc);
    });
    function within(date, loc) {
      const d = day(date, loc);
      if (d < from || d > to) throw new Error(loc + "は対象期間外です。");
      return d;
    }
    if (v.holidays) read(v.holidays, "休校日", 1, 366, ([date], loc) => add(holidays, within(date, loc), true, loc));
    if (v.exceptions) read(v.exceptions, "個別変更", 3, 500, ([id, date, update], loc) => {
      const c = get(classes, id, loc), d = within(date, loc);
      const normal = c.days.includes(dow(d)) && !holidays.has(d);
      if (update === "休講" && !normal) throw new Error(loc + "には元の授業がありません。");
      const at = update === "休講" ? null : time(update, loc);
      if (at !== null && at + c.minutes > 1440) throw new Error(loc + "は日付をまたいでいます。");
      add(changes, id + "/" + d, at, loc);
    });
    const summary = [], events = [], schedule = [], tasks = [], details = [];
    for (const c of classes.values()) {
      let planned = 0, closed = 0, added = 0;
      const monthly = new Map();
      for (let d = from; d <= to; d++) {
        const date = iso(d), month = date.slice(0, 7), key = c.id + "/" + d;
        const normal = c.days.includes(dow(d)), regular = normal && !holidays.has(d);
        monthly.set(month, monthly.get(month) || 0);
        const start = changes.has(key) ? changes.get(key) : regular ? c.at : null;
        if (start === null) {
          if (normal) closed++;
          continue;
        }
        if (!normal) added++;
        const type = !regular ? "臨時" : start !== c.at ? "時刻変更" : "通常";
        monthly.set(month, monthly.get(month) + 1);
        const title = c.id + " 第" + (++planned) + "回";
        events.push({ date, start: clock(start), duration: c.minutes, title });
        schedule.push([date, dow(d), c.id, planned, clock(start), clock(start + c.minutes), type]);
        if (schedule.length > 3000) throw new Error("計画は合計3,000回以内に分けてください。");
      }
      summary.push([c.id, c.target, planned, planned - c.target, closed, added, planned * c.minutes]);
      for (const [month, n] of monthly) details.push([c.id, month, n, n * c.minutes]);
      if (planned !== c.target) tasks.push(c.id + " の" + Math.abs(c.target - planned) + "回の" + (planned < c.target ? "不足" : "超過") + "を調整する");
    }
    schedule.sort((a, b) => a[0].localeCompare(b[0]) || a[4].localeCompare(b[4]));
    return result("開講回数と授業日一覧", [["予定回数", events.length], ["目標に満たない講座", count(summary, r => r[3] < 0)],
      ["目標を超える講座", count(summary, r => r[3] > 0)]], [
      table("曜日通りの予定からの変更", ["講座", "目標", "予定", "差", "曜日分の休講", "曜日外の追加", "合計分"], summary),
      table("月別の授業量", ["講座", "月", "回数", "分"], details),
      table("日付順の開講予定", ["日付", "曜", "講座", "回", "開始", "終了", "区分"], schedule),
    ], "初日と最終日を含めます。休校日には祝日も手入力してください。個別変更を優先し、休校日にも臨時授業を追加できます。1講座につき1日1回です。", tasks, events);
  }

  function coverDuty(v) {
    day(v.date);
    const rest = integer(v.rest || "5", "準備時間", 0, 120);
    const teachers = new Map(), absent = new Set(), lessons = new Map(), fixed = new Map();
    read(v.staff, "代講可能な講師", 5, 120, ([id, a, b, subjects, limit], loc) => {
      add(teachers, code(id, loc), { id, ...range(a, b, loc), subjects: multi(subjects, loc),
        limit: integer(limit, loc, 1, 100), busy: [], cover: [] }, loc);
    });
    if (v.busy) read(v.busy, "既存の予定", 3, 500, ([id, a, b], loc) =>
      get(teachers, id, loc).busy.push(range(a, b, loc)));
    const missing = read(v.absences, "要代講", 5, 200, ([id, original, subject, a, b], loc) => {
      absent.add(code(original, loc));
      return add(lessons, code(id, loc), { id, original, subject: nameOf(subject, loc), ...range(a, b, loc) }, loc);
    });
    if (v.fixed) read(v.fixed, "引き受け済み", 2, 200, ([id, teacher], loc) => {
      get(lessons, id, loc);
      add(fixed, id, get(teachers, teacher, loc), loc);
    });
    // 当日の欠勤者を除外し、決定済みの代講を配置したうえで残りの候補数を毎回更新。
    function eligible(t, l) {
      return !absent.has(t.id) && t.subjects.includes(l.subject) && t.start <= l.start && l.end <= t.end &&
        t.cover.length < t.limit && !t.busy.some(b => collides(b, l, rest)) && !t.cover.some(b => collides(b, l, rest));
    }
    function assign(l, t) {
      t.cover.push(l);
      l.teacher = t.id;
    }
    for (const [id, t] of fixed) {
      const l = lessons.get(id);
      if (!eligible(t, l)) throw new Error(id + " の引き受け済み講師 " + t.id + " が代講条件に合いません。");
      assign(l, t);
    }
    const staff = [...teachers.values()];
    const pending = missing.filter(l => !l.teacher).sort(byTime);
    for (const l of pending) l.available = staff.filter(t => eligible(t, l));
    while (pending.length) {
      pending.sort((a, b) => a.available.length - b.available.length || byTime(a, b));
      const next = pending.shift();
      const ranked = next.available.sort((a, b) => a.cover.length - b.cover.length || a.subjects.length - b.subjects.length);
      if (!ranked.length) continue;
      const teacher = ranked[0];
      assign(next, teacher);
      for (const l of pending) {
        if (teacher.cover.length >= teacher.limit || collides(l, next, rest)) {
          const index = l.available.indexOf(teacher);
          if (index !== -1) l.available.splice(index, 1);
        }
      }
    }
    const tasks = [], notices = [], events = [];
    const report = missing.sort(byTime).map(l => {
      const status = !l.teacher ? "未手配" : fixed.has(l.id) ? "引受済" : "打診候補";
      if (status === "未手配") tasks.push(l.id + " の代講者を別途探す");
      if (status === "打診候補") {
        tasks.push(l.id + " を " + l.teacher + " に依頼し、返事を記録する");
        notices.push([l.teacher, l.id, v.date + " " + span(l.start, l.end) + "の" + l.subject + "（" + l.id + "）の代講をお願いできますか。ご都合をお知らせください。"]);
      }
      if (status === "引受済") events.push({ date: v.date, start: clock(l.start), duration: l.end - l.start, title: "代講 " + l.id + " " + l.teacher });
      const alternatives = staff.filter(t => t.id !== l.teacher && eligible(t, l)).map(t => t.id);
      return [l.id, l.original, l.subject, span(l.start, l.end), l.teacher ?? "—", status, list(alternatives)];
    });
    return result(v.date + " の代講手配", [["引受済", fixed.size], ["打診候補", notices.length],
      ["未手配", missing.length - fixed.size - notices.length]], [
      table("代講案と他の候補", ["授業", "欠勤", "科目", "時間", "代講", "状態", "ほかの候補"], report),
      table("個別の依頼文案", ["講師", "授業", "文面"], notices),
      table("講師別の代講数", ["講師", "状況", "引受と候補の合計", "上限", "授業"], staff.map(t =>
        [t.id, absent.has(t.id) ? "終日欠勤" : "出勤", t.cover.length, t.limit, list(t.cover.map(l => l.id))])),
    ], "欠勤者は終日除外します。候補が少ない授業から代講数の少ない講師に打診する案で、全件の手配は保証しません。予定出力は引受済みのみです。", tasks, events);
  }

  function training(v) {
    const today = day(v.asOf, "確認日"), notice = integer(v.notice || "30", "更新の案内日数", 0, 365);
    const courses = new Map(), staff = new Map(), roles = new Set(), history = new Map();
    read(v.courses, "必須研修", 3, 100, ([id, group, n], loc) => {
      const applies = group === "全員" ? [] : multi(group, loc);
      if (applies.includes("全員")) throw new Error(loc + "では全員と個別の役割を併記できません。");
      applies.forEach(role => roles.add(role));
      add(courses, code(id, loc), { id, applies, validity: integer(n, loc, 0, 3650), required: 0, valid: 0, soon: 0 }, loc);
    });
    const universal = [...courses.values()].some(c => !c.applies.length);
    const otherRoles = new Set();
    read(v.staff, "講師と役割", 2, 250, ([id, group], loc) => {
      const groups = multi(group, loc);
      if (groups.includes("全員")) throw new Error(loc + "は「全員」以外の役割名を入力してください。");
      if (!universal && groups.every(role => !roles.has(role))) throw new Error(loc + "の役割に対応する必須研修が見つかりません。");
      if (roles.size) for (const role of groups) if (!roles.has(role)) otherRoles.add(role);
      add(staff, code(id, loc), groups, loc);
    });
    if (v.history) read(v.history, "修了記録", 3, 1500, ([id, course, at], loc) => {
      get(staff, id, loc);
      get(courses, course, loc);
      const key = id + "/" + course, d = day(at, loc);
      if (d > today) throw new Error(loc + "が確認日より後です。");
      const dates = group(history, key);
      if (dates.includes(d)) throw new Error(loc + "の修了記録が重複しています。");
      dates.push(d);
    });
    const tasks = [], events = [], report = [], byPerson = [];
    let missing = 0, expired = 0;
    for (const [teacher, groups] of staff) {
      const required = [], urgent = [];
      for (const c of courses.values()) {
        if (c.applies.length && !c.applies.some(role => groups.includes(role))) continue;
        if (report.length >= 3000) throw new Error("講師と必要研修の組み合わせは3,000件以内に分けてください。");
        c.required++;
        const dates = history.get(teacher + "/" + c.id);
        const latest = dates ? Math.max(...dates) : null;
        const until = dates && c.validity ? latest + c.validity - 1 : null;
        let state = "有効";
        if (!dates) {
          state = "未受講";
          missing++;
        } else if (until !== null && until < today) {
          state = "失効";
          expired++;
        } else {
          c.valid++;
          if (until !== null && until - today <= notice) {
            state = "更新間近";
            c.soon++;
            events.push({ date: iso(until), title: "研修期限 " + c.id, description: "担当ID " + teacher });
          }
        }
        if (state === "更新間近") urgent.push(c.id);
        if (state === "失効" || state === "未受講") required.push(c.id);
        report.push([teacher, c.id, dates ? iso(latest) : "—", until !== null ? iso(until) : dates ? "無期限" : "—", state]);
      }
      if (required.length || urgent.length) {
        byPerson.push([teacher, list(groups), list(required), list(urgent)]);
        tasks.push(teacher + " の研修日を手配する（" + list([...required, ...urgent]) + "）");
      }
    }
    return result(v.asOf + " の研修受講状況", [["未受講", missing], ["失効", expired], ["更新間近", events.length]], [
      table("受講を案内する講師", ["講師", "役割", "受講・再受講", "期限前更新"], byPerson),
      table("研修別の対象人数", ["研修", "必須", "有効", "うち更新間近", "未受講・失効"], [...courses.values()].map(c =>
        [c.id, c.required, c.valid, c.soon, c.required - c.valid])),
      table("対象者ごとの受講要件", ["講師", "研修", "最終修了", "有効期限", "状態"], report),
    ], "役割が複数あっても同じ研修は1件です。最新の修了日を1日目とし、期限当日まで有効です。期限が近い研修を予定に出力します。" +
      (otherRoles.size ? "役割別の指定がないため表記を確認してください（" + list([...otherRoles]) + "）。" : ""), tasks, events);
  }

  function lostFound(v) {
    const today = day(v.asOf, "確認日"), delta = integer(v.days || "7", "照合日数", 0, 365);
    const found = new Map(), lost = new Map(), tasks = [], matches = [], storage = [];
    function items(raw, label, map) {
      read(raw, label, 5, 250, ([id, date, type, color, place], loc) => {
        const d = day(date, loc);
        if (d > today) throw new Error(loc + "の日付が確認日より後です。");
        const optional = s => s === "-" ? null : nameOf(s, loc);
        add(map, code(id, loc), { id, d, type: nameOf(type, loc), color: optional(color), place: optional(place), candidates: [] }, loc);
      });
    }
    items(v.items, "預かり品", found);
    if (v.reports) items(v.reports, "捜索届", lost);
    if (v.returned) read(v.returned, "返却済み", 3, 250, ([item, report, date], loc) => {
      const f = get(found, item, loc), r = report === "-" ? null : get(lost, report, loc), d = day(date, loc);
      if (f.back || r?.back || d < f.d || d > today || (r && r.d > f.d)) throw new Error(loc + "の返却が重複しているか日付が不正です。紛失、発見、返却の順を確認してください。");
      f.back = date;
      if (r) r.back = date;
    });
    const review = integer(v.review || "14", "保管見直し", 0, 365);
    for (const f of found.values()) {
      if (!f.back) for (const r of lost.values()) {
        if (r.back || f.type !== r.type || f.d < r.d || f.d - r.d > delta || (f.color && r.color && f.color !== r.color)) continue;
        const color = f.color && r.color ? "一致" : "不明";
        const place = f.place && r.place ? f.place === r.place ? "一致" : "相違" : "不明";
        const hit = { f, r, color, place, score: Number(color === "一致") + Number(place === "一致") };
        matches.push(hit);
        if (matches.length > 2000) throw new Error("候補が2,000組を超えました。種類や期間を絞ってください。");
        f.candidates.push(r.id);
        r.candidates.push(f.id);
      }
      if (!f.back && today - f.d >= review) tasks.push(f.id + " の保管状況を確認する");
      storage.push([f.id, iso(f.d), f.type, f.back ? "返却済み" : "保管中", f.back ?? "—", (f.back ? day(f.back) : today) - f.d, list(f.candidates)]);
    }
    for (const r of lost.values()) if (r.candidates.length) tasks.push(r.id + " の申告内容と現物の特徴を照合する");
    matches.sort((a, b) => b.score - a.score || (a.f.d - a.r.d) - (b.f.d - b.r.d));
    return result("忘れ物の照合候補と返却状況", [["保管中", count([...found.values()], f => !f.back)],
      ["候補の組", matches.length], ["候補のない届", count([...lost.values()], r => !r.back && !r.candidates.length)]], [
      table("特徴の一致数が多い順", ["届出", "品物", "種類", "色", "場所", "紛失から発見（日）"], matches.map(m =>
        [m.r.id, m.f.id, m.f.type, m.color, m.place, m.f.d - m.r.d])),
      table("保管台帳", ["品物", "発見日", "種類", "状態", "返却日", "保管日数", "届出候補"], storage),
      table("捜索届別の対応", ["届出", "紛失日", "種類", "返却日", "品物候補"], [...lost.values()].map(r =>
        [r.id, iso(r.d), r.type, r.back ?? "—", list(r.candidates)])),
    ], "種類が同じで紛失日から指定日数以内に見つかった品を抽出し、色の不一致を除きます。届出人と持ち主の確認は教室で行ってください。", tasks);
  }

  function retention(v) {
    const end = day(v.asOf, "集計日");
    const months = integer(v.months || "6", "追跡月数", 1, 24);
    const month = d => {
      const [y, m] = iso(d).split("-").map(Number);
      return y * 12 + m - 1;
    };
    const label = m => Math.floor(m / 12) + "-" + String(m % 12 + 1).padStart(2, "0");
    const cohorts = new Map(), students = new Map(), reasons = new Map(), segments = new Set();
    const selected = (v.segment || "").trim();
    read(v.students, "在籍記録", 5, 1500, ([id, type, entry, last, reason], loc) => {
      const from = day(entry, loc), to = last === "-" ? null : day(last, loc);
      if (from > end || (to !== null && (to < from || to > end))) throw new Error(loc + "の入塾日・最終在籍日・集計日の順序を確認してください。");
      if (to === null && reason !== "-") throw new Error(loc + "は在籍中なので理由を「-」にしてください。");
      if (reason !== "-") nameOf(reason, loc);
      segments.add(nameOf(type, loc));
      const s = add(students, code(id, loc), { from, to }, loc);
      if (selected && type !== selected) return;
      group(cohorts, month(from)).push(s);
      if (to !== null) group(reasons, reason === "-" ? "未記入" : reason).push(s);
    });
    if (selected && !segments.has(selected)) throw new Error("対象の区分が一覧にありません。");
    if (cohorts.size > 120) throw new Error("入塾月は120か月以内に分けてください。");
    const matrix = [], counts = [], tasks = [];
    const headers = ["入塾月", "人数", ...Array.from({ length: months + 1 }, (_, i) => i ? i + "か月後" : "当月末")];
    const totals = Array.from({ length: months + 1 }, () => ({ n: 0, still: 0 }));
    const pct = (n, all) => all ? round(100 * n / all, 1) + "%" : "—";
    const goal = integer(v.goal || "80", "目標継続率", 0, 100);
    // 月末の終了時点で継続中かを見る。月末退塾を翌月まで継続した扱いにしない。
    for (const [m, people] of [...cohorts].sort(([a], [b]) => a - b)) {
      const percentages = [label(m), people.length], numbers = [label(m), people.length];
      for (const [i, total] of totals.entries()) {
        const cut = Math.floor(Date.UTC(Math.floor((m + i) / 12), (m + i) % 12 + 1, 0) / 86400000);
        if (cut > end) {
          percentages.push("—");
          numbers.push("—");
          continue;
        }
        const still = count(people, s => s.to === null || s.to > cut);
        total.n += people.length;
        total.still += still;
        percentages.push(pct(still, people.length));
        numbers.push(still);
        if (i === months && still * 100 < goal * people.length) tasks.push(label(m) + " 入塾分の" + months + "か月後の退塾理由を振り返る");
      }
      matrix.push(percentages);
      counts.push(numbers);
    }
    const overall = totals.at(-1);
    const report = result((selected || "全区分") + " の月末継続率", [["入塾人数", sum(matrix, r => r[1])],
      [months + "か月後の対象", overall.n], [months + "か月後の継続率", pct(overall.still, overall.n)]], [
      table("入塾月別の継続率", headers, matrix),
      table("割合の分母と分子", ["経過", "対象", "継続", "継続率"], totals.map((t, i) => [headers[i + 2], t.n, t.still, pct(t.still, t.n)])),
      table("入塾月別の継続人数", headers, counts),
      table("集計日までの退塾理由", ["理由", "人数", "うち入塾当月"], [...reasons].map(([k, group]) =>
        [k, group.length, count(group, s => month(s.from) === month(s.to))])),
    ], "入塾月を0とし、月末の退塾を反映した後の在籍者を数えます。まだ月末を迎えていない欄は「—」として分母からも除外します。再入塾は別IDで入力します。", tasks);
    const bars = totals.flatMap((t, i) => t.n ? [[headers[i + 2], round(100 * t.still / t.n, 1)]] : []);
    if (bars.length) report.bars = { title: "各時点まで観測できた入塾者の継続率", rows: bars, unit: "%", minimumScale: 100 };
    return report;
  }

  function familyMail(v) {
    const students = new Map(), families = new Map(), channels = new Map(), owners = new Map();
    const familyIds = new Set(), classIds = new Set();
    const wanted = v.classes ? multi(narrow(v.classes), "対象クラス", code) : [];
    const methods = multi(narrow(v.priority || "アプリ/メール/郵送"), "優先順");
    const known = ["アプリ", "メール", "郵送"];
    methods.forEach(m => oneOf(m, known, "優先順"));
    read(v.students, "名簿", 3, 500, ([id, family, cls], loc) => {
      add(students, code(id, loc), { family: code(family, loc), cls: code(cls, loc) }, loc);
      familyIds.add(family);
      classIds.add(cls);
      if (!wanted.length || wanted.includes(cls)) group(families, family).push(id);
    });
    for (const c of wanted) if (!classIds.has(c)) throw new Error("対象クラス「" + c + "」は名簿にありません。");
    read(v.contacts, "連絡手段", 4, 1000, ([family, address, channel, state], loc) => {
      if (!familyIds.has(family)) throw new Error(loc + "の家庭IDが名簿にありません。");
      const record = { address: code(address, loc), channel: oneOf(channel, known, loc), state: oneOf(state, ["可", "停止", "未確認"], loc) };
      const key = record.channel + "/" + address;
      const prior = group(owners, key);
      if (prior.includes(family)) throw new Error(loc + "の家庭と宛先が重複しています。");
      prior.push(family);
      group(channels, family).push({ ...record, key });
    });
    const sent = new Map();
    if (v.sent) read(v.sent, "連絡済み", 1, 500, ([family], loc) => {
      if (!families.has(family)) throw new Error(loc + "は対象家庭に含まれません。");
      add(sent, family, true, loc);
    });
    const out = [], status = [], tasks = [], blocked = [];
    for (const [id, children] of families) {
      const candidates = [];
      for (const r of channels.get(id) || []) {
        const reason = r.state !== "可" ? r.state : owners.get(r.key).length > 1 ? "他の家庭と同じ宛先" : !methods.includes(r.channel) ? "対象外の手段" : "";
        if (reason) blocked.push([id, r.channel, r.address, reason]);
        else candidates.push(r);
      }
      candidates.sort((a, b) => methods.indexOf(a.channel) - methods.indexOf(b.channel));
      const pick = candidates[0];
      if (!sent.has(id)) {
        if (pick) out.push([pick.channel, pick.address, id]);
        else tasks.push(id + " の連絡方法と登録状況を確認する");
      }
      status.push([id, children.length, list(children), sent.has(id) ? "連絡済み" : pick ? "連絡候補" : "保留", list(candidates.slice(1).map(r => r.key))]);
    }
    out.sort((a, b) => methods.indexOf(a[0]) - methods.indexOf(b[0]));
    return result("家庭に1件ずつ届ける連絡候補", [["対象生徒", sum(status, r => r[1])], ["対象家庭", families.size],
      ["今回の候補", out.length], ["連絡保留", tasks.length]], [
      table("手段別の連絡候補", ["手段", "宛先ID", "家庭"], out),
      table("家庭ごとの対象と進捗", ["家庭", "人数", "対象生徒", "状態", "第2候補以降"], status),
      table("候補から除外した宛先", ["家庭", "手段", "宛先ID", "除外理由"], blocked),
    ], "共通のお知らせ専用です。停止・未確認と、別家庭にも登録された同じ手段の宛先を除外し、同順位は入力順です。自動送信は行いません。", tasks);
  }

  const tools = [
    {
      id: "room-routing", title: "教室と設備の自動割り振り",
      description: "教室の定員と必要な設備を照合し、使用不可時間や入れ替え時間を避けて各授業の部屋を決めます。",
      keywords: "空き教室 教室割 当日 教室配置 会場 プロジェクター 収容人数 ブース", action: "教室を割り振る",
      fields: [
        dateField("date", "利用日"),
        sheet("rooms", "教室と使用できる設備", "教室ID 定員 設備。例　R1 20 映像/音響。複数の設備は / で区切り、設備なしは - です。", 3),
        sheet("lessons", "各授業の条件", "授業ID 開始 終了 人数 必要設備。例　L1 17:00 18:30 16 映像。不要なら - です。", 5),
      ],
      advanced: [
        numberField("gap", "授業の入れ替え時間（分）", 0, 120, "0"),
        extra("blocked", "使用できない時間", "教室ID 開始 終了。例　R1 19:00 20:30"),
      ],
      example: {
        date: "2027-06-07", rooms: "R1 20 映像/音響\nR2 14 映像\nR3 8 -",
        lessons: "L1 17:00 18:30 12 映像\nL2 17:20 18:20 10 音響\nL3 17:00 18:00 8 -\nL4 18:35 19:30 10 映像\nL5 19:00 20:00 18 -",
        gap: "10", blocked: "R1 19:00 20:30",
      },
      run: rooms,
    },
    {
      id: "study-hall", title: "自習室の混雑と空席予測",
      description: "時間帯別に席の過不足を求め、追加で何人が何分続けて利用できるかを調べます。",
      keywords: "滞在 自習席 混雑 ピーク 空き 座席不足 利用率", action: "空席と利用時間を調べる",
      fields: [
        timeField("open", "開室"), timeField("close", "閉室"), numberField("seats", "座席数", 1, 1000),
        sheet("visits", "利用予定", "生徒ID 入室 退室。例　S1 16:00 18:30。同じ生徒も時間が重ならなければ複数回利用できます。", 5),
      ],
      advanced: [
        numberField("duration", "追加で利用したい時間（分）", 1, 1440, "60"),
        numberField("party", "追加人数", 1, 1000, "1"),
        extra("reserved", "席止め", "開始 終了 使えない席数。例　17:00 18:00 2。時間が重なる場合は合計します。"),
      ],
      example: {
        open: "15:00", close: "21:00", seats: "5",
        visits: "S1 15:30 18:00\nS2 16:00 18:30\nS3 16:30 19:30\nS4 17:30 19:00\nS5 18:30 19:00",
        duration: "60", party: "2", reserved: "17:00 18:00 2",
      },
      run: studyHall,
    },
    {
      id: "pickup-desk", title: "お迎えと引き渡しの照合",
      description: "お迎え予定と来訪者のIDを照合し、登録外の来訪や当日保留、予定時刻を過ぎた未着を整理します。",
      keywords: "保護者 来校 お迎え 遅れ 退室 引渡 下校 受付", action: "受付記録を照合する",
      fields: [
        dateField("date", "対象日"), timeField("now", "確認時刻"),
        sheet("children", "お迎え予定と登録ID", "生徒ID 予定時刻 登録した方のID。複数のIDは / で区切ります。例　S1 18:00 A1/A2"),
        extra("log", "受付の最新記録", "生徒ID 来訪者ID 受付時刻 状態（照合中・引渡済）。例　S1 A1 17:58 引渡済。生徒ごとに最新の1行だけを入力します。", 3),
      ],
      advanced: [
        numberField("wait", "未着を確認するまでの時間（分）", 0, 180, "10"),
        extra("stop", "本日の引き渡し保留", "生徒ID 保留する登録者ID。例　S2 A3。登録されている方でも照合結果を保留にします。"),
      ],
      example: {
        date: "2027-06-07", now: "18:30", children: "S1 18:00 A1/A2\nS2 18:15 A3/A4\nS3 18:00 A5\nS4 18:30 A6",
        log: "S1 A1 17:58 引渡済\nS2 A3 18:20 照合中\nS4 A9 18:29 照合中", wait: "10", stop: "S2 A3",
      },
      run: pickup,
    },
    {
      id: "bus-manifest", title: "送迎バスの乗降表",
      description: "停留所ごとに誰が降りて誰が乗るかをまとめ、途中の区間で座席が不足しないか確認します。",
      keywords: "通塾 バス 送迎 運行 名簿 乗車 定員 下車 満席", action: "乗降表を作る",
      fields: [
        dateField("date", "運行日"), numberField("seats", "生徒が使える席数", 1, 150),
        sheet("stops", "1便の停留所", "地点ID 予定時刻。例　A 17:00。停車順に1地点1行です。往復で同じ場所を通る場合はIDを分けます。"),
        sheet("rides", "生徒の乗車予定", "生徒ID 乗車地点ID 降車地点ID。例　S1 A D。1人につき1回です。", 5),
      ],
      advanced: [
        extra("skip", "今回の乗車取り消し", "生徒IDのみを1人1行で入力します。例　S5"),
      ],
      example: {
        date: "2027-06-07", seats: "3", stops: "A 17:00\nB 17:10\nC 17:20\nD 17:35",
        rides: "S1 A D\nS2 A C\nS3 B C\nS4 B D\nS5 C D", skip: "S5",
      },
      run: bus,
    },
    {
      id: "exam-codes", title: "模試の匿名採点番号と返却表",
      description: "受験者に採点用の別番号を割り振り、採点係用の一覧を分けます。採点後は番号からクラス別の返却表を作れます。",
      keywords: "模試 テスト 答案 配付 匿名 突合 採点者 受験番号", action: "採点番号と返却表を作る",
      fields: [
        sheet("students", "受験者名簿", "生徒ID クラスID。例　S1 A。採点係には結果の最初の表だけを渡してください。"),
        extra("issued", "発行済みの対応表", "生徒ID 採点番号。初回は空欄で番号を発行します。内部用対応表のCSVをここに読み込み、更新して保存します。", 4),
        extra("scores", "採点結果", "発行済みの採点番号 得点（整数）または欠。例　M0001 83。採点係用のCSVに得点を記入し、ここに読み込めます。", 3),
      ],
      advanced: [
        input("prefix", "新規番号の先頭（英字から始まる英数字）", { initial: "M" }),
        numberField("first", "開始番号", 1, 999999, "1"),
        numberField("pattern", "並べ方の番号", 1, 999999, "31"),
        numberField("max", "満点", 1, 10000, "100"),
      ],
      example: {
        students: "S1 A\nS2 B\nS3 A\nS4 B", issued: "S1 M0003\nS2 M0001\nS3 M0002", scores: "M0001 83\nM0003 欠",
        prefix: "M", first: "1", pattern: "31", max: "100",
      },
      run: examCodes,
    },
    {
      id: "answer-bags", title: "答案袋の受け渡し監査",
      description: "回収した答案袋が今どこにあるかを追跡し、枚数の変化や受け渡し記録の抜け、到着遅れを確認します。",
      keywords: "回収 紛失 模試 枚数 答案用紙 採点 受取 保管 試験 監督", action: "答案の所在を確認する",
      fields: [
        dateField("date", "試験日"), timeField("now", "確認時刻"),
        sheet("bags", "回収した答案袋", "袋ID 最初の担当ID 最終受取先ID 当初枚数 到着期限。例　B1 T1 HQ 28 17:00", 3),
        extra("transfers", "受け渡し記録", "袋ID 時刻 渡し手ID 受け手ID 確認枚数。例　B1 16:00 T1 T2 28。袋の分割はできません。", 4),
      ],
      advanced: [
        numberField("caution", "到着期限の何分前から注意するか", 0, 240, "15"),
      ],
      example: {
        date: "2027-06-13", now: "16:50", bags: "B1 T1 HQ 28 17:00\nB2 T3 HQ 20 16:45\nB3 T4 HQ 24 17:00",
        transfers: "B1 16:00 T1 T2 28\nB1 16:35 T2 HQ 28\nB2 16:15 T3 T5 19\nB3 16:40 T6 HQ 24", caution: "15",
      },
      run: answerBags,
    },
    {
      id: "callback-list", title: "電話の折り返し管理",
      description: "希望時間帯や不在後の待ち時間、担当の予定をもとに、折り返し電話の順番を組みます。",
      keywords: "応対 受付 留守電 架電 電話番 不在 問い合わせ 保護者 連絡", action: "折り返しの予定を組む",
      fields: [
        dateField("date", "対応日"), timeField("now", "これから対応できる時刻"),
        sheet("calls", "折り返し依頼", "依頼ID 担当ID 希望開始 希望終了 通話分 区分（通常・優先）。例　C1 T1 16:00 17:00 10 優先。電話番号は不要です。", 5),
        extra("log", "本日の架電記録", "依頼ID 架電時刻 結果（不在・完了）。時刻順に1回1行です。例　C2 16:00 不在"),
      ],
      advanced: [
        extra("busy", "担当者の対応不可時間", "担当ID 開始 終了。例　T1 16:30 18:00"),
        numberField("pause", "1件ごとの後処理時間（分）", 0, 60, "3"),
        numberField("retry", "不在後の待ち時間（分）", 1, 720, "30"),
      ],
      example: {
        date: "2027-06-07", now: "16:05",
        calls: "C1 T1 16:00 17:00 10 優先\nC2 T1 15:30 17:00 10 通常\nC3 T2 16:00 16:30 20 通常\nC4 T1 15:00 16:00 5 通常\nC5 T1 18:00 19:00 15 通常",
        log: "C4 15:20 完了\nC2 16:00 不在", busy: "T1 16:30 18:00", pause: "3", retry: "30",
      },
      run: callbacks,
    },
    {
      id: "class-calendar", title: "年間授業日と休講の調整",
      description: "曜日ごとの授業から休校日を除いて講座ごとの実施日を展開し、年間目標との差を確認します。",
      keywords: "年度 休み 祝日 休塾日 臨時開講 学期 予定表 カレンダー 授業回数", action: "授業日を展開する",
      fields: [
        dateField("from", "期間の初日"), dateField("to", "期間の最終日"),
        sheet("classes", "定例の授業", "講座ID 曜日 開始 授業分 目標回数。例　M1 月水 18:00 80 8。同じ講座の開始時刻は曜日共通です。", 3),
        extra("holidays", "休校日", "祝日や休業日を1日1行で指定します。例　2027-06-09"),
      ],
      advanced: [
        extra("exceptions", "講座ごとの個別変更", "講座ID 日付 休講または開始時刻。例　M1 2027-06-10 18:00。授業がある日は時刻変更、ない日は臨時開講です。", 3),
      ],
      example: {
        from: "2027-06-01", to: "2027-06-30", classes: "M1 月水 18:00 80 9\nE1 火 17:00 60 5\nJ1 金 19:00 90 4",
        holidays: "2027-06-09", exceptions: "M1 2027-06-10 18:00\nE1 2027-06-15 休講\nJ1 2027-06-25 18:30",
      },
      run: classCalendar,
    },
    {
      id: "cover-duty", title: "代講の一括手配",
      description: "講師の欠勤時に、空き時間・科目・引き受け上限から代講候補を絞り、依頼文と確定済みの予定を分けます。",
      keywords: "急な欠勤 当日 代打 シフト 代理 代替 講師変更 欠席", action: "代講と打診の一覧を作る",
      fields: [
        dateField("date", "対象日"),
        sheet("staff", "代講可能な講師", "講師ID 対応開始 終了 科目 代講上限。例　T1 16:00 21:00 英語/数学 2", 3),
        sheet("absences", "代講が必要な授業", "授業ID 欠勤講師ID 科目 開始 終了。例　L1 T8 数学 17:00 18:00。欠勤は終日として扱います。"),
        extra("busy", "講師の既存の予定", "講師ID 開始 終了。例　T1 18:00 19:20。引き受け済みの代講は下の詳細設定に入力します。"),
      ],
      advanced: [
        numberField("rest", "授業や既存の予定との間隔（分）", 0, 120, "5"),
        extra("fixed", "引き受け済みの代講", "授業ID 講師ID。例　L1 T2。予定へ出力する組を入力します。"),
      ],
      example: {
        date: "2027-06-07", staff: "T1 16:00 21:00 英語/数学 2\nT2 16:00 19:00 数学 1\nT3 18:00 21:30 英語 2",
        absences: "L1 T8 数学 17:00 18:00\nL2 T9 英語 17:00 18:00\nL3 T8 英語 19:00 20:00\nL4 T9 理科 18:30 20:00",
        busy: "T1 18:15 19:20", rest: "5", fixed: "L1 T2",
      },
      run: coverDuty,
    },
    {
      id: "staff-training", title: "講師研修の受講要件と更新",
      description: "役割ごとの必須研修と修了記録を照合し、未受講や期限切れ、更新間近の講師をまとめます。",
      keywords: "新人研修 指導研修 引継ぎ 役職 修了証 有効期限 更新 再研修", action: "必要な受講と更新を調べる",
      fields: [
        dateField("asOf", "確認日"),
        sheet("courses", "教室で定めた必須研修", "研修ID 対象の役割 有効日数。例　K1 講師/主任 365。全員対象は「全員」、無期限は0です。", 3),
        sheet("staff", "講師と役割", "講師ID 役割。例　T1 講師/主任。研修の指定と役割の表記をそろえます。", 3),
        extra("history", "修了記録", "講師ID 研修ID 修了日。例　T1 K1 2026-06-20。更新前の記録も含められます。", 5),
      ],
      advanced: [
        numberField("notice", "有効期限の何日前から案内するか", 0, 365, "30"),
      ],
      example: {
        asOf: "2027-06-07", courses: "K1 全員 0\nK2 講師/主任 365\nK3 主任 90", staff: "T1 講師/主任\nT2 講師\nT3 講師",
        history: "T1 K1 2026-06-20\nT1 K2 2026-06-20\nT1 K3 2027-05-01\nT2 K2 2026-04-01\nT3 K1 2027-04-01", notice: "30",
      },
      run: training,
    },
    {
      id: "lost-found", title: "忘れ物と捜索届の照合",
      description: "預かり品と紛失の申告から種類や日付、色、場所の一致する候補を示し、保管日数と返却状況を整理します。",
      keywords: "落とし物 遺失物 問い合わせ 受付 保管期限 拾得 受取 紛失", action: "忘れ物の候補を調べる",
      fields: [
        dateField("asOf", "確認日"),
        sheet("items", "預かり品", "品物ID 発見日 種類 色 場所。例　F1 2027-06-07 傘 黒 玄関。色や場所の不明な欄は - です。"),
        extra("reports", "捜索届", "届出ID 紛失日 種類 色 場所。例　L1 2027-06-06 傘 黒 -。色や場所の不明な欄は - です。", 3),
        extra("returned", "返却済みの組", "品物ID 届出ID 返却日。例　F3 L2 2027-06-05。届出のない返却は届出IDを - にします。"),
      ],
      advanced: [
        numberField("days", "紛失日から発見までの日数の上限", 0, 365, "7"),
        numberField("review", "保管状況を見直すまでの日数", 0, 365, "14"),
      ],
      example: {
        asOf: "2027-06-07", items: "F1 2027-06-07 傘 黒 玄関\nF2 2027-06-06 傘 - 教室\nF3 2027-06-04 帽子 白 玄関\nF4 2027-05-20 筆箱 青 自習室",
        reports: "L1 2027-06-06 傘 黒 玄関\nL2 2027-06-01 帽子 白 -\nL3 2027-06-07 定規 - -", returned: "F3 L2 2027-06-05",
        days: "7", review: "14",
      },
      run: lostFound,
    },
    {
      id: "retention", title: "入塾時期別の継続率",
      description: "入塾した月ごとにその後の在籍人数と継続率を追跡し、退塾理由や目標未達の時期を調べます。",
      keywords: "コホート 在籍 退会 月次推移 生徒数 定着率 入退塾 離脱", action: "継続率の推移を調べる",
      fields: [
        dateField("asOf", "集計日"),
        sheet("students", "在籍記録", "在籍ID 区分 入塾日 最終在籍日 退塾理由。例　S1 中学 2027-01-15 2027-04-30 進路変更。在籍中は末尾を - - にします。", 6),
      ],
      advanced: [
        numberField("months", "追跡月数（入塾月の翌月から）", 1, 24, "6"),
        input("segment", "対象の区分", { hint: "例　中学。空欄なら全区分です。" }),
        numberField("goal", "追跡最終月の目標継続率（%）", 0, 100, "80"),
      ],
      example: {
        asOf: "2027-06-07", students: "S1 中学 2027-01-15 2027-04-30 進路変更\nS2 中学 2027-01-20 - -\nS3 中学 2027-01-25 - -\nS4 中学 2027-02-01 - -\nS5 小学 2027-03-08 2027-04-20 転居\nS6 中学 2027-04-12 - -",
        months: "3", segment: "中学", goal: "80",
      },
      run: retention,
    },
    {
      id: "family-mail", title: "家庭単位の連絡先の整理",
      description: "共通のお知らせを家庭ごとに1件にまとめ、連絡停止や宛先の重複を取り除いて連絡候補を作ります。",
      keywords: "きょうだい 兄弟 姉妹 世帯 連絡網 家族 宛名 配信停止 アプリ Comiru メール", action: "連絡候補を整理する",
      fields: [
        sheet("students", "生徒と家庭の名簿", "生徒ID 家庭ID クラスID。例　S1 F1 A。きょうだいは同じ家庭IDを指定します。", 5),
        sheet("contacts", "家庭の連絡手段", "家庭ID 宛先ID 手段（アプリ・メール・郵送） 状態（可・停止・未確認）。例　F1 P1 アプリ 可。住所やアドレスは不要です。", 6),
      ],
      advanced: [
        input("classes", "対象クラス", { hint: "例　A/B。空欄なら全クラスです。" }),
        input("priority", "使用する手段の優先順", { initial: "アプリ/メール/郵送", hint: "例　メール/アプリ。指定していない手段は使いません。" }),
        extra("sent", "すでに連絡済みの家庭", "今回連絡した家庭IDを1件1行で指定します。例　F2"),
      ],
      example: {
        students: "S1 F1 A\nS2 F1 B\nS3 F2 A\nS4 F3 A\nS5 F4 C",
        contacts: "F1 P1 アプリ 可\nF1 P2 メール 可\nF2 P3 郵送 可\nF3 P4 メール 停止\nF3 P5 アプリ 可\nF4 P5 アプリ 可",
        classes: "A/B", priority: "アプリ/メール/郵送", sent: "F2",
      },
      run: familyMail,
    },
  ];

  if (node) module.exports = tools;
  else window.manabi.school = tools;
})();
