"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const computing = require("../tools/computing.js");
const { bits, extractTree, segmentName } = computing.engine;

const cpu = computing.find(t => t.id === "chip-step");
const os = computing.find(t => t.id === "os-dispatch");
const cyk = computing.find(t => t.id === "parse-forest");
const palette = computing.find(t => t.id === "pixel-palette");
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sum = xs => xs.reduce((s, x) => s + x, 0);
const execute = (program, memory = "", cycles = "500") => cpu.run({ program, memory, cycles });
const schedule = (jobs, quantum = 2, latency = 0) => os.run({ jobs, quantum: String(quantum), switchTime: String(latency) }).exhibit.results;
const parse = (grammar, sentence, root = "S") => cyk.run({ grammar, sentence, root });
const repeated = n => Array(n).fill("a").join(" ");
const grammar = 'S -> S S\nS -> "a"';

test("仮想CPUは符号付き16ビットの両端で折り返し、履歴の各時点を保持する", () => {
  const r = execute("MOV R0 32767\nADD R0 1\nSTORE R0 63\nSUB R0 1\nMUL R0 2\nOUT R0\nHALT");
  assert.deepEqual(r.metrics.map(m => m[1]), ["停止", 7, 3]);
  assert.deepEqual(r.exhibit.trace.map(s => s.registers[0]), [32767, -32768, -32768, 32767, -2, -2, -2]);
  assert.deepEqual(r.tables[1].rows[63], [63, 0, -32768, "1000000000000000"]);
  assert.equal(r.text, "OUT　-2");
  assert.equal(bits(-1), "1111111111111111");
  assert.equal(bits(32767), "0111111111111111");
  assert.equal(bits(0), "0000000000000000");
});

test("負数の算術右シフト、左シフト、論理演算、レジスタ間の演算", () => {
  const r = execute("MOV R7,-3\nMOV R1,1\nSHR R7 R1\nAND R7 255\nXOR R7 15\nOR R7 8\nMOV R0 R7\nSHL R1 15\nSHR R1 15");
  assert.deepEqual(r.exhibit.trace.at(-1).registers, [249, -1, 0, 0, 0, 0, 0, 249]);
  assert.equal(r.exhibit.trace[2].registers[7], -2);
  assert.equal(r.metrics[2][1], 1);
  assert.equal(r.metrics[0][1], "終端到達");
});

test("加減乗算の境界値をBigIntの16ビット符号付き表現と照合", () => {
  const values = [-32768n, -1n, 0n, 1n, 32767n];
  for (const a of values) for (const b of values) {
    const code = ["ADD", "SUB", "MUL"].flatMap(op => ["MOV R2 " + a, op + " R2 " + b]);
    const r = execute(code.join("\n"));
    const expected = [a + b, a - b, a * b];
    const registers = r.exhibit.trace.filter((_, i) => i % 2).map(row => row.registers[2]);
    assert.deepEqual(registers, expected.map(x => Number(BigInt.asIntN(16, x))));
    assert.equal(r.metrics[2][1], expected.filter(x => x > 32767n || x < -32768n).length);
  }
});

test("ラベル・コメント・間接アドレスを使い、初期値と書き込み後の値を分ける", () => {
  const r = execute("; 先頭行\nstart:\nmov r0,62\nload r2,r0\nadd r0 1\nload r3 r0\nadd r2 r3\nstore r2 r0 ; 合計\nHALT", "62,11,-11");
  assert.equal(r.exhibit.trace[0].line, 3);
  assert.equal(r.exhibit.trace[0].current, 0);
  assert.deepEqual(r.exhibit.initial.slice(-2), [11, -11]);
  const store = r.exhibit.trace.at(-2);
  assert.equal(store.address, 63);
  assert.equal(store.write, 0);
  assert.deepEqual(r.tables[1].rows[63].slice(0, 3), [63, -11, 0]);
  const sample = cpu.run(cpu.example);
  assert.equal(sample.text, "OUT　33");
  assert.equal(sample.tables[1].rows[8][2], 33);
});

test("比較フラグは差の桁あふれに影響されず、CMP以外では変化しない", () => {
  const program = [
    "JZ init", "HALT", "init: MOV R1 -32768", "CMP R1 32767", "ADD R0 5", "JN less", "HALT",
    "less: CMP R0 -32768", "JP more", "HALT", "more: JNZ same", "HALT",
    "same: CMP R0 5", "JNZ end", "JN end", "JP end", "JMP done", "end: HALT", "done: OUT R0",
  ];
  const r = execute(program.join("\n"));
  assert.equal(r.text, "OUT　5");
  assert.deepEqual(r.exhibit.trace.map(s => s.current), [0, 2, 3, 4, 5, 7, 8, 10, 12, 13, 14, 15, 16, 18]);
  assert.deepEqual(r.exhibit.trace.slice(2, 6).map(s => s.cmp), [-1, -1, -1, 1]);
});

