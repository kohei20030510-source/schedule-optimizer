(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { num, area, input, select, table, rows, time, clock, day, iso, value, round } =
    node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const dash = "―";
  const total = xs => xs.reduce((a, b) => a + b, 0);
  const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const integer = (s, label, min, max) => value(s, label, min, max, true);
  const count = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { step: 1, initial: String(initial), hint });
  const setting = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { initial: String(initial), hint });
  const amount = yen => Math.round(yen).toLocaleString("ja-JP") + "円";

  function register(spec, evaluate) {
    const controls = [...spec.fields, ...spec.advanced];
    function run(data) {
      const fields = {};
      for (const f of controls) {
        let raw = data[f.key];
        if (raw == null || raw === "") {
          if (!f.optional && !spec.advanced.includes(f)) throw new Error(f.label + "を入力してください。");
          raw = f.initial ?? f.options?.[0][0] ?? "";
        }
        if (f.type === "number") fields[f.key] = value(raw, f.label, f.min, f.max, f.step === 1);
        else {
          if (typeof raw !== "string" || raw.length > (f.maxLength ?? 10000)) throw new Error(f.label + "の長さが上限を超えています。");
          if (f.options && !f.options.some(option => option[0] === raw)) throw new Error(f.label + "の設定が不正です。");
          fields[f.key] = raw;
        }
      }
      return evaluate(fields);
    }
    tools.push({ ...spec, run });
  }

  function read(raw, label, columns, cap, convert) {
    return rows(raw, label, cap).map((s, i) => {
      const parts = s.split(s.includes("\t") ? "\t" : /[,，]/).map(x => x.trim());
      const where = label + "の" + (i + 1) + "行目";
      if (parts.length !== columns || parts.includes("")) {
        throw new Error(where + "はカンマまたはタブで区切って" + columns + "列にしてください。");
      }
      return convert(parts, where, i);
    });
  }

  function code(s, loc) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/.test(s)) {
      throw new Error(loc + "のIDは英数字で始まる半角英数字・ハイフン・下線の16文字以内です。");
    }
    return s;
  }

  function unique(xs, label) {
    if (new Set(xs).size !== xs.length) throw new Error(label + "が重複しています。");
    return xs;
  }

  function indexById(list, label) {
    const result = new Map(list.map(item => [item.id, item]));
    if (list.length !== result.size) throw new Error(label + "のIDが重複しています。");
    return result;
  }

  function lookup(map, id, loc) {
    if (!map.has(id)) throw new Error(loc + "の「" + id + "」は登録されていません。");
    return map.get(id);
  }

  function words(raw, label) {
    return unique(raw.split(/[\/／]/).map(s => {
      const word = s.trim();
      if (!word || word.length > 20) throw new Error(label + "の各項目を1〜20文字で入力してください。");
      return word;
    }), label);
  }

  // 1授業の候補は（枠・講師・部屋）の組。重複時間は30ビットで管理し、同一時刻の別IDも排除する。
  function scheduleCost(priority, changed, edits, rank) {
    // 最大50授業 × 3要素 × 希望30枠。下位の合計が上位1単位に達しない重みを使う。
    return priority === "keep" ? changed * 300000 + edits * 1600 + rank :
      rank * 10000 + changed * 160 + edits;
  }
  function parseSchedule(v) {
    const slots = read(v.slots, "開講枠", 4, 30, ([id, date, a, b], loc, i) => {
      day(date, loc);
      const start = time(a, loc), end = time(b, loc, true);
      if (end <= start) throw new Error(loc + "は同日中の開始・終了を指定してください。");
      return { id: code(id, loc), date, start, end, bit: 1 << i, collision: 0 };
    });
    const slotBy = indexById(slots, "開講枠");
    for (const s of slots) {
      for (const t of slots) {
        if (s.date === t.date && s.start < t.end && t.start < s.end) s.collision |= t.bit;
      }
    }
    const availability = (s, loc) => s === "*" ? slots : s === "-" ? [] : words(s, loc).map(k => lookup(slotBy, k, loc));
    const teachers = read(v.staff, "講師", 4, 30, ([id, subjects, free, max], loc) => ({
      id: code(id, loc), subjects: words(subjects, loc), free: availability(free, loc),
      max: integer(max, loc + "の担当上限", 1, 30), load: 0, busy: 0,
    }));
    const rooms = read(v.rooms, "教室", 3, 20, ([id, size, free], loc) => ({
      id: code(id, loc), size: integer(size, loc + "の定員", 1, 60), free: availability(free, loc), busy: 0,
    }));
    const teacherBy = indexById(teachers, "講師"), roomBy = indexById(rooms, "教室");
    const people = new Map();
    const lessons = read(v.lessons, "授業", 4, 50, ([id, subject, students, preferences], loc) => {
      if (subject.length > 20 || /[／/]/.test(subject)) throw new Error(loc + "の科目は1つ、20文字以内です。");
      const group = words(students, loc).map(k => {
        code(k, loc);
        if (!people.has(k)) people.set(k, { id: k, busy: 0 });
        return people.get(k);
      });
      if (group.length > 60) throw new Error(loc + "は生徒60人までです。");
      return { id: code(id, loc), subject, group, choices: availability(preferences, loc), candidates: [], locked: false };
    });
    const byId = indexById(lessons, "授業");
    if (v.current) read(v.current, "変更前の配置", 5, 50, ([id, slot, teacher, room, flag], loc) => {
      const lesson = lookup(byId, id, loc);
      if (lesson.original) throw new Error(loc + "の授業IDが重複しています。");
      if (!["固定", "可"].includes(flag)) throw new Error(loc + "の末尾は 固定 または 可 です。");
      lesson.original = { slot: lookup(slotBy, slot, loc), teacher: lookup(teacherBy, teacher, loc), room: lookup(roomBy, room, loc) };
      lesson.locked = flag === "固定";
    });
    if (v.excluded) read(v.excluded, "担当不可", 2, 300, ([student, teacher], loc) => {
      const t = lookup(teacherBy, teacher, loc);
      t.excluded ??= new Set();
      t.excluded.add(lookup(people, student, loc));
    });
    let combinations = 0;
    for (const l of lessons) {
      const suitable = teachers.filter(t => t.subjects.includes(l.subject) && !l.group.some(p => t.excluded?.has(p)));
      const large = rooms.filter(r => r.size >= l.group.length);
      l.reason = !l.choices.length ? "希望枠なし" : !suitable.length ? "科目・担当条件" :
        !large.length ? "教室の定員" : "講師と教室が同じ希望枠に空かない";
      const prev = l.original;
      for (const [rank, slot] of l.choices.entries()) {
        for (const teacher of suitable) {
          if (!teacher.free.includes(slot)) continue;
          for (const room of large) {
            if (!room.free.includes(slot)) continue;
            const edits = prev ? Number(slot !== prev.slot) + Number(teacher !== prev.teacher) + Number(room !== prev.room) : 0;
            if (l.locked && edits) continue;
            const changed = Number(edits !== 0);
            const cost = scheduleCost(v.priority, changed, edits, rank);
            l.candidates.push({ slot, teacher, room, cost, changed, rank });
            if (++combinations > 18000) throw new Error("候補が18,000通りを超えます。日付を分けるか希望枠を絞ってください。");
          }
        }
      }
      l.candidates.sort((a, b) => a.cost - b.cost || a.room.size - b.room.size);
    }
    return { slots, teachers, rooms, lessons };
  }

  function available(l, c) {
    const { slot, teacher, room } = c;
    return teacher.load < teacher.max && !((teacher.busy | room.busy) & slot.collision) &&
      !l.group.some(p => p.busy & slot.collision);
  }

  // 予約は衝突しないことを確認してから行うため、戻すときも同じビットを反転できる。
  function toggle(lesson, c, delta) {
    c.teacher.load += delta;
    c.teacher.busy ^= c.slot.bit;
    c.room.busy ^= c.slot.bit;
    for (const person of lesson.group) person.busy ^= c.slot.bit;
    lesson.chosen = delta > 0 ? c : null;
  }

  function optimize(lessons, v) {
    const pending = lessons.filter(l => !l.locked);
    for (const l of lessons.filter(l => l.locked)) {
      const c = l.candidates[0];
      if (!c || !available(l, c)) throw new Error(l.id + " の固定条件を満たせません。重複・担当上限・空き時間を確認してください。");
      toggle(l, c, 1);
    }
    // 未配置は配置変更1件としても数える。講師等の変更数は予定が残る授業だけを数える。
    function skipCost(l) {
      return l.original ? scheduleCost(v.priority, 1, 0, 0) : 0;
    }
    let visits = 0, limited = false;
    let bestMissing = Infinity, bestCost = Infinity, best;
    function search(left, missing, cost) {
      if (limited || missing > bestMissing || (missing === bestMissing && cost >= bestCost)) return;
      if (!left.length) {
        bestMissing = missing;
        bestCost = cost;
        best = lessons.map(l => l.chosen ?? null);
        return;
      }
      // MRV法で残り候補の少ない授業を先に確定。最低でも必要な未配置数とコストで枝を刈る。
      let least = Infinity, chosen, options, bound = missing, minimum = cost;
      for (const l of left) {
        visits += l.candidates.length + 1;
        if (visits > v.effort * 1000 && best) {
          limited = true;
          return;
        }
        const possible = l.candidates.filter(c => available(l, c));
        if (possible.length < least) {
          least = possible.length;
          chosen = l;
          options = possible;
        }
        if (!possible.length) {
          bound++;
          minimum += skipCost(l);
        } else minimum += possible[0].cost;
      }
      if (bound > bestMissing || (bound === bestMissing && minimum >= bestCost)) return;
      const rest = left.filter(x => x !== chosen);
      for (const c of options) {
        toggle(chosen, c, 1);
        search(rest, missing, cost + c.cost);
        toggle(chosen, c, -1);
        if (limited) return;
      }
      search(rest, missing + 1, cost + skipCost(chosen));
    }
    search(pending, 0, 0);
    for (const [i, c] of best.entries()) {
      if (c && !lessons[i].locked) toggle(lessons[i], c, 1);
    }
    return { limited, missing: bestMissing };
  }

  function timetable(v) {
    const { slots, teachers, rooms, lessons } = parseSchedule(v);
    const { limited, missing } = optimize(lessons, v);
    const names = l => l.group.map(s => s.id).join("/");
    const tuple = c => [c.slot.id, c.teacher.id, c.room.id];
    const original = [], changes = [], unplaced = [], roster = [], events = [];
    let penalties = 0, changed = 0;
    const assigned = [];
    const baseline = [];
    for (const l of lessons) {
      const c = l.chosen, prev = l.original;
      const status = !c ? "未配置" : l.locked ? "固定" : !prev ? "新規" : c.changed ? "変更" : "維持";
      const oldInfo = prev ? tuple(prev).join(" / ") : dash;
      if (prev) original.push([l.id, ...tuple(prev), l.locked ? "固定" : "可"]);
      if (c || prev) baseline.push([l.id, ...tuple(c || prev), l.locked ? "固定" : "可"]);
      if (prev && (!c || c.changed)) changed++;
      if (!prev || !c || c.changed) changes.push([l.id, status, oldInfo, c ? tuple(c).join(" / ") : dash]);
      if (!c) {
        const reason = !l.candidates.length ? l.reason : availableReason(l);
        unplaced.push([l.id, l.subject, names(l), l.candidates.length, reason]);
        continue;
      }
      penalties += c.rank;
      const { slot, teacher, room } = c;
      const start = clock(slot.start), end = clock(slot.end);
      roster.push([l.id, l.subject, names(l), slot.date, start, end, teacher.id, room.id, c.rank + 1, status]);
      events.push({ date: slot.date, start, duration: slot.end - slot.start, title: l.subject + " " + room.id, description: "授業 " + l.id + "、担当 " + teacher.id });
      assigned.push({ id: l.id, subject: l.subject, students: l.group.map(p => p.id), slot: slot.id, teacher: teacher.id, room: room.id, status });
    }
    const blocks = slots.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
      .map(s => ({ id: s.id, date: s.date, time: clock(s.start) + "〜" + clock(s.end) }));
    const tables = [
      table("配置した授業", ["授業", "科目", "生徒", "日付", "開始", "終了", "講師", "教室", "希望順", "状況"], roster),
      table("講師別の担当", ["講師", "担当数", "上限", "授業"], teachers.map(t =>
        [t.id, t.load, t.max, assigned.filter(c => c.teacher === t.id).map(c => c.id).join("・") || dash])),
    ];
    if (unplaced.length) tables.unshift(table("未配置と現案での制約", ["授業", "科目", "生徒", "候補数", "理由"], unplaced));
    if (changes.length) tables.push(table("配置の差分（枠 / 講師 / 教室）", ["授業", "状況", "変更前", "変更後"], changes));
    return {
      title: limited ? "探索上限に達したため暫定案です" : "制約を満たす最適な配置案",
      metrics: [["配置", assigned.length + " / " + lessons.length], ["未配置", missing], ["既存の変更", changed], ["希望順位の超過合計", penalties]],
      exhibit: { assigned, slots: blocks, rooms: rooms.map(r => r.id), original, baseline },
      tables, events,
      note: "固定を守り、未配置を最少にした後、" + (v.priority === "keep" ? "既存の変更件数、変更した要素数、希望順位の超過合計" :
        "希望順位の超過合計、既存の変更件数、変更した要素数") + "の順に少なくします。既存の取消も変更1件です。希望順位の超過は第1希望なら0、第2希望なら1です。ICSに生徒IDは含めません。",
    };
  }

  function availableReason(l) {
    const blocks = new Set();
    for (const c of l.candidates) {
      const mask = c.slot.collision;
      if (c.teacher.load >= c.teacher.max) blocks.add("講師の上限");
      if (c.teacher.busy & mask) blocks.add("講師");
      if (c.room.busy & mask) blocks.add("教室");
      if (l.group.some(p => p.busy & mask)) blocks.add("生徒");
    }
    return blocks.size ? [...blocks].join("・") + "と競合" : "再探索を推奨";
  }

  register({
    id: "timetable-repair", title: "教室・講師・生徒の同時割当と再編",
    description: "確定済みの授業を固定して、時間帯・講師・教室をまとめて再配置し、元の予定との差を確認します。",
    keywords: "時間割 同時最適化 欠勤 休講 代講 制約充足 組合せ 分枝限定", action: "条件を守って組み直す",
    fields: [
      area("slots", "枠ID、日付、開始、終了", "30枠まで。枠が異なっても時間が重なる人や教室の重複は避けます。"),
      area("staff", "講師ID、科目、空き枠、担当上限", "例　T1,数学/英語,A/B,2　全枠は *、不可は - 。上限は期間通算です。"),
      area("rooms", "教室ID、定員、空き枠", "例　R1,8,*　定員は生徒の人数です。"),
      area("lessons", "授業ID、科目、生徒ID、希望枠を順に", "例　L1,数学,S1/S2,B/A　同じ生徒は共通IDで指定します。50件まで。", { rows: 6, maxLength: 65000 }),
    ],
    advanced: [
      area("current", "変更前の配置", "授業ID、枠、講師、教室、固定または可。例　L1,A,T1,R1,固定"),
      area("excluded", "担当できない組み合わせ", "生徒ID、講師IDを1組ずつ入力します。", { maxLength: 12000 }),
      select("priority", "授業数を確保した後の優先条件", [["keep", "既存の配置を守る"], ["rank", "希望順位を優先する"]]),
      count("effort", "候補検査の上限目安（千件）", 10, 5000, 800, "最初の実行可能案を得るまでは続けます。上限到達時は暫定案を表示します。"),
    ],
    example: {
      slots: "A,2027-04-12,16:30,17:50\nB,2027-04-12,18:00,19:20\nC,2027-04-13,16:30,17:50\nD,2027-04-13,18:00,19:20",
      staff: "T1,数学/理科,A/C/D,3\nT2,英語/国語,*,3\nT3,数学/英語,B/C/D,2",
      rooms: "R1,3,*\nR2,2,A/B/C", lessons: "L1,数学,S1/S2,A/C\nL2,英語,S3/S4,A/B/C\nL3,数学,S1,B/C\nL4,理科,S3,C/D\nL5,英語,S1/S2/S5,D/B\nL6,国語,S4,C/B",
      current: "L1,A,T1,R1,固定\nL2,A,T2,R2,可\nL3,B,T1,R1,可\nL6,B,T2,R2,可",
      excluded: "S5,T3", priority: "keep", effort: "800",
    },
  }, timetable);


  // 1次元の離散事後分布。逐次的に正規化し、長い記録でも尤度の積を直接作らない。
  function normalize(xs) {
    const mass = total(xs);
    if (!Number.isFinite(mass) || mass <= 0) throw new Error("推定範囲を超えました。入力の単位や履歴を確認してください。");
    return xs.map(x => x / mass);
  }
  function expectation(p, xs) {
    let result = 0;
    for (let i = 0; i < xs.length; i++) result += p[i] * xs[i];
    return result;
  }
  function quantile(p, xs, ratio) {
    let mass = 0;
    for (let i = 0; i < p.length; i++) {
      mass += p[i];
      if (mass >= ratio) return xs[i];
    }
    return xs.at(-1);
  }
  function update(p, rates, correct) {
    return normalize(p.map((mass, i) => mass * (correct ? rates[i] : 1 - rates[i])));
  }
  function estimate(p, xs) {
    const mean = expectation(p, xs);
    const variance = expectation(p, xs.map(x => (x - mean) ** 2));
    return { mean, sd: Math.sqrt(variance), low: quantile(p, xs, .05), high: quantile(p, xs, .95) };
  }

  function adaptiveQuiz(v) {
    const theta = range(201, i => (i - 100) / 20);
    let posterior = normalize(theta.map(x => Math.exp(-0.5 * ((x - v.initial) / v.spread) ** 2)));
    const bank = read(v.items, "問題", 6, 300, ([id, b, a, prompt, solution, explanation], loc) => {
      code(id, loc);
      const difficulty = value(b, loc + "の難易度", -4, 4);
      const slope = value(a, loc + "の識別力", .2, 3);
      const solutions = solution.split("|").map(x => x.trim());
      if (prompt.length > 350 || explanation.length > 350 || solutions.some(s => !s || s.length > 100)) {
        throw new Error(loc + "は問題と解説を各350文字、各正答を1〜100文字で入力してください。");
      }
      const rates = theta.map(x => 1 / (1 + Math.exp(-slope * (x - difficulty))));
      return { id, difficulty, slope, prompt, solutions, explanation, rates };
    });
    const byId = indexById(bank, "問題");
    const clean = s => {
      const text = s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[ \u3000]+/g, " ").replaceAll("−", "-").trim();
      return v.match === "case" ? text : text.toLowerCase();
    };
    const history = [];
    const seen = new Set();
    let stats = estimate(posterior, theta);
    if (v.responses) read(v.responses, "解答", 2, 300, ([id, answer], loc) => {
      const item = lookup(byId, id, loc);
      if (seen.has(id)) throw new Error(loc + "の問題IDは解答済みです。");
      if (answer.length > 100) throw new Error(loc + "の解答は100文字以内です。");
      seen.add(id);
      const ok = item.solutions.some(correct => clean(correct) === clean(answer));
      const predicted = expectation(posterior, item.rates);
      posterior = update(posterior, item.rates, ok);
      stats = estimate(posterior, theta);
      history.push({ id, prompt: item.prompt, answer, ok, correct: item.solutions.join(" または "),
        explanation: item.explanation, b: item.difficulty, predicted, ...stats });
    });

    const answered = history.length;
    const max = Math.min(v.questions, bank.length);
    const reason = answered >= max ? (answered === bank.length ? "全問を解答済み" : "出題数の上限に到達") :
      (answered >= 3 && stats.sd <= v.precision) ? "設定した推定精度に到達" : "";
    // 事後分布全体で重み付けしたFisher情報量が大きい順に未出題項目を選ぶ。
    let best, information = -1;
    if (!reason) {
      for (const item of bank) {
        if (seen.has(item.id)) continue;
        const score = item.slope ** 2 * expectation(posterior, item.rates.map(x => x * (1 - x)));
        if (score > information) {
          best = item;
          information = score;
        }
      }
    }
    const next = best ? { id: best.id, prompt: best.prompt, b: best.difficulty,
      probability: expectation(posterior, best.rates), information } : null;
    const correct = history.filter(h => h.ok).length;
    const tables = [
      table("解答と推定の履歴", ["順番", "問題ID", "難易度", "解答前の正答予測（%）", "判定", "推定値", "標準偏差"],
        history.map((h, i) => [i + 1, h.id, h.b, round(100 * h.predicted, 1), h.ok ? "正解" : "不正解", round(h.mean, 3), round(h.sd, 3)])),
    ];
    if (next) tables.push(table("次に解く問題", ["問題ID", "設問"], [[next.id, next.prompt]]));
    if (answered) {
      tables.push(table("解き直し用の設問", ["番号", "設問", "自分の答え"], history.filter(h => !h.ok).map(h => [h.id, h.prompt, h.answer])));
    }
    return {
      title: reason || "解答に応じて変わる練習問題",
      metrics: [["正解 / 解答", correct + " / " + answered], ["推定値 θ", round(stats.mean, 2)],
        ["90%信用区間", round(stats.low, 2) + " 〜 " + round(stats.high, 2)], ["標準偏差", round(stats.sd, 3)]],
      exhibit: { theta, posterior, history, max, next, reason, stats },
      tables,
      ...(answered ? { answers: history.map(h => h.id + "　" + h.correct + "\n" + h.explanation).join("\n\n") } : {}),
      note: "2パラメータ・ロジスティックモデルで推定し、未出題のうち期待情報量が最大の問題を選びます。θは問題集内だけの目安です。入力例の難易度と識別力は仮定値で、標準化された学力や合否を表しません。解答は文字列で照合し、同値な式の判定は行いません。",
    };
  }

  register({
    id: "adaptive-quiz", title: "項目反応理論の個別演習",
    description: "解くたびに理解度の見積もりを更新し、次の1問を選びます。誤答は解説と一緒に見直せます。",
    keywords: "適応型テスト IRT CAT 確率 統計 推定 小テスト 個別最適 正答率", action: "演習を始める・更新する",
    fields: [
      area("items", "問題ID、難易度、識別力、設問、正答、解説",
        "難易度 −4〜4、識別力0.2〜3。別解は | で並記。設問などにカンマを含むときはタブ区切り。300問まで。問題を入れ替えたら解答履歴も確認してください。",
        { rows: 8, maxLength: 130000 }),
      count("questions", "出題数の上限", 1, 300, 8, "問題数が少ない場合は全問まで。"),
      area("responses", "解答履歴", "演習で自動記録します。自分で入力する場合は問題ID、解答の順で1問1行。やり直すときはこの欄を空にします。", { optional: true, maxLength: 40000 }),
    ],
    advanced: [
      setting("initial", "開始時の中心 θ", -3, 3, 0), setting("spread", "開始時の標準偏差", .3, 2, 1.2),
      setting("precision", "終了の標準偏差", 0, 1, .35, "3問目から適用します。0では早期終了しません。"),
      select("match", "半角・全角の英数字をそろえてから照合", [["fold", "英字の大小を区別しない"], ["case", "英字の大小を区別する"]]),
    ],
    example: {
      items: "A01,-3,1,7＋5 は？,12,7に3を足して10。残り2を足します。\nA02,-2.5,1,6×8 は？,48,6×4を2倍します。\nA03,-2,1,81÷9 は？,9,9×9＝81です。\nA04,-1.5,1,35−8×3 は？,11,かけ算を先にして35−24を求めます。\nA05,-1,1,−4＋3×5 は？,11,−4に15を足します。\nA06,-0.5,1,3x＋4＝19 の x は？,5,両辺から4を引いて3で割ります。\nA07,0,1,5x−6＝2x＋9 の x は？,5,3x＝15と整理します。\nA08,0.5,1,2(x−3)＝−10 の x は？,-2,2で割って3を足します。\nA09,1,1,3(x＋2)＝5x＋18 の x は？,-6,2x＝−12と整理します。\nA10,1.5,1,(2x＋1)÷3＝x−1 の x は？,4,2x＋1＝3x−3とします。\nA11,2,1,x²−5x＋6＝0 の小さい方の解は？,2,(x−2)(x−3)＝0と因数分解します。\nA12,2.5,1,2x²−7x＋3＝0 の大きい方の解は？,3,(2x−1)(x−3)＝0です。\nA13,3,1,x²−6x＋4 の最小値は？,-5,(x−3)²−5と平方完成します。",
      questions: "8", responses: "", initial: "0", spread: "1.2", precision: "0.35", match: "fold",
    },
  }, adaptiveQuiz);

  function memory(v) {
    const today = day(v.today, "基準日");
    const items = new Map();
    read(v.attempts, "学習記録", 3, 3000, ([label, date, outcome], loc) => {
      if (label.length > 60) throw new Error(loc + "の項目名は60文字以内です。");
      const d = day(date, loc);
      if (d > today) throw new Error(loc + "の学習日が基準日より後になっています。");
      if (!["初", "正", "誤"].includes(outcome)) throw new Error(loc + "の結果は 初、正、誤 のいずれかです。");
      if (!items.has(label)) items.set(label, []);
      items.get(label).push({ d, outcome });
    });
    if (items.size > 150) throw new Error("項目を150種類以内に分けてください。");
    const prior = range(121, i => 2 ** (-3 + i / 10));
    const origin = normalize(prior.map(h => Math.exp(-.5 * (Math.log2(h / v.half) / 1.5) ** 2)));
    const target = v.target / 100;
    const retention = (days, half) => 2 ** (-days / half);
    const list = [];
    for (const [label, events] of items) {
      events.sort((a, b) => a.d - b.d);
      if (events[0].outcome !== "初" || events.slice(1).some(e => e.outcome === "初")) {
        throw new Error(label + "は最初の1日だけ 初 にしてください。");
      }
      let p = origin, half = prior, hits = 0;
      for (let j = 1; j < events.length; j++) {
        const elapsed = events[j].d - events[j - 1].d;
        if (!elapsed) throw new Error(label + " の同じ日付が重複しています。記録は1日に1回です。");
        const correct = events[j].outcome === "正";
        if (correct) hits++;
        // うっかりミスと偶然の正解を各2%と仮定して、一度の誤りによる極端な更新を避ける。
        p = update(p, half.map(h => .02 + .96 * retention(elapsed, h)), correct);
        half = half.map(h => Math.max(.125, Math.min(1460, h * (correct ? v.gain : v.loss))));
      }
      const last = events.at(-1).d;
      const predicted = elapsed => expectation(p, half.map(h => retention(elapsed, h)));
      // 目標以上を維持できる最も遅い日を二分探索。翌日で下回っても同日には再予約しない。
      let low = 0, high = v.horizon + 1;
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (predicted(mid) >= target) low = mid;
        else high = mid;
      }
      const due = last + Math.max(low, 1);
      const when = Math.max(due, today);
      const x = today - last;
      const hLow = quantile(p, half, .05), hHigh = quantile(p, half, .95);
      const stop = Math.min(v.horizon, Math.max(7, 2 * low));
      const n = Math.min(64, stop);
      const curve = range(n + 1, i => {
        const days = Math.round(i * stop / n);
        return [days, retention(days, hLow), predicted(days), retention(days, hHigh)];
      });
      list.push({ label, start: iso(events[0].d), last: iso(last), lastType: events.at(-1).outcome,
        hits, attempts: events.length - 1, half: quantile(p, half, .5), hLow, hHigh,
        current: predicted(x), due: iso(due), days: due - last, late: Math.max(0, today - due), next: iso(when),
        scheduled: predicted(when - last), curve });
    }
    list.sort((a, b) => a.next.localeCompare(b.next) || a.current - b.current);
    const dueNow = list.filter(item => item.next === v.today);
    const weak = list.filter(item => item.attempts < 3).length;
    return {
      title: "復習の目安と項目ごとの忘却曲線",
      metrics: [["本日の対象", dueNow.length + "件"], ["うち予定超過", dueNow.filter(item => item.late).length + "件"],
        ["解答が3回未満", weak + "件"], ["目標保持率", v.target + "%"]],
      tables: [
        table("次回の復習と予定日時点の予測", ["項目", "予定日", "今日の保持率 %", "予定日の保持率 %", "最終学習", "最終結果", "目安からの超過日数"],
          list.map(r => [r.label, r.next, round(100 * r.current, 1), round(100 * r.scheduled, 1), r.last, r.lastType, r.late])),
        table("半減期の推定（日）", ["項目", "初回", "正解数", "解答数", "中央値", "5%点", "95%点", "推奨間隔"],
          list.map(r => [r.label, r.start, r.hits, r.attempts, round(r.half, 2), round(r.hLow, 2), round(r.hHigh, 2), r.days])),
      ],
      events: list.map(r => ({ date: r.next, title: "復習　" + r.label, description: "予定日の予測保持率 " + round(100 * r.scheduled, 1) + "%" })),
      exhibit: { list, today: v.today, target },
      note: "各回の最後に学び直し、その時点の保持率は100%と仮定します。記録が少ないほど事前設定に依存します。半減期は項目別に逐次更新し、最短翌日、最長" +
        v.horizon + "日後で次の1回を提案。予定超過分は基準日にまとめます。予測値は学習の目安です。",
    };
  }

  register({
    id: "memory-fit", title: "忘却曲線の推定と復習予約",
    description: "項目別の解答履歴から記憶の半減期を推定し、次の復習日を予約します。正誤を記録して計画を更新できます。",
    keywords: "ベイズ推定 忘却曲線 間隔反復 記憶 定着 単語 学習計画", action: "忘却曲線と次の復習日を更新",
    fields: [
      input("today", "基準日", { type: "date" }),
      area("attempts", "項目名、学習日、結果", "最初は 初、以降は 正 または 誤。各回に解き直す前提です。1日1項目1件、計3,000行まで。", { rows: 8, maxLength: 130000 }),
      setting("target", "保ちたい記憶の割合（%）", 30, 99, 80),
    ],
    advanced: [
      setting("half", "学習直後に仮定する半減期の中心（日）", .5, 90, 4),
      setting("gain", "正解後の半減期の倍率", 1, 3, 1.6),
      setting("loss", "誤答後の半減期の倍率", .25, 1, .7),
      count("horizon", "復習間隔の上限（日）", 1, 365, 90),
    ],
    example: {
      today: "2027-04-15", target: "80", half: "4", gain: "1.6", loss: "0.7", horizon: "90",
      attempts: "相似の条件,2027-04-01,初\n相似の条件,2027-04-03,正\n相似の条件,2027-04-08,正\n相似の条件,2027-04-14,正\n不規則動詞,2027-04-02,初\n不規則動詞,2027-04-06,誤\n不規則動詞,2027-04-09,正\n地形図,2027-04-10,初\n地形図,2027-04-12,誤\n漢字の部首,2027-04-14,初",
    },
  }, memory);


  // 試算の初期値は入力項目に置き、条件を変えても同じ乱数系列で検討できるようにする。
  function generator(seed) {
    let state = seed;
    return () => {
      state = state * 48271 % 2147483647;
      return state / 2147483647;
    };
  }
  const exponential = random => -Math.log(random());

  function binomial(n, probability, random) {
    if (!n || probability === 0) return 0;
    if (probability === 1) return n;
    if (probability > .5) return n - binomial(n, 1 - probability, random);
    // 成功と成功の間の回数は幾何分布に従う。小確率の退塾を1人ずつ試さずに数える。
    const divisor = Math.log1p(-probability);
    let hits = 0, index = 0;
    while (true) {
      index += 1 + Math.floor(Math.log(random()) / divisor);
      if (index > n) return hits;
      hits++;
    }
  }
  function poisson(mean, random) {
    if (mean === 0) return 0;
    let t = 0, n = 0;
    while ((t += exponential(random)) <= mean) n++;
    return n;
  }

  const simulationSeed = count("seed", "乱数の初期値", 1, 2147483646, 81237, "同じ条件で同じ値なら結果を再現できます。");
  const asc = (a, b) => a - b;
  function percentile(sorted, ratio) {
    return sorted[Math.max(0, Math.ceil(ratio * sorted.length) - 1)];
  }
  function bands(xs) {
    const sorted = xs.slice().sort(asc);
    return [.1, .5, .9].map(r => percentile(sorted, r));
  }
  const average = xs => total(xs) / xs.length;
  const probability = n => round(n * 100, 2);

  // 固定した想定のもとでの不足確率。試行のばらつきだけを表し、想定自体の誤差は含まない。
  function wilson95(hits, trials) {
    const z = 1.959964;
    const p = hits / trials, square = z * z / trials;
    const center = (p + square / 2) / (1 + square);
    const margin = z * Math.sqrt((p * (1 - p) + square / 4) / trials) / (1 + square);
    return [probability(Math.max(0, center - margin)), probability(Math.min(1, center + margin))];
  }

  function risk(v) {
    if (v.active > v.capacity) throw new Error("開始時の生徒数は定員以下にしてください。");
    const start = new Date(day(v.month + "-01", "開始月") * 86400000);
    const date = i => {
      const d = new Date(start);
      d.setUTCMonth(start.getUTCMonth() + i);
      if (d.getUTCFullYear() > 9999) throw new Error("試算期間は西暦9999年までです。");
      return d.toISOString().slice(0, 7);
    };
    const months = range(v.duration, date);
    const extras = new Map();
    if (v.courses) read(v.courses, "講習", 5, 24, ([month, rate, price, sessions, cost], loc) => {
      if (!months.includes(month) || extras.has(month)) throw new Error("講習の年月は試算期間内に各月1回までです。");
      extras.set(month, {
        rate: value(rate, loc + "の参加率", 0, 100) / 100,
        price: integer(price, loc + "の受講料", 0, 500000),
        sessions: integer(sessions, loc + "の追加コマ数", 0, 100),
        cost: integer(cost, loc + "の追加費用", 0, 100000000),
      });
    });
    const scenarios = range(v.duration, i => ({
      month: months[i], extra: extras.get(months[i]), enrolled: [], net: [], cash: [],
      added: 0, quit: 0, full: 0, income: 0, payroll: 0, negative: 0, shortage: 0,
    }));
    if (v.duration * v.trials * (v.join * 2 + v.capacity * Math.min(v.quit, 100 - v.quit) / 100) > 5000000) {
      throw new Error("試算規模が大きいため、期間や試行回数を減らしてください。");
    }
    const random = generator(v.seed);
    const reserve = [];
    for (let run = 0; run < v.trials; run++) {
      let count = v.active, cash = v.cash, required = 0;
      for (const s of scenarios) {
        const left = binomial(count, v.quit / 100, random);
        const demand = poisson(v.join, random);
        const admitted = Math.min(demand, v.capacity - count + left);
        count += admitted - left;
        const e = s.extra;
        const special = e ? binomial(count, e.rate, random) : 0;
        const income = count * v.fee + special * (e?.price ?? 0);
        const payroll = v.wage * (Math.ceil(count / v.group) * v.sessions + Math.ceil(special / v.group) * (e?.sessions ?? 0));
        const net = income - payroll - count * v.variable - v.fixed - (e?.cost ?? 0);
        cash += net;
        required = Math.max(required, v.cash - cash);
        s.enrolled.push(count);
        s.net.push(net);
        s.cash.push(cash);
        s.added += admitted;
        s.quit += left;
        s.full += demand - admitted;
        s.income += income;
        s.payroll += payroll;
        if (cash < 0) s.negative++;
        if (required > v.cash) s.shortage++;
      }
      reserve.push(required);
    }
    const profiles = scenarios.map(s => ({
      month: s.month, enrolled: bands(s.enrolled), net: bands(s.net), cash: bands(s.cash),
      atRisk: probability(s.negative / v.trials), shortage: probability(s.shortage / v.trials),
      interval: wilson95(s.shortage, v.trials),
    }));
    const last = profiles.at(-1);
    const threshold = percentile(reserve.sort(asc), .95);
    const averages = scenarios.map(s => [s.month, ...[s.added, s.quit, s.full].map(x => round(x / v.trials, 2)),
      round(s.income / v.trials, 0), round(s.payroll / v.trials, 0), round(average(s.net), 0), s.extra?.cost ?? 0]);
    const headings = ["月", "10%点", "中央値", "90%点"];
    return {
      title: "在籍数と月末資金のモンテカルロ試算",
      metrics: [["期間中に資金不足", last.shortage + "%"], ["最終残高の中央値", amount(last.cash[1])],
        ["95%の試行を賄う追加資金", amount(Math.max(0, threshold - v.cash))]],
      tables: [
        table("月末資金（円）と不足した試行の比率", [...headings, "当月末 %", "当月まで %"],
          profiles.map(s => [s.month, ...s.cash, s.atRisk, s.shortage])),
        table("在籍数（人）", headings, profiles.map(s => [s.month, ...s.enrolled])),
        table("月間収支（円）", headings, profiles.map(s => [s.month, ...s.net])),
        table("月ごとの平均値（人・円）", ["月", "入塾", "退塾", "定員超過で未入塾", "売上", "講師費", "収支", "講習追加費用"], averages),
        table("この月までの不足確率（試行回数に伴う推定誤差）", ["月", "不足した試行数", "試行数", "推定 %", "95%下限 %", "95%上限 %"],
          profiles.map((p, i) => [p.month, scenarios[i].shortage, v.trials, p.shortage, ...p.interval])),
      ],
      exhibit: { profiles, threshold, cash: v.cash, trials: v.trials },
      note: "各月の初めに退塾、入塾の順で人数を更新し、月末に入出金します。入塾希望数はポアソン分布、退塾と講習参加は二項分布です。税・借入・月内の支払順は含みません。赤字でも試算を継続します。仮定に基づく試行の分布で、将来の実績や資金の確保を保証しません。",
    };
  }

  register({
    id: "academy-risk", title: "塾の月次収支と資金不足リスク",
    description: "生徒数と講習参加のばらつきから月ごとの売上や講師費を試算し、資金が尽きる割合と必要な備えを調べます。",
    keywords: "モンテカルロ 試算 経営 退塾 収益 損益 入塾 講習 資金繰り", action: "複数の経営シナリオを試算",
    fields: [
      input("month", "試算の開始月", { hint: "年4桁-月2桁。金額は架空の例です。自分の条件に変更してください。" }),
      count("duration", "何か月先まで試すか", 1, 24, 12),
      count("active", "開始時の生徒数", 0, 500, 50),
      count("capacity", "教室全体の定員", 1, 500, 100),
      setting("join", "月平均の入塾希望者数", 0, 100, 4),
      setting("quit", "1人あたり月間退塾率（%）", 0, 100, 5),
      count("fee", "月謝（円／人）", 0, 500000, 20000),
      count("cash", "開始時の手元資金（円）", 0, 1e9, 1500000),
    ],
    advanced: [
      count("fixed", "月間固定費（円）", 0, 1e8, 600000, "講師のコマ給や生徒ごとの費用を除いた家賃など。"),
      count("variable", "生徒1人あたり月間経費（円）", 0, 5e5, 1500),
      count("sessions", "月の通常授業コマ数（1クラス）", 0, 100, 8),
      count("group", "1クラスの定員", 1, 500, 4),
      count("wage", "講師費（円／クラス・コマ）", 0, 100000, 2200),
      area("courses", "季節講習", "年月、参加率（%）、受講料（円／人）、追加コマ数（クラスごと）、追加固定費（円）。例　2027-08,70,24000,10,80000"),
      count("trials", "試行回数", 100, 2000, 700), simulationSeed,
    ],
    example: { month: "2027-04", duration: "12", active: "50", capacity: "90", join: "3", quit: "6", fee: "20000", cash: "500000",
      fixed: "705000", variable: "1800", sessions: "8", group: "4", wage: "2300",
      courses: "2027-08,75,24000,10,80000\n2027-12,65,16000,6,50000", trials: "700", seed: "81237" },
  }, risk);

  function buildRosters(blocks, key) {
    // 同じ番号の担当枠は連続する時間帯を結合する。途中で人数が減っても対応中の質問は打ち切らない。
    const lanes = range(Math.max(...blocks.map(b => b[key])), () => []);
    for (const b of blocks) {
      for (let i = 0; i < b[key]; i++) {
        const span = lanes[i].at(-1);
        if (span?.end === b.start) span.end = b.end;
        else lanes[i].push({ start: b.start, end: b.end });
      }
    }
    return lanes;
  }
  function makeStats() {
    return { waits: [], timely: 0, arrivals: 0, overtime: 0 };
  }

  function dispatch(jobs, shifts, target, patience, days, blocks, sample) {
    const next = shifts.map(() => 0), ready = shifts.map(() => 0);
    const changes = [];
    for (const job of jobs) {
      const { arrival, duration, block } = job;
      let lane = -1, start = Infinity, shiftEnd = 0;
      for (let i = 0; i < shifts.length; i++) {
        const candidate = Math.max(arrival, ready[i]);
        const spans = shifts[i];
        while (next[i] < spans.length && spans[next[i]].end <= candidate) next[i]++;
        const shift = spans[next[i]];
        if (!shift) continue;
        const when = Math.max(shift.start, candidate);
        if (when < start || (when === start && shift.end > shiftEnd)) {
          lane = i;
          start = when;
          shiftEnd = shift.end;
        }
      }
      const served = lane >= 0 && start - arrival <= patience;
      const finish = served ? start + duration : null;
      let extended = 0;
      if (served) {
        ready[lane] = finish;
        extended = Math.max(0, finish - shiftEnd);
        // 後で同じ担当枠が勤務に戻った場合、その勤務中の時間を延長に二重計上しない。
        for (let k = next[lane] + 1; extended > 0 && k < shifts[lane].length; k++) {
          const span = shifts[lane][k];
          if (span.start >= finish) break;
          extended -= Math.min(span.end, finish) - span.start;
        }
      }
      const leave = served ? start : Math.min(arrival + patience, blocks.at(-1).end);
      const wait = leave - arrival;
      // 先着順。期限内に着手できない人は枠を占有せず、期限または最終受付で列を離れる。
      if (sample) {
        sample.push({ arrival, duration, served, leave, finish, desk: served ? lane + 1 : null });
      }
      if (wait > 0) changes.push([arrival, 1], [leave, -1]);
      for (const stats of [days.all, days.byBlock[block]]) {
        stats.arrivals++;
        if (served) {
          if (wait <= target) stats.timely++;
          stats.waits.push(wait);
          stats.overtime += extended;
        }
      }
    }
    let waiting = 0, peak = 0;
    for (const [, delta] of changes.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      waiting += delta;
      peak = Math.max(waiting, peak);
    }
    days.peaks.push(peak);
  }
  function queue(v) {
    const blocks = read(v.slots, "受付時間", 5, 24, ([a, b, rate, now, plan], loc) => {
      const start = time(a, loc), end = time(b, loc, true);
      if (start >= end) throw new Error(loc + "は同日内で開始を終了より早くしてください。");
      return { start, end, rate: value(rate, loc + "の到着率", 0, 180),
        now: integer(now, loc + "の現行人数", 0, 12), plan: integer(plan, loc + "の変更人数", 0, 12) };
    });
    const first = blocks[0].start, last = blocks.at(-1).end;
    if (blocks.some((b, i) => i && b.start !== blocks[i - 1].end)) {
      throw new Error("受付時間は空きや重複のない時刻順です。休止中は到着数や人数に0を指定できます。");
    }
    const expected = total(blocks.map(b => (b.end - b.start) * b.rate / 60));
    if (!expected || expected > 300) throw new Error("1日の期待質問数を0件より多く300件以下にしてください。");
    if (expected * v.days > 60000) throw new Error("期待質問数と日数の積が60,000件を超えます。再現する日数を減らしてください。");
    const random = generator(v.seed);
    const scenarios = ["now", "plan"].map(key => ({
      key, name: key === "now" ? "現行" : "変更案", shifts: buildRosters(blocks, key), all: makeStats(),
      minutes: total(blocks.map(b => (b.end - b.start) * b[key])),
      byBlock: blocks.map(makeStats), peaks: [], sample: [],
    }));
    const dailyChanges = [];
    for (let d = 0; d < v.days; d++) {
      const jobs = [];
      blocks.forEach((b, block) => {
        if (b.rate === 0) return;
        let arrival = b.start;
        while ((arrival += exponential(random) * 60 / b.rate) < b.end) {
          const duration = v.distribution === "same" ? v.service : v.service * exponential(random);
          jobs.push({ arrival, block, duration });
        }
      });
      const timely = scenarios.map(s => {
        const before = s.all.timely;
        dispatch(jobs, s.shifts, v.target, v.patience, s, blocks, d === 0 ? s.sample : null);
        return s.all.timely - before;
      });
      dailyChanges.push(timely[1] - timely[0]);
    }
    const more = dailyChanges.filter(n => n > 0).length;
    const less = dailyChanges.filter(n => n < 0).length;
    const results = [], detail = [];
    function stats(s) {
      s.waits.sort(asc);
      const size = s.waits.length;
      return {
        arrivals: round(s.arrivals / v.days, 2), unserved: round((s.arrivals - size) / v.days, 2),
        timely: s.arrivals ? probability(s.timely / s.arrivals) : null, overtime: round(s.overtime / v.days, 2),
        mean: size ? round(average(s.waits), 2) : null, p90: size ? round(percentile(s.waits, .9), 2) : null,
      };
    }
    const summary = scenarios.map(s => {
      const aggregate = stats(s.all);
      const peak = percentile(s.peaks.sort(asc), .9);
      results.push([s.name, s.minutes, aggregate.arrivals, aggregate.unserved, aggregate.timely ?? dash, aggregate.mean ?? dash,
        aggregate.p90 ?? dash, peak, aggregate.overtime]);
      const byBlock = s.byBlock.map((b, i) => {
        const row = stats(b);
        detail.push([s.name, clock(blocks[i].start), clock(blocks[i].end), blocks[i][s.key], row.arrivals, row.unserved, row.timely ?? dash, row.p90 ?? dash]);
        return row;
      });
      return { name: s.name, aggregate, peak, sample: s.sample, byBlock };
    });
    const difference = total(blocks.map(b => (b.end - b.start) * (b.plan - b.now)));
    const fmt = s => s.aggregate.timely === null ? dash : s.aggregate.timely + "%";
    return {
      title: "同じ質問の到着時刻・所要時間で講師配置を比較",
      metrics: [["現行 " + v.target + "分以内", fmt(summary[0])], ["変更案 " + v.target + "分以内", fmt(summary[1])],
        ["延べ配置時間の差", (difference > 0 ? "+" : "") + difference + "分"]],
      exhibit: { first, last, blocks, summary, target: v.target, days: v.days },
      tables: [
        table("1日あたりの対応（待ち時間は対応できた人のみ）", ["案", "配置分", "質問数", "未対応", "目標内 %", "平均待ち分", "待ち90%点", "最大列90%点（人）", "延長分"], results),
        table("到着した時間帯別の成績", ["案", "開始", "終了", "講師", "質問数", "未対応", "目標内 %", "待ち90%点（分）"], detail),
        table("目標時間内に着手した件数の差（変更案 − 現行）",
          ["増えた日数", "同じ日数", "減った日数", "平均差（件）", "10%点", "中央値", "90%点"],
          [[more, v.days - more - less, less, round(average(dailyChanges), 2), ...bands(dailyChanges)]]),
      ],
      note: "目標内の割合は未対応も含む全質問が分母です。質問がなければ割合は―です。受付順で空いた講師に割り振り、" + v.patience +
        "分を超えて待つ場合や最終受付の終了までに開始できない場合は未対応です。開始済みの質問は最後まで対応し、勤務終了を超えた分は延長とします。生徒や講師の個別の違いは扱いません。",
    };
  }
  register({
    id: "question-queue", title: "質問待ち時間と講師配置の比較",
    description: "質問が集中する時間を再現し、現行と変更案の待ち時間・未対応数・時間内の対応率を比較します。",
    keywords: "講師配置 行列 シミュレーション 離散事象 増員 質問対応 自習室", action: "現行と変更案を同じ条件で試す",
    fields: [
      area("slots", "開始、終了、1時間あたりの平均質問数、現行人数、変更人数",
        "例　16:30,18:00,15,2,3　受付を時刻順に24区間まで。講師は0〜12人、日計の期待質問数は300件以下。"),
      setting("service", "1件の平均対応時間（分）", .1, 90, 7),
      setting("target", "対応を開始したい時間（分以内）", 0, 120, 5),
    ],
    advanced: [
      select("distribution", "対応時間の分布", [["exp", "長くかかる質問もある（指数分布）"], ["same", "毎回同じ時間"]]),
      setting("patience", "列に並んで待てる時間（分）", 0, 240, 20),
      count("days", "再現する日数", 10, 600, 300), simulationSeed,
    ],
    example: {
      slots: "16:00,17:00,5,1,1\n17:00,18:00,10,1,2\n18:00,19:00,21,2,3\n19:00,20:00,9,2,1",
      service: "7", target: "5", distribution: "exp", patience: "20", days: "300", seed: "81237",
    },
  }, queue);

  if (node) module.exports = tools;
  else window.manabi.academy = tools;
})();
