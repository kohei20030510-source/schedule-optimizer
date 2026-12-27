"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const tools = require("../tools/undergrad.js");
function sample(id) {
  const t = tools.find(item => item.id === id);
  return v => t.run({ ...t.example, ...v });
}
const audio = sample("audio-notes");
const schedule = sample("assignment-load");
const slots = sample("shared-slot");
const proof = sample("term-proof");
const ris = sample("ris-library");
const budget = sample("student-budget");
const orders = sample("task-order");

test("聞き直しは検索で次のメモが消えても区間が変わらない。順不同と同じ時刻の入力", () => {
  const data = { chapters: "1:00:05 結果\n00:02 目的\n0:30 方法", duration: "", keyword: "目的" };
  assert.deepEqual(audio(data).cues, [{ title: "目的", start: 2, end: 30, seek: 0 }]);
  assert.equal(audio({ ...data, keyword: "結果" }).cues[0].end, null);
  assert.equal(audio({ ...data, keyword: "とくになし" }).cues.length, 0);
  assert.equal(audio({ ...data, keyword: "" }).tables[0].rows.at(-1)[0], "01:00:05");
  for (const chapters of ["00:60 時刻", "00:00 空欄\n0:00 重複", "00:00", "1:02:3 誤り", "12:00 末尾"]) {
    assert.throws(() => audio({ chapters }));
  }
});

test("課題の締切が競合したら先の締切を優先。休みと前倒し後の不足を表示", () => {
  const data = { jobs: "A,2027-04-05,2027-04-08,90\nB,2027-04-05,2027-04-06,70" };
  const result = schedule(data);
  assert.deepEqual(result.tables[0].rows.map(r => [r[0], r[4]]), [["B", 10], ["A", 0]]);
  assert.deepEqual(result.events.map(e => e.date), ["2027-04-05", "2027-04-07"]);
  assert.equal(schedule({ ...data, exceptions: "", buffer: "0" }).metrics[2][1], "0分");
  assert.throws(() => schedule({ exceptions: "2027-04-05,0\n2027-04-05,90" }));
  assert.throws(() => schedule({ week: "20,30" }));
  assert.throws(() => schedule({ jobs: "A,2027-05-04,2027-04-05,70" }));
  assert.equal(schedule({ jobs: "B,2027-03-01,2027-03-20,60", exceptions: "" }).tables[0].rows[0][5], "期限超過");
});

test("ゼミの分割では必須者だけが両日に参加、任意の参加者は各1回", () => {
  const output = slots();
  assert.equal(output.events.length, 2);
  assert.deepEqual(output.tables[0].rows.map(row => row[4]), ["A・B・C", "A・D"]);
  assert.equal(slots({ required: "A B" }).events.length, 1);
  assert.equal(slots({ required: "C D" }).events.length, 0);
  assert.throws(() => slots({ required: "F" }));
  assert.throws(() => slots({ required: "A A" }));
  assert.throws(() => slots({ slots: "A,2027-02-29,12:00,13:00" }));
});
test("分割案では全員が同じ日に出られる場合と、各回の最低人数が不足する場合を区別", () => {
  const make = (a, b) => [a, b].flatMap((ids, i) => [...ids].map(id => id + ",2027-05-0" + (i + 1) + ",22:30,24:00")).join("\n");
  assert.equal(slots({ slots: make("ABCD", "ABCD") }).events.length, 1);
  assert.equal(slots({ slots: make("ABC", "ACD"), minimum: "3" }).events.length, 1);
  const result = slots({ slots: make("ABCD", "ACDE"), minimum: "3" });
  assert.deepEqual(result.tables[0].rows.map(r => r[3]), [3, 3]);
  assert.equal(slots({ slots: make("AB", "AC") + "\nB,2027-05-02,22:30,23:00\nB,2027-05-02,23:00,23:30" }).events.length, 1);
});

test("用語は記号をそのまま読み、長い語を優先し、変更を連鎖させず、空行を保持", () => {
  const v = { terms: "x,y\nxx,z\ny,a\nC++,言語", body: "xx x y\n\nC++ xy", protect: "" };
  assert.equal(proof(v).text, "z y a\n\n言語 ya");
  assert.equal(proof({ ...v, mode: "word" }).text, "z y a\n\n言語 xy");
  assert.equal(proof({ ...v, protect: "xx x" }).text, "xx x a\n\n言語 ya");
  assert.equal(proof({ terms: "温度センサー,温度センサ", body: "温度センサー実習で温度センサーを使う", protect: "センサー実習" }).text,
    "温度センサー実習で温度センサを使う");
  assert.throws(() => proof({ terms: "a,b\na,c" }));
  assert.throws(() => proof({ terms: "a,b", body: "a".repeat(1001) }));
});

test("RISは複数著者・継続行・年の別タグを読み、DOIと題名による重複を削除せずに表示", () => {
  const item = "TY  - JOUR\nAU  - A\nAU  - B\nTI  - 表題\n  続き\nJO  - 例\nY1  - 2025/03\nDO  - 10.1234/TEST\nER  -";
  const report = ris({ ris: item + "\n" + item.replace("10.1234/TEST", "https://doi.org/10.1234/test"), authors: "1" });
  assert.match(report.text, /A ほか.*表題 続き/);
  assert.equal(report.tables[0].rows.length, 2);
  assert.equal(report.tables[1].rows[1][1], "A・B");
  assert.equal(ris({ ris: item }).tables.length, 1);
  for (const s of ["", "TI  - A", "TY  - CONF", "TY  - JOUR\nTY  - JOUR\nER  -"]) assert.throws(() => ris({ ris: s }));
});

test("資金計画は年越しと初月の不足を正しく反映する", () => {
  const result = budget({ month: "2027-12", periods: "3", opening: "400", reserve: "100", fixed: "収入,50\n支出,-150",
    changes: "2027-12,費用,-250\n2028-01,還付,400" });
  assert.equal(result.metrics[2][1], "50円");
  assert.deepEqual(result.tables[0].rows.map(r => r[4]), [50, 350, 250]);
  assert.throws(() => budget({ changes: "2029-01,入金,500" }));
  assert.throws(() => budget({ month: "2027-13" }));
  assert.throws(() => budget({ fixed: "収入,12.5" }));
});

test("提示順は2〜16条件全てで位置と隣接する組を均等化する", () => {
  for (let n = 2; n <= 16; n++) {
    const total = n % 2 ? 2 * n : n;
    const lines = n => Array.from({ length: n }, (_, i) => "X" + i).join("\n");
    const [, positions, pairs] = orders({ conditions: lines(n), ids: lines(total), offset: "3" }).tables;
    for (const row of positions.rows) assert.ok(row.slice(1).every(x => x === total / n));
    pairs.rows.forEach((row, i) => row.slice(1).forEach((x, j) => assert.equal(x, i === j ? 0 : total / n)));
  }
  assert.throws(() => orders({ ids: "a\na" }));
  assert.throws(() => orders({ conditions: "A" }));
});