test("ループは実行上限で停止し、上限ちょうどのHALTと終端を区別する", () => {
  const loop = execute("a: ADD R0 1\nJMP a", "", "3000");
  assert.deepEqual(loop.metrics.map(m => m[1]), ["実行上限", 3000, 0]);
  assert.equal(loop.exhibit.trace.at(-1).registers[0], 1500);
  assert.equal(execute("HALT", "", "1").metrics[0][1], "停止");
  assert.equal(execute("OUT R2", "", "1").metrics[0][1], "終端到達");
});

test("命令と初期メモリの無効な入力、未実行でも存在しない分岐先を拒否", () => {
  for (const program of ["", "; comment", "BAD R0 4", "MOV R8 4", "MOV R0", "MOV R0,,1", "HALT R1",
    "ADD R0 32768", "SUB R0 -32769", "LOAD R0 64", "STORE R7 -1", "MOV R1 64\nLOAD R0 R1",
    "SHL R2 16", "MOV R0 -1\nSHR R1 R0", "HALT\nJMP absent", "JMP end\nend:", "A: HALT\na: HALT",
    Array(161).fill("HALT").join("\n")]) assert.throws(() => execute(program), program);
  for (const memory of ["-1,0", "64,0", "63,2,3", "2", "0,-32769", "0,32768", "5,1,2\n6,3"]) {
    assert.throws(() => execute("HALT", memory), memory);
  }
  for (const limit of ["0", "1.2", "3001"]) assert.throws(() => execute("HALT", "", limit));
});

test("4方式の既知の順序。時間片の終端に到着したプロセスは再投入より先に並ぶ", () => {
  const [fcfs, srtf, rr, hrrn] = schedule("A,0,6\nB,2,4\nC,3,1");
  const order = r => r.timeline.map(segmentName).join("");
  assert.equal(order(fcfs), "ABC");
  assert.equal(order(srtf), "ACAB");
  assert.equal(order(rr), "ABACBA");
  assert.equal(order(hrrn), "ACB");
  assert.deepEqual(fcfs.tasks.map(p => p.wait), [0, 4, 7]);
  assert.deepEqual(hrrn.tasks.map(p => p.wait), [0, 5, 3]);
  assert.deepEqual(rr.tasks.map(p => p.first), [0, 2, 6]);
  assert.deepEqual(srtf.tasks.map(p => p.end), [7, 11, 4]);
});

test("初期待機・途中の空き時間・切替中の到着を区別し、同一タスクの連続処理では切替なし", () => {
  const results = schedule("A,2,1\nB,2,5\nC,4,2\nD,20,3", 2, 2);
  const s = results[1];
  assert.deepEqual(s.timeline.map(row => [segmentName(row), row.start, row.end]), [
    ["待機", 0, 2], ["A", 2, 3], ["切替", 3, 5], ["C", 5, 7], ["切替", 7, 9],
    ["B", 9, 14], ["待機", 14, 20], ["D", 20, 23],
  ]);
  assert.equal(s.switches, 2);
  assert.equal(s.summary.at(-1), 47.83);
  const rr = schedule("P1,0,7", 2, 500)[2];
  assert.equal(rr.finish, 7);
  assert.equal(rr.switches, 0);
  assert.deepEqual(rr.timeline.map(s => s.end), [2, 4, 6, 7]);
});

test("最高応答比は待ち時間を使い、切替時間中の優先順位の変化も反映する", () => {
  const jobs = "A,0,10\nB,2,8\nC,9,1";
  // 時刻10ではBとCがともに応答比2。時刻13ではCの方が高い。
  const direct = schedule(jobs)[3], delayed = schedule(jobs, 2, 3)[3];
  assert.deepEqual(direct.timeline.map(segmentName), ["A", "B", "C"]);
  assert.deepEqual(delayed.timeline.map(segmentName), ["A", "切替", "C", "切替", "B"]);
  assert.deepEqual(delayed.tasks.map(t => t.first), [0, 17, 13]);
});

