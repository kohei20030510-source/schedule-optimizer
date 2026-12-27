"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const scanner = require("../tools/scanner.js");
const [sheet] = scanner;
const { anchors, tag, center, bits, inspect, transform, detect } = scanner.reader;
const run = (inputs = {}) => sheet.run({ ...sheet.example, ...inputs });
const config = { n: 40, count: 5, threshold: 38 };

// 既知の射影行列で離れた四隅と塗りつぶしを直接描く。読取側の逆算と独立に準備する。
function simulated() {
  const width = 1100, height = 1400;
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) gray.fill(245 - y / 20, y * width, (y + 1) * width);
  function project([x, y]) {
    const w = 1 + x * 0.00009 + y * 0.00003;
    return [(x + 35 + y * 0.048) / w, (y + 32 + x * 0.025) / w];
  }
  function mark(p, radius, ink = 13) {
    const [u, v] = project(p).map(Math.round);
    for (let y = v - radius; y <= v + radius; y++) gray.fill(ink, y * width + u - radius, y * width + u + radius + 1);
  }
  anchors.forEach(p => mark(p, 16));
  [...bits(40, 5)].forEach((c, i) => { if (c === "1") mark(tag(i), 10); });
  for (let i = 3; i < 40; i++) mark(center(i, i % 5), 11);
  mark(center(1, 0), 11);
  mark(center(1, 3), 11);
  mark(center(2, 4), 11, 143);
  return { gray, width, height, project };
}

test("傾いた40問用紙で四隅、二重マーク、薄い塗り、無答、2列目を判定", () => {
  const photo = simulated();
  const corners = detect(photo);
  const map = transform(corners);
  for (const p of [...anchors, center(20, 0), center(39, 4)]) {
    const [u, v] = map(...p), [x, y] = photo.project(p);
    assert.ok(Math.hypot(u - x, v - y) < 1.1);
  }
  for (let i = 0; i < 4; i++) {
    const { lines } = inspect(photo, corners.slice(i).concat(corners.slice(0, i)), config);
    assert.equal(lines.map(l => l.selected).join(""), "-??DE" + "ABCDE".repeat(7));
    assert.equal(lines[1].reason, "複数マーク");
    assert.equal(lines[2].reason, "濃さを確認");
  }
});

test("問題数・選択肢数が違う用紙を拒み、検出不能な画像から得点を作らない", () => {
  const photo = simulated(), corners = detect(photo);
  for (const c of [{ n: 39 }, { count: 4 }]) assert.throws(() => inspect(photo, corners, { ...config, ...c }), /識別/);
  assert.throws(() => transform(corners.toReversed()), /左上/);
  assert.throws(() => transform([]), /四隅/);
  photo.gray.fill(255);
  assert.equal(detect(photo), null);
  assert.throws(() => inspect(photo, null, config), /検出/);
  assert.throws(() => inspect(photo, corners, config), /識別/);
});

test("配点を反映し、保留は得点幅を示し、設問の集計から除外する", () => {
  const output = run({ key: "ａ Ｃ b", responses: "01,A??\n02,-c?\n03,AB?", weights: " 3,5,7 " });
  const [scores, issues, summary] = output.tables.map(t => t.rows);
  assert.deepEqual(scores, [["01", "A??", "保留", 3, 15, 15], ["02", "-C?", "保留", 5, 12, 15], ["03", "AB?", "保留", 3, 10, 15]]);
  assert.equal(issues.length, 4);
  assert.deepEqual(summary.map(r => r.at(-1)), [66.7, 50, "―"]);
  assert.equal(run({ responses: "" }).tables[0].rows.length, 0);
  assert.equal(run({ key: "A", responses: "S0,A" }).tables[0].rows[0][2], 1);
});

test("採点欄の重複、列数、配点、文字種を検査して誤集計を防ぐ", () => {
  for (const data of [
    { key: "" }, { key: "A".repeat(41) }, { key: "E" }, { key: "A", responses: "s1,A\ns1,C" },
    { key: "A", responses: "s1,AB" }, { key: "A", responses: "s1,E" }, { weights: "100" }, { weights: "0" },
    { key: "B", responses: "=name,B" }, { threshold: "91" }, { choices: "1" },
  ]) assert.throws(() => run(data));
});

test("識別欄だけが一致する下部のずれを拒否し、黒四角内の軽微なずれは補正する", () => {
  const photo = simulated(), corners = detect(photo);
  const displaced = delta => corners.map(([x, y], i) => [x, i >= 2 ? y + delta : y]);
  for (const delta of [-8, 0, 8]) {
    const scan = inspect(photo, displaced(delta), config);
    assert.equal(scan.lines.map(l => l.selected).join(""), "-??DE" + "ABCDE".repeat(7));
    assert.ok(scan.points.every(([x, y], i) => Math.hypot(x - corners[i][0], y - corners[i][1]) < 2));
  }
  for (const delta of [-32, 32, 46]) assert.throws(() => inspect(photo, displaced(delta), config), /黒い四角/);
  const [x, y] = corners[3].map(Math.round);
  for (let j = y - 20; j <= y + 20; j++) photo.gray.fill(180, j * photo.width + x - 20, j * photo.width + x + 21);
  assert.throws(() => inspect(photo, corners, config), /左下/);
});

test("受験IDだけでも解答の修正だけでも再検出前に確認し、登録結果だけを採点する", () => {
  const { hasPendingEdits, appendResponse } = scanner.reader;
  const scan = { lines: [{ selected: "?" }, { selected: "B" }] };
  assert.equal(hasPendingEdits(null, "", ""), false);
  assert.equal(hasPendingEdits(scan, "", "?B"), false);
  assert.equal(hasPendingEdits(scan, "S1", "?B"), true);
  assert.equal(hasPendingEdits(scan, "", "AB"), true);
  const responses = appendResponse("", "S1", "AB", { n: 2, count: 2 });
  assert.equal(responses, "S1,AB");
  assert.deepEqual(run({ key: "AB", responses }).tables[0].rows, [["S1", "AB", 2, 2, 2, 2]]);
});

test("答案の追記は300枚を上限とし、重複や文字数超過で既存データを書き換えない", () => {
  const { appendResponse } = scanner.reader;
  const options = { n: 1, count: 2 };
  let data = Array.from({ length: 299 }, (_, i) => "S" + i + "\tA").join("\n");
  const add = (id, answer) => { data = appendResponse(data, id, answer, options); };
  assert.throws(() => add("S2", "B"), /同じ受験ID/);
  assert.throws(() => add("S299", "C"), /1問分/);
  assert.throws(() => add("S299", "AB"), /1問分/);
  assert.throws(() => add("S/0", "A"), /受験ID/);
  add("S299", "B");
  const before = data;
  assert.equal(run({ key: "B", responses: data }).tables[0].rows.length, 300);
  assert.throws(() => add("S300", "A"), /300枚/);
  assert.equal(data, before);
  assert.throws(() => appendResponse("S1," + " ".repeat(24995) + "A", "S2", "A", options), /文字数/);
});
