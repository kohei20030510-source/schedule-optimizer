"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { checkData, generate, parseRows, sample, differences } = require("../studios/meetings.js");

test("2部屋の面談枠を休憩込みで作り、既存の枠IDを飛ばす", () => {
  const settings = { date: "2028-02-29", start: "23:05", duration: 25, gap: 5, count: 2, rooms: "R1 R2" };
  const result = generate(settings, [{ id: "S1" }, { id: "S3" }]);
  assert.deepEqual(result.map(s => s.id), ["S2", "S4", "S5", "S6"]);
  assert.equal(result[3].time, "23:35");
  assert.throws(() => generate({ ...settings, count: 3 }));
  assert.throws(() => generate({ ...settings, rooms: "R1,R1" }));
  assert.throws(() => generate({ ...settings, count: 0 }));
  assert.throws(() => generate({ ...settings, count: 61 }));
});

test("表の貼付けと全角IDを読み、空欄を拒否", () => {
  const [row] = parseRows("Ｓ１\t2028-03-01\t9:00\tR1", "面談枠");
  assert.deepEqual(row, { id: "S1", date: "2028-03-01", time: "09:00", room: "R1" });
  assert.deepEqual(parseRows("A01,S1,S3", "申込"), [{ id: "A01", choices: ["S1", "S3"] }]);
  assert.throws(() => parseRows("A01,,,,S2", "申込"));
});

test("保存後に復元した割り当てが一致し、許可していない項目は引き継がない", () => {
  const before = checkData(sample());
  const stored = JSON.parse(JSON.stringify(before.data));
  stored.unrelated = "extra";
  assert.deepEqual(checkData(stored), before);
  assert.throws(() => checkData({ ...stored, locked: { A01: "S9" } }));
  assert.throws(() => checkData({ ...stored, requests: [null] }));
  assert.throws(() => checkData({ ...stored, slots: [{ id: 123 }] }));
});

test("同じ枠IDのまま日付を変えた場合も差分を検出し、未決定は除く", () => {
  const raw = sample();
  const before = checkData(raw);
  for (const slot of raw.slots) slot.date = slot.date.replace("2027", "2028");
  const after = checkData(raw);
  assert.equal(differences(before, after).length, before.result.assignments.length);
  assert.equal(differences(before, before).length, 0);
});

test("申込・固定・編集中に削除した枠のIDを再利用しない", () => {
  const settings = { date: "2028-02-29", start: "10:00", duration: 10, gap: 0, count: 2, rooms: "R1" };
  const added = generate(settings, [{ id: "S3" }], ["S1", "S4"]);
  assert.deepEqual(added.map(s => s.id), ["S2", "S5"]);
});

test("固定した枠は同じIDでも日時・部屋・面談時間を無断で変更できない", () => {
  const original = sample();
  for (const fields of [{ date: "2027-02-05" }, { time: "11:05" }, { room: "R3" }, {}]) {
    const edited = sample();
    Object.assign(edited.slots[0], fields);
    if (!Object.keys(fields).length) edited.duration = 20;
    assert.throws(() => checkData(edited, original), /固定済み/);
    assert.doesNotThrow(() => checkData({ ...edited, locked: {} }, original));
  }
  assert.deepEqual(checkData(sample(), original), checkData(original));
});

test("表の先頭の空欄をIDとして読み飛ばさず、不完全な時刻も補完しない", () => {
  assert.throws(() => parseRows("\tS1\tS2", "申込"), /空欄/);
  assert.throws(() => parseRows("S1 2027-02-01 :30 R1", "面談枠"), /開始時刻/);
  const data = sample();
  data.slots[0].time = ":30";
  assert.throws(() => checkData(data), /開始時刻/);
});
