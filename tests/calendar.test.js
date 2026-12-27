"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { ics, message } = require("../studios/calendar.js");
const { plan } = require("../tools/classroom.js").find(t => t.id === "meeting-planner");

function example() {
  const data = {
    duration: 30,
    slots: [
      { id: "Slot1", date: "2028-02-29", time: "23:30", room: "RoomWest" },
      { id: "Slot2", date: "2028-01-01", time: "0:05", room: "RoomEast" },
      { id: "Slot3", date: "2028-01-01", time: "00:05", room: "RoomNorth" },
      { id: "Slot4", date: "2028-01-02", time: "10:00", room: "RoomFree" },
    ],
    requests: [
      { id: "Guest1", choices: ["Slot1", "Slot4"] },
      { id: "Guest2", choices: ["Slot2"] },
      { id: "Guest3", choices: ["Slot3"] },
      { id: "Guest4", choices: ["Slot3"] },
    ],
    locked: { Guest3: "Slot3" },
  };
  return { data, assignments: plan(data).assignments };
}

// 折り返しを戻し、VEVENTごとに名前と値を検査する。
function parseEvents(text) {
  const unfolded = text.replaceAll("\r\n ", "");
  const events = unfolded.matchAll(/BEGIN:VEVENT\r\n([\s\S]*?)\r\nEND:VEVENT/g);
  return Array.from(events, match => {
    const values = new Map();
    for (const line of match[1].split("\r\n")) {
      const colon = line.indexOf(":");
      assert.ok(colon > 0);
      const key = line.slice(0, colon);
      assert.ok(!values.has(key));
      values.set(key, line.slice(colon + 1));
    }
    return Object.fromEntries(values);
  });
}

test("ICSの改行とUTF-8の折り返しを守り、申込ID・希望順位・空き枠を出力しない", () => {
  const { data, assignments } = example();
  const before = structuredClone({ data, assignments });
  const text = ics(data, assignments);
  assert.deepEqual({ data, assignments }, before);
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:"));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.doesNotMatch(text.replaceAll("\r\n", ""), /[\r\n]/);
  assert.doesNotMatch(text, /Guest|Slot|RoomFree|希望|ATTENDEE|ORGANIZER|mailto|https?:/i);
  const events = parseEvents(text);
  assert.equal(events.length, 3);
  for (const event of events) {
    assert.match(event.DTSTAMP, /^\d{8}T\d{6}Z$/);
    assert.equal(event.CLASS, "PRIVATE");
    assert.equal(event.SUMMARY, "三者面談");
  }
  data.slots[0].date = "2028-12-29";
  const folded = ics(data, assignments);
  assert.match(folded, /\r\n /);
  for (const line of folded.split("\r\n")) assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  assert.equal(parseEvents(folded).find(e => e.LOCATION === "RoomWest").DESCRIPTION,
    "日本時間 2028年12月29日（金） 23:30〜24:00（30分）");
});

test("日本時間の年越しと深夜の終端をUTCに変換し、別室の同時開催を区別する", () => {
  const { data, assignments } = example();
  const [first, second, last] = parseEvents(ics(data, assignments));
  assert.equal(first.DTSTART, "20271231T150500Z");
  assert.equal(first.DTEND, "20271231T153500Z");
  assert.equal(first.DTSTART, second.DTSTART);
  assert.notEqual(first.UID, second.UID);
  assert.equal(last.DTSTART, "20280229T143000Z");
  assert.equal(last.DTEND, "20280229T150000Z");
});

test("個別と一括の予定UIDは共通で、個別出力に他の予定は入らない", () => {
  const { data, assignments } = example();
  const events = parseEvents(ics(data, assignments));
  assert.equal(new Set(events.map(e => e.UID)).size, 3);
  const single = ics(data, [assignments[0]]);
  const isolated = parseEvents(single);
  assert.equal(isolated.length, 1);
  assert.equal(isolated[0].UID, events.find(e => e.LOCATION === "RoomWest").UID);
  assert.doesNotMatch(single, /RoomNorth|RoomEast|Guest|Slot/);
});

test("個別の連絡文には日本時間の曜日・開始・終了・所要時間・会場を記し、IDを含めない", () => {
  const { data, assignments } = example();
  const letter = message(data, assignments[0]);
  assert.match(letter, /2028年2月29日（火） 23:30〜24:00（30分）/);
  assert.match(letter, /会場　RoomWest/);
  assert.doesNotMatch(letter, /Guest|Slot|RoomFree|RoomEast|RoomNorth|第\d希望/);
  assert.match(message(data, assignments[1]), /2028年1月1日（土） 00:05〜00:35/);
});

test("未決定・未使用の希望枠・以前の割り当て・重複・不正な部屋IDは出力できない", () => {
  const { data, assignments } = example();
  assert.throws(() => ics(data, []), /出力/);
  assert.throws(() => ics(data, [assignments[0], assignments[0]]), /同じ申込/);
  for (const invalid of [undefined, { id: "Guest4", slot: "Slot3" }, { id: "Guest1", slot: "Slot4" }]) {
    assert.throws(() => ics(data, [invalid]), /割り当て/);
    assert.throws(() => message(data, invalid), /割り当て/);
  }
  data.locked.Guest1 = "Slot4";
  assert.throws(() => ics(data, assignments), /割り当て/);
  data.slots[0].room = "R1\r\nX-INVALID:1";
  assert.throws(() => ics(data, assignments), /部屋ID/);
});
