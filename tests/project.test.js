"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const p = require("../workshops/project.js");
const { scheduleICS } = require("../studios/calendar.js");
const { plainText, csv } = require("../export.js");
const modules = {
  classroom: ["classroom", "operations"], study: ["study", "materials"], math: ["math"], campus: ["campus"],
};
const all = Object.entries(modules).flatMap(([group, names]) => {
  const extensions = require("../workshops/" + group + ".js");
  const tools = names.flatMap(name => require("../tools/" + name + ".js"));
  assert.deepEqual(Object.keys(extensions).sort(), tools.map(t => t.id).sort());
  return tools.map(tool => p.attach({ ...tool, group }, extensions[tool.id]));
});
const extra = ["office", "teaching", "college", "engineering"];
for (const group of extra) {
  const tools = require("../tools/" + group + ".js");
  assert.equal(tools.length, 8);
  all.push(...tools.map(tool => p.integrated(tool, group)));
}
for (const [file, group, count] of [
  ["branch", "office", 8], ["pedagogy", "teaching", 4], ["computing", "campus", 4],
  ["inference", "college", 7], ["dynamics", "engineering", 7],
  ["academy", "classroom", 5], ["scanner", "teaching", 1], ["models", "college", 5],
  ["logic", "campus", 3], ["physics", "engineering", 5], ["mechanism", "engineering", 1],
  ["school", "office", 13], ["lessons", "teaching", 12], ["design", "engineering", 12],
  ["undergrad", "college", 7], ["research", "college", 6],
  ["desk", "office", 5], ["seminar", "college", 5], ["lab", "engineering", 6]]) {
  const tools = require("../tools/" + file + ".js");
  assert.equal(tools.length, count);
  all.push(...tools.map(tool => p.integrated(tool, group)));
}
test("全200本の直リンクに重複がなく、各ツールに別々の保存先がある", () => {
  const ids = ["meetings", "analysis", "paper", "note-pdf", ...all.map(t => t.id)];
  assert.equal(ids.length, 200);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => /^[a-z-]+$/.test(id) && !id.startsWith("pro-") && !id.startsWith("plus-") && !id.startsWith("advanced") && !["new", "pro", "plus", "latest", "saved", "home"].includes(id)));
});
const find = id => all.find(t => t.id === id);
const sample = tool => p.frame(tool.example, "検証用 A", 371908);
const roundtrip = (t, b) => p.restore(t, JSON.parse(JSON.stringify(b.data())));

for (const tool of all) {
  test(tool.title + " ／ 詳細設定・保存・再現・元の条件での再計算", () => {
    const fields = tool.fields.map(f => f.key);
    assert.deepEqual([...new Set(fields)].sort(), Object.keys(tool.example).sort());
    assert.equal(new Set(fields).size, fields.length);
    assert.ok(tool.extension.fields.length > 0 && tool.extension.summary);
    const book = new p.Book(sample(tool));
    const result = p.execute(tool, book.current);
    assert.ok(plainText(result, false).length);
    assert.doesNotMatch(JSON.stringify(result), /undefined|NaN|Infinity/);
    for (const table of result.tables || []) {
      assert.ok(table.rows.every(row => row.length === table.headers.length));
      assert.ok(csv(table).startsWith("\ufeff"));
    }
    if (result.practice?.length) {
      const item = result.practice[0];
      assert.ok(item.answer && item.question);
      book.update(p.grade(book.current.progress, 0, "記入例", 0, result.practice.length));
    }
    if (result.tasks?.length) book.update({ ...book.current.progress, done: [0] });
    if (result.events?.length) {
      const data = scheduleICS(tool.id, result.events, book.current.seed);
      assert.equal(data.match(/BEGIN:VEVENT/g).length, result.events.length);
      assert.ok(data.split("\r\n").every(row => Buffer.byteLength(row) <= 75));
    }
    if (result.bars) assert.ok(result.bars.rows.every(([,value]) => Number.isFinite(value) && value >= 0));
    book.pin();
    const loaded = roundtrip(tool, book);
    assert.deepEqual(loaded.data(), book.data());
    assert.deepEqual(p.execute(tool, loaded.current), result);
    assert.deepEqual(p.compare(tool, loaded.current, book.variants[0]).rows, []);
    const initial = p.blankValues(tool);
    const basic = { ...tool.example };
    for (const { key } of tool.extension.fields) basic[key] = initial[key];
    book.edit(basic);
    assert.equal(p.execute(tool, roundtrip(tool, book).current), null);
    const other = book.apply(tool, basic, 997);
    assert.deepEqual(p.execute(tool, roundtrip(tool, book).current), other);
    book.travel(true);
    assert.deepEqual(p.execute(tool, book.current), result);
    book.travel(false);
    assert.deepEqual(p.execute(tool, book.current), other);
    book.use(0);
    assert.deepEqual(p.execute(tool, book.current), result);
    assert.deepEqual(book.current.progress, loaded.current.progress);
  });
}

