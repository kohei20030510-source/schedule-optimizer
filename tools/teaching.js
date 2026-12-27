(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, area, input, select, table, value, rows, day, clock, time, round } =
    node ? require("./common.js") : window.manabi.common;
  const integer = (raw, label, min, max) => value(raw, label, min, max, true);
  const range = n => Array.from({ length: n }, (_, i) => i);
  const sum = numbers => numbers.reduce((a, b) => a + b, 0);
  const whole = { step: 1 };

  // 同じ表にカンマ区切りと表計算ソフトからのタブ区切りを混在させても扱える。
  function parse(raw, label, width, maxRows = 100, unique = true) {
    const seen = new Set();
    return rows(raw, label, maxRows).map((line, i) => {
      const row = line.split(line.includes("\t") ? "\t" : /[,，]/).map(s => s.trim());
      if (row.length !== width || row.some(s => !s)) {
        throw new Error(label + "の" + (i + 1) + "行目は" + width + "列すべてを入力してください。");
      }
      if (unique && seen.has(row[0])) throw new Error(label + "の「" + row[0] + "」が重複しています。");
      seen.add(row[0]);
      return row;
    });
  }

  // 活動ごとの最低時間を先に確保し、希望との差に比例配分する。端数が同じなら入力順。
  function allocate(items, available) {
    const minimum = sum(items.map(t => t.min));
    if (available < minimum) throw new Error("最低時間を確保するにはあと" + (minimum - available) + "分必要です。予備時間か活動を見直してください。");
    const extra = sum(items.map(t => t.want - t.min));
    const pool = Math.min(extra, available - minimum);
    for (const item of items) {
      const product = pool * (item.want - item.min);
      item.minutes = item.min + Math.floor(product / (extra || 1));
      item.remainder = product % (extra || 1);
    }
    const left = pool + minimum - sum(items.map(t => t.minutes));
    for (const item of [...items].sort((a, b) => b.remainder - a.remainder).slice(0, left)) item.minutes++;
  }

  const lesson = {
    id: "lesson-design", title: "1コマの授業進行表", action: "授業の流れを組む",
    description: "解説や演習の最低時間を守って配分し、開始が遅れても終了時刻に合わせます。",
    keywords: "授業計画 板書 指導案 時間配分 タイムテーブル 遅れ",
    fields: [
      input("start", "授業の開始予定", { type: "time" }),
      num("duration", "授業時間（分）", 1, 480, whole),
      area("plan", "活動、最低分、希望分", "例　例題の解説,10,15　上から実施する順。最大30行。", { rows: 6 }),
    ],
    advanced: [
      num("delay", "開始の遅れ（分）", 0, 479, { step: 1, initial: "0" }),
      num("reserve", "最後に確保する予備時間（分）", 0, 479, { step: 1, initial: "0" }),
      input("date", "実施日（カレンダー用）", { type: "date" }),
    ],
    example: { start: "18:30", duration: "80", plan: "前回の確認,5,8\n例題の解説,10,18\n自力演習,20,30\n解き直し,10,18\n宿題の確認,4,6", delay: "6", reserve: "4", date: "2027-04-12" },
    run(v) {
      const start = time(v.start);
      const end = start + integer(v.duration, "授業時間", 1, 480);
      const delay = integer(v.delay || "0", "遅れ", 0, 479);
      const reserve = integer(v.reserve || "0", "予備時間", 0, 479);
      if (end > 1440) throw new Error("終了が翌日にまたがります。");
      if (v.date) day(v.date);
      const plan = parse(v.plan, "活動", 3, 30, false).map(([name, minRaw, wantRaw]) => {
        const min = integer(minRaw, name + "の最低時間", 1, 480);
        return { name, min, want: integer(wantRaw, name + "の希望時間", min, 480) };
      });
      let cursor = start + delay;
      allocate(plan, end - cursor - reserve);
      const events = [];
      const schedule = plan.map(({ name, minutes, want }) => {
        const at = clock(cursor);
        if (v.date) events.push({ date: v.date, start: at, duration: minutes, title: name });
        cursor += minutes;
        return [at, clock(cursor), name, minutes, want - minutes];
      });
      const spare = end - cursor;
      if (spare) schedule.push([clock(cursor), clock(end), "予備時間", spare, "―"]);
      return {
        title: clock(start + delay) + " 開始の進行表",
        metrics: [["授業終了", clock(end)], ["短縮", sum(plan.map(t => t.want - t.minutes)) + "分"], ["予備", spare + "分"]],
        tables: [table("進行と短縮幅", ["開始", "終了", "活動", "配分（分）", "短縮（分）"], schedule)],
        tasks: plan.map((t, i) => schedule[i][1] + "までに " + t.name),
        note: "最低時間を超える部分を希望に比例して配分します。希望をすべて満たした残りは予備時間に加算します。カレンダーには活動のみを出力します。",
        events,
      };
    },
  };

  function questions(raw, n, label) {
    const found = new Set();
    if (raw === "-") return found;
    for (const token of raw.normalize("NFKC").split(/\s+/)) {
      const match = token.match(/^(\d+)(?:[-〜~](\d+))?$/);
      if (!match) throw new Error(label + "は 1-3 5 の形式で入力してください。");
      const start = integer(match[1], label, 1, n);
      const end = integer(match[2] || match[1], label, start, n);
      for (let j = start; j <= end; j++) {
        if (found.has(j)) throw new Error(label + "の問" + j + "が重複しています。");
        found.add(j);
      }
    }
    return found;
  }

  const homework = {
    id: "homework-log", title: "宿題の直しと再提出", action: "次に出す問題を確認する",
    description: "未提出の問題と、提出後に直しが残っている問題を生徒別に洗い出します。",
    keywords: "課題 演習 宿題 やり直し 提出物 回収 未完了",
    fields: [
      input("unit", "宿題名"), num("count", "問題数（1番から連番）", 1, 200, whole),
      area("log", "生徒ID、提出済、要直し、直し確認済", "例　S01,1-5 7,2 4,2　各欄は問題番号を空白で区切ります。該当なしは - 。最大200人。"),
    ],
    advanced: [
      input("due", "再提出の期限", { type: "date" }),
      input("today", "確認日（期限と併用）", { type: "date" }),
      select("view", "一覧の範囲", [["all", "全員"], ["pending", "未完了のみ"]]),
    ],
    example: { unit: "一次関数 p.32", count: "8", log: "S01,1-5 7,2 4,2\nS02,1-8,3,3\nS03,-,-,-\nS04,1-8,5 6,-", due: "2027-04-16", today: "2027-04-17", view: "all" },
    run(v) {
      if (!v.unit?.trim()) throw new Error("宿題名を入力してください。");
      const n = integer(v.count, "問題数", 1, 200);
      const all = range(n).map(i => i + 1);
      const due = v.due ? day(v.due) : null;
      const current = v.today ? day(v.today) : null;
      if (current !== null && due === null) throw new Error("確認日を指定する場合は期限も入力してください。");
      const missing = range(n).fill(0);
      const revise = range(n).fill(0);
      const pupils = parse(v.log, "提出記録", 4, 200).map(([id, submitted, wrong, fixed]) => {
        const done = questions(submitted, n, id + "の提出済");
        const redo = questions(wrong, n, id + "の要直し");
        const checked = questions(fixed, n, id + "の直し確認済");
        for (const i of redo) if (!done.has(i)) throw new Error(id + "の問" + i + "は未提出です。");
        for (const i of checked) if (!redo.has(i)) throw new Error(id + "の問" + i + "は要直しに含まれていません。");
        const gaps = all.filter(i => !done.has(i));
        const fixes = all.filter(i => redo.has(i) && !checked.has(i));
        for (const i of gaps) missing[i - 1]++;
        for (const i of fixes) revise[i - 1]++;
        return { id, gaps, fixes, left: gaps.length + fixes.length };
      });
      const pending = pupils.filter(p => p.left);
      const status = current !== null && current > due ? "期限超過" : current !== null && current === due ? "本日期限" : "未完了";
      const list = v.view === "pending" ? pending : pupils;
      return {
        title: v.unit + (v.due ? "　期限 " + v.due : ""),
        metrics: [["完了", (pupils.length - pending.length) + " / " + pupils.length + "人"], ["未提出", sum(missing) + "問"], ["直し待ち", sum(revise) + "問"]],
        tables: [
          table("生徒別の残り", ["ID", "状態", "未提出", "直し待ち", "完了数"],
            list.map(p => [p.id, p.left ? status : "完了", p.gaps.join(" ") || "―", p.fixes.join(" ") || "―", n - p.left])),
          table("問題別の人数（全員）", ["問", "未提出", "直し待ち"], all.map(i => [i, missing[i - 1], revise[i - 1]])),
        ],
        tasks: pending.map(p => p.id + "　" + [p.gaps.length && "提出 " + p.gaps.join(" "), p.fixes.length && "直し " + p.fixes.join(" ")].filter(Boolean).join(" ／ ")),
        note: "チェックは声かけの記録用です。提出状況は入力欄の問題番号を更新して集計し直してください。",
      };
    },
  };

  const pairs = {
    id: "peer-rounds", title: "ペア練習の交代表", action: "交代順を決める",
    description: "毎回相手が変わる会話練習や相互添削の組を作り、個人別の順番も配ります。",
    keywords: "ペアワーク 総当たり 互いに説明 ローテーション 英会話",
    fields: [
      area("ids", "参加者ID", "空白または改行で2〜40人。前回の続きは並び順を変えずに入力してください。"),
      num("rounds", "今回の回数", 1, 39, whole),
    ],
    advanced: [
      num("first", "開始する回", 1, 39, { step: 1, initial: "1" }),
      input("start", "開始時刻", { type: "time" }),
      num("minutes", "1回の練習（分）", 1, 180, { step: 1, initial: "5" }),
      num("gap", "交代時間（分）", 0, 60, { step: 1, initial: "1" }),
    ],
    example: { ids: "A01 A02 A03 A04 A05 A06 A07", rounds: "4", first: "2", start: "19:00", minutes: "4", gap: "1" },
    run(v) {
      const ids = (v.ids || "").trim().split(/\s+/);
      if (ids.length < 2 || ids.length > 40 || ids.some(s => s.length > 20) || new Set(ids).size !== ids.length) {
        throw new Error("20文字以内の異なるIDを2〜40人分入力してください。");
      }
      const ring = [...ids];
      if (ring.length % 2) ring.push(null);
      const max = ring.length - 1;
      const first = integer(v.first || "1", "開始する回", 1, max);
      const rounds = integer(v.rounds, "今回の回数", 1, max - first + 1);
      const minutes = integer(v.minutes || "5", "練習時間", 1, 180);
      const gap = integer(v.gap || "1", "交代時間", 0, 60);
      const start = v.start ? time(v.start) : 0;
      const elapsed = rounds * (minutes + gap) - gap;
      if (start + elapsed > 1440) throw new Error("練習が24時を超えます。");
      const schedule = [];
      const individual = new Map(ids.map(id => [id, []]));
      for (let r = 1; r < first + rounds; r++) {
        if (r >= first) {
          const at = start + (r - first) * (minutes + gap);
          const when = v.start ? clock(at) + "〜" + clock(at + minutes) : (at + "〜" + (at + minutes) + "分後");
          const groups = [];
          let rest = "―";
          for (let j = 0; j < ring.length / 2; j++) {
            const a = ring[j], b = ring.at(-1 - j);
            if (a && b) groups.push(a + "・" + b);
            else rest = a || b;
            if (a) individual.get(a).push(b || "見学");
            if (b) individual.get(b).push(a || "見学");
          }
          schedule.push([r, when, groups.join(" ／ "), rest]);
        }
        ring.splice(1, 0, ring.pop());
      }
      return {
        title: "第" + first + "回からのペア練習",
        metrics: [["参加", ids.length + "人"], ["所要時間", elapsed + "分"], ["総当たりまで", (max - first - rounds + 1) + "回"]],
        tables: [
          table("交代表", ["回", "時間", "ペア", "見学"], schedule),
          table("各回の相手", ["ID", ...schedule.map(([r]) => "第" + r + "回")], ids.map(id => [id, ...individual.get(id)])),
        ],
        note: "同じ相手との組は一巡するまで繰り返しません。奇数人なら見学を1人ずつ交代します。",
      };
    },
  };

  const rubric = {
    id: "rubric", title: "記述・作文の観点別評価", action: "評価と助言をまとめる",
    description: "観点ごとの配点と講師の採点から、得点率や書き直しの助言を個別にまとめます。",
    keywords: "ルーブリック 小論文 論述 添削 記述式 評価基準 部分点",
    fields: [
      area("criteria", "観点、満点、改善のヒント", "例　根拠,6,具体例を一つ示す　最大10観点。"),
      area("scores", "生徒ID、各観点の点数", "例　S01,4,3,1　観点順に0以上の整数で入力。最大200人。"),
    ],
    advanced: [
      num("goal", "観点ごとの目標得点率（%）", 1, 100, { step: 1, initial: "70" }),
      input("focus", "結果を表示する生徒ID", { hint: "空欄なら全員。個別表示中も作業ファイルには全員の入力が含まれます。" }),
    ],
    example: { criteria: "主張,5,一文目に結論を置く\n根拠,8,事実や具体例を一つ加える\n構成,4,段落のつながりを確かめる\n表記,3,文末をそろえる", scores: "S01,4,5,4,3\nS02,3,4,2,3\nS03,5,7,4,3", goal: "70", focus: "" },
    run(v) {
      const criteria = parse(v.criteria, "観点", 3, 10).map(([name, max, hint]) => ({ name, max: integer(max, name + "の満点", 1, 1000), hint }));
      const max = sum(criteria.map(c => c.max));
      const goal = integer(v.goal || "70", "目標", 1, 100);
      const list = parse(v.scores, "採点", criteria.length + 1, 200).map(([id, ...data]) => {
        const scores = criteria.map((c, i) => integer(data[i], id + "の" + c.name, 0, c.max));
        const advice = criteria.filter((c, i) => scores[i] * 100 < c.max * goal).map(c => c.name + "「" + c.hint + "」");
        return { id, scores, total: sum(scores), advice };
      }).filter(p => !v.focus || p.id === v.focus);
      if (!list.length) throw new Error("指定の生徒IDが採点表にありません。");
      const detail = criteria.map(({ name, max }, i) => {
        const marks = list.map(p => p.scores[i]);
        return [name, max, round(sum(marks) / list.length), round(100 * sum(marks) / (max * list.length), 1),
          marks.filter(n => n * 100 < max * goal).length];
      });
      return {
        title: v.focus ? v.focus + " の評価票" : "記述・作文の評価一覧",
        metrics: [["対象", list.length + "人"], [v.focus ? "得点" : "平均点", round(sum(list.map(p => p.total)) / list.length) + " / " + max], ["目標", goal + "%"]],
        bars: { title: "観点別の得点率", rows: detail.map(row => [row[0], row[3]]), unit: "%", minimumScale: 100 },
        tables: [
          table("評価と書き直しのヒント", ["ID", "合計", "得点率（%）", "次の一歩"],
            list.map(p => [p.id, p.total, round(100 * p.total / max, 1), p.advice.join(" ／ ") || "全観点で目標達成"])),
          table("採点の内訳", ["ID", ...criteria.map(c => c.name + "（" + c.max + "点）")], list.map(p => [p.id, ...p.scores])),
          table("観点別の集計", ["観点", "満点", "平均", "得点率（%）", "目標未満の人数"], detail),
        ],
        note: "判定には丸める前の得点率を使います。点数は講師が入力します。個人に渡す前に表示中のIDを確認してください。",
      };
    },
  };

  const handover = {
    id: "handover", title: "講師間の引き継ぎ台帳", action: "最新の引き継ぎを整理する",
    description: "担当変更や完了の記録を案件ごとにまとめ、期限の近い対応を担当者別に確認します。",
    keywords: "引継ぎ 申し送り 未対応 連絡漏れ 講師 タスク 共有",
    fields: [
      input("today", "確認日", { type: "date" }),
      area("history", "案件ID、記録日、担当ID、状態、期限、内容", "状態は 未着手・対応中・完了。日付は年-月-日。更新時は同じ案件IDで行を追加します。期限なしは - 。最大400行。", { rows: 6, maxLength: 40000 }),
    ],
    advanced: [
      input("owner", "現在の担当IDで抽出"),
      num("horizon", "優先して見る日数（今日から何日後まで）", 0, 365, { step: 1, initial: "3" }),
    ],
    example: {
      today: "2027-04-15", history: "R01,2027-04-12,T01,未着手,2027-04-14,S01の欠席分プリントを用意\nR02,2027-04-13,T02,対応中,2027-04-14,演習室の予備席を確認\nR01,2027-04-14,T02,完了,-,次回分の棚へ移動済み\nR03,2027-04-14,T01,未着手,2027-04-17,共通教材の差し替え\nR04,2027-04-15,T03,対応中,-,自習室の照明点検を依頼",
      owner: "", horizon: "3",
    },
    run(v) {
      const today = day(v.today);
      const last = today + integer(v.horizon || "3", "優先日数", 0, 365);
      const latest = new Map();
      const log = parse(v.history, "引き継ぎ", 6, 400, false).map(([id, date, owner, state, due, action]) => {
        const stamp = day(date, "記録日");
        if (!["未着手", "対応中", "完了"].includes(state)) throw new Error(id + "の状態を確認してください。");
        const deadline = due === "-" ? Infinity : day(due, "期限");
        const entry = { id, stamp, date, owner, state, deadline, due, action };
        if (stamp <= today && (!latest.has(id) || latest.get(id).stamp <= stamp)) latest.set(id, entry);
        return entry;
      });
      const cases = [...latest.values()].filter(row => !v.owner || row.owner === v.owner);
      if (!cases.length) throw new Error("確認日までの対象案件がありません。担当IDと記録日を確認してください。");
      const open = cases.filter(r => r.state !== "完了").sort((a, b) => a.deadline - b.deadline || a.stamp - b.stamp);
      const priority = r => r.deadline < today ? "期限超過" : r.deadline === today ? "本日" :
        r.deadline <= last ? "間近" : r.due === "-" ? "期限未定" : "後日";
      const ids = new Set(cases.map(r => r.id));
      const trace = log.filter(r => r.stamp <= today && ids.has(r.id)).sort((a, b) => a.stamp - b.stamp);
      return {
        title: v.today + " 時点の引き継ぎ",
        metrics: [["未完了", open.length + "件"], ["期限超過", open.filter(r => r.deadline < today).length + "件"], ["完了", (cases.length - open.length) + "件"]],
        tasks: open.map(r => r.id + "　" + r.owner + "　" + r.action),
        tables: [
          table("対応する案件", ["優先度", "期限", "担当", "案件", "状態", "内容"], open.map(r => [priority(r), r.due, r.owner, r.id, r.state, r.action])),
          table("対象案件の履歴（前任者を含む）", ["案件", "記録日", "担当", "状態", "期限", "内容"], trace.map(r => [r.id, r.date, r.owner, r.state, r.due, r.action])),
        ],
        note: "確認日までの最新行を使用し、同じ日付なら下の行を優先します。チェックだけでは完了になりません。台帳に完了行を追加し、必要に応じて作業を保存してください。",
      };
    },
  };

  const entrance = {
    id: "entrance-score", title: "入試配点の方式別換算", action: "方式ごとの得点を比べる",
    description: "模試の素点を複数の入試配点に換算し、高得点の選択科目と目標点との差を比べます。",
    keywords: "大学受験 共通テスト 傾斜配点 志望校 合計点 合格点 選択科目",
    fields: [
      area("marks", "科目、得点、満点", "科目名は空白とコロンを含めず、方式の欄と同じ表記にします。最大30科目。"),
      area("systems", "方式、必須科目と配点、選択候補、採用数、選択1科目の配点、目標点", "例　A,英語:200 数学:100,物理 化学,1,100,320　選択なしなら B,英語:100 数学:100,-,0,0,150　目標なしは - 。最大30方式。"),
    ],
    advanced: [
      select("rounding", "科目別の換算点", [["raw", "途中で丸めない"], ["floor", "科目ごとに小数点以下切り捨て"], ["nearest", "科目ごとに整数に四捨五入"]]),
    ],
    example: { marks: "英語,145,200\n数学,162,200\n国語,128,200\n物理,81,100\n化学,74,100", systems: "A方式,英語:200 数学:200,物理 化学,1,100,380\nB方式,英語:100 数学:250,物理 化学,2,100,435\nC方式,英語:100 数学:100 国語:100,-,0,0,225", rounding: "raw" },
    run(v) {
      const marks = new Map(parse(v.marks, "素点", 3, 30).map(([name, raw, full]) => {
        if (/[\s:：]/.test(name) || name === "-") throw new Error("科目名に空白・コロン・単独の - は使えません。");
        const max = integer(full, name + "の満点", 1, 100000);
        return [name, { score: integer(raw, name + "の得点", 0, max), max }];
      }));
      const details = [];
      const totals = parse(v.systems, "方式", 6, 30).map(([label, required, pool, rawCount, rawWeight, goal]) => {
        const seen = new Set();
        const convert = (name, weight) => {
          if (!marks.has(name) || seen.has(name)) throw new Error(label + "の科目「" + name + "」が未登録か重複しています。");
          seen.add(name);
          const { score, max } = marks.get(name);
          const raw = score * weight / max;
          const points = v.rounding === "floor" ? Math.floor(raw) : v.rounding === "nearest" ? Math.round(raw) : raw;
          return { name, weight, points, raw, score, max };
        };
        const fixed = required === "-" ? [] : required.split(/\s+/).map(token => {
          const pair = token.split(/[:：]/);
          if (pair.length !== 2) throw new Error("必須科目は 英語:100 の形式で指定してください。");
          return convert(pair[0], integer(pair[1], label + "の配点", 1, 100000));
        });
        const names = pool === "-" ? [] : pool.split(/\s+/);
        const count = integer(rawCount, label + "の採用数", names.length ? 1 : 0, names.length);
        const weight = integer(rawWeight, label + "の選択配点", count ? 1 : 0, count ? 100000 : 0);
        const choice = names.map(s => convert(s, weight)).sort((a, b) => b.raw - a.raw);
        const selected = choice.slice(0, count);
        const used = fixed.concat(selected);
        if (!used.length) throw new Error(label + "に採用する科目がありません。");
        const max = sum(used.map(s => s.weight));
        const score = sum(used.map(s => s.points));
        for (const s of [...fixed, ...choice]) {
          details.push([label, s.name, fixed.includes(s) ? "必須" : selected.includes(s) ? "採用" : "対象外", s.score + "/" + s.max, s.weight, round(s.points, 3)]);
        }
        const target = goal === "-" ? null : value(goal, "目標点", 0, max);
        return [label, selected.map(s => s.name).join("・") || "―", round(score, 3), max, round(score * 100 / max, 2), target ?? "―", target === null ? "―" : round(score - target, 3)];
      });
      return {
        title: "同じ素点での配点比較",
        bars: { title: "方式別の得点率", rows: totals.map(row => [row[0], row[4]]), unit: "%", minimumScale: 100 },
        tables: [
          table("方式別の結果", ["方式", "選択採用", "換算点", "満点", "得点率（%）", "目標", "目標との差"], totals),
          table("科目別の内訳（対象外は合計から除外）", ["方式", "科目", "区分", "素点", "配点", "換算点"], details),
        ],
        note: "各科目は得点×配点÷満点。選択は換算前の得点率が高い順、同率なら記載順。点数表示は小数第3位までです。例は架空の配点です。年度別の要項で条件を確認してください。合否は判定しません。",
      };
    },
  };

  // 係数を整数化することで、重解と実数解なしの判定を小数の丸めから守る。
  const scale = 10000;
  function coefficient(text) {
    const n = value(text, "係数", -1000, 1000);
    const scaled = Math.round(n * scale);
    if (scaled / scale !== n) throw new Error("係数は小数第4位までです。");
    return scaled;
  }

  function roots(a, b, c) {
    if (!a) return b ? [-c / b] : [];
    const d = b * b - 4 * a * c;
    if (d < 0) return [];
    if (!d) return [-b / (2 * a)];
    const q = -0.5 * (b + (b >= 0 ? Math.sqrt(d) : -Math.sqrt(d)));
    return [q / a, c / q].sort((x, y) => x - y);
  }

  const plot = {
    id: "function-plot", title: "関数グラフの板書作成", action: "グラフと交点を描く",
    description: "直線や放物線を重ねて描き、切片・頂点・交点と値の表を授業に使えます。",
    keywords: "二次関数 一次関数 グラフ 座標 交点 接線 放物線 SVG 作図",
    fields: [
      area("functions", "記号、a、b、c", "y = ax² + bx + c の係数。例　f,1,0,-4　記号は英字1文字。最大4本、係数は±1000以内で小数第4位まで。"),
      num("from", "xの最小値", -1000, 1000), num("to", "xの最大値", -1000, 1000),
    ],
    advanced: [
      num("steps", "値の表の分割数", 1, 100, { initial: "10", step: 1 }),
      select("dots", "グラフ上の交点・x切片", [["show", "点を打つ"], ["hide", "表示しない"]]),
    ],
    example: { functions: "f,1,-2,-3\ng,0,1,-3", from: "-3", to: "5", steps: "8", dots: "show" },
    run(v) {
      const x0 = value(v.from, "最小値", -1000, 1000);
      const x1 = value(v.to, "最大値", -1000, 1000);
      if (x1 - x0 < 0.0001 - 1e-12) throw new Error("xの幅は0.0001以上にしてください。");
      const steps = integer(v.steps || "10", "分割数", 1, 100);
      const fs = parse(v.functions, "関数", 4, 4).map(([name, ...coef]) => {
        if (!/^[a-zA-Z]$/.test(name)) throw new Error("記号には半角英字を1文字使ってください。");
        const [a, b, c] = coef.map(coefficient);
        const at = x => ((a * x + b) * x + c) / scale;
        return { name, a, b, c, at };
      });
      const inside = x => x >= x0 && x <= x1;
      const points = [];
      const intersections = [];
      const special = [];
      const coord = (x, y) => "(" + round(x, 8) + ", " + round(y, 8) + ")";
      function solve(f, g) {
        const a = f.a - (g?.a || 0), b = f.b - (g?.b || 0), c = f.c - (g?.c || 0);
        const label = f.name + " と " + (g?.name || "x軸");
        const xs = roots(a, b, c).filter(inside);
        if (!xs.length) intersections.push([label, !a && !b && !c ? "全域で一致" : "範囲内になし"]);
        for (const x of xs) {
          const y = g ? f.at(x) : 0;
          points.push([x, y]);
          intersections.push([label, coord(x, y)]);
        }
      }
      fs.forEach((f, i) => {
        solve(f);
        for (const g of fs.slice(i + 1)) solve(f, g);
        const x = f.a ? -f.b / (2 * f.a) : null;
        if (x !== null && inside(x)) special.push(x);
      });
      const samples = n => range(n + 1).map(i => i === n ? x1 : x0 + (x1 - x0) * i / n);
      const xs = [...samples(400), ...special, ...points.map(([x]) => x)].sort((a, b) => a - b);
      const series = fs.map(f => ({ label: f.name, points: xs.map(x => [x, f.at(x)]) }));
      return {
        title: "関数の比較　" + x0 + " ≦ x ≦ " + x1,
        curves: [{ title: "関数のグラフ", xLabel: "x", yLabel: "y", series, markers: v.dots === "hide" ? [] : points }],
        tables: [
          table("係数と特徴（定義域を制限する前）", ["記号", "a", "b", "c（y切片）", "頂点"], fs.map(f => {
            const x = -f.b / (2 * (f.a || 1));
            return [f.name, f.a / scale, f.b / scale, f.c / scale, f.a ? coord(x, f.at(x)) : "―"];
          })),
          table("表示範囲の交点", ["組", "座標"], intersections),
          table("値の表", ["x", ...fs.map(f => f.name + "(x)")], samples(steps).map(x => [round(x, 8), ...fs.map(f => round(f.at(x), 8))])),
        ],
        note: "y軸の範囲は自動調整し、縦横の縮尺は独立です。実数の交点を計算し、座標と値の表は小数第8位まで表示します。",
      };
    },
  };

  const closers = "、。，．！？）」』】〉》〕］";
  const openers = "（「『【〈《〔［";
  function typeset(text, height, width, indent) {
    const columns = [];
    let joins = 0;
    const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja") : null;
    const split = s => segmenter ? Array.from(segmenter.segment(s), x => x.segment) : Array.from(s);
    let length = 0;
    for (const line of text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")) {
      const chars = split(line.replaceAll("\t", "　"));
      length += chars.length;
      let column = indent && chars.length && !/^[ 　「『]/.test(line) ? ["　"] : [];
      columns.push(column);
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (column.length === height && closers.includes(ch) && split(column.at(-1)).length === 1) {
          column[height - 1] += ch;
          joins++;
          continue;
        }
        if (column.length === height || (column.length === height - 1 && openers.includes(ch) && i + 1 < chars.length)) {
          column = [];
          columns.push(column);
        }
        column.push(ch);
      }
    }
    const pages = range(Math.ceil(columns.length / width)).map(i => columns.slice(i * width, (i + 1) * width));
    return { pages, joins, length };
  }

  const grid = {
    id: "writing-grid", title: "縦書き原稿用紙の作成", action: "原稿用紙に割り付ける",
    description: "作文を縦書きのマス目に流し込み、改行や句読点を反映した必要枚数を確認して印刷します。",
    keywords: "作文 小論文 縦書き 400字 便箋 原稿用紙 書写 国語",
    fields: [
      area("body", "作文の本文", "改行で次の行へ。空欄なら練習用の白紙を印刷できます。最大4,000文字、20枚まで。", { rows: 7, optional: true, maxLength: 4000, preserveWhitespace: true }),
      select("format", "用紙の形式", [["20", "400字（20字×20行）"], ["15", "300字（20字×15行）"], ["10", "200字（20字×10行）"]]),
    ],
    advanced: [
      input("heading", "枠外の見出し", { maxLength: 24 }),
      num("limit", "指定枚数（白紙の場合は印刷枚数）", 1, 20, { initial: "1", step: 1 }),
      select("indent", "段落の字下げ", [["auto", "行頭を1マス空ける（空白・かぎ括弧で始まる段落を除く）"], ["manual", "入力どおり"]]),
    ],
    example: {
      body: "私が好きな場所は、駅前の小さな図書館だ。\n「次は、どんな本を読みたい？」\n司書さんのこの一言で、私は初めて科学の本を手に取った。\n身近な道具の仕組みがわかるたび、見慣れた街が少し違って見える。今では、気になったことを一つメモしてから図書館へ向かう。",
      format: "20", heading: "作文練習　私の好きな場所", limit: "1", indent: "auto",
    },
    run(v) {
      const width = integer(v.format, "行数", 10, 20);
      if (![10, 15, 20].includes(width)) throw new Error("用紙の形式を指定してください。");
      const limit = integer(v.limit || "1", "指定枚数", 1, 20);
      const height = 20;
      const text = v.body || "";
      if (text.length > 4000 || (v.heading || "").length > 24) throw new Error("本文は4,000文字、見出しは24文字までです。");
      const { pages, length, joins } = text.trim() ? typeset(text, height, width, v.indent !== "manual") :
        { pages: range(limit).map(() => []), length: 0, joins: 0 };
      if (pages.length > 20) throw new Error("20枚を超えました。本文を分けてください。");
      return {
        title: "縦書き原稿用紙（" + height * width + "字詰め）",
        metrics: [["本文（改行を除く）", length + "字"], ["用紙", pages.length + "枚"], ["指定枚数", pages.length > limit ? (pages.length - limit) + "枚超過" : "範囲内"]],
        text: "印刷すると原稿用紙だけを出力します。句読点などを前の文字と同じマスに入れた箇所は" + joins + "件です。",
        manuscript: { pages, heading: v.heading || "", height, width },
        tables: [table("ページ別の使用状況", ["枚目", "使用行", "使用マス", "残りの空行"], pages.map((p, i) => [i + 1, p.length, sum(p.map(line => line.length)), width - p.length]))],
        note: "1文字1マスを基本とし、行末の開き括弧と次行頭の句読点・閉じ括弧を簡易調整します。連続する記号や英数字の扱いは提出先の指定と照合してください。",
      };
    },
  };

  const tools = [lesson, homework, pairs, rubric, handover, plot, entrance, grid];
  if (node) module.exports = tools;
  else window.manabi.teaching = tools;
})();
