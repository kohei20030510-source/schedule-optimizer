(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { num, area, select, table, value, rows, round } = node ? require("./common.js") : window.manabi.common;
  const tools = [], letters = "ABCDEF";
  const integer = (v, label, min, max) => value(v, label, min, max, true);
  const fields = s => s.split(/[,，\t]/).map(x => x.trim());
  const idOK = name => typeof name === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(name);
  function randomSequence(seed) {
    let state = seed;
    return () => (state = state * 48271 % 2147483647) / 2147483647;
  }
  function shuffle(list, random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  const rotate = (a, i) => [...a.slice(i % a.length), ...a.slice(0, i % a.length)];

  // 同じ大問内の設問は順序を保つ。版ごとに大問と選択肢を巡回させ、
  // 版と設問IDから元の記号を一意に復元できるようにする。
  function editions(v) {
    const count = integer(v.copies, "版の数", 2, 6);
    const seed = integer(v.seed || "1", "版の種", 1, 9999999);
    const random = randomSequence(seed);
    const groups = new Map(), ids = new Set();
    let size;
    const items = rows(v.items, "設問", 40).map((line, i) => {
      const [block, id, body, key, ...answers] = line.split(/[|\t]/).map(s => s.trim());
      const bad = message => { throw new Error("設問の" + (i + 1) + "行目　" + message); };
      if (!idOK(block) || !idOK(id) || ids.has(id)) bad("大問と固有の設問IDを半角英数字など20文字以内で指定します。");
      if (!body || body.length > 500) bad("問題文は1〜500文字で入力します。");
      if (answers.length < 2 || answers.length > 5 || (size && size !== answers.length) ||
          answers.some(s => !s || s.length > 180) || new Set(answers).size !== answers.length) bad("全問共通で2〜5択、各180文字以内、同一問内の重複は不可です。");
      size = answers.length;
      if (key?.length !== 1 || !letters.slice(0, size).includes(key)) bad("正解には並べ替え前の記号を1つ指定します。");
      ids.add(id);
      if (!groups.has(block)) groups.set(block, []);
      groups.get(block).push(i);
      return { id, block, body, key, answers, order: shuffle(letters.slice(0, size), random) };
    });
    const order = shuffle([...groups.keys()], random);
    const versions = Array.from({ length: count }, (_, form) => {
      const questions = rotate(order, form).flatMap(b => groups.get(b)).map(orig => {
        const item = items[orig], map = rotate(item.order, form).join("");
        return { orig, map, id: item.id, body: item.body,
          answers: [...map].map(x => item.answers[letters.indexOf(x)]), key: letters[map.indexOf(item.key)] };
      });
      return { name: letters[form], questions, key: questions.map(q => q.key).join("") };
    });
    if (new Set(versions.map(f => f.questions.map(q => q.orig + q.map).join())).size < count) {
      throw new Error("同じ並びの版ができます。版数を減らすか、大問の数を増やしてください。");
    }
    const seen = new Set();
    const scores = (v.responses?.trim() ? rows(v.responses, "答案", 300) : []).map(row => {
      const [id, code, answer, ...rest] = fields(row);
      const version = versions.find(f => f.name === code);
      if (rest.length || !idOK(id) || seen.has(id) || !version || answer?.length !== items.length ||
          [...answer].some(x => !(letters.slice(0, size) + "-?").includes(x))) {
        throw new Error("受験ID（重複なし）、版、回答の3列を確認してください。回答は大文字で" + items.length + "問分です。");
      }
      seen.add(id);
      const mapped = [];
      version.questions.forEach(({ orig, map }, i) => { mapped[orig] = map[letters.indexOf(answer[i])] ?? answer[i]; });
      const correct = mapped.filter((x, i) => x === items[i].key).length;
      const pending = mapped.filter(x => x === "?").length;
      return [id, code, answer, mapped.join(""), pending ? "保留" : correct, correct, correct + pending];
    });
    return {
      title: "版別の問題冊子と共通採点表",
      metrics: [["作成した版", count], ["設問", items.length], ["採点した答案", scores.length]],
      exhibit: { versions, size, seed },
      tables: [
        table("版別の正解", ["版", "正解記号列", "設問ID順"], versions.map(f => [f.name, f.key, f.questions.map(q => q.id).join(" ")])),
        table("入力順へ戻した答案", ["受験ID", "版", "版の回答", "元の回答", "点数", "最低点", "最高点"], scores),
        table("版と設問の対応", ["版", "問", "設問ID", "元の問", "新しいAから順に元の記号", "正解"],
          versions.flatMap(f => f.questions.map((q, i) => [f.name, i + 1, q.id, q.orig + 1, q.map, q.key]))),
      ],
      note: "各問1点。無答は -、保留は ?。版・種・設問と順序を変えると対応が変わります。配布時に作業を保存し、採点時はそのファイルを使ってください。通常の印刷には正解を含みます。配布には専用ボタンを使います。",
    };
  }
  tools.push({
    id: "exam-forms", title: "別版の問題冊子と解答記号の復元", action: "冊子と共通の採点表を作る",
    description: "大問と選択肢の並びが違う冊子を作成し、版ごとの回答を元の設問順・選択肢に戻して採点します。",
    keywords: "模試 A版 B版 カンニング防止 シャッフル 複数版",
    fields: [
      area("items", "大問ID｜設問ID｜問題文｜正解｜選択肢A｜B…", "半角 | またはタブで区切ります。同じ大問内は入力順。全問同じ2〜5択で40問まで。記号の順に意味のある選択肢は使えません。", { rows: 7, maxLength: 60000 }),
      num("copies", "版の数（A〜F）", 2, 6, { step: 1 }),
      area("responses", "受験ID、版、回答", "例　S01,A,BCDA　無答は -、保留は ?。IDは半角英数字などで20文字まで。空欄で冊子だけ作成。", { optional: true, maxLength: 25000 }),
    ],
    advanced: [num("seed", "版の種（同じ数で並びを再現）", 1, 9999999, { step: 1, initial: "1" })],
    example: { items: "G1|Q1|2x + 3 = 15 を満たす x は？|B|4|6|8|9\nG1|Q2|前問の x について 3x − 2 は？|C|12|14|16|18\nG2|Q3|15の正の約数は何個？|B|3|4|5|6\nG3|Q4|直角三角形の直角以外の2つの角の和は？|D|30°|45°|60°|90°", copies: "3", responses: "S01,A,DBAC\nS02,B,A?C-", seed: "421" },
    run: editions,
  });

  // 得点を同点者の中間順位に写し、相手側の経験分布を逆補間する。
  function rankScale(scores, max) {
    const freq = new Uint32Array(max + 1);
    for (const s of scores) freq[s]++;
    let total = 0;
    const knots = [];
    const ranks = Array.from(freq, (count, i) => {
      const p = (total + count / 2) / scores.length;
      total += count;
      if (count) knots.push([p, i]);
      return p;
    });
    function quantile(p) {
      if (p <= knots[0][0]) return knots[0][1];
      if (p >= knots.at(-1)[0]) return knots.at(-1)[1];
      let lo = 0, hi = knots.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (knots[mid][0] < p) lo = mid;
        else hi = mid;
      }
      const [a, x] = knots[lo], [b, y] = knots[hi];
      return x + (p - a) * (y - x) / (b - a);
    }
    return { ranks, quantile };
  }
  function linkScores(v) {
    const maxA = integer(v.maxA || "100", "元の満点", 1, 500);
    const maxB = integer(v.maxB || "100", "換算先の満点", 1, 500);
    function parse(text, max, title) {
      const normalized = text.trim().normalize("NFKC");
      if (/^,|,\s*,|,$/.test(normalized)) throw new Error(title + "に空欄があります。受験者ごとの得点を確認してください。");
      const x = normalized.split(/[,\s]+/).map(s => integer(s, title, 0, max));
      if (x.length < 5 || x.length > 3000 || new Set(x).size < 2) throw new Error(title + "は2種類以上の得点を含む5〜3000人分が必要です。");
      return x;
    }
    const a = parse(v.scoresA, maxA, "元の得点"), b = parse(v.scoresB, maxB, "換算先の得点");
    const at = integer(v.score, "換算する素点", 0, maxA);
    const trials = integer(v.trials || "300", "再標本化の回数", 100, 1000);
    const random = randomSequence(21991);
    const resample = list => list.map(() => list[Math.floor(random() * list.length)]);
    const base = rankScale(a, maxA), target = rankScale(b, maxB);
    const estimates = base.ranks.map(() => []);
    for (let t = 0; t < trials; t++) {
      const { ranks } = rankScale(resample(a), maxA);
      const { quantile } = rankScale(resample(b), maxB);
      ranks.forEach((p, i) => estimates[i].push(quantile(p)));
    }
    const curve = base.ranks.map((p, i) => {
      const arr = estimates[i].sort((x, y) => x - y);
      return [i, round(p * 100), round(target.quantile(p)), round(arr[Math.floor(trials * .025)]),
        round(arr[Math.ceil(trials * .975) - 1]), round(i * maxB / maxA)];
    });
    return {
      title: "分布をそろえた得点対応表",
      metrics: [["元の得点", at + "点"], ["換算先", curve[at][2] + "点"], ["中間順位", curve[at][1] + "%"]],
      exhibit: { at, maxA, maxB, curve },
      tables: [table("得点ごとの換算", ["元の点", "下からの順位%", "換算点", "95%下限", "95%上限", "満点比のみ"], curve)],
      note: "同じ母集団から独立に抽出した2集団を想定します。同点者の中間順位を使い、換算先の観測点間は線形補間、端は観測範囲に制限します。帯は独立に復元抽出した" + trials + "回の中央95%です。標本の偏りや集団の学力差は補正できません。正式な評定には使わないでください。",
    };
  }
  tools.push({
    id: "score-link", title: "異なる模試の等百分位換算", action: "換算曲線と幅を求める",
    description: "満点や難度が違う2回の模試で、集団内の同じ順位に相当する得点を推定し、標本による幅も表示します。",
    keywords: "等化 パーセンタイル 等順位 ブートストラップ bootstrap",
    fields: [area("scoresA", "元の模試の得点", "得点だけを空白・改行・カンマ区切りで入力。5〜3000件の整数。", { maxLength: 24000 }),
      area("scoresB", "換算先の模試の得点", "同じ母集団からの別標本を使います。人数は異なっても構いません。", { maxLength: 24000 }), num("score", "換算する素点", 0, 500, { step: 1 })],
    advanced: [num("maxA", "元の満点", 1, 500, { step: 1, initial: "100" }), num("maxB", "換算先の満点", 1, 500, { step: 1, initial: "100" }),
      num("trials", "再標本化の回数", 100, 1000, { initial: "300", step: 1 })],
    example: { scoresA: "21 31 35 37 42 43 45 46 48 52 55 55 55 56 57 61 62 64 68 70 73 76 81 83 89 98",
      scoresB: "15 18 24 26 30 34 37 37 40 42 43 43 45 46 50 52 54 55 57 58 62 68 69 71 77 81 87", score: "55", maxA: "100", maxB: "100", trials: "300" },
    run: linkScores,
  });

  function associations(v) {
    const topics = fields(v.topics);
    if (topics.length < 3 || topics.length > 30 || new Set(topics).size !== topics.length ||
        topics.some(s => !s || s.length > 20)) throw new Error("重複しない3〜30項目を各20文字以内で入力します。");
    const support = integer(v.support || "2", "最低人数", 1, 1000);
    const lift = value(v.lift || "1", "最低リフト", 0, 1000);
    const pairs = (v.depth || "2") === "2";
    if (!["1", "2"].includes(v.depth || "2")) throw new Error("前提の数を選んでください。");
    const names = new Set();
    const students = rows(v.sheets, "解答履歴", 1000).map((row, i) => {
      const [id, bits, ...extra] = fields(row);
      if (!idOK(id) || names.has(id) || extra.length || bits?.length !== topics.length || !/^[01]+$/.test(bits)) {
        throw new Error((i + 1) + "行目　固有の受験IDと、全" + topics.length + "項目の正誤（1か0）が必要です。");
      }
      names.add(id);
      let mask = 0;
      [...bits].forEach((bit, j) => { if (bit === "0") mask |= 1 << j; });
      return { id, mask };
    });
    const n = students.length;
    // 各受験者の誤答を30ビット以内で表現。順序の違う同じ集合は一度だけ集計する。
    const cache = new Map();
    function frequency(mask) {
      if (!cache.has(mask)) cache.set(mask, students.reduce((s, p) => s + Number((p.mask & mask) === mask), 0));
      return cache.get(mask);
    }
    const rules = [];
    function extend(lhs) {
      const mask = lhs.reduce((a, i) => a | (1 << i), 0);
      const given = frequency(mask);
      if (given < support) return;
      topics.forEach((_, i) => {
        const bit = 1 << i;
        if ((mask & bit) || frequency(bit) < support) return;
        const hit = frequency(mask | bit);
        if (hit < support) return;
        const ratio = hit * n / (given * frequency(bit));
        if (ratio >= lift) rules.push({ lhs, mask, i, given, hit, ratio, rate: hit / given, base: frequency(bit) / n });
      });
    }
    for (let i = 0; i < topics.length; i++) {
      extend([i]);
      if (pairs) for (let j = i + 1; j < topics.length; j++) extend([i, j]);
    }
    rules.sort((a, b) => b.ratio - a.ratio || b.hit - a.hit || b.rate - a.rate);
    const ranked = rules.slice(0, 200);
    return {
      title: rules.length ? "一緒に誤りやすい項目" : "条件を満たす組はありません",
      metrics: [["受験者", n], ["見つかった規則", rules.length], ["表示", ranked.length]],
      exhibit: { topics, students, ranked },
      tables: [table("併発の強い順（上位200件）", ["誤答条件", "確認する項目", "条件人数", "併発人数", "支持度%", "条件付き誤答率%", "全体誤答率%", "リフト"],
        ranked.map(r => [r.lhs.map(i => topics[i]).join(" ＋ "), topics[r.i], r.given, r.hit,
          round(100 * r.hit / n), round(100 * r.rate), round(100 * r.base), round(r.ratio, 4)])),
        table("誤答の同時発生人数", ["項目", ...topics], topics.map((s, i) => [s, ...topics.map((_, j) => frequency((1 << i) | (1 << j)))]))],
      note: "リフトは条件付き誤答率を全体誤答率で割った倍率です。対角は各項目の誤答人数です。一緒に起きることは原因や苦手の確定を意味しません。少人数や多数の組の探索では偶然の偏りが生じます。",
    };
  }
  tools.push({
    id: "error-rules", title: "誤答パターンの発見と補習グループ抽出", action: "併発する誤答を探索",
    description: "1〜2項目のつまずきと一緒に起きやすい別の誤答を探し、該当者と比較対象を抽出します。",
    keywords: "アソシエーション分析 学習支援 リフト 支持度 確信度",
    fields: [area("topics", "設問名または技能名", "カンマまたはタブ区切りで横に3〜30項目。", { rows: 2 }),
      area("sheets", "受験ID、正誤列（1は正解、0は誤答）", "全員が同じ項目を受験したデータ。例　S01,1100　IDは半角英数字など20文字以内。1,000件まで。", { rows: 7, maxLength: 55000 })],
    advanced: [num("support", "一緒に誤答した最低人数", 1, 1000, { step: 1, initial: "2" }),
      num("lift", "最低リフト", 0, 1000, { initial: "1" }),
      select("depth", "条件に使う項目数", [["2", "1項目と2項目"], ["1", "1項目のみ"]])],
    example: { topics: "通分,約分,負の数,一次方程式,比例,速さ", sheets: "S01,001011\nS02,001001\nS03,011011\nS04,111100\nS05,110001\nS06,001010\nS07,111100\nS08,110111\nS09,111111\nS10,101111\nS11,111100\nS12,111111", support: "3", lift: "1.3", depth: "2" },
    run: associations,
  });

  // 無限直線は単位方向ベクトルで表す。2交点は向きで区別し、点を動かしても同じ枝を追う。
  const plus = (p, q, t = 1) => [p[0] + q[0] * t, p[1] + q[1] * t];
  const sub = (p, q) => plus(p, q, -1);
  const cross = (u, v) => u[0] * v[1] - u[1] * v[0];
  const normal = ([x, y]) => [-y, x];
  const eps = 1e-9;
  function meet(a, b, sign) {
    if (a.type === "line" && b.type === "line") {
      const d = cross(a.u, b.u);
      if (Math.abs(d) < eps) throw new Error("直線が平行または一致しています。");
      return plus(a.p, a.u, cross(sub(b.p, a.p), b.u) / d);
    }
    if (a.type === "circle" && b.type === "line") return meet(b, a, sign);
    const diff = sub(b.p, a.p);
    let base, axis, square;
    if (a.type === "line") {
      const gap = cross(a.u, diff);
      square = b.r ** 2 - gap ** 2;
      base = plus(b.p, normal(a.u), -gap);
      axis = a.u;
    } else {
      const d = Math.hypot(...diff);
      if (d < eps) throw new Error("円が同心です。");
      const u = diff.map(v => v / d);
      const x = (a.r ** 2 - b.r ** 2 + d ** 2) / (2 * d);
      square = a.r ** 2 - x ** 2;
      base = plus(a.p, u, x);
      axis = normal(u);
    }
    if (square < -eps) throw new Error("交点がありません。");
    return plus(base, axis, sign * Math.sqrt(Math.max(0, square)));
  }
  const commands = {
    直線: ["point", "point"], 円: ["point", "point"], 中点: ["point", "point"],
    垂線: ["point", "line"], 平行: ["point", "line"], 交点: ["curve", "curve"],
  };
  function construct(free, steps) {
    const shapes = new Map(free.map(({ name, p }) => [name, { type: "point", name, p, free: true }]));
    steps.forEach(([op, name, x, y, side], i) => {
      try {
        const a = shapes.get(x), b = shapes.get(y);
        const valid = (shape, type) => shape && (type === "curve" ? shape.type !== "point" : shape.type === type);
        if (!Object.hasOwn(commands, op) || !valid(a, commands[op][0]) || !valid(b, commands[op][1])) {
          throw new Error("命令か、参照する図形の名前・種類が違います。先に作った図形を指定します。");
        }
        if (shapes.has(name) || !idOK(name) || name.length > 6) throw new Error("図形名は重複のない半角英数字など6文字以内です。");
        if (side !== undefined && (op !== "交点" || !["+", "-"].includes(side))) throw new Error("交点の枝は + か - を指定します。");
        const delta = sub(b.p, a.p), d = Math.hypot(...delta);
        if (d < eps && (op === "直線" || op === "円")) throw new Error("異なる2点を指定してください。");
        let shape;
        switch (op) {
          case "直線": shape = { type: "line", p: a.p, u: delta.map(z => z / d) }; break;
          case "円": shape = { type: "circle", p: a.p, r: d }; break;
          case "垂線": case "平行": shape = { type: "line", p: a.p, u: op === "平行" ? b.u : normal(b.u) }; break;
          case "中点": shape = { type: "point", p: plus(a.p, delta, 0.5) }; break;
          case "交点": shape = { type: "point", p: meet(a, b, side === "-" ? -1 : 1) }; break;
        }
        if ([...shape.p, shape.r ?? 0].some(x => !Number.isFinite(x) || Math.abs(x) > 1e5)) throw new Error("作図範囲を超えています。");
        shapes.set(name, { ...shape, name, op });
      } catch (e) { throw new Error("手順" + (i + 1) + "　" + e.message); }
    });
    return [...shapes.values()];
  }
  function geometry(v) {
    const extent = integer(v.extent || "10", "表示範囲", 2, 100);
    const free = [], labels = new Set();
    for (const row of rows(v.points, "自由点", 12)) {
      const [name, x, y, extra] = fields(row);
      if (extra !== undefined || !idOK(name) || name.length > 6 || labels.has(name)) throw new Error("自由点は重複のない半角英数字など6文字以内の名前、x、y の3列です。");
      labels.add(name);
      free.push({ name, p: [value(x, "x", -extent, extent), value(y, "y", -extent, extent)] });
    }
    if (free.length < 2) throw new Error("自由点は2個以上必要です。");
    const steps = v.steps?.trim() ? rows(v.steps, "作図手順", 40).map(row => {
      const parts = row.split(/[\s,，]+/);
      if (parts.length < 4 || parts.length > 5) throw new Error("手順は「命令 新しい名前 参照1 参照2」の順です。");
      return parts;
    }) : [];
    const shapes = construct(free, steps);
    const fmt = x => round(x, 7);
    return {
      title: "定規とコンパスの作図記録",
      metrics: [["自由点", free.length], ["作図手順", steps.length], ["完成時の点", shapes.filter(s => s.type === "point").length]],
      exhibit: { free, steps, extent },
      tables: [table("作図の結果", ["名前", "作り方", "基準x", "基準y", "半径", "直線方向x", "直線方向y"], shapes.map(s =>
        [s.name, s.op ?? "自由点", ...s.p.map(fmt), s.r ? fmt(s.r) : "―", ...(s.u?.map(fmt) ?? ["―", "―"])]))],
      note: "直線は無限に延長します。円は中心と円周上の点で指定します。交点は2円なら中心どうしを結ぶ向きの左が +、直線と円なら直線の進む側が + です。図のドラッグ後は反映ボタンで入力と表を更新します。",
    };
  }
  tools.push({
    id: "compass-board", title: "動かせる作図と交点の検証", action: "作図と座標を更新",
    description: "点・直線・円から図形を組み立て、点を動かして交点や長さの変化を確かめます。作図手順の再生にも対応。",
    keywords: "幾何 定規 コンパス 垂直二等分線 外心 作図 動的幾何",
    fields: [area("points", "自由点の名前、x、y", "名前は半角英数字など6文字まで。座標が表示範囲内の2〜12点。例　A,-4,1", { rows: 3 }),
      area("steps", "作図手順", "例　円 c A B　命令、新しい名前、参照2つを空白で区切ります。直線・円・交点・中点・垂線・平行に対応。結果欄でも追加できます。40手順まで。", { optional: true, rows: 7 })],
    advanced: [num("extent", "縦横の表示範囲（±）", 2, 100, { step: 1, initial: "10" })],
    example: { points: "A,-3,-1\nB,3,1", steps: "直線 l A B\n円 c A B\n円 d B A\n交点 P c d +\n交点 Q c d -\n直線 m P Q\n交点 M l m", extent: "10" },
    run: geometry,
  });
  const api = { construct, commands };
  if (node) { module.exports = tools; module.exports.board = api; }
  else { window.manabi.pedagogy = tools; window.manabi.board = api; }
})();
