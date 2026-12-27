(function () {
  "use strict";

  function integer(raw, label, min, max) {
    const digits = String(raw ?? "").normalize("NFKC").trim();
    const n = Number(digits);
    if (!/^\d+$/.test(digits) || n < min || n > max) {
      throw new Error(`${label}は${min}〜${max}の整数で入力してください。`);
    }
    return n;
  }

  function lines(input, max) {
    const items = input.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!items.length || items.length > max) throw new Error(`1〜${max}行で入力してください。`);
    return items;
  }

  function parsePair(line, index, format) {
    const split = line.includes("\t") ? line.indexOf("\t") : line.search(/[,，]/);
    const left = split > 0 ? line.slice(0, split).trim() : "";
    const right = line.slice(split + 1).trim();
    if (!left || !right || right.includes("\t")) {
      throw new Error(`${index + 1}件目を「${format}」の形式で入力してください。`);
    }
    return [left, right];
  }

  function shuffled(values, random) {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function numbered(values) {
    return values.map((value, index) => `${index + 1}. ${value}`).join("\n");
  }

  function vocabulary({ pairs, direction, count }, random = Math.random) {
    if (!["en-ja", "ja-en"].includes(direction)) throw new Error("出題の向きを選んでください。");
    const prompts = new Map();
    lines(pairs, 500).forEach((line, index) => {
      const [en, ja] = parsePair(line, index, "英語,日本語");
      const [prompt, answer] = direction === "en-ja" ? [en, ja] : [ja, en];
      if (!prompts.has(prompt)) prompts.set(prompt, new Set());
      prompts.get(prompt).add(answer);
    });
    const size = count ? integer(count, "出題数", 1, prompts.size) : prompts.size;
    const selected = shuffled(prompts, random).slice(0, size);
    const target = direction === "en-ja" ? "日本語" : "英語";
    return {
      title: `英単語テスト（全${size}問）`,
      tables: [{
        title: `次の語句を${target}で書きましょう。`,
        headers: ["番号", "語句", `解答欄（${target}）`],
        rows: selected.map(([prompt], i) => [i + 1, prompt, ""]),
      }],
      answers: numbered(selected.map(([, answers]) => [...answers].join(" ／ "))),
    };
  }

  // 短縮形、ハイフンでつながる語、小数はそれぞれ1語として数える。
  const wordPattern = /[0-9]+(?:[.,][0-9]+)+|[\p{Script=Latin}0-9]+(?:['’‑-][\p{Script=Latin}0-9]+)*/gu;

  function readingSpeed({ passage, minutes, seconds, correct, total }) {
    const words = passage.match(wordPattern)?.length ?? 0;
    if (!words) throw new Error("読む英文を入力してください。");
    const duration = integer(minutes, "分", 0, 999) * 60 + integer(seconds, "秒", 0, 59);
    if (!duration) throw new Error("読解時間は1秒以上で入力してください。");
    const metrics = [
      ["読解速度", `${(words * 60 / duration).toFixed(1)} WPM`],
      ["語数", `${words} 語`],
    ];
    if (correct || total) {
      const questions = integer(total, "設問数", 1, 1000);
      const score = integer(correct, "正答数", 0, questions);
      metrics.push(["正答率", `${(100 * score / questions).toFixed(1)}%`]);
    }
    const estimate = Math.round(500 * duration / words);
    const pace = estimate ? `${Math.floor(estimate / 60)}分${estimate % 60}秒` : "1秒未満";
    return {
      title: "読解の記録",
      metrics,
      text: `同じペースで500語を読む目安は${pace}です。`,
      note: "WPMは1分間に読んだ語数です。英字と数字を数え、don't や part-time、3.14 はそれぞれ1語とします。正答率は正答数を設問数で割った値です。",
    };
  }

  function cloze({ passage, every, bank }, random = Math.random) {
    if (!["yes", "no"].includes(bank)) throw new Error("語群の有無を選んでください。");
    const answers = [];
    function blank(answer) {
      if (!answer.trim()) throw new Error("空の角括弧に解答を入れてください。");
      if (answers.length >= 100) throw new Error("空欄は100か所以内にしてください。");
      answers.push(answer.trim());
      return `(${answers.length}) ________`;
    }

    let text;
    if (every) {
      if (/[[\]]/.test(passage)) throw new Error("自動出題では角括弧を外してください。");
      const step = integer(every, "出題間隔", 2, 50);
      let index = 0;
      text = passage.replace(wordPattern, word => ++index % step === 0 ? blank(word) : word);
      if (!answers.length) throw new Error("出題間隔が英文の語数を超えています。");
    } else {
      text = passage.replace(/\[([^[\]\r\n]*)\]/g, (_, answer) => blank(answer));
      if (!answers.length || /[[\]]/.test(text)) {
        throw new Error("解答にする語句を、同じ行で半角の [ ] で囲んでください。");
      }
    }
    if (bank === "yes") text += `\n\n語群\n${shuffled(answers, random).join(" ／ ")}`;
    return { title: "空欄に入る語句を書きましょう。", text, answers: numbered(answers) };
  }

  function unscramble({ sentences }, random = Math.random) {
    const answers = [];
    const exercises = lines(sentences, 50).map((line, index) => {
      const punctuation = line.match(/[.?!]+$/)?.[0] ?? "";
      const body = line.slice(0, line.length - punctuation.length).trim();
      const chunks = body.split(body.includes("/") ? "/" : /\s+/).map(s => s.trim());
      if (new Set(chunks).size < 2 || chunks.includes("") || chunks.length > 30) {
        throw new Error(`${index + 1}件目を、異なる語句を含む2〜30個のまとまりに分けてください。`);
      }
      answers.push(chunks.join(" ") + punctuation);
      const mixed = shuffled(chunks, random);
      // 同じ語句が複数ある場合も、出題順が正解順にならないようにする。
      if (mixed.every((chunk, i) => chunk === chunks[i])) mixed.push(mixed.shift());
      return `（ ${mixed.join(" / ")} ）${punctuation}\n\n　________________________________________________`;
    });
    return {
      title: "語句を並べ替えて英文を作りましょう。",
      text: numbered(exercises),
      answers: numbered(answers),
    };
  }

  // 端末のタイムゾーンによる日付のずれを避けるため、UTCの通算日で計算する。
  const dayMs = 86400000;
  const weekdays = "日月火水木金土";

  function parseDate(iso) {
    const day = Date.parse(`${iso}T00:00:00Z`) / dayMs;
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso) || !Number.isInteger(day) || isoDate(day) !== iso) {
      throw new Error("日付は実在する日を YYYY-MM-DD 形式で入力してください（西暦1000〜9999年）。");
    }
    return day;
  }

  function isoDate(day) {
    return new Date(day * dayMs).toISOString().slice(0, 10);
  }

  function weekday(day) {
    return weekdays[new Date(day * dayMs).getUTCDay()];
  }

  function displayDate(day) {
    return `${isoDate(day)}（${weekday(day)}）`;
  }

  function restDays(input = "") {
    const rest = new Set(input.replace(/[\s,，、]/g, ""));
    if ([...rest].some(day => !weekdays.includes(day))) throw new Error("休む曜日は「水土日」のように入力してください。");
    if (rest.size === 7) throw new Error("少なくとも週に1日は学習日にしてください。");
    return rest;
  }

  function exercisePlan({ first, last, start, end, skip, holidays }) {
    const from = integer(first, "最初の問題番号", 1, 999999);
    const to = integer(last, "最後の問題番号", from, 999999);
    const begin = parseDate(start);
    const finish = parseDate(end);
    if (finish < begin || finish - begin >= 366) {
      throw new Error("終了日は開始日を含めて366日以内で指定してください。");
    }
    const rest = restDays(skip);
    const datesOff = new Set(holidays ? holidays.split(/[\s,，、]+/).map(parseDate) : []);
    const dates = [];
    for (let day = begin; day <= finish; day++) {
      if (!rest.has(weekday(day)) && !datesOff.has(day)) dates.push(day);
    }
    if (!dates.length) throw new Error("期間内に学習日がありません。休みの指定を見直してください。");

    const total = to - from + 1;
    const base = Math.floor(total / dates.length);
    const extra = total % dates.length;
    let next = from;
    const rows = dates.map((day, i) => {
      const count = base + Number(i < extra);
      const range = count > 1 ? `${next}〜${next + count - 1}` : String(next);
      next += count;
      return [displayDate(day), count ? range : "予備日", count];
    });
    return {
      title: "問題集の進め方",
      metrics: [["合計", `${total} 問`], ["学習日", `${Math.min(total, dates.length)} 日`], ["1日の上限", `${Math.ceil(total / dates.length)} 問`]],
      tables: [{ title: "日別の学習範囲", headers: ["日付", "問題番号", "問題数"], rows }],
      note: "余りは初日から順に1問ずつ配分し、問題を割り当てない日は予備日としています。",
    };
  }

  function reviewPlan({ units, offsets, skip }) {
    const rest = restDays(skip);
    const steps = offsets.split(/[\s,，、]+/).map(raw => integer(raw, "復習までの日数", 1, 365));
    if (steps.length > 10 || steps.some((step, i) => i > 0 && step <= steps[i - 1])) {
      throw new Error("復習までの日数は重複を避け、小さい順に10個まで指定してください。");
    }
    const reviews = [];
    const seen = new Set();
    const items = lines(units, 50);
    const lastDay = parseDate("9999-12-31");
    items.forEach((line, i) => {
      const [date, unit] = parsePair(line, i, "初回学習日,単元名");
      const start = parseDate(date);
      const key = `${date},${unit}`;
      if (seen.has(key)) throw new Error(`${i + 1}件目の学習日と単元名が重複しています。`);
      seen.add(key);
      let previous = start;
      steps.forEach((step, j) => {
        let day = Math.max(start + step, previous + 1);
        while (rest.has(weekday(day))) day++;
        if (day > lastDay) throw new Error("復習日は西暦9999年以内に収めてください。");
        reviews.push({ day, unit, round: j + 1, start });
        previous = day;
      });
    });
    reviews.sort((a, b) => a.day - b.day);
    return {
      title: "日付順の復習リスト",
      metrics: [["学習項目", `${items.length} 件`], ["復習日", `${new Set(reviews.map(r => r.day)).size} 日`], ["復習の合計", `${reviews.length} 回`]],
      tables: [{
        title: "復習予定",
        headers: ["復習日", "単元", "回数", "初回学習日"],
        rows: reviews.map(r => [displayDate(r.day), r.unit, `${r.round}回目`, isoDate(r.start)]),
      }],
      note: "日数は初回学習日から数えます。休みや同じ項目の復習と重なる場合は、次の学習日に繰り下げます。",
    };
  }

  const skipField = {
    key: "skip", type: "text", label: "休む曜日", optional: true,
    hint: "例　水土日。空欄なら全曜日を使います。", maxLength: 30,
  };
  const tools = [
    {
      id: "vocabulary", title: "英単語テスト作成",
      description: "単語と訳を貼り付けて、英和・和英の小テストと解答を作ります。",
      keywords: "英語 単語帳 語彙 暗記 英訳 和訳 ランダム", action: "テストを作る",
      fields: [
        { key: "pairs", type: "textarea", label: "英語と日本語", rows: 7, maxLength: 30000,
          hint: "1行に「book,本」の形式で500行まで。表計算の2列も貼り付けられます。同じ出題語は1問にまとめます。" },
        { key: "direction", type: "select", label: "出題の向き", options: [["en-ja", "英語 → 日本語"], ["ja-en", "日本語 → 英語"]] },
        { key: "count", type: "number", label: "出題数", min: 1, max: 500, step: 1, optional: true,
          hint: "空欄なら全問。出題順はランダムです。" },
      ],
      example: { pairs: "compare,比較する\nnotice,気づく\ndescribe,説明する\nreduce,減らす\npredict,予測する\nimprove,改善する", direction: "en-ja", count: "5" },
      run: vocabulary,
    },
    {
      id: "reading-speed", title: "英文の読解速度と正答率",
      description: "英文の語数を数え、読解時間と正答数から速さと正確さを確認します。",
      keywords: "英語 長文 速読 WPM 理解度 リーディング", action: "読解速度を計算する",
      fields: [
        { key: "passage", type: "textarea", label: "読んだ英文", rows: 6, maxLength: 50000 },
        { key: "minutes", type: "number", label: "読解時間（分）", min: 0, max: 999, step: 1, initial: "0" },
        { key: "seconds", type: "number", label: "読解時間（秒）", min: 0, max: 59, step: 1, initial: "0" },
        { key: "total", type: "number", label: "設問数", min: 1, max: 1000, step: 1, optional: true, hint: "正答率も計算する場合は、設問数と正答数の両方を入力してください。" },
        { key: "correct", type: "number", label: "正答数", min: 0, max: 1000, step: 1, optional: true },
      ],
      example: {
        passage: "Our class planted beans in two boxes. We kept one box by the window and the other in a dark cupboard. Both groups grew, but the plants in the dark were taller and much paler. When we moved them to the window, their leaves slowly turned green.",
        minutes: "0", seconds: "25", total: "5", correct: "4",
      },
      run: readingSpeed,
    },
    {
      id: "cloze", title: "英文の穴埋め問題作成",
      description: "指定した語句や一定間隔の単語を隠し、語群つきの問題も作れます。",
      keywords: "英語 空所補充 文法 穴あき 長文", action: "穴埋め問題を作る",
      fields: [
        { key: "passage", type: "textarea", label: "英文", rows: 6,
          hint: "隠す語句を [ ] で囲みます。自動で選ぶ場合は括弧を使いません。空欄は100か所まで。" },
        { key: "every", type: "number", label: "自動出題の間隔（語）", min: 2, max: 50, step: 1, optional: true,
          hint: "空欄なら括弧で指定。5を入力すると5語目、10語目と続きます。" },
        { key: "bank", type: "select", label: "語群", options: [["yes", "表示する"], ["no", "表示しない"]] },
      ],
      example: {
        passage: "We [used to] walk to school together. One day, we [found] a tiny kitten [under] a bench. It was [too young] to eat solid food.",
        every: "", bank: "yes",
      },
      run: cloze,
    },
    {
      id: "unscramble", title: "語句の並べ替え問題作成",
      description: "英文を単語やフレーズに分け、語順を練習する問題と解答を作ります。",
      keywords: "英語 整序英作文 文法 並び替え 語順", action: "並べ替え問題を作る",
      fields: [
        { key: "sentences", type: "textarea", label: "英文（1行に1文）", rows: 6,
          hint: "通常は空白で区切ります。フレーズ単位なら全ての区切りに / を入れます。各文2〜30組、50文まで。" },
      ],
      example: { sentences: "We / have lived / in this town / for five years.\nWhere did you leave your umbrella?\nI / am looking forward to / seeing you / again." },
      run: unscramble,
    },
    {
      id: "exercise-plan", title: "問題集の日割り計画",
      description: "休みを除いて問題数を均等に分け、毎日解く問題番号を一覧にします。",
      keywords: "宿題 日程 学習計画 課題 ページ 教材", action: "日別に振り分ける",
      fields: [
        { key: "first", type: "number", label: "最初の問題番号", min: 1, max: 999999, step: 1, initial: "1" },
        { key: "last", type: "number", label: "最後の問題番号", min: 1, max: 999999, step: 1 },
        { key: "start", type: "date", label: "開始日" },
        { key: "end", type: "date", label: "終了日", hint: "開始日と終了日を含めて366日まで。" },
        skipField,
        { key: "holidays", type: "text", label: "追加の休み", optional: true, maxLength: 5000,
          hint: "例　2026-04-08,2026-04-10。祝日の自動除外はありません。" },
      ],
      example: { first: "21", last: "60", start: "2026-04-06", end: "2026-04-15", skip: "土日", holidays: "2026-04-08" },
      run: exercisePlan,
    },
    {
      id: "review-plan", title: "復習スケジュール作成",
      description: "単元ごとの学習日と復習間隔をもとに、復習予定を日付順にまとめます。",
      keywords: "暗記 計画 反復 復習日 学習管理", action: "復習日を決める",
      fields: [
        { key: "units", type: "textarea", label: "初回学習日と単元名", rows: 5,
          hint: "1行に「2026-04-06,英単語」の形式で50行まで。表計算の2列も貼り付けられます。" },
        { key: "offsets", type: "text", label: "初回から何日後に復習するか", initial: "1,3,7,14", maxLength: 80,
          hint: "例　1,3,7 なら翌日、3日後、7日後。小さい順に10回まで、各1〜365日です。" },
        skipField,
      ],
      example: { units: "2026-04-06,英単語 1〜20\n2026-04-07,二次関数\n2026-04-09,関係代名詞", offsets: "1,3,7", skip: "日" },
      run: reviewPlan,
    },
  ];
  if (typeof module !== "undefined" && module.exports) module.exports = tools;
  else window.manabi.study = tools;
})();
