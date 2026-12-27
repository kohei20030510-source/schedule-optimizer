(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { area, input, num, select, table, value, rows, day, iso, time, clock, round } =
    node ? require("./common.js") : window.manabi.common;
  const int = (v, name, low, high) => value(v, name, low, high, true);
  const total = list => list.reduce((s, x) => s + x, 0);
  const dash = "―";
  const points = list => total(list.map(c => c.points ?? 1));
  const unique = (list, name) => {
    if (new Set(list).size !== list.length) throw new Error(name + "が重複しています。");
  };

  function columns(text, label, width, cap = 100) {
    return rows(text, label, cap).map((line, i) => {
      const cells = line.split(line.includes("\t") ? "\t" : /[,，]/).map(s => s.trim());
      if (cells.length !== width || cells.some(s => !s)) {
        throw new Error(label + "の" + (i + 1) + "行目は" + width + "列すべてを入力してください。文中にカンマを使う場合はタブで列を区切ります。");
      }
      return cells;
    });
  }

  const version = num("version", "並べ替え番号", 0, 999999, {
    step: 1, initial: "0", hint: "0は入力順。同じ番号と入力で出題順を再現できます。",
  });
  const limit = num("limit", "出題数の上限", 1, 100, { step: 1, hint: "空欄なら全問。" });

  function choose(items, v) {
    const pool = [...items];
    let seed = int(v.version || "0", "並べ替え番号", 0, 999999);
    if (seed) {
      for (let i = pool.length - 1; i > 0; i--) {
        seed = seed * 48271 % 2147483647;
        const j = Math.floor(seed / 2147483647 * (i + 1));
        [pool[j], pool[i]] = [pool[i], pool[j]];
      }
    }
    return v.limit ? pool.slice(0, int(v.limit, "出題数の上限", 1, 100)) : pool;
  }

  // 解答・ヒントと生徒用の表を分離する。表を絞っても解答は元の問番号で参照できる。
  const answerLine = "　".repeat(15);
  function worksheet(title, cards, data = {}) {
    const problems = table("問題と解答欄", ["問", "設問", "点", "解答欄"], cards.map((c, i) => {
      const space = c.points > 1 ? answerLine + "\n" + answerLine : answerLine;
      return [i + 1, c.question, c.points ?? 1, c.space ?? space];
    }));
    // 練習では表の外にある共通条件も表示し、特にスマホでの往復を減らす。
    const practice = data.text ? cards.map(c => ({
      ...c, question: (data.text.length <= 600 ? data.text : "下の資料を参照してください。") + "\n\n" + c.question,
    })) : cards;
    return {
      title,
      metrics: [["問題数", cards.length + "問"], ["満点", points(cards) + "点"]],
      tables: [problems],
      ...data,
      practice,
      answers: cards.map((c, i) => "問" + (i + 1) + "　" + c.answer + (c.explanation ? "\n" + c.explanation : "")).join("\n\n"),
    };
  }

  const kanji = {
    id: "kanji-context", title: "漢字の文脈読み書き", action: "読み書きのプリントを作る",
    description: "例文の指定箇所を読みか書きの問題に変え、送り仮名を含めた練習や同音異義語の復習ができます。",
    keywords: "国語 漢字 書き取り 送り仮名 同音異義語 ふりがな",
    fields: [
      area("sentences", "例文（1文に1組の［表記｜よみ］）", "例　予定を［変更｜へんこう］する。半角の [表記|よみ] も使えます。最大100文。", { rows: 6 }),
      select("mode", "出題形式", [["write", "書き取り"], ["read", "読み"], ["mix", "書きと読みを交互に"]]),
    ],
    advanced: [select("boxes", "書き取りのマス", [["on", "表記の文字数を示す"], ["off", "文字数を示さない"]]), version, limit],
    example: {
      sentences: "調査の［対象｜たいしょう］を決める。\n［対照｜たいしょう］的な色を選ぶ。\n連絡先を［確かめる｜たしかめる］。\n考えを［整理｜せいり］する。\n条件が［異なる｜ことなる］二つの実験を比べる。",
      mode: "mix", boxes: "on", version: "0", limit: "",
    },
    run(v) {
      const words = rows(v.sentences, "例文", 100).map((s, i) => {
        const parts = s.replaceAll("［", "[").replaceAll("］", "]").replaceAll("｜", "|")
          .match(/^([^[\]|]*)\[([^[\]|]+)\|([^[\]|]+)\]([^[\]|]*)$/u);
        if (!parts) throw new Error("例文の" + (i + 1) + "行目に［表記｜よみ］を1組入れてください。");
        const [, before, word, kana, after] = parts;
        if (!/\p{Script=Han}/u.test(word) || /\s/.test(word) || !/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(kana) ||
            [...word].length > 20 || [...kana].length > 40 || !(before + after).trim()) {
          throw new Error((i + 1) + "行目の例文、漢字を含む20字以内の表記、40字以内のかなを確認してください。");
        }
        return { word, kana, before, after };
      });
      unique(words.map(w => JSON.stringify(w)), "例文");
      const cards = choose(words, v).map(({ word, kana, before, after }, i) => {
        const read = v.mode === "read" || v.mode === "mix" && i % 2 === 1;
        const alternatives = new Set(words.filter(w => w.kana === kana && w.word !== word).map(w => w.word));
        return {
          topic: read ? "読み" : "書き取り",
          question: (read ? "読みをかなで" : "漢字に直す") + "　" + before + "【" + (read ? word : kana) + "】" + after,
          answer: read ? kana : word,
          hint: read ? "読みは" + [...kana].length + "字。" : "送り仮名を含めて" + [...word].length + "字。",
          explanation: before + word + after + (alternatives.size ? "　同じ読みの別の表記　" + [...alternatives].join("・") : ""),
          space: !read && v.boxes !== "off" ? "□".repeat([...word].length) : "　　　　　　　　",
        };
      });
      return worksheet("漢字の読みと書き取り", cards, { note: "【　】の中を、送り仮名も含めて答えましょう。" });
    },
  };

  // 本文に同じ文字列が複数ある場合は、段落を指定しても一意にならなければ採用しない。
  const passage = {
    id: "passage-evidence", title: "国語の抜き出し問題作成", action: "根拠の位置と字数を確認する",
    description: "本文と模範解答を照合し、抜き出す字数や段落内の位置を自動で付けた問題と解説を作ります。",
    keywords: "国語 現代文 読解 根拠 抜き出し 字数 段落",
    fields: [
      area("body", "本文（1段落1行）", "空行を入れずに最大80段落。段落の前後の空白は除きます。", { rows: 6 }),
      area("prompts", "設問、抜き出す箇所、段落番号", "段落を指定しなければ - 。例　鳥が戻ったのはいつか,翌朝,2　最大30問。"),
    ],
    advanced: [
      select("size", "設問の字数指定", [["exact", "正確な字数"], ["max", "5字単位で切り上げた上限"], ["none", "指定しない"]]),
      select("answer", "答え方", [["all", "全文"], ["edges", "最初と最後の3字（7字以上の答え）"]]),
      select("guide", "参照段落", [["hide", "ヒントにだけ表示"], ["show", "問題にも表示"]]),
    ],
    example: {
      body: "放課後、校庭の池で小鳥を見つけた。近づくと、すぐに飛び去った。\n翌朝、私は木の陰でじっと待った。小鳥を驚かせたくなかったからだ。\n池に映る雲が動き出すころ、小鳥が水を飲みに戻ってきた。",
      prompts: "二度目に池へ行ったのはいつか,翌朝,-\n私が木の陰で待った理由は何か,小鳥を驚かせたくなかったから,2\n小鳥が戻ってきたときの様子を示す表現は何か,池に映る雲が動き出すころ,3",
      size: "exact", answer: "all", guide: "hide",
    },
    run(v) {
      const paragraphs = rows(v.body, "本文", 80).map(s => s.trim());
      const prompts = columns(v.prompts, "設問", 3, 30);
      const cards = prompts.map(([question, quote, number], i) => {
        const requested = number === "-" ? 0 : int(number, "段落番号", 1, paragraphs.length);
        const matches = [];
        paragraphs.forEach((line, index) => {
          if (requested && requested !== index + 1) return;
          const start = line.indexOf(quote);
          if (start < 0) return;
          if (matches.length || line.indexOf(quote, start + 1) !== -1) {
            throw new Error("問" + (i + 1) + "の答えが複数箇所にあります。段落を指定するか、前後の語を含めてください。");
          }
          matches.push({ paragraph: index + 1, position: [...line.slice(0, start)].length + 1 });
        });
        if (!matches.length) throw new Error("問" + (i + 1) + "の答えが本文にありません。句読点や段落を確認してください。");
        const { paragraph, position } = matches[0];
        const chars = [...quote];
        const n = chars.length;
        const length = v.size === "none" ? "" : v.size === "max" ? Math.ceil(n / 5) * 5 + "字以内で" : n + "字で";
        const edges = v.answer === "edges" && n >= 7;
        const clue = "第" + paragraph + "段落";
        return {
          topic: "抜き出し",
          question: question.replace(/[。？?]$/, "") + "。（" + (v.guide === "show" ? clue + "から" : "") + length +
            "抜き出す" + (edges ? "。最初と最後の3字を答える" : "") + "）",
          answer: edges ? chars.slice(0, 3).join("") + " 〜 " + chars.slice(-3).join("") : quote,
          hint: clue + "の表現を探します。",
          explanation: clue + "の" + position + "〜" + (position + n - 1) + "字目（" + n + "字）" + (edges ? "　" + quote : ""),
          space: edges ? "　　　〜　　　" : Array(Math.min(4, Math.ceil(n / 15))).fill(answerLine).join("\n"),
        };
      });
      return worksheet("本文から根拠を探そう", cards, {
        text: paragraphs.map((s, i) => "〔" + (i + 1) + "〕" + s).join("\n\n"),
        note: "段落番号を除き、句読点・途中の空白も各1字として数えます。本文の表記を変えずに答えましょう。",
      });
    },
  };

  const patterns = new Map([["SV", "第1文型"], ["SVC", "第2文型"], ["SVO", "第3文型"], ["SVOO", "第4文型"], ["SVOC", "第5文型"]]);
  const sentence = {
    id: "sentence-pattern", title: "英語の五文型と文の要素", action: "文型の判別問題を作る",
    description: "句ごとに役割を指定した英文から、修飾語を除いた文型と、目的語・補語を見分ける問題を作ります。",
    keywords: "英語 英文法 SVOC SVOO 修飾語 品詞 五文型",
    fields: [
      area("clauses", "文の要素を指定した英文", "S:We / V:use / O:this room / M:every day. の形で1行1文。文型はSV・SVC・SVO・SVOO・SVOC。最大80文。", { rows: 6 }),
      select("mode", "問う内容", [["both", "各句の役割と文型"], ["form", "文型のみ"], ["modifier", "修飾語をすべて抜き出す"]]),
    ],
    advanced: [
      select("split", "句の区切り", [["show", "スラッシュで示す"], ["hide", "英文のみ"]]),
      select("filter", "絞り込み", [["all", "全ての文型"], ...Array.from(patterns, ([form, name]) => [form, name + " " + form])]),
      version, limit,
    ],
    example: {
      clauses: "S:My sister / V:swims / M:every Sunday.\nS:The water / V:felt / C:cold.\nS:We / V:watched / O:the birds / M:from the bridge.\nS:He / V:showed / O:us / O:his map.\nS:They / V:painted / O:the bench / C:green.",
      mode: "both", split: "show", filter: "all", version: "0", limit: "",
    },
    run(v) {
      const cards = rows(v.clauses, "英文", 80).map((line, i) => {
        const chunks = line.split(/[／/]/).map(s => {
          const match = s.trim().match(/^([SVOCM])\s*[:：]\s*([^:：]+)$/i);
          if (!match || !match[2].trim()) throw new Error("英文の" + (i + 1) + "行目は要素記号と英文を S:I のように指定してください。");
          return { role: match[1].toUpperCase(), words: match[2].trim() };
        });
        const form = chunks.filter(c => c.role !== "M").map(c => c.role).join("");
        if (!patterns.has(form)) throw new Error("英文の" + (i + 1) + "行目は修飾語を除くと五文型に当てはまりません。");
        const modifiers = chunks.filter(c => c.role === "M").map(c => c.words);
        const annotated = chunks.map(c => c.role + "「" + c.words + "」").join(" ");
        const key = patterns.get(form) + "（" + form + "）";
        const prompt = chunks.map(c => c.words).join(v.split === "hide" ? " " : " / ");
        return {
          form, topic: "文型",
          question: prompt,
          answer: v.mode === "modifier" ? modifiers.join(" ／ ") || "なし" :
            v.mode === "form" ? key : chunks.map(c => c.role).join("・") + "　" + key,
          hint: "まず動詞を探して、修飾語" + modifiers.length + "組を除いて考えます。",
          explanation: annotated + (v.mode === "modifier" ? "　" + key : ""),
        };
      }).filter(c => !v.filter || v.filter === "all" || c.form === v.filter);
      if (!cards.length) throw new Error("指定した文型の英文がありません。");
      const task = v.mode === "modifier" ? "修飾語をすべて抜き出し、ない場合は「なし」と答えます。" :
        v.mode === "form" ? "文型を答えます。" : "各句に記号を付けて文型を答えます。";
      return worksheet("五文型の判別", choose(cards, v), {
        text: task + "\nS 主語　V 動詞　O 目的語　C 補語　M 修飾語",
        note: "文型の判定ではMを除きます。まとまりと役割は出題者の指定に基づきます。",
      });
    },
  };

  const verbs = {
    id: "verb-forms", title: "英語の動詞変化表と練習", action: "動詞の活用表を作る",
    description: "動詞の主要な形を一覧にし、変化の型や練習する欄を指定して書き込み用の表を作ります。",
    keywords: "英語 不規則動詞 原形 過去形 過去分詞 三単現 現在分詞 ing",
    fields: [
      area("verbs", "意味、原形、過去形、過去分詞、ing形、三単現", "1行1語。つづりが複数ある場合は1つを採用し、授業で扱う形に合わせてください。最大100語。", { rows: 6 }),
      select("mode", "練習する形", [["past", "過去形と過去分詞"], ["now", "ing形と三単現"], ["cycle", "行ごとに異なる1欄"], ["all", "原形以外の4欄"]]),
    ],
    advanced: [
      select("pattern", "つづりの型（原形・過去形・過去分詞）", [["any", "全て"], ["AAA", "AAA"], ["ABB", "ABB"], ["ABA", "ABA"], ["AAB", "AAB"], ["ABC", "ABC"]]),
      version, limit,
    ],
    example: {
      verbs: "持ってくる,bring,brought,brought,bringing,brings\n始める,begin,began,begun,beginning,begins\n来る,come,came,come,coming,comes\n置く,put,put,put,putting,puts\n教える,teach,taught,taught,teaching,teaches\n泳ぐ,swim,swam,swum,swimming,swims",
      mode: "cycle", pattern: "any", version: "0", limit: "",
    },
    run(v) {
      const labels = ["原形", "過去形", "過去分詞", "ing形", "三単現"];
      const data = columns(v.verbs, "動詞", 6).map(([meaning, ...forms], i) => {
        if (forms.some(w => !/^[a-z]+(?:-[a-z]+)*$/i.test(w))) throw new Error("動詞の" + (i + 1) + "行目の英語は各欄に1語ずつ入力してください。");
        const keys = forms.slice(0, 3).map(w => w.toLowerCase());
        const set = [...new Set(keys)];
        return { meaning, forms, type: keys.map(w => "ABC"[set.indexOf(w)]).join("") };
      });
      unique(data.map(t => [t.meaning, t.forms[0].toLowerCase()].join("\t")), "意味と原形の組");
      const pool = data.filter(t => !v.pattern || v.pattern === "any" || t.type === v.pattern);
      if (!pool.length) throw new Error("指定した型の動詞がありません。");
      const grid = [];
      const cards = choose(pool, v).map(({ meaning, forms, type }, i) => {
        const blank = v.mode === "cycle" ? [i % 4 + 1] : v.mode === "now" ? [3, 4] : v.mode === "all" ? [1, 2, 3, 4] : [1, 2];
        grid.push([i + 1, meaning, ...forms.map((s, index) => blank.includes(index) ? "　　　　　" : s)]);
        return {
          topic: "動詞変化",
          question: forms[0] + "（" + meaning + "）の" + blank.map(k => labels[k]).join("・"),
          answer: blank.map(k => labels[k] + " " + forms[k]).join(" ／ "),
          hint: "最初の3欄のつづりの型は" + type + "です。",
          explanation: forms.join(" → ") + "　" + type + "型",
          points: blank.length,
        };
      });
      return worksheet("英語の動詞変化表", cards, {
        tables: [table("空いた欄に正しい形を書きましょう", ["問", "意味", ...labels], grid)],
        note: "空欄1つにつき1点です。型は最初の3欄のつづりで判定し、発音の違いは区別しません。",
      });
    },
  };

  const yearLabel = y => (y < 0 ? "紀元前" : "") + Math.abs(y) + "年";
  const century = y => (y < 0 ? "紀元前" : "") + Math.ceil(Math.abs(y) / 100) + "世紀";
  // 紀元前1年から西暦1年までは1年。間隔を求める間だけ紀元前1年を0に移す。
  const yearIndex = y => y < 0 ? y + 1 : y;

  const timeline = {
    id: "event-timeline", title: "歴史年表と年代の整序", action: "年表と年代問題を作る",
    description: "出来事を年代順に整理し、紀元前をまたぐ年数、世紀、前後関係を確かめる教材にします。",
    keywords: "歴史 社会 世界史 日本史 年表 整序 年号 世紀 紀元前",
    fields: [
      area("events", "年、出来事", "紀元前は負数で入力。例　-50,集落が成立　2〜26件。同じ年の出来事も登録できます。", { rows: 6 }),
      select("mode", "教材の使い方", [["exercise", "年代と順序の練習"], ["study", "年表を見ながら世紀と経過年数を練習"]]),
    ],
    advanced: [
      select("years", "出来事一覧の年（年代練習時）", [["omit", "表示しない"], ["bank", "年の候補を別に示す"]]),
      version,
    ],
    example: {
      events: "1603,江戸幕府が開かれる\n710,平城京へ都を移す\n1867,大政奉還\n794,平安京へ都を移す\n1600,関ヶ原の戦い",
      mode: "exercise", years: "bank", version: "20",
    },
    run(v) {
      const list = columns(v.events, "年表", 2, 26).map(([year, text]) => {
        const y = int(year, "年", -9999, 9999);
        if (y === 0) throw new Error("0年は使えません。紀元前1年は -1 と入力します。");
        return { y, text };
      });
      unique(list.map(r => r.text), "出来事");
      if (new Set(list.map(r => r.y)).size < 2) throw new Error("少なくとも異なる2年の出来事を登録してください。");
      const items = choose(list, v).map((item, i) => ({ ...item, id: "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i] }));
      const sorted = [...items].sort((a, b) => a.y - b.y);
      const first = sorted[0], last = sorted.at(-1);
      const groups = new Map();
      for (const { y, id } of sorted) {
        if (!groups.has(y)) groups.set(y, []);
        groups.get(y).push(id);
      }
      const study = v.mode === "study";
      const cards = items.map(({ y, id, text }) => ({
        topic: study ? "世紀" : "年代",
        question: id + "「" + text + "」" + (study ? yearLabel(y) + "は何世紀か。" : "は何年か。"),
        answer: study ? century(y) : yearLabel(y),
        hint: study ? "1〜100年が1世紀です。紀元前も絶対値に同じ規則を使います。" : century(y) + "の出来事です。",
        explanation: yearLabel(y) + "は" + century(y) + "に入ります。",
      }));
      if (!study) cards.push({
        topic: "整序",
        question: "各問の出来事の記号を古い順に並べ、同年は＝で結びましょう。",
        answer: [...groups.values()].map(ids => ids.join("＝")).join(" → "),
        hint: "紀元前は数字の大きい方が先です。",
        explanation: sorted.map(r => r.id + " " + yearLabel(r.y)).join(" ／ "),
        points: 2,
      });
      const crosses = first.y < 0 && last.y > 0;
      cards.push({
        topic: "経過年数",
        question: "「" + first.text + "」から「" + last.text + "」まで、年の差は何年か。",
        answer: yearIndex(last.y) - yearIndex(first.y) + "年",
        hint: "0年はありません。紀元前1年から西暦1年までは1年です。",
        explanation: crosses ? Math.abs(first.y) + "＋" + last.y + "−1 年です。" : yearLabel(first.y) + "と" + yearLabel(last.y) + "の差です。",
      });
      const data = worksheet("出来事の前後関係と年代", cards, {
        text: !study && v.years === "bank" ? "年の候補（同じ年は1回だけ表示）\n" + [...groups.keys()].map(yearLabel).join(" ／ ") : "",
        note: "年の差は月日を考えずに求めます。紀元前の年・世紀には「紀元前」と書きます。",
      });
      if (study) data.tables.unshift(table("出来事の年表", ["記号", "年", "出来事"], sorted.map(r => [r.id, yearLabel(r.y), r.text])));
      return data;
    },
  };

  function offset(raw) {
    const h = value(raw, "UTCとの差", -12, 14);
    if (!Number.isInteger(h * 4)) throw new Error("UTCとの差は0.25時間単位で入力してください。");
    return 60 * h;
  }

  const zone = minutes => "UTC" + (minutes < 0 ? "−" : "＋") + clock(Math.abs(minutes));
  function dateTime(minutes) {
    const date = Math.floor(minutes / 1440);
    return iso(date) + " " + clock(minutes - date * 1440);
  }

  const world = {
    id: "world-clock", title: "時差と現地到着時刻の演習", action: "旅程から時差問題を作る",
    description: "出発地と乗継地の時差を使い、日付をまたぐ到着時刻と現地の乗り継ぎを順に計算します。",
    keywords: "地理 国際日付変更線 時差 経度 標準時 UTC 飛行機 海外",
    fields: [
      input("date", "最初の出発日", { type: "date" }), input("start", "出発地の現地時刻", { type: "time" }),
      num("origin", "出発地のUTCとの差（時間）", -12, 14, { step: 0.25, hint: "日本は9。UTCより遅い地点には負数を使います。" }),
      area("legs", "到着地、UTCとの差（時間）、移動分、到着後の乗継待ち分", "例　B市,-8,570,60　0.25時間単位の時差です。最終行の待ちは0。最大12区間。"),
    ],
    advanced: [
      select("display", "途中経過", [["no", "解答で示す"], ["yes", "各区間の出発日時を問題にも示す"]]),
      select("clock", "追加問題", [["end", "全行程の所要時間"], ["home", "最終到着時の出発地の日時"]]),
    ],
    example: { date: "2027-01-01", start: "01:30", origin: "9", legs: "B市,-8,570,90\nC市,-5,310,0", display: "no", clock: "home" },
    run(v) {
      const origin = offset(v.origin);
      const start = day(v.date) * 1440 + time(v.start);
      const legs = columns(v.legs, "移動区間", 4, 12).map(([name, h, flight, rest]) => ({
        name, to: offset(h), travel: int(flight, name + "への移動時間", 1, 4320), stop: int(rest, name + "の待ち時間", 0, 2880),
      }));
      if (legs.at(-1).stop) throw new Error("最終到着地の待ち時間は0分にしてください。");
      let utc = start - origin;
      let from = origin;
      const route = [];
      const cards = legs.map(({ name, to, travel, stop }, i) => {
        const departure = dateTime(utc + from);
        route.push([i + 1, name, zone(to), travel + "分", stop + "分"]);
        const delta = to - from;
        utc += travel;
        const arrival = dateTime(utc + to);
        const atUTC = dateTime(utc);
        utc += stop;
        const change = (delta > 0 ? "+" : "") + delta + "分";
        const card = {
          topic: "現地時刻",
          question: name + "の現地到着日時は？ " + (v.display === "yes" ? "出発は " + departure + "。" : "") +
            zone(from) + " → " + zone(to) + "、移動" + travel + "分。",
          answer: arrival,
          hint: "出発日時に移動時間と、到着地のUTC差から出発地のUTC差を引いた値を加えます。",
          explanation: "出発 " + departure + "、時差 " + change + "。到着時のUTCは " + atUTC + "。" +
            (stop ? "次の出発は " + dateTime(utc + to) + "。" : ""),
          points: 2,
        };
        from = to;
        return card;
      });
      const minutes = utc + origin - start;
      const duration = Math.floor(minutes / 60) + "時間" + minutes % 60 + "分";
      cards.push({
        topic: "行程全体",
        question: v.clock === "home" ? "最終到着時、最初の出発地では何月何日の何時か。" : "乗継待ちを含む全行程の所要時間は？",
        answer: v.clock === "home" ? dateTime(utc + origin) : duration,
        hint: "経過時間に時差は含めません。",
        explanation: "移動" + total(legs.map(l => l.travel)) + "分＋待ち" + total(legs.map(l => l.stop)) + "分＝" + duration,
      });
      const data = worksheet("時差を考えて到着日時を求めよう", cards, {
        text: "出発地 " + zone(origin) + "　現地出発 " + dateTime(start),
        note: "UTCとの差は旅程中に変わらない設定です。夏時間の切り替えは扱いません。待ち時間はその行の到着後に加えます。",
      });
      data.tables.unshift(table("移動の順番", ["区間", "到着地", "現地の標準時", "移動", "乗継待ち"], route));
      return data;
    },
  };

  const monthName = n => n + "月";
  function monthly(text, label) {
    const data = columns(text, label, 2, 12);
    if (data.length !== 12) throw new Error(label + "の資料には1月から12月まで12行必要です。");
    return data.map(([t, p], i) => {
      const fixed = (s, name, min, max) => {
        const number = value(s, label + monthName(i + 1) + "の" + name, min, max);
        if (!Number.isInteger(number * 10)) throw new Error("月別の値は小数第1位までで入力してください。");
        return number * 10;
      };
      return { temp: fixed(t, "平均気温", -100, 70), rain: fixed(p, "降水量", 0, 10000) };
    });
  }
  function weatherStats(data) {
    const temperatures = data.map(x => x.temp);
    const rain = data.map(x => x.rain);
    const hi = Math.max(...temperatures);
    const lo = Math.min(...temperatures);
    const maxRain = Math.max(...rain);
    const months = test => data.flatMap((d, i) => test(d) ? [monthName(i + 1)] : []).join("・");
    // 0.1℃単位の整数を使い、負の値でも絶対値で小数第2位を四捨五入する。
    const sum = total(temperatures);
    return {
      mean: Math.sign(sum) * Math.round(Math.abs(sum) / 12) / 10 || 0,
      warm: months(d => d.temp === hi), cold: months(d => d.temp === lo), spread: (hi - lo) / 10,
      sum: total(rain) / 10, wet: months(d => d.rain === maxRain), maxRain: maxRain / 10, hi: hi / 10, lo: lo / 10,
    };
  }

  const climate = {
    id: "climate-chart", title: "気温と降水量の資料読解", action: "気候資料と問いを作る",
    description: "月別の気温と降水量を2地点までグラフ化し、年較差や降水の季節性を読み取る練習をします。",
    keywords: "地理 社会 気候 雨温図 年較差 最暖月 最寒月 年降水量",
    fields: [
      area("monthly", "地点Aの月平均気温（℃）、月降水量（mm）", "1月から順に12行。小数第1位まで。例　-2.5,40", { rows: 7 }),
    ],
    advanced: [
      area("other", "比較する地点Bの月別資料", "地点Aと同じ形式で12行。空欄ならAのみ。", { rows: 6 }),
      num("start", "季節別降水量を調べる最初の月", 1, 12, { step: 1, initial: "6", hint: "この月から連続する3か月分を出題します。12月の次は1月です。" }),
      select("graphs", "補助グラフ", [["show", "折れ線を表示"], ["hide", "月別の表のみ"]]),
    ],
    example: {
      monthly: "-2,45\n0,35\n4,60\n10,85\n15,110\n19,180\n23,155\n25,135\n20,200\n14,125\n7,80\n1,60",
      other: "22,95\n21,85\n19,105\n15,135\n12,175\n8,210\n8,235\n10,180\n13,130\n16,105\n18,70\n20,80",
      start: "12", graphs: "show",
    },
    run(v) {
      const series = [monthly(v.monthly, "A")];
      if (v.other?.trim()) series.push(monthly(v.other, "B"));
      const names = ["A", "B"].slice(0, series.length);
      const first = int(v.start || "6", "最初の月", 1, 12);
      const season = [0, 1, 2].map(i => (first + i - 1) % 12);
      const stats = series.map(weatherStats);
      const cards = stats.flatMap((s, i) => {
        const name = "地点" + names[i];
        const p = season.map(m => series[i][m].rain);
        return [
          { topic: "気温", question: name + "の最暖月と最寒月を全て挙げ、気温の年較差を求めます。", answer: s.warm + " ／ " + s.cold + " ／ " + s.spread + "℃",
            hint: "月平均気温の最大値と最小値を探します。", explanation: s.hi + " − (" + s.lo + ") ＝ " + s.spread + "℃", points: 3 },
          { topic: "年平均", question: name + "の月平均気温12個の平均は？（小数第2位を四捨五入）", answer: s.mean + "℃",
            hint: "負の気温も符号を付けて合計します。", explanation: "月平均の合計 " + total(series[i].map(m => m.temp)) / 10 + " を12で割ります。" },
          { topic: "降水量", question: name + "で最も降水量の多い月を全て挙げ、年降水量を求めます。", answer: s.wet + " ／ " + s.sum + " mm",
            hint: "月降水量を足し、12で割らずに答えます。", explanation: "最大の月降水量は" + s.maxRain + " mmです。", points: 2 },
          { topic: "季節", question: name + "の" + season.map(m => monthName(m + 1)).join("・") + "の降水量の合計は？",
            answer: total(p) / 10 + " mm", explanation: p.map(n => n / 10).join("＋") + " mm" },
        ];
      });
      if (stats.length === 2) {
        const diff = round(stats[0].sum - stats[1].sum, 1);
        cards.push({ topic: "比較", question: "年降水量の多い地点と、その差を求めます。", answer: diff ? (diff > 0 ? "A" : "B") + "が" + Math.abs(diff) + " mm多い" : "同量（差0 mm）",
          explanation: "A " + stats[0].sum + " mm ／ B " + stats[1].sum + " mm" });
      }
      const chart = (key, title, yLabel) => ({
        title, xLabel: "月（1〜12）", yLabel,
        series: series.map((data, i) => ({ label: names[i], points: data.map((d, m) => [m + 1, d[key] / 10]) })),
        markers: series.flatMap(data => data.map((d, m) => [m + 1, d[key] / 10])),
      });
      const data = worksheet("資料から気候の特徴を読む", cards, {
        curves: v.graphs === "hide" ? [] : [chart("temp", "月平均気温の推移", "平均気温（℃）"), chart("rain", "月降水量の推移", "降水量（mm）")],
        note: "各点は1月から12月までの順です。年平均には各月を同じ重みで使います。正確な数値は表で確認してください。",
      });
      data.tables.unshift(table("月別の資料", ["月", ...names.flatMap(n => [n + "（℃）", n + "（mm）"])],
        series[0].map((_, i) => [i + 1, ...series.flatMap(s => [s[i].temp / 10, s[i].rain / 10])])));
      return data;
    },
  };

  const diagram = select("diagram", "使い方", [["teach", "解説用の図や計算表を表示"], ["quiz", "配布用の問題だけ表示"]]);
  const concise = x => Number(x.toPrecision(7)) || 0;

  function rayChart(f, u, h, b) {
    const real = u > f;
    const end = real ? b : f;
    const series = [
      { label: "平行", points: [[-u, h], [0, h], [end, h * (1 - end / f)]] },
      { label: "中心", points: [[-u, h], [0, 0], [end, -h * end / u]] },
      { label: "物体", points: [[-u, 0], [-u, h]] },
    ];
    const markers = [[f, 0], [0, 0], [-u, h]];
    if (b !== null) {
      const tip = [b, -h * b / u];
      markers.push(tip);
      if (real) series.push({ label: "実像", points: [[b, 0], tip] });
      else series.push({ label: "延長", points: [[0, h], tip, [0, 0]] });
    }
    return { title: "凸レンズを通る光", xLabel: "レンズからの位置（右が正、cm）", yLabel: "高さ（cm）", series, markers };
  }

  const lens = {
    id: "lens-image", title: "凸レンズの像と光の道筋", action: "光線図と確認問題を作る",
    description: "物体の位置を変え、実像・虚像の違い、像のできる位置や倍率を光線図で確認します。",
    keywords: "理科 物理 光学 屈折 凸レンズ 焦点 光線図 虚像 倒立 倍率",
    fields: [
      num("focal", "焦点距離（cm）", 0.1, 1000, { step: 0.1 }),
      num("height", "物体の高さ（cm）", 0.1, 100, { step: 0.1 }),
      area("positions", "レンズから物体までの距離（cm）", "例　30 20 15 10 5　0.1〜5000 cmを空白か改行で区切って最大30通り。小数第1位まで。"),
    ],
    advanced: [diagram, num("draw", "図にする条件の番号（上から）", 1, 30, { step: 1, initial: "1" })],
    example: { focal: "10", height: "2", positions: "30 20 15 10 6", diagram: "teach", draw: "3" },
    run(v) {
      const tenth = (s, label, max) => {
        const n = value(s, label, 0.1, max);
        if (!Number.isInteger(10 * n)) throw new Error(label + "は小数第1位までで指定してください。");
        return n * 10;
      };
      const f = tenth(v.focal, "焦点距離", 1000);
      const h = tenth(v.height, "物体の高さ", 100);
      const us = (v.positions || "").trim().split(/[\s,，]+/).map(s => tenth(s, "物体までの距離", 5000));
      if (us.length > 30) throw new Error("距離は30通りまでです。");
      unique(us, "物体の距離");
      const data = us.map(u => {
        const b = u === f ? null : f * u / (u - f);
        const ratio = b === null ? null : Math.abs(b / u);
        const size = u === 2 * f ? "等大" : u > 2 * f ? "縮小" : "拡大";
        const type = u === f ? "有限の位置に像なし" : (u > f ? "倒立実像" : "正立虚像") + "・" + size;
        return { u: u / 10, b: b === null ? null : b / 10, type, ratio, height: ratio === null ? null : h * ratio / 10 };
      });
      const cards = data.map(({ u, b, type, ratio, height }) => ({
        topic: "凸レンズ",
        question: "物体まで" + u + " cm。像の種類と向き、位置、像の高さは？",
        answer: type + (b === null ? "" : "。レンズの" + (b > 0 ? "右" : "左") + " " + concise(Math.abs(b)) + " cm、高さ " + concise(height) + " cm"),
        hint: "距離を焦点距離とその2倍の距離に比べます。平行な光と中心を通る光を引いてみましょう。",
        explanation: b === null ? "物体が焦点にあるため、出ていく光は平行になります。" :
          "像の位置 b ＝ " + (f / 10) + " × " + u + " ÷ (" + u + " − " + (f / 10) + ") ＝ " + concise(b) + " cm。倍率は " + concise(ratio) + " 倍です。",
        points: b === null ? 1 : 3,
      }));
      const sheet = worksheet("薄い凸レンズによる像", cards, {
        text: "レンズの左に高さ " + h / 10 + " cmの物体を立てます。焦点距離は " + f / 10 + " cmです。",
        note: "薄いレンズの近軸近似で考えます。右が正、左が負で、像の高さは絶対値で答えます。数値は有効数字7桁まで示します。",
      });
      if (v.diagram !== "quiz") {
        const n = int(v.draw || "1", "図にする条件の番号", 1, data.length);
        const { u, b } = data[n - 1];
        sheet.text += "\n解説図は条件" + n + "（物体まで" + u + " cm）。縦軸がレンズ、横軸が光軸です。縦横の縮尺は異なります。" +
          (u < f / 10 ? "「延長」は出射光を後ろに延ばした補助線です。" : "");
        sheet.curves = [rayChart(f / 10, u, h / 10, b)];
        sheet.tables.unshift(table("解説用の計算表", ["条件", "物体まで（cm）", "像", "位置（cm）", "倍率", "高さ（cm）"],
          data.map(({ u, b, type, ratio, height }, i) => [i + 1, u, type, ...[b, ratio, height].map(x => x === null ? dash : concise(x))])));
      }
      return sheet;
    },
  };

  const secondsDay = 86400;
  function hms(s) {
    const match = s.match(/^(\d\d?):(\d\d):(\d\d)$/);
    if (!match || Number(match[3]) > 59) throw new Error("到着時刻は時:分:秒で入力してください。例　08:04:32");
    return time(match[1] + ":" + match[2]) * 60 + Number(match[3]);
  }

  function roundedTime(date, raw) {
    const deci = Math.round(raw * 10);
    const shift = Math.floor(deci / (10 * secondsDay));
    const local = deci - 10 * secondsDay * shift;
    return iso(date + shift) + " " + clock(Math.floor(local / 600)) + ":" + (local % 600 / 10).toFixed(1).padStart(4, "0");
  }

  const seismic = {
    id: "seismic-wave", title: "初期微動と地震発生時刻", action: "地震波の記録を解析する",
    description: "P波とS波の到着時刻から初期微動継続時間や震源距離を求め、観測点ごとの発生時刻のずれを比べます。",
    keywords: "理科 地学 地震波 P波 S波 地震計 震央距離 初期微動 主要動",
    fields: [
      num("p", "P波の速さ（km/s）", 0.1, 20, { step: 0.1 }),
      num("s", "S波の速さ（km/s）", 0.1, 20, { step: 0.1 }),
      area("sites", "地点、P波到着日、P波到着時刻、S波到着時刻", "例　A,2027-04-01,23:59:58,00:00:10　時:分:秒で最大30地点。日付をまたげます。"),
    ],
    advanced: [
      num("depth", "震源の深さ（km）", 0, 800, { hint: "指定すると平面モデルで震央距離も計算します。" }),
      num("gap", "発生時刻のずれの目安（秒）", 0, 3600, { initial: "2" }), diagram,
    ],
    example: {
      p: "6", s: "3.5", sites: "A,2027-04-01,23:59:57,00:00:02\nB,2027-04-02,00:00:04,00:00:14\nC,2027-04-02,00:00:11,00:00:26",
      depth: "20", gap: "2", diagram: "teach",
    },
    run(v) {
      const p = value(v.p, "P波の速さ", 0.1, 20);
      const s = value(v.s, "S波の速さ", 0.1, 20);
      if (p <= s || ![p, s].every(v => Number.isInteger(v * 10))) throw new Error("速さは小数第1位までで、P波をS波より速くしてください。");
      const tolerance = value(v.gap || "2", "目安の秒数", 0, 3600);
      const depth = v.depth ? value(v.depth, "震源の深さ", 0, 800) : null;
      const raw = columns(v.sites, "観測記録", 4, 30);
      unique(raw.map(r => r[0]), "観測地点");
      const firstDay = day(raw[0][1]);
      const stations = raw.map(([name, date, tp, ts]) => {
        const d = day(date);
        const at = hms(tp);
        const delta = (hms(ts) - at + secondsDay) % secondsDay;
        if (!delta || delta > 1800) throw new Error(name + "のS波はP波到着の1秒〜30分後としてください。");
        if (at + delta >= secondsDay) iso(d + 1);
        const distance = delta * p * s / (p - s);
        if (distance > 15000) throw new Error(name + "の計算上の震源距離が15,000 kmを超えています。単位と時刻を確認してください。");
        if (depth !== null && depth > distance + 1e-9) throw new Error(name + "の震源距離が指定した深さ未満です。");
        const horizontal = depth === null ? null : Math.sqrt(Math.max(0, distance ** 2 - depth ** 2));
        const origin = at - distance / p;
        return { name, delta, distance, horizontal, stamp: roundedTime(d, origin), origin: (d - firstDay) * secondsDay + origin };
      });
      const spread = Math.max(...stations.map(st => st.origin)) - Math.min(...stations.map(st => st.origin));
      const ask = "初期微動継続時間・震源距離・発生日時" + (depth === null ? "" : "・震央距離");
      const cards = stations.map(({ name, delta, distance, horizontal, stamp }, i) => ({
        topic: "地震波",
        question: name + "（P波 " + raw[i][2] + "、S波 " + raw[i][3] + "）から求めた" + ask + "は？",
        answer: delta + "秒、" + round(distance, 2) + " km、" + stamp + (horizontal === null ? "" : "、" + round(horizontal, 2) + " km"),
        hint: "震源距離を D とすると、S波とP波の到着時刻の差は D ÷ S波の速さ − D ÷ P波の速さです。",
        explanation: "D ＝ " + delta + " × " + p + " × " + s + " ÷ (" + p + " − " + s + ")。P波の時刻から " +
          round(distance / p, 3) + " 秒を引きます。" + (depth === null ? "" : "震央距離は √(D² − 深さ²) です。"),
        points: depth === null ? 3 : 4,
      }));
      if (stations.length > 1) cards.push({
        topic: "整合性",
        question: "発生時刻の最大のずれは" + tolerance + "秒以内か。",
        answer: (spread <= tolerance + 1e-9 ? "目安以内" : "目安を超える") + "（差 " + round(spread, 3) + "秒）",
        explanation: "各地点の推定日時のうち、最も遅い値と早い値の差を、丸めずに比較します。",
      });
      const data = worksheet("P波とS波の到着時刻", cards, {
        text: "P波 " + p + " km/s　S波 " + s + " km/s" + (depth === null ? "" : "　震源の深さ " + depth + " km"),
        note: "一定速度で直進する学習用のモデルです。S波の時計がP波より早い場合は翌日。距離は小数第2位、発生時刻は0.1秒まで示します。",
      });
      data.tables.unshift(table("各地点の記録", ["地点", "P波到着日", "P波", "S波"], raw));
      if (v.diagram !== "quiz") {
        const max = Math.max(...stations.map(st => st.distance));
        data.curves = [{
          title: "震源から届くまで", xLabel: "震源距離（km）", yLabel: "経過時間（秒）",
          series: [{ label: "P波", points: [[0, 0], [max, max / p]] }, { label: "S波", points: [[0, 0], [max, max / s]] }],
          markers: stations.flatMap(st => [[st.distance, st.distance / p], [st.distance, st.distance / s]]),
        }];
        data.tables.splice(1, 0, table("解説用の推定値", ["地点", "初期微動（秒）", "震源距離（km）", "発生日時", "震央距離（km）"],
          stations.map(st => [st.name, st.delta, round(st.distance), st.stamp, st.horizontal === null ? dash : round(st.horizontal)])));
      }
      return data;
    },
  };

  // 出発・休憩・到着で折れ線を分ける。各区間で位置の差は時間の一次式になる。
  function crossings(times, a, b, start, end) {
    const spans = [];
    const record = (from, to) => {
      if (to <= 0) return; // 同時に出発した瞬間だけの一致を除く。
      const prev = spans.at(-1);
      if (prev && Math.abs(prev[1] - from) < 1e-9) prev[1] = to;
      else spans.push([from, to]);
    };
    const range = times.filter(t => t >= start && t <= end);
    const delta = t => a(t) - b(t);
    for (let i = 0; i < range.length; i++) {
      const t = range[i];
      const gap = delta(t);
      if (Math.abs(gap) < 1e-8) record(t, t);
      if (i === range.length - 1) continue;
      const next = range[i + 1];
      const right = delta(next);
      if (Math.abs(gap) < 1e-8 && Math.abs(right) < 1e-8) record(t, next);
      else if (gap * right < 0 && Math.min(Math.abs(gap), Math.abs(right)) >= 1e-8) {
        const at = t + gap * (next - t) / (gap - right);
        record(at, at);
      }
    }
    return spans;
  }

  const journey = {
    id: "journey-graph", title: "出会いと追いつきの旅人算", action: "移動のグラフと設問を作る",
    description: "出発の遅れと途中休憩を反映し、2人が同じ位置になる時刻や地点をダイヤグラムで読み解きます。",
    keywords: "算数 数学 距離 速さ 時間 旅人算 ダイヤグラム 追い越し 休憩 出会い",
    fields: [
      select("direction", "進む向き", [["opposite", "両端から向かい合う"], ["follow", "同じ起点から同じ向きに進む"]]),
      num("length", "道の長さ（m）", 1, 100000, { step: 1 }),
      num("a", "Aの分速（m）", 1, 5000, { step: 1 }),
      num("b", "Bの分速（m）", 1, 5000, { step: 1 }),
    ],
    advanced: [
      num("delay", "Bが遅れて出発する時間（分）", 0, 600, { initial: "0", step: 1 }),
      num("after", "Aが休憩に入るのは出発何分後か", 1, 600, { step: 1, hint: "休憩なしならこの欄と休憩時間を空欄にします。" }),
      num("rest", "Aの休憩時間（分）", 1, 600, { step: 1 }), diagram,
    ],
    example: { direction: "follow", length: "3000", a: "100", b: "75", delay: "2", after: "6", rest: "6", diagram: "teach" },
    run(v) {
      const length = int(v.length, "道の長さ", 1, 100000);
      const a = int(v.a, "Aの分速", 1, 5000);
      const b = int(v.b, "Bの分速", 1, 5000);
      const follow = v.direction === "follow";
      const delay = int(v.delay || "0", "出発の遅れ", 0, 600);
      if (!!v.after !== !!v.rest) throw new Error("休憩の開始と時間を両方指定してください。");
      const after = v.after ? int(v.after, "休憩開始", 1, 600) : 0;
      const rest = v.rest ? int(v.rest, "休憩時間", 1, 600) : 0;
      if (after * a >= length) throw new Error("休憩はAの到着前に指定してください。");
      const endA = length / a + rest;
      const endB = length / b + delay;
      const times = [...new Set([0, after, after + rest, delay, endA, endB])].sort((x, y) => x - y);
      const posA = t => Math.min(length, a * (t - Math.max(0, Math.min(rest, t - after))));
      const posB = t => {
        const moved = Math.min(length, b * Math.max(0, t - delay));
        return follow ? moved : length - moved;
      };
      const spans = crossings(times, posA, posB, delay, Math.min(endA, endB));
      const answer = spans.map(([t, u]) => t === u ? concise(t) + "分後、" + concise(posA(t)) + " m地点" :
        concise(t) + "〜" + concise(u) + "分後の間（" + concise(posA(t)) + "〜" + concise(posA(u)) + " m）");
      const cards = [
        { topic: "到着", question: "AとBはそれぞれAの出発から何分後に目的地に着くか。",
          answer: "A " + concise(endA) + "分後 ／ B " + concise(endB) + "分後",
          explanation: "Aは " + length + " ÷ " + a + " ＋ " + rest + "、Bは " + length + " ÷ " + b + " ＋ " + delay + "。", points: 2 },
        { topic: "交点", question: "2人が同じ位置にいる時刻と地点を全て求めよう。会わなければ「なし」と答えよう。",
          answer: answer.join(" ／ ") || "なし",
          hint: "出発、休憩、再出発、到着で区間を分け、各区間のはじめと終わりで2人の位置を比べます。",
          explanation: "Aの移動距離と" + (follow ? "Bの移動距離" : "（道の長さ−Bの移動距離）") +
            "が等しい時刻を区間ごとに求めます。Bの出発から先に到着する人の到着までで判定します。", points: 2 },
      ];
      const data = worksheet("出会いと追いつき", cards, {
        text: "長さ" + length + " mの道を" + (follow ? "同じ起点から同じ向きに" : "両端から向かい合って") + "進みます。Aは毎分" +
          a + " m、Bは毎分" + b + " mです。Bは" + (delay ? "Aの" + delay + "分後に" : "Aと同時に") + "出発します。" +
          (rest ? "Aだけが出発" + after + "分後に" + rest + "分間休憩し、同じ速さで再出発します。" : ""),
        note: "Aの出発地点を0 mとします。双方が出発してから最初の到着まで（休憩中・到着の瞬間を含む）が対象です。同時出発の瞬間だけの一致は除きます。",
      });
      if (v.diagram !== "quiz") {
        data.curves = [{
          title: "2人の位置の変化", xLabel: "Aが出発してから（分）", yLabel: "起点からの距離（m）",
          series: [{ label: "A", points: times.filter(t => t <= endA).map(t => [t, posA(t)]) },
            { label: "B", points: times.filter(t => t >= delay && t <= endB).map(t => [t, posB(t)]) }],
          markers: spans.flatMap(([t, u]) => t === u ? [[t, posA(t)]] : [[t, posA(t)], [u, posA(u)]]),
        }];
        data.tables.unshift(table("解説用の区間表", ["経過（分）", "A（m）", "B（m）"],
          times.map(t => [concise(t), t <= endA ? concise(posA(t)) : "到着済", t < delay ? "出発前" : t <= endB ? concise(posB(t)) : "到着済"])));
      }
      return data;
    },
  };

  const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
  const validateId = id => {
    if (!idPattern.test(id)) throw new Error("IDは英数字で始め、英数字・ハイフン・下線を使って20文字以内で入力してください。");
  };

  const mistakes = {
    id: "mistake-map", title: "誤答原因と再発の記録", action: "誤りの再発と次の対策を調べる",
    description: "生徒・単元・原因ごとに同じつまずきの再発や解消を追い、確認の必要な項目と対策を一覧にします。",
    keywords: "ケアレスミス 誤答分析 失点 原因 教科 個別指導 正負 符号 再発",
    fields: [
      area("records", "確認日、生徒ID、単元、原因、失点", "日付は年-月-日。誤った日は合計失点、同じ原因について再確認して正解した日は0を入力します。最大600行。", { rows: 7, maxLength: 40000 }),
      area("actions", "原因、次の確認方法", "例　符号,各行に正負を書いて見直す　記録にある原因を全て登録します。最大60行。"),
    ],
    advanced: [
      input("student", "表示する生徒ID", { hint: "空欄なら全員。保存する作業ファイルには全員分の記録が入ります。" }),
      input("asof", "この日時点までの記録を集計", { type: "date" }),
      num("streak", "解消の目安とする連続正解日数", 1, 10, { initial: "2", step: 1, hint: "記録のない日は飛ばします。" }),
      select("view", "詳細に表示する項目", [["all", "全て"], ["open", "解消と未発生を除く"]]),
    ],
    example: {
      records: "2027-04-01,S01,方程式,符号,4\n2027-04-02,S02,速さ,単位,3\n2027-04-04,S01,方程式,符号,0\n2027-04-05,S02,速さ,単位,0\n2027-04-06,S01,方程式,符号,0\n2027-04-08,S01,方程式,符号,2\n2027-04-08,S02,速さ,単位,0\n2027-04-10,S01,速さ,条件の見落とし,3",
      actions: "符号,移項の前後で両辺の符号を確認する\n単位,単位をそろえてから立式する\n条件の見落とし,求める量に線を引いてから解く",
      student: "", asof: "", streak: "2", view: "all",
    },
    run(v) {
      const through = v.asof ? day(v.asof) : null;
      const goal = int(v.streak || "2", "連続正解日数", 1, 10);
      if (v.student) validateId(v.student);
      const actions = columns(v.actions, "確認方法", 2, 60);
      unique(actions.map(row => row[0]), "確認方法の原因名");
      const advice = new Map(actions);
      const seen = new Set();
      const entries = columns(v.records, "記録", 5, 600).map(([date, id, unit, cause, loss]) => {
        validateId(id);
        if (!advice.has(cause)) throw new Error("原因「" + cause + "」の確認方法が登録されていません。");
        const key = [id, unit, cause].join("\t");
        if (seen.has(key + "\t" + date)) throw new Error(date + "の" + id + "、" + unit + "、" + cause + "の重複があります。1日分をまとめてください。");
        seen.add(key + "\t" + date);
        return { key, date, id, unit, cause, at: day(date), loss: int(loss, "失点", 0, 10000) };
      }).filter(e => (!v.student || e.id === v.student) && (through === null || e.at <= through))
        .sort((a, b) => a.at - b.at);
      if (!entries.length) throw new Error("指定した生徒・日付の範囲に記録がありません。");
      const groups = new Map();
      for (const row of entries) {
        if (!groups.has(row.key)) groups.set(row.key, { id: row.id, unit: row.unit, cause: row.cause, errors: 0, streak: 0, repeats: 0, lost: 0 });
        const item = groups.get(row.key);
        if (row.loss) {
          if (item.errors && item.streak >= goal) item.repeats++;
          item.errors++;
          item.lost += row.loss;
          item.streak = 0;
        } else item.streak++;
        item.latest = row.date;
      }
      const all = [...groups.values()];
      for (const item of all) {
        item.closed = item.streak >= goal || !item.errors;
        item.state = !item.errors ? "未発生" : item.closed ? "解消" : item.streak ? "再確認中" : item.repeats ? "再発後" : "要確認";
      }
      const open = all.filter(g => !g.closed).sort((a, b) => b.repeats - a.repeats || b.lost - a.lost);
      const detail = v.view === "open" ? open : open.concat(all.filter(g => g.closed));
      const visible = new Set(detail.map(g => [g.id, g.unit, g.cause].join("\t")));
      const causes = [...advice.keys()].map(cause => {
        const group = all.filter(g => g.cause === cause);
        return [cause, total(group.map(x => x.lost)), total(group.map(x => x.errors)), total(group.map(x => x.repeats)), group.filter(x => !x.closed).length];
      }).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
      return {
        title: (v.student || "全員") + "の誤答原因" + (v.asof ? "（" + v.asof + "時点）" : ""),
        metrics: [["要対応", open.length + "件"], ["解消", all.filter(g => g.state === "解消").length + "件"], ["解消後の再発", total(all.map(g => g.repeats)) + "回"]],
        bars: { title: "原因別の累計失点（全状態）", unit: "点", rows: causes.map(([name, lost]) => [name, lost]) },
        tables: [
          table("単元と原因ごとの次の確認", ["ID", "単元", "原因", "最新日", "状態", "連続正解", "再発", "累計失点", "次の確認"],
            detail.map(g => [g.id, g.unit, g.cause, g.latest, g.state, g.streak, g.repeats, g.lost, g.closed ? dash : advice.get(g.cause)])),
          table("原因別の集計（全状態）", ["原因", "失点", "誤答日数の合計", "再発回数", "要対応"], causes),
          table("対象項目の日別記録", ["日付", "ID", "単元", "原因", "失点"], entries.filter(e => visible.has(e.key)).map(e => [e.date, e.id, e.unit, e.cause, e.loss])),
        ],
        tasks: open.map(g => g.id + "　" + g.unit + " ／ " + g.cause + "　" + advice.get(g.cause) + "（あと" + (goal - g.streak) + "回連続正解）"),
        note: "記録のある日で" + goal + "回連続正解すると解消、その後の失点を再発とします。未記録日は判定せず、1日の結果を1件にまとめます。チェックは指導メモ用で、状態の更新には記録を追記します。",
      };
    },
  };

  function idList(raw, label, byId) {
    const list = raw?.trim() ? raw.trim().split(/[\s,，]+/) : [];
    unique(list, label);
    for (const id of list) if (!byId.has(id)) throw new Error(label + "の「" + id + "」が問題一覧にありません。");
    return new Set(list);
  }

  // 同じ問題数・所要時間の候補では、得点が高いものを1つだけ留める。
  // 単元ごとに必要数を満たした候補だけを次へ渡し、次の単元で不足分を補わない。
  function planQuiz(units, items, fixed, excluded, budget) {
    const compulsory = items.filter(it => fixed.has(it.id));
    const fixedTime = total(compulsory.map(it => it.minutes));
    const request = [];
    let minimum = fixedTime;
    for (const [unit, quota] of units) {
      const count = quota - compulsory.filter(it => it.topic === unit).length;
      if (count < 0) throw new Error(unit + "の必須問題が指定した出題数を超えています。");
      const pool = items.filter(it => it.topic === unit && !fixed.has(it.id) && !excluded.has(it.id));
      if (pool.length < count) throw new Error(unit + "は出題可能な問題があと" + (count - pool.length) + "問必要です。");
      const times = pool.map(it => it.minutes).sort((a, b) => a - b);
      minimum += total(times.slice(0, count));
      if (count) request.push({ count, pool });
    }
    if (minimum > budget) throw new Error("必要な問題を入れるには最低" + minimum + "分かかります。あと" + (minimum - budget) + "分必要です。");
    let available = new Map([[fixedTime, { score: points(compulsory), previous: null }]]);
    for (const { count, pool } of request) {
      const states = Array.from({ length: count + 1 }, () => new Map());
      states[0] = available;
      for (const item of pool) {
        // 件数を降順に更新し、同じ問題を複数回選ぶことを防ぐ。
        for (let k = count; k >= 1; k--) {
          for (const [minutes, prev] of states[k - 1]) {
            const time = minutes + item.minutes;
            const score = prev.score + item.points;
            if (time <= budget && (!states[k].has(time) || states[k].get(time).score < score)) {
              states[k].set(time, { score, previous: prev, item });
            }
          }
        }
      }
      available = states[count];
    }
    const [minutes, best] = [...available].sort(([t, a], [u, b]) => b.score - a.score || t - u)[0];
    const ids = new Set(fixed);
    for (let step = best; step.previous; step = step.previous) ids.add(step.item.id);
    return { ids, minutes };
  }

  const blueprint = {
    id: "quiz-blueprint", title: "出題範囲と制限時間からの小テスト編成", action: "制限時間に収まるテストを組む",
    description: "手持ちの問題から、単元ごとの必要数と時間を守って配点合計が最大になる組を探し、解答付きの教材を作ります。",
    keywords: "試験作成 小テスト 出題範囲 配点 制限時間 教材 問題バンク",
    fields: [
      area("bank", "問題ID、単元、所要分、配点、問題文、解答", "例　A1,計算,2,3,2×9,18　カンマのある文はタブで列を区切ります。1問1行、最大120問。", { rows: 7, maxLength: 50000 }),
      area("quota", "出題する単元、必要な問題数", "単元ごとに1行、合計40問まで。指定外の単元は出題しません。"),
      num("minutes", "制限時間（分）", 1, 180, { step: 1 }),
    ],
    advanced: [
      input("fixed", "必ず入れる問題ID", { hint: "空白またはカンマ区切り。単元の必要数に含みます。" }),
      input("exclude", "除外する問題ID", { hint: "使用済みの問題などを空白またはカンマ区切りで入力します。" }),
      input("title", "テスト名", { maxLength: 60 }),
      select("info", "問題IDと目安時間", [["hide", "解答で表示"], ["show", "問題にも表示"]]),
    ],
    example: {
      bank: "A1,計算,1,2,45÷5＋6,15\nA2,計算,2,3,3×（8＋4）,36\nA3,計算,3,5,75−（14＋6）×2,35\nB1,割合,2,4,500円の20%はいくらか。,100円\nB2,割合,4,7,2400円の商品を15%引きで買うといくらか。,2040円\nB3,割合,5,8,30人のうち12人が参加した。参加率は何%か。,40%",
      quota: "計算,2\n割合,1", minutes: "8", fixed: "A1", exclude: "B3", title: "計算と割合の小テスト", info: "hide",
    },
    run(v) {
      const items = columns(v.bank, "問題一覧", 6, 120).map(([id, topic, duration, score, question, answer]) => {
        validateId(id);
        return { id, topic, question, answer, minutes: int(duration, id + "の所要分", 1, 180), points: int(score, id + "の配点", 1, 1000) };
      });
      unique(items.map(it => it.id), "問題ID");
      const quota = columns(v.quota, "出題範囲", 2, 40).map(([unit, count]) => [unit, int(count, unit + "の必要数", 1, 40)]);
      unique(quota.map(row => row[0]), "出題単元");
      if (total(quota.map(row => row[1])) > 40) throw new Error("出題数は合計40問以内にしてください。");
      const units = new Map(quota);
      const budget = int(v.minutes, "制限時間", 1, 180);
      const byId = new Map(items.map(it => [it.id, it]));
      const fixed = idList(v.fixed, "必須問題", byId);
      const exclude = idList(v.exclude, "除外問題", byId);
      for (const id of fixed) {
        if (exclude.has(id)) throw new Error(id + "は必須と除外の両方に指定されています。");
        if (!units.has(byId.get(id).topic)) throw new Error(id + "は出題範囲外なので必須にできません。");
      }
      const { ids, minutes } = planQuiz(units, items, fixed, exclude, budget);
      const cards = [];
      for (const [unit] of units) {
        for (const it of items.filter(item => item.topic === unit && ids.has(item.id))) {
          const label = it.id + " ／ " + it.topic + " ／ 目安" + it.minutes + "分";
          cards.push({ ...it, question: (v.info === "show" ? "〔" + label + "〕\n" : "") + it.question, explanation: label });
        }
      }
      return worksheet(v.title?.trim() || "単元別小テスト", cards, {
        metrics: [["制限時間", budget + "分"], ["満点", points(cards) + "点"], ["見直しの目安", budget - minutes + "分"]],
        text: quota.map(([unit, count]) => unit + " " + count + "問").join("　／　"),
        note: "各問の配点は表に示しています。時間内に一通り解き、残り時間で見直しましょう。",
      });
    },
  };

  const tools = [kanji, passage, sentence, verbs, timeline, world, climate, lens, seismic, journey, mistakes, blueprint];
  if (node) module.exports = tools;
  else window.manabi.lessons = tools;
})();