// 本体は到着イベントごとに進む。検算では毎時刻に全件を走査し、残り時間で選び直す。
function tickSrtf(jobs, delay) {
  const tasks = jobs.map(([id, at, burst], i) => ({ id, at, i, left: burst }));
  let time = 0, last = null, switches = 0;
  const select = () => tasks.filter(t => t.left && t.at <= time).sort((a, b) => a.left - b.left || a.at - b.at || a.i - b.i)[0];
  while (tasks.some(t => t.left)) {
    let current = select();
    if (!current) {
      time++;
      last = null;
      continue;
    }
    if (last && current !== last) {
      switches++;
      time += delay;
      current = select();
    }
    current.first ??= time;
    current.left--;
    if (!current.left) current.end = time + 1;
    last = current;
    time++;
  }
  return { switches, tasks };
}

test("SRTFを時刻単位の独立実装と120問照合し、全方式で処理時間を検算", () => {
  let state = 314159;
  const rand = n => (state = state * 16807 % 2147483647) % n;
  for (let k = 0; k < 120; k++) {
    const jobs = seq(1 + rand(8), i => ["P" + i, rand(18), 1 + rand(10)]);
    const latency = rand(4), q = 1 + rand(5);
    const results = schedule(jobs.join("\n"), q, latency);
    const ref = tickSrtf(jobs, latency);
    const times = tasks => tasks.map(t => [t.id, t.first, t.end]);
    assert.deepEqual(times(results[1].tasks), times(ref.tasks));
    assert.equal(results[1].switches, ref.switches);
    for (const r of results) {
      assert.equal(r.finish, r.timeline.at(-1).end);
      assert.ok(r.timeline.every((s, i) => s.start === (i ? r.timeline[i - 1].end : 0) && s.end > s.start));
      const spans = task => r.timeline.filter(s => s.task === task).map(s => s.end - s.start);
      for (const t of r.tasks) {
        assert.equal(sum(spans(t.id)), t.burst);
        assert.equal(t.wait, t.turn - t.burst);
        assert.equal(t.response, t.first - t.arrival);
        assert.ok(t.wait >= t.response && t.response >= 0);
      }
      assert.equal(sum(r.timeline.filter(s => s.kind === "switch").map(s => s.end - s.start)), latency * r.switches);
    }
  }
});

test("プロセスの識別子・時間・件数・区間上限を検証", () => {
  for (const jobs of ["", "1,0,1", "A,1,0", "A,-1,1", "A,1,1\nA,2,1", "A,0,5,4", "A,0,1.5",
    seq(51, i => "A" + i + ",0,1").join("\n")]) assert.throws(() => schedule(jobs), jobs);
  assert.throws(() => schedule("P,0,2", 0));
  assert.throws(() => schedule("P,0,2", 1, -1));
  assert.throws(() => schedule("P,0,5001", 1), /切替が多すぎ/);
});

function leaves(node) {
  if (node.length === 1) return [node.token];
  const [a, b] = node.children;
  assert.equal(a.from, node.from);
  assert.equal(b.from, a.from + a.length);
  assert.equal(a.length + b.length, node.length);
  return [...leaves(a), ...leaves(b)];
}
function shape(tree) {
  return tree.children ? "(" + tree.children.map(shape).join("") + ")" : tree.token;
}

test("前置詞句の係り先が異なる2本の構文木と部分木を復元", () => {
  const r = cyk.run(cyk.example), d = r.exhibit, last = d.cells.length - 1;
  assert.equal(r.metrics[2][1], "2");
  const trees = [1, 2].map(i => extractTree(d, last, "S", i));
  for (const tree of trees) assert.deepEqual(leaves(tree), d.words);
  assert.deepEqual(trees.map(shape).sort(), [
    "(I((sawsomeone)(withbinoculars)))",
    "(I(saw(someone(withbinoculars))))",
  ]);
  const index = d.cells.findIndex(c => c.i === 3 && c.length === 2);
  assert.deepEqual(leaves(extractTree(d, index, "PP", 1)), ["with", "binoculars"]);
  assert.throws(() => extractTree(d, last, "S", 0));
  assert.throws(() => extractTree(d, last, "S", 3));
  assert.throws(() => extractTree(d, last, "V", 1));
});

test("7語の全132通りを、括弧の分割位置から生成した集合と照合", () => {
  function all(n) {
    if (n === 1) return ["a"];
    const shapes = [];
    for (let k = 1; k < n; k++) for (const l of all(k)) for (const r of all(n - k)) shapes.push("(" + l + r + ")");
    return shapes;
  }
  const r = parse(grammar, repeated(7)), d = r.exhibit;
  assert.equal(r.metrics[2][1], "132");
  const shapes = seq(132, i => shape(extractTree(d, d.cells.length - 1, d.root, i + 1)));
  assert.deepEqual(shapes.sort(), all(7).sort());
});

