(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows, day, iso, round } =
    node ? require("./common.js") : window.manabi.common;

  const sum = numbers => numbers.reduce((a, b) => a + b, 0);
  const integer = (raw, label, min, max) => value(raw, label, min, max, true);
  const optional = { optional: true };
  const yen = n => `${n.toLocaleString("ja-JP")} 円`;

  function columns(raw, label, min, max = min, limit = 100) {
    return rows(raw, label, limit).map((line, i) => {
      const parts = line.split(line.includes("\t") ? "\t" : /[,，]/).map(cell => cell.trim());
      if (parts.length < min || parts.length > max || parts.includes("")) {
        throw new Error(`${label}の${i + 1}行目の列数や空欄を確認してください。`);
      }
      return parts;
    });
  }

  function distinct(list, label) {
    if (list.includes("") || new Set(list).size !== list.length) throw new Error(`${label}に空欄か重複があります。`);
    return list;
  }

  function names(text, label) {
    return distinct(text.split(/[|｜]/).map(s => s.trim()), label);
  }

  function selectValue(raw, options, label) {
    if (!options.includes(raw)) throw new Error(`${label}を選び直してください。`);
    return raw;
  }

  function code(id) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(id)) throw new Error("IDは英数字で始め、英数字・ハイフン・下線の20文字以内にしてください。");
    return id;
  }

  function credits(v) {
    // 区分ごとの小数の和で誤判定しないよう、単位数は100倍して比較する。
    function units(raw) {
      const n = value(raw, "単位数", 0, 1000);
      if (Math.round(n * 100) / 100 !== n) throw new Error("単位数は小数第2位までにしてください。");
      return Math.round(n * 100);
    }
    const target = units(v.total);
    if (!target) throw new Error("必要総単位数は0より大きい値を指定してください。");
    const groups = new Map();
    for (const [name, low, earned, pending, cap] of columns(v.credits, "区分", 4, 5, 50)) {
      if (groups.has(name)) throw new Error("区分名が重複しています。");
      const minimum = units(low);
      const limit = !cap || cap === "-" ? Infinity : units(cap);
      if (minimum > limit) throw new Error(`${name}の必要単位数が算入上限を超えています。`);
      groups.set(name, { minimum, earned: units(earned), pending: units(pending), limit, plan: 0 });
    }
    if (v.planned) {
      const plan = columns(v.planned, "追加履修", 2);
      distinct(plan.map(row => row[0]), "追加履修の区分");
      for (const [name, amount] of plan) {
        if (!groups.has(name)) throw new Error(`追加履修の「${name}」が区分にありません。`);
        groups.get(name).plan = units(amount);
      }
    }
    const subjects = v.compulsory ? columns(v.compulsory, "必修科目", 2) : [];
    distinct(subjects.map(row => row[0]), "必修科目名");
    const states = ["修得済", "履修中", "予定", "未履修"];
    for (const [, status] of subjects) {
      if (!states.includes(status)) throw new Error(`必修科目の状態は${states.join("・")}のいずれかです。`);
    }
    const passes = ["修得済のみ", "履修中も修得", "追加予定も修得"];
    const totals = [0, 0, 0];
    const gaps = [0, 0, 0];
    const tasks = [];
    const detail = [];
    for (const [name, { minimum, earned, pending, limit, plan }] of groups) {
      const raw = earned + pending + plan;
      const counted = [earned, earned + pending, raw].map(n => Math.min(n, limit));
      counted.forEach((n, i) => {
        totals[i] += n;
        gaps[i] += Math.max(0, minimum - n);
      });
      const shortage = Math.max(0, minimum - counted[2]);
      if (shortage) tasks.push(`${name}であと${shortage / 100}単位を確保する`);
      detail.push([name, minimum / 100, ...counted.map(n => n / 100), shortage / 100, (raw - counted[2]) / 100]);
    }
    const impossible = sum([...groups.values()].map(g => g.limit)) < target;
    const cases = passes.map((label, i) => {
      const overall = Math.max(0, target - totals[i]);
      const missing = subjects.filter(([, status]) => states.indexOf(status) > i).length;
      const minimum = impossible ? "到達不可" : Math.max(overall, gaps[i]) / 100;
      return [label, totals[i] / 100, overall / 100, gaps[i] / 100, minimum, subjects.length ? missing : "未入力"];
    });
    if (impossible) tasks.push("全区分の算入上限と必要総単位数を履修要項で再確認する");
    else if (cases[2][2] > cases[2][3]) tasks.push(`区分不足を埋めた上でさらに${round(cases[2][2] - cases[2][3])}単位を確保する`);
    for (const [name, status] of subjects) if (status !== "修得済") tasks.push(`必修「${name}」の修得を確認する`);
    const tables = [
      table("履修状況ごとの不足", ["条件", "算入合計", "総数不足", "区分不足計", "追加の下限", "未充足の必修科目数"], cases),
      table("区分別の算入単位", ["区分", "必要", "修得済", "履修中込み", "予定込み", "予定後の不足", "上限超過分"], detail),
    ];
    if (subjects.length) tables.push(table("必修科目の確認", ["科目", "状態"], subjects));
    return {
      title: impossible ? "算入上限の合計が必要総数に届きません" : "修得済・履修中・予定の3段階で点検",
      metrics: [["必要総数", `${target / 100} 単位`], ["予定後の算入", `${cases[2][1]} 単位`], ["予定後の追加下限", impossible ? "再確認" : `${cases[2][4]} 単位`]],
      tables, tasks, bars: { title: "条件別の算入単位数", unit: "単位", rows: cases.map(([label, count]) => [label, count]) },
      note: "区分の不足を埋めた単位は総数にも算入するため、両方の不足の大きい方が追加単位の下限です。必修科目は別に点検し、単位を加算しません。区分間の重複や振替を除いた値を使い、正式な卒業判定は所属先で確認してください。",
    };
  }

  function dependencies(text) {
    return text === "-" ? [] : names(text, "前提の一覧");
  }

  // 依存先から順に確定する。循環時には、修正するべき箇所を経路で示す。
  function orderOf(graph, goals, done = new Set()) {
    const seen = new Set(done);
    const path = [];
    const ordered = [];
    function visit(name) {
      if (seen.has(name)) return;
      if (!graph.has(name)) throw new Error(`「${name}」が一覧にありません。`);
      const start = path.indexOf(name);
      if (start >= 0) throw new Error("前提が循環しています。「" + [...path.slice(start), name].join(" → ") + "」");
      path.push(name);
      const item = graph.get(name);
      item.requires.forEach(visit);
      path.pop();
      ordered.push(item);
      seen.add(name);
    }
    goals.forEach(visit);
    return ordered;
  }

  function prerequisites(v) {
    const courses = new Map();
    const terms = ["前期", "後期"];
    const first = selectValue(v.firstTerm, terms, "開始学期");
    const term = index => terms[(index + terms.indexOf(first)) % 2];
    for (const [name, offered, before] of columns(v.courses, "科目", 3)) {
      if (courses.has(name) || name === "-" || /[|｜]/.test(name)) throw new Error("科目名が重複しているか、区切り用の記号を含んでいます。");
      if (![...terms, "毎期"].includes(offered)) throw new Error("開講時期は前期・後期・毎期のいずれかです。");
      courses.set(name, { name, offered, requires: dependencies(before) });
    }
    const done = new Set(v.done ? names(v.done, "修得済科目") : []);
    const targets = v.goals ? names(v.goals, "目標科目") : [...courses.keys()];
    for (const entry of courses.values()) {
      for (const required of entry.requires) {
        if (!courses.has(required) && !done.has(required)) throw new Error(`前提科目「${required}」の開講情報か修得状況を入力してください。`);
      }
    }
    const order = orderOf(courses, targets, done);
    const limit = v.termLimit ? integer(v.termLimit, "残り学期数", 1, 200) : null;
    const scheduled = new Map();
    const plan = new Map();
    for (const course of order) {
      const ready = Math.max(0, ...course.requires.map(name => (scheduled.get(name) ?? -1) + 1));
      const index = ready + Number(course.offered !== "毎期" && course.offered !== term(ready));
      scheduled.set(course.name, index);
      if (!plan.has(index)) plan.set(index, []);
      plan.get(index).push(course.name);
    }
    const end = Math.max(-1, ...scheduled.values()) + 1;
    const timeline = Array.from({ length: end }, (_, i) => [
      i + 1, term(i), (plan.get(i) || []).join("、") || "開講待ち", limit && i >= limit ? "期限外" : "―",
    ]);
    const check = targets.map(name => [name, done.has(name) ? "修得済" : `${scheduled.get(name) + 1}学期目の${term(scheduled.get(name))}`]);
    const tables = [table("目標科目の最短履修時期", ["科目", "履修時期"], check)];
    if (end) {
      tables.unshift(table("開始学期からの履修順", ["学期目", "時期", "履修科目", "期限"], timeline));
      tables.push(table("前提科目の点検", ["科目", "開講時期", "今後必要な前提科目", "修得済みの前提科目"],
        order.map(c => [c.name, c.offered, c.requires.filter(name => !done.has(name)).join("、") || "―",
          c.requires.filter(name => done.has(name)).join("、") || "―"])));
    }
    return {
      title: end ? "開講時期を考慮した最短の履修順" : "目標科目は修得済みです",
      metrics: [["要履修", `${order.length} 科目`], ["所要学期", `${end} 学期`], ["残り学期との差", limit ? `${limit - end} 学期` : "未指定"]],
      tables, tasks: timeline.flatMap(([n, period]) => (plan.get(n - 1) || []).map(name => `${n}学期目の${period}に「${name}」を履修する`)),
      note: "全ての前提科目を前学期までに修得し、開講が毎年同じと仮定します。同時履修の上限、時間割の重複、不合格、抽選は考慮しません。残り学期との差が負なら予定を超えます。",
    };
  }

  function citations(v) {
    const mode = selectValue(v.style, ["number", "key", "latex"], "引用形式");
    const offset = integer(v.firstLine || "1", "最初の行番号", 1, 100000);
    const refs = new Map();
    const used = new Map();
    function key(raw) {
      const id = raw.trim();
      const valid = mode === "number" ? /^[1-9]\d{0,5}$/.test(id) : /^[a-zA-Z0-9][a-zA-Z0-9_:.+-]{0,59}$/.test(id);
      if (!valid) throw new Error("選んだ引用形式に合わせて文献の識別子を確認してください。");
      return id;
    }
    for (const [i, line] of rows(v.references, "文献一覧", 200).entries()) {
      const cut = line.includes("\t") ? line.indexOf("\t") : line.search(/[,，]/);
      const entry = line.slice(cut + 1).trim();
      if (cut < 1 || !entry) throw new Error(`文献一覧の${i + 1}行目は「識別子,文献情報」の形式にしてください。`);
      const id = key(line.slice(0, cut));
      if (!refs.has(id)) refs.set(id, []);
      refs.get(id).push(entry);
    }
    if (typeof v.body !== "string" || !v.body.trim() || v.body.length > 60000) throw new Error("本文を1〜60,000文字で入力してください。");
    const lines = v.body.split(/\r\n?|\n/);
    if (v.stopAt) {
      const stop = lines.findIndex(s => s.trim() === v.stopAt.trim());
      if (stop < 1) throw new Error("照合を終える見出しを、本文中の独立した行に合わせてください。");
      lines.length = stop;
    }
    let total = 0;
    function record(id, line) {
      if (!used.has(id)) used.set(id, []);
      used.get(id).push(line);
      total++;
      if (total > 3000 || used.size > 200) throw new Error("本文の引用は延べ3,000件、異なる識別子は200件までです。");
    }
    const pattern = mode === "latex" ? /\\cite\{([^{}]*)\}/g : /\[([^[\]]*)\]/g;
    lines.forEach((line, i) => {
      for (const match of line.matchAll(pattern)) {
        for (const token of match[1].split(/[,，]/)) {
          const range = mode === "number" && /^(\d+)\s*[-–〜]\s*(\d+)$/.exec(token.trim());
          if (range) {
            const lo = Number(key(range[1]));
            const hi = Number(key(range[2]));
            if (lo > hi || hi - lo > 199) throw new Error(`${offset + i}行目の引用範囲を昇順で200件以内にしてください。`);
            for (let n = lo; n <= hi; n++) record(String(n), offset + i);
          } else record(key(token), offset + i);
        }
      }
    });
    const issues = [];
    const list = [];
    for (const id of new Set([...used.keys(), ...refs.keys()])) {
      const citations = used.get(id) || [];
      const entries = refs.get(id) || [];
      const flags = [];
      if (!entries.length) flags.push("文献情報なし");
      if (entries.length > 1) flags.push("識別子重複");
      if (!citations.length) flags.push("本文未引用");
      if (flags.length) issues.push([id, flags.join("・"), citations[0] || "―", entries.length]);
      const positions = [...new Set(citations)].join("、") || "―";
      list.push([id, citations.length, positions, entries.join("\n") || "―"]);
    }
    const tables = [table("引用の対応表", ["識別子", "引用回数", "本文の行", "文献情報"], list)];
    if (issues.length) tables.unshift(table("確認が必要な項目", ["識別子", "状況", "初出行", "登録数"], issues));
    return {
      title: issues.length ? "本文と文献一覧に確認項目があります" : "検出した引用と文献一覧の識別子が一致しました",
      metrics: [["延べ引用数", total], ["引用した文献", used.size], ["要確認の識別子", issues.length]],
      tables, tasks: issues.map(([id, flag]) => `${id}　${flag}を確認する`),
      note: "選択した形式で同じ行内に閉じた引用だけを読み取ります。脚注や書式の崩れ、引用内容の正確さ、文献の実在は確認しません。",
    };
  }

  function weekdays(text) {
    const set = new Set(text.replace(/[\s,，、]/g, ""));
    if ([...set].some(ch => !"日月火水木金土".includes(ch))) throw new Error("曜日は「月水金」のように指定してください。");
    return set;
  }

  const weekday = d => "日月火水木金土"[((d + 4) % 7 + 7) % 7];
  function dates(text) {
    return new Set(text ? text.split(/[\s,，、]+/).map(s => day(s)) : []);
  }

  function criticalPath(v) {
    const graph = new Map();
    for (const [name, owner, raw, before] of columns(v.jobs, "工程", 4, 4, 60)) {
      if (graph.has(name) || name === "-" || /[|｜]/.test(name)) throw new Error("工程名の重複と区切り用の記号を確認してください。");
      graph.set(name, { name, owner: code(owner), length: integer(raw, "作業日数", 1, 100), requires: dependencies(before), after: [] });
    }
    const jobs = orderOf(graph, [...graph.keys()]);
    for (const job of jobs) {
      const parents = job.requires.map(name => graph.get(name));
      parents.forEach(parent => parent.after.push(job));
      job.start = Math.max(0, ...parents.map(p => p.end));
      job.end = job.start + job.length;
      job.predecessor = parents.find(p => p.end === job.start);
    }
    const length = Math.max(...jobs.map(j => j.end));
    for (const job of [...jobs].reverse()) {
      const latestEnd = Math.min(length, ...job.after.map(child => child.latest));
      job.latest = latestEnd - job.length;
      job.slack = job.latest - job.start;
    }
    const skip = weekdays(v.skip || "");
    if (skip.size === 7) throw new Error("作業できる曜日を1日以上残してください。");
    const off = dates(v.holidays);
    const days = [];
    for (let d = day(v.start); days.length < length; d++) {
      if (!skip.has(weekday(d)) && !off.has(d)) days.push(d);
    }
    const finish = days.at(-1);
    const path = [];
    for (let job = jobs.find(j => j.end === length); job; job = job.predecessor) path.unshift(job.name);
    const overlaps = [];
    jobs.sort((a, b) => a.start - b.start);
    jobs.forEach((a, i) => {
      for (const b of jobs.slice(i + 1)) {
        if (b.start >= a.end) break;
        if (b.owner === a.owner) overlaps.push([a.owner, a.name, b.name, iso(days[b.start])]);
      }
    });
    const plan = jobs.map(j => [j.name, j.owner, iso(days[j.start]), iso(days[j.end - 1]), iso(days[j.latest]), j.slack, j.slack ? "―" : "重要"]);
    const tables = [table("最早日程と遅らせられる作業日数", ["工程", "担当", "開始", "完了", "最遅開始", "余裕", "区分"], plan)];
    if (overlaps.length) tables.push(table("担当が重なる工程", ["担当", "工程1", "工程2", "重複開始日"], overlaps));
    return {
      title: "グループ課題の最短工程",
      text: `クリティカルパスの一例\n${path.join(" → ")}`,
      metrics: [["最短作業日数", `${length} 日`], ["最短完了日", iso(finish)],
        ["締切までの暦日差", v.deadline ? `${day(v.deadline) - finish} 日` : "未指定"], ["担当重複", `${overlaps.length} 組`]],
      tables, tasks: plan.map(([name, owner, , end]) => `${end}までに ${owner} が「${name}」を完了する`),
      events: plan.map(([name, owner, start, date]) => ({ date, title: `完了予定　${name}`, description: `担当 ${owner}、開始予定 ${start}` })),
      note: "前の工程を終えた次の作業日から着手します。余裕0の全工程を重要と表示します。最遅開始は最短完了日を守る場合の値です。締切までの暦日差が負なら超過です。同じ担当の並行作業は警告のみで日程をずらしません。",
    };
  }

  // 端数が大きい順に1ずつ配分する。同じ端数なら入力の順を優先する。
  function allocate(total, weights) {
    const denominator = sum(weights);
    const portions = weights.map(w => Math.floor(w * total / denominator));
    const remainder = total - sum(portions);
    const order = weights.map((w, i) => ({ i, rest: w * total % denominator })).sort((a, b) => b.rest - a.rest);
    for (const { i } of order.slice(0, remainder)) portions[i]++;
    return portions;
  }

  function parseSeconds(raw) {
    const text = raw.normalize("NFKC");
    const match = /^(\d{1,3}):([0-5]\d)$/.exec(text);
    return integer(match ? Number(match[1]) * 60 + Number(match[2]) : text, "実測時間", 1, 18000);
  }

  function elapsed(seconds) {
    return `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒`;
  }

  function rehearsal(v) {
    const minutes = integer(v.minutes, "発表枠", 1, 300);
    const reserve = integer(v.reserve || "0", "質疑時間", 0, minutes - 1);
    const buffer = integer(v.buffer || "0", "予備時間", 0, 1800);
    const use = selectValue(v.pace || "last", ["last", "slowest"], "使用するタイム");
    const target = (minutes - reserve) * 60 - buffer;
    if (target <= 0) throw new Error("質疑と予備時間を引いた発表時間を確保してください。");
    const parts = columns(v.sections, "発表の構成", 3, 7, 40).map(([name, length, ...times]) => ({
      name, length: integer(length, "原稿文字数", 0, 100000), times: times.map(parseSeconds),
    }));
    distinct(parts.map(part => part.name), "項目名");
    const count = parts[0].times.length;
    if (parts.some(p => p.times.length !== count)) throw new Error("すべての項目でリハーサル回数をそろえてください。");
    const trials = Array.from({ length: count }, (_, i) => sum(parts.map(part => part.times[i])));
    const basis = parts.map(p => use === "slowest" ? Math.max(...p.times) : p.times.at(-1));
    const fixed = sum(parts.map((p, i) => p.length ? 0 : basis[i]));
    const speech = target - fixed;
    if (speech < 0 || (!speech && parts.some(p => p.length))) throw new Error("実演など原稿0字の時間を短くするか、発表枠を広げてください。");
    const spoken = basis.map((s, i) => parts[i].length ? s : 0);
    const speechTime = sum(spoken);
    const allocated = speechTime > speech ? allocate(speech, spoken) : spoken;
    let cumulative = 0;
    let totalCut = 0;
    const tasks = [];
    const detail = parts.map(({ name, length }, i) => {
      const seconds = length ? allocated[i] : basis[i];
      if (!seconds) throw new Error("調整後に0秒の項目があります。構成や予備時間を見直してください。");
      const chars = Math.floor(length * seconds / basis[i]);
      const cut = length - chars;
      totalCut += cut;
      cumulative += seconds;
      if (cut) tasks.push(`「${name}」を約${cut}字短くし、${elapsed(seconds)}以内で再計測する`);
      return [name, elapsed(basis[i]), elapsed(seconds), elapsed(cumulative), length, chars, cut];
    });
    return {
      title: totalCut ? "原稿を短くする目安" : "設定した発表時間に収まります",
      metrics: [["本編の上限", elapsed(target)], ["試算の基準", elapsed(sum(basis))], ["短縮目標", elapsed(Math.max(0, sum(basis) - target))],
        ["削減の目安", `${totalCut} 字`]],
      tables: [table("項目別の推敲案", ["項目", "実測基準", "目標", "累計", "原稿字数", "目標字数", "削減字数"], detail),
        table("リハーサル実績", ["回", "実測合計", "上限との差（秒）"], trials.map((s, i) => [i + 1, elapsed(s), s - target]))],
      tasks, note: "上限との差が正なら時間超過です。原稿0字の実演は時間を固定し、ほかの項目を基準時間に比例して短縮します。話す速さや間の取り方で所要時間は変わるため、修正後に再計測してください。",
    };
  }
  function commuter(v) {
    const from = day(v.start);
    const through = day(v.end);
    if (through < from || through - from >= 366) throw new Error("利用期間は初日を含む366日以内にしてください。");
    const fare = integer(v.fare, "都度の片道運賃", 1, 100000);
    const price = integer(v.price, "定期代", 1, 10000000);
    const extra = integer(v.uncovered || "0", "区間外運賃", 0, fare);
    const active = weekdays(v.weekdays || "");
    if (!active.size) throw new Error("通学する曜日を入力してください。");
    const absent = dates(v.absent);
    const additional = new Map();
    if (v.extraTrips) {
      for (const [date, count] of columns(v.extraTrips, "追加乗車", 2, 2, 366)) {
        const d = day(date);
        if (additional.has(d)) throw new Error("追加乗車は日付ごとに合計してください。");
        additional.set(d, integer(count, "追加乗車数", 1, 20));
      }
    }
    if ([...absent, ...additional.keys()].some(d => d < from || d > through)) throw new Error("休みと追加乗車日は利用期間内で指定してください。");
    const saving = fare - extra;
    const boundary = saving ? Math.ceil(price / saving) : null;
    const months = new Map();
    const detail = [];
    let count = 0;
    let reached;
    for (let d = from; d <= through; d++) {
      const date = iso(d);
      const normal = active.has(weekday(d)) && !absent.has(d) ? 2 : 0;
      const add = additional.get(d) || 0;
      const rides = normal + add;
      const month = date.slice(0, 7);
      months.set(month, (months.get(month) || 0) + rides);
      if (!rides) continue;
      count += rides;
      if (boundary && count >= boundary && !reached) reached = date;
      detail.push([date, weekday(d), normal, add, count, count * saving - price]);
    }
    const difference = count * saving - price;
    const tables = [
      table("期間全体の費用", ["支払方法", "定期代", "乗車ごとの合計", "総額（円）"],
        [["都度払い", 0, count * fare, count * fare], ["定期利用", price, count * extra, price + count * extra]]),
      table("月別の利用見込み", ["月", "片道回数", "都度払い（円）", "定期区間外（円）"],
        [...months].map(([month, rides]) => [month, rides, rides * fare, rides * extra])),
    ];
    if (detail.length) tables.push(table("乗車日と累計差額", ["日付", "曜日", "通常", "追加", "累計回数", "定期で浮く金額（円）"], detail));
    return {
      title: difference ? `${difference > 0 ? "定期" : "都度払い"}が${yen(Math.abs(difference))}安くなります` : "定期と都度払いが同額です",
      metrics: [["片道利用", `${count} 回`], ["定期が割高でなくなる回数", boundary ? `片道${boundary}回` : "到達不可"], ["到達予定日", reached || "期間内になし"]],
      bars: { title: "利用期間の総額", rows: [["都度払い", count * fare], ["定期利用", price + count * extra]], unit: "円" },
      tables, note: "通常の通学日は往復2回です。休みの日も追加乗車は数えます。累計差額は都度払い総額から定期代と区間外運賃を引いた額です。実際の料金・通学定期の対象区間・有効期間は交通機関で確認してください。",
    };
  }

  function splitExpenses(v) {
    const participants = names(v.members || "", "参加者").map(code);
    if (participants.length > 30) throw new Error("参加者は30人以内にしてください。");
    const accounts = new Map(participants.map(id => [id, { paid: 0, due: 0, moved: 0 }]));
    function account(id) {
      if (!accounts.has(id)) throw new Error(`「${id}」は参加者一覧にありません。`);
      return accounts.get(id);
    }
    const totals = new Map();
    const detail = columns(v.expenses, "支出", 4, 4, 200).map(([label, payer, amount, members]) => {
      const cost = integer(amount, "支出金額", 1, 100000000);
      account(payer).paid += cost;
      const group = members === "全員" ? participants : names(members, "負担者");
      const ids = [];
      const weights = [];
      for (const member of group) {
        const fields = member.split("*");
        if (fields.length > 2) throw new Error("負担比は A*2 のように指定してください。");
        const [id, weight = "1"] = fields;
        ids.push(code(id));
        weights.push(integer(weight, "負担比", 1, 100));
      }
      distinct(ids, "負担者");
      const amounts = allocate(cost, weights);
      const distribution = ids.map((id, i) => {
        account(id).due += amounts[i];
        return `${id} ${amounts[i]}円`;
      });
      totals.set(label, (totals.get(label) || 0) + cost);
      return [label, payer, cost, distribution.join("、")];
    });
    if (v.transfers) {
      for (const [sender, recipient, amount] of columns(v.transfers, "精算済みの送金", 3)) {
        if (sender === recipient) throw new Error("送金者と受取者を分けてください。");
        const payment = integer(amount, "送金額", 1, 100000000);
        account(sender).moved += payment;
        account(recipient).moved -= payment;
      }
    }
    const plus = [];
    const minus = [];
    const balance = [...accounts].map(([id, { paid, due, moved }]) => {
      const net = paid - due + moved;
      if (net) (net > 0 ? plus : minus).push({ id, left: Math.abs(net) });
      return [id, paid, due, moved, net];
    });
    const transfers = [];
    let i = 0;
    let j = 0;
    while (i < plus.length && j < minus.length) {
      const payment = Math.min(plus[i].left, minus[j].left);
      transfers.push([minus[j].id, plus[i].id, payment]);
      plus[i].left -= payment;
      minus[j].left -= payment;
      if (!plus[i].left) i++;
      if (!minus[j].left) j++;
    }
    const spent = sum([...totals.values()]);
    const metrics = [["支出総額", yen(spent)], ["残る送金額", yen(sum(transfers.map(row => row[2])))], ["送金件数", transfers.length]];
    if (v.budget) metrics.push(["予算残高", yen(integer(v.budget, "予算", 0, 1e10) - spent)]);
    const tables = [
      table("参加者別の精算", ["ID", "立替額", "負担額", "送金済み差引", "差額（受取＋／支払−）"], balance),
      table("立替明細", ["費目", "立替者", "金額（円）", "負担の内訳"], detail),
      table("費目別の合計", ["費目", "合計（円）"], [...totals]),
    ];
    if (transfers.length) tables.unshift(table("これからの送金案", ["送金者", "受取者", "金額（円）"], transfers));
    return {
      title: transfers.length ? "立替と負担額を相殺した送金案" : "精算は完了しています",
      metrics, tables, tasks: transfers.map(([from, to, amount]) => `${from} から ${to} へ ${yen(amount)} の送金を確認する`),
      bars: { title: "参加者ごとの負担額", unit: "円", rows: balance.map(([id, , due]) => [id, due]) },
      note: "負担額の1円未満の端数は大きい順、同じなら負担者の記載順に1円ずつ加算します。送金済み差引は送った額から受け取った額を引いた値です。送金案は参加者順で、最少件数を保証しません。実際の送金は行いません。",
    };
  }

  function survey(v) {
    const mode = selectValue(v.denominator, ["people", "choices"], "割合の分母");
    const threshold = integer(v.pairMin || "2", "組み合わせの最小人数", 1, 500);
    const known = v.options ? names(v.options, "選択肢") : [];
    if (known.includes("?") || known.includes("-")) throw new Error("「?」「-」は回答状況の記号なので選択肢名には使えません。");
    const ids = new Set();
    const options = new Set(known);
    const groups = new Map();
    const pairs = new Map();
    function empty() {
      return { n: 0, valid: 0, total: 0, none: 0, votes: new Map() };
    }
    const all = empty();
    for (const [id, group, choices] of columns(v.answers, "回答", 3, 3, 500)) {
      if (group === "全体") throw new Error("「全体」は合計欄に使うため別のグループ名を入力してください。");
      if (ids.has(code(id))) throw new Error("重複した回答IDがあります。");
      ids.add(id);
      if (!groups.has(group)) groups.set(group, empty());
      if (groups.size > 15) throw new Error("グループは15区分までにしてください。");
      const current = groups.get(group);
      const selected = ["-", "?"].includes(choices) ? [] : names(choices, "回答");
      for (const choice of selected) {
        if (["-", "?"].includes(choice) || (known.length && !options.has(choice))) {
          throw new Error("未登録の選択肢か、ほかの回答と混在した「-」「?」があります。");
        }
        options.add(choice);
      }
      if (options.size > 30) throw new Error("選択肢は30種類以内にしてください。");
      for (const g of [all, current]) {
        g.n++;
        if (choices === "?") continue;
        g.valid++;
        if (!selected.length) g.none++;
        g.total += selected.length;
        for (const choice of selected) g.votes.set(choice, (g.votes.get(choice) || 0) + 1);
      }
      selected.sort();
      for (let i = 0; i < selected.length; i++) {
        for (const b of selected.slice(i + 1)) {
          const pair = `${selected[i]}|${b}`;
          pairs.set(pair, (pairs.get(pair) || 0) + 1);
        }
      }
    }
    function rate(count, base) {
      return base ? `${round(count * 100 / base, 1)}%` : "―";
    }
    const categories = [["全体", all], ...groups];
    const summary = categories.map(([label, g]) => [label, g.n, g.valid, g.n - g.valid, g.none, g.total]);
    const tables = [table("有効回答と無回答", ["グループ", "対象者", "有効", "無回答", "該当なし", "延べ選択数"], summary)];
    if (options.size) {
      const headers = ["選択肢", ...categories.map(([name]) => name)];
      const counts = [];
      const rates = [];
      for (const option of options) {
        counts.push([option, ...categories.map(([, g]) => g.votes.get(option) || 0)]);
        rates.push([option, ...categories.map(([, g]) => rate(g.votes.get(option) || 0, mode === "people" ? g.valid : g.total))]);
      }
      tables.push(table("選択人数のクロス集計", headers, counts),
        table(mode === "people" ? "有効回答者に占める割合" : "延べ選択数に占める割合", headers, rates));
    }
    const together = [...pairs].filter(([, n]) => n >= threshold).sort((a, b) => b[1] - a[1]);
    if (together.length) tables.push(table("同時に選ばれた項目", ["選択肢1", "選択肢2", "人数", "全有効回答者に占める割合"],
      together.map(([pair, count]) => [...pair.split("|"), count, rate(count, all.valid)])));
    return {
      title: "グループ別の複数回答集計",
      metrics: [["有効回答者", `${all.valid} 人`], ["無回答", `${all.n - all.valid} 人`], ["延べ選択数", all.total]],
      bars: { title: "全体の選択人数", rows: [...options].map(name => [name, all.votes.get(name) || 0]), unit: "人" },
      tables, note: "該当なしは有効回答に含め、無回答は除きます。有効回答者を分母にすると合計が100%を超える場合があります。分母が0の割合は「―」です。少人数の区分を公表する際は個人の特定に注意してください。",
    };
  }

  const tools = [
    {
      id: "credits-audit", title: "卒業単位の区分別点検", description: "修得済みと履修中の単位を区分ごとに点検し、履修案ごとの不足を調べます。",
      keywords: "大学 卒業要件 単位数 必修 進級 履修計画", action: "不足を点検する",
      fields: [
        num("total", "必要総単位数", 0.01, 1000),
        area("credits", "区分ごとの単位数", "区分,必要,修得済,履修中,算入上限。上限がなければ最後の列を省略。最大50区分、小数第2位まで。"),
      ],
      advanced: [
        area("planned", "追加で取る予定の単位", "区分,追加単位。履修中とは別に入力。", optional),
        area("compulsory", "必修科目の点検", "科目名,状態。修得済・履修中・予定・未履修から選びます。", optional),
      ],
      example: { total: "120", credits: "専門,60,50,6\n教養,20,26,2,24\n語学,8,8,0\n自由,0,18,2", planned: "専門,2\n自由,6", compulsory: "基礎演習,修得済\n卒業研究,予定\n実験実習,未履修" },
      run: credits,
    },
    {
      id: "prerequisites", title: "前提科目と履修順", description: "開講学期と前提科目をたどり、目標科目までの最短の履修順を組みます。",
      keywords: "履修登録 先修条件 履修条件 カリキュラム 単位", action: "履修順を組む",
      fields: [
        area("courses", "科目と開講時期", "科目,前期・後期・毎期,前提科目。前提なしは -、複数は | 区切り。100科目まで。"),
        select("firstTerm", "開始学期", [["前期", "前期"], ["後期", "後期"]]),
      ],
      advanced: [
        input("done", "修得済みの科目", { ...optional, hint: "例　基礎数学|統計入門" }),
        input("goals", "目標科目", { ...optional, hint: "複数は | で区切ります。空欄なら一覧の全科目。" }),
        num("termLimit", "卒業までの残り学期数", 1, 200, { ...optional, step: 1 }),
      ],
      example: { courses: "基礎数学,前期,-\n統計入門,毎期,-\nデータ解析,後期,基礎数学|統計入門\n応用演習,前期,データ解析", firstTerm: "前期", done: "基礎数学", goals: "応用演習", termLimit: "2" },
      run: prerequisites,
    },
    {
      id: "citation-check", title: "引用と参考文献の照合", description: "本文の引用箇所を探し、文献一覧の登録漏れや重複、未引用の文献を示します。",
      keywords: "レポート 卒論 引用番号 出典 LaTeX 研究", action: "引用を照合する",
      fields: [
        area("body", "本文", "同じ行の中で閉じた引用記号が対象です。最大60,000文字。", { rows: 6, maxLength: 60000, preserveWhitespace: true }),
        area("references", "文献一覧", "識別子,文献情報。括弧は付けず、例は「1,資料の名称」。200行まで。"),
        select("style", "引用形式", [["number", "番号 [1,3-5]"], ["key", "識別子 [refA,refB]"], ["latex", "LaTeX \\cite{refA,refB}"]]),
      ],
      advanced: [
        input("stopAt", "照合を終える見出し", { ...optional, hint: "例　参考文献。見出しと完全一致する行から後を除外します。" }),
        num("firstLine", "最初の行番号", 1, 100000, { ...optional, step: 1, initial: "1" }),
      ],
      example: { body: "調査の設計を比較した[1,2]。\n分析方法には先行例がある[2-3]。\n参考文献\n[4] 補足資料", references: "1,架空の調査報告 A\n2,調査票の設計例\n2,分析記録 B\n4,補足資料", style: "number", stopAt: "参考文献", firstLine: "1" },
      run: citations,
    },
    {
      id: "critical-path", title: "グループ課題の工程表", description: "作業の前後関係から最短完了日を計算し、遅らせられない工程と担当の重複を示します。",
      keywords: "クリティカルパス 共同研究 進捗 担当 期限 日程", action: "工程表を作る",
      fields: [
        input("start", "作業開始日", { type: "date" }),
        area("jobs", "工程と前提作業", "工程名,担当ID,作業日数,先行工程。前提なしは -、複数は | 区切り。60工程まで。", { rows: 5 }),
      ],
      advanced: [
        input("deadline", "締切", { ...optional, type: "date" }),
        input("skip", "作業しない曜日", { ...optional, hint: "例　土日。祝日は別に指定します。" }),
        area("holidays", "追加の休み", "例　2027-04-09。複数は改行またはカンマ区切り。", optional),
      ],
      example: { start: "2027-04-05", jobs: "設計,A,1,-\n調査,B,3,設計\n作図,B,2,設計\n執筆,C,2,調査|作図\n校正,A,1,執筆", deadline: "2027-04-14", skip: "土日", holidays: "2027-04-09" },
      run: criticalPath,
    },
    {
      id: "talk-rehearsal", title: "ゼミ発表のリハーサル", description: "実測タイムから発表の超過を確認し、項目ごとに原稿を何字削るか試算します。",
      keywords: "発表 原稿 プレゼン ゼミ スライド 質疑 時間", action: "推敲案を作る",
      fields: [
        num("minutes", "発表枠全体（分）", 1, 300, { step: 1 }),
        area("sections", "項目ごとの原稿と実測時間", "項目,原稿字数,1回目,2回目,…。各回は秒数か分:秒。1〜5回分、40項目まで。実演は0字。"),
      ],
      advanced: [
        num("reserve", "質疑時間（分）", 0, 299, { ...optional, step: 1 }),
        num("buffer", "予備時間（秒）", 0, 1800, { ...optional, step: 1 }),
        select("pace", "基準にする時間", [["last", "最終回の実測"], ["slowest", "各項目で最長の実測"]], optional),
      ],
      example: { minutes: "10", sections: "導入,400,1:30,1:15\n実演,0,90,80\n結果,1400,5:10,4:50\n結論,400,1:35,1:25", reserve: "2", buffer: "15", pace: "last" },
      run: rehearsal,
    },
    {
      id: "commuter-pass", title: "通学定期と都度運賃の比較", description: "通学日・休講・追加乗車を反映し、定期代を回収できる日と期間の差額を計算します。",
      keywords: "通学費 交通費 乗車 電車 大学 休み 定期券", action: "交通費を比べる",
      fields: [
        input("start", "定期の有効開始日", { type: "date" }), input("end", "有効最終日", { type: "date" }),
        input("weekdays", "通常の通学曜日", { hint: "例　月水金。各日1往復で数えます。" }),
        num("fare", "都度払いの片道運賃（円）", 1, 100000, { step: 1 }), num("price", "期間全体の定期代（円）", 1, 10000000, { step: 1 }),
      ],
      advanced: [
        area("absent", "休講などで往復しない日", "YYYY-MM-DD 形式で、改行かカンマ区切り。", optional),
        area("extraTrips", "追加の乗車", "日付,片道回数。休みを指定して片道1回だけ追加することもできます。", optional),
        num("uncovered", "定期利用時も払う片道運賃（円）", 0, 100000, { ...optional, step: 1 }),
      ],
      example: { start: "2027-04-01", end: "2027-04-30", weekdays: "月火木金", fare: "330", price: "8400", absent: "2027-04-06,2027-04-16", extraTrips: "2027-04-10,2", uncovered: "40" },
      run: commuter,
    },
    {
      id: "expense-split", title: "研究費の立替精算", description: "費目ごとに負担者と比率を決め、立替や精算済みの送金を差し引いて残額を求めます。",
      keywords: "共同研究 予算 割り勘 支払 経費 現金 立て替え", action: "精算案を作る",
      fields: [
        input("members", "参加者の匿名ID", { hint: "A|B|C のように | で区切ります。30人まで。" }),
        area("expenses", "支出と負担者", "費目,立替者,金額,負担者。全員・A|B・A*2|B のように指定。200行まで。"),
      ],
      advanced: [
        area("transfers", "すでに行った送金", "送金者,受取者,金額。支出と重複して入力しないでください。", optional),
        num("budget", "予算（円）", 0, 10000000000, { ...optional, step: 1 }),
      ],
      example: { members: "A|B|C", expenses: "用紙,A,1100,全員\n材料,B,2500,A*2|B\n用紙,C,420,B|C", transfers: "A,B,300", budget: "5000" },
      run: splitExpenses,
    },
    {
      id: "survey-cross", title: "複数回答のクロス集計", description: "アンケートの選択人数と割合をグループごとに比較し、同時に選ばれた組を調べます。",
      keywords: "調査 統計 回答率 複数選択 クロス表 無回答", action: "回答を集計する",
      fields: [
        area("answers", "匿名ID・グループ・選択肢", "ID,グループ,選択肢1|選択肢2。該当なしは -、無回答は ?。500人、15区分まで。", { rows: 6, maxLength: 40000 }),
        select("denominator", "割合の分母", [["people", "各区分の有効回答者数"], ["choices", "各区分の延べ選択数"]]),
      ],
      advanced: [
        input("options", "回答に使う選択肢の一覧", { ...optional, hint: "本|動画|演習 のように指定。0票の選択肢も集計します。最大30種類。" }),
        num("pairMin", "組み合わせの最小人数", 1, 500, { ...optional, step: 1, initial: "2" }),
      ],
      example: { answers: "P01,低学年,本|動画\nP02,低学年,動画|演習\nP03,低学年,-\nP04,高学年,演習|本\nP05,高学年,本|動画|演習\nP06,高学年,?", denominator: "people", options: "本|動画|演習|その他", pairMin: "2" },
      run: survey,
    },
  ];

  if (node) module.exports = tools;
  else window.manabi.college = tools;
})();
