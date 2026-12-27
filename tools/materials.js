(function () {
  "use strict";

  function integer(input, label, min, max) {
    const raw = String(input ?? "").normalize("NFKC").trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < min || n > max) {
      throw new Error(`${label}は${min}〜${max}の整数で入力してください。`);
    }
    return n;
  }

  function lines(input, label, max) {
    const rows = input.trim().split(/\r\n?|\n/).map(row => row.trim());
    const blank = rows.indexOf("");
    if (blank >= 0) throw new Error(`${label}の${blank + 1}行目が空です。`);
    if (rows.length > max) throw new Error(`${label}は${max}行以内にしてください。`);
    return rows;
  }

  function columns(line, index, count) {
    const items = line.split(line.includes("\t") ? "\t" : /[,，]/).map(text => text.trim());
    if (items.length !== count || items.includes("")) {
      throw new Error(`${index + 1}行目をカンマまたはタブで${count}項目に分けてください。`);
    }
    return items;
  }

  function normalize(text) {
    return text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/[‑‐]/g, "-").replace(/\s+/g, " ");
  }

  function words(text) {
    return normalize(text).match(/\p{Script=Latin}+(?:['-]\p{Script=Latin}+)*/gu) || [];
  }

  function frequency({ passage, exclude, limit }) {
    const top = integer(limit, "表示する語数", 1, 200);
    const ignored = new Set(words(exclude || ""));
    const counts = new Map();
    const all = words(passage);
    let kept = 0;
    for (const word of all) {
      if (ignored.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
      kept++;
    }
    if (!kept) throw new Error("集計できる語がありません。英文と除外語を確認してください。");
    const ordered = [...counts].sort(([a, n], [b, m]) => m - n || a.localeCompare(b, "en"));
    let rank = 0;
    const rows = ordered.slice(0, top).map(([word, count], i) => {
      if (!i || count !== ordered[i - 1][1]) rank = i + 1;
      return [rank, word, count, `${(100 * count / kept).toFixed(1)}%`];
    });
    return {
      title: "よく出る語",
      metrics: [["集計対象", `${kept} 語`], ["異なる語", `${counts.size} 種類`], ["除外した語", `${all.length - kept} 語`]],
      tables: [{ headers: ["順位", "語", "出現回数", "割合"], rows }],
      note: "大文字と小文字は区別せず、活用形は別の語とします。割合は除外後の全語数に対する値です。同数の語は同順位とし、アルファベット順に表示上限まで載せます。",
    };
  }

  // 先頭から必要な件数だけ、未選択の要素と入れ替える。
  function draw(candidates, size, random) {
    const items = [...candidates];
    for (let i = 0; i < size; i++) {
      const j = i + Math.floor(random() * (items.length - i));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items.slice(0, size);
  }

  function choice({ pairs, direction, count }, random = Math.random) {
    if (!["en-ja", "ja-en"].includes(direction)) throw new Error("出題の向きを選んでください。");
    const prompts = new Map();
    const groups = new Map();
    lines(pairs, "単語表", 500).forEach((line, i) => {
      const [en, ja] = columns(line, i, 2);
      const [prompt, answer] = direction === "en-ja" ? [en, ja] : [ja, en];
      const key = normalize(prompt);
      const answerKey = normalize(answer);
      if (prompts.has(key)) {
        if (prompts.get(key) !== answerKey) throw new Error(`${i + 1}行目の出題語には別の正解もあります。訳を1つに絞ってください。`);
        return;
      }
      prompts.set(key, answerKey);
      if (!groups.has(answerKey)) groups.set(answerKey, { answer, prompts: [] });
      groups.get(answerKey).prompts.push(prompt);
    });
    const candidates = [...groups.values()];
    if (candidates.length < 4) throw new Error("異なる正解が4種類以上になるように単語を入力してください。");
    const size = count ? integer(count, "出題数", 1, candidates.length) : candidates.length;
    const answers = [];
    const rows = draw(candidates, size, random).map((group, i) => {
      const prompt = draw(group.prompts, 1, random)[0];
      const others = draw(candidates.filter(candidate => candidate !== group), 3, random);
      const choices = draw([group, ...others], 4, random);
      const letter = "ABCD"[choices.indexOf(group)];
      answers.push(`${i + 1}. ${letter}　${prompt} → ${group.answer}`);
      return [i + 1, prompt, ...choices.map(item => item.answer)];
    });
    return {
      title: `英単語の4択テスト（全${size}問）`,
      tables: [{
        title: `語句の意味に合う${direction === "en-ja" ? "日本語" : "英語"}を1つ選びましょう。`,
        headers: ["番号", "語句", "A", "B", "C", "D"], rows,
      }],
      answers: answers.join("\n"),
      note: "選択肢は入力した単語表から作ります。異なる表記の同義語が複数の正解になっていないか、配布前に確認してください。",
    };
  }

  function parallelText({ english, japanese }) {
    const originals = lines(english, "英文", 300);
    const translations = lines(japanese, "和訳", 300);
    if (originals.length !== translations.length) {
      throw new Error(`英文は${originals.length}行、和訳は${translations.length}行です。対応する文が同じ行にくるようにそろえてください。`);
    }
    return {
      title: `対訳表（全${originals.length}文）`,
      tables: [{
        headers: ["番号", "英文", "和訳"],
        rows: originals.map((sentence, i) => [i + 1, sentence, translations[i]]),
      }],
      note: "同じ行番号の英文と和訳を並べています。訳の内容や対応は原文と照らし合わせてください。",
    };
  }

  function sections(input, count) {
    const names = new Set();
    return lines(input, "一覧", 50).map((line, i) => {
      const items = columns(line, i, count);
      const key = normalize(items[0]);
      if (names.has(key)) throw new Error(`${i + 1}行目の名称が重複しています。`);
      names.add(key);
      return items;
    });
  }

  // 最大剰余法で端数を割り当て、時間の合計を入力値と一致させる。
  function distribute(total, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!sum) return weights.map(() => 0);
    const shares = weights.map(value => total * value / sum);
    const result = shares.map(Math.floor);
    const leftover = total - result.reduce((a, b) => a + b, 0);
    const order = shares.map((value, i) => ({ i, remainder: value - result[i] }))
      .sort((a, b) => b.remainder - a.remainder);
    for (const item of order.slice(0, leftover)) result[item.i]++;
    return result;
  }

  function clock(seconds) {
    return `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒`;
  }

  function pacing({ minutes, reserve, parts }) {
    const duration = integer(minutes, "試験時間", 1, 600);
    const check = integer(reserve, "見直し時間", 0, duration - 1);
    const questions = sections(parts, 2).map(([name, points], i) => ({
      name, points: integer(points, `${i + 1}行目の配点`, 1, 10000),
    }));
    const portions = distribute((duration - check) * 60, questions.map(q => q.points));
    if (portions.includes(0)) throw new Error("配分が1秒未満の大問があります。配点や試験時間を見直してください。");
    let elapsed = 0;
    const rows = questions.map((q, i) => {
      elapsed += portions[i];
      return [q.name, q.points, clock(portions[i]), clock(elapsed)];
    });
    if (check) rows.push(["見直し", "―", clock(check * 60), clock(duration * 60)]);
    return {
      title: "試験開始からの時間配分",
      metrics: [["解答時間", `${duration - check} 分`], ["見直し", `${check} 分`], ["満点", `${questions.reduce((s, q) => s + q.points, 0)} 点`]],
      tables: [{ headers: ["大問", "配点", "所要時間", "終了の目安"], rows }],
      note: "見直し時間を先に確保し、残りを配点に比例して秒単位で振り分けます。終了の目安は試験開始からの経過時間です。",
    };
  }

  function priority({ scores, minutes, method }) {
    const total = integer(minutes, "復習時間", 1, 1440);
    if (!["loss", "rate"].includes(method)) throw new Error("優先する基準を選んでください。");
    const areas = sections(scores, 3).map(([name, score, full], index) => {
      const max = integer(full, `${index + 1}行目の満点`, 1, 10000);
      const got = integer(score, `${index + 1}行目の得点`, 0, max);
      const loss = max - got;
      return { name, got, max, loss, weight: method === "loss" ? loss : loss / max };
    }).sort((a, b) => b.weight - a.weight);
    const portions = distribute(total, areas.map(area => area.weight));
    const allCorrect = areas[0].weight === 0;
    const rule = method === "loss" ? "失点" : "失点率（失点 ÷ 満点）";
    return {
      title: allCorrect ? "全分野で満点です" : "優先して復習する順番",
      tables: [{
        headers: ["分野", "得点／満点", "得点率", "失点", "復習時間（分）"],
        rows: areas.map((a, i) => [a.name, `${a.got}／${a.max}`, `${(100 * a.got / a.max).toFixed(2)}%`, a.loss, portions[i]]),
      }],
      note: allCorrect ? `復習時間の${total}分は未配分です。` :
        `${rule}が大きい順に並べ、その値に比例して${total}分を配分しました。1分単位のため、配分が0分になる分野もあります。`,
    };
  }

  function questionSet(input, label, first, last) {
    const ids = new Set();
    if (!input) return ids;
    for (const token of input.normalize("NFKC").split(/[\s,、]+/)) {
      const match = /^(\d+)(?:[-〜~](\d+))?$/.exec(token);
      if (!match) throw new Error(`${label}は「2,5-8」のように入力してください。`);
      const start = integer(match[1], label, first, last);
      const end = integer(match[2] || match[1], label, start, last);
      for (let id = start; id <= end; id++) ids.add(id);
    }
    return ids;
  }

  function picker({ first, last, count, include, exclude, order }, random = Math.random) {
    const start = integer(first, "最初の問題番号", 1, 10000);
    const end = integer(last, "最後の問題番号", start, 10000);
    const size = integer(count, "抽出数", 1, Math.min(200, end - start + 1));
    const required = questionSet(include, "必須番号", start, end);
    const skipped = questionSet(exclude, "除外番号", start, end);
    if (!["asc", "mixed"].includes(order)) throw new Error("表示順を選んでください。");
    for (const id of required) {
      if (skipped.has(id)) throw new Error(`問題${id}が必須番号と除外番号に重複しています。`);
    }
    if (required.size > size) throw new Error("必須番号の数が抽出数を超えています。");
    const pool = [];
    for (let id = start; id <= end; id++) {
      if (!skipped.has(id) && !required.has(id)) pool.push(id);
    }
    if (size - required.size > pool.length) throw new Error("除外後の問題数が抽出数より少なくなっています。");
    const picked = [...required, ...draw(pool, size - required.size, random)];
    const ordered = order === "asc" ? picked.sort((a, b) => a - b) : draw(picked, size, random);
    return {
      title: `抽出した問題（全${size}問）`,
      text: ordered.join("、"),
      tables: [{
        headers: ["出題順", "問題番号", "区分"],
        rows: ordered.map((n, i) => [i + 1, n, required.has(n) ? "必須" : "抽選"]),
      }],
    };
  }

  const tools = [
    {
      id: "word-frequency", title: "英文の頻出語ランキング",
      description: "英文に登場する語を数え、指定した語を除いて頻度順に並べます。",
      keywords: "英語 長文 語彙 集計 単語 数 出現回数", action: "出現回数を集計する",
      fields: [
        { key: "passage", label: "英文", type: "textarea", rows: 6, maxLength: 50000 },
        { key: "exclude", label: "除外語", type: "text", optional: true, maxLength: 2000, hint: "空白やカンマで区切ります。空欄なら全ての語を集計します。" },
        { key: "limit", label: "表示する語数", type: "number", min: 1, max: 200, step: 1, initial: "20" },
      ],
      example: {
        passage: "Our science club built a small garden. The club planted beans and herbs in the garden. The beans grew quickly, but the herbs needed more light. Our club moved the herbs to a sunny spot.",
        exclude: "a the and in to our", limit: "8",
      }, run: frequency,
    },
    {
      id: "word-choice", title: "英単語の4択テスト作成",
      description: "単語表から4つの選択肢を作り、正解が重ならないように出題します。",
      keywords: "英語 英和 和英 クイズ 選択式 四択", action: "4択テストを作る",
      fields: [
        { key: "pairs", label: "英語と日本語", type: "textarea", rows: 7, maxLength: 30000,
          hint: "1行に「book,本」の形式で500行まで。表計算の2列も貼り付けられます。異なる正解が4種類以上必要です。" },
        { key: "direction", label: "出題の向き", type: "select", options: [["en-ja", "英語 → 日本語"], ["ja-en", "日本語 → 英語"]] },
        { key: "count", label: "出題数", type: "number", min: 1, max: 500, step: 1, optional: true,
          hint: "同じ正解の問題は1問にまとめます。空欄なら全種類を出題します。" },
      ],
      example: { pairs: "observe,観察する\nprotect,守る\nmeasure,測定する\ncollect,集める\nrepair,修理する\nconnect,つなぐ", direction: "en-ja", count: "5" },
      run: choice,
    },
    {
      id: "parallel-text", title: "英文と和訳の対訳表",
      description: "英文と和訳の行数を照合して、1文ずつ番号を付けて並べます。",
      keywords: "英語 長文 授業 プリント 読解 翻訳", action: "対訳表を作る",
      fields: [
        { key: "english", label: "英文", type: "textarea", rows: 5, maxLength: 40000, hint: "1行に1文、空行を入れず300行まで。" },
        { key: "japanese", label: "和訳", type: "textarea", rows: 5, maxLength: 40000, hint: "対応する英文と同じ順番で入力してください。" },
      ],
      example: {
        english: "We took a different route home.\nA path led us to a quiet lake.\nWe decided to come back with our sketchbooks.",
        japanese: "私たちはいつもと違う道で帰った。\n小道を進むと静かな湖に着いた。\n今度はスケッチブックを持って来ようと決めた。",
      }, run: parallelText,
    },
    {
      id: "exam-pacing", title: "模試の大問別時間配分",
      description: "見直し時間を確保し、配点から各大問にかける時間と終了の目安を求めます。",
      keywords: "試験 模擬テスト 時間管理 入試", action: "時間を配分する",
      fields: [
        { key: "parts", label: "大問と配点", type: "textarea", rows: 5, hint: "1行に「第1問,20」の形式で50行まで。解く順に入力してください。" },
        { key: "minutes", label: "試験時間（分）", type: "number", min: 1, max: 600, step: 1, initial: "60" },
        { key: "reserve", label: "見直し時間（分）", type: "number", min: 0, max: 599, step: 1, initial: "5" },
      ],
      example: { parts: "第1問,20\n第2問,25\n第3問,25\n第4問,30", minutes: "80", reserve: "5" },
      run: pacing,
    },
    {
      id: "review-priority", title: "苦手分野の復習配分",
      description: "得点と満点を比べて、失点の多さや得点率の低さに応じて復習時間を割り振ります。",
      keywords: "成績 分析 優先順位 模試 教科 学習計画", action: "復習時間を配分する",
      fields: [
        { key: "scores", label: "分野ごとの得点と満点", type: "textarea", rows: 5, hint: "1行に「分野,得点,満点」の形式で50行まで。" },
        { key: "minutes", label: "復習時間（分）", type: "number", min: 1, max: 1440, step: 1, initial: "60" },
        { key: "method", label: "優先する基準", type: "select", options: [["loss", "失点が多い順"], ["rate", "得点率が低い順"]] },
      ],
      example: { scores: "語彙,18,20\n文法,12,20\n読解,26,40\n作文,15,20", minutes: "90", method: "rate" },
      run: priority,
    },
    {
      id: "question-picker", title: "問題番号の抽選",
      description: "必ず出す問題と除外する問題を指定し、重複しないように問題番号を抽選します。",
      keywords: "範囲 ランダム 選択 問題集 教材 小テスト", action: "問題番号を抽選する",
      fields: [
        { key: "first", label: "最初の問題番号", type: "number", min: 1, max: 10000, step: 1, initial: "1" },
        { key: "last", label: "最後の問題番号", type: "number", min: 1, max: 10000, step: 1 },
        { key: "count", label: "抽出数", type: "number", min: 1, max: 200, step: 1, initial: "10" },
        { key: "include", label: "必須番号", type: "text", optional: true, maxLength: 1000, hint: "例　2,5-8。必須番号は抽出数に含みます。" },
        { key: "exclude", label: "除外番号", type: "text", optional: true, maxLength: 1000, hint: "例　3,12-15。範囲の指定もできます。" },
        { key: "order", label: "表示順", type: "select", options: [["asc", "番号の小さい順"], ["mixed", "ランダム"]] },
      ],
      example: { first: "1", last: "60", count: "10", include: "5,12", exclude: "20-25,40", order: "asc" },
      run: picker,
    },
  ];

  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.materials = tools;
})();
