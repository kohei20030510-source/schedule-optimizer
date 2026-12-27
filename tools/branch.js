(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, input, area, select, table, value, rows, day, time, clock, iso, round } =
    node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const dash = "―";
  const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const total = xs => xs.reduce((a, b) => a + b, 0);
  const yen = x => Math.round(x).toLocaleString("ja-JP") + "円";
  const integer = (s, loc, min, max) => value(s, loc, min, max, true);
  const count = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { step: 1, hint, initial: String(initial) });
  const real = (key, label, min, max, initial, hint = "") =>
    num(key, label, min, max, { hint, initial: String(initial) });
  const list = (key, label, hint, maxLength = 32000, size = 6) =>
    area(key, label, hint, { maxLength, rows: size });
  const weekday = n => "日月火水木金土"[((n + 4) % 7 + 7) % 7];
  const options = (key, label, items) => select(key, label, items.map(t => [t, t]));

  function register(spec, compute) {
    const controls = [...spec.fields, ...spec.advanced];
    function run(data) {
      const fields = {};
      for (const f of controls) {
        let raw = data[f.key];
        if (typeof raw === "string") raw = raw.trim();
        if (raw == null || raw === "") {
          if (!spec.advanced.includes(f) && !f.optional) throw new Error(f.label + "を入力してください。");
          raw = f.initial ?? f.options?.[0][0] ?? "";
        }
        if (f.type === "number") fields[f.key] = value(raw, f.label, f.min, f.max, f.step === 1);
        else {
          if (typeof raw !== "string" || raw.length > (f.maxLength ?? 10000)) throw new Error(f.label + "の長さを確認してください。");
          if (f.options && !f.options.some(([k]) => k === raw)) throw new Error(f.label + "の選択が不正です。");
          if (/[\0-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/u.test(raw)) throw new Error(f.label + "に制御文字が含まれます。");
          fields[f.key] = raw;
        }
      }
      return compute(fields);
    }
    tools.push({ ...spec, run });
  }
  function parse(raw, title, width, limit, convert) {
    return rows(raw, title, limit).map((line, index) => {
      const cells = line.split(line.includes("\t") ? "\t" : /[,，]/).map(cell => cell.trim());
      const loc = title + "の" + (index + 1) + "行目";
      if (cells.length !== width || cells.includes("")) throw new Error(loc + "は空欄を作らず、タブかカンマ区切りの" + width + "列です。");
      return convert(cells, loc, index);
    });
  }
  function code(s, loc) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,23}$/.test(s)) throw new Error(loc + "のIDは半角英数字で始まる英数字・下線・ハイフンの24文字以内です。");
    return s;
  }
  function name(s, loc) {
    if (!s || s.length > 24 || /[,，/／\t\r\n*]/.test(s) || s === "-") throw new Error(loc + "の名称は区切り記号や * を含まない1〜24文字です。");
    return s;
  }
  function unique(values, loc) {
    if (new Set(values).size !== values.length) throw new Error(loc + "が重複しています。");
    return values;
  }
  function split(s, loc, check = code) {
    return unique(s.split(/[/／]/).map(t => check(t.trim(), loc)), loc);
  }
  function indexBy(items, label) {
    const map = new Map(items.map(t => [t.id, t]));
    if (map.size !== items.length) throw new Error(label + "が重複しています。");
    return map;
  }
  function find(items, id, loc) {
    if (!items.has(id)) throw new Error(loc + "の「" + id + "」は未登録です。");
    return items.get(id);
  }

  // 整数容量・非負の単価から出発する最小費用最大流。逆辺を残し、先に決めた搬送や担当を差し替えられる。
  // ポテンシャルで残余グラフの辺費用を非負に保ち、毎回Dijkstra法で増加路を選ぶ。
  function network(n) {
    const graph = range(n, () => []);
    function edge(from, to, available, price) {
      const a = { from, to, left: available, price };
      const b = { from: to, to: from, left: 0, price: -price, back: a };
      a.back = b;
      graph[from].push(a);
      graph[to].push(b);
      return () => b.left;
    }
    function solve(start, end) {
      const potential = new Float64Array(n), done = new Uint8Array(n), distance = new Float64Array(n);
      let flow = 0;
      for (;;) {
        done.fill(0);
        distance.fill(Infinity);
        distance[start] = 0;
        const prior = Array(n);
        for (;;) {
          let x = -1, minimum = Infinity;
          for (let j = 0; j < n; j++) if (!done[j] && distance[j] < minimum) {
            x = j;
            minimum = distance[j];
          }
          if (x < 0) break;
          done[x] = 1;
          for (const e of graph[x]) {
            if (!e.left || done[e.to]) continue;
            const next = minimum + e.price + potential[x] - potential[e.to];
            if (next < distance[e.to]) {
              distance[e.to] = next;
              prior[e.to] = e;
            }
          }
        }
        if (!prior[end]) return { flow };
        for (let j = 0; j < n; j++) if (done[j]) potential[j] += distance[j];
        let units = Infinity;
        for (let e = prior[end]; e; e = prior[e.from]) units = Math.min(units, e.left);
        for (let e = prior[end]; e; e = prior[e.from]) {
          e.left -= units;
          e.back.left += units;
        }
        flow += units;
      }
    }
    return { edge, solve };
  }

  function transfer(v) {
    const product = name(v.product, "教材名");
    const schools = parse(v.stock, "校舎", 3, 50, ([id, current, demand], loc, index) => ({
      id: name(id, loc), current: integer(current, loc + "の在庫", 0, 100000),
      demand: integer(demand, loc + "の必要数", 0, 100000) + v.safety,
      index, incoming: 0, outgoing: 0, pending: 0,
    }));
    const byId = indexBy(schools, "校舎名");
    const source = schools.length, sink = source + 1;
    const graph = network(sink + 1);
    let deficit = 0;
    for (const s of schools) {
      const extra = s.current - s.demand;
      if (extra > 0) graph.edge(source, s.index, extra, 0);
      if (extra < 0) {
        graph.edge(s.index, sink, -extra, 0);
        deficit -= extra;
      }
    }
    const routes = parse(v.routes, "経路", 4, 400, ([from, to, cost, max], loc) => {
      const a = find(byId, from, loc), b = find(byId, to, loc);
      if (from === to) throw new Error(loc + "は別の校舎を指定してください。");
      const fee = integer(cost, loc + "の単価", 0, 100000), capacity = integer(max, loc + "の上限", 1, 100000);
      return { from, to, key: from + "/" + to, fee, capacity, a, b };
    });
    const keys = unique(routes.map(r => r.key), "同じ向きの経路");
    const closed = v.closed ? unique(parse(v.closed, "停止経路", 2, 400, ([a, b], loc) => {
      if (!keys.includes(a + "/" + b)) throw new Error(loc + "に対応する経路がありません。");
      return a + "/" + b;
    }), "停止経路") : [];
    // 残余グラフの単純路は校舎数以下の区間。単価が同じ経路では中継を減らして無料の循環を避ける。
    const scale = 2 * schools.length + 1;
    for (const r of routes) {
      r.closed = closed.includes(r.key);
      r.units = graph.edge(r.a.index, r.b.index, r.closed ? 0 : r.capacity, r.fee * scale + 1);
    }
    const { flow } = graph.solve(source, sink);
    for (const r of routes) {
      r.units = r.units();
      if (!r.units) continue;
      r.a.outgoing += r.units;
      r.b.incoming += r.units;
      r.b.pending++;
    }
    // 中継校は入荷を待って発送する。
    const cost = total(routes.map(r => r.units * r.fee));
    const shipments = [];
    const waiting = schools.filter(s => !s.pending);
    for (const s of waiting) {
      for (const r of routes) {
        if (r.a !== s || !r.units) continue;
        shipments.push([shipments.length + 1, product, r.from, r.to, r.units, r.fee, r.units * r.fee]);
        if (!--r.b.pending) waiting.push(r.b);
      }
    }
    if (waiting.length !== schools.length) throw new Error("無料経路が循環しています。不要な区間を停止してください。");
    const balances = schools.map(({ id, current, demand, incoming, outgoing }) => {
      const after = current + incoming - outgoing;
      return { id, current, demand, incoming, outgoing, after, lack: Math.max(0, demand - after) };
    });
    const links = routes.map(({ from, to, fee, capacity, units, closed }) => ({ from, to, fee, capacity, units, closed }));
    return {
      title: product + "の移送指示と校舎別の残数",
      metrics: [["移送で補える冊数", flow + " / " + deficit], ["移送後の不足", deficit - flow + "冊"], ["費用", yen(cost)]],
      exhibit: { balances, links, product },
      tables: [
        table("発送する順番（中継分を含む）", ["順", "教材", "発送", "受取", "冊数", "円/冊", "費用 円"], shipments),
        table("校舎別の受払", ["校舎", "在庫", "必要＋予備", "入荷", "発送", "移送後", "不足"],
          balances.map(s => [s.id, s.current, s.demand, s.incoming, s.outgoing, s.after, s.lack])),
        table("各区間の利用", ["発送", "受取", "冊数", "上限", "残枠", "状態"], links.map(l =>
          [l.from, l.to, l.units, l.capacity, l.closed ? 0 : l.capacity - l.units, l.closed ? "停止" : l.units === l.capacity ? "上限" : "利用可"])),
      ],
      note: "必要数と予備数を合わせた不足を最大限補い、次に費用を最小化します。余剰分だけを供出し、不足校でも他校への中継が可能です。区間別に1冊単位の費用を加算します。配送日数や一律の送料は別途確認してください。",
    };
  }
  register({
    id: "branch-transfer", title: "校舎間の教材移送と費用最適化",
    description: "不足校へ余剰教材を回し、直送と中継を含めた最安の移送順・配送料・残数を計算します。",
    keywords: "配送 在庫 余剰 最小費用流 配布 ネットワーク 教材融通", action: "移送経路を最適化",
    fields: [
      input("product", "教材名（1種類）", { maxLength: 24 }),
      list("stock", "校舎名、在庫、必要数", "例　駅前,40,20　50校まで。発送用の予備は詳細設定で加算します。"),
      list("routes", "発送校、受取校、単価（円／冊）、上限冊数", "例　駅前,中央,30,10　片道ずつ400経路まで。カンマかタブで区切ります。", 40000, 7),
    ],
    advanced: [
      count("safety", "各校で確保する予備（冊）", 0, 1000, 0),
      list("closed", "停止経路", "発送校、受取校を1行ずつ。結果で経路を選んで切り替えられます。", 32000, 3),
    ],
    example: {
      product: "中3数学・夏期演習", stock: "駅前,44,24\n西口,20,14\n中央,22,22\n南町,8,20\n北町,8,18",
      routes: "駅前,中央,20,14\n中央,南町,15,10\n中央,北町,30,8\n西口,北町,20,5\n駅前,南町,70,16\n駅前,北町,65,8\n西口,南町,80,5",
      safety: "0", closed: "",
    },
  }, transfer);

  // 同一額ごとに逓減する限界効果を比較する。最低額を満たした後は、次の1単位の効果順で最適になる。
  function budget(v) {
    if (Math.floor(v.budget / v.unit) > 3000) throw new Error("予算は3,000単位までです。配分単位を大きくしてください。");
    const money = v.goal === "増分利益";
    const response = (spend, half) => -Math.expm1(-Math.LN2 * spend / half);
    const schools = parse(v.schools, "校舎", 8, 60, ([id, spent, joined, half, lower, upper, seats, margin], loc) => {
      const price = integer(spent, loc + "の前回広告費", 1, 100000000);
      const students = integer(joined, loc + "の広告経由人数", 0, 10000);
      const h = integer(half, loc + "の半飽和額", 1, 100000000);
      const min = integer(lower, loc + "の下限", 0, 100000000);
      const max = integer(upper, loc + "の上限", min, 100000000);
      if (min % v.unit || max % v.unit) throw new Error(loc + "の下限・上限は配分単位の整数倍にしてください。");
      return { id: name(id, loc), price, students, half: h, min, max, allocated: min,
        limit: integer(seats, loc + "の空き", 0, 10000), margin: integer(margin, loc + "の1人分の粗利", 0, 10000000),
        peak: students / response(price, h) * v.factor / 100 };
    });
    indexBy(schools, "校舎名");
    let used = total(schools.map(s => s.min));
    if (used > v.budget) throw new Error("各校の最低広告費の合計が予算を超えています。");
    const reach = (s, x) => Math.min(s.limit, s.peak * response(x, s.half));
    function refresh(s) {
      s.forecast = reach(s, s.allocated);
      s.net = s.forecast * s.margin - s.allocated;
      s.extra = s.allocated >= s.max ? null : Math.max(0, reach(s, s.allocated + v.unit) - s.forecast);
      s.value = s.extra === null ? null : money ? s.extra * s.margin - v.unit : s.extra;
    }
    schools.forEach(refresh);
    let expected = total(schools.map(s => s.forecast));
    let net = total(schools.map(s => s.net));
    const trace = [[used, expected, net, "最低額"]];
    while (used + v.unit <= v.budget) {
      let next;
      for (const s of schools) {
        if (s.value > 0 && (!next || s.value > next.value)) next = s;
      }
      if (!next) break;
      used += v.unit;
      expected += next.extra;
      net += next.extra * next.margin - v.unit;
      next.allocated += v.unit;
      refresh(next);
      trace.push([used, expected, net, next.id]);
    }
    for (const s of schools) {
      s.curve = range(81, i => {
        const x = Math.round(Math.max(s.max, s.price) * i / 80);
        const f = reach(s, x);
        return [x, f, f * s.margin - x];
      });
    }
    return {
      title: v.goal + "で選ぶ広告配分案",
      metrics: [["使用額", yen(used)], ["未配分", yen(v.budget - used)], ["入塾見込", round(expected) + "人"], ["増分利益", yen(net)]],
      exhibit: { schools, trace, unit: v.unit, goal: v.goal },
      tables: [
        table("校舎別の広告配分と次の1単位の効果", ["校舎", "配分 円", "前回差 円", "入塾見込 人", "費用/人 円", "増分利益 円", "追加時の人数増", "追加時の利益増 円"],
          schools.map(s => [s.id, s.allocated, s.allocated - s.price, round(s.forecast, 3), s.forecast ? Math.round(s.allocated / s.forecast) : dash,
            Math.round(s.net), s.extra === null ? "上限" : round(s.extra, 4), s.extra === null ? "上限" : Math.round(s.extra * s.margin - v.unit)])),
        table("配分時点別の累積見込", ["広告費計 円", "入塾 人", "増分利益 円", "追加先"],
          trace.map(([x, a, b, id]) => [x, round(a, 3), Math.round(b), id])),
      ],
      note: "各校の前回実績1点と仮定した半飽和額を使い、効果が逓減する曲線を作ります。粗利から今回の広告費を引いた額を増分利益とします。空き枠や上限を守り、最低額以降は目的が改善する間だけ配分します。因果効果の推定や入塾の保証には使えません。",
    };
  }
  register({
    id: "ad-budget", title: "校舎別の広告効果と予算配分",
    description: "広告費を増やしたときの入塾見込と利益の変化を比べ、受入枠・配分上限を守って予算を配ります。",
    keywords: "集客 広告費 限界効果 入会 飽和曲線 限界利益 マーケティング", action: "校舎ごとに予算を配分",
    fields: [
      count("budget", "広告予算（円）", 0, 100000000, 240000),
      count("unit", "配分単位（円）", 1, 1000000, 10000, "予算は3,000単位まで。端数は残します。"),
      list("schools", "校舎、前回広告費、広告経由の入塾人数、半飽和額、下限、上限、空き人数、1人あたり粗利",
        "金額は円。半飽和額は空きに制限がないときに最大効果の半分に達すると仮定する広告費です。各校同じ期間の実績で60校まで。"),
    ],
    advanced: [
      options("goal", "最大化するもの", ["増分利益", "入塾人数"]),
      real("factor", "前回からの反応見込み（%）", 0, 300, 100, "前回並みは100、反応を2割低く見るなら80。"),
    ],
    example: {
      budget: "240000", unit: "10000", schools: "駅前,90000,12,65000,30000,160000,15,32000\n西口,70000,9,90000,20000,140000,18,36000\n北町,50000,7,40000,0,100000,6,28000\n南町,40000,4,85000,10000,130000,12,41000",
      goal: "増分利益", factor: "100",
    },
  }, budget);

  // 欠席総数を固定した片側の正確確率。組合せを直接作らず対数階乗から各確率を求める。
  function fisherRight(n, absent, size, observed, log) {
    if (observed <= Math.max(0, size + absent - n)) return 1;
    const choose = (m, x) => log[m] - log[x] - log[m - x];
    let p = 0;
    for (let k = observed; k <= Math.min(absent, size); k++) {
      p += Math.exp(choose(absent, k) + choose(n - absent, size - k) - choose(n, size));
    }
    return Math.min(1, p);
  }
  function attendance(v) {
    const byId = new Map();
    const recordsCount = parse(v.history, "出欠", 3, 6000, ([id, date, status], loc) => {
      code(id, loc);
      const dateIndex = day(date, loc);
      if (!["出", "欠", "遅", "休"].includes(status)) throw new Error(loc + "は 出、欠、遅、休 のいずれかです。");
      const absent = status === "欠" || (v.late === "欠席扱い" && status === "遅");
      if (!byId.has(id)) byId.set(id, { id, dates: new Set(), all: [] });
      const { dates, all } = byId.get(id);
      if (dates.has(date)) throw new Error(loc + "の生徒と日付が重複しています。");
      dates.add(date);
      if (status !== "休") all.push({ date, weekday: weekday(dateIndex), status, absent });
    }).length;
    if (byId.size > 300) throw new Error("生徒は300人までです。");
    const log = [0];
    for (let i = 1; i <= v.window; i++) log.push(log.at(-1) + Math.log(i));
    const people = [], tests = [], excluded = [];
    for (const { id, all } of byId.values()) {
      if (!all.length) { excluded.push(id); continue; }
      const records = all.sort((a, b) => a.date.localeCompare(b.date)).slice(-v.window);
      const absent = records.filter(r => r.absent).length;
      let streak = 0, longest = 0;
      for (const r of records) {
        streak = r.absent ? streak + 1 : 0;
        longest = Math.max(streak, longest);
      }
      const person = { id, records, absent, longest, streak, tests: [], flags: [] };
      if (streak >= v.streak) person.flags.push(streak + "回連続");
      function compare(key, sample) {
        const size = sample.length;
        const other = records.length - size;
        if (Math.min(size, other) < v.minimum) return;
        const count = sample.filter(r => r.absent).length;
        const p = fisherRight(records.length, absent, size, count, log);
        const test = { id, key, size, count, other, rest: absent - count, p };
        tests.push(test);
        person.tests.push(test);
      }
      for (const w of "月火水木金土日") compare(w + "曜", records.filter(r => r.weekday === w));
      compare("直近" + v.recent + "回", records.slice(-v.recent));
      people.push(person);
    }
    if (!people.length) throw new Error("休講を除く出欠を1件以上入力してください。");
    // 探索した生徒と曜日・直近期間の全比較でBenjamini–Hochberg法を適用する。
    tests.sort((a, b) => a.p - b.p);
    let q = 1;
    for (let i = tests.length - 1; i >= 0; i--) {
      const t = tests[i];
      q = Math.min(q, t.p * tests.length / (i + 1));
      t.q = q;
      t.flag = q <= v.alpha / 100 && t.count * t.other > t.rest * t.size;
    }
    for (const person of people) {
      for (const test of person.tests) if (test.flag) person.flags.push(test.key + "に集中");
    }
    people.sort((a, b) => b.flags.length - a.flags.length || b.streak - a.streak);
    const flagged = people.filter(p => p.flags.length);
    const output = [
      table("状況確認の候補と対象期間", ["生徒", "最終記録", "確認候補", "対象回", "欠席", "現在の連続", "最長連続", "比較数"],
        people.map(p => [p.id, p.records.at(-1).date, p.flags.join("・") || dash, p.records.length, p.absent, p.streak, p.longest, p.tests.length])),
      table("曜日・直近の偏り（欠席／授業）", ["生徒", "区分", "対象", "その他", "片側p値", "補正p値", "判定"],
        tests.map(t => [t.id, t.key, t.count + "/" + t.size, t.rest + "/" + t.other, Number(t.p.toPrecision(5)), Number(t.q.toPrecision(5)), t.flag ? "確認" : dash])),
    ];
    if (excluded.length) output.push(table("休講だけの生徒", ["生徒"], excluded.map(id => [id])));
    return {
      title: "欠席が続く生徒と特定の日への集中",
      metrics: [["記録", recordsCount + "件"], ["分析対象", people.length + "人"], ["確認候補", flagged.length + "人"], ["比較数", tests.length]],
      exhibit: { people, late: v.late, alpha: v.alpha },
      tables: output,
      note: "休講を除く各生徒の直近" + v.window + "回以内で判定します。最終記録からの連続欠席と、曜日・直近期間の片側Fisher検定は別の判定です。補正には全比較を使います。未入力日は扱いません。記録の抜けと個別事情を確かめ、欠席理由や退塾の可能性は決めつけないでください。",
    };
  }
  register({
    id: "attendance-alert", title: "欠席の連鎖と曜日の偏り検知",
    description: "休講を除いた連続欠席、特定の曜日への集中、直近の変化を分けて、事情を確認したい生徒を絞ります。",
    keywords: "出席 遅刻 連続欠席 正確確率検定 多重比較 早期発見 面談", action: "欠席の偏りを調べる",
    fields: [
      list("history", "生徒ID、日付、記録", "出・欠・遅・休（休講）を生徒別に1日1件。300人、計6,000件まで。", 240000, 8),
      count("streak", "連続で確認する回数", 1, 30, 3),
    ],
    advanced: [
      count("window", "各生徒の分析対象（直近の授業回数）", 4, 365, 40),
      count("recent", "以前と比べる直近の回数", 1, 60, 5),
      count("minimum", "比較する各群の最低授業数", 1, 30, 3, "授業数が足りない区分は検定しません。"),
      real("alpha", "補正後の判定水準（%）", .1, 20, 5),
      options("late", "遅刻の扱い", ["出席扱い", "欠席扱い"]),
    ],
    example: {
      history: "S01,2027-04-05,欠\nS01,2027-04-08,出\nS01,2027-04-12,欠\nS01,2027-04-15,出\nS01,2027-04-19,欠\nS01,2027-04-22,出\nS01,2027-04-26,欠\nS01,2027-04-29,休\nS01,2027-05-06,出\nS01,2027-05-10,欠\nS01,2027-05-13,出\nS01,2027-05-17,欠\nS01,2027-05-20,出\nS02,2027-05-03,出\nS02,2027-05-06,遅\nS02,2027-05-10,欠\nS02,2027-05-13,欠\nS02,2027-05-17,欠\nS03,2027-05-01,出\nS03,2027-05-08,出\nS03,2027-05-15,出",
      streak: "3", window: "40", recent: "5", minimum: "3", alpha: "5", late: "出席扱い",
    },
  }, attendance);


  function exams(v) {
    const slots = parse(v.slots, "実施枠", 5, 16, ([id, date, start, end, rooms], loc) => {
      day(date, loc);
      const a = time(start, loc), b = time(end, loc, true);
      if (b <= a) throw new Error(loc + "の終了は開始より後にしてください。");
      return { id: code(id, loc), date, start: a, end: b, rooms: integer(rooms, loc, 1, 30) };
    }).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const slotMap = indexBy(slots, "実施枠");
    for (const [i, s] of slots.entries()) {
      s.index = i;
      if (i && slots[i - 1].date === s.date && slots[i - 1].end > s.start) throw new Error("実施枠の時間が重なっています。");
    }
    const subjects = parse(v.courses, "試験", 3, 30, ([id, label, allow], loc, index) => ({
      id: code(id, loc), label: name(label, loc), index, enrolled: 0, fixed: null,
      allowed: (allow === "*" ? slots : split(allow, loc).map(key => find(slotMap, key, loc))).map(s => s.index),
    }));
    const courseMap = indexBy(subjects, "試験ID");
    const size = subjects.length;
    const overlap = range(size, () => new Uint16Array(size));
    const students = parse(v.roster, "履修", 2, 400, ([id, chosen], loc) => {
      const exams = split(chosen, loc).map(k => find(courseMap, k, loc).index);
      for (const x of exams) {
        subjects[x].enrolled++;
        for (const y of exams) if (x !== y) overlap[x][y]++;
      }
      return { id: code(id, loc), exams };
    });
    indexBy(students, "生徒ID");
    const graph = subjects.map((s, i) => subjects.filter(t => overlap[i][t.index]).map(t => t.index));
    if (v.fixed) parse(v.fixed, "固定", 2, 30, ([id, key], loc) => {
      const course = find(courseMap, id, loc);
      const slot = find(slotMap, key, loc).index;
      if (course.fixed !== null || !course.allowed.includes(slot)) throw new Error(loc + "の固定が重複するか許可枠に含まれません。");
      course.fixed = slot;
    });
    // 隣り合う枠以外でも間隔が短ければ同日負担に含める。
    const near = slots.map((s, i) => slots.map((t, j) => s.date === t.date &&
      (i < j ? t.start - s.end : s.start - t.end) < v.breaktime));
    const assignment = Array(size).fill(-2);
    const load = Array(slots.length).fill(0);
    function cost(i, k) {
      if (load[k] >= slots[k].rooms) return -1;
      let quick = 0;
      for (const j of graph[i]) {
        const other = assignment[j];
        if (other === k) return -1;
        if (other >= 0 && near[other][k]) quick += overlap[i][j];
      }
      return quick;
    }
    let fixedCost = 0;
    for (const c of subjects) if (c.fixed !== null) {
      const extra = cost(c.index, c.fixed);
      if (extra < 0) throw new Error(c.id + " の固定が他の試験と競合しています。履修者と教室数を確認してください。");
      fixedCost += extra;
      assignment[c.index] = c.fixed;
      load[c.fixed]++;
    }

    // 制約付きDSATUR法。使える枠が少ない試験から選び、同数なら隣接する色の多さ・次数で選ぶ。
    let best, checked = 0, limited = false;
    function search(placed, missing, used, quick) {
      if (best && (missing > best.missing || (missing === best.missing &&
          (used > best.used || (used === best.used && quick >= best.quick))))) return;
      if (placed === size) {
        best = { missing, used, quick, colors: assignment.slice() };
        return;
      }
      let current, choices, saturation = -1, degree = -1, forced = missing;
      for (const c of subjects) {
        const i = c.index;
        if (assignment[i] !== -2) continue;
        checked += c.allowed.length;
        if (best && checked > v.search * 1000) { limited = true; return; }
        const colors = [];
        for (const k of c.allowed) {
          const extra = cost(i, k);
          if (extra >= 0) colors.push({ k, extra, open: Number(!load[k]) });
        }
        if (!colors.length) forced++;
        if (best && forced > best.missing) return;
        if (choices && choices.length < colors.length) continue;
        const sat = new Set(graph[i].map(j => assignment[j]).filter(k => k >= 0)).size;
        if (!choices || colors.length < choices.length || sat > saturation || (sat === saturation && graph[i].length > degree)) {
          current = i;
          choices = colors;
          saturation = sat;
          degree = graph[i].length;
        }
      }
      choices.sort((a, b) => a.open - b.open || a.extra - b.extra || a.k - b.k);
      for (const { k, extra, open } of choices) {
        assignment[current] = k;
        load[k]++;
        search(placed + 1, missing, used + open, quick + extra);
        load[k]--;
        if (limited) { assignment[current] = -2; return; }
      }
      assignment[current] = -1;
      search(placed + 1, missing + 1, used, quick);
      assignment[current] = -2;
    }
    search(total(load), 0, load.filter(Boolean).length, fixedCost);
    const pairs = [];
    for (const c of subjects) {
      c.slot = best.colors[c.index];
      for (const j of graph[c.index]) if (j > c.index) {
        const other = best.colors[j];
        pairs.push({ a: c.index, b: j, count: overlap[c.index][j], close: c.slot >= 0 && other >= 0 && near[c.slot][other] });
      }
    }
    const events = [], tableRows = [], unplaced = [];
    for (const s of slots) {
      const assigned = subjects.filter(c => c.slot === s.index);
      assigned.forEach((c, i) => {
        tableRows.push([s.id, s.date, clock(s.start), clock(s.end), i + 1, c.id, c.label, c.enrolled, c.fixed === null ? dash : "固定"]);
        events.push({ date: s.date, start: clock(s.start), duration: s.end - s.start, title: "試験 " + c.id + " " + c.label, description: s.id + "・教室順 " + (i + 1) });
      });
    }
    for (const c of subjects.filter(c => c.slot < 0)) unplaced.push([c.id, c.label, c.allowed.map(k => slots[k].id).join("/"), c.enrolled,
      graph[c.index].map(j => subjects[j].id).join("/") || dash]);
    const tables = [
      table("試験時間割", ["枠", "日付", "開始", "終了", "教室順", "試験", "科目", "受験者", "条件"], tableRows),
      table("同時に実施できない組み合わせ", ["試験1", "試験2", "共通人数", "短い間隔"], pairs.map(p =>
        [subjects[p.a].id, subjects[p.b].id, p.count, p.close ? "確認" : dash])),
      table("個人別の受験順", ["生徒ID", "試験（実施枠）", "未配置"], students.map(r => {
        const ordered = r.exams.map(i => subjects[i]).sort((a, b) => a.slot - b.slot);
        return [r.id, ordered.filter(c => c.slot >= 0).map(c => c.id + "(" + slots[c.slot].id + ")").join(" → ") || dash,
          ordered.filter(c => c.slot < 0).map(c => c.id).join("/") || dash];
      })),
    ];
    if (unplaced.length) tables.unshift(table("未配置の試験", ["試験", "科目", "許可枠", "受験者", "競合する試験"], unplaced));
    return {
      title: limited ? "探索上限に達したため暫定の時間割です" : "指定条件での最適な試験配置",
      metrics: [["未配置", best.missing], ["使用枠", best.used], ["休憩不足（人・組）", best.quick]],
      exhibit: { slots, subjects, pairs, students }, tables, events,
      note: "同じ受験者の重複と教室数を守り、未配置試験数、使用枠数、同日に間隔が" + v.breaktime +
        "分未満となる受験者ごとの試験ペア数の順に最小化します。各試験に1教室を使います。教室ごとの座席数・監督者は別途確認してください。",
    };
  }
  register({
    id: "exam-coloring", title: "履修者の重複を避ける試験時間割",
    description: "同じ生徒が受ける選択科目を別の枠に配置し、使用枠数と休憩が短い組み合わせを減らします。",
    keywords: "統一テスト 定期試験 グラフ彩色 DSATUR 同時受験 時間割", action: "試験時間割を組む",
    fields: [
      list("slots", "枠ID、日付、開始、終了、同時に使える教室数", "重ならない16枠まで。例　A,2027-06-05,09:00,10:00,2"),
      list("courses", "試験ID、科目、許可する枠", "例　E1,英文法,A/C　全枠は *。30試験まで。"),
      list("roster", "生徒ID、受ける試験ID", "例　S1,E1/E3/E5　400人まで。", 330000),
    ],
    advanced: [
      list("fixed", "試験ID、固定する枠ID", "例　E1,A　結果の試験を選んで固定もできます。", 5000, 3),
      count("breaktime", "確保したい休憩（分）", 0, 240, 20),
      count("search", "探索上限の目安（千候補）", 10, 3000, 400, "大きいと計算時間が延びます。最初の案を得るまでは継続します。"),
    ],
    example: {
      slots: "A,2027-06-05,09:00,10:00,2\nB,2027-06-05,10:10,11:10,2\nC,2027-06-05,11:40,12:40,2\nD,2027-06-06,09:00,10:00,2",
      courses: "E1,英文法,*\nE2,英語読解,A/B/C\nM1,数学Ⅰ,*\nM2,数学Ⅱ,A/C/D\nJ,現代文,*\nH,日本史,B/C/D",
      roster: "S1,E1/M1/J\nS2,E1/M1/H\nS3,E2/M2/J\nS4,E2/M1/H\nS5,E1/M2/J\nS6,E2/M2/H",
      fixed: "E1,A", breaktime: "20", search: "400",
    },
  }, exams);


  // 個体の観測期間が異なる右打切りWeibullモデル。尺度を消去したスコア方程式は単調減少。
  function weibull(samples) {
    const ages = samples.map(s => Math.log(s.age));
    const broken = samples.filter(s => s.failed);
    if (broken.length < 2) throw new Error("推定には故障記録が2件以上必要です。未故障だけの期間は推定に使えません。");
    const observed = total(broken.map(s => Math.log(s.age))) / broken.length;
    const offset = Math.max(...ages);
    function evaluate(k) {
      let den = 0, sum = 0;
      for (const x of ages) {
        const w = Math.exp((x - offset) * k);
        den += w;
        sum += w * x;
      }
      return { score: 1 / k + observed - sum / den, scale: Math.exp(offset + Math.log(den / broken.length) / k) };
    }
    let low = .25, high = 20;
    if (evaluate(low).score < 0 || evaluate(high).score > 0) throw new Error("寿命の偏りが大きいか故障日数の変動が足りず、形状を推定できません。記録を増やしてください。");
    for (let i = 0; i < 60; i++) {
      const mid = (low + high) / 2;
      if (evaluate(mid).score > 0) low = mid;
      else high = mid;
    }
    const shape = (low + high) / 2;
    const scale = evaluate(shape).scale;
    // 平均寿命 = 尺度×Γ(1+1/形状)。積分変数をu^4に置き換えて原点付近を滑らかにする。
    const divisions = 2400, step = 3 / divisions;
    let integral = 0;
    for (let i = 1; i <= divisions; i++) {
      const u = i * step;
      integral += (i === divisions ? 1 : i % 2 ? 4 : 2) * 4 * u ** (3 + 4 / shape) * Math.exp(-(u ** 4));
    }
    return { shape, scale, mean: scale * integral * step / 3, failures: broken.length };
  }

  // 期間が短く急な変化がある寿命曲線では固定刻みでの積分誤差が無視できない。
  // Simpson則の分割前後の差を誤差の目安にして、変化の大きい区間だけ細分する。
  function areaUnder(survival, a, b, left, middle, right, tolerance = 1e-10, levels = 12) {
    const mid = (a + b) / 2;
    const l = survival((a + mid) / 2), r = survival((mid + b) / 2);
    const whole = (b - a) * (left + 4 * middle + right) / 6;
    const divided = (b - a) * (left + 4 * l + 2 * middle + 4 * r + right) / 12;
    const delta = (divided - whole) / 15;
    if (!levels || Math.abs(delta) < tolerance) return divided + delta;
    return areaUnder(survival, a, mid, left, l, middle, tolerance / 2, levels - 1) +
      areaUnder(survival, mid, b, middle, r, right, tolerance / 2, levels - 1);
  }

  function reliability(v) {
    const today = day(v.today, "基準日");
    const byDevice = new Map();
    const samples = parse(v.history, "使用記録", 3, 1200, ([id, start, end], loc) => {
      code(id, loc);
      const a = day(start, loc);
      const failed = end !== "-";
      const b = failed ? day(end, loc) : today;
      if (a >= b || b > today) throw new Error(loc + "は開始より後かつ基準日以前を終了日とし、1日以上観測してください。");
      const record = { id, start, end, age: b - a, failed, a, b };
      if (!byDevice.has(id)) byDevice.set(id, []);
      byDevice.get(id).push(record);
      return record;
    });
    if (byDevice.size > 300) throw new Error("備品は300台までです。");
    for (const list of byDevice.values()) {
      list.sort((x, y) => x.a - y.a);
      if (list.some((s, i) => i && s.a < list[i - 1].b)) throw new Error(list[0].id + "の観測期間が重複しています。");
    }
    const model = weibull(samples);
    const { shape, scale, mean, failures } = model;
    const hazard = x => (x / scale) ** shape;
    const survival = x => Math.exp(-hazard(x));
    const baseline = v.failure / mean;
    let best = baseline, interval = null, life = 0;
    const curve = [[0, 1, null]], costs = [];
    if (v.start > v.end) throw new Error("交換の最短日数を最長日数以下にしてください。");
    // 交換までの平均稼働日数は生存関数の積分。無期限での平均寿命を超えない。
    // 故障時の方が安い場合とハザード非増加の場合、有限の予防交換には費用上の利点がない。
    for (let t = 1; t <= v.end; t++) {
      const alive = survival(t);
      life = Math.min(mean, life + areaUnder(survival, t - 1, t, curve.at(-1)[1], survival(t - .5), alive));
      const perDay = (v.prevent * alive + v.failure * -Math.expm1(-hazard(t))) / life;
      if (shape > 1 && v.prevent < v.failure && t >= v.start && perDay < best * (1 - 1e-9)) {
        best = perDay;
        interval = t;
      }
      curve.push([t, alive, perDay]);
      if (t >= v.start && ((t - v.start) % v.stride === 0 || t === v.end)) costs.push(t);
    }
    if (interval && !costs.includes(interval)) costs.push(interval);
    costs.sort((a, b) => a - b);
    const active = samples.filter(s => !s.failed).map(s => {
      const risk = -Math.expm1(hazard(s.age) - hazard(s.age + v.horizon));
      const due = interval ? iso(Math.max(today, s.a + interval)) : null;
      return { id: s.id, start: s.start, age: s.age, risk, due, overdue: interval ? Math.max(0, s.age - interval) : 0 };
    }).sort((a, b) => b.risk - a.risk);
    return {
      title: "使用日数と故障費用から考える交換時期",
      metrics: [["故障 / 記録", failures + " / " + samples.length], ["推定平均寿命", Math.round(mean).toLocaleString("ja-JP") + "日"],
        ["最小費用の方針", interval ? interval + "日で交換" : "故障時に交換"], ["期待費用/台・日", round(best, 3) + "円"]],
      exhibit: { model, baseline, best, interval, active, curve, start: v.start, horizon: v.horizon },
      tables: [
        table("稼働中の備品と次の" + v.horizon + "日間の故障見込", ["備品ID", "使用開始", "経過日数", "故障確率 %", "交換候補日", "超過日数"],
          active.map(s => [s.id, s.start, s.age, round(100 * s.risk), s.due ?? dash, s.overdue])),
        table("同種機器の寿命の推定", ["形状", "尺度 日", "平均 日", "未故障", "故障後交換 円/日"],
          [[round(shape, 4), round(scale, 2), round(mean, 2), samples.length - failures, round(baseline, 4)]]),
        table("交換間隔の比較（候補と最適日）", ["使用日数", "未故障率 %", "円/台・日", "故障後交換からの削減 円/日"],
          costs.map(t => [t, round(curve[t][1] * 100), round(curve[t][2], 4), round(baseline - curve[t][2], 4)])),
      ],
      events: active.filter(s => s.due).map(s => ({ date: s.due, title: "交換検討 " + s.id, description: "使用開始 " + s.start + "、方針 " + interval + "日" })),
      note: "同型機の交換後の寿命が独立で、未故障機の観測終了が故障の兆候によらないと仮定したWeibull推定です。故障確率は交換しない場合の条件付き確率です。少数の履歴からの外挿には誤差があり、点検やメーカーの交換指示を優先してください。",
    };
  }
  register({
    id: "asset-reliability", title: "備品の故障分析と予防交換計画",
    description: "自習用PCなど同種機器の故障履歴と稼働中の期間から、故障リスクと交換間隔ごとの費用を推定します。",
    keywords: "生存時間 ワイブル分布 最尤法 打ち切り 保全 修理 器具", action: "寿命と予防交換費を推定",
    fields: [
      input("today", "基準日", { type: "date" }),
      list("history", "備品ID、開始日、故障日または -", "例　P01,2026-11-01,-　稼働中は -。交換し新品相当に戻ったら同じIDで次の期間を入力します。故障2件以上、合計1,200件まで。", 64000, 8),
      count("prevent", "予防交換費（円／回）", 1, 100000000, 18000),
      count("failure", "故障時の交換・休止費（円／回）", 1, 100000000, 75000),
    ],
    advanced: [
      count("start", "最短の予防交換日数", 1, 7300, 30),
      count("end", "最長の予防交換日数", 1, 7300, 1095),
      count("stride", "比較表に載せる間隔（日）", 1, 365, 60, "探索は1日単位です。"),
      count("horizon", "故障確率を見る日数", 1, 730, 60),
    ],
    example: {
      today: "2027-04-01", history: "P01,2025-03-01,2026-07-01\nP02,2025-02-01,2026-10-01\nP03,2025-03-20,2026-06-10\nP04,2025-05-01,2026-06-15\nP05,2025-06-01,2027-02-10\nP01,2026-07-02,-\nP02,2026-10-02,-\nP03,2026-06-11,-\nP06,2026-01-11,-",
      prevent: "18000", failure: "75000", start: "30", end: "1095", stride: "60", horizon: "60",
    },
  }, reliability);


  // 回答者内の対を崩さずに復元抽出。項目ごとに回答者は1回しか現れない。
  function survey(v) {
    const owners = new Map(), items = new Set(), groups = new Set(), seen = new Set();
    const records = parse(v.answers, "回答", 5, 5000, ([id, group, item, importance, rating], loc) => {
      code(id, loc);
      name(group, loc);
      name(item, loc);
      if (owners.has(id) && owners.get(id) !== group) throw new Error(loc + "の回答IDの所属がほかの行と異なります。");
      owners.set(id, group);
      groups.add(group);
      items.add(item);
      const key = id + "/" + item;
      if (seen.has(key)) throw new Error(loc + "の回答IDと項目が重複しています。");
      seen.add(key);
      return { id, group, item, importance: integer(importance, loc + "の重要度", 1, 5), rating: integer(rating, loc + "の満足度", 1, 5) };
    });
    if (items.size > 80 || groups.size > 60) throw new Error("項目は80種類、所属は60種類までです。");
    const selected = v.segment || "*";
    if (selected !== "*" && !groups.has(selected)) throw new Error("抽出する所属が回答にありません。全体は * です。");
    const group = records.filter(r => selected === "*" || r.group === selected);
    const batches = new Map();
    for (const r of group) {
      if (!batches.has(r.item)) batches.set(r.item, []);
      batches.get(r.item).push(r);
    }
    const priority = (i, s) => i >= v.important ? (s < v.target ? "優先改善" : "重点維持") : (s < v.target ? "経過確認" : "維持");
    const entries = [];
    let state = v.seed;
    const random = () => (state = state * 48271 % 2147483647) / 2147483647;
    const mean = a => total(a) / a.length;
    for (const [label, data] of batches) {
      const n = data.length;
      if (n < v.min) continue;
      const importance = mean(data.map(r => r.importance)), rating = mean(data.map(r => r.rating));
      const counts = range(5, () => Array(5).fill(0));
      for (const r of data) counts[r.importance - 1][r.rating - 1]++;
      const gaps = [];
      let flagged = 0;
      for (let trial = 0; trial < v.trials; trial++) {
        let a = 0, b = 0;
        for (let i = 0; i < n; i++) {
          const r = data[Math.floor(random() * n)];
          a += r.importance;
          b += r.rating;
        }
        if (priority(a / n, b / n) === "優先改善") flagged++;
        gaps.push((a - b) / n);
      }
      gaps.sort((a, b) => a - b);
      entries.push({ label, n, importance, rating, gap: mean(data.map(r => r.importance - r.rating)),
        low: gaps[Math.ceil(v.trials * .025) - 1], high: gaps[Math.ceil(v.trials * .975) - 1],
        ratio: flagged / v.trials, priority: priority(importance, rating), counts });
    }
    entries.sort((a, b) => Number(b.priority === "優先改善") - Number(a.priority === "優先改善") || b.ratio - a.ratio || b.gap - a.gap);
    return {
      title: (selected === "*" ? "全体" : selected) + "の重要度と満足度",
      metrics: [["対象の回答者", new Set(group.map(r => r.id)).size + "人"], ["優先改善", entries.filter(e => e.priority === "優先改善").length + "項目"],
        ["人数不足で非表示", batches.size - entries.length + "項目"]],
      exhibit: { groups: [...groups], selected, entries, important: v.important, target: v.target, min: v.min },
      tables: [
        table("項目別の改善マップと再抽出での安定性", ["項目", "人数", "重要度", "満足度", "区分", "優先改善になった割合 %"],
          entries.map(e => [e.label, e.n, round(e.importance), round(e.rating), e.priority, round(e.ratio * 100)])),
        table("重要度 − 満足度（対応のあるブートストラップ）", ["項目", "平均差", "2.5%点", "97.5%点"],
          entries.map(e => [e.label, round(e.gap, 3), round(e.low, 3), round(e.high, 3)])),
      ],
      note: "平均重要度が" + v.important + "以上かつ平均満足度が" + v.target + "未満なら優先改善です。各項目内で回答の組を" + v.trials +
        "回復元抽出した際の割合と差の範囲を表示します。5段階を等間隔と仮定しています。少数・偏った回答は全家庭の意見を代表しない場合があります。",
    };
  }
  register({
    id: "family-survey", title: "保護者アンケートの優先改善マップ",
    description: "重要度と満足度を四つの領域に分け、回答者の組み合わせが変わっても改善候補が安定するか検証します。",
    keywords: "重要度 満足度 IPA アンケート ブートストラップ 改善 優先順位", action: "改善候補とばらつきを調べる",
    fields: [
      list("answers", "回答ID、所属、項目名、重要度、満足度", "1〜5で大きいほど肯定的。回答IDは匿名の英数字などで同じ人に同じIDを使います。1項目1人1件、5,000件まで。", 300000, 9),
      real("important", "重視する重要度（以上）", 1, 5, 4),
      real("target", "満足度の目標（未満なら改善候補）", 1, 5, 3.8),
    ],
    advanced: [
      input("segment", "分析する所属", { initial: "*", maxLength: 24, hint: "全体は *。マップから所属を切り替えられます。" }),
      count("min", "表示に必要な項目別回答人数", 3, 100, 3),
      count("trials", "再抽出回数", 100, 2000, 800),
      count("seed", "乱数の初期値", 1, 2147483646, 73519, "同じ設定と同じ入力順で結果を再現します。"),
    ],
    example: {
      answers: [
        "P01,中1,授業報告,5,2", "P02,中1,授業報告,4,3", "P03,中1,授業報告,5,4", "P04,中2,授業報告,4,2", "P05,中2,授業報告,5,3", "P06,中2,授業報告,4,4",
        "P01,中1,質問対応,5,4", "P02,中1,質問対応,5,5", "P03,中1,質問対応,4,4", "P04,中2,質問対応,4,5", "P05,中2,質問対応,5,4", "P06,中2,質問対応,5,5",
        "P01,中1,自習席,4,3", "P02,中1,自習席,4,4", "P03,中1,自習席,5,2", "P04,中2,自習席,3,4", "P05,中2,自習席,4,3", "P06,中2,自習席,2,2",
        "P01,中1,行事案内,3,5", "P02,中1,行事案内,3,4", "P03,中1,行事案内,2,4", "P04,中2,行事案内,4,4", "P05,中2,行事案内,2,5", "P06,中2,行事案内,3,4",
      ].join("\n"), important: "4", target: "3.8", segment: "*", min: "3", trials: "800", seed: "73519",
    },
  }, survey);

  // 入力値は再解釈せず、一度だけプレースホルダに代入する。宛先の照合前には文面を作らない。
  function merge(v) {
    const keys = ["保護者", "生徒", "日付", "曜日", "時刻", "教室", "案内", "署名"];
    const token = /\{([^{}\n]+)\}/g;
    const used = new Set();
    if (/[{}]/.test(v.message.replace(token, (_, k) => {
      if (!keys.includes(k)) throw new Error("差し込み項目「" + k + "」が未登録です。");
      used.add(k);
      return "";
    }))) throw new Error("テンプレートの半角の波かっこを対にしてください。");
    for (const key of ["保護者", "生徒", "日付", "時刻"]) {
      if (!used.has(key)) throw new Error("テンプレートに {" + key + "} を入れてください。");
    }
    if (used.has("署名") && !v.signature) throw new Error("詳細設定に署名を入力してください。");
    function literal(s, loc, max) {
      if (s.length > max || /[{}｛｝\u200b\ufeff]/u.test(s)) throw new Error(loc + "は波かっこや不可視の区切りを使わず" + max + "文字以内です。");
      return s;
    }
    literal(v.signature, "署名", 120);
    const addresses = new Map();
    const families = parse(v.directory, "照合名簿", 5, 500, ([id, target, child, parent, status], loc) => {
      code(id, loc);
      code(target, loc);
      literal(child, loc, 32);
      literal(parent, loc, 32);
      if (!["可", "停止"].includes(status)) throw new Error(loc + "の連絡区分は 可 または 停止 です。");
      if (addresses.has(target) && addresses.get(target) !== parent) throw new Error(loc + "は同じ宛先IDで宛名が一致しません。");
      addresses.set(target, parent);
      return { id, target, child, parent, status };
    });
    const trusted = indexBy(families, "名簿の生徒ID");
    const frequencies = new Map();
    const notices = parse(v.entries, "個別予定", 7, 300, ([id, target, child, date, at, place, extra], loc, index) => {
      code(id, loc);
      code(target, loc);
      const d = day(date, loc);
      const hour = clock(time(at, loc));
      literal(child, loc, 32);
      literal(place, loc, 48);
      literal(extra, loc, 240);
      frequencies.set(id, (frequencies.get(id) ?? 0) + 1);
      return { index: index + 1, id, target, child, date, weekday: weekday(d), hour, place, extra };
    });
    const permitted = [], results = [];
    const withoutNote = v.message.split("\n").filter(line => line.trim() !== "{案内}").join("\n");
    for (const r of notices) {
      const owner = trusted.get(r.id);
      const errors = [];
      if (!owner) errors.push("生徒が名簿にない");
      else {
        if (owner.target !== r.target) errors.push("宛先ID不一致");
        if (owner.child !== r.child) errors.push("生徒の表示名不一致");
        if (owner.status !== "可") errors.push("連絡停止");
      }
      if (frequencies.get(r.id) !== 1) errors.push("予定の生徒ID重複");
      if (!errors.length) {
        const values = { 保護者: owner.parent, 生徒: owner.child, 日付: r.date.replace(/-/g, "/"), 曜日: r.weekday,
          時刻: r.hour, 教室: r.place, 案内: r.extra === "-" ? "" : r.extra, 署名: v.signature };
        const template = r.extra === "-" ? withoutNote : v.message;
        const body = template.replace(token, (_, k) => values[k]);
        if (body.length > v.max) errors.push("文字数上限超過");
        else permitted.push({ id: r.id, target: r.target, parent: owner.parent, child: owner.child, body, date: r.date, hour: r.hour });
      }
      results.push([r.index, r.id, r.target, errors.length ? "保留" : "照合一致", errors.join("・") || dash]);
    }
    const blocked = results.length - permitted.length;
    return {
      title: "連絡前の照合結果（送信機能なし）",
      metrics: [["予定", results.length + "件"], ["照合一致", permitted.length + "件"], ["保留", blocked + "件"]],
      exhibit: { permitted, blocked },
      tables: [table("照合記録（本文と表示名を除く）", ["行", "生徒ID", "指定の宛先ID", "結果", "理由"], results)],
      note: "予定と照合名簿が一致する場合だけ差し込みます。名簿自体の誤りや自由記述内の人名・内容は検出できません。コピーや印刷の集計表には本文を含めません。作業保存ファイルには全入力が入ります。外部送信は行いません。",
    };
  }
  register({
    id: "family-merge", title: "保護者連絡の差し込みと宛先照合",
    description: "名簿と予定の宛先・表示名・連絡可否を照合して、面談や振替のお知らせを家庭ごとに確認し、1件ずつ取り出します。",
    keywords: "差込印刷 面談連絡 誤送信防止 お知らせ 振替 通知", action: "宛先を照合して文面を作る",
    fields: [
      list("directory", "照合名簿　生徒ID、宛先ID、生徒表示名、保護者宛名、可／停止",
        "名簿は別に確認したものを用意します。宛先には連絡先の代わりに教室内IDを使います。1人1行、500人まで。", 72000),
      list("entries", "個別予定　生徒ID、宛先ID、生徒表示名、日付、時刻、教室、案内",
        "1人1予定、300件まで。案内がなければ - 。本文にカンマを含むときはタブ区切りで入力します。", 130000),
      list("message", "共通テンプレート", "必須は {保護者} {生徒} {日付} {時刻}。ほかに {曜日} {教室} {案内} {署名} が使えます。", 2400, 9),
    ],
    advanced: [
      input("signature", "署名", { maxLength: 120, initial: "教室担当" }),
      count("max", "文面の文字数上限", 30, 4000, 1000, "改行込み。絵文字などは複数文字として数えることがあります。"),
    ],
    example: {
      directory: "S01,F01,学習者A,A様,可\nS02,F02,学習者B,B様,可\nS03,F03,学習者C,C様,可\nS04,F04,学習者D,D様,停止",
      entries: "S01,F01,学習者A,2027-06-05,14:00,第1教室,学習記録をお持ちください。\nS02,F02,学習者B,2027-06-05,14:30,第2教室,-\nS03,F02,学習者C,2027-06-05,15:00,第2教室,-\nS04,F04,学習者D,2027-06-05,15:30,第1教室,-",
      message: "{保護者}\n\nいつもお世話になっております。\n{生徒}さんの面談は、{日付}（{曜日}）{時刻}から{教室}で行います。\n{案内}\nどうぞよろしくお願いいたします。\n\n{署名}",
      signature: "中央教室　面談担当", max: "1000",
    },
  }, merge);


  function grading(v) {
    const staff = parse(v.graders, "採点者", 4, 24, ([id, subjects, done, cap], loc, index) => {
      const current = integer(done, loc + "の既存件数", 0, 1000);
      return { id: code(id, loc), subjects: subjects === "*" ? null : split(subjects, loc, name),
        current, cap: integer(cap, loc + "の上限", current, 1000), fixed: 0, index };
    });
    const byStaff = indexBy(staff, "採点者ID");
    const scripts = parse(v.scripts, "答案", 4, 250, ([id, subject, copies, exclude], loc, index) => {
      const blocked = exclude === "-" ? [] : split(exclude, loc);
      for (const g of blocked) find(byStaff, g, loc);
      const eligible = staff.filter(g => !blocked.includes(g.id) && (!g.subjects || g.subjects.includes(subject))).map(g => g.id);
      return { id: code(id, loc), subject: name(subject, loc), copies: integer(copies, loc + "の回数", 1, 2),
        blocked, eligible, fixed: [], index };
    });
    const byScript = indexBy(scripts, "答案ID");
    if (v.fixed) parse(v.fixed, "固定担当", 2, 500, ([id, grader], loc) => {
      const s = find(byScript, id, loc), g = find(byStaff, grader, loc);
      if (!s.eligible.includes(grader)) throw new Error(loc + "は科目か担当不可の条件に反します。");
      if (s.fixed.includes(grader) || s.fixed.length >= s.copies) throw new Error(loc + "の固定が重複するか必要人数を超えています。");
      if (g.current + ++g.fixed > g.cap) throw new Error(loc + "の採点者の上限を超えています。");
      s.fixed.push(grader);
    });
    const offset = scripts.length;
    const source = offset + staff.length, sink = source + 1;
    const graph = network(sink + 1);
    // 各答案・各講師間の容量を1にして同一答案の二重担当を禁止。2人目の費用は公平性の全差より大きくする。
    const secondPrice = staff.length * 1000 ** 2 + 1;
    const assignments = scripts.map(s => {
      if (!s.fixed.length) graph.edge(source, s.index, 1, 0);
      if (s.copies === 2 && s.fixed.length < 2) graph.edge(source, s.index, 1, secondPrice);
      return s.eligible.filter(id => !s.fixed.includes(id)).map(id => ({
        id, assigned: graph.edge(s.index, offset + byStaff.get(id).index, 1, 0),
      }));
    });
    for (const g of staff) {
      const fixed = g.current + g.fixed;
      // 平方和の差 (x+1)² − x² を限界費用にする。採点1件は同程度の負担とする。
      for (let i = 0; i < Math.min(g.cap - fixed, scripts.length); i++) {
        const base = i + (v.fairness === "既存分を含む" ? fixed : g.fixed);
        graph.edge(offset + g.index, sink, 1, 2 * base + 1);
      }
    }
    graph.solve(source, sink);
    for (const s of scripts) {
      s.assigned = s.fixed.concat(assignments[s.index].filter(x => x.assigned()).map(x => x.id));
      s.missing = s.copies - s.assigned.length;
    }
    const issues = scripts.filter(s => s.missing);
    const missing = total(scripts.map(s => s.missing));
    const assigned = total(scripts.map(s => s.assigned.length));
    for (const g of staff) {
      g.jobs = scripts.filter(s => s.assigned.includes(g.id)).map(s => s.id);
      g.after = g.current + g.jobs.length;
    }
    const tasks = staff.flatMap(g => g.jobs.map(id => [g.id, id, byScript.get(id).subject, byScript.get(id).fixed.includes(g.id) ? "固定" : "調整可"]));
    const tables = [
      table("答案別の担当（並びは採点順を表しません）", ["答案", "科目", "必要", "担当", "独立確認", "不足"],
        scripts.map(s => [s.id, s.subject, s.copies, s.assigned[0] ?? dash, s.assigned[1] ?? dash, s.missing])),
      table("採点者別の負担", ["採点者", "既存", "追加", "合計", "上限", "余力"],
        staff.map(g => [g.id, g.current, g.jobs.length, g.after, g.cap, g.cap - g.after])),
      table("担当一覧", ["採点者", "答案", "科目", "条件"], tasks),
    ];
    if (issues.length) tables.unshift(table("追加手配が必要な答案", ["答案", "科目", "不足人数", "条件上の候補", "確認点"], issues.map(s =>
      [s.id, s.subject, s.missing, s.eligible.join("/") || dash, s.eligible.length < s.copies ? "科目・担当不可" : "担当上限・他の固定"])));
    return {
      title: "異なる採点者による担当割当",
      metrics: [["割当済み", assigned + " / " + (assigned + missing)], ["担当なし", scripts.filter(s => !s.assigned.length).length + "枚"],
        ["2人目が不足", issues.filter(s => s.assigned.length === 1).length + "枚"]],
      exhibit: { staff, scripts }, tables,
      note: "固定を守り、割り当てた採点件数、1人以上付いた答案数の順に最大化し、最後に" + (v.fairness === "既存分を含む" ? "既存分込み" : "今回分") +
        "の担当件数の平方和を最小にします。1件の作業量は同じと仮定します。独立採点のため、配布には個別の担当票を使ってください。",
    };
  }
  register({
    id: "grading-roster", title: "二重採点の公平な担当割当",
    description: "科目・担当不可・上限を守り、同じ答案の二重採点を別の人に分けます。講師別の担当票も作れます。",
    keywords: "ダブルチェック 採点者 最小費用流 教員 採点分担 平準化", action: "採点担当を均等に割り当てる",
    fields: [
      list("graders", "講師ID、対応科目、既存件数、上限（既存込み）", "例　T1,英語/数学,3,20　全科目は *。24人まで。"),
      list("scripts", "答案ID、科目、必要人数、担当不可の講師ID", "各答案1人または2人。本人の担当生徒などは T1/T2 のように除きます。制限なしは - 。250枚まで。", 170000, 8),
    ],
    advanced: [
      options("fairness", "均等にする担当件数", ["既存分を含む", "今回の採点のみ"]),
      list("fixed", "固定する答案ID、講師ID", "答案ごとに1人1行。例　P01,T2", 30000, 3),
    ],
    example: {
      graders: "T1,数学/英語,3,8\nT2,数学,1,7\nT3,英語/国語,2,9\nT4,*,0,7",
      scripts: "P01,数学,2,T1\nP02,数学,2,-\nP03,英語,2,T3\nP04,国語,2,-\nP05,英語,1,-\nP06,数学,1,T2\nP07,英語,2,-\nP08,国語,1,-",
      fairness: "既存分を含む", fixed: "P01,T2",
    },
  }, grading);

  if (node) module.exports = tools;
  else window.manabi.branch = tools;
})();
