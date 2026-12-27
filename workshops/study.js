(function () {
  "use strict";

  const numberField = (key, label, min, max, initial = "", hint = "") =>
    ({ key, type: "number", label, min, max, step: 1, initial, hint });
  const listField = (key, label, hint, maxLength = 4000) =>
    ({ key, type: "textarea", label, hint, maxLength, rows: 3 });
  const selectField = (key, label, options) =>
    ({ key, type: "select", label, options, initial: options[0][0] });
  const clockField = { key: "startTime", label: "開始時刻", type: "time", hint: "指定すると時刻付きの予定を作ります。空欄なら終日です。" };
  const cardPoints = numberField("cardPoints", "練習1問の配点", 1, 100, "1", "2点以上で部分点も記録できます。");

  function integer(raw, min, max, name) {
    const text = raw.normalize("NFKC").trim();
    const n = Number(text);
    if (!/^\d+$/.test(text) || n < min || n > max) throw new Error(`${name}は${min}〜${max}の整数で指定してください。`);
    return n;
  }

  function dateAfter(iso, days) {
    const date = new Date(`${iso}T00:00:00Z`);
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== iso) throw new Error("日付を YYYY-MM-DD 形式で正しく指定してください。");
    date.setUTCDate(date.getUTCDate() + days);
    if (date.getUTCFullYear() > 9999) throw new Error("予定が西暦9999年を超えます。");
    return date.toISOString().slice(0, 10);
  }

  function define(summary, fields, example, extend) {
    return {
      summary, fields: fields.map(field => ({ ...field, optional: true })), example,
      refine(values, result, tool, random = Math.random) {
        const input = { ...values };
        for (const field of fields) {
          const { key, type, label, initial, min, max, maxLength } = field;
          const raw = input[key] ?? "";
          if (typeof raw !== "string" || raw.length > (maxLength || 32)) throw new Error(`${label}の形式や長さを確認してください。`);
          const value = raw.trim() || initial || "";
          input[key] = value;
          if (!value) continue;
          if (type === "number") input[key] = integer(value, min, max, label);
          if (type === "select" && !field.options.some(([id]) => id === value)) throw new Error(`${label}を選び直してください。`);
          if (type === "time" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(`${label}は時:分で指定してください。`);
          if (type === "date") dateAfter(value, 0);
        }
        const enhanced = extend(input, result, tool, random);
        for (const card of enhanced.practice || []) {
          card.topic = tool.title;
          card.points = input.cardPoints || 1;
        }
        return enhanced;
      },
    };
  }

  function lines(text) {
    return text ? text.split(/\r\n?|\n/).map(s => s.trim()) : [];
  }

  function entries(text, label, min = 2, max = min) {
    const rows = new Map();
    lines(text).forEach((line, i) => {
      const cells = line.split(line.includes("\t") ? "\t" : /[,，]/).map(s => s.trim());
      if (cells.length < min || cells.length > max || cells.includes("")) {
        throw new Error(`${label}の${i + 1}行目の列数と空欄を確認してください。`);
      }
      const [key, ...items] = cells;
      if (rows.has(key)) throw new Error(`${label}の${i + 1}行目の指定が重複しています。`);
      rows.set(key, items);
    });
    return rows;
  }

  function shuffled(array, random) {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function keysOf(result) {
    return result.answers.split("\n").map(line => line.replace(/^\d+\. /, ""));
  }

  function numbered(values) {
    return values.map((value, i) => `${i + 1}. ${value}`).join("\n");
  }

  function vocabulary(v, result, tool, random) {
    const required = new Set(lines(v.mustStudy));
    const notes = entries(v.memory, "覚え方");
    const size = result.tables[0].rows.length;
    if (required.size > size) throw new Error("優先語の数が出題数を超えています。");
    const all = required.size || notes.size ? tool.run({ ...v, count: "" }, random) : result;
    const answers = keysOf(all);
    const pairs = new Map(all.tables[0].rows.map(([, prompt], i) => [prompt, answers[i]]));
    for (const word of [...required, ...notes.keys()]) {
      if (!pairs.has(word)) throw new Error("優先語と覚え方は、選んだ出題方向の問題側の語句と一致させてください。");
    }
    const rest = [...pairs.keys()].filter(word => !required.has(word)).slice(0, size - required.size);
    const selected = required.size ? shuffled([...required, ...rest], random) : rest;
    result.tables[0].rows = selected.map((word, i) => [i + 1, word, ""]);
    result.practice = selected.map(question => {
      const answer = pairs.get(question);
      const hint = v.direction === "ja-en" ? `最初の候補は${Array.from(answer.split(" ／ ")[0]).length}文字です。` : "";
      return { question, answer, hint, explanation: notes.get(question)?.[0] || "" };
    });
    result.answers = numbered(result.practice.map(card =>
      card.answer + (card.explanation ? `　覚え方　${card.explanation}` : "")));
    return result;
  }

  function duration(seconds) {
    return `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒`;
  }

  function reading(v, result) {
    const words = Number.parseInt(result.metrics[1][1], 10);
    const seconds = Number(v.minutes) * 60 + Number(v.seconds);
    const records = entries(v.history, "過去の記録", 3, 5);
    if (records.size > 29 || records.has("今回")) throw new Error("過去の記録は29件までで、名称に「今回」は使えません。");
    records.set("今回", [String(words), String(seconds), ...(v.total ? [v.correct, v.total] : [])]);
    const rows = [];
    for (const [label, values] of records) {
      if (values.length === 3) throw new Error("正答数と設問数は両方指定してください。");
      const [w, s, c, t] = values;
      const count = integer(w, 1, 50000, "語数");
      const elapsed = integer(s, 1, 60000, "読解秒数");
      const questions = t ? integer(t, 1, 1000, "設問数") : 0;
      const accuracy = questions ? 100 * integer(c, 0, questions, "正答数") / questions : null;
      const speed = count * 60 / elapsed;
      const checks = [];
      if (v.speedGoal) checks.push(speed >= v.speedGoal ? "速度達成" : "速度未達");
      if (v.accuracyGoal) checks.push(accuracy === null ? "正答率未計測" : accuracy >= v.accuracyGoal ? "正答率達成" : "正答率未達");
      rows.push([label, count, duration(elapsed), Number(speed.toFixed(1)), accuracy === null ? "―" : `${accuracy.toFixed(1)}%`, checks.join("・") || "―"]);
    }
    result.tables = [{ title: "読解記録の比較", headers: ["記録", "語数", "時間", "WPM", "正答率", "目標との比較"], rows }];
    result.bars = { title: "読解速度の推移", unit: "WPM", rows: rows.map(row => [row[0], row[3]]) };
    if (v.speedGoal) {
      const checkpoints = [];
      const step = Math.ceil(words / 20 / 50) * 50;
      for (let end = step; end < words + step; end += step) {
        const at = Math.min(words, end);
        const actual = seconds * at / words;
        const goal = 60 * at / v.speedGoal;
        checkpoints.push([at, duration(Math.round(goal)), duration(Math.round(actual)), Math.round(actual - goal)]);
      }
      result.tables.push({ title: "次回の通過時間の目安", headers: ["累計語数", "目標ペース", "今回の平均ペース", "差（秒）"], rows: checkpoints });
      result.note += " 通過時間は一定の速さで読んだ場合の概算です。差が正なら、その秒数を縮めると目標に届きます。";
    }
    if (v.accuracyGoal && v.total) {
      const needed = Math.ceil(v.accuracyGoal * Number(v.total) / 100);
      result.text += `\n正答率${v.accuracyGoal}%に必要な正答は${v.total}問中${needed}問です。`;
    }
    return result;
  }

  function cloze(v, result, tool, random) {
    const answers = keysOf(result);
    const extra = lines(v.extra);
    if (extra.length && v.bank !== "yes") throw new Error("追加の選択肢を使う場合は語群を表示してください。");
    const seen = new Set(answers.map(normalize));
    for (const option of extra) {
      if (!option || seen.has(normalize(option))) throw new Error("追加の選択肢に空欄か、正解・他の選択肢と重なる語があります。");
      seen.add(normalize(option));
    }
    const mark = "\n\n語群\n";
    const end = v.bank === "yes" ? result.text.lastIndexOf(mark) : result.text.length;
    const body = result.text.slice(0, end);
    let count = 0;
    const exercise = body.replace(/\((\d+)\) ________/g, (whole, n) => {
      if (+n !== ++count || count > answers.length) throw new Error("本文の既存の空欄記号を取り除いてください。");
      if (v.clue === "none") return whole;
      const mask = answers[count - 1].split(/\s+/).map(word => {
        const chars = Array.from(word);
        return chars.map((ch, i) => i === 0 && v.clue === "first" && chars.length > 1 ? ch : "_").join("");
      });
      return `(${n}) ${mask.join(" ")}`;
    });
    result.text = exercise + (extra.length ? mark + shuffled([...answers, ...extra], random).join(" ／ ") : result.text.slice(end));
    const blanks = [...body.matchAll(/\((\d+)\) ________/g)];
    result.practice = blanks.map((match, i) => {
      const before = body.slice(Math.max(0, match.index - 90), match.index);
      const after = body.slice(match.index + match[0].length, match.index + match[0].length + 90);
      const answer = answers[i];
      const hint = `空欄には${answer.split(/\s+/).length}語入ります。`;
      return { question: `空欄 ${i + 1}\n${before}【　　　】${after}`, answer, hint, explanation: before + answer + after };
    });
    return result;
  }

  function unscramble(v, result, tool, random) {
    const cues = lines(v.translations);
    const answers = keysOf(result);
    if (cues.length && (cues.length !== answers.length || cues.includes(""))) throw new Error("和訳は英文と同じ行数で、空行を入れずに入力してください。");
    const original = result.text.split("\n").filter(line => /^\d+\. /.test(line));
    result.practice = lines(v.sentences).filter(Boolean).map((line, i) => {
      let task = original[i].replace(/^\d+\. /, "");
      if (v.anchor !== "none") {
        const punctuation = line.match(/[.?!]+$/)?.[0] || "";
        const body = line.slice(0, line.length - punctuation.length).trim();
        const parts = body.split(body.includes("/") ? "/" : /\s+/).map(s => s.trim());
        const lead = parts.shift();
        const tail = v.anchor === "ends" ? parts.pop() : "";
        if (new Set(parts).size < 2) throw new Error(`${i + 1}問目の固定後に異なる語句を2つ以上残してください。`);
        const mixed = shuffled(parts, random);
        if (mixed.every((part, index) => part === parts[index])) mixed.push(mixed.shift());
        task = `${lead} （ ${mixed.join(" / ")} ）${tail ? " " + tail : ""}${punctuation}`;
      }
      const question = (cues[i] ? cues[i] + "\n" : "") + task;
      return { question, answer: answers[i], explanation: cues[i] || "" };
    });
    if (cues.length || v.anchor !== "none") {
      result.text = numbered(result.practice.map(card => card.question + "\n\n　________________________________________________\n"));
    }
    return result;
  }

  function event(date, title, description, time, minutes) {
    if (time && minutes > 1440) throw new Error(`${date}の所要時間が24時間を超えます。配分か所要時間を調整してください。`);
    return time ? { date, title, description, start: time, duration: minutes } : { date, title, description };
  }

  // 1日の上限を超えない共通の割当数を探してから、端数を早い日から配る。
  function balancedCounts(total, caps) {
    const capacity = caps.reduce((sum, cap) => sum + cap, 0);
    if (capacity < total) throw new Error(`学習枠が${total - capacity}問分不足します。曜日別上限か予備日数を調整してください。`);
    let low = 0;
    let high = total;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (caps.reduce((sum, cap) => sum + Math.min(cap, mid), 0) > total) high = mid - 1;
      else low = mid;
    }
    const counts = caps.map(cap => Math.min(cap, low));
    let extra = total - counts.reduce((sum, count) => sum + count, 0);
    return counts.map((n, i) => {
      if (n >= caps[i] || !extra) return n;
      extra--;
      return n + 1;
    });
  }

  function exercise(v, result) {
    const slots = result.tables[0].rows;
    const from = Number(v.first);
    const last = Number(v.last);
    const first = v.completed ? v.completed + 1 : from;
    if (v.completed && (v.completed < from || v.completed > last)) throw new Error("完了した番号は学習範囲内で入力してください。");
    if (v.spare > slots.length) throw new Error("予備日数が学習可能日数を超えています。");
    const caps = new Map();
    for (const [days, [limit]] of entries(v.limits, "曜日別上限")) {
      for (const day of days) {
        if (!"日月火水木金土".includes(day) || caps.has(day)) throw new Error("曜日別上限には「月火,5」のように、重複なしで曜日を書いてください。");
        caps.set(day, integer(limit, 0, 999999, "上限"));
      }
    }
    const total = last - first + 1;
    const daily = slots.map(([date], i) => i >= slots.length - v.spare ? 0 : caps.get(date.at(-2)) ?? total);
    const counts = balancedCounts(total, daily);
    let next = first;
    result.tasks = [];
    result.events = [];
    const rows = slots.map(([date], i) => {
      const count = counts[i];
      const minutes = count * v.perQuestion;
      const start = next;
      next += count;
      let range = "予備日";
      if (count) {
        range = count === 1 ? String(start) : `${start}〜${next - 1}`;
        const title = `問題集 ${range}番`;
        result.tasks.push(`${date}　${title}（${minutes}分）`);
        result.events.push(event(date.slice(0, 10), title, `${count}問・目安${minutes}分`, v.startTime, minutes));
      }
      return [date, range, count, minutes, last - next + 1];
    });
    result.metrics = [["残り", `${total} 問`], ["学習日", `${result.tasks.length} 日`], ["1日の最多", `${Math.max(...counts)} 問`],
      ["必要な時間", `${total * v.perQuestion} 分`]];
    result.tables = [{ title: "日別の学習範囲", headers: ["日付", "問題番号", "問題数", "目安（分）", "終了後の残り"], rows }];
    result.note = `1問${v.perQuestion}分で試算しました。曜日ごとの上限を守り、端数は早い日から配分します。予備日はカレンダーに含めません。`;
    return result;
  }

  function review(v, result) {
    const holidays = new Set(v.daysOff ? v.daysOff.split(/[\s,，、]+/).map(day => dateAfter(day, 0)) : []);
    const previous = new Map();
    const days = new Map();
    const weekday = date => "日月火水木金土"[new Date(date).getUTCDay()];
    function available(date) {
      while (holidays.has(date) || v.skip?.includes(weekday(date)) || days.get(date)?.length >= v.dailyLimit) {
        date = dateAfter(date, 1);
      }
      return date;
    }
    // 元の予定は日付順。全項目に共通する休みと満員の日を、次の項目で探し直さない。
    let earliest = "";
    const rows = result.tables[0].rows.map(([label, unit, round, first]) => {
      const original = label.slice(0, 10);
      const key = `${first},${unit}`;
      earliest = available(original > earliest ? original : earliest);
      const last = previous.get(key);
      const date = last && last >= earliest ? available(dateAfter(last, 1)) : earliest;
      previous.set(key, date);
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(`${unit} ${round}（初回 ${first}）`);
      return [`${date}（${weekday(date)}）`, unit, round, first, original === date ? "―" : original];
    });
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    result.tasks = rows.map(([date, unit, round, first]) => `${date}　${unit} ${round}（初回 ${first}）`);
    result.events = [...days.keys()].sort().map(date => {
      const list = days.get(date);
      return event(date, `復習 ${list.length}件`, list.join("\n"), v.startTime, list.length * v.perUnit);
    });
    result.metrics[1][1] = `${days.size} 日`;
    result.tables[0] = { title: "調整後の復習予定", headers: ["復習日", "単元", "回数", "初回学習日", "追加調整前"], rows };
    result.tables.push({ title: "日別の学習量", headers: ["日付", "復習件数", "目安（分）"],
      rows: result.events.map(({ date }) => [date, days.get(date).length, days.get(date).length * v.perUnit]) });
    result.note += " 追加の休みや件数上限に当たる場合、元の予定順に次の空き日を探します。";
    return result;
  }
  function normalize(text) {
    return text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/[‑‐]/g, "-").replace(/\s+/g, " ");
  }

  function tokens(text) {
    return normalize(text).match(/\p{Script=Latin}+(?:['-]\p{Script=Latin}+)*/gu) || [];
  }

  function frequency(v, result) {
    const size = Number(v.phraseSize);
    const known = new Set(tokens(v.knownWords));
    const excluded = new Set(tokens(v.exclude || ""));
    const phrases = new Map();
    const context = new Map();
    let kept = 0;
    let familiar = 0;
    // 連語は同じ文の中で隣り合う語だけを使う。除外語をまたいで語をつながない。
    for (const sentence of v.passage.split(/[.!?;。\n]+/)) {
      const sequence = tokens(sentence);
      sequence.forEach((word, i) => {
        if (excluded.has(word)) return;
        kept++;
        if (known.has(word)) familiar++;
        if (!context.has(word)) context.set(word, [sequence, i]);
        if (i + size > sequence.length) return;
        const part = sequence.slice(i, i + size);
        if (part.some(w => excluded.has(w))) return;
        const phrase = part.join(" ");
        phrases.set(phrase, (phrases.get(phrase) || 0) + 1);
      });
    }
    const top = result.tables[0];
    top.title = "出現回数の上位語";
    result.bars = { title: "頻出語の比較", unit: "回", rows: top.rows.slice(0, 15).map(row => [row[1], row[2]]) };
    result.metrics.push(["既知語の割合", `${(familiar * 100 / kept).toFixed(1)}%`]);
    const unknown = [];
    result.practice = [];
    for (const [, word, count] of top.rows) {
      if (known.has(word)) continue;
      const [sequence, i] = context.get(word);
      const before = sequence.slice(Math.max(0, i - 4), i);
      const after = sequence.slice(i + 1, i + 5);
      const phrase = [...before, word, ...after].join(" ");
      unknown.push([word, count, phrase]);
      const question = [...before, word, ...after].map(w => w === word ? "【　】" : w).join(" ");
      result.practice.push({ question, answer: word, explanation: phrase, hint: `${Array.from(word).length}文字の語です。` });
    }
    if (unknown.length) {
      result.tables.push({ title: "既知語を除いた上位語の用例", headers: ["語", "回数", "最初の出現箇所の前後"], rows: unknown });
      result.tasks = unknown.map(([word]) => `${word} の文中の意味を確認する`);
    }
    const repeated = [...phrases].filter(([, count]) => count >= v.minimum)
      .sort((a, b) => b[1] - a[1]).slice(0, v.limit);
    if (repeated.length) result.tables.push({ title: `連続する${v.phraseSize}語の組み合わせ`, headers: ["連語", "回数"], rows: repeated });
    else result.note += " 指定回数以上の連語はありません。";
    result.note += " 既知語の割合は除外後の全出現回数が分母です。用例は小文字にそろえ、前後最大4語を表示します。";
    return result;
  }

  function choice(v, result, tool, random) {
    const wrong = entries(v.distractors, "指定する誤答", 2, 4);
    const source = new Map(lines(v.pairs).map(line => {
      const pair = line.split(line.includes("\t") ? "\t" : /[,，]/);
      const answer = pair[v.direction === "en-ja" ? 1 : 0].trim();
      return [answer, normalize(answer)];
    }));
    const byAnswer = new Map();
    for (const [key, options] of wrong) {
      if (!source.has(key)) throw new Error("指定する誤答の先頭には、出題方向に合う正解をそのまま入力してください。");
      if (new Set([key, ...options].map(normalize)).size !== options.length + 1) throw new Error("正解と誤答の重複を取り除いてください。");
      if (byAnswer.has(source.get(key))) throw new Error("同じ正解への誤答の指定は1行にまとめてください。");
      byAnswer.set(source.get(key), options);
    }

    const table = result.tables[0];
    const letters = "ABCD";
    const original = keysOf(result);
    const cycle = shuffled([0, 1, 2, 3], random);
    const positions = shuffled(table.rows.map((_, i) => cycle[i % 4]), random);
    const answers = [];
    result.practice = [];
    table.rows = table.rows.map(([no, word, ...options], i) => {
      const previous = letters.indexOf(original[i][0]);
      const right = options[previous];
      const place = v.balance === "even" ? positions[i] : previous;
      const specified = byAnswer.get(normalize(right)) || [];
      const skip = new Set([right, ...specified].map(normalize));
      const other = [...specified, ...options.filter(x => !skip.has(normalize(x)))].slice(0, 3);
      const arrangement = specified.length ? shuffled(other, random) : other;
      arrangement.splice(place, 0, right);
      answers.push(`${letters[place]}　${word} → ${right}`);
      result.practice.push({
        question: [word, ...arrangement.map((item, j) => `${letters[j]}. ${item}`)].join("\n"),
        answer: `${letters[place]}　${right}`, explanation: `${word} → ${right}`,
      });
      return [no, word, ...arrangement];
    });
    result.answers = numbered(answers);
    if (v.sheet === "on") {
      result.tables.push({ title: "解答用紙", headers: ["番号", "選んだ記号", "見直し"], rows: table.rows.map(([n]) => [n, "", ""]) });
    }
    if (wrong.size) result.note = "指定した誤答を優先し、残りの選択肢を単語表から補います。配布前に同義語が混ざっていないか確認してください。";
    return result;
  }

  function parallel(v, result) {
    const [table] = result.tables;
    const start = v.fromLine;
    const end = v.toLine || table.rows.length;
    if (start > end || end > table.rows.length) throw new Error("対訳表の開始行と終了行を入力した行数に合わせてください。");
    const notes = entries(v.notes, "注釈");
    for (const line of notes.keys()) {
      if (!/^[1-9]\d*$/.test(line) || +line > table.rows.length) throw new Error("注釈の行番号は原文の範囲で指定してください。");
    }
    const rows = table.rows.slice(start - 1, end);
    const reverse = v.drill === "english";
    const target = reverse ? "英文" : "和訳";
    result.title = `対訳表（${start}〜${end}行目）`;
    result.practice = rows.map(([index, en, ja]) => ({
      question: reverse ? ja : en, answer: reverse ? en : ja, explanation: notes.get(String(index))?.[0] || "",
    }));
    if (v.drill === "both") {
      table.title = "英文と和訳";
      table.rows = rows;
      if (notes.size) {
        table.headers = [...table.headers, "注釈"];
        table.rows = rows.map((row, i) => [...row, result.practice[i].explanation]);
      }
    } else {
      table.title = `${target}を書きましょう。`;
      table.headers = ["原文の行", reverse ? "和訳" : "英文", "記入欄"];
      table.rows = result.practice.map(({ question }, i) => [start + i, question, ""]);
      result.answers = result.practice.map(({ answer, explanation }, i) =>
        `${start + i}. ${answer}${explanation ? "　補足　" + explanation : ""}`).join("\n");
    }
    result.tasks = rows.map(([index]) => `${index}行目を訳し、語順と表現を確認する`);
    return result;
  }

  function allocate(total, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!sum) return weights.map(() => 0);
    const shares = weights.map(w => w * total / sum);
    const portions = shares.map(Math.floor);
    const extra = total - portions.reduce((a, b) => a + b, 0);
    const ranking = shares.map((value, i) => ({ i, fraction: value - portions[i] }))
      .sort((a, b) => b.fraction - a.fraction);
    for (const { i } of ranking.slice(0, extra)) portions[i]++;
    return portions;
  }

  function actualClock(start, elapsed) {
    const [hour, minute] = start.split(":").map(Number);
    const total = (hour * 60 + minute) * 60 + elapsed;
    return (total >= 86400 ? "翌日 " : "") + new Date(total * 1000).toISOString().slice(11, 19);
  }

  function pacing(v, result) {
    const questions = result.tables[0].rows.filter(row => row[1] !== "―");
    const used = v.finished || 0;
    const spent = (v.elapsed || 0) * 60;
    if (used >= questions.length) throw new Error("未完了の大問が1つ以上必要です。");
    if (!!used !== !!spent) throw new Error("解き終えた大問数と経過時間を両方指定してください。");
    const available = (Number(v.minutes) - Number(v.reserve)) * 60 - spent;
    const remaining = questions.slice(used);
    const locks = entries(v.fixedMinutes, "固定時間");
    const names = new Set(remaining.map(row => row[0]));
    let fixed = 0;
    for (const [name, [value]] of locks) {
      if (!names.has(name)) throw new Error("固定時間は未完了の大問名で指定してください。");
      const seconds = integer(value, 1, 600, "固定時間") * 60;
      locks.set(name, seconds);
      fixed += seconds;
    }
    if (fixed > available || (fixed === available && locks.size < names.size)) throw new Error("経過時間と固定時間を引くと、残りの大問を解く時間がありません。");
    const flexible = allocate(available - fixed, remaining.map(([name, points]) => locks.has(name) ? 0 : points));
    const headers = ["大問", "配点", "所要時間", "開始からの累計"];
    if (v.examTime) headers.push("終了時刻");
    const rows = [];
    let elapsed = spent;
    function add(name, points, seconds) {
      if (!seconds) throw new Error("配分が0秒になる大問があります。固定時間を短くしてください。");
      elapsed += seconds;
      const row = [name, points, duration(seconds), duration(elapsed)];
      if (v.examTime) row.push(actualClock(v.examTime, elapsed));
      rows.push(row);
    }
    remaining.forEach(([name, points], i) => add(name, points, locks.get(name) || flexible[i]));
    const check = Number(v.minutes) * 60 - elapsed;
    if (check) add("見直し", "―", check);
    result.tables = [{ title: "残りの大問と見直し時間", headers, rows }];
    result.metrics = [["残りの解答時間", duration(Number(v.minutes) * 60 - spent - check)],
      ["見直し", duration(check)], ["残りの配点", `${remaining.reduce((sum, row) => sum + row[1], 0)} 点`]];
    result.tasks = rows.map((row, i) => `${i + 1}. ${row[0]}　${row.at(-1)}まで`);
    result.note = "終了の目安は試験開始からの累計です。見直し・固定時間を確保し、残りを配点に比例して分けます。全問に固定時間を指定した場合の余りは見直しに回します。";
    return result;
  }

  function priority(v, result) {
    if (!v.reviewStart && v.startTime) throw new Error("開始時刻を使う場合は復習開始日も入力してください。");
    const table = result.tables[0];
    const areas = table.rows.map(([name, score, rate, lost, minutes]) => {
      const [got, full] = score.split("／").map(Number);
      const gap = Math.max(0, Math.ceil(full * v.targetRate / 100) - got);
      return { name, score, rate, lost, minutes, gap, weight: v.method === "loss" ? gap : gap / full };
    });
    if (v.targetRate < 100) {
      areas.sort((a, b) => b.weight - a.weight);
      const portions = allocate(Number(v.minutes), areas.map(a => a.weight));
      areas.forEach((a, i) => { a.minutes = portions[i]; });
    }
    table.title = `目標得点率 ${v.targetRate}% までの差`;
    table.headers = ["分野", "得点／満点", "得点率", "失点", "目標までの点数", "復習時間（分）"];
    table.rows = areas.map(a => [a.name, a.score, a.rate, a.lost, a.gap, a.minutes]);
    if (areas.every(a => !a.gap)) {
      result.title = "全分野で目標に達しています";
      result.note = "今回の復習時間は未配分です。目標を上げるか、次の範囲に進んでください。";
      return result;
    }
    result.note = `目標到達に必要な点を整数に切り上げ、${v.method === "loss" ? "不足点" : "不足点を満点で割った値"}に比例して復習時間を配分します。1分単位のため0分になる分野もあります。`;
    const sessions = [];
    for (const area of areas) {
      let left = area.minutes;
      while (left > 0) {
        let session = sessions.at(-1);
        if (!session || session.minutes === v.dailyMinutes) {
          session = { minutes: 0, parts: [] };
          sessions.push(session);
        }
        const part = Math.min(left, v.dailyMinutes - session.minutes);
        session.minutes += part;
        session.parts.push(`${area.name} ${part}分`);
        left -= part;
      }
    }
    result.events = [];
    result.tasks = [];
    const rows = sessions.map(({ minutes, parts }, i) => {
      const date = v.reviewStart ? dateAfter(v.reviewStart, i) : `${i + 1}日目`;
      const plan = parts.join("、");
      result.tasks.push(`${date}　${plan}`);
      if (v.reviewStart) result.events.push(event(date, "弱点の復習", plan, v.startTime, minutes));
      return [date, minutes, plan];
    });
    result.tables.push({ title: "日別の復習メニュー", headers: ["日付", "合計（分）", "取り組む順番"], rows });
    return result;
  }

  function picker(v, result, tool, random) {
    const first = Number(v.first);
    const last = Number(v.last);
    const size = Number(v.count);
    if (size * v.versions > 500) throw new Error("全組の抽出数の合計は500問以内にしてください。");
    if (v.versions === 1 && !v.quotas) {
      result.tasks = result.tables[0].rows.map(([, n]) => `問題${n}を解き、答え合わせをする`);
      return result;
    }
    function range(token) {
      const match = /^(\d+)(?:[-〜~](\d+))?$/.exec(token.normalize("NFKC"));
      if (!match) throw new Error("範囲は「1-10」のように指定してください。");
      const lo = integer(match[1], first, last, "範囲の開始");
      return [lo, integer(match[2] || match[1], lo, last, "範囲の終了")];
    }
    const required = new Set(result.tables[0].rows.filter(row => row[2] === "必須").map(row => row[1]));
    const used = new Set();
    for (const token of v.exclude ? v.exclude.normalize("NFKC").split(/[\s,、]+/) : []) {
      const [lo, hi] = range(token);
      for (let n = lo; n <= hi; n++) used.add(n);
    }
    const groups = Array.from({ length: v.versions }, () => [...required]);
    const limits = [];
    let unreserved = size;
    function sample(label, pool, each) {
      if (each * v.versions > pool.length) throw new Error(`${label}の候補が不足しています。組数、出題枠、除外番号を調整してください。`);
      const mixed = shuffled(pool, random);
      groups.forEach((group, i) => group.push(...mixed.slice(i * each, (i + 1) * each)));
    }
    for (const [label, [raw]] of entries(v.quotas, "範囲別の出題枠")) {
      const [lo, hi] = range(label);
      if (limits.some(([a, b]) => lo <= b && hi >= a)) throw new Error("出題枠の範囲が重複しています。");
      limits.push([lo, hi]);
      const target = integer(raw, 0, size, "範囲別の問題数");
      unreserved -= target;
      const pool = [];
      let locked = 0;
      for (let n = lo; n <= hi; n++) {
        if (required.has(n)) locked++;
        else if (!used.has(n)) pool.push(n);
        used.add(n);
      }
      if (locked > target) throw new Error(`${label}の必須番号が出題枠を超えています。`);
      sample(label, pool, target - locked);
    }
    for (const n of required) if (!used.has(n)) unreserved--;
    if (unreserved < 0) throw new Error("範囲別の出題枠と範囲外の必須番号が抽出数を超えています。");
    const other = [];
    for (let n = first; n <= last; n++) if (!used.has(n) && !required.has(n)) other.push(n);
    sample("指定範囲外", other, unreserved);
    result.tasks = [];
    result.tables = groups.map((group, i) => {
      const ids = v.order === "asc" ? group.sort((a, b) => a - b) : shuffled(group, random);
      const label = `${i + 1}組目`;
      const rows = ids.map((id, index) => {
        result.tasks.push(`${label}　問題${id}を解き、答え合わせをする`);
        return [index + 1, id, required.has(id) ? "必須" : "抽選"];
      });
      return { title: label, headers: ["出題順", "問題番号", "区分"], rows };
    });
    result.title = `抽出した問題（${size}問ずつ・${groups.length}組）`;
    result.text = result.tables.map(t => `${t.title}　${t.rows.map(row => row[1]).join("、")}`).join("\n");
    result.note = "必須番号は全組で共通です。それ以外は各組で重複しません。範囲ごとの問題数には必須番号も含めます。";
    return result;
  }
  const extensions = {
    vocabulary: define("苦手な単語を優先して出題し、覚え方つきのカードで復習できます。", [
      listField("mustStudy", "必ず出す語句", "問題側の語句を1行に1つ。英語から日本語なら英語を入力します。"),
      listField("memory", "覚え方・例文", "問題側の語句,メモ の2列。メモにカンマを含む場合はタブで区切ります。解答側だけに表示します。"),
      cardPoints,
    ], { mustStudy: "compare\nreduce", memory: "compare,Compare the two plans.\nreduce,Reduce the amount of salt.", cardPoints: "2" }, vocabulary),

    "reading-speed": define("過去の読解記録と比べ、目標ペースでの通過時間と必要な正答数を確認できます。", [
      numberField("speedGoal", "目標速度（WPM）", 1, 2000),
      numberField("accuracyGoal", "目標正答率（％）", 1, 100),
      listField("history", "過去の記録", "記録名,語数,秒数,正答数,設問数 を1行ずつ29件まで。最後の2列は省略できます。"),
    ], { speedGoal: "130", accuracyGoal: "90", history: "1回目,180,120,3,5\n2回目,220,125,4,5" }, reading),

    cloze: define("空欄に文字数や頭文字のヒントを付け、語群に余分な選択肢を追加できます。", [
      selectField("clue", "空欄のヒント", [["none", "なし"], ["length", "文字数"], ["first", "頭文字と文字数"]]),
      listField("extra", "語群に加える選択肢", "正解以外の語句を1行に1つずつ。語群の表示を有効にしてください。"),
      cardPoints,
    ], { clue: "length", extra: "behind\nis going to", cardPoints: "1" }, cloze),

    unscramble: define("文頭や文末を固定し、和訳を手がかりにした語順の練習ができます。", [
      selectField("anchor", "固定する語句", [["none", "なし"], ["lead", "文頭"], ["ends", "文頭と文末"]]),
      listField("translations", "問題に添える和訳", "英文と同じ行数で入力してください。ヒントとして問題にも印刷されます。", 10000),
      cardPoints,
    ], { anchor: "lead", translations: "私たちはこの町に5年間住んでいます。\n傘をどこに置いてきましたか。\nまたお会いできるのを楽しみにしています。", cardPoints: "3" }, unscramble),

    "exercise-plan": define("完了した範囲を外し、曜日別の上限と予備日に合わせて残りの問題を再配分します。", [
      numberField("completed", "解き終えた最後の問題番号", 1, 999999, "", "範囲の先頭からここまでを除外。未着手なら空欄。"),
      numberField("spare", "最後に残す予備日数", 0, 366, "0"),
      listField("limits", "曜日別の上限（問）", "例　月水,3。指定しない曜日に上限はありません。"),
      numberField("perQuestion", "1問の目安（分）", 1, 240, "3"), clockField,
    ], { completed: "24", spare: "1", limits: "月火,4", perQuestion: "5", startTime: "18:00" }, exercise),

    "review-plan": define("復習が重なる日は件数上限と休みに合わせて調整し、日別の所要時間を計算します。", [
      numberField("dailyLimit", "1日の復習上限（件）", 1, 500, "500"),
      listField("daysOff", "追加の休み", "例　2026-04-10,2026-04-17。カンマや改行で区切ります。"),
      numberField("perUnit", "1件の目安（分）", 1, 240, "10"), clockField,
    ], { dailyLimit: "2", daysOff: "2026-04-10", perUnit: "15", startTime: "20:00" }, review),

    "word-frequency": define("既知語の割合を調べ、よく続く語の組み合わせと未習語の用例を抽出できます。", [
      listField("knownWords", "覚えた単語", "カンマ・空白・改行のいずれかで区切ります。"),
      selectField("phraseSize", "連語の長さ", [["2", "2語"], ["3", "3語"]]),
      numberField("minimum", "連語の最小出現回数", 1, 5000, "2"),
    ], { knownWords: "our club beans", phraseSize: "2", minimum: "1" }, frequency),

    "word-choice": define("正解の位置を均等に分散し、よく間違える語を指定して解答用紙も作れます。", [
      selectField("balance", "正解の位置", [["random", "ランダム"], ["even", "A〜Dの数をそろえる"]]),
      listField("distractors", "指定する誤答", "正解,誤答1,誤答2,誤答3 の形式。誤答は1〜3個。単語表の正解と一致させてください。"),
      selectField("sheet", "解答用紙", [["off", "なし"], ["on", "記入欄を追加"]]),
      cardPoints,
    ], { balance: "even", distractors: "観察する,保存する,操作する\n守る,予測する", sheet: "on", cardPoints: "1" }, choice),

    "parallel-text": define("指定した範囲の英文か和訳を隠し、注釈を添えた訳の練習に使えます。", [
      selectField("drill", "表示する内容", [["both", "対訳を並べる"], ["japanese", "和訳を隠す"], ["english", "英文を隠す"]]),
      numberField("fromLine", "開始行", 1, 300, "1"),
      numberField("toLine", "終了行", 1, 300, "", "空欄なら最終行まで。"),
      listField("notes", "注釈", "例　2,lead は「導く」。原文の行番号,注釈 の形式。片側を隠した場合は解答側に表示します。"),
      cardPoints,
    ], { drill: "both", fromLine: "1", toLine: "", notes: "2,led は lead の過去形\n3,decide to の後には動詞の原形が続きます。", cardPoints: "5" }, parallel),

    "exam-pacing": define("実際の終了時刻を出し、時間を固定したい大問や途中経過に合わせて再配分します。", [
      { key: "examTime", type: "time", label: "試験の開始時刻" },
      listField("fixedMinutes", "時間を固定する大問", "未完了の大問名,分数 の形式です。例　第2問,15"),
      numberField("finished", "先頭から解き終えた大問数", 0, 49),
      numberField("elapsed", "試験開始からの経過時間（分）", 0, 599, "", "解き終えた大問数とセットで指定します。"),
    ], { examTime: "09:30", fixedMinutes: "第2問,15", finished: "", elapsed: "" }, pacing),

    "review-priority": define("目標までの不足点に応じて、1日に使える時間に収まる復習メニューを組みます。", [
      numberField("targetRate", "目標得点率（％）", 1, 100, "100"),
      numberField("dailyMinutes", "1日の復習上限（分）", 5, 1440, "30"),
      { key: "reviewStart", type: "date", label: "復習開始日", hint: "指定すると連続した日程でカレンダーに登録できます。" }, clockField,
    ], { targetRate: "85", dailyMinutes: "30", reviewStart: "2026-05-10", startTime: "19:00" }, priority),

    "question-picker": define("問題番号の範囲ごとに出題枠を決め、必須問題だけが共通の複数組を作れます。", [
      numberField("versions", "作成する組数", 1, 5, "1", "抽出数は1組あたりです。全組合計500問以内。"),
      listField("quotas", "範囲別の出題枠", "例　1-20,3。1組につき指定範囲から必須番号を含め3問。残りは指定範囲外から選びます。"),
    ], { versions: "2", quotas: "1-15,3\n30-45,4" }, picker),
  };

  if (typeof module !== "undefined" && module.exports) module.exports = extensions;
  else window.manabi.studyWorkshop = extensions;
})();
