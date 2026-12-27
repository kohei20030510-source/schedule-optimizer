(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows, day, iso, clock, time } =
    node ? require("./common.js") : window.manabi.common;

  const dateInput = (key, label) => input(key, label, { type: "date" });
  const sheet = (key, label, hint, count = 4, optional = false) =>
    area(key, label, hint, { rows: count, optional, maxLength: 100000 });
  const extra = (key, label, hint, count = 2) => sheet(key, label, hint, count, true);
  const total = (items, amount) => items.reduce((n, item) => n + amount(item), 0);
  const narrow = text => text.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/　/g, " ");
  const grades = ["小1", "小2", "小3", "小4", "小5", "小6", "中1", "中2", "中3", "高1", "高2", "高3"];

  function integer(raw, loc, min, max) {
    const digits = narrow(String(raw ?? ""));
    if (!/^\d+$/.test(digits)) throw new Error(loc + "は桁区切りなしの整数で入力してください。");
    return value(digits, loc, min, max, true);
  }

  function parse(raw, label, limit, widths, read) {
    return rows(raw, label, limit).map((line, i) => {
      const loc = label + "の" + (i + 1) + "行目";
      const normalized = narrow(line);
      const delimiter = normalized.includes("\t") ? "\t" : /[,、]/.test(normalized) ? /[,、]/ : / +/;
      const pieces = normalized.split(delimiter).map(s => s.trim());
      if (!widths.includes(pieces.length) || pieces.some(s => !s || /[\p{Cc}\p{Cf}]/u.test(s))) {
        throw new Error(loc + "は" + widths.join("列または") + "列で、途中の空欄を作らずに入力してください。");
      }
      return read(pieces, loc);
    });
  }

  function code(text, loc) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(text)) {
      throw new Error(loc + "のIDは英数字で始め、英数字・ハイフン・下線で20文字以内にしてください。");
    }
    return text;
  }

  function label(text, loc, max = 24) {
    if (text.length > max || /^[=+@-]/.test(text)) throw new Error(loc + "は記号で始めず" + max + "文字以内で入力してください。");
    return text;
  }

  function grade(text, loc) {
    if (!grades.includes(text)) throw new Error(loc + "の学年は「小1」から「高3」までの形式です。");
    return grades.indexOf(text);
  }

  function register(map, key, record, loc) {
    if (map.has(key)) throw new Error(loc + "が重複しています。");
    map.set(key, record);
    return record;
  }

  function lookup(map, key, loc) {
    if (!map.has(key)) throw new Error(loc + "の「" + key + "」が一覧にありません。");
    return map.get(key);
  }

  function finish(result, tasks, events = []) {
    if (tasks.length) result.tasks = tasks;
    if (events.length) result.events = events;
    return result;
  }

  function lessonBalance(v) {
    const today = day(v.asOf, "集計日");
    const notice = integer(v.notice || "14", "期限前の確認日数", 0, 365);
    const absence = v.absence || "skip";
    if (!["skip", "charge"].includes(absence)) throw new Error("欠席の扱いを選択してください。");
    const contracts = new Map(), groups = new Map(), logs = new Map();
    function group(student, course, loc) {
      const key = code(student, loc) + "/" + code(course, loc);
      if (!groups.has(key)) {
        if (groups.size >= 500) throw new Error("生徒とコースの組み合わせは500組以内にしてください。");
        groups.set(key, { student, course, items: [], shortage: 0 });
      }
      return groups.get(key);
    }
    parse(v.contracts, "契約一覧", 300, [6], ([id, student, course, start, end, amount], loc) => {
      const from = day(start, loc), until = day(end, loc);
      if (from > until) throw new Error(loc + "の期限が開始日より前です。");
      const units = integer(amount, loc + "のコマ数", 1, 10000);
      const contract = register(contracts, code(id, loc), { id, from, until, units, left: units }, loc);
      group(student, course, loc).items.push(contract);
    });
    if (v.extensions) parse(v.extensions, "延長", 300, [2], ([id, date], loc) => {
      const c = lookup(contracts, id, loc);
      const until = day(date, loc);
      if (c.extended || until <= c.until) throw new Error(loc + "には当初の期限より後の最終期限を1回だけ指定してください。");
      c.until = until;
      c.extended = true;
    });
    if (v.history) parse(v.history, "授業記録", 1000, [6], ([id, student, course, date, n, state], loc) => {
      const on = day(date, loc);
      if (on > today) throw new Error(loc + "に集計日より後の授業があります。");
      if (!["実施", "取消", "欠席"].includes(state)) throw new Error(loc + "の区分は実施・取消・欠席のいずれかです。");
      const units = integer(n, loc + "のコマ数", 1, 1000);
      register(logs, code(id, loc), { id, g: group(student, course, loc), on, units, state }, loc);
    });

    // 取消や期限の訂正も反映できるよう、日付順に残数を計算し直す。
    for (const g of groups.values()) g.items.sort((a, b) => a.until - b.until || a.from - b.from);
    const ledger = [...logs.values()].sort((a, b) => a.on - b.on).map(l => {
      const charge = l.state === "実施" || (l.state === "欠席" && absence === "charge");
      let needed = charge ? l.units : 0;
      const applied = [];
      for (const c of l.g.items) {
        if (!needed) break;
        if (!c.left || l.on < c.from || l.on > c.until) continue;
        const amount = Math.min(c.left, needed);
        c.left -= amount;
        needed -= amount;
        applied.push(c.id + " " + amount + "コマ");
      }
      l.g.shortage += needed;
      let reason = "—";
      if (needed) {
        if (!l.g.items.length) reason = "契約の登録なし";
        else if (!l.g.items.some(c => c.from <= l.on && l.on <= c.until)) reason = "授業日が契約期間外";
        else reason = "有効な契約の残数不足";
      }
      return [l.id, iso(l.on), l.g.student, l.g.course, l.state, l.units, applied.join("、") || "—", needed, reason];
    });

    const tasks = [], events = [], detail = [], summary = [];
    for (const g of groups.values()) {
      let used = 0, available = 0, expired = 0, future = 0, near = 0, next;
      for (const c of g.items) {
        used += c.units - c.left;
        let state = "消化済み";
        if (c.left) {
          if (today > c.until) {
            expired += c.left;
            state = "期限切れ";
          } else if (today < c.from) {
            future += c.left;
            state = "開始前";
          } else {
            available += c.left;
            next ??= c.until;
            const closing = c.until - today <= notice;
            if (closing) near += c.left;
            state = closing ? "期限間近" : "有効";
            events.push({ date: iso(c.until), title: "契約期限 " + c.id, description: "未消化の授業を確認" });
          }
        }
        detail.push([c.id, g.student, g.course, iso(c.from), iso(c.until), c.units, c.units - c.left, c.left, state]);
      }
      summary.push([g.student, g.course, used, available, future, expired, g.shortage, next === undefined ? "—" : iso(next)]);
      const actions = [];
      if (g.shortage) actions.push("未充当" + g.shortage + "コマ");
      if (near) actions.push("期限間近" + near + "コマ");
      if (expired) actions.push("失効" + expired + "コマ");
      if (actions.length) tasks.push(g.student + "・" + g.course + " の" + actions.join("、") + "を確認する");
    }
    const tables = [
      table("生徒・コース別の残数（コマ）", ["生徒", "コース", "消化", "利用可能", "開始前", "失効", "未充当", "利用可能分の最短期限"], summary),
      table("契約別の消化状況", ["契約", "生徒", "コース", "開始日", "有効期限", "契約数", "消化", "未消化", "状態"], detail),
    ];
    if (ledger.length) tables.push(table("授業ごとの充当先", ["記録ID", "授業日", "生徒", "コース", "区分", "コマ数", "充当先", "不足", "未充当の理由"], ledger));
    const count = i => total(summary, r => r[i]) + " コマ";
    return finish({
      title: "契約授業の消化と残数", metrics: [["利用可能", count(3)], ["失効", count(5)], ["未充当", count(6)]],
      tables, note: "開始日と期限当日は有効です。同じ生徒・コースの契約を期限順に使い、不足は後日の契約に回しません。取消は消化せず、欠席は" +
        (absence === "charge" ? "消化します。" : "消化しません。") + "実際の契約条件を確認してください。",
    }, tasks, events);
  }

  function roster(raw, name) {
    const people = new Map();
    if (raw !== "-") parse(raw, name, 250, [3], ([id, year, cls], loc) => {
      grade(year, loc);
      register(people, code(id, loc), { id, year, cls: code(cls, loc) }, loc);
    });
    return people;
  }

  function rosterUpdate(v) {
    const old = roster(v.before, "旧名簿");
    const draft = !v.after;
    const current = draft ? new Map() : roster(v.after, "新名簿");
    if (!old.size && !current.size) throw new Error("旧名簿か新名簿に1人以上入力してください。");
    const mode = v.promotion || "advance";
    if (!["advance", "stay"].includes(mode)) throw new Error("進級条件を選択してください。");
    const years = new Map(), moves = new Map(), previousClasses = new Set([...old.values()].map(p => p.cls));
    if (v.exceptions) parse(v.exceptions, "個別の予定学年", 250, [2], ([id, year], loc) => {
      lookup(old, id, loc);
      if (year !== "卒業") grade(year, loc);
      register(years, id, year, loc);
    });
    if (v.moves) parse(v.moves, "クラスの移行先", 250, [2], ([from, to], loc) => {
      if (!previousClasses.has(from)) throw new Error(loc + "の旧クラスが旧名簿にありません。");
      register(moves, from, code(to, loc), loc);
    });
    const expected = new Map();
    for (const p of old.values()) {
      const next = grades[grades.indexOf(p.year) + 1] ?? "卒業";
      const year = years.get(p.id) ?? (mode === "advance" ? next : p.year);
      const cls = moves.get(p.cls) ?? p.cls;
      expected.set(p.id, { year, cls });
      if (draft && year !== "卒業") current.set(p.id, { id: p.id, year, cls });
    }
    const tasks = [], changes = [], classes = new Map();
    const getClass = cls => {
      if (!classes.has(cls)) classes.set(cls, { old: 0, now: 0, out: 0, added: 0 });
      return classes.get(cls);
    };
    let added = 0, departed = 0, moved = 0, graduated = 0;
    for (const id of new Set([...old.keys(), ...current.keys()])) {
      const a = old.get(id), b = current.get(id), plan = expected.get(id);
      if (a) getClass(a.cls).old++;
      if (b) getClass(b.cls).now++;
      if (a && a.cls !== b?.cls) getClass(a.cls).out++;
      if (b && b.cls !== a?.cls) getClass(b.cls).added++;
      const flags = [];
      let status;
      if (!a) {
        added++;
        status = "新規・転入";
        flags.push("登録内容");
      } else if (!b) {
        if (plan.year === "卒業") {
          graduated++;
          status = draft ? "卒業予定" : "卒業候補";
          flags.push("卒業");
        } else {
          departed++;
          status = "退塾・転出候補";
          flags.push("退塾・転出または記載漏れ");
        }
      } else {
        status = a.cls === b.cls ? "継続" : "クラス異動";
        if (a.cls !== b.cls) moved++;
        if (plan.year !== b.year) flags.push("学年");
        if (plan.year !== "卒業" && plan.cls !== b.cls) flags.push("移行先");
      }
      const check = flags.join("・") || "—";
      if (flags.length) tasks.push(id + " の" + check + "を確認する");
      changes.push([id, status, a?.year ?? "—", a?.cls ?? "—", plan?.year ?? "—",
        plan && plan.year !== "卒業" ? plan.cls : "—", b?.year ?? "—", b?.cls ?? "—", check]);
    }
    const classRows = [...classes].map(([cls, c]) => [cls, c.old, c.out, c.added, c.now, c.now - c.old]);
    const gradeRows = grades.map(year => {
      const count = people => [...people.values()].filter(p => p.year === year).length;
      const a = count(old), b = count(current);
      return [year, a, b, b - a];
    }).filter(r => r[1] || r[2]);
    const tables = [
      table("ID別の変更と予定との差", ["生徒", "区分", "旧学年", "旧組", "予定学年", "予定組", "新学年", "新組", "要確認"], changes),
      table("クラス別の在籍数", ["組", "旧在籍", "流出", "流入", "新在籍", "増減"], classRows),
      table("学年別の在籍数", ["学年", "旧在籍", "新在籍", "増減"], gradeRows),
    ];
    if (current.size) tables.unshift(table(draft ? "進級後の名簿案" : "新名簿", ["生徒ID", "学年", "クラスID"], [...current.values()].map(p => [p.id, p.year, p.cls])));
    return finish({
      title: draft ? "新名簿の下書き" : "新旧名簿の照合結果",
      metrics: [["旧在籍", old.size + " 人"], ["新在籍", current.size + " 人"], ["クラス異動", moved + " 人"]],
      text: "新規・転入 " + added + "人、退塾・転出候補 " + departed + "人、卒業" + (draft ? "予定 " : "候補 ") + graduated + "人です。",
      tables, note: (draft ? "新名簿が空欄のため、予定学年とクラス移行先から案を作りました。" : "新旧で同じIDを継続者とみなします。名簿だけでは退塾や転出は確定できません。") +
        "クラス別の流出・流入には異動も含みます。移行先の指定がない場合は元のクラスを予定します。",
    }, tasks);
  }

  function subjects(raw, loc) {
    const list = raw.split("/");
    if (list.length > 12 || list.some(s => !s || s.trim() !== s) || new Set(list).size !== list.length) {
      throw new Error(loc + "の科目は重複なく12個まで、数学/英語のように指定してください。");
    }
    return list.map(s => label(s, loc, 16));
  }

  // 生徒から講師への容量1の辺を張る。逆辺を通って担当を交換できるので、
  // 先に決まった生徒の配置を変えれば割り当てられる人も取りこぼさない。
  function assignTutors(students, staff) {
    if (!students.length) return;
    const source = 0, sink = students.length + staff.length + 1;
    const graph = Array.from({ length: sink + 1 }, () => []);
    function connect(a, b, cost) {
      const forward = { to: b, cost, free: true };
      const reverse = { to: a, cost: -cost, free: false, back: forward };
      forward.back = reverse;
      graph[a].push(forward);
      graph[b].push(reverse);
      return forward;
    }

    // 1件の継続を、全割当の負担コストの差よりも重く扱う。
    // 追加で j 人目を担当する費用は j² - (j - 1)²。既存分・固定分も負担に含む。
    const maxLoad = Math.max(...staff.map(t => t.cap));
    const penalty = 2 * maxLoad * students.length + 1;
    staff.forEach((t, i) => {
      t.vertex = students.length + i + 1;
      const base = t.busy + t.fixed;
      for (let j = base + 1; j <= Math.min(t.cap, base + students.length); j++) connect(t.vertex, sink, 2 * j - 1);
    });
    students.forEach((p, i) => {
      connect(source, i + 1, 0);
      p.options = p.eligible.map(t => ({ t, edge: connect(i + 1, t.vertex, p.previous === t.id ? 0 : penalty) }));
    });

    // 最小費用最大流。最短距離でポテンシャルを更新し、負費用の逆辺も
    // 非負の換算費用で扱う。頂点は最大182個なので最小値を線形探索する。
    const potential = graph.map(() => 0);
    for (let flow = 0; flow < students.length; flow++) {
      const dist = graph.map(() => Infinity), chosen = new Set(), via = [];
      dist[source] = 0;
      while (true) {
        let from = -1;
        for (let i = 0; i < graph.length; i++) {
          if (!chosen.has(i) && dist[i] < Infinity && (from < 0 || dist[i] < dist[from])) from = i;
        }
        if (from < 0) break;
        chosen.add(from);
        for (const edge of graph[from]) {
          if (!edge.free) continue;
          const alt = dist[from] + edge.cost + potential[from] - potential[edge.to];
          if (alt < dist[edge.to]) {
            dist[edge.to] = alt;
            via[edge.to] = edge;
          }
        }
      }
      if (!via[sink]) break;
      for (const i of chosen) potential[i] += dist[i];
      for (let v = sink; v !== source; v = via[v].back.to) {
        via[v].free = false;
        via[v].back.free = true;
      }
    }
    for (const student of students) student.assigned = student.options.find(o => !o.edge.free)?.t;
  }

  function tutorMatch(v) {
    const teachers = new Map(), pupils = new Map();
    parse(v.teachers, "講師一覧", 60, [5, 6], ([id, minYear, maxYear, topics, limit, assigned = "0"], loc) => {
      const min = grade(minYear, loc), max = grade(maxYear, loc);
      if (min > max) throw new Error(loc + "の対象学年が逆順です。");
      const cap = integer(limit, loc + "の上限", 0, 200);
      const busy = integer(assigned, loc + "の既存人数", 0, cap);
      register(teachers, code(id, loc), { id, min, max, topics: subjects(topics, loc), cap, busy, fixed: 0, names: [] }, loc);
    });
    parse(v.students, "生徒一覧", 120, [3, 4], ([id, year, topics, previous = "-"], loc) => {
      if (previous !== "-") code(previous, loc);
      register(pupils, code(id, loc), {
        id, year: grade(year, loc), topics: subjects(topics, loc), previous, excluded: new Set(),
      }, loc);
    });
    if (v.exclusions) parse(v.exclusions, "除外", 500, [2], ([id, tutor], loc) => {
      const p = lookup(pupils, id, loc);
      lookup(teachers, tutor, loc);
      if (p.excluded.has(tutor)) throw new Error(loc + "の除外が重複しています。");
      p.excluded.add(tutor);
    });
    const students = [...pupils.values()], staff = [...teachers.values()];
    for (const p of students) {
      const inRange = staff.filter(t => t.min <= p.year && p.year <= t.max);
      const trained = inRange.filter(t => p.topics.every(topic => t.topics.includes(topic)));
      p.eligible = trained.filter(t => !p.excluded.has(t.id));
      p.reason = !inRange.length ? "対象学年の講師なし" : !trained.length ? "全科目を担当できる講師なし" :
        !p.eligible.length ? "該当講師が全員除外" : "担当上限に空きなし";
    }
    if (v.fixed) parse(v.fixed, "固定", 120, [2], ([id, tutor], loc) => {
      const p = lookup(pupils, id, loc), t = lookup(teachers, tutor, loc);
      if (p.assigned) throw new Error(loc + "の生徒は既に固定されています。");
      if (!p.eligible.includes(t)) throw new Error(loc + "は学年・科目または除外の条件に反します。");
      if (t.busy + t.fixed >= t.cap) throw new Error(loc + "の講師が担当上限を超えます。");
      t.fixed++;
      p.assigned = t;
      p.locked = true;
    });
    assignTutors(students.filter(s => !s.locked), staff);

    const tasks = [], result = [];
    let matched = 0, kept = 0;
    for (const p of students) {
      const t = p.assigned;
      let status = p.reason;
      if (t) {
        matched++;
        t.names.push(p.id);
        if (t.id === p.previous) kept++;
        status = (p.locked ? "固定・" : "") + (p.previous === "-" ? "新規" : p.previous === t.id ? "継続" : "変更");
        if (p.previous !== "-" && t.id !== p.previous) tasks.push(p.id + " の担当変更を確認する（" + p.previous + " → " + t.id + "）");
      } else {
        tasks.push(p.id + " の担当を再調整する（" + status + "）");
      }
      result.push([p.id, grades[p.year], p.topics.join("/"), p.previous, t?.id ?? "—", status, p.eligible.map(t => t.id).join("、") || "なし"]);
    }
    const loads = staff.map(t => [t.id, t.cap, t.busy, t.names.length, t.busy + t.names.length,
      t.cap - t.busy - t.names.length, t.names.join("、") || "—"]);
    const report = {
      title: "担当講師の割り当て案",
      metrics: [["担当決定", matched + " 人"], ["未割当", (students.length - matched) + " 人"], ["希望どおり継続", kept + " 人"]],
      tables: [
        table("生徒別の担当案", ["生徒", "学年", "科目", "継続希望", "担当", "状況", "条件に合う講師（満員含む）"], result),
        table("講師別の負担と余力", ["講師", "上限", "既存", "今回", "計", "残り", "今回の担当生徒"], loads),
      ],
      note: "固定を守り、割り当て人数、継続希望の実現数の順に最大化します。同数なら講師別の担当人数の二乗和が最小の案です。1人の講師が希望全科目を担当します。時間割は別途確認してください。",
    };
    if (loads.length <= 30) report.bars = { title: "講師別の担当人数（既存を含む）", rows: loads.map(r => [r[0], r[4]]), unit: "人" };
    return finish(report, tasks);
  }

  const weekdays = "月火水木金土日";
  const weekday = d => ((d + 3) % 7 + 7) % 7;

  function daysOfWeek(raw, loc) {
    if (!/^[月火水木金土日]+$/.test(raw) || new Set(raw).size !== raw.length) {
      throw new Error(loc + "の曜日は「月水金」のように重複なく入力してください。");
    }
    return raw;
  }

  function frequency(raw, loc, from) {
    if (raw === "毎日") return () => true;
    const nth = /^第([1-5])([月火水木金土日])$/.exec(raw);
    if (nth) return (d, date) =>
      weekdays[weekday(d)] === nth[2] && Math.ceil(Number(date.slice(-2)) / 7) === Number(nth[1]);
    const alternating = raw.startsWith("隔週");
    const days = daysOfWeek(alternating ? raw.slice(2) : raw, loc);
    const monday = from - weekday(from);
    return d => days.includes(weekdays[weekday(d)]) && (!alternating || Math.floor((d - monday) / 7) % 2 === 0);
  }

  function openingChecks(v) {
    const from = day(v.from, "開始日"), to = day(v.to, "終了日"), today = day(v.asOf, "確認日");
    if (to < from || to - from > 92) throw new Error("点検期間は開始日から93日以内で、終了日が開始日以降になるよう指定してください。");
    const regular = daysOfWeek(v.days || "月火水木金土", "通常開校日");
    function exceptions(raw, name) {
      const list = new Set();
      if (raw) for (const date of narrow(raw).split(/[\s,、]+/)) {
        const d = day(date, name);
        if (d < from || d > to || list.has(d)) throw new Error(name + "が期間外か、同じ日を重複して指定しています。");
        list.add(d);
      }
      return list;
    }
    const closed = exceptions(v.closed, "休校日"), extraDays = exceptions(v.extraDays, "臨時開校日");
    for (const d of closed) if (extraDays.has(d)) throw new Error(iso(d) + " が休校と臨時開校の両方にあります。");
    const hours = {
      開校: v.openAt ? time(v.openAt, "開校点検の開始時刻") : null,
      閉校: v.closeAt ? time(v.closeAt, "閉校点検の開始時刻") : null,
    };
    if (hours.開校 !== null && hours.閉校 !== null && hours.開校 >= hours.閉校) throw new Error("閉校点検は開校点検より後の時刻にしてください。");
    const rules = new Map();
    parse(v.checks, "点検一覧", 60, [5], ([id, phase, name, repeat, staff], loc) => {
      if (!["開校", "閉校"].includes(phase)) throw new Error(loc + "の区分は開校か閉校です。");
      register(rules, code(id, loc), { id, phase, name: label(name, loc, 40), due: frequency(repeat, loc, from), staff: code(staff, loc) }, loc);
    });
    const sorted = [...rules.values()].sort((a, b) => Number(a.phase === "閉校") - Number(b.phase === "閉校"));
    const plan = new Map();
    let openDays = 0;
    for (let d = from; d <= to; d++) {
      if (closed.has(d) || (!extraDays.has(d) && !regular.includes(weekdays[weekday(d)]))) continue;
      openDays++;
      const date = iso(d);
      for (const rule of sorted) {
        if (!rule.due(d, date)) continue;
        if (plan.size >= 500) throw new Error("点検が500件を超えます。期間を分けてください。");
        plan.set(date + "/" + rule.id, { d, date, rule, staff: rule.staff });
      }
    }
    if (!plan.size) throw new Error("この期間に該当する点検がありません。期間、開校日、頻度を確認してください。");
    function update(raw, title, completed) {
      if (!raw) return;
      parse(raw, title, 500, [3], ([date, id, staff], loc) => {
        const d = day(date, loc);
        const p = plan.get(date + "/" + id);
        if (!p) throw new Error(loc + "に対応する点検予定がありません。日付、点検ID、休校日を確認してください。");
        if (completed && d > today) throw new Error(loc + "が確認日より後になっています。");
        if (completed ? p.doneBy : p.changed) throw new Error(loc + "の点検が重複しています。");
        if (completed) p.doneBy = code(staff, loc);
        else {
          p.staff = code(staff, loc);
          p.changed = true;
        }
      });
    }
    update(v.changes, "担当変更", false);
    update(v.log, "完了記録", true);

    const detail = [], tasks = [], batches = new Map(), staffMetrics = new Map();
    function staff(id) {
      if (!staffMetrics.has(id)) staffMetrics.set(id, { assigned: 0, done: 0, missed: 0, today: 0, later: 0, sub: 0 });
      return staffMetrics.get(id);
    }
    let done = 0, missed = 0, dueToday = 0;
    for (const p of plan.values()) {
      const { d, date, rule, doneBy } = p;
      const owner = staff(p.staff);
      owner.assigned++;
      let status;
      if (doneBy) {
        done++;
        owner.done++;
        status = doneBy === p.staff ? "完了" : "代理完了";
        if (doneBy !== p.staff) staff(doneBy).sub++;
      } else {
        if (d < today) {
          missed++;
          owner.missed++;
          status = "記録なし";
        } else if (d === today) {
          dueToday++;
          owner.today++;
          status = "本日未完了";
        } else {
          owner.later++;
          status = "予定";
        }
        tasks.push(date + " " + rule.phase + " " + p.staff + "・" + rule.id + " " + rule.name + (d < today ? " の実施状況を確認" : ""));
        if (d >= today) {
          const key = date + "/" + rule.phase;
          if (!batches.has(key)) batches.set(key, { date, phase: rule.phase, items: [] });
          batches.get(key).items.push(p.staff + " " + rule.id + " " + rule.name);
        }
      }
      detail.push([date, weekdays[weekday(d)], rule.phase, rule.id, rule.name, p.staff, doneBy ?? "—", status]);
    }
    const events = [...batches.values()].map(({ date, phase, items }) => {
      const event = { date, title: phase + "点検（" + items.length + "件）", description: items.join("\n") };
      if (hours[phase] !== null) Object.assign(event, { start: clock(hours[phase]), duration: 1 });
      return event;
    });
    const summary = [...staffMetrics].map(([id, s]) => [id, s.assigned, s.done, s.missed, s.today, s.later, s.sub]);
    return finish({
      title: "開校・閉校の点検予定と実施記録",
      metrics: [["完了", done + " / " + plan.size + " 件"], ["過去の記録なし", missed + " 件"], ["本日未完了", dueToday + " 件"]],
      text: "期間中の開校日は" + openDays + "日です。代理完了は担当者の完了数に含め、実施者には代理実施として集計します。",
      tables: [
        table("日別点検表", ["日付", "曜", "区分", "ID", "点検項目", "担当", "実施者", "状態"], detail),
        table("担当者ごとの点検状況", ["担当", "予定総数", "完了", "過去の記録なし", "本日未完了", "今後", "代理実施"], summary),
      ],
      note: "休校分の繰り越しはありません。チェック欄は作業メモです。集計に反映するには完了記録を更新して再計算してください。カレンダーは確認日以降の未完了分を開校・閉校別にまとめます。",
    }, tasks, events);
  }

  const yen = n => n.toLocaleString("ja-JP") + " 円";
  const money = (raw, loc, min = 0) => integer(raw, loc, min, 1000000000);

  function pettyCash(v) {
    const from = day(v.from, "開始日"), asOf = day(v.asOf, "実査日");
    if (from > asOf) throw new Error("実査日は開始日以降にしてください。");
    const opening = money(v.opening, "開始日の繰越額");
    const low = v.low ? money(v.low, "保管額の下限") : null;
    const high = v.high ? money(v.high, "保管額の上限") : null;
    if (low !== null && high !== null && low > high) throw new Error("保管額の下限が上限を超えています。");
    const notes = [10000, 5000, 2000, 1000, 500, 100, 50, 10, 5, 1];
    const counts = new Map(), slips = new Map(), audits = new Map(), categories = new Map();
    parse(v.cash, "金種別の枚数", 10, [2], ([face, count], loc) => {
      const n = money(face, loc, 1);
      if (!notes.includes(n)) throw new Error(loc + "の金種を確認してください。");
      register(counts, n, integer(count, loc + "の枚数", 0, 100000), loc);
    });
    const actual = total([...counts], ([n, pieces]) => n * pieces);
    if (v.transactions) parse(v.transactions, "入出金明細", 500, [5, 6], ([id, date, type, category, amount, proof = "-"], loc) => {
      const d = day(date, loc);
      if (d < from || d > asOf) throw new Error(loc + "の日付が集計期間外です。");
      if (!["入金", "出金"].includes(type)) throw new Error(loc + "の区分は入金か出金です。");
      if (!["済", "未", "-"].includes(proof)) throw new Error(loc + "の証憑確認は済・未・- のいずれかです。");
      const n = money(amount, loc + "の金額", 1);
      register(slips, code(id, loc), { id, d, category: label(category, loc), proof, incoming: type === "入金" ? n : 0, outgoing: type === "出金" ? n : 0 }, loc);
    });
    if (v.past) parse(v.past, "過去の実査", 100, [2], ([date, amount], loc) => {
      const d = day(date, loc);
      if (d < from || d >= asOf) throw new Error(loc + "は開始日から今回の実査日の前日までで指定してください。");
      register(audits, d, integer(amount, loc + "の実査額", 0, 2000000000), loc);
    });
    audits.set(asOf, actual);

    const ordered = [...slips.values()].sort((a, b) => a.d - b.d);
    const ledger = [], tasks = [], balances = [], issues = [];
    let balance = opening, index = 0, lastDiff = 0;
    // 実査額で帳簿を上書きしない。各日の終了時点で差額がどう変わったかを記録する。
    for (const [d, counted] of [...audits].sort((a, b) => a[0] - b[0])) {
      while (index < ordered.length && ordered[index].d <= d) {
        const t = ordered[index++];
        balance += t.incoming - t.outgoing;
        if (!categories.has(t.category)) categories.set(t.category, { incoming: 0, outgoing: 0, pending: 0 });
        const item = categories.get(t.category);
        item.incoming += t.incoming;
        item.outgoing += t.outgoing;
        if (t.proof === "未") item.pending++;
        const flags = [];
        if (t.proof === "未") flags.push("証憑");
        if (balance < 0) flags.push("残高のマイナス");
        if (flags.length) issues.push(t.id + " の" + flags.join("・") + "を確認する");
        ledger.push([iso(t.d), t.id, t.category, t.incoming, t.outgoing, balance, t.proof, balance < 0 ? "残高不足" : "—"]);
      }
      const diff = counted - balance;
      balances.push([iso(d), balance, counted, diff, diff - lastDiff, diff === 0 ? "一致" : diff > 0 ? "現金過多" : "現金不足"]);
      lastDiff = diff;
    }
    if (lastDiff) tasks.push("現金を再集計し、差額 " + yen(lastDiff) + " と伝票の記録を照合する");
    if (low !== null && actual < low) tasks.push("保管額の下限まで " + yen(low - actual) + " の補充を検討する");
    if (high !== null && actual > high) tasks.push("保管額の上限を超えた " + yen(actual - high) + " の扱いを確認する");
    if (issues.length + tasks.length > 500) tasks.push("入出金明細の証憑未確認と残高不足を確認する");
    else tasks.push(...issues);
    const tables = [table("実査日ごとの照合（円）", ["実査日", "帳簿残高", "実査額", "差額", "差額の増減", "判定"], balances)];
    if (ledger.length) {
      tables.push(table("日付順の出納帳（円）", ["日付", "伝票", "項目", "入金", "出金", "残高", "証憑確認", "注意"], ledger));
      tables.push(table("項目別の収支（円）", ["項目", "入金", "出金", "収支", "証憑未確認"], [...categories].map(([name, t]) => [name, t.incoming, t.outgoing, t.incoming - t.outgoing, t.pending])));
    }
    tables.push(table("金種別の実査", ["金種（円）", "枚数", "金額（円）"], notes.map(n => [n, counts.get(n) ?? 0, n * (counts.get(n) ?? 0)])));
    return finish({
      title: lastDiff === 0 ? "帳簿と実査額は一致しています" : "帳簿と実査額に差があります",
      metrics: [["帳簿残高", yen(balance)], ["実査額", yen(actual)], ["実査額 − 帳簿", yen(lastDiff)]],
      text: "繰越 " + yen(opening) + "、入金 " + yen(total(ordered, t => t.incoming)) + "、出金 " + yen(total(ordered, t => t.outgoing)) + " です。",
      tables, note: "同じ日の伝票は入力順で処理し、実査はその日の全取引後とします。差額の増減は初回のみ開始時の差額を0円として計算します。差額の自動調整は行いません。未入力の金種は0枚です。",
    }, tasks);
  }

  const tools = [
    {
      id: "lesson-balance", title: "契約授業の残コマ管理",
      description: "授業を有効期限の早い契約から充当し、生徒ごとの残コマや不足を確認します。",
      keywords: "消化 コマ数 期限切れ 延長 取消 欠席 未消化 受講券", action: "残コマを確認する",
      fields: [
        dateInput("asOf", "集計日"),
        sheet("contracts", "契約一覧", "契約ID 生徒ID コースID 開始日 有効期限 コマ数の順に1行ずつ。例　C1 S1 M 2027-04-01 2027-04-30 4"),
        extra("history", "授業記録", "記録ID 生徒ID コースID 授業日 コマ数 区分。例　L1 S1 M 2027-04-05 1 実施。区分は実施・欠席・取消のいずれかです。", 5),
      ],
      advanced: [
        select("absence", "欠席時の扱い", [["skip", "消化しない"], ["charge", "消化する"]], { optional: true }),
        num("notice", "期限の何日前から確認するか", 0, 365, { step: 1, initial: "14", optional: true }),
        extra("extensions", "有効期限の延長", "契約ID 延長後の期限。更新後の最終期限だけを入力してください。例　C3 2027-05-05"),
      ],
      example: {
        asOf: "2027-04-22",
        contracts: "C1 S1 M 2027-04-01 2027-05-31 4\nC2 S1 M 2027-04-01 2027-04-20 2\nC3 S1 E 2027-04-01 2027-04-30 2\nC4 S2 M 2027-04-01 2027-04-15 3\nC5 S2 M 2027-05-01 2027-05-31 2",
        history: "L1 S1 M 2027-04-05 1 実施\nL2 S1 M 2027-04-12 2 実施\nL3 S1 E 2027-04-15 1 欠席\nL4 S2 M 2027-04-10 1 取消\nL5 S2 M 2027-04-19 1 実施",
        absence: "skip", notice: "14", extensions: "C3 2027-05-05",
      },
      run: lessonBalance,
    },
    {
      id: "roster-update", title: "進級と新旧名簿の照合",
      description: "進級後の名簿案を作り、転入・退塾候補やクラス異動、予定外の学年を照合します。",
      keywords: "年度更新 進学 入塾 新入生 進級 学年更新 移籍 組替え 卒業 在籍", action: "名簿を照合する",
      fields: [
        sheet("before", "旧名簿", "生徒ID 学年 クラスIDを1行ずつ。例　S1 小6 A。学年は小1〜高3、在籍者がいない場合は「-」です。", 5),
        extra("after", "新名簿（空欄で下書きを作成）", "旧名簿と同じ形式です。新しい在籍者が0人の場合は「-」を入力してください。", 5),
      ],
      advanced: [
        select("promotion", "標準の進級条件", [["advance", "1学年進級・高3は卒業予定"], ["stay", "学年を変えない"]], { optional: true }),
        extra("exceptions", "個別の予定学年", "生徒ID 予定学年を1行ずつ。標準と違う場合に指定します。例　S4 高2。卒業なら「S4 卒業」とします。"),
        extra("moves", "クラスの移行先", "旧クラスID 新クラスIDの順です。例　A B。指定がなければ同じクラスの予定とします。"),
      ],
      example: {
        before: "S1 小6 A\nS2 中1 B\nS3 高3 C\nS4 高2 D\nS5 中2 B",
        after: "S1 中1 B\nS2 中1 B\nS4 高2 D\nS6 小5 A",
        promotion: "advance", exceptions: "S4 高2", moves: "A B",
      },
      run: rosterUpdate,
    },
    {
      id: "tutor-match", title: "生徒と担当講師の割り当て",
      description: "担当できる学年と科目、人数上限を守り、継続希望も考慮して担当講師を決めます。",
      keywords: "マッチング 担当決め 担任 教科 引継ぎ 負担分散 固定 除外", action: "担当の組み合わせを作る",
      fields: [
        sheet("teachers", "講師の担当条件", "講師ID 最小学年 最大学年 科目 上限人数 既存人数。例　T1 小5 中3 算数/数学/英語 6 2。既存人数は今回の生徒を除き、省略時は0です。"),
        sheet("students", "生徒と継続希望", "生徒ID 学年 希望科目 継続希望の講師ID。例　S1 中2 数学/英語 T1。希望がない場合は末尾を省略できます。", 6),
      ],
      advanced: [
        extra("fixed", "担当を固定する組", "生徒ID 講師IDの順です。固定分も担当上限に含みます。例　S3 T2"),
        extra("exclusions", "除外する組", "生徒ID 講師IDを1組ずつ。例　S4 T1"),
      ],
      example: {
        teachers: "T1 小5 中3 数学/英語 3 1\nT2 中1 高2 数学 2 0\nT3 中1 高3 英語/国語 2 1",
        students: "S1 中1 数学 T1\nS2 中3 数学/英語 T1\nS3 高1 数学 T2\nS4 中2 英語 T1\nS5 中1 英語\nS6 高2 物理",
        fixed: "S3 T2", exclusions: "S4 T1",
      },
      run: tutorMatch,
    },
    {
      id: "opening-checks", title: "開校・閉校の点検管理",
      description: "曜日と点検頻度、担当変更から点検表を作り、完了記録と照合して漏れを探します。",
      keywords: "当番 清掃 施錠 チェックリスト 業務 休校日 代理 ルーティン", action: "点検表を作る",
      fields: [
        dateInput("from", "期間の初日"), dateInput("to", "期間の最終日"), dateInput("asOf", "確認日"),
        sheet("checks", "開校・閉校の点検項目", "点検ID 開校または閉校 項目 頻度 担当ID。例　K1 開校 教室の換気 毎日 T1。頻度は毎日・月水金・隔週火・第2木などです。"),
        extra("log", "完了記録", "日付 点検ID 実施者ID。代理で完了したときも実際の実施者を入力します。例　2027-04-05 K1 T1", 3),
      ],
      advanced: [
        input("days", "通常の開校曜日", { initial: "月火水木金土", optional: true, hint: "例　月火水木金。隔週の基準は期間初日を含む月曜始まりの週です。" }),
        input("closed", "休校日", { optional: true, hint: "期間内の日付を空白で区切ります。例　2027-04-07" }),
        input("extraDays", "臨時開校日", { optional: true, hint: "通常の開校日に加える日付を空白で区切ります。" }),
        extra("changes", "担当変更", "日付 点検ID 変更後の担当IDを1行ずつ入力します。例　2027-04-08 K2 T3"),
        input("openAt", "開校点検の開始時刻（予定用）", { type: "time", optional: true }),
        input("closeAt", "閉校点検の開始時刻（予定用）", { type: "time", optional: true }),
      ],
      example: {
        from: "2027-04-05", to: "2027-04-11", asOf: "2027-04-06",
        checks: "K1 開校 教室の換気 毎日 T1\nK2 閉校 施錠確認 毎日 T2\nK3 閉校 備品の点検 月木 T2\nK4 開校 掲示物の更新 第2木 T1",
        log: "2027-04-05 K1 T1\n2027-04-05 K2 T3\n2027-04-06 K1 T1",
        days: "月火水木金土", closed: "2027-04-07", extraDays: "2027-04-11", changes: "2027-04-08 K2 T3", openAt: "14:00", closeAt: "22:00",
      },
      run: openingChecks,
    },
    {
      id: "petty-cash", title: "小口現金の出納と実査",
      description: "入出金から求めた帳簿残高と金種別の実査額を照合し、差額や証憑の漏れを探します。",
      keywords: "出納帳 現金出納 釣銭 紙幣 硬貨 領収書 伝票 金庫 過不足", action: "現金と帳簿を照合する",
      fields: [
        dateInput("from", "開始日"), dateInput("asOf", "実査日"),
        num("opening", "開始日の繰越額（円）", 0, 1000000000, { step: 1 }),
        extra("transactions", "入出金明細", "伝票ID 日付 入金または出金 項目 金額 証憑確認。例　V1 2027-04-01 出金 文具 550 済。証憑は済・未・- のいずれかで、省略できます。", 4),
        sheet("cash", "実査日の金種別枚数", "金種（円） 枚数を1行ずつ。例　1000 5。省略した金種は0枚です。現金がなければ「1 0」とします。", 6),
      ],
      advanced: [
        extra("past", "過去の実査額", "日付 実査額（円）を1行ずつ。開始日から今回の実査日の前日までの記録が対象です。"),
        num("low", "保管額の下限（円）", 0, 1000000000, { step: 1, optional: true }),
        num("high", "保管額の上限（円）", 0, 1000000000, { step: 1, optional: true }),
      ],
      example: {
        from: "2027-04-01", asOf: "2027-04-03", opening: "10000",
        transactions: "V1 2027-04-01 出金 文具 550 済\nV2 2027-04-02 入金 補充 5000 済\nV3 2027-04-03 出金 郵送料 320 未\nV4 2027-04-03 出金 文具 1200 済",
        cash: "10000 1\n1000 2\n500 1\n100 4\n10 2", past: "2027-04-01 9450\n2027-04-02 14450", low: "5000", high: "20000",
      },
      run: pettyCash,
    },
  ];

  if (node) module.exports = tools;
  else window.manabi.desk = tools;
})();