function catalan(n) {
  let binomial = 1n;
  for (let i = 1n; i <= BigInt(n); i++) binomial = binomial * (BigInt(n) + i) / i;
  return binomial / BigInt(n + 1);
}
function allRules(names) {
  const rules = [];
  for (const a of names) {
    rules.push(a + ' -> "a"');
    for (const b of names) for (const c of names) rules.push([a, "->", b, c].join(" "));
  }
  return rules.join("\n");
}

test("CYK表の全区間の木の数がカタラン数、26語でも整数精度を失わない", () => {
  const n = 26, d = parse(grammar, repeated(n)).exhibit;
  assert.equal(d.cells.length, n * (n + 1) / 2);
  for (const cell of d.cells) assert.equal(BigInt(cell.trees[0].count), catalan(cell.length - 1));
  // 根以外の全2n−2個の節点で、SかAの2種類の記号が独立に選べる。
  const r = parse(allRules("SA"), repeated(n));
  const expected = catalan(n - 1) * 2n ** BigInt(2 * n - 2);
  assert.ok(expected > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(r.metrics[2][1], expected.toString());
  const packed = JSON.parse(JSON.stringify(r.exhibit));
  const last = packed.cells.length - 1;
  const tree = extractTree(packed, last, "S", expected.toString());
  assert.deepEqual(leaves(tree), packed.words);
  assert.throws(() => extractTree(packed, last, "S", expected + 1n));
});

test("開始記号の変更、未知語、辞書にあるが導出できない語順を区別", () => {
  const rules = 'Expr → A B\nA -> "左"\nB → "右"';
  assert.equal(parse(rules, "左 右", "Expr").metrics[2][1], "1");
  assert.equal(parse(rules, "右 左", "Expr").metrics[2][1], "0");
  assert.equal(parse(rules, "右", "B").metrics[2][1], "1");
  const unknown = parse(rules, "未知 未知 右", "Expr");
  assert.equal(unknown.metrics[2][1], "0");
  assert.equal(unknown.text.match(/未知/g).length, 1);
  assert.equal(unknown.exhibit.cells[2].trees[0].head, "B");
});

test("CYKの不正な生成規則、重複、語数制限、分岐上限を検証", () => {
  for (const rules of ["S -> A", "S -> A B", 'A -> "a"', 'S -> ""', 'S -> "a"\nS → "a"',
    "S -> a", 'S -> "a b"', 's -> "a"', 'S -> A A A']) assert.throws(() => parse(rules, "a"), rules);
  for (const sentence of ["", "x".repeat(19), repeated(27)]) assert.throws(() => parse(grammar, sentence));
  assert.throws(() => parse(allRules("SAB"), repeated(26)), /分岐が多すぎ/);
});

function picture(width, rgb) {
  return [width, rgb.length / width, Buffer.from(rgb.flat()).toString("base64")].join(":");
}
function quantize(width, rgb, swatches) {
  return palette.run({ picture: picture(width, rgb), colors: String(swatches.length), method: "fixed", swatches: swatches.join(" ") });
}

test("RGBの並び、HEX正規化、最近色の等距離時の優先順位と画素誤差", () => {
  const pixels = [[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [16, 0, 0], [8, 0, 0]];
  const r = quantize(3, pixels, ["#000000", "#ff0000", "#00ff00", "#0000ff", "#100000"]);
  const { source, codes, variants } = r.exhibit;
  assert.deepEqual([source.width, source.height], [3, 2]);
  assert.deepEqual([...source.rgb], pixels.flat());
  assert.deepEqual(codes, ["#000000", "#FF0000", "#00FF00", "#0000FF", "#100000"]);
  assert.deepEqual([...variants[0].indices], [0, 1, 2, 3, 4, 0]);
  assert.deepEqual(variants[0].usage, [2, 1, 1, 1, 1]);
  assert.equal(variants[0].mse, Number((64 / 18).toFixed(4)));
  assert.equal(variants[0].psnr, Number((20 * Math.log10(255 / Math.sqrt(64 / 18))).toFixed(3)));
  assert.equal(r.metrics[2][1], 3);
});

test("自動減色は画素数に応じた代表値と5ビット単位の集計を使う", () => {
  const rgb = [[0, 0, 0], [1, 2, 3], [5, 7, 6], [250, 251, 252]];
  const r = palette.run({ picture: picture(2, rgb), colors: "64", method: "auto" });
  assert.deepEqual(r.exhibit.colors, [[2, 3, 3], [250, 251, 252]]);
  assert.deepEqual(r.exhibit.variants[0].usage, [3, 1]);
  const mono = palette.run({ picture: picture(1, [[23, 7, 100]]), colors: "2" });
  assert.deepEqual(mono.exhibit.codes, ["#170764"]);
  for (const result of mono.exhibit.variants) {
    assert.equal(result.mse, 0);
    assert.equal(result.psnr, "完全一致");
  }
});

test("320×320画素の64色原稿を自動抽出し、全画素を誤差なしで復元", () => {
  const bytes = Buffer.alloc(320 * 320 * 3);
  for (let i = 0; i < bytes.length; i += 3) {
    const code = (i / 3) % 64;
    bytes[i] = (code >> 4) * 85;
    bytes[i + 1] = ((code >> 2) & 3) * 85;
    bytes[i + 2] = (code & 3) * 85;
  }
  const r = palette.run({ picture: "320:320:" + bytes.toString("base64"), colors: "64" });
  assert.equal(r.metrics[2][1], 6);
  assert.equal(new Set(r.exhibit.codes).size, 64);
  for (const { usage, indices, mse } of r.exhibit.variants) {
    assert.equal(mse, 0);
    assert.deepEqual(usage, Array(64).fill(1600));
    const decoded = Buffer.alloc(bytes.length);
    indices.forEach((k, i) => decoded.set(r.exhibit.colors[k], 3 * i));
    assert.deepEqual(decoded, bytes);
  }
});

// 既に処理した画素の誤差を読み出す方式で検算する。本体の隣接画素への書き込みに依存しない。
function diffusion(width, rgb, colors) {
  const errors = [], output = [];
  const errorAt = (x, y, c) => x < 0 || x >= width || y < 0 ? 0 : errors[y * width + x][c];
  for (let i = 0; i < rgb.length; i++) {
    const y = Math.floor(i / width), direction = y % 2 ? -1 : 1;
    const x = direction === 1 ? i % width : width - 1 - i % width;
    const index = y * width + x;
    const target = rgb[index].map((v, c) => {
      const shift = 7 * errorAt(x - direction, y, c) + 5 * errorAt(x, y - 1, c)
        + 3 * errorAt(x - direction, y - 1, c) + errorAt(x + direction, y - 1, c);
      return Math.max(0, Math.min(255, v + shift / 16));
    });
    const distances = colors.map(color => sum(target.map((v, c) => (v - color[c]) ** 2)));
    const best = distances.indexOf(Math.min(...distances));
    output[index] = best;
    errors[index] = target.map((v, c) => v - colors[best][c]);
  }
  return output;
}

test("誤差拡散をカラー画像、1行、1列、奇数・偶数幅で独立実装と照合", () => {
  for (const [width, height] of [[1, 24], [24, 1], [7, 8], [8, 7]]) {
    const pixels = seq(width * height, i => [i * 73 % 256, (i * 31 + 21) % 256, (i * 17 + 203) % 256]);
    const { variants, colors } = quantize(width, pixels, ["#101010", "#ff8833", "#1133ff", "#ffffff"]).exhibit;
    assert.deepEqual([...variants[1].indices], diffusion(width, pixels, colors));
    assert.notDeepEqual(variants[0].indices, variants[1].indices);
    for (const { indices, usage, mse } of variants) {
      const rows = pixels.map((rgb, i) => sum(rgb.map((v, c) => (v - colors[indices[i]][c]) ** 2)));
      assert.equal(mse, Number((sum(rows) / (3 * pixels.length)).toFixed(4)));
      assert.equal(sum(usage), pixels.length);
    }
  }
});

test("減色で画像の形式とサイズ、パレットの重複・個数・形式を検証", () => {
  const valid = { picture: "1:1:AAAA", colors: "2", method: "fixed", swatches: "#000000 #FFFFFF" };
  for (const picture of ["321:1:AAAA", "1:0:AAAA", "1:2:AAAA", "1:1:AA==", "1:1:AAA!", "1:1:AAAA:", "1:1"]) {
    assert.throws(() => palette.run({ ...valid, picture }), picture);
  }
  for (const swatches of ["#ffffff #FFFFFF", "#fff #000", "#112233", "#000000 #FFFFFG", "#000000,,#ffffff"]) {
    assert.throws(() => palette.run({ ...valid, swatches }), swatches);
  }
  for (const colors of ["1", "65", "2.2"]) assert.throws(() => palette.run({ ...valid, colors }));
  assert.throws(() => palette.run({ ...valid, method: "random" }));
});
