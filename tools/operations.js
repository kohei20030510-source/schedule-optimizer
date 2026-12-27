(function () {
  "use strict";

  function tokens(text) {
    return (text ?? "").trim().normalize("NFKC").split(/[\s,、]+/);
  }

  function records(text, label, limit, parse) {
    const rows = (text ?? "").trim().split(/\r?\n/);
    if (!rows[0] || rows.length > limit) {
      throw new Error(`${label}は1〜${limit}行で入力してください。`);
    }
    return rows.map((row, i) => {
      const at = `${label}の${i + 1}行目`;
      const value = row.trim().normalize("NFKC");
      const columns = /[,、\t]/.test(value)
        ? value.split(/[,、\t]/).map(part => part.trim())
        : value.split(/ +/);
      if (columns.includes("")) throw new Error(`${at}に空欄があります。`);
      return parse(columns, at, i + 1);
    });
  }

  function integer(value, label, min, max) {
    const digits = String(value ?? "").normalize("NFKC");
    const n = Number(digits);
    if (!/^\d+$/.test(digits) || n < min || n > max) {
      throw new Error(`${label}は${min}〜${max}の整数で入力してください。`);
    }
    return n;
  }

  function checkId(id, label, seen) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,19}$/.test(id)) {
      throw new Error(`${label}には英数字で始まる20文字以内のIDを入力してください。英数字と「_」「-」が使えます。`);
    }
    if (seen?.has(id)) throw new Error(`${label}「${id}」が重複しています。`);
    seen?.add(id);
  }

  const dayMillis = 86400000;
  function dayNumber(value, location) {
    const time = Date.parse(value + "T00:00:00Z");
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(time) || iso(time / dayMillis) !== value) {
      throw new Error(`${location}の日付は実在する日を西暦1000〜9999年で入力してください（例 2027-01-05）。`);
    }
    return time / dayMillis;
  }

  function iso(day) {
    return new Date(day * dayMillis).toISOString().slice(0, 10);
  }

  function minutes(value, label, end = false) {
    if (end && value === "24:00") return 1440;
    if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new Error(`${label}を24時間表記で入力してください（例 16:30）。`);
    }
    const [hours, mins] = value.split(":").map(Number);
    return hours * 60 + mins;
  }

  function clock(time) {
    const pad = n => String(n).padStart(2, "0");
    return `${pad(Math.floor(time / 60))}:${pad(time % 60)}`;
  }

  function attendance({ roster, late }) {
    if (!["present", "absent"].includes(late)) throw new Error("遅刻の扱いを選んでください。");
    const marks = new Map([
      ["出", "present"], ["出席", "present"], ["○", "present"], ["〇", "present"],
      ["欠", "absent"], ["欠席", "absent"], ["×", "absent"],
      ["遅", "late"], ["遅刻", "late"], ["△", "late"], ["-", "excluded"],
    ]);
    const empty = () => ({ present: 0, absent: 0, late: 0, excluded: 0 });
    const summarize = counts => {
      const total = counts.present + counts.absent + counts.late;
      const attended = counts.present + (late === "present" ? counts.late : 0);
      const rate = total ? (100 * attended / total).toFixed(1) + "%" : "対象外";
      return [total, counts.present, counts.late, counts.absent, rate];
    };
    const ids = new Set();
    const overall = empty();
    const sessions = [];
    const students = records(roster, "出席簿", 200, ([id, ...statuses], at) => {
      checkId(id, `${at}の生徒ID`, ids);
      if (!statuses.length || statuses.length > 120) {
        throw new Error(`${at}には1〜120回分の記録を入力してください。`);
      }
      if (sessions.length && statuses.length !== sessions.length) {
        throw new Error(`${at}の記録を${sessions.length}回分にそろえ、対象外には「-」を入れてください。`);
      }
      const student = empty();
      statuses.forEach((status, i) => {
        const type = marks.get(status);
        if (!type) throw new Error(`${at}の第${i + 1}回は「出」「遅」「欠」「-」のいずれかで入力してください。`);
        sessions[i] ??= empty();
        sessions[i][type]++;
        student[type]++;
        overall[type]++;
      });
      return [id, ...summarize(student)];
    });
    return {
      title: "出欠の集計",
      metrics: [["全体の出席率", summarize(overall).at(-1)], ["欠席", `${overall.absent} 回`], ["遅刻", `${overall.late} 回`]],
      tables: [
        { title: "生徒別", headers: ["生徒ID", "対象回数", "定刻", "遅刻", "欠席", "出席率"], rows: students },
        { title: "授業別", headers: ["授業", "対象人数", "定刻", "遅刻", "欠席", "出席率"],
          rows: sessions.map((counts, i) => [`第${i + 1}回`, ...summarize(counts)]) },
      ],
      note: `遅刻は出席率の計算で${late === "present" ? "出席" : "欠席"}として扱い、内訳では別に数えます。全体の出席率は対象外を除いた延べ回数で計算します。`,
    };
  }

  function workHours({ shifts }) {
    const staff = new Map();
    const intervals = records(shifts, "勤務記録", 500, (parts, at, line) => {
      if (parts.length !== 5) throw new Error(`${at}は「日付 開始 終了 講師ID 休憩分」の順に入力してください。`);
      const [date, from, to, id, pause] = parts;
      checkId(id, `${at}の講師ID`);
      const day = dayNumber(date, at);
      const start = minutes(from, at + "の開始時刻");
      const end = minutes(to, at + "の終了時刻", true);
      if (start === end) throw new Error(`${at}の開始と終了を異なる時刻にしてください。`);
      const duration = end - start + (end < start ? 1440 : 0);
      const rest = integer(pause, `${at}の休憩時間（分）`, 0, duration - 1);
      const begin = day * 1440 + start;
      return { id, date, begin, finish: begin + duration, duration, rest, line,
        time: `${clock(start)}〜${end < start ? "翌" : ""}${clock(end)}` };
    }).sort((a, b) => a.begin - b.begin);

    let total = 0;
    for (const record of intervals) {
      const { id, begin, duration, rest, line } = record;
      const person = staff.get(id) ?? { count: 0, minutes: 0, breaks: 0 };
      if (person.last && begin < person.last.finish) {
        throw new Error(`講師 ${id} の${person.last.line}行目と${line}行目の勤務が重複しています。`);
      }
      person.last = record;
      person.count++;
      person.minutes += duration - rest;
      person.breaks += rest;
      total += duration - rest;
      staff.set(id, person);
    }
    const hours = n => `${Math.floor(n / 60)}時間${n % 60}分`;
    return {
      title: "休憩を差し引いた勤務時間",
      metrics: [["講師", `${staff.size} 人`], ["勤務記録", `${intervals.length} 件`], ["実働合計", hours(total)]],
      tables: [
        { title: "講師別の合計", headers: ["講師ID", "件数", "休憩（分）", "実働（分）", "実働時間"],
          rows: [...staff].map(([id, person]) => [id, person.count, person.breaks, person.minutes, hours(person.minutes)]) },
        { title: "開始日時順の明細", headers: ["勤務開始日", "講師ID", "時間帯", "休憩（分）", "実働（分）"],
          rows: intervals.map(r => [r.date, r.id, r.time, r.rest, r.duration - r.rest]) },
      ],
      note: "終了が開始より早い場合は翌日までの勤務です。重複の判定には休憩時間を含め、実働時間は分単位で合計します。",
    };
  }

  // 開始と終了の境界を時刻順に処理する。同時刻では開始を先に処理し、連続した空き枠をつなぐ。
  function sharedWindows(events, participants) {
    events.sort((a, b) => a.time - b.time || b.delta - a.delta);
    const active = new Map();
    const windows = [];
    let start;
    for (const { time, id, delta } of events) {
      const count = (active.get(id) ?? 0) + delta;
      if (count) active.set(id, count);
      else active.delete(id);
      if (active.size === participants && start === undefined) start = time;
      if (active.size < participants && start !== undefined) {
        if (time > start) windows.push([start, time]);
        start = undefined;
      }
    }
    return windows;
  }

  function makeupSlots({ availability, duration }) {
    const length = integer(duration, "授業時間", 1, 480);
    const ids = new Set();
    const dates = new Map();
    records(availability, "空き時間", 500, (parts, at) => {
      if (parts.length !== 4) throw new Error(`${at}は「日付 開始 終了 ID」の順に入力してください。`);
      const [date, from, to, id] = parts;
      checkId(id, `${at}のID`);
      dayNumber(date, at);
      const start = minutes(from, `${at}の開始時刻`);
      const end = minutes(to, `${at}の終了時刻`, true);
      if (end <= start) throw new Error(`${at}の終了は同じ日の開始時刻より後にしてください。`);
      ids.add(id);
      if (!dates.has(date)) dates.set(date, []);
      dates.get(date).push({ time: start, id, delta: 1 }, { time: end, id, delta: -1 });
    });
    if (ids.size < 2) throw new Error("生徒・講師など、異なるIDを2つ以上入力してください。");
    const rows = [];
    const availableDates = new Set();
    for (const date of [...dates.keys()].sort()) {
      for (const [start, end] of sharedWindows(dates.get(date), ids.size)) {
        if (end - start < length) continue;
        availableDates.add(date);
        rows.push([date, `${clock(start)}〜${clock(end)}`, clock(start), clock(end - length)]);
      }
    }
    return {
      title: rows.length ? "振替授業を始められる時間" : "指定した授業時間を確保できません",
      metrics: [["対象ID", `${ids.size} 件`], ["授業時間", `${length} 分`], ["候補日", `${availableDates.size} 日`]],
      tables: rows.length ? [{ title: "全員が参加できる候補", headers: ["日付", "共通の空き時間", "最も早い開始", "最も遅い開始"], rows }] : [],
      note: "入力したすべてのIDに共通する空き時間を使います。同じIDの重なる枠や連続した枠はつなげます。開始時刻は表の範囲内で自由に選べます。",
    };
  }

  function scoreDistribution({ scores, maximum, width }) {
    const full = integer(maximum, "満点", 1, 1000);
    const step = integer(width, "得点帯の幅", 1, full);
    const size = Math.floor(full / step) + 1;
    if (size > 101) throw new Error("得点帯が101区分以下になるように幅を広げてください。");
    const ids = new Set();
    const results = records(scores, "得点", 500, (parts, at) => {
      if (parts.length !== 2) throw new Error(`${at}は「受験ID 得点」の順に入力してください。`);
      checkId(parts[0], `${at}の受験ID`, ids);
      return { id: parts[0], score: integer(parts[1], `${at}の得点`, 0, full) };
    }).sort((a, b) => b.score - a.score);
    const count = results.length;
    const mean = results.reduce((sum, r) => sum + r.score, 0) / count;
    const sd = Math.sqrt(results.reduce((sum, r) => sum + (r.score - mean) ** 2, 0) / count);
    const buckets = Array(size).fill(0);
    let rank = 1;
    const individual = results.map(({ id, score }, index) => {
      if (index && score !== results[index - 1].score) rank = index + 1;
      buckets[Math.floor(score / step)]++;
      return [rank, id, score, sd ? (50 + 10 * (score - mean) / sd).toFixed(1) : "算出不可"];
    });
    const distribution = buckets.map((n, index) => {
      const low = index * step;
      const high = Math.min(full, low + step - 1);
      return [low === high ? `${low}点` : `${low}〜${high}点`, n, (100 * n / count).toFixed(1) + "%"];
    });
    return {
      title: "入力した受験者の得点分布",
      metrics: [["受験者", `${count} 人`], ["平均点", `${mean.toFixed(2)} 点`], ["標準偏差", `${sd.toFixed(2)} 点`]],
      tables: [
        { title: "得点帯ごとの人数", headers: ["得点帯", "人数", "割合"], rows: distribution.reverse() },
        { title: "得点順の一覧", headers: ["順位", "受験ID", "得点", "偏差値"], rows: individual },
      ],
      note: "入力した全員を母集団とし、得点と平均点の差の二乗を合計し、人数で割った値の平方根を標準偏差とします。偏差値は 50 ＋ 10 ×（得点 − 平均点）÷ 標準偏差 で求めます。全員同点のときは算出できません。",
    };
  }

  function shuffle(items, random) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function seatPlanner({ students, rowCount, columnCount, blocked, front }, random = Math.random) {
    const height = integer(rowCount, "前後の列数", 1, 20);
    const width = integer(columnCount, "横の席数", 1, 12);
    const ids = new Set();
    if (!students?.trim()) throw new Error("生徒IDを入力してください。");
    for (const id of tokens(students)) checkId(id, "生徒ID", ids);
    const priority = new Set();
    if (front?.trim()) for (const id of tokens(front)) {
      checkId(id, "最前列希望のID", priority);
      if (!ids.has(id)) throw new Error(`「${id}」が生徒IDの一覧にありません。`);
    }
    const seats = Array(height * width).fill("空き");
    if (blocked?.trim()) for (const coordinate of tokens(blocked)) {
      const match = /^(\d+)-(\d+)$/.exec(coordinate);
      if (!match) throw new Error("指定空席は「前からの列番号-左からの席番号」で入力してください。");
      const row = integer(match[1], "前からの列番号", 1, height);
      const column = integer(match[2], "左からの席番号", 1, width);
      const position = (row - 1) * width + column - 1;
      if (seats[position] === "指定空席") throw new Error(`空席の指定「${coordinate}」が重複しています。`);
      seats[position] = "指定空席";
    }
    const free = seats.map((_, i) => i).filter(i => seats[i] === "空き");
    const firstRow = shuffle(free.filter(i => i < width), random);
    if (ids.size > free.length) throw new Error(`使える座席が${ids.size - free.length}席足りません。`);
    if (priority.size > firstRow.length) throw new Error("最前列の席数が希望者数より少ないため、空席か希望者を見直してください。");
    for (const id of priority) seats[firstRow.pop()] = id;
    const rest = shuffle(free.filter(i => seats[i] === "空き"), random);
    for (const id of ids) if (!priority.has(id)) seats[rest.pop()] = id;
    return {
      title: "座席表（上が黒板側）",
      metrics: [["生徒", `${ids.size} 人`], ["最前列希望", `${priority.size} 人`], ["未使用の席", `${free.length - ids.size} 席`]],
      tables: [{
        title: "生徒が黒板を向いたときの並び",
        headers: ["前から", ...Array.from({ length: width }, (_, i) => `左${i + 1}`)],
        rows: Array.from({ length: height }, (_, i) => [`${i + 1}列目`, ...seats.slice(i * width, (i + 1) * width)]),
      }],
      note: "指定空席には配置しません。「空き」は指定空席以外で余った席です。ボタンを押すたびに再抽選します。",
    };
  }

  function coursePlan({ subjects, duration, start, capacities }, reportLesson) {
    const minutesPerLesson = integer(duration, "1コマの時間", 1, 300);
    const startDay = dayNumber(start, "講習開始日");
    const labels = new Set();
    const plans = records(subjects, "科目", 20, (parts, at) => {
      if (parts.length !== 3) throw new Error(`${at}は「科目 目標時間（分） 実施済みコマ数」の順に入力してください。`);
      const [name, target, done] = parts;
      if (name.length > 20 || labels.has(name)) throw new Error(`${at}の科目は重複しない20文字以内の名前にしてください。`);
      labels.add(name);
      const total = Math.ceil(integer(target, `${at}の目標時間`, 1, 100000) / minutesPerLesson);
      const completed = integer(done, `${at}の実施済みコマ数`, 0, total);
      return { name, total, completed, needed: total - completed, scheduled: 0 };
    });
    const [capacity] = records(capacities, "週ごとの上限", 1, parts =>
      parts.map((n, i) => integer(n, `第${i + 1}週の上限`, 0, 100)));
    if (capacity.length > 52 || startDay + capacity.length * 7 - 1 > dayNumber("9999-12-31", "最終日")) {
      throw new Error("講習期間は52週以内かつ西暦9999年以内にしてください。");
    }
    const required = plans.reduce((sum, p) => sum + p.needed, 0);
    const open = capacity.reduce((sum, n) => sum + n, 0);
    const scheduled = Math.min(required, open);
    let cumulative = 0;
    let allocated = 0;

    // 各週の枠数に応じて配分し、科目ごとの必要割合に対して最も遅れている科目から入れる。
    const weeks = capacity.map((limit, i) => {
      cumulative += limit;
      const target = open ? Math.ceil(cumulative * scheduled / open) : 0;
      const weekly = new Map();
      const count = target - allocated;
      while (allocated < target) {
        const deficit = p => p.needed * (allocated + 1) - p.scheduled * required;
        const next = plans.reduce((a, b) => deficit(a) >= deficit(b) ? a : b);
        next.scheduled++;
        reportLesson?.(i, next.name, next.completed + next.scheduled);
        weekly.set(next.name, (weekly.get(next.name) ?? 0) + 1);
        allocated++;
      }
      const begin = startDay + i * 7;
      const details = [...weekly].map(([subject, n]) => `${subject} ${n}`).join("、");
      return [`${iso(begin)}〜${iso(begin + 6)}`, limit, count, details || "—", required - allocated];
    });
    return {
      title: required > open ? "講習の枠が不足しています" : "講習の週別計画",
      metrics: [["残りの必要数", `${required} コマ`], ["計画に反映", `${scheduled} コマ`], ["不足", `${required - scheduled} コマ`]],
      tables: [
        { title: "週ごとの予定（コマ）", headers: ["期間", "上限", "予定", "科目別の予定", "週末の残り"], rows: weeks },
        { title: "科目ごとの内訳（コマ）", headers: ["科目", "必要総数", "実施済み", "予定", "不足"],
          rows: plans.map(p => [p.name, p.total, p.completed, p.scheduled, p.needed - p.scheduled]) },
      ],
      note: "科目別に目標時間を1コマの長さで割り、端数を切り上げてから実施済みのコマ数を引きます。残りを週ごとの上限と科目ごとの必要数に応じて配分します。",
    };
  }

  const tools = [
    {
      id: "attendance", title: "出席率の集計",
      description: "出席簿から、生徒別・授業別に出席率と遅刻・欠席の回数を集計します。",
      keywords: "出欠 出席簿 皆勤 欠席率", action: "出欠を集計する",
      fields: [
        { key: "roster", type: "textarea", label: "出席簿", rows: 5, maxLength: 80000,
          placeholder: "A01 出 遅 欠 出 -",
          hint: "匿名の生徒IDに続けて、出席は出（○）、遅刻は遅（△）、欠席は欠（×）、対象外は「-」を空白で区切ります。1行1人、200人・120回まで。" },
        { key: "late", type: "select", label: "出席率を計算するときの遅刻の扱い",
          options: [["present", "出席に含める"], ["absent", "欠席に含める"]] },
      ],
      example: { roster: "A01 出 出 遅 欠 出\nA02 出 出 出 出 出\nA03 - - 欠 出 遅\nA04 出 欠 出 出 出", late: "present" },
      run: attendance,
    },
    {
      id: "work-hours", title: "講師の勤務時間集計",
      description: "日付をまたぐ勤務や休憩を考慮し、講師ごとの実働時間を集計します。",
      keywords: "シフト 出勤 退勤 勤怠 タイムカード 重複", action: "勤務時間を集計する",
      fields: [
        { key: "shifts", type: "textarea", label: "勤務記録", rows: 6, maxLength: 30000,
          placeholder: "2027-01-05 14:30 21:00 T01 30",
          hint: "「日付 開始 終了 講師ID 休憩分」を1勤務1行で入力します。休憩なしは0、講師IDは匿名の英数字です。最大500件。" },
      ],
      example: { shifts: "2027-01-05 14:30 21:00 T01 30\n2027-01-05 16:00 20:00 T02 0\n2027-01-06 17:15 21:30 T01 15\n2027-01-06 21:00 0:15 T02 0" },
      run: workHours,
    },
    {
      id: "makeup-slots", title: "振替授業の候補検索",
      description: "生徒・講師・教室の空き時間を重ねて、授業を始められる日時を探します。",
      keywords: "振り替え 補講 空き枠 調整 予約 共通", action: "候補を探す",
      fields: [
        { key: "availability", type: "textarea", label: "空き時間", rows: 7, maxLength: 30000,
          placeholder: "2027-01-05 16:00 19:00 A01",
          hint: "「日付 開始 終了 ID」を1枠1行で入力します。対象ごとに異なる匿名の英数字IDを使い、同じ人の複数枠には同じIDを指定します。最大500枠。" },
        { key: "duration", type: "number", label: "授業時間（分）", min: 1, max: 480, step: 1, initial: "80" },
      ],
      example: {
        availability: "2027-01-05 16:00 19:00 A01\n2027-01-05 16:30 20:00 T01\n2027-01-05 15:00 18:00 R1\n2027-01-08 17:00 20:00 A01\n2027-01-08 14:30 19:00 T01\n2027-01-08 15:00 21:00 R1",
        duration: "80",
      },
      run: makeupSlots,
    },
    {
      id: "score-distribution", title: "得点分布と偏差値",
      description: "模試の得点を集計し、入力した集団内での偏差値・順位と得点帯ごとの人数を求めます。",
      keywords: "テスト 成績 統計 平均点 標準偏差 度数分布", action: "得点を分析する",
      fields: [
        { key: "scores", type: "textarea", label: "受験IDと得点", rows: 6, maxLength: 15000,
          hint: "匿名の英数字IDと得点（整数）を空白で区切って1人1行で入力します。最大500人です。", placeholder: "A01 72" },
        { key: "maximum", type: "number", label: "満点（点）", min: 1, max: 1000, step: 1, initial: "100" },
        { key: "width", type: "number", label: "得点帯の幅（点）", min: 1, max: 1000, step: 1, initial: "10",
          hint: "10点幅なら0〜9点、10〜19点の順に区切ります。100点満点なら100点は単独の区分です。" },
      ],
      example: { scores: "A01 72\nA02 85\nA03 54\nA04 72\nA05 100\nA06 61", maximum: "100", width: "10" },
      run: scoreDistribution,
    },
    {
      id: "seat-planner", title: "座席の自動配置",
      description: "空けておく席と最前列の希望を反映し、抽選で教室の座席表を作ります。",
      keywords: "席替え 座席表 くじ引き ランダム 空席", action: "座席を抽選する",
      fields: [
        { key: "students", type: "textarea", label: "生徒ID", rows: 3, hint: "匿名の英数字IDを空白か改行で区切ります。", placeholder: "A01 A02 A03" },
        { key: "rowCount", type: "number", label: "前後の列数", min: 1, max: 20, step: 1, initial: "4" },
        { key: "columnCount", type: "number", label: "横の席数", min: 1, max: 12, step: 1, initial: "4" },
        { key: "blocked", type: "text", label: "指定空席", optional: true,
          hint: "前から2列目の左から3席目は「2-3」です。複数の座席は空白で区切ります。", placeholder: "2-3 3-4" },
        { key: "front", type: "text", label: "最前列を希望する生徒ID", optional: true, placeholder: "A01 A03" },
      ],
      example: { students: "A01 A02 A03 A04 A05\nA06 A07 A08 A09 A10", rowCount: "3", columnCount: "4", blocked: "2-3", front: "A01 A07" },
      run: seatPlanner,
    },
    {
      id: "course-plan", title: "講習のコマ数と週別計画",
      description: "科目別の目標時間から必要コマ数を算出し、週ごとの空き枠に配分します。",
      keywords: "夏期 冬期 春期 講習会 計画 進捗 回数 消化", action: "講習計画を作る",
      fields: [
        { key: "subjects", type: "textarea", label: "科目ごとの目標と進捗", rows: 4,
          hint: "「科目 目標時間（分） 実施済みコマ数」を空白で区切ります。目標時間には実施済みの分も含めます。最大20科目。", placeholder: "数学 480 1" },
        { key: "duration", type: "number", label: "1コマの時間（分）", min: 1, max: 300, step: 1, initial: "80" },
        { key: "start", type: "date", label: "講習開始日" },
        { key: "capacities", type: "text", label: "週ごとの上限（コマ）",
          hint: "開始日から7日ごとの空きコマ数を空白で区切ります。休講の週は0とし、最大52週まで入力できます。", placeholder: "3 4 0 4" },
      ],
      example: { subjects: "数学 480 1\n英語 320 0\n国語 150 0", duration: "80", start: "2027-07-19", capacities: "3 4 0 4 2" },
      run: values => coursePlan(values),
      // 日別の割り当てには表示用の文字列を再解析せず、同じ計算から各コマの順序を渡す。
      distribute: coursePlan,
    },
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.operations = tools;
})();