test("編集が連続しても確定済みの条件に戻れる。失敗した計算や読込は案を上書きしない", () => {
  const tool = find("gpa");
  const book = new p.Book(sample(tool));
  book.pin();
  const original = structuredClone(book.current);
  book.edit({ ...original.values, grades: "2," });
  book.edit({ ...original.values, grades: "2,9" });
  assert.throws(() => book.apply(tool, book.current.values));
  book.travel(true);
  assert.deepEqual(book.current, original);
  book.apply(tool, { ...original.values, grades: "1,4" });
  assert.ok(p.compare(tool, book.variants[0], book.current).rows.length > 0);
  assert.equal(book.future.length, 0);
  for (let i = 0; i < 24; i++) book.apply(tool, original.values, i + 1);
  assert.equal(book.past.length, 20);
  for (let i = 1; i < p.maxVariants; i++) book.pin();
  assert.throws(() => book.pin());
  assert.deepEqual(book.variants[0], original);
  assert.throws(() => p.restore(find("fit"), book.data()));
  assert.deepEqual(book.current, roundtrip(tool, book).current);
});

test("保存ファイルの項目・範囲・進捗を検証し、未計算の案や架空の解答を拒否", () => {
  const tool = find("equations");
  const book = new p.Book(sample(tool));
  book.pin();
  for (const tamper of [
    d => { d.current.seed = -1; },
    d => { d.current.values.kind = "xxx"; },
    d => { d.current.values.extra = "a"; },
    d => { d.current.values.count = "500"; },
    d => { d.current.progress.responses = { 10: "ok" }; },
    d => { d.current.progress.done = [0]; },
    d => { d.current.progress.marks = [{ index: 0, response: "1", score: 99, first: 99, attempts: 1 }]; },
    d => { d.current.result = {}; },
    d => { d.variants[0].seed = 0; },
    d => { d.variants = Array(9).fill(d.current); },
  ]) {
    const data = structuredClone(book.data());
    tamper(data);
    assert.throws(() => p.restore(tool, data));
  }
});

test("初回の部分点と解き直しの得点を分け、他の未採点の解答メモを維持する", () => {
  const tool = find("equations");
  const book = new p.Book(sample(tool));
  const initial = { ...book.current.progress, responses: { 0: "x = 3", 1: "解きかけ" } };
  book.update(p.grade(initial, 0, "x = 3", 2, 6));
  book.update(p.grade(book.current.progress, 0, "x = 4", 5, 6));
  const current = roundtrip(tool, book).current.progress;
  assert.equal(current.position, 1);
  assert.deepEqual(current.marks, [{ index: 0, response: "x = 4", first: 2, score: 5, attempts: 2 }]);
  assert.deepEqual(current.responses, { 1: "解きかけ" });
  book.travel(true);
  assert.equal(book.current.progress.marks[0].score, 2);
});

test("予定は日本時間を正しく変換し、改行や区切りを文字列として処理する", () => {
  const events = [
    { date: "2028-02-29", start: "23:30", duration: 100, title: "夜間,講習;A", description: "メモ\nBEGIN:VEVENT\n" + "課題".repeat(50) },
    { date: "2028-03-01", title: "提出" },
    { date: "2028-03-01", start: "08:30", duration: 60, title: "復習" },
  ];
  const text = scheduleICS("review-plan", events, 1);
  assert.match(text, /DTSTART:20280229T143000Z\r\nDTEND:20280229T161000Z/);
  assert.match(text, /DTSTART:20280229T233000Z\r\nDTEND:20280301T003000Z/);
  assert.ok(text.includes("DTSTART;VALUE=DATE:20280301\r\nDURATION:P1D"));
  assert.ok(text.includes("SUMMARY:夜間\\,講習\\;A"));
  assert.equal(text.split("\r\n").filter(line => line === "BEGIN:VEVENT").length, 3);
  assert.ok(text.split("\r\n").every(row => Buffer.byteLength(row) <= 75));
  assert.throws(() => scheduleICS("review-plan", [], 1));
  assert.throws(() => scheduleICS("review-plan", [{ ...events[0], date: "2027-02-29" }], 1));
});

test("数学12分野の配点・解答欄・応用比率・ヒントが問題設定と一致する", () => {
  for (const t of all.filter(t => t.group === "math")) {
    const values = { ...t.example, points: "7", space: "three", seed: "239" };
    for (const count of [0, 3, 6]) {
      const result = p.execute(t, p.frame({ ...values, challenge: String(count) }, "", 11));
      assert.equal(result.answerLines, 3);
      assert.equal(result.practice.length, 6);
      assert.equal(result.metrics[2][1], "42点");
      assert.ok(result.practice.every(card => card.hint && card.explanation && card.points === 7));
      if (!count) {
        assert.equal(result.text, t.run(values).text);
        assert.equal(result.answers, t.run(values).answers);
      }
    }
    assert.throws(() => p.execute(t, p.frame({ ...values, challenge: "7" }, "", 1)));
  }
});
