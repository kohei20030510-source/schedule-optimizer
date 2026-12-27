(function () {
  "use strict";

  // 数式の上付き文字などを通常の数字へ変換しないように、全角のASCII文字だけをそろえる。
  function narrow(value) {
    return value.replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
      .replace(/　/g, " ");
  }

  function integer(raw, name, min, max) {
    const digits = narrow(String(raw ?? ""));
    const value = Number(digits);
    if (!/^\d+$/.test(digits) || value < min || value > max) {
      throw new Error(`${name}は${min}〜${max}の整数で入力してください。`);
    }
    return value;
  }

  function lines(raw, name, limit, parse) {
    const rows = (raw ?? "").trim().split(/\r?\n/);
    if (!rows[0] || rows.length > limit) {
      throw new Error(`${name}は1〜${limit}行で入力してください。`);
    }
    return rows.map((line, index) => {
      const location = `${name}の${index + 1}行目`;
      const text = narrow(line.trim());
      const parts = /[,、\t]/.test(text)
        ? text.split(/[,、\t]/).map((part) => part.trim())
        : text.split(/ +/);
      if (parts.includes("")) {
        throw new Error(`${location}に空欄があります。区切りと改行を確認してください。`);
      }
      return parse(parts, location, index);
    });
  }

  function code(value, name) {
    if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(value)) {
      throw new Error(`${name}は英数字で始め、英数字と「-」「_」を使って20文字以内で入力してください。`);
    }
  }

  function uniqueCode(id, name, seen) {
    code(id, name);
    if (seen.has(id)) throw new Error(`${name}「${id}」が重複しています。`);
    seen.add(id);
  }

  function dateMinutes(value, location) {
    const date = typeof value === "string" ? new Date(`${value}T00:00:00Z`) : null;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000") ||
        !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new Error(`${location}の日付は年4桁・月日各2桁で、実在する日を入力してください（例 2027-02-01）。`);
    }
    return date.getTime() / 60000;
  }

  function minutes(raw, name, allowMidnight = false) {
    if (allowMidnight && raw === "24:00") return 1440;
    if (typeof raw !== "string" || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(raw)) {
      throw new Error(`${name}を24時間表記で入力してください（例 16:30）。`);
    }
    const [hour, minute] = raw.split(":").map(Number);
    return hour * 60 + minute;
  }

  function clock(total) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }

  // ハンガリー法。申込ごとに1列ずつ、合計コストが最小になるように選ぶ。
  // 0列目を探索の起点とし、割り当て済みの列を経由して空き列までの経路を探す。
  function assignColumns(cost) {
    const rowCount = cost.length;
    const columnCount = cost[0].length;
    const rowPrice = Array(rowCount + 1).fill(0);
    const columnPrice = Array(columnCount + 1).fill(0);
    const owner = Array(columnCount + 1).fill(0);
    const previous = Array(columnCount + 1).fill(0);

    for (let row = 1; row <= rowCount; row++) {
      const distance = Array(columnCount + 1).fill(Infinity);
      const visited = Array(columnCount + 1).fill(false);
      owner[0] = row;
      let column = 0;
      do {
        visited[column] = true;
        const current = owner[column];
        let next = 0;
        for (let c = 1; c <= columnCount; c++) {
          if (visited[c]) continue;
          const reduced = cost[current - 1][c - 1] - rowPrice[current] - columnPrice[c];
          if (reduced < distance[c]) {
            distance[c] = reduced;
            previous[c] = column;
          }
          if (distance[c] < distance[next]) next = c;
        }

        const delta = distance[next];
        for (let c = 0; c <= columnCount; c++) {
          if (visited[c]) {
            rowPrice[owner[c]] += delta;
            columnPrice[c] -= delta;
          } else {
            distance[c] -= delta;
          }
        }
        column = next;
      } while (owner[column]);

      // 経路上の割り当てを一つずつずらし、今回の申込を組み込む。
      while (column !== 0) {
        owner[column] = owner[previous[column]];
        column = previous[column];
      }
    }
    return owner.slice(1).map((row) => row - 1);
  }

  const meetingLimit = 120;

  function slotStart(id, date, time, at, slotIds) {
    uniqueCode(id, `${at}の枠ID`, slotIds);
    dateMinutes(date, at);
    return minutes(time, at + "の開始時刻");
  }

  function rankedRequest(id, choices, at, applicants, slotIds) {
    uniqueCode(id, `${at}の申込ID`, applicants);
    if (!Array.isArray(choices) || !choices.length) throw new Error(`${at}に希望する枠IDを1つ以上入力してください。`);
    const ranks = new Map();
    for (const slot of choices) {
      if (typeof slot !== "string") throw new Error(`${at}の希望枠IDを文字列で入力してください。`);
      if (!slotIds.has(slot)) throw new Error(`${at}の「${slot}」は面談枠にありません。`);
      if (ranks.has(slot)) throw new Error(`${at}で同じ枠を複数回希望しています。`);
      ranks.set(slot, ranks.size + 1);
    }
    return { id, ranks };
  }

  function fixedBookings(locked, requests, slotIds) {
    if (Object.prototype.toString.call(locked) !== "[object Object]") {
      throw new Error("固定枠は申込IDと枠IDの組で指定してください。");
    }
    const applicants = new Map(requests.map(r => [r.id, r]));
    const fixed = new Map();
    for (const [id, slot] of Object.entries(locked)) {
      code(id, "固定する申込ID");
      code(slot, `申込「${id}」の固定枠ID`);
      const request = applicants.get(id);
      if (!request) throw new Error(`固定する申込「${id}」が見つかりません。`);
      if (!slotIds.has(slot)) throw new Error(`固定枠「${slot}」が見つかりません。`);
      if (!request.ranks.has(slot)) throw new Error(`申込「${id}」の希望にない枠「${slot}」は固定できません。`);
      if (fixed.has(slot)) throw new Error(`枠「${slot}」の固定が申込「${fixed.get(slot).id}」と「${id}」で重複しています。`);
      fixed.set(slot, request);
    }
    return fixed;
  }

  function waitingReason(ranks, fixed) {
    const ids = [...ranks.keys()];
    const lockedCount = ids.filter(id => fixed.has(id)).length;
    const label = ids.length <= 3 ? `希望枠（${ids.join("、")}）` : `希望した${ids.length}枠`;
    if (lockedCount === ids.length) return `${label}はすべて他の申込で固定されています。`;
    if (lockedCount) return `${label}のうち${lockedCount}枠は固定済みで、残りも他の申込に割り当てられました。`;
    return `${label}はすべて他の申込に割り当てられました。`;
  }

  // 固定した申込と枠を除いて最適化する。順位は固定前の希望リストを基準にする。
  function matchMeetings(slots, requests, fixed = new Map()) {
    const booked = new Map(fixed);
    const owners = new Set(fixed.values());
    const pending = requests.filter(request => !owners.has(request));
    const available = slots.filter(slot => !fixed.has(slot.id));

    if (pending.length && available.length) {
      // 未決定1件のコストを全員の順位合計より高くし、まず人数を最大化する。
      // 全員分の未決定列を用意するため、それよりも高い希望外の枠は選ばれない。
      const unassigned = pending.length * slots.length + 1;
      const cost = pending.map(({ ranks }) => [
        ...available.map(({ id }) => ranks.get(id) ?? unassigned + 1),
        ...Array(pending.length).fill(unassigned),
      ]);
      const assigned = assignColumns(cost);
      available.forEach(({ id }, index) => {
        const request = pending[assigned[index]];
        if (request) {
          booked.set(id, request);
          owners.add(request);
        }
      });
    }

    const assignments = [];
    const free = [];
    for (const { id: slot } of slots) {
      const request = booked.get(slot);
      if (request) {
        assignments.push({ id: request.id, slot, rank: request.ranks.get(slot), locked: fixed.has(slot) });
      } else {
        free.push(slot);
      }
    }
    const waiting = requests.filter(r => !owners.has(r)).map(({ id, ranks }) => ({
      id, reason: waitingReason(ranks, fixed),
    }));
    return { assignments, waiting, free };
  }

  // 面談管理画面では、同じ部屋・同じ日の枠だけを時刻順に比較する。
  // 連続した枠は許可し、別室の並行開催も許可する。入力配列の順序は変更しない。
  function planSchedule(data) {
    const { slots, requests, locked = {}, duration } = data ?? {};
    if (!Array.isArray(slots) || !slots.length || slots.length > meetingLimit) {
      throw new Error(`面談枠を1〜${meetingLimit}件で指定してください。`);
    }
    if (!Array.isArray(requests) || !requests.length || requests.length > meetingLimit) {
      throw new Error(`申込を1〜${meetingLimit}件で指定してください。`);
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
      throw new Error("面談時間は1〜1440分の整数で指定してください。");
    }
    const slotIds = new Set();
    const rooms = new Map();
    for (const [index, item] of slots.entries()) {
      const { id, date, time, room } = item ?? {};
      const at = `面談枠の${index + 1}件目`;
      const start = slotStart(id, date, time, at, slotIds);
      code(room, `${at}の部屋ID`);
      if (start + duration > 1440) throw new Error(`枠「${id}」は終了が翌日になります。24時までに終了するよう調整してください。`);
      const key = `${date} ${room}`;
      if (!rooms.has(key)) rooms.set(key, []);
      rooms.get(key).push({ id, start });
    }
    for (const [room, group] of rooms) {
      group.sort((a, b) => a.start - b.start);
      for (let i = 1; i < group.length; i++) {
        const before = group[i - 1];
        const next = group[i];
        if (next.start < before.start + duration) {
          throw new Error(`${room} の枠「${before.id}」と「${next.id}」の時間が重複しています。`);
        }
      }
    }

    const applicants = new Set();
    const ranked = Array.from(requests, (item, i) =>
      rankedRequest(item?.id, item?.choices, `申込の${i + 1}件目`, applicants, slotIds));
    return matchMeetings(slots, ranked, fixedBookings(locked, ranked, slotIds));
  }

  function planMeetings(values) {
    const slotIds = new Set();
    const startTimes = new Set();
    const slots = lines(values.slots, "面談枠", meetingLimit, (parts, at) => {
      if (parts.length !== 3) throw new Error(`${at}は「枠ID 日付 開始時刻」の順に入力してください。`);
      const [id, day, start] = parts;
      const when = `${day} ${clock(slotStart(id, day, start, at, slotIds))}`;
      if (startTimes.has(when)) throw new Error(`${at}の開始日時が重複しています。`);
      startTimes.add(when);
      return { id, when };
    });
    const applicants = new Set();
    const requests = lines(values.requests, "希望枠", meetingLimit, ([id, ...choices], at) =>
      rankedRequest(id, choices, at, applicants, slotIds));
    const { assignments, waiting } = matchMeetings(slots, requests);
    const bySlot = new Map(assignments.map(a => [a.slot, a]));
    const rows = slots.map(({ id, when }) => {
      const assignment = bySlot.get(id);
      if (!assignment) return [id, when, "空き", "—"];
      return [id, when, assignment.id, `第${assignment.rank}希望`];
    });
    const tables = [{ title: "面談予定表", headers: ["枠ID", "開始日時", "申込ID", "希望順位"], rows }];
    if (waiting.length) {
      const waitingIds = new Set(waiting.map(r => r.id));
      tables.push({
        title: "再調整が必要な申込",
        headers: ["申込ID", "希望枠（希望順）"],
        rows: requests.filter(({ id }) => waitingIds.has(id)).map(({ id, ranks }) => [id, [...ranks.keys()].join(" → ")]),
      });
    }
    return {
      title: "面談の割り当て案",
      metrics: [
        ["決定", `${assignments.length} 人`],
        ["第1希望", `${assignments.filter(a => a.rank === 1).length} 人`],
        ["未決定", `${waiting.length} 人`],
      ],
      tables,
      note: "希望枠に入れる人数を最大にし、その中で希望順位の合計が最も小さい案です。同点の場合は入力順で結果が変わることがあります。面談の所要時間は別途確認してください。",
    };
  }

  function makeTimetable({ start, count, duration, gap, exceptions }) {
    let time = minutes(start, "開始時刻");
    const periods = integer(count, "授業数", 1, 30);
    const length = integer(duration, "授業時間", 1, 300);
    const rest = integer(gap, "通常の休憩", 0, 120);
    const special = new Map();
    if (exceptions?.trim()) {
      if (periods === 1) throw new Error("授業が1コマの場合は休憩の変更を空欄にしてください。");
      lines(exceptions, "休憩の変更", periods - 1, (parts, at) => {
        if (parts.length !== 2) throw new Error(`${at}は「時限 休憩時間」の順に入力してください。`);
        const period = integer(parts[0], `${at}の時限`, 1, periods - 1);
        if (special.has(period)) throw new Error(`${at}の時限が重複しています。`);
        special.set(period, integer(parts[1], `${at}の休憩時間`, 0, 240));
      });
    }
    let breakTotal = 0;
    const rows = [];
    for (let i = 1; i <= periods; i++) {
      const end = time + length;
      if (end > 1440) throw new Error("終了時刻が翌日になります。24時までに終わるよう調整してください。");
      const pause = i === periods ? 0 : special.get(i) ?? rest;
      rows.push([`第${i}限`, clock(time), clock(end), i === periods ? "—" : `${pause} 分`]);
      breakTotal += pause;
      time = end + pause;
    }
    return {
      title: "授業スケジュール",
      metrics: [["終了時刻", clock(time)], ["授業時間", `${periods * length} 分`], ["休憩時間", `${breakTotal} 分`]],
      tables: [{ title: "時間割", headers: ["時限", "開始", "終了", "授業後の休憩"], rows }],
    };
  }

  function yen(value) {
    return value.toLocaleString("ja-JP") + " 円";
  }

  function change(value) {
    return (value > 0 ? "+" : "") + yen(value);
  }

  function feeRate(before, delta) {
    if (!before) return "改定前が0円のため、増減率は算出できません。";
    if (!delta) return "月額に変更はありません。";
    if (Math.abs(delta) * 10000 < before) {
      return `${delta > 0 ? "増加率" : "減少率"}は0.01%未満です。`;
    }
    const rate = (delta / before).toLocaleString("ja-JP", {
      style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    return `増減率は${rate}です。`;
  }

  function compareFees({ fees, months }) {
    const period = integer(months, "比較する月数", 1, 120);
    let before = 0;
    let after = 0;
    const rows = lines(fees, "料金明細", 100, (parts, at) => {
      if (parts.length !== 4) throw new Error(`${at}は「費目 数量 改定前の単価 改定後の単価」の順に入力してください。金額に桁区切りは不要です。`);
      const [item, amount, oldPrice, newPrice] = parts;
      if (item.length > 40) throw new Error(`${at}の費目は40文字以内にしてください。`);
      const quantity = integer(amount, `${at}の数量`, 1, 1000);
      const oldTotal = quantity * integer(oldPrice, `${at}の改定前の単価`, 0, 10000000);
      const newTotal = quantity * integer(newPrice, `${at}の改定後の単価`, 0, 10000000);
      before += oldTotal;
      after += newTotal;
      return [item, quantity, yen(oldTotal), yen(newTotal), change(newTotal - oldTotal)];
    });
    const delta = after - before;
    const rate = feeRate(before, delta);
    return {
      title: "月額の比較",
      metrics: [["改定前", yen(before)], ["改定後", yen(after)], ["差額", change(delta)]],
      text: `${rate}\n${period}か月の合計は改定前が${yen(before * period)}、改定後が${yen(after * period)}です（差額 ${change(delta * period)}）。`,
      tables: [{ title: "月額の内訳", headers: ["費目", "数量", "改定前", "改定後", "差額"], rows }],
      note: "各月の数量と単価は一定とし、入力した金額をそのまま使います。税や割引の自動計算はありません。",
    };
  }

  function writeReport({ subject, topic, progress, next, homework }) {
    const sections = [
      ["教科", subject, 30, true], ["学習内容", topic, 120, true],
      ["授業中の様子", progress, 600, true], ["次回の予定", next, 120], ["宿題", homework, 240],
    ];
    for (const [name, value, limit, required] of sections) {
      if (required && !value?.trim()) throw new Error(`${name}を入力してください。`);
      if (value?.length > limit) throw new Error(`${name}は${limit}文字以内で入力してください。`);
    }
    const body = /[。！？!?]$/.test(progress) ? progress : progress + "。";
    const paragraphs = [
      `いつもお世話になっております。\n本日の${subject}の授業では、${topic}に取り組みました。`,
      body,
    ];
    if (next) paragraphs.push(`次回は、${next}を予定しています。`);
    if (homework) paragraphs.push(`今回の宿題\n${homework}`);
    paragraphs.push("引き続きよろしくお願いいたします。");
    return { text: paragraphs.join("\n\n") };
  }

  function analyzeQuestions({ key, responses }) {
    const [correct] = lines(key, "正答", 1, (parts) => parts);
    if (correct.length > 100 || correct.includes("-") || correct.some((answer) => answer.length > 20)) {
      throw new Error("正答は100問まで、各20文字以内で入力してください。「-」は無回答専用です。");
    }
    const ids = new Set();
    const stats = correct.map(() => ({ hits: 0, blanks: 0, errors: new Map() }));
    lines(responses, "解答", 200, ([id, ...answers], at) => {
      uniqueCode(id, `${at}の受験ID`, ids);
      if (answers.length !== correct.length) throw new Error(`${at}は受験IDに続けて${correct.length}問分の解答を入力してください。無回答には「-」を使います。`);
      answers.forEach((answer, index) => {
        if (answer.length > 20) throw new Error(`${at}の問${index + 1}の解答は20文字以内にしてください。`);
        const stat = stats[index];
        if (answer === correct[index]) stat.hits++;
        else if (answer === "-") stat.blanks++;
        else stat.errors.set(answer, (stat.errors.get(answer) ?? 0) + 1);
      });
    });
    const rows = stats.map(({ hits, blanks, errors }, index) => {
      const max = Math.max(0, ...errors.values());
      const common = [...errors].filter(([, count]) => count === max).map(([answer]) => answer);
      return [
        `問${index + 1}`, correct[index], hits, `${(100 * hits / ids.size).toFixed(1)}%`, blanks,
        max ? `${common.join("・")}（${common.length > 1 ? "各" : ""}${max}人）` : "—",
      ];
    });
    const total = stats.reduce((sum, stat) => sum + stat.hits, 0);
    return {
      title: "テストの結果",
      metrics: [
        ["受験者", `${ids.size} 人`],
        ["平均正答数", `${(total / ids.size).toFixed(2)} 問`],
        ["全体の正答率", `${(100 * total / (ids.size * correct.length)).toFixed(1)}%`],
      ],
      tables: [{ title: "設問ごとの集計", headers: ["設問", "正答", "正解者数", "正答率", "無回答数", "最多の誤答"], rows }],
      note: "正答率の分母には無回答も含めます。全角英数字などは半角にそろえ、大文字と小文字は区別します。",
    };
  }

  function checkShifts({ shifts, gap }) {
    const buffer = integer(gap, "準備時間", 0, 120);
    const schedule = lines(shifts, "シフト", 60, (parts, at, index) => {
      if (parts.length !== 5) throw new Error(`${at}は「日付 開始 終了 講師ID ブースID」の順に入力してください。`);
      const [day, from, to, teacher, room] = parts;
      const date = dateMinutes(day, at);
      const start = minutes(from, `${at}の開始時刻`);
      const end = minutes(to, `${at}の終了時刻`, true);
      if (end <= start) throw new Error(`${at}の終了時刻は同じ日の開始時刻より後にしてください。`);
      code(teacher, `${at}の講師ID`);
      if (room !== "-") code(room, `${at}のブースID`);
      return { day, teacher, room, start: date + start, end: date + end, line: index + 1, time: `${clock(start)}〜${clock(end)}` };
    }).sort((a, b) => a.start - b.start);

    const conflicts = [];
    let overlaps = 0;
    for (let i = 0; i < schedule.length; i++) {
      const first = schedule[i];
      for (let j = i + 1; j < schedule.length; j++) {
        const second = schedule[j];
        if (second.start >= first.end + buffer) break;
        const shared = [];
        if (first.teacher === second.teacher) shared.push(`講師 ${first.teacher}`);
        if (first.room !== "-" && first.room === second.room) shared.push(`ブース ${first.room}`);
        if (!shared.length) continue;
        const overlap = Math.min(first.end, second.end) - second.start;
        const issue = overlap > 0 ? `${overlap} 分重複` : `準備時間が${buffer + overlap} 分不足`;
        if (overlap > 0) overlaps++;
        conflicts.push([first.line, second.line, shared.join("・"), issue]);
      }
    }
    const tables = [];
    if (conflicts.length) {
      tables.push({ title: "調整が必要な組み合わせ", headers: ["入力行 A", "入力行 B", "共通の担当・場所", "確認事項"], rows: conflicts });
    }
    tables.push({
      title: "シフト一覧（開始順）",
      headers: ["入力行", "日付", "時間", "講師", "ブース"],
      rows: schedule.map((item) => [item.line, item.day, item.time, item.teacher, item.room]),
    });
    return {
      title: conflicts.length ? "シフトの調整が必要です" : "重複や準備時間の不足はありません",
      metrics: [["シフト数", `${schedule.length} 件`], ["時間の重複", `${overlaps} 組`], ["準備時間の不足", `${conflicts.length - overlaps} 組`]],
      tables,
      note: "講師かブースが同じシフトを比較します。時間が重複した組は、準備時間の不足に重ねて数えません。",
    };
  }

  const tools = [
    {
      id: "meeting-planner",
      title: "面談枠の自動割り当て",
      description: "三者面談の希望を集めて、参加できる人数が最大になる日程を組みます。",
      keywords: "保護者 面接 予約 希望調査 スケジュール 調整",
      action: "面談枠を割り当てる",
      fields: [
        {
          key: "slots", label: "面談枠", type: "textarea", rows: 4,
          hint: "1行に「枠ID 日付 開始時刻」を空白区切りで入力します。重ならない時間帯を1枠1組、最大120枠で指定します。",
          placeholder: "S1 2027-02-01 16:00",
        },
        {
          key: "requests", label: "申込IDと希望枠", type: "textarea", rows: 5, maxLength: 305000,
          hint: "氏名を使わず、申込IDの後に枠IDを希望順に並べます。IDには英数字を使います。1行1人、最大120人です。",
          placeholder: "A01 S1 S2",
        },
      ],
      example: {
        slots: "S1 2027-02-01 16:00\nS2 2027-02-01 16:30\nS3 2027-02-02 16:00\nS4 2027-02-02 16:30",
        requests: "A01 S1 S2\nA02 S1\nA03 S3 S4\nA04 S3",
      },
      run: planMeetings,
      plan: planSchedule,
    },
    {
      id: "lesson-timetable",
      title: "授業の時間割作成",
      description: "授業と休憩の長さから、昼休みなどを含めた1日の時間割を作ります。",
      keywords: "講習 コマ割り 開始時刻 終了時刻 休み時間",
      action: "時間割を作る",
      fields: [
        { key: "start", label: "開始時刻", type: "time", initial: "09:00" },
        { key: "count", label: "授業数（コマ）", type: "number", min: 1, max: 30, step: 1, initial: "4" },
        { key: "duration", label: "1コマの授業時間（分）", type: "number", min: 1, max: 300, step: 1, initial: "80" },
        { key: "gap", label: "通常の休憩（分）", type: "number", min: 0, max: 120, step: 1, initial: "10" },
        {
          key: "exceptions", label: "休憩の変更", type: "textarea", rows: 2, optional: true,
          hint: "第2限の後だけ45分休む場合は「2 45」と入力します。変更ごとに改行してください。",
          placeholder: "2 45",
        },
      ],
      example: { start: "09:00", count: "5", duration: "80", gap: "10", exceptions: "2 45" },
      run: makeTimetable,
    },
    {
      id: "fee-comparison",
      title: "料金改定の比較",
      description: "授業料や教材費の単価をもとに、月額と指定期間の差額を計算します。",
      keywords: "月謝 費用 値上げ 月額 受講料 試算",
      action: "料金を比較する",
      fields: [
        {
          key: "fees", label: "月ごとの料金明細", type: "textarea", rows: 4,
          hint: "「費目 月の数量 改定前の単価（円） 改定後の単価（円）」を空白区切りで1行ずつ入力します。金額は桁区切りなしの整数です。",
          placeholder: "個別指導 4 2500 2700",
        },
        { key: "months", label: "比較する月数", type: "number", min: 1, max: 120, step: 1, initial: "12" },
      ],
      example: { fees: "個別指導 4 2500 2700\n教材費 1 500 500\n設備費 1 300 200", months: "12" },
      run: compareFees,
    },
    {
      id: "lesson-report",
      title: "保護者向け授業報告",
      description: "学習内容や授業中の様子を、保護者向けの報告文にまとめます。",
      keywords: "塾 連絡 メール 指導報告 作文 宿題 例文",
      action: "報告文を作る",
      fields: [
        { key: "subject", label: "教科", type: "text", maxLength: 30, placeholder: "数学" },
        { key: "topic", label: "学習内容", type: "text", maxLength: 120, placeholder: "一次関数のグラフの読み取り" },
        {
          key: "progress", label: "授業中の様子", type: "textarea", rows: 4, maxLength: 600,
          hint: "氏名を入れず、保護者に伝えたいことを「です・ます」調で入力してください。",
        },
        { key: "next", label: "次回の予定", type: "text", maxLength: 120, optional: true, placeholder: "一次関数の文章題の演習" },
        { key: "homework", label: "宿題", type: "textarea", rows: 2, maxLength: 240, optional: true },
      ],
      example: {
        subject: "数学", topic: "一次関数のグラフの読み取り",
        progress: "最初は傾きと切片を取り違える場面がありました。縦軸との交点を先に確認するようにしたところ、最後の2問は自力で正しく解けました。",
        next: "一次関数の文章題の演習", homework: "復習プリントの問1〜4を、途中式も含めて解いてきてください。",
      },
      run: writeReport,
    },
    {
      id: "question-analysis",
      title: "設問別の正答率",
      description: "小テストの解答から、正答率やよくある誤答を集計します。",
      keywords: "採点 成績 理解度 正解率 分析 復習",
      action: "解答を集計する",
      fields: [
        { key: "key", label: "正答", type: "text", hint: "1問ずつ空白で区切ってください。最大100問です。", placeholder: "A C B D A" },
        {
          key: "responses", label: "受験IDと解答", type: "textarea", rows: 5, maxLength: 425000,
          hint: "匿名の英数字IDに続け、解答を空白で区切ります。無回答は半角の「-」で表します。1行1人、最大200人です。",
          placeholder: "A01 A C - B A",
        },
      ],
      example: { key: "A C B D A", responses: "A01 A C - B A\nA02 A B B B A\nA03 B C B D A\nA04 A C A B A" },
      run: analyzeQuestions,
    },
    {
      id: "shift-check",
      title: "シフトの重複チェック",
      description: "講師やブースの予定の重複と、準備時間の不足を検出します。",
      keywords: "講師 勤務 ブッキング 予約 授業 時間割 空き",
      action: "シフトを確認する",
      fields: [
        {
          key: "shifts", label: "シフト", type: "textarea", rows: 5,
          hint: "「日付 開始 終了 講師ID ブースID」を空白区切りで1行ずつ入力します。IDは匿名の英数字で、ブースなしは「-」です。最大60件です。",
          placeholder: "2027-02-01 16:00 17:20 T01 R1",
        },
        { key: "gap", label: "必要な準備時間（分）", type: "number", min: 0, max: 120, step: 1, initial: "0" },
      ],
      example: {
        shifts: "2027-02-01 16:00 17:20 T01 R1\n2027-02-01 16:30 17:50 T01 R2\n2027-02-01 17:25 18:45 T02 R1\n2027-02-02 16:00 17:20 T02 R1",
        gap: "10",
      },
      run: checkShifts,
    },
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.classroom = tools;
})();
