(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { area, num, input, select, value, rows, table, round } = node ? require("./common.js") : window.manabi.common;
  const tools = [];
  const int = (x, label, lo, hi) => value(x, label, lo, hi, true);
  function fields(s) {
    const line = s.normalize("NFKC").trim();
    if (/^,|,\s*,|,$/.test(line)) throw new Error("カンマで区切った項目に空欄があります。");
    return line.split(/[,\s]+/);
  }
  const word = n => n << 16 >> 16;
  const bits = n => (n & 65535).toString(2).padStart(16, "0");
  const ops = {
    ADD: (a, b) => a + b, SUB: (a, b) => a - b, MUL: (a, b) => a * b, MOV: (_, b) => b,
    AND: (a, b) => a & b, OR: (a, b) => a | b, XOR: (a, b) => a ^ b,
    SHL: (a, b) => a << b, SHR: (a, b) => a >> b,
  };
  const jumps = { JMP: () => true, JZ: c => c === 0, JNZ: c => c !== 0, JN: c => c < 0, JP: c => c > 0 };
  const reg = s => /^R[0-7]$/.test(s);
  const index = s => Number(s[1]);

  // 教材専用の命令セット。ラベルは全行を走査してから解決し、未通過の分岐先も先に検査する。
  function assemble(text) {
    const labels = new Map(), program = [];
    for (const [i, row] of rows(text, "命令", 160).entries()) {
      const source = row.split(";")[0].trim().normalize("NFKC").toUpperCase();
      const label = source.match(/^([A-Z][A-Z0-9_]{0,23})\s*:/);
      if (label) {
        if (labels.has(label[1])) throw new Error("ラベルが重複しています　" + label[1]);
        labels.set(label[1], program.length);
      }
      const body = source.slice(label?.[0].length ?? 0).trim();
      if (!body) continue;
      if (body.length > 90) throw new Error("1命令は90文字以内です。");
      program.push({ source: body, line: i + 1 });
    }
    if (!program.length) throw new Error("命令がありません。");
    for (const item of program) {
      const [op, x, y, ...rest] = fields(item.source);
      const err = () => { throw new Error("命令の" + item.line + "行目　命令名、引数、分岐先を確認してください。"); };
      if (!op || rest.length) err();
      item.op = op;
      if (Object.hasOwn(jumps, op)) {
        if (y || !labels.has(x) || labels.get(x) >= program.length) err();
        item.target = labels.get(x);
      } else if (op === "HALT") {
        if (x) err();
      } else {
        if (!reg(x)) err();
        item.a = index(x);
        if (op === "OUT") {
          if (y) err();
        } else {
          if (!Object.hasOwn(ops, op) && !["LOAD", "STORE", "CMP"].includes(op)) err();
          if (reg(y)) item.b = index(y);
          else item.literal = int(y, item.line + "行目の定数", -32768, 32767);
        }
      }
    }
    return program;
  }
  function simulate(v) {
    const limit = int(v.cycles || "500", "実行上限", 1, 3000);
    const program = assemble(v.program);
    const initial = Array(64).fill(0), written = new Set();
    for (const line of v.memory?.trim() ? rows(v.memory, "メモリ", 64) : []) {
      const [address, ...data] = fields(line);
      const at = int(address, "アドレス", 0, 63);
      if (!data.length || at + data.length > 64) throw new Error("初期値をアドレス0〜63の範囲で指定します。");
      data.forEach((x, i) => {
        if (written.has(at + i)) throw new Error("メモリの初期値が重複しています。");
        initial[at + i] = int(x, "初期値", -32768, 32767);
        written.add(at + i);
      });
    }
    const memory = [...initial], registers = Array(8).fill(0);
    let pc = 0, cmp = 0, status = "実行上限", overflow = 0;
    const trace = [], output = [];
    while (trace.length < limit) {
      const current = pc;
      const { op, a, b, literal, line, source, target } = program[pc++];
      const arg = b == null ? literal : registers[b];
      let event, address, write;
      if (Object.hasOwn(ops, op)) {
        if ((op === "SHL" || op === "SHR") && (arg < 0 || arg > 15)) throw new Error(line + "行目　シフト量は0〜15です。");
        const raw = ops[op](registers[a], arg);
        registers[a] = word(raw);
        event = "R" + a + " ← " + registers[a];
        if (raw !== registers[a]) { overflow++; event += "（桁あふれ）"; }
      } else if (Object.hasOwn(jumps, op)) {
        const yes = jumps[op](cmp);
        if (yes) pc = target;
        event = yes ? "分岐 → " + pc : "分岐なし";
      } else if (op === "CMP") {
        cmp = Math.sign(registers[a] - arg);
        event = "比較 " + ["＜", "＝", "＞"][cmp + 1];
      } else if (op === "OUT") {
        output.push(registers[a]); event = "出力 " + registers[a];
      } else if (op === "HALT") {
        event = status = "停止";
      } else {
        address = int(arg, line + "行目のアドレス", 0, 63);
        if (op === "STORE") {
          memory[address] = write = registers[a];
          event = "[" + address + "] ← " + write;
        } else {
          registers[a] = memory[address];
          event = "R" + a + " ← [" + address + "]";
        }
      }
      trace.push({ current, pc, cmp, event, source, line, registers: [...registers], address, write });
      if (op === "HALT") break;
      if (pc === program.length) { status = "終端到達"; break; }
    }
    return {
      title: "16ビット仮想CPUの実行記録",
      metrics: [["終了理由", status], ["実行命令数", trace.length], ["桁あふれ", overflow]],
      text: "OUT　" + (output.join("　") || "出力なし"), exhibit: { trace, initial, program },
      tables: [table("命令の実行後", ["回", "行", "PC", "命令", "操作", ...registers.map((_, i) => "R" + i)],
        trace.map((s, i) => [i + 1, s.line, s.current, s.source, s.event, ...s.registers])),
        table("最終メモリ", ["番地", "初期値", "最終値", "16ビット"], memory.map((n, i) => [i, initial[i], n, bits(n)]))],
      note: "独自の学習用命令です。PCは0始まり。レジスタは符号付き16ビットで上位の桁を切り捨てます。比較フラグはCMPだけが更新し、初期状態は等号です。SHRは算術右シフトです。実行上限で止まる場合は分岐条件を見直してください。",
    };
  }
  tools.push({
    id: "chip-step", title: "16ビット仮想CPUと命令トレース", action: "組み立てて実行",
    description: "短いプログラムを書き、レジスタ・ビット列・メモリが命令ごとにどう変化するかを前後にたどります。",
    keywords: "アセンブリ アーキテクチャ 命令セット 計算機工学",
    fields: [area("program", "命令（1行に1命令）", "R0〜R7。MOV ADD SUB MUL AND OR XOR SHL SHR CMP LOAD STORE はレジスタと定数またはレジスタを指定。JMP JZ JNZ JN JP はラベルへ分岐。OUT R0 で出力、HALT で終了。", { rows: 11, maxLength: 15000 }),
      area("memory", "初期メモリ", "開始番地（0〜63）に続けて値を並べます。例　0,10,20,30　未指定は0です。", { optional: true, rows: 2 })],
    advanced: [num("cycles", "実行命令数の上限", 1, 3000, { initial: "500", step: 1 })],
    example: { program: "MOV R0 0\nMOV R1 0\nloop: LOAD R2 R1\nADD R0 R2\nADD R1 1\nCMP R1 5\nJN loop\nSTORE R0 8\nOUT R0\nHALT", memory: "0,9,15,-4,11,2", cycles: "500" },
    run: simulate,
  });

  const policies = ["到着順", "最短残り時間", "ラウンドロビン", "最高応答比"];
  function executeQueue(input, mode, quantum, switchTime) {
    const pending = input.map(p => ({ ...p, left: p.burst })).sort((a, b) => a.arrival - b.arrival || a.order - b.order);
    const ready = [], timeline = [];
    let clock = 0, pointer = 0, previous = null, switches = 0;
    function arrive() {
      while (pointer < pending.length && pending[pointer].arrival <= clock) ready.push(pending[pointer++]);
    }
    function slice(kind, task, duration) {
      if (!duration) return;
      const last = timeline.at(-1);
      if (last && kind === "run" && last.task === task && last.kind === kind && mode !== 2) last.end += duration;
      else timeline.push({ kind, task, start: clock, end: clock + duration });
      clock += duration;
    }
    function choose() {
      if (mode === 0 || mode === 2) return ready[0];
      return ready.reduce((a, b) => {
        const gap = mode === 1 ? a.left - b.left :
          (clock - b.arrival) * a.burst - (clock - a.arrival) * b.burst;
        return gap ? (gap < 0 ? a : b) : a.arrival < b.arrival || (a.arrival === b.arrival && a.order < b.order) ? a : b;
      });
    }
    while (pointer < pending.length || ready.length) {
      arrive();
      if (!ready.length) {
        slice("idle", null, pending[pointer].arrival - clock);
        previous = null;
        arrive();
      }
      let task = choose();
      if (previous && previous !== task) {
        switches++;
        slice("switch", null, switchTime);
        arrive();
        task = choose();
      }
      ready.splice(ready.indexOf(task), 1);
      task.first ??= clock;
      const cap = mode === 1 && pointer < pending.length ? pending[pointer].arrival - clock : mode === 2 ? quantum : task.left;
      const run = Math.min(task.left, cap);
      slice("run", task.id, run);
      task.left -= run;
      arrive();
      if (task.left) ready.push(task);
      else task.end = clock;
      previous = task;
      if (timeline.length > 5000) throw new Error("切替が多すぎます。時間片を大きくするか処理時間を短くしてください。");
    }
    const tasks = pending.sort((a, b) => a.order - b.order).map(p => ({
      ...p, wait: p.end - p.arrival - p.burst, response: p.first - p.arrival, turn: p.end - p.arrival,
    }));
    const avg = k => round(tasks.reduce((s, p) => s + p[k], 0) / tasks.length, 3);
    const useful = tasks.reduce((s, p) => s + p.burst, 0);
    return { name: policies[mode], timeline, tasks, switches, finish: clock,
      summary: [policies[mode], avg("wait"), avg("response"), avg("turn"), Math.max(...tasks.map(p => p.wait)), switches, clock, round(100 * useful / clock)] };
  }
  const segmentName = s => s.kind === "idle" ? "待機" : s.kind === "switch" ? "切替" : s.task;
  function dispatch(v) {
    const quantum = int(v.quantum || "2", "時間片", 1, 1000);
    const latency = int(v.switchTime || "0", "切替時間", 0, 1000);
    const ids = new Set();
    const tasks = rows(v.jobs, "プロセス", 50).map((line, i) => {
      const [id, a, b, ...extra] = line.split(/[,\t，]/).map(s => s.trim());
      if (!/^[a-zA-Z][\w-]{0,11}$/.test(id) || ids.has(id) || extra.length) throw new Error("プロセスIDは英字から始まる半角英数字など12文字以内で重複なく指定します。");
      ids.add(id);
      return { id, order: i, arrival: int(a, id + "の到着時刻", 0, 100000), burst: int(b, id + "の処理時間", 1, 10000) };
    });
    const results = policies.map((_, i) => executeQueue(tasks, i, quantum, latency));
    const best = results.reduce((a, b) => a.summary[1] <= b.summary[1] ? a : b);
    return {
      title: "単一CPUのスケジューリング比較",
      metrics: [["プロセス数", tasks.length], ["平均待ち時間が最短", best.name], ["平均待ち時間", best.summary[1]]],
      exhibit: { results },
      tables: [
        table("方式別の性能", ["方式", "平均待ち", "平均初動", "平均所要", "最大待ち", "切替回数", "終了時刻", "実処理率%"], results.map(r => r.summary)),
        table("プロセス別", ["方式", "ID", "初回実行", "終了", "待ち", "初動", "所要"], results.flatMap(r => r.tasks.map(p => [r.name, p.id, p.first, p.end, p.wait, p.response, p.turn]))),
        table("各実行区間", ["方式", "状態", "開始", "終了", "長さ"], results.flatMap(r => r.timeline.map(s => [r.name, segmentName(s), s.start, s.end, s.end - s.start]))),
      ],
      note: "入出力待ちのない単一CPUです。同順位は到着順・入力順。同時到着は時間片を使ったプロセスより先に待ち行列へ加えます。別プロセスへの交代時だけ切替時間を使い、その間の到着も反映します。実処理率は時刻0から終了までが分母です。",
    };
  }
  tools.push({
    id: "os-dispatch", title: "OSのプロセス実行順と待ち時間", action: "4方式の実行順を比較",
    description: "到着順・最短残り時間・ラウンドロビン・最高応答比の実行区間と、切替の負担や応答の遅れを比較します。",
    keywords: "コンテキストスイッチ オペレーティングシステム FCFS SRTF HRRN RR",
    fields: [area("jobs", "プロセスID、到着時刻、処理時間", "カンマまたはタブ区切り、50行まで。共通の時間単位で整数を使います。例　P1,0,10", { rows: 6 }),
      num("quantum", "ラウンドロビンの時間片", 1, 1000, { step: 1 })],
    advanced: [num("switchTime", "交代1回あたりの切替時間", 0, 1000, { initial: "0", step: 1 })],
    example: { jobs: "A,0,10\nB,1,4\nC,3,2\nD,4,5\nE,13,3", quantum: "3", switchTime: "1" },
    run: dispatch,
  });

  // 各区間の構文木は展開せず、根ごとに分割点と左右の個数だけを保存する。
  function parseSentence(v) {
    const words = v.sentence.trim().split(/\s+/);
    if (!v.sentence.trim() || words.length > 26 || words.some(s => s.length > 18)) throw new Error("入力は空白区切りで1〜26語、各18文字以内です。");
    const names = new Set(), rules = new Set(), binary = [], lexical = [];
    const symbol = x => /^[A-Z][A-Za-z0-9_]{0,6}$/.test(x);
    rows(v.grammar, "生成規則", 80).forEach((raw, i) => {
      const match = raw.match(/^([A-Z][A-Za-z0-9_]{0,6})\s*(?:->|→)\s*(?:"([^\s"]{1,18})"|([A-Z][A-Za-z0-9_]{0,6})\s+([A-Z][A-Za-z0-9_]{0,6}))$/);
      if (!match) throw new Error((i + 1) + "行目　S -> A B または A -> \"単語\" の形で指定します。");
      const [, head, token, left, right] = match;
      const key = [head, token, left, right].join(" ");
      if (rules.has(key)) throw new Error("生成規則が重複しています。");
      rules.add(key);
      names.add(head);
      if (token) lexical.push({ head, token });
      else binary.push({ head, left, right });
    });
    if (binary.some(r => !names.has(r.left) || !names.has(r.right))) throw new Error("生成規則のない非終端記号があります。");
    const root = v.root?.trim() || "S";
    if (!symbol(root) || !names.has(root)) throw new Error("開始記号の生成規則がありません。");
    const n = words.length, indexOf = (i, length) => (length - 1) * (2 * n - length + 2) / 2 + i;
    const cells = [];
    let entries = 0;
    for (let length = 1; length <= n; length++) {
      for (let i = 0; i + length <= n; i++) {
        const trees = new Map();
        function push(head, count, option) {
          if (++entries > 50000) throw new Error("分岐が多すぎます。規則か入力を短くしてください。");
          if (!trees.has(head)) trees.set(head, { head, count: 0n, parts: [] });
          const node = trees.get(head);
          node.count += count;
          if (option) node.parts.push({ ...option, count: String(count) });
        }
        if (length === 1) {
          for (const r of lexical) if (r.token === words[i]) push(r.head, 1n);
        } else {
          for (let k = 1; k < length; k++) {
            const a = indexOf(i, k), b = indexOf(i + k, length - k);
            for (const r of binary) {
              const l = cells[a].trees.get(r.left), h = cells[b].trees.get(r.right);
              if (l && h) push(r.head, l.count * h.count, { a, b, left: r.left, right: r.right });
            }
          }
        }
        cells.push({ i, length, trees });
      }
    }
    const count = cells.at(-1).trees.get(root)?.count ?? 0n;
    const packed = cells.map(c => ({ ...c, trees: [...c.trees.values()].map(t => ({ ...t, count: String(t.count) })) }));
    const unknown = words.filter((s, i) => !cells[i].trees.size);
    return {
      title: count ? count === 1n ? "構文木が1つあります" : "複数の解釈があります" : "開始記号から導出できません",
      metrics: [["語数", n], ["開始記号", root], ["構文木の数", String(count)]],
      text: unknown.length ? "辞書にない語　" + [...new Set(unknown)].join("、") : "各マスは連続する語の範囲です。部分的な導出も調べられます。",
      exhibit: { root, words, cells: packed },
      tables: [table("CYK表の導出候補", ["開始", "終了", "区間", "非終端記号と木の数"], packed.map(c =>
        [c.i + 1, c.i + c.length, words.slice(c.i, c.i + c.length).join(" "), c.trees.map(t => t.head + " × " + t.count).join("、") || "―"]))],
      note: "チョムスキー標準形を使います。空語、単一の非終端記号への書き換えは扱いません。構文木の数は同じ区間の左右の候補数の積を合計して求めます。",
    };
  }
  function extractTree({ cells, words }, index, name, ordinal) {
    const cell = cells[index];
    const node = cell?.trees.find(x => x.head === name);
    let rank = BigInt(ordinal) - 1n;
    if (!node || rank < 0n || rank >= BigInt(node.count)) throw new Error("木の番号を確認してください。");
    const base = { name, from: cell.i, length: cell.length, index };
    if (cell.length === 1) return { ...base, token: words[cell.i] };
    for (const part of node.parts) {
      if (rank < BigInt(part.count)) {
        const r = BigInt(cells[part.b].trees.find(t => t.head === part.right).count);
        return { ...base, children: [
          extractTree({ cells, words }, part.a, part.left, rank / r + 1n),
          extractTree({ cells, words }, part.b, part.right, rank % r + 1n),
        ] };
      }
      rank -= BigInt(part.count);
    }
    throw new Error("構文木を復元できません。");
  }
  tools.push({
    id: "parse-forest", title: "文法の曖昧性と構文木の探索", action: "構文表と木を作る",
    description: "自分で書いた文法から可能な構文木の数を求め、文の一部や別の解釈を選んで枝分かれを追えます。",
    keywords: "CYK構文解析 オートマトン コンパイラ 情報科学 文脈自由文法 日本語 係り受け",
    fields: [area("grammar", "生成規則", "1行に1規則、80行まで。左辺は大文字で始まる英数字・下線7文字以内。右辺は記号2個または二重引用符で囲んだ単語1個。", { rows: 8 }),
      area("sentence", "解析したい語の列", "空白で区切った26語まで。大文字・小文字を区別します。", { rows: 2 })],
    advanced: [input("root", "開始記号", { initial: "S" })],
    example: { grammar: 'S -> N VP\nVP -> V N\nVP -> VP PP\nN -> N PP\nPP -> P N\nN -> "I"\nV -> "saw"\nN -> "someone"\nP -> "with"\nN -> "binoculars"', sentence: "I saw someone with binoculars", root: "S" },
    run: parseSentence,
  });

  const cap = x => Math.max(0, Math.min(255, x));
  function loadRaster(raw) {
    if (raw) {
      const [w, h, encoded, ...rest] = raw.split(":");
      const width = int(w, "画像幅", 1, 320), height = int(h, "画像高", 1, 320);
      if (rest.length || encoded?.length !== width * height * 4 || /[^0-9A-Za-z+/]/.test(encoded)) throw new Error("保存画像の形式が違います。再選択してください。");
      return { width, height, rgb: Uint8Array.from(atob(encoded), c => c.charCodeAt(0)) };
    }
    // サンプルは色勾配と輪郭の再現性を同時に確認できる合成テストパターン。
    const width = 280, height = 180;
    const rgb = new Uint8ClampedArray(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const light = Math.exp(-(((x - 190) ** 2 + (y - 66) ** 2) / 4500));
      let color = [46 + 1.55 * y + 130 * light, 104 + 0.55 * y + 60 * light, 155 + .35 * y - 32 * light];
      if (Math.hypot(x - 190, y - 66) < 28) color = [255, 247 - .55 * y, 156];
      if (y > 106 - 17 * Math.sin(x / 34) - 9 * Math.cos(x / 12)) color = [99 + x / 4, 127 + x / 6, 147];
      if (y > 120 - 15 * Math.cos(x / 33) - 8 * Math.sin(x / 18)) color = [30 + y / 6, 82 + x / 7, 111 + x / 9];
      if (y > 136) {
        const ripple = Math.sin(y * 3) * 15 + Math.sin(x * .16 + y * 1.7) * 7;
        color = [46 + light * 273 + ripple, 110 + light * 180 + ripple, 159 + ripple];
      }
      if (y > 170 - 9 * Math.cos(x / 25) || (y > 150 - 20 * Math.cos(x / 34) && x < 66)) color = [19, 58, 71];
      rgb.set(color, (width * y + x) * 3);
    }
    return { width, height, rgb };
  }
  // 持ち込む画像は最大320×320。5ビットずつの色ヒストグラムから、代表色は元の8ビット値の加重平均で求める。
  function medianCut(rgb, count) {
    const hist = new Map();
    for (let i = 0; i < rgb.length; i += 3) {
      const key = ((rgb[i] >> 3) << 10) | ((rgb[i + 1] >> 3) << 5) | (rgb[i + 2] >> 3);
      if (!hist.has(key)) hist.set(key, { sums: [0, 0, 0], n: 0 });
      const bin = hist.get(key);
      bin.n++;
      for (let c = 0; c < 3; c++) bin.sums[c] += rgb[i + c];
    }
    function box(bins) {
      const total = bins.reduce((s, b) => s + b.n, 0);
      const center = [0, 1, 2].map(c => bins.reduce((s, b) => s + b.sums[c], 0) / total);
      const scatter = center.map((mu, c) => bins.reduce((s, b) => s + (b.sums[c] / b.n - mu) ** 2 * b.n, 0));
      const score = Math.max(...scatter);
      return { bins, center, total, score, axis: scatter.indexOf(score) };
    }
    const boxes = [box([...hist.values()])];
    while (boxes.length < count) {
      boxes.sort((a, b) => b.score - a.score);
      const { bins, total, axis } = boxes[0];
      if (bins.length < 2) break;
      bins.sort((a, b) => a.sums[axis] / a.n - b.sums[axis] / b.n);
      let sum = 0, i = 0;
      while (sum < total / 2 && i < bins.length - 1) sum += bins[i++].n;
      boxes.splice(0, 1, box(bins.slice(0, i)), box(bins.slice(i)));
    }
    return boxes.map(b => b.center.map(Math.round));
  }
  function quantize({ width, height, rgb }, colors, diffuse) {
    const work = Float64Array.from(rgb), indices = new Uint8Array(width * height);
    const usage = colors.map(() => 0);
    let squared = 0;
    for (let y = 0; y < height; y++) {
      const dir = y % 2 ? -1 : 1;
      for (let x = dir === 1 ? 0 : width - 1; x >= 0 && x < width; x += dir) {
        const at = y * width + x, offset = at * 3;
        const r = cap(work[offset]), g = cap(work[offset + 1]), b = cap(work[offset + 2]);
        let best = 0, min = Infinity;
        for (let k = 0; k < colors.length; k++) {
          const color = colors[k];
          const d = (r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2;
          if (d < min) { best = k; min = d; }
        }
        indices[at] = best;
        usage[best]++;
        for (let c = 0; c < 3; c++) {
          const index = offset + c;
          squared += (rgb[index] - colors[best][c]) ** 2;
          if (!diffuse) continue;
          const err = (cap(work[index]) - colors[best][c]) / 16;
          const down = index + width * 3;
          if (x + dir >= 0 && x + dir < width) work[index + dir * 3] += err * 7;
          if (y + 1 === height) continue;
          if (x - dir >= 0 && x - dir < width) work[down - dir * 3] += err * 3;
          work[down] += err * 5;
          if (x + dir >= 0 && x + dir < width) work[down + dir * 3] += err;
        }
      }
    }
    const mse = squared / rgb.length;
    return { indices, usage, mse: round(mse, 4), psnr: mse ? round(10 * Math.log10(255 ** 2 / mse), 3) : "完全一致" };
  }
  const hex = rgb => "#" + rgb.map(n => n.toString(16).padStart(2, "0")).join("").toUpperCase();
  function reduceColors(v) {
    const source = loadRaster(v.picture?.trim());
    const count = int(v.colors, "色数", 2, 64);
    const method = v.method || "auto";
    if (!["auto", "fixed"].includes(method)) throw new Error("パレットの作り方を選択してください。");
    let colors;
    if (method === "fixed") {
      const codes = fields(v.swatches?.trim() || "");
      if (codes.length !== count || codes.some(code => !/^#[0-9a-f]{6}$/i.test(code)) ||
          new Set(codes.map(c => c.toLowerCase())).size !== count) throw new Error("指定色を重複なしで" + count + "個、#RRGGBB 形式で入力します。");
      colors = codes.map(c => c.slice(1).match(/../g).map(x => parseInt(x, 16)));
    } else colors = medianCut(source.rgb, count);
    const variants = [false, true].map(flag => quantize(source, colors, flag));
    const { width, height } = source, codes = colors.map(hex);
    return {
      title: "減色と誤差拡散の比較",
      metrics: [["画素数", width + " × " + height], ["代表色", colors.length], ["色番号の最少ビット数", Math.ceil(Math.log2(colors.length))]],
      exhibit: { source, variants, colors, codes },
      tables: [table("画素ごとの比較", ["方法", "平均二乗誤差", "PSNR（dB）", "使用色数"], variants.map((x, i) => [i ? "誤差拡散" : "最近色", x.mse, x.psnr, x.usage.filter(Boolean).length])),
        table("カラーパレット", ["色番号", "HEX", "赤", "緑", "青", "最近色の画素数", "拡散後の画素数"], colors.map((p, i) => [i, codes[i], ...p, ...variants.map(x => x.usage[i])]))],
      note: "自動設定ではRGB各5ビットで集計し、ばらつきの大きな軸の加重中央値で分割します。Floyd–Steinberg法は行ごとに方向を反転します。画像の見やすさと画素誤差は一致しないことがあります。PNGの容量は色番号の理論値とは異なります。",
    };
  }
  tools.push({
    id: "pixel-palette", title: "画像の減色と誤差拡散の実験", action: "パレットと比較画像を作る",
    description: "写真の代表色を抽出し、色を減らしたときに生じる階調の段差をディザ処理の有無で比べます。",
    keywords: "画像工学 量子化 Median Cut PNG ピクセルアート PSNR ディザ",
    fields: [area("picture", "実験用画像", "JPEG・PNGを白背景で長辺320px以内に縮小します。元ファイル名は保存しません。縮小画像は作業保存の対象です。未選択時は見本を使います。", { optional: true, maxLength: 410000, raster: true }),
      num("colors", "使う色の上限", 2, 64, { step: 1 })],
    advanced: [select("method", "代表色の選び方", [["auto", "画像から抽出"], ["fixed", "指定した色を使う"]]),
      area("swatches", "指定色（#RRGGBB）", "指定色モードでは上限と同じ個数の色を空白区切りで入力。例　#000000 #FFFFFF", { rows: 3 })],
    example: { picture: "", colors: "8", method: "auto", swatches: "#142F42 #236279 #327DA2 #75A8C2 #C3927E #F3A365 #FFD890 #FFF6CC" },
    run: reduceColors,
  });
  const api = { bits, extractTree, segmentName };
  if (node) { module.exports = tools; module.exports.engine = api; }
  else { window.manabi.computing = tools; window.manabi.csEngine = api; }
})();
