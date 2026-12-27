(function () {
  "use strict";

  const dayMs = 86400000;
  const field = (key, label, hint = "", type = "text") =>
    ({ key, label, type, hint, optional: true, maxLength: type === "textarea" ? 10000 : 500 });
  const list = (key, label, hint) => ({ ...field(key, label, hint, "textarea"), rows: 3 });
  const number = (key, label, min, max, hint = "") =>
    ({ key, label, type: "number", step: 1, min, max, hint, optional: true });
  const dateField = (key, label, hint = "") => field(key, label, hint, "date");
  const timeField = (key, label, hint = "") => field(key, label, hint, "time");
  const table = (title, headers, rows) => ({ title, headers, rows });
  const delta = n => n > 0 ? "+" + n : String(n);
  const addNote = (r, text) => { r.note = [r.note, text].filter(Boolean).join("\n"); };
  const pad = n => String(n).padStart(2, "0");
  const clock = n => pad(Math.floor(n / 60)) + ":" + pad(n % 60);
  const minutes = time => Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]);
  const words = text => text ? text.trim().normalize("NFKC").split(/[\s,、]+/) : [];

  function int(raw, label, min, max) {
    const n = Number(raw);
    if (!/^-?\d+$/.test(raw) || n < min || n > max) throw new Error(`${label}は${min}〜${max}の整数で入力してください。`);
    return n;
  }

  function day(value, label = "日付") {
    const ms = Date.parse(value + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000") ||
        !Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
      throw new Error(`${label}には実在する日を入力してください（例 2027-01-05）。`);
    }
    return ms / dayMs;
  }

  function iso(n) {
    const date = new Date(n * dayMs).toISOString();
    if (date.startsWith("+") || date.startsWith("-") || date.startsWith("0000")) {
      throw new Error("日付が西暦1〜9999年を超えます。期間を変更してください。");
    }
    return date.slice(0, 10);
  }

  function time(value, label, end = false) {
    if (end && value === "24:00") return 1440;
    if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(`${label}は24時間表記で入力してください（例 09:30）。`);
    return minutes(value);
  }

  function records(value, label, max, parse) {
    if (!value) return [];
    const lines = value.split(/\r?\n/);
    if (lines.length > max) throw new Error(`${label}は${max}行までです。`);
    return lines.map((line, i) => {
      const at = `${label}の${i + 1}行目`;
      // 全角英数字・記号に限って幅を統一する。解答の上付き数字はそのまま扱う。
      const text = line.trim().replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/　/g, " ");
      const parts = /[,、\t]/.test(text) ? text.split(/[,、\t]/).map(x => x.trim()) : text.split(/ +/);
      if (parts.includes("")) throw new Error(at + "に空欄があります。");
      return parse(parts, at);
    });
  }

  function unique(map, key, value, label) {
    if (map.has(key)) throw new Error(`${label}「${key}」が重複しています。`);
    map.set(key, value);
  }

  function bars(r, title, rows, unit) {
    if (rows.length && rows.length <= 30) r.bars = { title, rows, unit };
  }

  function tasks(r, items) {
    if (items.length) r.tasks = items;
  }

  function meetings(v, r, tool) {
    const slots = r.tables[0].rows.map(([id, when]) => {
      const [date, start] = when.split(" ");
      return { id, date, time: start, room: "R1" };
    });
    const all = records(v.requests, "申込", 120, ([id, ...choices]) => ({ id, choices }));
    const cancelled = new Set(words(v.withdrawn));
    for (const id of cancelled) if (!all.some(x => x.id === id)) throw new Error(`辞退した申込「${id}」が見つかりません。`);
    const requests = all.filter(x => !cancelled.has(x.id));
    if (!requests.length) throw new Error("辞退後の申込がありません。");
    const locks = new Map();
    records(v.locks, "固定枠", 120, (row, at) => {
      if (row.length !== 2) throw new Error(at + "は「申込ID 枠ID」で入力してください。");
      unique(locks, row[0], row[1], "固定する申込");
    });
    const duration = Number(v.meetingMinutes || 1);
    const plan = tool.plan({ slots, requests, locked: Object.fromEntries(locks), duration });
    const bySlot = new Map(plan.assignments.map(a => [a.slot, a]));
    const byId = new Map(plan.assignments.map(a => [a.id, a.slot]));
    const before = new Map(r.tables[0].rows.map(([slot, , id]) => [id, slot]));
    const changes = [];
    for (const { id } of all) {
      const previous = before.get(id) ?? "未決定";
      const next = cancelled.has(id) ? "辞退" : byId.get(id) ?? "未決定";
      if (previous !== next) changes.push([id, previous, next]);
    }
    const schedule = slots.map(slot => {
      const booking = bySlot.get(slot.id);
      const end = v.meetingMinutes ? "〜" + clock(minutes(slot.time) + duration) : "";
      return [slot.id, slot.date, slot.time + end, booking?.id ?? "空き",
        booking ? `第${booking.rank}希望` : "—", booking ? (booking.locked ? "固定" : "自動") : "—"];
    });
    const demand = slots.map(({ id }) => {
      const interested = requests.filter(q => q.choices.includes(id));
      return [id, interested.length, interested.filter(q => q.choices[0] === id).length,
        interested.filter(q => q.choices.length === 1).length];
    });
    const tables = [table("面談予定表", ["枠ID", "日付", "時間", "申込ID", "希望順位", "状態"], schedule)];
    if (changes.length) tables.push(table("固定・辞退を反映した変更点", ["申込ID", "反映前", "反映後"], changes));
    if (plan.waiting.length) tables.push(table("希望の再確認", ["申込ID", "調整が必要な理由"],
      plan.waiting.map(w => [w.id, w.reason])));
    tables.push(table("枠ごとの希望状況", ["枠ID", "希望者数", "第1希望", "この枠のみ"], demand));
    bars(r, "枠ごとの希望者数", demand.map(([id, total]) => [id, total]), "人");
    if (v.meetingMinutes) {
      r.events = slots.filter(s => bySlot.has(s.id)).map(s => ({
        date: s.date, start: s.time, duration, title: "三者面談", description: "面談時間 " + duration + "分",
      }));
    }
    tasks(r, [
      ...plan.waiting.map(w => `${w.id} に別の希望日時を確認する`),
      ...plan.assignments.map(a => `${a.id} に ${a.slot} の日程を連絡する`),
    ]);
    const first = plan.assignments.filter(x => x.rank === 1).length;
    return { ...r, tables,
      metrics: [["決定", plan.assignments.length + " 人"], ["第1希望", first + " 人"], ["未決定", plan.waiting.length + " 人"]],
      note: "辞退者を除き、固定枠を守りながら人数を最大化し、次に希望順位の合計を最小化します。同点のときは入力順で変わります。" +
        (v.meetingMinutes ? "同じ部屋で実施する前提で時間の重複を確認しました。" : "所要時間が未指定のため、枠の重なりは別途確認してください。"),
    };
  }

  function timetable(v, r) {
    const count = Number(v.count);
    const classes = new Map();
    records(v.classes, "授業の詳細", count, (parts, at) => {
      if (parts.length < 3 || parts.length > 4) throw new Error(at + "は「時限 科目 教室 任意の授業時間」で入力してください。");
      const [period, subject, room, duration] = parts;
      if (subject.length > 30 || room.length > 20) throw new Error(at + "の科目は30文字、教室は20文字以内です。");
      unique(classes, int(period, at + "の時限", 1, count), {
        subject, room, duration: int(duration ?? v.duration, at + "の授業時間", 1, 300),
      }, "時限");
    });
    let start = minutes(v.start);
    let total = 0;
    const entries = [];
    const rows = r.tables[0].rows.map(([period, , , rest], i) => {
      const item = classes.get(i + 1) ?? { subject: "授業", room: "—", duration: Number(v.duration) };
      const end = start + item.duration;
      if (end > 1440) throw new Error("授業の終了が翌日になります。授業時間を短くしてください。");
      const row = [period, item.subject, item.room, clock(start), clock(end), rest];
      entries.push({ start: clock(start), duration: item.duration, title: period + " " + item.subject, description: "教室 " + item.room });
      start = end + (rest === "—" ? 0 : parseInt(rest, 10));
      total += item.duration;
      return row;
    });
    r.metrics[0][1] = clock(start);
    r.metrics[1][1] = total + " 分";
    r.tables = [table("授業と教室", ["時限", "科目", "教室", "開始", "終了", "次の休憩"], rows)];
    if ((v.weeks || v.daysOff) && !v.firstDate) throw new Error("繰り返しや休講日を指定する場合は初回日を入力してください。");
    if (v.firstDate) {
      const first = day(v.firstDate);
      const dates = Array.from({ length: Number(v.weeks || 1) }, (_, i) => iso(first + i * 7));
      const skip = new Set(words(v.daysOff));
      for (const date of skip) if (!dates.includes(date)) throw new Error(`休講日「${date}」は開講予定日にありません。`);
      const active = dates.filter(d => !skip.has(d));
      if (!active.length) throw new Error("すべての授業日が休講です。");
      r.tables.push(table("開講カレンダー", ["日付", "授業数", "授業時間（分）"],
        dates.map(d => [d, skip.has(d) ? "休講" : count, skip.has(d) ? 0 : total])));
      r.events = active.flatMap(date => entries.map(item => ({ ...item, date })));
      tasks(r, active.map(d => `${d} の教材と教室を準備する（${count}コマ）`));
    } else tasks(r, rows.map(([period, subject, room]) => `${period} ${subject} の教材・教室を確認する（${room}）`));
    return r;
  }

  function fees(v, r) {
    const period = Number(v.months);
    const changeMonth = int(v.changeMonth || "1", "改定開始月", 1, period);
    const add = Array(period).fill(0);
    const explanations = Array.from({ length: period }, () => []);
    records(v.surcharges, "一時費用", 120, (parts, at) => {
      if (parts.length !== 3) throw new Error(at + "は「月数 費目 金額」の順に入力してください。");
      const index = int(parts[0], at + "の月数", 1, period) - 1;
      if (parts[1].length > 30) throw new Error(at + "の費目は30文字以内です。");
      const amount = int(parts[2], at + "の金額", -100000000, 100000000);
      add[index] += amount;
      explanations[index].push(`${parts[1]} ${delta(amount)}円`);
    });
    let before = 0;
    let after = 0;
    records(v.fees, "明細", 100, ([, quantity, oldPrice, newPrice]) => {
      before += Number(quantity) * Number(oldPrice);
      after += Number(quantity) * Number(newPrice);
    });
    let total = 0;
    const alerts = [];
    const monthly = add.map((value, i) => {
      const charge = (i + 1 < changeMonth ? before : after) + value;
      if (charge < 0) throw new Error(`${i + 1}か月目の値引き額が請求額を上回ります。`);
      const over = v.budget ? Math.max(0, charge - Number(v.budget)) : null;
      if (over) alerts.push(`${i + 1}か月目の予算超過 ${over}円分を見直す`);
      total += charge;
      return [i + 1, charge, charge - before, total, over ?? "未設定", explanations[i].join("、") || "—"];
    });
    r.title = "月額と支払計画の比較";
    const diff = total - before * period;
    const comparison = diff
      ? `改定前の月額を続ける場合より${Math.abs(diff).toLocaleString("ja-JP")}円${diff > 0 ? "多く" : "少なく"}なります。`
      : "改定前の月額を続ける場合と同額です。";
    if (changeMonth !== 1 || v.surcharges) {
      r.text = `${period}か月の支払見込みは${total.toLocaleString("ja-JP")}円です。${comparison}` +
        "\n\n参考　全期間を同じ月額で比較した場合\n" + r.text;
    }
    r.tables.push(table("月別の支払見込み（円）", ["経過月", "支払額", "旧月額との差", "累計", "予算超過", "一時費用"], monthly));
    r.note = "上の月額は通常料金です。指定月から新料金を適用し、支払計画にだけ一時費用と値引きを加えています。税は別途計算しません。";
    bars(r, "月別の支払額", monthly.map(([n, amount]) => [n + "か月目", amount]), "円");
    tasks(r, alerts);
    return r;
  }

  function lessonReport(v, r) {
    const checks = ["学習内容と記載した事実を確認する"];
    const events = [];
    const lines = r.text.split("\n\n");
    const closing = lines.pop();
    // 授業中の様子が段落に分かれていても、得点はその末尾、次回の予定の前に置く。
    const afterProgress = 1 + v.progress.split("\n\n").length;
    const displayDate = d => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
    if (v.lessonDate) lines[0] = lines[0].replace("本日の", displayDate(v.lessonDate) + "の");
    if (v.quiz) {
      const parts = words(v.quiz);
      if (parts.length < 2 || parts.length > 3) throw new Error("小テストは「今回の得点 満点 任意の前回得点」の順に入力してください。");
      const full = int(parts[1], "満点", 1, 10000);
      const score = int(parts[0], "今回の得点", 0, full);
      let text = `今回の小テストは${full}点満点で${score}点でした。`;
      if (parts[2]) {
        const diff = score - int(parts[2], "前回の得点", 0, full);
        text += diff ? `前回より${Math.abs(diff)}点${diff > 0 ? "上がりました" : "下がりました"}。` : "前回と同じ得点でした。";
      }
      lines.splice(afterProgress, 0, text);
      if (score < full) checks.push("小テストの誤答を確認して次回の解き直しを準備する");
    }
    if (v.due) {
      if (!v.homework) throw new Error("提出期限を指定する場合は宿題を入力してください。");
      if (v.lessonDate && v.due < v.lessonDate) throw new Error("提出期限は授業日以降に指定してください。");
      lines.push("宿題は" + displayDate(v.due) + "までにご提出ください。");
      checks.push(v.due + " に宿題の提出を確認する");
      events.push({ date: v.due, title: "宿題の提出確認", description: "提出状況を確認する" });
    }
    if (v.nextClass) {
      const parts = words(v.nextClass);
      if (parts.length !== 3) throw new Error("次回授業は「日付 開始時刻 所要時間（分）」の順に入力してください。");
      const [date, start, length] = parts;
      day(date, "次回授業日");
      const from = time(start, "次回の開始時刻");
      const duration = int(length, "次回の所要時間", 1, 1440 - from);
      if (v.lessonDate && date <= v.lessonDate) throw new Error("次回授業日は授業日より後の日付を入力してください。");
      const announcement = `次回の授業は${displayDate(date)}の${clock(from)}〜${clock(from + duration)}です。`;
      lines.splice(afterProgress + Number(Boolean(v.quiz)), v.next ? 1 : 0,
        announcement + (v.next ? `${v.next}を予定しています。` : ""));
      events.push({ date, start: clock(from), duration, title: "次回授業", description: "授業準備を確認する" });
    }
    r.text = [...lines, closing].join("\n\n");
    checks.push("宛先を確認してから送信する");
    r.tasks = checks;
    if (events.length) r.events = events;
    return r;
  }

  // その設問の正誤と「その設問を除く正解数」のピアソン相関を求める。
  function discrimination(answers, index, totalHits) {
    const n = answers.length;
    let sum = 0, squares = 0, correctSum = 0;
    for (const a of answers) {
      const hit = a.matches[index];
      const other = a.score - Number(hit);
      sum += other;
      squares += other * other;
      if (hit) correctSum += other;
    }
    const denominator = Math.sqrt(totalHits * (n - totalHits) * (n * squares - sum * sum));
    return denominator ? (n * correctSum - totalHits * sum) / denominator : null;
  }

  function questionAnalysis(v, r) {
    const rows = r.tables[0].rows;
    const answers = records(v.responses, "解答", 200, ([id, ...items]) => {
      const matches = items.map((x, i) => x === rows[i][1]);
      return { id, items, matches, score: matches.filter(Boolean).length };
    });
    const threshold = Number(v.targetRate || 70);
    const previous = words(v.priorRates).map((rate, i) => int(rate, `問${i + 1}の前回正答率`, 0, 100));
    if (previous.length && previous.length !== rows.length) throw new Error("前回正答率の数を設問数にそろえてください。");
    const review = [];
    const details = rows.map(([name, , count, percent], i) => {
      const exact = 100 * count / answers.length;
      const correlation = discrimination(answers, i, count);
      const action = [];
      if (correlation !== null && correlation < 0) action.push("正答と出題条件を再確認");
      if (exact < threshold) action.push("解き方を復習");
      if (action.length) review.push(name + " " + action.join("・"));
      return [name, percent, previous[i] === undefined ? "—" : delta(Number((exact - previous[i]).toFixed(1))),
        correlation === null ? "算出不可" : correlation.toFixed(3), action.join("・") || "—"];
    });
    r.tables.push(table("前回との比較と設問の検討", ["設問", "正答率", "前回差（ポイント）", "他問との相関", "確認事項"], details));
    if (v.reviewId) {
      const person = answers.find(a => a.id === v.reviewId);
      if (!person) throw new Error("解き直す受験IDが見つかりません。");
      const mistakes = rows.flatMap(([name, correct, , rate], i) =>
        person.matches[i] ? [] : [[name, person.items[i] === "-" ? "無回答" : person.items[i], correct, rate]]);
      if (mistakes.length) r.tables.push(table(`${person.id} の解き直し`, ["設問", "本人の解答", "正答", "全体正答率"], mistakes));
      r.text = `${person.id} は${rows.length}問中${person.score}問正解です。`;
      review.push(...mistakes.map(([name]) => `${person.id} と${name}を解き直す`));
    }
    tasks(r, review);
    bars(r, "設問別の正答率", rows.map(([name, , , rate]) => [name, parseFloat(rate)]), "%");
    addNote(r, `正答率${threshold}%未満を復習対象とします。他問との相関は各問の正誤と残りの正解数の相関係数です。どちらかが一定なら算出できません。少人数では目安としてください。`);
    return r;
  }

  function shifts(v, r) {
    const gap = Number(v.gap);
    const rooms = [...new Set(words(v.spareRooms))];
    if (rooms.length > 30 || rooms.some(room => !/^[A-Za-z0-9][\w-]{0,19}$/.test(room))) {
      throw new Error("代替ブースは英数字で始まる20文字以内のIDを30件まで指定してください。");
    }
    const start = v.open ? time(v.open, "開始可能時刻") : 0;
    const end = v.close ? time(v.close, "終了上限") : 1440;
    if (end <= start) throw new Error("終了上限は開始可能時刻より後にしてください。");
    const rows = r.tables.at(-1).rows.map(([line, date, hours, teacher, room]) => {
      const [from, to] = hours.split("〜").map(minutes);
      const base = day(date) * 1440;
      return { line, date, teacher, room, base, from: base + from, to: base + to, duration: to - from };
    });
    const affected = new Set();
    if (r.tables.length === 2) {
      for (const [a, b] of r.tables[0].rows) { affected.add(a); affected.add(b); }
    }
    if (!affected.size) {
      r.events = rows.map(s => ({
        date: s.date, start: clock(s.from - s.base), duration: s.duration,
        title: "授業 " + s.teacher, description: s.room === "-" ? "ブースなし" : "ブース " + s.room,
      }));
      r.tasks = [...new Set(rows.map(s => s.teacher))].map(id => `${id} に確定シフトを共有する`);
      return r;
    }
    const fixes = rows.filter(s => affected.has(s.line)).map(s => {
      const others = rows.filter(o => o !== s);
      const shares = (o, room) => o.teacher === s.teacher || (room !== "-" && o.room === room);
      const fits = (from, room) => others.every(o =>
        !shares(o, room) || from >= o.to + gap || from + s.duration + gap <= o.from);
      const alternatives = s.room === "-" ? [] : rooms.filter(room => room !== s.room && fits(s.from, room));
      // 元の時刻から最も近い有効な位置は、開閉時刻または他の授業との境界にある。
      const candidates = [s.base + start, s.base + end - s.duration];
      for (const o of others) if (shares(o, s.room)) candidates.push(o.to + gap, o.from - gap - s.duration);
      const nearest = candidates.filter(x => x >= s.base + start && x + s.duration <= s.base + end)
        .sort((x, y) => Math.abs(x - s.from) - Math.abs(y - s.from) || x - y).find(x => fits(x, s.room));
      return [s.line, s.date, alternatives.join("、") || "—",
        nearest === undefined ? "候補なし" : clock(nearest - s.base) + "〜" + clock(nearest - s.base + s.duration)];
    });
    r.tables.push(table("1行だけ変更する場合の候補", ["入力行", "日付", "同時刻の別ブース", "同じブースで最寄りの時間"], fixes));
    r.tasks = fixes.map(([n, date]) => `${date} の${n}行目の調整を確認する`);
    addNote(r, "各候補はほかの行を固定して計算しています。変更のたびに再確認してください。重複や準備時間不足がなくなると予定を出力できます。");
    return r;
  }

  function attendance(v, r) {
    const goal = Number(v.attendGoal || 80);
    const remaining = Number(v.remaining || 0);
    const warning = Number(v.streak || 2);
    const marks = records(v.roster, "出席簿", 200, ([, ...statuses]) => statuses.filter(x => x !== "-"));
    const follow = [];
    const rows = r.tables[0].rows.map(([id, total, present, late], i) => {
      const current = present + (v.late === "present" ? late : 0);
      const final = total + remaining;
      const needed = Math.max(0, Math.ceil(goal * final / 100) - current);
      let consecutive = 0;
      for (const mark of marks[i].slice().reverse()) {
        if (!["欠", "欠席", "×"].includes(mark)) break;
        consecutive++;
      }
      const reasons = [];
      if (consecutive >= warning) reasons.push(`直近${consecutive}回を連続欠席`);
      if (needed > remaining) reasons.push("全出席でも目標未達");
      else if (total && 100 * current < goal * total) reasons.push(`残り${remaining}回中${needed}回の出席が必要`);
      if (reasons.length) follow.push(`${id} の予定を確認する（${reasons.join("・")}）`);
      return [id, consecutive, final ? needed : "—", final && needed <= remaining ? remaining - needed : "—",
        final ? (100 * (current + remaining) / final).toFixed(1) + "%" : "対象外", reasons.join("・") || "—"];
    });
    r.tables.push(table(`残り${remaining}回で出席率${goal}%を目指す場合`,
      ["生徒ID", "直近連続欠席", "必要出席数", "欠席可能数", "最高出席率", "確認事項"], rows));
    tasks(r, follow);
    const sessions = r.tables[1].rows.filter(row => row[1] > 0);
    bars(r, "授業ごとの出席率", sessions.map(row => [row[0], parseFloat(row[5])]), "%");
    addNote(r, "全員が残りの授業の対象と仮定しています。連続欠席は対象外の回を飛ばし、遅刻は欠席に含めず数えます。");
    return r;
  }

  function workHours(v, r) {
    const [totals, lines] = r.tables;
    if (v.staffId) {
      totals.rows = totals.rows.filter(row => row[0] === v.staffId);
      if (!totals.rows.length) throw new Error("集計したい講師IDが見つかりません。");
      lines.rows = lines.rows.filter(row => row[1] === v.staffId);
      r.metrics = [["講師ID", v.staffId], ["勤務記録", lines.rows.length + " 件"], ["実働合計", totals.rows[0][4]]];
    }
    const weekly = new Map();
    const limit = Number(v.weekLimit || 0);
    const rest = Number(v.restMinutes || 0);
    const previous = new Map();
    const short = [];
    const attention = new Set();
    r.events = lines.rows.map(([date, id, hours, pause, actual]) => {
      const d = day(date);
      const monday = iso(d - ((d + 3) % 7 + 7) % 7);
      const key = id + " " + monday;
      if (!weekly.has(key)) weekly.set(key, { id, monday, minutes: 0, count: 0 });
      const week = weekly.get(key);
      week.minutes += actual;
      week.count++;
      const start = hours.slice(0, 5);
      const begin = d * 1440 + minutes(start);
      if (previous.has(id)) {
        const between = begin - previous.get(id);
        if (between < rest) {
          attention.add(id);
          short.push([id, date, start, between, rest - between]);
        }
      }
      previous.set(id, begin + pause + actual);
      return { date, start, duration: pause + actual, title: "勤務 " + id, description: `休憩${pause}分・実働${actual}分` };
    });
    const weeks = [...weekly.values()].map(w => {
      if (limit && w.minutes > limit) attention.add(w.id);
      return [w.id, w.monday, w.count, w.minutes, limit ? Math.max(0, w.minutes - limit) : "未指定"];
    });
    r.tables.push(table("月曜始まりの勤務集計", ["講師ID", "週の初日", "勤務件数", "実働（分）", "目安の超過（分）"], weeks));
    if (short.length) r.tables.push(table("次の勤務までの間隔不足", ["講師ID", "次回日", "開始", "間隔（分）", "不足（分）"], short));
    else if (rest) addNote(r, "指定した間隔を下回る勤務はありません。");
    tasks(r, [...attention].map(id => `${id} の勤務時間と次の勤務までの間隔を見直す`));
    bars(r, "週ごとの実働時間", weeks.map(([id, monday, , n]) => [id + " " + monday, n]), "分");
    addNote(r, "日をまたぐ勤務は開始日の週にまとめます。週の目安と勤務間隔は入力した確認基準で、法令や給与の判定は行いません。");
    return r;
  }

  function makeup(v, r) {
    const duration = Number(v.duration);
    const step = Number(v.interval || 15);
    const margin = Number(v.margin || 0);
    const busy = new Map();
    records(v.unavailable, "除外時間", 300, (parts, at) => {
      if (parts.length !== 3) throw new Error(at + "は「日付 開始 終了」で入力してください。");
      const [date, from, to] = parts;
      day(date, at);
      const start = time(from, at), end = time(to, at, true);
      if (end <= start) throw new Error(at + "の終了は開始より後にしてください。");
      if (!busy.has(date)) busy.set(date, []);
      busy.get(date).push([start, end]);
    });
    const options = [];
    const preferred = v.preferred ? time(v.preferred, "希望開始時刻") : 0;
    for (const [date, , earliest, latest] of r.tables[0]?.rows ?? []) {
      // 除外時間で共通区間を分割してから、前後の準備時間を確保する。
      let pieces = [[minutes(earliest), minutes(latest) + duration]];
      for (const [from, to] of busy.get(date) ?? []) {
        pieces = pieces.flatMap(([a, b]) => b <= from || to <= a ? [[a, b]] :
          [[a, Math.min(from, b)], [Math.max(to, a), b]].filter(([x, y]) => x < y));
      }
      for (const [a, b] of pieces) {
        const start = Math.ceil((a + margin) / step) * step;
        const end = Math.floor((b - duration - margin) / step) * step;
        if (start > end) continue;
        const nearest = Math.max(start, Math.min(end, Math.round(preferred / step) * step));
        options.push({ date, start, end, nearest });
      }
    }
    options.sort((a, b) => (v.preferred ? Math.abs(a.nearest - preferred) - Math.abs(b.nearest - preferred) : 0)
      || a.date.localeCompare(b.date) || a.start - b.start);
    r.metrics[2] = ["条件に合う日", new Set(options.map(o => o.date)).size + " 日"];
    if (options.length) {
      r.tables.unshift(table("条件に合う開始候補", ["日付", "推奨開始", "最も早い開始", "最も遅い開始", "候補数"],
        options.map(o => [o.date, clock(o.nearest), clock(o.start), clock(o.end), 1 + (o.end - o.start) / step])));
      r.text = `最初の候補は${options[0].date}の${clock(options[0].nearest)}〜${clock(options[0].nearest + duration)}です。`;
    } else r.title = "追加条件を満たす開始候補はありません";
    if (v.booking) {
      const parts = words(v.booking);
      if (parts.length !== 2) throw new Error("確定日時を「日付 開始時刻」で入力してください。");
      const [date, start] = parts;
      const begin = time(start, "確定時刻");
      if (!options.some(o => o.date === date && begin >= o.start && begin <= o.end && begin % step === 0)) {
        throw new Error("指定した日時は候補にありません。確定日時を空にして再検索してください。");
      }
      r.events = [{ date, start: clock(begin), duration, title: "振替授業", description: "所要時間 " + duration + "分" }];
      r.text = `確定日時　${date} ${clock(begin)}〜${clock(begin + duration)}`;
      r.tasks = ["既存の授業予定を更新する", "振替日時を講師と生徒に連絡する"];
    }
    addNote(r, `追加条件では午前0時から${step}分刻みで、前後各${margin}分を確保します。元の共通時間には除外時間や準備時間を反映していません。`);
    return r;
  }

  function scores(v, r) {
    const distribution = r.tables[0];
    const ranked = r.tables[1];
    const current = new Map(ranked.rows.map(row => [row[1], row[2]]));
    const prior = new Map();
    records(v.priorScores, "前回得点", 500, (parts, at) => {
      if (parts.length !== 2 || !current.has(parts[0])) throw new Error(at + "は「今回の受験ID 得点」の順に入力してください。");
      unique(prior, parts[0], int(parts[1], at + "の得点", 0, Number(v.maximum)), "前回のID");
    });
    if (v.focusId) {
      if (!current.has(v.focusId)) throw new Error("対象の受験IDが見つかりません。");
      ranked.rows = ranked.rows.filter(row => row[1] === v.focusId);
      ranked.title = "指定した受験者の結果";
    }
    const goal = v.goalScore ? int(v.goalScore, "目標点", 0, Number(v.maximum)) : null;
    const priority = [];
    const trends = ranked.rows.map(([, id, score]) => {
      const diff = prior.has(id) ? score - prior.get(id) : null;
      const missing = goal === null ? null : Math.max(0, goal - score);
      let advice = "—";
      if (missing) advice = `目標まであと${missing}点`;
      else if (goal !== null) advice = "目標達成";
      if (diff < 0 || missing) priority.push(`${id} の失点を分析する（${diff < 0 ? "前回比" + diff + "点" : advice}）`);
      return [id, prior.get(id) ?? "—", score, diff === null ? "—" : delta(diff), advice];
    });
    if (prior.size || goal !== null) r.tables.push(table("前回からの変化と目標", ["受験ID", "前回", "今回", "増減", "目標との差"], trends));
    if (goal !== null) {
      const reached = [...current.values()].filter(n => n >= goal).length;
      r.text = `全体で${goal}点以上は${current.size}人中${reached}人（${(100 * reached / current.size).toFixed(1)}%）です。`;
    }
    if (v.focusId) addNote(r, "得点分布・平均・順位・偏差値は全受験者を対象とし、個票の表示だけを絞り込んでいます。");
    if (prior.size) addNote(r, "前回と今回で満点が同じ試験として比較します。");
    bars(r, "得点帯の人数", distribution.rows.map(([label, n]) => [label, n]), "人");
    tasks(r, priority);
    return r;
  }

  function seats(v, r, tool, random) {
    const width = Number(v.columnCount);
    const height = Number(v.rowCount);
    const original = r.tables[0];
    const flat = original.rows.flatMap(row => row.slice(1));
    const ids = words(v.students);
    const front = new Set(words(v.front));
    const fixed = new Map();
    const neighbours = new Map(ids.map(id => [id, new Set()]));
    const spots = new Set();
    records(v.fixedSeats, "固定席", ids.length, (parts, at) => {
      const [id, location] = parts;
      const match = /^(\d+)-(\d+)$/.exec(location);
      if (parts.length !== 2 || !match || !neighbours.has(id)) throw new Error(at + "は「生徒ID 列番号-席番号」で入力してください。");
      const row = int(match[1], "列番号", 1, height);
      const pos = (row - 1) * width + int(match[2], "席番号", 1, width) - 1;
      if (front.has(id) && row !== 1) throw new Error(`${id} は最前列を希望しています。`);
      if (flat[pos] === "指定空席" || spots.has(pos)) throw new Error(at + "の席は指定空席または他の固定席です。");
      unique(fixed, id, pos, "固定席の生徒");
      spots.add(pos);
    });
    records(v.apart, "隣接を避けるペア", 300, (parts, at) => {
      const [a, b] = parts;
      if (parts.length !== 2 || !neighbours.has(a) || !neighbours.has(b) || a === b) {
        throw new Error(at + "に異なる生徒IDを2つ指定してください。");
      }
      if (neighbours.get(a).has(b)) throw new Error(at + "のペアが重複しています。");
      neighbours.get(a).add(b);
      neighbours.get(b).add(a);
    });
    const assigned = new Map(fixed);
    if (fixed.size || v.apart) {
      const adjacent = (a, b) => Math.abs(Math.floor(a / width) - Math.floor(b / width)) + Math.abs(a % width - b % width) === 1;
      function blocked(id, pos) {
        for (const other of neighbours.get(id)) {
          if (assigned.has(other) && adjacent(pos, assigned.get(other))) return true;
        }
        return false;
      }
      for (const [id, pos] of fixed) if (blocked(id, pos)) throw new Error("固定席が隣接を避けるペアの条件と矛盾しています。");
      const open = flat.map((_, i) => i).filter(i => flat[i] !== "指定空席" && !spots.has(i));
      for (let i = open.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [open[i], open[j]] = [open[j], open[i]];
      }
      const pending = ids.filter(id => !fixed.has(id));
      if (pending.filter(id => front.has(id)).length > open.filter(p => p < width).length) {
        throw new Error("固定席を除くと最前列の希望者が入りません。");
      }
      // 最前列の希望、次に制約の多い生徒を優先し、行き詰まった箇所だけ戻って配置し直す。
      pending.sort((a, b) => Number(front.has(b)) - Number(front.has(a)) || neighbours.get(b).size - neighbours.get(a).size);
      let checks = 0;
      function place(i) {
        if (i === pending.length) return true;
        const id = pending[i];
        for (const p of open) {
          if (++checks > 250000) throw new Error("探索の上限に達しました。再抽選するか、制約を減らしてください。");
          if (spots.has(p) || (front.has(id) && p >= width) || blocked(id, p)) continue;
          spots.add(p);
          assigned.set(id, p);
          if (place(i + 1)) return true;
          assigned.delete(id);
          spots.delete(p);
        }
        return false;
      }
      if (!place(0)) throw new Error("すべての条件を満たす配置はありません。固定席や隣接条件を見直してください。");
      for (let i = 0; i < flat.length; i++) if (flat[i] !== "指定空席") flat[i] = "空き";
      for (const [id, pos] of assigned) flat[pos] = id;
      original.rows = original.rows.map(([row], i) => [row, ...flat.slice(i * width, (i + 1) * width)]);
    } else {
      flat.forEach((id, i) => { if (neighbours.has(id)) assigned.set(id, i); });
    }
    const byStudent = ids.map(id => {
      const p = assigned.get(id);
      return [id, Math.floor(p / width) + 1, p % width + 1];
    });
    r.tables.push(table("生徒IDから座席を探す", ["生徒ID", "前から", "左から"], byStudent));
    r.tables.push(table("教卓から見た座席表（上が教室の後ろ）",
      ["前から", ...original.headers.slice(1).reverse()],
      [...original.rows].reverse().map(([label, ...row]) => [label, ...row.reverse()])));
    addNote(r, "隣接を避ける対象は前後左右の4席です。制約の詳細は座席表に印字しません。");
    return r;
  }

  function course(v, r, tool) {
    const duration = Number(v.duration);
    const start = v.classStart ? time(v.classStart, "授業の開始時刻") : 540;
    const pause = Number(v.breakMinutes || 0);
    if (pause && !v.classStart) throw new Error("授業間の休憩を指定する場合は開始時刻を入力してください。");
    const base = day(v.start);
    const weekdays = "日月火水木金土";
    const chosen = new Set((v.weekdays || weekdays).replace(/[\s、,，]/g, ""));
    if (!chosen.size || [...chosen].some(c => !weekdays.includes(c))) throw new Error("曜日は「月水金」のように指定してください。");
    const weeks = r.tables[0].rows;
    const closed = new Set(words(v.closures));
    for (const date of closed) {
      const index = day(date) - base;
      if (index < 0 || index >= weeks.length * 7) throw new Error(`休講日「${date}」は講習の期間外です。`);
    }
    const limit = Number(v.dailyLimit || 100);
    const dates = weeks.map((_, i) => {
      const items = [];
      for (let j = 0; j < 7; j++) {
        const n = base + i * 7 + j;
        const date = iso(n);
        if (!closed.has(date) && chosen.has(weekdays[new Date(n * dayMs).getUTCDay()])) items.push(date);
      }
      return items;
    });
    const cap = weeks.map((row, i) => Math.min(row[1], dates[i].length * limit));
    const allocation = weeks.map(() => []);
    r = tool.distribute({ ...v, capacities: cap.join(" ") },
      (i, name, lesson) => allocation[i].push(name + " 第" + lesson + "回"));
    const schedule = [];
    const events = [];
    const reminders = [];
    dates.forEach((available, i) => {
      let index = 0;
      available.forEach((date, j) => {
        const count = Math.ceil((allocation[i].length - index) / (available.length - j));
        if (!count) return;
        const topics = allocation[i].slice(index, index + count);
        index += count;
        const end = start + duration * count + pause * (count - 1);
        if (v.classStart && end > 1440) throw new Error(`${date}の終了が翌日になります。1日上限を減らすか開始時刻を調整してください。`);
        schedule.push([date, count, v.classStart ? clock(start) + "〜" + clock(end) : "時刻未定", topics.join("、")]);
        reminders.push(`${date} の${count}コマを実施し、進捗を記録する`);
        if (v.classStart) topics.forEach((title, k) => events.push({
          date, title, start: clock(start + k * (duration + pause)), duration, description: `講習 第${i + 1}週`,
        }));
      });
    });
    if (schedule.length) r.tables.push(table("日別の科目と進み方", ["日付", "コマ数", "授業時間帯", "実施順"], schedule));
    const reduced = weeks.flatMap((row, i) => cap[i] < row[1] ? [[i + 1, row[1], cap[i], row[1] - cap[i]]] : []);
    if (reduced.length) r.tables.push(table("曜日・休講日・上限による枠の減少", ["週", "当初上限", "利用可能", "減少"], reduced));
    for (const [name, , , , gap] of r.tables[1].rows) if (gap) reminders.push(`${name} の不足${gap}コマを追加調整する`);
    if (events.length) r.events = events;
    tasks(r, reminders);
    addNote(r, "指定された曜日と休講日をもとに週ごとの上限を再計算し、開講日に均等に配分します。祝日は休講日に指定してください。");
    return r;
  }

  function extension(summary, fields, example, calculate) {
    return { summary, fields, example,
      refine(values, result, tool, random = Math.random) {
        for (const f of fields) {
          const input = values[f.key];
          if (input === undefined || input === "") continue;
          if (typeof input !== "string" || input.length > (f.maxLength ?? 10000) ||
              /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(input) || (f.type !== "textarea" && /[\r\n]/.test(input))) {
            throw new Error(`${f.label}の形式と文字数を確認してください。`);
          }
          if (f.type === "number") int(input, f.label, f.min, f.max);
          if (f.type === "date") day(input, f.label);
          if (f.type === "time") time(input, f.label);
        }
        return calculate(values, result, tool, random);
      },
    };
  }

  const extensions = {
    "meeting-planner": extension("辞退・固定を反映して再調整し、変更点と希望の集中を確認します。", [
      number("meetingMinutes", "面談時間（分）", 1, 1440, "時間を入れると重複を確認し、決定枠の予定を出力できます。"),
      list("locks", "固定する申込と枠", "例　A01 S1。希望枠の中から1人1枠を指定します。"),
      field("withdrawn", "辞退した申込ID", "空白で区切ります。固定した申込は先に固定を解除してください。"),
    ], { meetingMinutes: "30", locks: "A01 S1", withdrawn: "A04" }, meetings),

    "lesson-timetable": extension("時限ごとに授業時間と教室を変え、休講日を除く週ごとの予定を作ります。", [
      list("classes", "時限別の科目と教室", "例　2 英語 R2 60。末尾の授業時間（分）を省くと通常の長さです。"),
      dateField("firstDate", "初回日", "指定すると授業予定をカレンダーに出力できます。"),
      number("weeks", "初回からの週数", 1, 52, "空欄なら1回。初回と同じ曜日に繰り返します。"),
      field("daysOff", "休講日", "例　2027-04-19。開講予定日から選び、空白で区切ります。"),
    ], { classes: "1 数学 R1\n2 英語 R2 60\n3 国語 R1\n4 理科 R3\n5 演習 R1",
      firstDate: "2027-04-05", weeks: "4", daysOff: "2027-04-19" }, timetable),

    "fee-comparison": extension("改定月・一時費用・値引きを織り込み、月別の支払額と予算超過を確認します。", [
      number("changeMonth", "改定開始（何か月目から）", 1, 120, "空欄なら1か月目から新料金を適用します。"),
      list("surcharges", "一時費用と値引き", "例　2 教材費 1200。月数、費目、金額（円）を1行ずつ。値引きは負の整数です。"),
      number("budget", "月の予算（円）", 0, 1000000000),
    ], { changeMonth: "4", surcharges: "1 春期教材 1400\n4 割引 -500", budget: "12000" }, fees),

    "lesson-report": extension("小テストの変化と提出期限を文面に反映し、次回の授業と宿題確認を予定に入れます。", [
      dateField("lessonDate", "授業日", "空欄のときは「本日」と表記します。"),
      field("quiz", "小テストの得点", "例　8 10 6。今回の得点、満点、前回の得点（省略可）の順です。"),
      dateField("due", "宿題の提出期限"),
      field("nextClass", "次回授業の日時", "例　2027-02-08 16:00 80。日付、開始時刻、授業時間（分）の順です。"),
    ], { lessonDate: "2027-02-01", quiz: "8 10 6", due: "2027-02-07", nextClass: "2027-02-08 16:00 80" }, lessonReport),

    "question-analysis": extension("前回からの変化と他問との相関を検討し、個別の解き直しリストを作ります。", [
      number("targetRate", "復習の目安となる正答率（%）", 0, 100, "空欄なら70%未満を復習対象にします。"),
      field("priorRates", "設問ごとの前回正答率（%）", "比較できる設問の正答率を問1から順に整数で入力します。例　60 80 40"),
      field("reviewId", "解き直しを追加する受験ID", "全体の集計に、このIDの誤答と正答を追加します。"),
    ], { targetRate: "70", priorRates: "70 60 55 40 95", reviewId: "A01" }, questionAnalysis),

    "shift-check": extension("ほかの授業と重ならない代替ブースや時間帯を探し、調整後のシフトを出力します。", [
      field("spareRooms", "代替ブースID", "例　R1 R2 R3。空き時間を確認するブースを空白で区切ります。"),
      timeField("open", "移動先の開始下限", "空欄なら午前0時から。"),
      timeField("close", "移動先の終了上限", "空欄なら24時まで。"),
    ], { spareRooms: "R1 R2 R3", open: "14:00", close: "21:30" }, shifts),

    attendance: extension("目標出席率に必要な回数を計算し、連続欠席や目標未達の人を抽出します。", [
      number("attendGoal", "目標出席率（%）", 1, 100, "空欄なら80%。"),
      number("remaining", "残り授業数", 0, 365, "空欄なら残り0回として現在の達成状況を表示します。"),
      number("streak", "連絡を検討する連続欠席回数", 1, 120, "空欄なら直近2回以上。"),
    ], { attendGoal: "80", remaining: "3", streak: "2" }, attendance),

    "work-hours": extension("講師別の予定を抽出し、週ごとの実働と次の勤務までの間隔を確認します。", [
      field("staffId", "絞り込む講師ID", "空欄なら全員。予定の出力にも含める対象を選べます。"),
      number("weekLimit", "週の実働時間の目安（分）", 1, 10080, "月曜から日曜を1週として超過分を表示します。"),
      number("restMinutes", "確保したい勤務間隔（分）", 1, 10080, "同一講師の退勤から次の出勤までの間隔を比べます。"),
    ], { staffId: "", weekLimit: "540", restMinutes: "1260" }, workHours),

    "makeup-slots": extension("予約済みの時間を除き、希望時刻に近い候補を絞って1件を予定に登録できます。", [
      list("unavailable", "予約済み・使用不可の時間", "例　2027-01-08 18:30 19:00。日付、開始、終了を1行ずつ。"),
      number("interval", "開始時刻の刻み（分）", 1, 120, "空欄なら15分単位。"),
      number("margin", "授業の前後に確保する時間（分）", 0, 240, "授業の前と後にそれぞれ同じ時間を確保します。"),
      timeField("preferred", "希望開始時刻"),
      field("booking", "確定日時", "候補を確認後に「2027-01-08 17:15」のように入力します。1件のみ出力します。"),
    ], { unavailable: "2027-01-08 18:45 19:00", interval: "5", margin: "5", preferred: "17:15", booking: "2027-01-08 17:15" }, makeup),

    "score-distribution": extension("前回の模試との得点差、目標までの差を確認し、受験者別に結果を抽出します。", [
      list("priorScores", "同じ満点の前回模試", "例　A01 68。今回の受験IDと前回の得点を1人1行で入力します。"),
      number("goalScore", "今回の目標点", 0, 1000),
      field("focusId", "個票を表示する受験ID", "空欄なら全員。個票でも全体の得点分布を表示します。"),
    ], { priorScores: "A01 68\nA02 87\nA03 48\nA04 70", goalScore: "75", focusId: "" }, scores),

    "seat-planner": extension("固定席と隣接を避けるペアを考慮して配席し、教卓からの座席表とID別一覧を作ります。", [
      list("fixedSeats", "固定する座席", "例　A01 1-2。生徒IDと、前からの列番号・左からの席番号を1行ずつ。"),
      list("apart", "隣接を避けるペア", "例　A02 A03。前後左右の配置を避ける生徒IDを1組1行で指定します。"),
    ], { fixedSeats: "A01 1-2\nA03 3-1", apart: "A02 A03\nA01 A07" }, seats),

    "course-plan": extension("開講曜日・休講日・1日の上限から日別に講習を割り当て、科目ごとの授業予定を作ります。", [
      field("weekdays", "講習を実施する曜日", "例　月水金。空欄なら全曜日です。"),
      field("closures", "休講日", "日付を空白で区切ります。例　2027-07-21"),
      number("dailyLimit", "1日の上限（コマ）", 1, 100, "空欄なら週の上限内で均等に配分します。"),
      timeField("classStart", "各日の授業開始", "指定すると授業ごとのカレンダーを出力できます。"),
      number("breakMinutes", "同日の授業間の休憩（分）", 0, 240),
    ], { weekdays: "月水金", closures: "2027-07-21", dailyLimit: "2", classStart: "09:00", breakMinutes: "10" }, course),
  };

  if (typeof module !== "undefined" && module.exports) module.exports = extensions;
  else window.manabi.classroomWorkshop = extensions;
})();
