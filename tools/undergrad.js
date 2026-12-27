(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, table, value, rows, day, iso, time, clock } =
    node ? require("./common.js") : window.manabi.common;
  const integer = (x, label, min, max) => value(x, label, min, max, true);
  const sum = list => list.reduce((a, b) => a + b, 0);
  const split = line => line.split(line.includes("\t") ? "\t" : /[，,]/).map(s => s.trim());
  const choice = (key, allowed) => {
    if (!allowed.includes(key)) throw new Error("選択肢を確認してください。");
    return key;
  };
  function unique(list, label) {
    if (new Set(list).size !== list.length || list.includes("")) throw new Error(label + "に空欄か重複があります。");
    return list;
  }
  function parts(s, count, label) {
    const fields = split(s);
    if (fields.length !== count || fields.includes("")) throw new Error(label + "は空欄なしで" + count + "列にしてください。");
    return fields;
  }
  const records = (raw, label, count, limit) => rows(raw, label, limit).map((s, i) => parts(s, count, label + (i + 1) + "行目"));
  const optional = (raw, ...args) => raw?.trim() ? records(raw, ...args) : [];

  function schedule(v) {
    const base = day(v.start, "計画初日"), buffer = integer(v.buffer || "0", "前倒し日数", 0, 14);
    const week = parts(v.week, 7, "曜日別の時間").map(x => integer(x, "作業時間", 0, 1440));
    const tasks = records(v.jobs, "課題", 4, 80).map(([title, release, due, effort]) => {
      if (title.length > 50) throw new Error("課題名を50文字以内にしてください。");
      const from = day(release), to = day(due), minutes = integer(effort, title, 1, 100000);
      if (from > to || to - base > 365) throw new Error("開始可能日と締切の順を確認し、締切は計画初日から365日後までにしてください。");
      return { title, from, due: to, to: to - buffer, minutes, left: minutes };
    }).sort((a, b) => a.to - b.to || a.from - b.from);
    unique(tasks.map(t => t.title), "課題名");
    const end = tasks.at(-1).due;
    const changes = new Map();
    for (const [date, minutes] of optional(v.exceptions, "変更日", 2, 366)) {
      const d = day(date);
      if (changes.has(d) || d < base || d > end) throw new Error("変更日は計画初日から最終締切までの間で重複なく指定してください。");
      changes.set(d, integer(minutes, date, 0, 1440));
    }
    // 作業を1分単位で分割できる前提。着手できたもののうち最も締切が近い課題を先に処理。
    const daily = [], events = [], checks = [];
    for (let d = base; d <= end; d++) {
      const available = changes.get(d) ?? week[((d + 3) % 7 + 7) % 7];
      let free = available;
      const detail = [];
      for (const t of tasks) {
        if (!free) break;
        if (d < t.from || d > t.to || !t.left) continue;
        const minutes = Math.min(free, t.left);
        t.left -= minutes;
        free -= minutes;
        t.last = d;
        detail.push(t.title + " " + minutes + "分");
      }
      if (detail.length) {
        checks.push(iso(d) + "　" + detail.join("、"));
        events.push({ date: iso(d), title: "課題 " + (available - free) + "分", description: detail.join("\n") });
      }
      daily.push([iso(d), "日月火水木金土"[((d + 4) % 7 + 7) % 7], available, detail.join("、") || "―", free]);
    }
    const missing = sum(tasks.map(t => t.left));
    return {
      title: missing ? "時間の追加や前倒しの見直しが必要です" : "期限内の作業計画",
      metrics: [["課題", tasks.length + "件"], ["確保済み", sum(tasks.map(t => t.minutes - t.left)) + "分"], ["不足", missing + "分"]],
      tables: [
        table("課題ごとの見通し", ["課題", "締切", "目標日", "必要分", "不足分", "完了見込"], tasks.map(t =>
          [t.title, iso(t.due), iso(t.to), t.minutes, t.left, t.left ? (t.due < base ? "期限超過" : t.to < Math.max(t.from, base) ? "目標日が着手前" : "未完了") : iso(t.last)])),
        table("日別の配分", ["日付", "曜", "使える分", "作業内容", "残り分"], daily),
      ],
      events, tasks: checks,
      note: "着手できる課題を締切順に分割して割り当て、目標日の終わりまでを使います。未完了の時間は持ち越しません。締切に時刻指定があるときは前倒ししてください。ICSは作業日の終日予定です。",
    };
  }

  function meeting(v) {
    const duration = integer(v.minutes, "所要時間", 5, 720);
    const step = integer(v.step || "15", "候補の刻み", 5, 120);
    const limit = integer(v.limit || "12", "表示件数", 1, 50);
    const participants = new Set(), dates = new Map();
    for (const [id, date, begin, close] of records(v.slots, "空き時間", 4, 500)) {
      if (!/^[a-z0-9_-]{1,24}$/i.test(id)) throw new Error("IDは英数字・下線・ハイフンで24文字以内です。");
      day(date);
      const start = time(begin), end = time(close, "終了", true);
      if (start >= end) throw new Error(id + " の空き時間は同日内で開始より後に終了してください。");
      participants.add(id);
      if (!dates.has(date)) dates.set(date, new Map());
      const people = dates.get(date);
      if (!people.has(id)) people.set(id, []);
      people.get(id).push([start, end]);
    }
    if (participants.size > 80 || dates.size > 60) throw new Error("80人・60日までで入力してください。");
    const required = v.required ? v.required.trim().split(/[\s,，]+/) : [];
    unique(required, "必須参加者");
    if (required.some(id => !participants.has(id))) throw new Error("必須参加者のIDが空き時間にありません。");
    const minimum = integer(v.minimum || "1", "最低人数", 1, participants.size);
    const plans = [];
    for (const [date, people] of dates) {
      const ranges = [];
      for (const [id, blocks] of people) {
        let prev;
        for (const [a, b] of blocks.sort(([x], [y]) => x - y)) {
          if (prev && prev.end >= a) prev.end = Math.max(prev.end, b);
          else {
            prev = { id, start: a, end: b };
            ranges.push(prev);
          }
        }
      }
      for (let start = 0; start + duration <= 1440; start += step) {
        const available = ranges.filter(r => r.start <= start && r.end >= start + duration).map(r => r.id);
        if (available.length >= minimum && required.every(id => available.includes(id))) {
          plans.push({ date, start, available });
        }
      }
    }
    plans.sort((a, b) => b.available.length - a.available.length || a.date.localeCompare(b.date) || a.start - b.start);
    const top = plans.slice(0, limit), best = top[0];
    const tables = [table("参加人数が多い順", ["日付", "開始", "終了", "人数", "参加可", "不参加"], top.map(({ date, start, available }) =>
      [date, clock(start), clock(start + duration), available.length, available.join("・"), [...participants].filter(x => !available.includes(x)).join("・") || "―"]))];
    tables.push(table("候補全体での参加機会", ["ID", "区分", "参加できる候補数"], Array.from(participants, id =>
      [id, required.includes(id) ? "必須" : "任意", plans.filter(p => p.available.includes(id)).length])));
    // 日付と顔ぶれが同じ枠は最初のものだけで十分。必須者は両日、他の人は1度だけ。
    const options = new Map();
    for (const p of plans) {
      const key = p.date + ":" + p.available.join(",");
      if (!options.has(key)) options.set(key, { ...p, members: new Set(p.available) });
    }
    const patterns = Array.from(options.values());
    let coverage = best?.available.length || 0, optimum;
    for (let i = 0; i < patterns.length && coverage < participants.size; i++) {
      const x = patterns[i];
      for (let j = i + 1; j < patterns.length; j++) {
        const y = patterns[j];
        if (x.date === y.date || x.available.length + y.available.length - required.length <= coverage) continue;
        let count = x.available.length;
        for (const id of y.available) if (!x.members.has(id)) count++;
        if (count <= coverage || count + required.length < 2 * minimum) continue;
        coverage = count;
        optimum = [x, y];
        if (coverage === participants.size) break;
      }
    }
    const sessions = optimum || (best ? [best] : []);
    if (optimum) {
      const [x, y] = sessions;
      x.assigned = x.available.filter(id => !y.members.has(id) || required.includes(id));
      y.assigned = y.available.filter(id => !x.members.has(id) || required.includes(id));
      for (const id of x.available) {
        if (y.members.has(id) && !required.includes(id)) {
          (x.assigned.length <= y.assigned.length ? x : y).assigned.push(id);
        }
      }
      sessions.sort((a, b) => a.date.localeCompare(b.date));
    }
    if (sessions.length) {
      tables.unshift(table("推奨する出席先", ["日付", "開始", "終了", "人数", "参加ID"], sessions.map(s => {
        const group = s.assigned || s.available;
        return [s.date, clock(s.start), clock(s.start + duration), group.length, group.join("・")];
      })));
      const excluded = [...participants].filter(id => !sessions.some(s => s.available.includes(id)));
      if (excluded.length) tables.splice(1, 0, table("別途フォローが必要な人", ["ID"], excluded.map(id => [id])));
    }
    return {
      title: optimum ? "別日の2回開催で参加者を増やせます" : best ? "1回で最も多くの人が参加できます" : "該当なし。所要時間や最低人数を見直してください",
      metrics: [["1回での最大", (best?.available.length || 0) + "人"], ["推奨案の実人数", coverage + " / " + participants.size + "人"], ["候補", plans.length + "枠"]],
      tables, events: sessions.map(s => ({ date: s.date, start: clock(s.start), duration, title: "ゼミ（開催候補）" })),
      note: "日本時間の0時から" + step + "分刻み。別日の2枠で参加できる実人数が増える場合のみ分割します。必須参加者は両日、他の人は1回だけです。どちらも選べる人は人数の少ない方に割り当てます。ICSは推奨案の日時のみです。",
    };
  }

  const stamp = seconds => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
  function parseStamp(s) {
    if (!/^(?:\d{1,2}:[0-5]\d:|\d{1,4}:)[0-5]\d$/.test(s)) throw new Error("時間は 分:秒 または 時:分:秒 で入力してください。秒は2桁です。");
    const seconds = s.split(":").reduce((t, part) => t * 60 + Number(part), 0);
    if (seconds > 359999) throw new Error("録音時間は100時間未満です。");
    return seconds;
  }

  function audioNotes(v) {
    const duration = v.duration ? parseStamp(v.duration) : null;
    const lead = integer(v.lead || "0", "聞き直す前の秒数", 0, 30);
    const notes = rows(v.chapters, "メモ", 300).map((line, i) => {
      const item = line.match(/^(\S+)\s+(.+)$/);
      if (!item || !item[2].trim() || item[2].length > 250) throw new Error((i + 1) + "行目に時間と250文字以内のメモを入力してください。");
      const start = parseStamp(item[1]);
      if (duration !== null && start >= duration) throw new Error((i + 1) + "行目の時間が録音の長さ以上です。");
      return { start, title: item[2].trim() };
    }).sort((a, b) => a.start - b.start);
    unique(notes.map(x => x.start), "メモの開始時刻");
    const all = notes.map(({ start, title }, i) => ({
      title, start, end: notes[i + 1]?.start ?? duration, seek: Math.max(0, start - lead),
    }));
    const cues = all.filter(c => !v.keyword || c.title.toLowerCase().includes(v.keyword.toLowerCase()));
    return {
      title: "講義の聞き直しリスト", cues,
      metrics: [["全メモ", all.length + "件"], ["該当", cues.length + "件"], ["再生開始", lead + "秒前から"]],
      tables: [table("時刻付きノート", ["開始", "終了", "長さ", "メモ"], cues.map(c =>
        [stamp(c.start), c.end ? stamp(c.end) : "末尾", c.end ? stamp(c.end - c.start) : "―", c.title]))],
      note: "次のメモの直前までが1区間です。絞り込みで区間は変わりません。録音自体は作業ファイルに含まれません。再開時に同じ音声を選んでください。",
    };
  }

  function budget(v) {
    const start = day(v.month + "-01", "開始月");
    const periods = integer(v.periods || "12", "期間", 2, 36);
    const reserve = integer(v.reserve || "0", "確保したい金額", 0, 1e9);
    let balance = integer(v.opening, "開始残高", -1e9, 1e9);
    const monthly = records(v.fixed, "定期収支", 2, 80).map(([label, s]) => [label, integer(s, label, -1e8, 1e8)]);
    const calendar = Array.from({ length: periods }, (_, i) => {
      const month = new Date(start * 86400000);
      month.setUTCMonth(month.getUTCMonth() + i);
      if (month.getUTCFullYear() > 9999) throw new Error("終了月は9999年以内にしてください。");
      return month.toISOString().slice(0, 7);
    });
    const extras = optional(v.changes, "臨時収支", 3, 200).map(([m, name, amount]) => {
      if (!calendar.includes(m)) throw new Error(m + " は集計する月の範囲外です。");
      return [m, name, integer(amount, name, -1e8, 1e8)];
    });
    let lowest = Infinity, needed = 0, lowestMonth = "", net = 0;
    const detail = [], points = [[0, balance]], checks = [];
    for (const [i, m] of calendar.entries()) {
      const once = extras.filter(([when]) => when === m);
      const flows = [...monthly.map(([, n]) => n), ...once.map(([, , n]) => n)];
      const received = sum(flows.filter(n => n > 0)), spent = -sum(flows.filter(n => n < 0)) || 0;
      net += received - spent;
      balance += received - spent;
      if (balance < lowest) { lowest = balance; lowestMonth = m; }
      const short = Math.max(0, reserve - balance);
      needed = Math.max(needed, Math.ceil(short / (i + 1)));
      if (short) checks.push(m + "末に必要な追加資金 " + short.toLocaleString("ja-JP") + "円を見直す");
      detail.push([m, received, spent, received - spent, balance, short, once.map(([, label, amount]) => label + " " + amount).join("、")]);
      points.push([i + 1, balance]);
    }
    return {
      title: "学費・生活費を含めた月末の資金計画", tasks: checks,
      metrics: [["期間収支", net.toLocaleString("ja-JP") + "円"], ["最低月末残高 " + lowestMonth, lowest.toLocaleString("ja-JP") + "円"],
        ["毎月必要な改善額", needed.toLocaleString("ja-JP") + "円"]],
      tables: [table("月別の残高推移（円）", ["月", "収入", "支出", "収支", "月末残高", "目標への不足", "臨時分"], detail)],
      curves: [{ title: "月末残高と目標額", xLabel: "経過月（0は開始時）", yLabel: "残高（円）",
        series: [{ label: "残高", points }, { label: "目標", points: [[0, reserve], [periods, reserve]] }] }],
      note: "全ての月末に目標を維持するため、初月から毎月同額を節約または追加で受け取る場合の最小額です。月内の入出金の順序や利息は考慮しません。",
    };
  }

  // 順序と直前条件の偏りを抑える Williams デザイン。奇数条件では逆順も1組ずつ追加する。
  function counterbalance(v) {
    const names = unique(rows(v.conditions, "条件", 16), "条件名");
    const people = unique(rows(v.ids, "参加ID", 400), "参加ID");
    if (names.some(x => x.length > 40) || people.some(x => x.length > 24)) throw new Error("条件名は40文字、参加IDは24文字までです。");
    const n = names.length;
    if (n < 2) throw new Error("2条件以上を入力してください。");
    const first = Array.from({ length: n }, (_, i) => i % 2 ? (i + 1) / 2 : (n - i / 2) % n);
    const orders = names.map((_, i) => first.map(k => (k + i) % n));
    if (n % 2) orders.push(...orders.map(seq => seq.slice().reverse()));
    const offset = integer(v.offset || "0", "割り当て済み人数", 0, 1000000);
    const positions = names.map(() => Array(n).fill(0)), pairs = names.map(() => Array(n).fill(0));
    const detail = people.map((id, i) => {
      const index = (i + offset) % orders.length, order = orders[index];
      order.forEach((k, j) => {
        positions[k][j]++;
        if (j > 0) pairs[order[j - 1]][k]++;
      });
      return [id, index + 1, ...order.map(k => names[k])];
    });
    const heads = names.map((_, i) => i + 1 + "回目");
    const next = (orders.length - people.length % orders.length) % orders.length;
    return {
      title: "課題の提示順と順序効果の点検",
      metrics: [["人数", people.length], ["1周期", orders.length + "人"], ["今回分の周期完成まで", next + "人"],
        ["通算の周期完成まで", (orders.length - (offset + people.length) % orders.length) % orders.length + "人"]],
      tables: [
        table("参加者用の実施順", ["ID", "系列", ...heads], detail),
        table("各位置に現れる回数", ["条件", ...heads], positions.map((row, i) => [names[i], ...row])),
        table("直前条件（行）から次の条件（列）への回数", ["前 ＼ 次", ...names], pairs.map((row, i) => [names[i], ...row])),
      ],
      note: "各参加者が全条件を1回ずつ試す計画です。周期がそろうと各位置と隣り合う異なる条件の組が均等になります。入力順に割り当てます。無作為化や順序効果の除去を保証するものではありません。",
    };
  }

  function glossary(v) {
    const entries = records(v.terms, "辞書", 2, 150);
    unique(entries.map(([from]) => from), "検索語");
    if (entries.flat().some(x => x.length > 60) || entries.some(([a, b]) => a === b)) throw new Error("各語は60文字までです。検索語と統一後の語は別にしてください。");
    const mode = choice(v.mode || "part", ["part", "word"]);
    const exceptions = v.protect ? rows(v.protect, "変更しない語句", 100) : [];
    if (exceptions.some(s => s.length > 100)) throw new Error("変更しない語句は各100文字までです。");
    const exact = new Map(entries);
    unique([...exact.keys(), ...exceptions], "辞書と変更しない語句");
    const candidates = [...exact.keys()].sort((a, b) => b.length - a.length)
      .map(s => s.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&"));
    const pattern = new RegExp(candidates.join("|"), "gu");
    const changes = [], counts = new Map();
    const body = v.body.replace(/\r\n?/g, "\n");
    if (!body.trim() || body.length > 60000) throw new Error("本文は6万文字以内で入力してください。");

    // 保護語と置換語が途中から重なる場合も、保護範囲をまたいで置き換えない。
    const boundaries = new Int32Array(body.length + 1);
    for (const phrase of exceptions) {
      for (let at = body.indexOf(phrase); at >= 0; at = body.indexOf(phrase, at + 1)) {
        boundaries[at]++;
        boundaries[at + phrase.length]--;
      }
    }
    let position = 0;
    const corrected = body.split("\n").map((line, i) => {
      let last = 0, depth = 0, result = "";
      function convert(end) {
        return line.slice(last, end).replace(pattern, (match, offset) => {
          const at = last + offset;
          if (mode === "word" && /[a-zA-Z0-9_]/.test(line.charAt(at - 1) + line.charAt(at + match.length))) return match;
          if (changes.length >= 1000) throw new Error("候補が1,000件を超えました。本文や辞書を分けてください。");
          const to = exact.get(match);
          changes.push([i + 1, match, to, line.slice(Math.max(0, at - 12), at) + "【" + match + "】" + line.slice(at + match.length, at + match.length + 12)]);
          counts.set(match, (counts.get(match) || 0) + 1);
          return to;
        });
      }
      for (let j = 0; j <= line.length; j++) {
        const delta = boundaries[position + j];
        if (!delta) continue;
        if (depth === 0) {
          result += convert(j);
          last = j;
        }
        depth += delta;
        if (depth === 0) {
          result += line.slice(last, j);
          last = j;
        }
      }
      position += line.length + 1;
      return result + convert(line.length);
    }).join("\n");
    const tables = [table("辞書別の該当数", ["検索語", "統一後", "件数"], entries.map(([a, b]) => [a, b, counts.get(a) || 0]))];
    if (changes.length) tables.push(table("変更候補の前後", ["行", "元の語", "修正案", "元の文脈"], changes));
    return {
      title: "表記を統一した本文案", text: corrected, tables, extract: "本文案だけをコピー",
      metrics: [["変更候補", changes.length + "件"], ["該当した語", counts.size + "種類"]],
      note: "大文字と小文字を区別し、同じ位置では長い語を優先します。左から1回だけ処理します。引用や固有名詞への置き換えは、変更前の文脈と照合してください。",
    };
  }

  function library(v) {
    const records = [];
    let current, previous;
    for (const line of v.ris.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) {
      if (!line.trim()) continue;
      const m = line.match(/^([A-Z0-9]{2})[ \t]+-[ \t]?(.*)$/);
      if (!m) {
        if (!current || !previous || !/^[ \t]/.test(line)) throw new Error("RISの各行は TI  - 題名 のように指定してください。");
        const list = current.get(previous);
        list[list.length - 1] += " " + line.trim();
        continue;
      }
      const [, key, data] = m;
      if (key === "TY") {
        if (current) throw new Error("次の文献の前に ER  - が必要です。");
        current = new Map();
      }
      if (!current) throw new Error("各文献は TY  - から始めます。");
      if (key === "ER") {
        records.push(current);
        current = null;
        continue;
      }
      if (!current.has(key)) current.set(key, []);
      current.get(key).push(data.trim());
      previous = key;
    }
    if (current || !records.length || records.length > 300) throw new Error("RISは1〜300件、各文献の最後は ER  - で閉じてください。");
    const sort = choice(v.sort || "source", ["source", "year", "author"]);
    const max = integer(v.authors || "5", "著者表示数", 1, 40);
    const registry = new Map(), warnings = [];
    const index = records.map((item, i) => {
      const field = (...keys) => keys.map(k => item.get(k)?.[0]).find(Boolean) || "";
      const title = field("TI", "T1", "CT"), source = field("JO", "JF", "T2", "JA", "PB");
      const authors = (item.get("AU") || item.get("A1") || []).filter(Boolean);
      const year = field("PY", "Y1", "DA").match(/\d{4}/)?.[0] || "";
      const doi = field("DO").replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, "");
      const fields = { 題名: title, 著者: authors[0], 年: year, 掲載先: source };
      for (const [label, text] of Object.entries(fields)) if (!text) warnings.push([i + 1, label + "が未記入", "―"]);
      if (doi && !/^10\.\d{4,9}\/\S+$/i.test(doi)) warnings.push([i + 1, "DOIの形式を確認", doi]);
      const clean = s => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
      const keys = [];
      if (doi) keys.push(["DOI", doi.toLowerCase()]);
      if (title && year) keys.push(["題名と年", JSON.stringify([clean(title), year])]);
      for (const [key, code] of keys) {
        const k = key + code;
        if (registry.has(k)) warnings.push([i + 1, key + "が同じ", "元の" + registry.get(k) + "件目"]);
        else registry.set(k, i + 1);
      }
      const page = [field("SP"), field("EP")].filter(Boolean).join("–");
      const volume = field("VL") + (field("IS") ? "(" + field("IS") + ")" : "");
      const by = authors.slice(0, max).join("・") + (authors.length > max ? " ほか" : "");
      const line = [by || "著者未記入", "（" + (year || "年未記入") + "）", title || "題名未記入", source, volume, page, doi && "doi:" + doi].filter(Boolean).join(" ");
      return { number: i + 1, authors: authors.join("・"), year, title, source, volume, page, doi, line };
    });
    if (sort === "year") index.sort((a, b) => Number(b.year) - Number(a.year));
    if (sort === "author") index.sort((a, b) => a.authors.localeCompare(b.authors, "ja"));
    const tables = [table("検索用の書誌台帳", ["元の順", "著者", "年", "題名", "掲載先", "巻号", "頁", "DOI"],
      index.map(r => [r.number, r.authors, r.year, r.title, r.source, r.volume, r.page, r.doi]))];
    if (warnings.length) tables.unshift(table("欠落と重複候補", ["元の順", "要確認", "該当"], warnings));
    return {
      title: "RISから抽出した文献リスト", text: index.map(r => r.line).join("\n"), extract: "文献リストだけをコピー",
      metrics: [["文献", records.length + "件"], ["確認項目", warnings.length + "件"]], tables,
      note: "書誌の簡易表示です。重複候補も残してあります。実在確認や指定の引用形式への厳密な変換は行いません。元の文献で確認してください。",
    };
  }

  const tools = [
    {
      id: "audio-notes", title: "講義録音の区間再生と時刻メモ", action: "聞き直しリストを更新",
      description: "音声を聞きながらメモを付け、復習したい箇所だけを指定した速さで繰り返し再生します。",
      keywords: "ボイスメモ 録音 講義 復習 音声 頭出し 聞き取り リスニング 倍速",
      fields: [area("chapters", "開始時刻とメモ", "例　12:05 例題の解説　1行に1件、300件まで。時刻は重複不可。入力例はクリアで消せます。音声を使わず索引だけでも作れます。", { rows: 7, maxLength: 80000 })],
      advanced: [input("duration", "録音の長さ（分:秒 または 時:分:秒）"), num("lead", "各区間の何秒前から聞くか", 0, 30, { step: 1 }),
        input("keyword", "聞き直すメモの検索語")],
      example: { chapters: "00:00 今日の課題\n01:20 測定誤差の考え方\n04:55 例題の解説\n08:30 レポート提出時の注意", duration: "12:00", lead: "3", keyword: "" },
      run: audioNotes,
    },
    {
      id: "assignment-load", title: "課題の締切と作業時間の配分", action: "日ごとに時間を割り当てる",
      description: "複数の締切と曜日ごとの空き時間から、どの日に何分取り組むかと不足時間を割り出します。",
      keywords: "レポート 課題 計画 スケジュール 提出 時間管理",
      fields: [
        input("start", "計画の初日", { type: "date" }),
        area("jobs", "課題名、着手可能日、締切日、残り作業分数", "例　製図,2027-04-05,2027-04-09,180　80件まで。締切当日も作業できます。"),
        input("week", "月〜日の順に使える時間（分）", { hint: "月曜から7日分。例　60,30,90,60,0,120,90" }),
      ],
      advanced: [num("buffer", "締切の何日前を目標にするか", 0, 14, { step: 1 }),
        area("exceptions", "特定の日だけ使える時間を変更", "日付、分数。休みは0分。祝日は自動判定しません。")],
      example: { start: "2027-04-05", jobs: "製図,2027-04-05,2027-04-09,120\n英語の発表,2027-04-06,2027-04-11,90\n実験レポート,2027-04-08,2027-04-12,210",
        week: "60,30,90,60,0,120,90", buffer: "1", exceptions: "2027-04-06,0" },
      run: schedule,
    },
    {
      id: "shared-slot", title: "ゼミの分割開催と参加者の配分", action: "集まれる時間帯を探す",
      description: "全員が集まれないときに別日の2回開催を検討し、参加できる人数が最も多い出席案を作ります。",
      keywords: "打合せ 会議 グループワーク 日程調整 空きコマ 研究室",
      fields: [area("slots", "参加ID、日付、空き開始、終了", "例　A,2027-04-06,15:00,18:00　同じ人の空き時間は複数行で。最大500行。", { rows: 7, maxLength: 30000 }),
        num("minutes", "所要時間（分）", 5, 720, { step: 1 })],
      advanced: [input("required", "必ず参加する人のID（空白区切り）"), num("minimum", "最低参加人数", 1, 80, { step: 1 }),
        num("step", "何分刻みで探すか", 5, 120, { step: 1, initial: "15" }), num("limit", "表示する候補数", 1, 50, { step: 1, initial: "12" })],
      example: { slots: "A,2027-04-06,15:00,18:00\nB,2027-04-06,15:30,17:00\nC,2027-04-06,16:00,18:00\nA,2027-04-07,13:00,15:30\nD,2027-04-07,14:30,16:00",
        minutes: "60", required: "A", minimum: "2", step: "30", limit: "10" },
      run: meeting,
    },
    {
      id: "term-proof", title: "専門用語の表記ゆれ校正", action: "変更箇所と本文案を確認",
      description: "自分の用語辞書で表記をそろえ、修正案と変更した行の前後を見比べます。",
      keywords: "レポート 論文 推敲 置換 統一 用字 校閲",
      fields: [area("terms", "検索語、統一後の語", "例　センサー,センサ　最大150組。語にカンマを含むときはタブで区切ります。"),
        area("body", "原稿", "改行を保ったまま6万文字まで。", { preserveWhitespace: true, rows: 7, maxLength: 60000 })],
      advanced: [area("protect", "変更しない語句", "1行に1つ。検索語を含む長い固有名詞などを登録できます。"),
        select("mode", "一致の条件", [["part", "文字列が一致"], ["word", "前後が半角英数字・下線の場合を除く"]])],
      example: { terms: "センサー,センサ\n誤差率,相対誤差\nデーター,データ", body: "センサー実習では温度センサーを使用した。\nデーターを整理し、誤差率を調べた。", protect: "センサー実習", mode: "part" },
      run: glossary,
    },
    {
      id: "ris-library", title: "RIS文献台帳と重複チェック", action: "書誌情報を整理",
      description: "図書館などのRIS出力から書誌台帳と文献リストを作り、DOIの重複や未記入の項目を探します。",
      keywords: "文献管理 参考文献 論文 書誌情報 書き出し RIS Zotero",
      fields: [area("ris", "RIS形式の文献データ", "UTF-8の.risファイルを読み込むか、TY  - から ER  - までを貼り付けます。最大300件。", { rows: 10, maxLength: 120000, accept: ".ris,.txt", preserveWhitespace: true })],
      advanced: [select("sort", "文献の並び", [["source", "入力順"], ["year", "新しい年から"], ["author", "著者名順"]]),
        num("authors", "簡易リストの著者表示数", 1, 40, { step: 1, initial: "5" })],
      example: { ris: "TY  - JOUR\nAU  - 研究者A\nPY  - 2026\nTI  - 測定条件の比較（架空例）\nJO  - 演習用紀要\nVL  - 3\nSP  - 1\nEP  - 9\nER  -\n\nTY  - JOUR\nTI  - 測定条件の比較（架空例）\nPY  - 2026\nER  -", sort: "year", authors: "5" },
      run: library,
    },
    {
      id: "student-budget", title: "学費と生活費の資金計画", action: "月ごとの残高を試算",
      description: "定期収支と学費などの大きな支払いを合わせ、残高が最も低い月と毎月の改善額を調べます。",
      keywords: "家計 奨学金 バイト 仕送り 家賃 貯金 シミュレーション",
      fields: [input("month", "開始月（年4桁-月2桁）"), num("opening", "開始時の残高（円）", -1e9, 1e9, { step: 1 }),
        area("fixed", "毎月の項目名、金額（円）", "支出にはマイナスを付けます。すべて架空の例です。実際の手取りと支払金額で試してください。")],
      advanced: [num("periods", "試算する月数", 2, 36, { step: 1, initial: "12" }),
        num("reserve", "月末に残したい額（円）", 0, 1e9, { step: 1 }), area("changes", "臨時の年月、項目名、金額（円）", "例　2027-05,教材費,-12000　毎月分への追加です。")],
      example: { month: "2027-04", opening: "220000", fixed: "仕送り,60000\nアルバイト,65000\n家賃,-56000\n食費,-32000\nその他,-21000",
        periods: "12", reserve: "50000", changes: "2027-04,前期学費,-160000\n2027-07,臨時収入,40000\n2027-10,後期学費,-180000" },
      run: budget,
    },
    {
      id: "task-order", title: "実験課題の提示順の均等化", action: "提示順と偏りを確認",
      description: "複数の課題を試す順番を参加者ごとに変え、各位置や直前の課題の偏りを確認します。",
      keywords: "実験計画 カウンターバランス ラテン方格 順序効果 Williams",
      fields: [area("conditions", "比較条件を1行に1つ", "操作方法など2〜16条件。", { rows: 4 }),
        area("ids", "参加IDを1行に1人", "個人名は使わず、最大400人まで。", { rows: 6 })],
      advanced: [num("offset", "既に割り当てた人数", 0, 1000000, { step: 1, hint: "続きの系列から始めます。集計対象は今回の入力分のみです。" })],
      example: { conditions: "タッチ\nマウス\nキー", ids: "P01\nP02\nP03\nP04\nP05\nP06", offset: "0" },
      run: counterbalance,
    },
  ];
  if (node) module.exports = tools;
  else window.manabi.undergrad = tools;
})();
