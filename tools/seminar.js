(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, table, value, rows, day, time, clock, round } =
    node ? require("./common.js") : window.manabi.common;

  const sum = items => items.reduce((total, item) => total + item, 0);
  const integer = (s, label, low, high) => value(s, label, low, high, true);
  const none = "―";

  function records(raw, label, count, limit, allowMissing = false) {
    return rows(raw, label, limit).map((line, i) => {
      const parts = line.split(line.includes("\t") ? "\t" : /[,，]/).map(s => s.trim());
      if (parts.length !== count || (!allowMissing && parts.includes(""))) {
        throw new Error(`${label}の${i + 1}行目は${count}列です。区切りと空欄を確認してください。`);
      }
      return parts;
    });
  }

  function distinct(list, label) {
    if (new Set(list).size !== list.length) throw new Error(label + "が重複しています。");
    return list;
  }

  function option(s, options, label) {
    if (!options.includes(s)) throw new Error(label + "は「" + options.join("」「") + "」から選んでください。");
    return s;
  }

  function code(s) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(s)) throw new Error("IDは半角英数字で始め、英数字・ハイフン・下線の20文字以内にしてください。");
    return s;
  }

  function credits(s, label) {
    const n = value(s, label, 0.5, 120);
    if (!Number.isInteger(n * 2)) throw new Error(label + "は0.5単位刻みで指定してください。");
    return n;
  }

  const week = "月火水木金土日";
  const orders = {
    gaps: ["gaps", "days", "wish"], days: ["days", "gaps", "wish"], wish: ["wish", "gaps", "days"],
  };
  const orderLabels = { gaps: "空きコマの少なさ", days: "通学日数の少なさ", wish: "希望度の高さ" };

  function timetable(v) {
    const min = credits(v.minimum, "下限"), max = credits(v.maximum, "上限");
    if (min > max) throw new Error("単位数の下限が上限を超えています。");
    const travel = integer(v.travel || "0", "校地間の移動時間", 0, 240);
    const limit = integer(v.limit || "5", "表示件数", 1, 20);
    const priority = option(v.priority || "gaps", Object.keys(orders), "優先条件");
    const times = records(v.periods, "時限表", 3, 12).map(([raw, start, end], i) => {
      const index = integer(raw, "時限", 1, 12);
      if (index !== i + 1) throw new Error("時限表は1限から順番に入力してください。");
      const from = time(start), to = time(end, "終了時刻", true);
      if (from >= to) throw new Error(index + "限の終了時刻は開始より後にしてください。");
      return { from, to };
    });
    if (times.some((t, i) => i && t.from < times[i - 1].to)) throw new Error("時限表に重なりか時刻の逆転があります。");

    function slots(text) {
      const ids = text.normalize("NFKC").trim().split(/\s+/).map(s => {
        const token = s.match(/^([月火水木金土日])([1-9]|1[0-2])$/);
        if (!token || +token[2] > times.length) throw new Error(`「${s}」は時限表に合わせて 月1 水2 の形式で指定してください。`);
        return week.indexOf(token[1]) * times.length + Number(token[2]) - 1;
      });
      return distinct(ids, "曜日時限");
    }
    const blocked = new Set(v.blocked ? slots(v.blocked) : []);
    const courses = records(v.courses, "履修候補", 6, 30).map(([name, kind, units, wish, site, periods], i) => {
      if (name.length > 40 || site.length > 20) throw new Error("科目名は40文字、校地名は20文字までです。");
      return {
        name, site, required: option(kind, ["必須", "選択"], name + "の区分") === "必須",
        credits: credits(units, name + "の単位数"), wish: integer(wish, "希望度", 0, 10),
        slots: slots(periods), bit: 1 << i, conflicts: 0,
      };
    });
    distinct(courses.map(c => c.name), "科目名");
    if (courses.filter(c => !c.required).length > 16) throw new Error("選択科目は16件以内に絞ってください。");
    const cells = Array.from({ length: week.length * times.length }, (_, i) => {
      const period = i % times.length;
      const weekday = Math.floor(i / times.length);
      return { ...times[period], weekday, label: week[weekday] + (period + 1) };
    });
    // 校地間の所要時間は一律。2科目を一緒に取れない理由を探索前に調べておく。
    function conflict(a, b) {
      for (const x of a.slots) for (const y of b.slots) {
        if (x === y) return cells[x].label + "が重複";
        const p = cells[Math.min(x, y)], q = cells[Math.max(x, y)];
        if (p.weekday === q.weekday && a.site !== b.site && q.from - p.to < travel) {
          return `${p.label}→${q.label}の移動に${travel - q.from + p.to}分不足`;
        }
      }
      return "";
    }
    const exclusions = [];
    for (const [i, a] of courses.entries()) {
      const unavailable = a.slots.filter(x => blocked.has(x));
      if (unavailable.length) {
        a.disabled = true;
        exclusions.push([a.name, none, unavailable.map(x => cells[x].label).join("・") + "は履修不可"]);
      }
      for (const b of courses.slice(0, i)) {
        const reason = conflict(a, b);
        if (!reason) continue;
        exclusions.push([b.name, a.name, reason]);
        a.conflicts |= b.bit;
        b.conflicts |= a.bit;
      }
    }

    const top = [];
    let count = 0;
    const rank = (a, b) => {
      for (const key of orders[priority]) {
        const diff = key === "wish" ? b.wish - a.wish : a[key] - b[key];
        if (diff) return diff;
      }
      return b.units - a.units;
    };
    const occupied = Array(cells.length).fill(null);
    // 選択は最大16科目。全候補のうち条件に合う件数を数え、上位だけを保持する。
    function search(i, mask, units, wish) {
      if (units > max) return;
      if (i < courses.length) {
        const c = courses[i];
        if (!c.disabled && !(c.conflicts & mask)) {
          for (const x of c.slots) occupied[x] = c;
          search(i + 1, mask | c.bit, units + c.credits, wish + c.wish);
          for (const x of c.slots) occupied[x] = null;
        }
        if (!c.required) search(i + 1, mask, units, wish);
        return;
      }
      if (units < min) return;
      count++;
      let days = 0, gaps = 0, previous = -1;
      for (let x = 0; x < occupied.length; x++) {
        if (!occupied[x]) continue;
        if (previous < 0 || cells[previous].weekday !== cells[x].weekday) days++;
        else gaps += x - previous - 1;
        previous = x;
      }
      const plan = { mask, units, wish, days, gaps };
      if (top.length === limit && rank(plan, top.at(-1)) >= 0) return;
      plan.schedule = occupied.slice();
      top.push(plan);
      top.sort(rank);
      if (top.length > limit) top.pop();
    }
    search(0, 0, 0, 0);
    const tables = [];
    const plans = [];
    if (count) {
      tables.push(table("条件に合う時間割", ["順位", "単位", "通学日数", "空きコマ", "希望度計", "科目"],
        top.map((p, i) => [i + 1, p.units, p.days, p.gaps, p.wish, courses.filter(c => c.bit & p.mask).map(c => c.name).join("・")])));
      const details = [];
      for (const [i, plan] of top.entries()) {
        const title = `${i + 1}位　${plan.units}単位・週${plan.days}日・空き${plan.gaps}コマ`;
        const weekly = times.map(({ from, to }, index) => {
          const period = (index + 1) + "限\n" + clock(from) + "〜" + clock(to);
          return [period, ...Array.from(week, (_, dayIndex) => {
            const c = plan.schedule[dayIndex * times.length + index];
            return c ? c.name + "\n（" + c.site + "）" : "";
          })];
        });
        plans.push(table(title, ["時限", ...week], weekly));
        let prev;
        plan.schedule.forEach((c, x) => {
          if (!c) return;
          const slot = cells[x];
          const margin = prev?.weekday === slot.weekday ? slot.from - prev.to - (prev.site === c.site ? 0 : travel) : none;
          details.push([i + 1, slot.label, clock(slot.from), clock(slot.to), c.name, c.site, margin]);
          prev = { ...slot, site: c.site };
        });
      }
      tables.push(table("曜日ごとの授業と移動後の余裕", ["順位", "時限", "開始", "終了", "科目", "校地", "前の授業からの余裕（分）"], details));
    }
    if (exclusions.length) tables.push(table("同時に選べない理由", ["科目", "相手科目", "理由"], exclusions));
    const required = sum(courses.filter(c => c.required).map(c => c.credits));
    if (!count) tables.push(table("見直す条件", ["必須の合計", "全候補の合計", "下限", "上限"], [[required, sum(courses.map(c => c.credits)), min, max]]));
    return {
      title: count ? "履修できる組み合わせの上位" + top.length + "件" : "該当なし。必須科目・時間帯・単位数を見直してください",
      metrics: [["該当", count + "通り"], ["必須", required + "単位"], ["移動", travel + "分"]],
      ...(plans.length ? { timetable: { plans } } : {}),
      tables,
      note: orders[priority].map(k => orderLabels[k]).join(" → ") + " → 単位数の多さの順で比較します。空きコマは同じ日の授業に挟まれた空き時限です。移動は校地が違うときだけ一律で差し引きます。登録条件や抽選は別途確認してください。",
    };
  }

  const courseTool = {
    id: "course-combinations", title: "履修候補の組み合わせ探索", action: "時間割の候補を探す",
    description: "必須授業と校地間の移動を守り、通学日や空きコマの少ない時間割を探します。",
    keywords: "大学 履修登録 時間割 全休 複数時限 空き時間 キャンパス",
    fields: [
      area("periods", "時限、開始、終了", "例　1,09:00,10:30　1限から最大12限まで。全曜日・全校地で共通です。"),
      area("courses", "科目名、必須か選択、単位、希望度、校地、曜日時限", "例　英語,必須,2,5,本館,月1 水2　希望度は0〜10。週複数回・連続授業は時限を空白で列挙。合計30科目、うち選択16科目まで。", { rows: 7 }),
      num("minimum", "履修単位数の下限", 0.5, 120, { step: 0.5 }),
      num("maximum", "履修単位数の上限", 0.5, 120, { step: 0.5 }),
    ],
    advanced: [
      num("travel", "異なる校地間の移動（分）", 0, 240, { step: 1, initial: "0" }),
      input("blocked", "授業を入れない曜日時限", { hint: "例　金1 金2　空白区切り" }),
      select("priority", "優先条件", Object.entries(orderLabels)),
      num("limit", "上位の表示件数", 1, 20, { step: 1, initial: "5" }),
    ],
    example: {
      periods: "1,09:00,10:30\n2,10:40,12:10\n3,13:00,14:30\n4,14:40,16:10",
      courses: "基礎英語,必須,2,5,中央,月1 水1\n研究演習,必須,2,5,中央,水3\n情報処理,選択,2,8,中央,水2\n統計入門,選択,2,9,西,月2\n環境論,選択,2,6,西,月3\n材料実験,選択,2,7,中央,月2 月3\n文章表現,選択,2,10,西,金2",
      minimum: "8", maximum: "8", travel: "20", blocked: "金1", priority: "gaps", limit: "4",
    },
    run: timetable,
  };

  function manuscript(s, label, limit) {
    if (!s?.trim() || s.length > limit) throw new Error(`${label}を1〜${limit}文字で入力してください。`);
    return s.replace(/\r\n?/g, "\n");
  }

  function figureCheck(v) {
    const body = manuscript(v.body, "本文", 60000);
    const first = integer(v.firstLine || "1", "先頭の行番号", 1, 999999);
    const next = {
      図: integer(v.figureStart || "1", "図の開始番号", 1, 9999),
      表: integer(v.tableStart || "1", "表の開始番号", 1, 9999),
    };
    const key = (type, raw) => type + integer(raw, type + "の番号", 1, 99999);
    const labels = new Map();
    const list = rows(v.captions, "図表一覧", 200).map((line, i) => {
      const match = line.match(/^([図表])[ \t　]*([0-9０-９]+)(?:[ \t　]+|[：:,，])[ \t　]*(.+)$/);
      if (!match || !match[3].trim()) throw new Error(`図表一覧の${i + 1}行目は「図1 装置」のように番号と題名を区切ってください。`);
      const old = key(match[1], match[2]);
      const entry = { old, updated: match[1] + next[match[1]]++, title: match[3].trim() };
      if (!labels.has(old)) labels.set(old, []);
      labels.get(old).push(entry);
      return entry;
    });
    const refs = new Map();
    const problems = new Set();
    let hits = 0;
    // 同じ番号を何度も置換しないよう、元の本文上でのみ参照を読み取る。
    const branch = /^(?:[a-zA-Zａ-ｚＡ-Ｚ]|[ \t　]*(?:[\p{Dash}〜～~ー]|から[ \t　]*[図表0-9０-９]|(?:[.．,，、/／・]|及び|および|と|または|又は|もしくは|若しくは|ないし)[ \t　]*[0-9０-９]|[(（][a-zA-Zａ-ｚＡ-Ｚ0-9０-９]+[)）]))/u;
    const preview = body.split("\n").map((line, i) => {
      const lineNo = first + i;
      return line.replace(/(図表|図|表)([ \t　]*)([0-9０-９]+)/g, (token, type, space, raw, index) => {
        if (++hits > 3000) throw new Error("本文参照は延べ3,000件までです。");
        const tail = line.slice(index + token.length);
        if (type === "図表" || branch.test(tail)) {
          problems.add(lineNo + "行目の「" + token + "」付近を単独の図・表番号に直す");
          return token;
        }
        const old = key(type, raw);
        if (!refs.has(old)) refs.set(old, []);
        if (refs.size > 200) throw new Error("本文参照は200種類までです。");
        refs.get(old).push(lineNo);
        const entries = labels.get(old);
        if (entries?.length !== 1) return token;
        if (entries[0].updated === old) return token;
        const newDigits = entries[0].updated.slice(1);
        return type + space + (/^[０-９]+$/.test(raw) ? newDigits.replace(/[0-9]/g, d => String.fromCharCode(65296 + +d)) : newDigits);
      });
    }).join("\n");
    const tasks = [];
    const check = [];
    let safe = !problems.size;
    for (const old of new Set([...labels.keys(), ...refs.keys()])) {
      const entries = labels.get(old) || [];
      const lines = refs.get(old) || [];
      let status = "一致";
      if (!entries.length) status = "図表一覧にない";
      else if (entries.length > 1) status = "番号重複";
      else if (!lines.length) status = "本文で未参照";
      else if (old !== entries[0].updated) status = "改番";
      if (entries.length !== 1) safe = false;
      if (status !== "一致" && status !== "改番") tasks.push(`${old}（${status}）を確認する`);
      check.push([old, status, lines.length, [...new Set(lines)].join("、") || none, entries.length]);
    }
    if (problems.size > 100) throw new Error("単独の番号でない参照が多数あります。図1、表2のように個別に記入してください。");
    tasks.push(...problems);
    const changed = list.filter(r => r.old !== r.updated).length;
    const tables = [
      table("本文からの参照", ["旧番号", "確認結果", "参照回数", "本文の行", "図表数"], check),
      table("掲載順で振り直した図表一覧", ["旧番号", "新番号案", "題名"], list.map(r => [r.old, r.updated, r.title])),
    ];
    if (problems.size) tables.push(table("個別に確認する表記", ["確認内容"], [...problems].map(s => [s])));
    return {
      title: safe ? "番号を更新した本文のプレビュー" : "参照先を特定できないため本文の置換を保留しました",
      text: safe ? preview : "一覧の重複、登録漏れ、範囲や枝番の表記を確認し、もう一度点検してください。",
      metrics: [["図表数", list.length + "点"], ["改番案", changed + "点"], ["単独の参照", sum([...refs.values()].map(a => a.length)) + "回"]],
      tables, tasks,
      note: "図・表ごとに掲載順で連番を付けます。本文は「図1」「表 ２」形式を一括変換します。範囲・枝番・省略表記は対象外です。図表以外の語の一部も拾うことがあるため、原稿へ戻す前に照合してください。",
    };
  }

  const figureTool = {
    id: "figure-references", title: "図表番号と本文参照の点検", action: "図表を照合して改番する",
    description: "図表の挿入や入れ替え後に参照漏れを探し、本文の番号を一括で直した案を示します。",
    keywords: "論文 レポート 図番号 表番号 キャプション 連番 振り直し 相互参照",
    fields: [
      area("captions", "図表の旧番号と題名を掲載順に入力", "例　図1 測定装置　1行1点、200点まで。新規の図表には未使用の仮番号を付けます。"),
      area("body", "本文（図表の題名を除く）", "例　図1と図2を表1で比べる。図1〜3のような範囲や枝番は使わず、番号を一つずつ記入。6万文字まで。", { rows: 6, maxLength: 60000, preserveWhitespace: true }),
    ],
    advanced: [
      num("figureStart", "図の開始番号", 1, 9999, { step: 1, initial: "1" }),
      num("tableStart", "表の開始番号", 1, 9999, { step: 1, initial: "1" }),
      num("firstLine", "抜粋した本文の先頭行番号", 1, 999999, { step: 1, initial: "1" }),
    ],
    example: {
      captions: "図1 測定装置\n図9 センサーの配置\n表1 測定条件\n図2 時間ごとの変化\n表2 再測定の記録",
      body: "図1の装置に図9のようにセンサーを取り付けた。\n表1の条件で測定した結果を図2に示す。\n図2から、開始直後の変化が最も大きいと分かる。",
      figureStart: "1", tableStart: "1", firstLine: "10",
    },
    run: figureCheck,
  };

  function passages(raw, label, byLine, ignore, normalize) {
    const result = [];
    const lines = manuscript(raw, label, 30000).split("\n");
    lines.forEach((line, i) => {
      let number = 0;
      function add(text) {
        if (!text.trim()) return;
        if (result.length >= 400) throw new Error(label + "は分割後400件以内にしてください。");
        let key = normalize ? text.normalize("NFKC").toLowerCase() : text;
        if (ignore) key = key.replace(/\s/g, "");
        const grams = new Map();
        const chars = Array.from(key);
        for (let j = 0; j + 1 < chars.length; j++) {
          const pair = chars[j] + chars[j + 1];
          grams.set(pair, (grams.get(pair) || 0) + 1);
        }
        result.push({ text, key, grams, size: Math.max(0, chars.length - 1), at: byLine ? String(i + 1) : (i + 1) + "-" + ++number });
      }
      if (byLine) return add(line);
      let offset = 0;
      const ending = normalize ? /(?:[。｡！？!?]+|[.．](?=\s|$|[”」』"]))[」』）】”"]*/g :
        /(?:[。！？!?]+|\.(?=\s|$|[”」』"]))[」』）】”"]*/g;
      for (const mark of line.matchAll(ending)) {
        const end = mark.index + mark[0].length;
        add(line.slice(offset, end));
        offset = end;
      }
      add(line.slice(offset));
    });
    if (!result.length) throw new Error(label + "に本文を入力してください。");
    return result;
  }

  // 完全一致を最大限残し、その間では共通する隣接2文字の割合が高い文を優先して対応させる。
  // 最大400組の変更点でも1件の完全一致を上回らないようにする。
  function matchScore(a, b) {
    if (a.key === b.key) return 1000000;
    if (a.size > b.size) [a, b] = [b, a];
    let overlap = 0;
    for (const [key, n] of a.grams) overlap += Math.min(n, b.grams.get(key) || 0);
    return 1 + Math.round(2000 * overlap / (a.size + b.size || 1));
  }

  function align(old, current) {
    const n = old.length, m = current.length;
    const scores = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      scores[i][j] = Math.max(scores[i + 1][j], scores[i][j + 1], scores[i + 1][j + 1] + matchScore(old[i], current[j]));
    }
    const pairs = [];
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && scores[i][j] === scores[i + 1][j + 1] + matchScore(old[i], current[j])) {
        const a = old[i++], b = current[j++];
        pairs.push([a.key === b.key ? "一致" : "変更", a, b]);
      } else if (i < n && scores[i][j] === scores[i + 1][j]) pairs.push(["削除", old[i++], null]);
      else pairs.push(["追加", null, current[j++]]);
    }
    return pairs;
  }

  function draftDiff(v) {
    const byLine = option(v.unit || "sentence", ["sentence", "line"], "比較の単位") === "line";
    const ignore = option(v.spaces || "ignore", ["ignore", "keep"], "空白") === "ignore";
    const normalize = option(v.notation || "strict", ["strict", "fold"], "表記") === "fold";
    const changesOnly = option(v.display || "all", ["all", "changes"], "表示範囲") === "changes";
    const old = passages(v.older, "旧稿", byLine, ignore, normalize);
    const current = passages(v.newer, "新稿", byLine, ignore, normalize);
    const pairs = align(old, current);
    const counts = { 変更: 0, 追加: 0, 削除: 0, 一致: 0 };
    const correspondence = [];
    const changes = [];
    for (const [status, a, b] of pairs) {
      counts[status]++;
      if (!changesOnly || status !== "一致") correspondence.push([status, a?.at || none, a?.text || "", b?.at || none, b?.text || ""]);
      if (status !== "変更") continue;
      const x = Array.from(a.key), y = Array.from(b.key);
      let start = 0, tail = 0;
      while (x[start] === y[start] && start < Math.min(x.length, y.length)) start++;
      while (tail < Math.min(x.length, y.length) - start && x[x.length - tail - 1] === y[y.length - tail - 1]) tail++;
      changes.push([a.at, b.at, start + 1, x.slice(start, x.length - tail).join(""), y.slice(start, y.length - tail).join("")]);
    }
    const tables = [
      table(byLine ? "行の対応" : "文の対応（行番号-行内の文番号）", ["区分", "旧位置", "旧稿", "新位置", "新稿"], correspondence),
      table("比較した単位の内訳", ["旧稿", "新稿", "一致", "変更", "追加", "削除"], [[old.length, current.length, counts.一致, counts.変更, counts.追加, counts.削除]]),
    ];
    if (changes.length) tables.push(table("変更箇所（比較用の表記）", ["旧位置", "新位置", "開始文字", "変更前", "変更後"], changes));
    return {
      title: byLine ? "行ごとの新旧比較" : "文ごとの新旧比較",
      metrics: ["変更", "追加", "削除"].map(label => [label, counts[label] + "件"]),
      text: counts.一致 === pairs.length ? "指定した比較条件で差はありません。" : changes.length ?
        "対応表で前後を確認し、変更箇所の表で書き換えた部分を確認できます。" : "対応表で追加・削除した箇所を確認できます。",
      tables,
      note: "空行は除き、一致する箇所を優先して順番に対応させます。移動や文の分割は追加・削除などとして扱います。変更箇所は指定の表記にそろえ、共通の先頭と末尾を除いた範囲です。位置は1から数えます。",
    };
  }

  const draftTool = {
    id: "draft-diff", title: "レポート・作文の新旧比較", action: "書き換えた箇所を探す",
    description: "旧稿と新稿を文や行ごとに対応させ、追加・削除・変更した箇所を絞り込みます。",
    keywords: "差分 推敲 レポート 卒論 原稿比較 添削 校正 修正履歴",
    fields: [
      area("older", "旧稿", "修正前の文章。各稿3万文字、分割後400件まで。", { rows: 6, maxLength: 30000, preserveWhitespace: true }),
      area("newer", "新稿", "修正後の文章。句点や改行が少ない場合は行単位も使えます。", { rows: 6, maxLength: 30000, preserveWhitespace: true }),
    ],
    advanced: [
      select("unit", "比較の単位", [["sentence", "文（句点や改行で区切る）"], ["line", "行（改行で区切る）"]]),
      select("spaces", "空白・タブ", [["ignore", "無視する"], ["keep", "違いに含める"]]),
      select("notation", "英字の大小と文字の幅", [["strict", "区別する"], ["fold", "小文字化と互換正規化（NFKC）"]]),
      select("display", "対応表の表示範囲", [["all", "一致した箇所も表示"], ["changes", "違いのある箇所のみ"]]),
    ],
    example: {
      older: "駅前で自転車の台数を調べた。調査は午前中に行った。\n駐輪場は広い。\n平日の利用は休日より多かった。今後も調査したい。",
      newer: "駅前で自転車の台数を調べた。調査は午前9時に行った。\n平日の利用は休日より多かった。雨の日は集計から除いた。今後も調査したい。",
      unit: "sentence", spaces: "ignore", notation: "strict", display: "all",
    },
    run: draftDiff,
  };

  function review(v) {
    const papers = new Map();
    for (const [id, title, labels, question, method, target, finding, caveat, location] of records(v.papers, "文献", 9, 150)) {
      if (papers.has(code(id))) throw new Error("文献ID「" + id + "」が重複しています。");
      const tags = distinct(labels.split(/[|｜]/).map(s => s.trim()), id + "のテーマ");
      if (tags.length > 5 || tags.some(s => !s || s === "-" || s.length > 30) || title === "-") {
        throw new Error(id + "には題名と、各30文字以内のテーマを1〜5件入力してください。");
      }
      const details = [question, method, target, finding, caveat, location];
      const missing = ["問い", "方法", "対象", "結果", "限界", "掲載箇所"].filter((_, i) => details[i] === "-");
      papers.set(id, { id, title, tags, details, missing, logs: [], minutes: 0, status: "未読" });
    }
    const states = ["抄録", "精読中", "要追読", "読了"];
    const log = !v.log ? [] : records(v.log, "読書記録", 5, 500).map(([id, stamp, status, minutes, memo]) => {
      if (!papers.has(id)) throw new Error("読書記録のID「" + id + "」が文献欄にありません。");
      day(stamp, "読書日");
      return [id, stamp, option(status, states, "読書の状態"), integer(minutes, "読書時間", 1, 1440), memo];
    });
    log.sort((a, b) => a[1].localeCompare(b[1]));
    for (const entry of log) {
      const paper = papers.get(entry[0]);
      paper.logs.push(entry);
      paper.minutes += entry[3];
      paper.status = entry[2];
    }
    const mode = option(v.status || "all", ["all", "todo", "done"], "絞り込み");
    const query = (v.keyword || "").normalize("NFKC").toLowerCase().trim().split(/\s+/);
    if (query.length > 10) throw new Error("検索語は10個までです。");
    const selected = [...papers.values()].filter(p => {
      if (v.theme && !p.tags.includes(v.theme)) return false;
      if (mode === "todo" && p.status === "読了" && !p.missing.length) return false;
      if (mode === "done" && p.status !== "読了") return false;
      const source = [p.id, p.title, ...p.tags, ...p.details, ...p.logs.map(row => row[4])].join("\n").normalize("NFKC").toLowerCase();
      return query.every(word => source.includes(word));
    });
    if (!selected.length) throw new Error("該当する文献がありません。テーマ、検索語、読書の状態を確認してください。");

    const byTheme = new Map();
    const tasks = [];
    const readings = [];
    for (const p of selected) {
      for (const tag of p.tags) {
        if (!byTheme.has(tag)) byTheme.set(tag, []);
        byTheme.get(tag).push(p);
      }
      const last = p.logs.at(-1);
      readings.push([p.id, p.status, last?.[1] || none, p.logs.length, p.minutes, p.missing.join("・") || none, last?.[4] || none]);
      const action = { 未読: "抄録を確認", 抄録: "本文を確認", 精読中: "精読を続ける", 要追読: "追読する", 読了: "" }[p.status];
      const missing = p.missing.length ? p.missing.join("・") + "を補う" : "";
      if (action || missing) tasks.push(p.id + "　" + [action, missing].filter(Boolean).join(" ／ "));
    }
    const themes = [];
    const evidence = [];
    for (const [tag, list] of byTheme) {
      const results = list.filter(p => p.details[3] !== "-");
      themes.push([tag, list.length, list.filter(p => p.status === "読了").length, results.length,
        results.filter(p => p.details[5] !== "-").length, list.map(p => p.id).join("・")]);
      for (const p of list) {
        const [, method, target, finding, caveat, location] = p.details;
        evidence.push([tag, p.id, method, target, finding, caveat, location, p.status]);
      }
    }
    const tables = [
      table("テーマ別に探せる根拠", ["テーマ", "文献数", "読了", "結果記入済", "結果と掲載箇所あり", "ID"], themes),
      table("文献の比較", ["ID", "題名", "テーマ", "問い", "方法", "対象", "主な結果", "限界", "掲載箇所"],
        selected.map(p => [p.id, p.title, p.tags.join("・"), ...p.details])),
      table("テーマごとの結果と限界", ["テーマ", "ID", "方法", "対象", "主な結果", "限界", "掲載箇所", "状態"], evidence),
      table("読書の進み具合", ["ID", "最新の状態", "最終日", "回数", "合計分", "未記入", "最新メモ"], readings),
    ];
    const ids = new Set(selected.map(p => p.id));
    const history = log.filter(row => ids.has(row[0]));
    if (history.length) tables.push(table("読書記録", ["ID", "日付", "状態", "分", "メモ"], history));
    return {
      title: "文献の比較と読書記録",
      metrics: [["対象", selected.length + "本"], ["追読・補記など", tasks.length + "本"], ["読書時間", sum(selected.map(p => p.minutes)) + "分"]],
      tables, tasks,
      note: "絞り込み後の各文献をテーマ別に並べます。複数テーマに該当しても全体の本数・時間は1回だけ数えます。読書の状態は日付順で、同日なら下の行が最新です。記入した結果や掲載箇所は原文で確認してください。",
    };
  }

  const reviewTool = {
    id: "literature-review", title: "文献レビューの比較表", action: "研究結果と読書記録を整理する",
    description: "研究の問いや方法を並べ、テーマごとに根拠と限界、次に読む文献を探せます。",
    keywords: "先行研究 論文 研究ノート 文献管理 読書記録 追読 文献レビュー",
    fields: [
      area("papers", "ID、題名、テーマ、問い、方法、対象、主な結果、限界、掲載箇所", "1行1文献、最大150本。テーマは | で5つまで。問い以降の未記入は - 。カンマを含む場合は表計算からタブ区切りで貼り付けます。", { rows: 7, maxLength: 80000 }),
    ],
    advanced: [
      area("log", "読書記録（ID、日付、状態、分、メモ）", "例　P01,2027-05-10,要追読,30,対象者の選び方を確認　状態は 抄録・精読中・要追読・読了。最大500行。", { rows: 5, maxLength: 40000 }),
      input("theme", "指定テーマを含む文献だけに絞る", { hint: "テーマ名を一つ、完全一致で指定します。" }),
      input("keyword", "文献・メモの検索語", { hint: "空白で区切ると全語を含む文献に限定します。" }),
      select("status", "読書の状態", [["all", "すべて"], ["todo", "未読・精読中・要追読・未記入あり"], ["done", "読了"]]),
    ],
    example: {
      papers: "P01,小テスト後の復習,復習|記憶,翌日の復習で何が残るか,比較実験,架空の2クラス,翌週の再生数が多い,クラスの差を除けない,p.5 表2\nP02,復習のタイミング,復習,復習日はどう選ばれるか,面接,架空の学生8名,締切が近い課題を優先,本人の申告のみ,p.8\nP03,手書きメモの利用,記憶|ノート,図の有無で差があるか,観察,架空の演習参加者,-,-,-",
      log: "P01,2027-05-10,抄録,8,比較条件を確認したい\nP02,2027-05-11,要追読,24,面接項目を読み直す\nP01,2027-05-12,読了,32,割付方法を記録した",
      theme: "", keyword: "", status: "all",
    },
    run: review,
  };

  const average = values => sum(values) / values.length;
  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const i = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
  }
  function deviation(values) {
    if (values.length < 2) return none;
    const mean = average(values);
    return round(Math.sqrt(sum(values.map(n => (n - mean) ** 2)) / (values.length - 1)), 3);
  }

  // 整数のまま中心化した積和の人数倍を計算する。分散がゼロのときも厳密に識別できる。
  function centered(x, y = x) {
    return x.length * sum(x.map((v, i) => v * y[i])) - sum(x) * sum(y);
  }
  function alpha(k, itemVariance, totalVariance) {
    return k < 2 || !totalVariance ? none : round(k / (k - 1) * (1 - itemVariance / totalVariance), 4);
  }

  function consistency(name, items, complete, checks) {
    const k = items.length;
    const total = complete.map(row => sum(items.map(q => row[q.index])));
    const columns = items.map(q => complete.map(row => row[q.index]));
    const variances = columns.map(x => centered(x));
    const combined = sum(variances);
    const overall = centered(total);
    items.forEach((q, i) => {
      const x = columns[i], rest = total.map((s, j) => s - x[j]);
      const variance = centered(rest);
      const product = variances[i] * variance;
      const r = product ? round(centered(x, rest) / Math.sqrt(product), 4) : none;
      checks.push([name, q.id, complete.length, r, alpha(k - 1, combined - variances[i], variance)]);
    });
    const reason = k < 2 ? "1項目のため算出不可" : complete.length < 2 ? "完全回答が2人未満" :
      !overall ? "合計点の分散が0" : variances.includes(0) ? "分散0の項目あり" : none;
    return [alpha(k, combined, overall), reason];
  }

  function likert(v) {
    const low = integer(v.low || "1", "最小値", 0, 1);
    const high = integer(v.high, "最大値", 2, 10);
    const minimum = integer(v.minimum || "100", "尺度内の必要回答率", 1, 100);
    const cut = integer(v.cutoff || String(high), "高評価の下限", low + 1, high);
    const show = option(v.individual || "hide", ["hide", "show"], "個人別出力") === "show";
    const levels = Array.from({ length: high - low + 1 }, (_, i) => i + low);
    const groups = new Map();
    const items = records(v.items, "設問", 4, 30).map(([id, name, title, direction], index) => {
      if (name.length > 30 || title.length > 100) throw new Error("尺度名は30文字、設問名は100文字以内です。");
      const q = { id: code(id), name, title, direction: option(direction, ["順", "逆"], "方向"), index };
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(q);
      return q;
    });
    distinct(items.map(q => q.id), "設問ID");
    const ids = [];
    const data = records(v.responses, "回答", items.length + 1, 500, true).map(([id, ...parts]) => {
      ids.push(code(id));
      return parts.map((part, i) => {
        if (["", "-", "?", "NA"].includes(part)) return null;
        const score = integer(part, id + "の" + items[i].id, low, high);
        return items[i].direction === "逆" ? low + high - score : score;
      });
    });
    distinct(ids, "回答者ID");
    const stats = [];
    const counts = [];
    const original = [];
    let missing = 0;
    for (const q of items) {
      const scores = data.map(row => row[q.index]).filter(x => x !== null);
      const n = scores.length;
      const absent = data.length - n;
      missing += absent;
      stats.push([q.id, q.name, q.title, q.direction, n, absent, n ? round(average(scores), 3) : none, n ? median(scores) : none,
        deviation(scores), n ? round(100 * scores.filter(x => x >= cut).length / n, 1) : none]);
      const frequencies = levels.map(() => 0);
      for (const score of scores) frequencies[score - low]++;
      counts.push([q.id, ...frequencies, absent]);
      original.push([q.id, ...(q.direction === "逆" ? frequencies.reverse() : frequencies), absent]);
    }
    const scales = [], checks = [], personal = show ? ids.map(id => [id]) : [], headers = ["回答者ID"];
    for (const [name, questions] of groups) {
      const scores = [], complete = [];
      const required = Math.ceil(questions.length * minimum / 100);
      headers.push(name + " 回答数", name + " 得点");
      data.forEach((row, i) => {
        const present = questions.map(q => row[q.index]).filter(x => x !== null);
        if (present.length === questions.length) complete.push(row);
        const included = present.length >= required;
        const score = included ? average(present) : null;
        if (included) scores.push(score);
        if (show) personal[i].push(present.length, included ? round(score, 3) : none);
      });
      scales.push([name, questions.length, required, scores.length, scores.length ? round(average(scores), 3) : none,
        deviation(scores), complete.length, ...consistency(name, questions, complete, checks)]);
    }
    const distribution = ["ID", ...levels.map(n => n + "点"), "欠損"];
    const tables = [
      table("尺度ごとの平均得点と内的一貫性", ["尺度", "項目数", "必要回答数", "採点人数", "平均", "標本SD", "完全回答者数", "α", "注意"], scales),
      table("設問別の集計（逆転後）", ["ID", "尺度", "設問", "方向", "有効", "欠損", "平均", "中央値", "標本SD", cut + "点以上（%）"], stats),
      table("点数ごとの人数（逆転後）", distribution, counts),
      table("元の回答分布（逆転前）", distribution, original),
      table("尺度内の項目分析（完全回答者のみ）", ["尺度", "ID", "人数", "残りの合計点との相関", "項目を除いたα"], checks),
    ];
    if (show) tables.push(table("回答者別の尺度得点（匿名ID）", headers, personal));
    return {
      title: "段階評価の集計（" + low + "〜" + high + "点）",
      metrics: [["回答者", data.length + "人"], ["尺度", groups.size + "種類"], ["欠損", missing + "件"]],
      bars: {
        title: "設問ごとの" + cut + "点以上の割合（逆転後・有効回答のみ）",
        rows: stats.filter(row => row[4]).map(row => [row[0], row[9]]), unit: "%", minimumScale: 100,
      },
      tables,
      note: `逆転項目は${low + high}から元の点を引きます。設問別は欠損を除き、尺度得点は${minimum}%以上に回答した人ごとの有効項目平均です。クロンバックのαと項目分析はその尺度の完全回答者に限定し、項目を除く場合も同じ人で計算します。算出できない値は「―」です。αだけで妥当性や一次元性は判断できません。`,
    };
  }

  const likertTool = {
    id: "likert", title: "段階評価の集計と尺度の点検", action: "回答分布と尺度得点を計算する",
    description: "授業評価の逆転項目と無回答を扱い、設問別の分布や尺度の内的一貫性を調べます。",
    keywords: "質問紙 リッカート アンケート クロンバック 信頼性 α係数 平均 標準偏差",
    fields: [
      area("items", "設問ID、尺度名、設問名、方向（順・逆）", "例　Q1,理解,説明が分かりやすい,順　同じ尺度名でまとめます。最大30項目。", { rows: 5 }),
      area("responses", "匿名ID、設問順の回答", "例　A01,4,2,-,5　無回答は - または NA 。1人1行で最大500人。", { rows: 6, maxLength: 60000, preserveWhitespace: true }),
      num("high", "回答の最大値", 2, 10, { step: 1, initial: "5" }),
    ],
    advanced: [
      num("low", "回答の最小値（0か1）", 0, 1, { step: 1, initial: "1" }),
      num("minimum", "尺度得点を出すための最低回答率（%）", 1, 100, { step: 1, initial: "100" }),
      num("cutoff", "高評価として数える点数の下限（逆転後）", 1, 10, { step: 1, hint: "空欄なら最高点のみを数えます。" }),
      select("individual", "回答者別の得点表", [["hide", "表示しない"], ["show", "匿名IDで表示・出力する"]]),
    ],
    example: {
      items: "Q1,理解,要点が分かる,順\nQ2,理解,説明についていけない,逆\nQ3,理解,例題を解ける,順\nQ4,参加,発言しやすい,順\nQ5,参加,質問する機会がない,逆",
      responses: "A01,5,1,4,3,2\nA02,4,2,4,4,1\nA03,3,2,3,2,4\nA04,2,4,3,3,4\nA05,2,5,1,5,1\nA06,4,-,5,4,2",
      high: "5", low: "1", minimum: "66", cutoff: "4", individual: "hide",
    },
    run: likert,
  };

  const tools = [courseTool, figureTool, draftTool, reviewTool, likertTool];
  if (node) module.exports = tools;
  else window.manabi.seminar = tools;
})();
