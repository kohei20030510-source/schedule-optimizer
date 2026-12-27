"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { csv } = require("../export.js");
const { time, clock } = require("../tools/common.js");
const { scheduleICS } = require("../studios/calendar.js");
const tools = require("../tools/school.js");

const [rooms, hall, pickup, bus, exam, bags, calls, calendar, cover, training, lost, retention, family] =
  tools.map(t => (patch = {}) => t.run({ ...t.example, ...patch }));
const values = r => r.metrics.map(m => m[1]);
const report = (r, name) => r.tables.find(t => t.title.startsWith(name)).rows;

test("塾の現場13本の初期値と入力例、空欄、保存用と印刷用の表", () => {
  assert.equal(tools.length, 13);
  for (const tool of tools) {
    const r = tool.run(Object.freeze({ ...tool.example }));
    assert.deepEqual([...tool.fields, ...tool.advanced].map(f => f.key), Object.keys(tool.example));
    const basic = Object.fromEntries(tool.fields.map(f => [f.key, tool.example[f.key]]));
    const empty = Object.fromEntries(tool.advanced.map(f => [f.key, ""]));
    const defaults = Object.fromEntries(tool.advanced.map(f => [f.key, f.initial ?? ""]));
    assert.deepEqual(tool.run(basic), tool.run({ ...basic, ...empty }));
    assert.deepEqual(tool.run(basic), tool.run({ ...basic, ...defaults }));
    for (const f of tool.fields.filter(f => !f.optional)) {
      assert.throws(() => tool.run({ ...tool.example, [f.key]: "" }), /[ぁ-ん一-龠]/, tool.id + " " + f.key);
    }
    assert.ok(r.tasks.length && r.tables.length >= 2);
    for (const t of r.tables) {
      assert.ok(t.rows.length);
      for (const row of t.rows) {
        assert.equal(row.length, t.headers.length);
        assert.ok(row.every(c => typeof c === "string" || Number.isFinite(c)));
      }
    }
  }
});

test("教室割は授業間だけ準備時間を確保する。設備と定員の不足、使用不可を反映", () => {
  assert.deepEqual(values(rooms()), [3, 2, 3]);
  assert.deepEqual(values(rooms({ gap: "5" })), [4, 1, 3]);
  const r = rooms({ gap: "5", blocked: "" });
  assert.deepEqual(values(r), [5, 0, 3]);
  assert.equal(r.events.length, 5);
  assert.equal(report(r, "授業別").find(row => row[0] === "L2")[4], "R1");
  const ends = rooms({ rooms: "A,10,-", lessons: "L 9:00 10:00 10 -", blocked: "A 10:00 10:05" });
  assert.equal(ends.metrics[0][1], 1);
  assert.throws(() => rooms({ blocked: "X 8:00 9:00" }), /一覧/);
  assert.throws(() => rooms({ lessons: "L1 10:00 10:00 2 -" }), /終了/);
});

test("小規模な授業の教室割を独立した全探索と照合", () => {
  const sizes = [5, 8];
  for (let pattern = 0; pattern < 64; pattern++) {
    const blocks = Array.from({ length: 5 }, (_, i) => {
      const start = 480 + 30 * ((pattern >> i) % 4);
      return { start, end: start + (i % 2 ? 60 : 45), n: 4 + (pattern + i) % 6 };
    });
    let optimum = 0;
    const chosen = [];
    function enumerate(i) {
      if (i === blocks.length) {
        optimum = Math.max(optimum, chosen.length);
        return;
      }
      const b = blocks[i];
      for (const [room, size] of sizes.entries()) {
        if (b.n > size || chosen.some(a => a.room === room && b.start < a.end + 5 && a.start < b.end + 5)) continue;
        chosen.push({ ...b, room });
        enumerate(i + 1);
        chosen.pop();
      }
      enumerate(i + 1);
    }
    enumerate(0);
    const lessons = blocks.map(({ start, end, n }, i) => ["L" + i, clock(start), clock(end), n, "-"].join(" ")).join("\n");
    const r = rooms({ lessons, gap: "5", rooms: "A 5 -\nB 8 -", blocked: "" });
    assert.equal(values(r)[0], optimum);
    for (const a of r.events) {
      for (const b of r.events) {
        if (a === b || a.title.at(-1) !== b.title.at(-1)) continue;
        assert.ok(time(a.start) + a.duration + 5 <= time(b.start) || time(b.start) + b.duration + 5 <= time(a.start));
      }
    }
  }
});

test("自習室は退室と入室を同時に処理し、連続した利用可能時間をまとめる", () => {
  const r = hall();
  assert.deepEqual(values(r), ["4人", "30分", "33.9%", 2]);
  assert.deepEqual(r.tables[0].rows[1], ["18:00〜21:00", "18:00", "20:00"]);
  const blocked = hall({ reserved: "15:00 21:00 5" });
  assert.deepEqual(values(blocked), ["4人", "240分", "算出不可", 0]);
  assert.equal(blocked.tasks.length, 1);
  assert.ok(hall({ visits: "S1 16:00 17:00\nS1 17:00 18:00" }));
  assert.throws(() => hall({ visits: "S1 16:00 17:00\nS1 16:59 18:00" }), /重複/);
  assert.throws(() => hall({ reserved: "15:00 18:00 3\n17:00 19:00 3" }), /席止め/);
  assert.throws(() => hall({ open: "16:00" }), /開室時間外/);
});

test("お迎えは当日保留と登録外を警告し、引き渡し記録があっても警告を残す", () => {
  assert.deepEqual(values(pickup()), [1, 2, 3]);
  const r = pickup({ log: "S2 A3 18:20 引渡済\nS7 A1 18:15 照合中", wait: "30" });
  assert.deepEqual(values(r), [1, 2, 4]);
  assert.deepEqual(report(r, "優先").find(x => x[0] === "S2"), ["S2", "本日保留", "責任者に至急報告"]);
  assert.ok(r.tasks.some(t => t.includes("S7")));
  assert.throws(() => pickup({ log: "S2 A3 18:31 引渡済" }), /確認時刻/);
  assert.throws(() => pickup({ stop: "S3 A1" }), /登録/);
  assert.throws(() => pickup({ stop: "S2 A3\nS2 A3" }), /重複/);
});

test("バスは先に降車し、キャンセルを区間と乗車表から除く。中間地点の定員超過を検出", () => {
  assert.deepEqual(values(bus()), [4, 4, 1]);
  const r = bus({ rides: "S1 A C\nS2 C D", seats: "1", skip: "" });
  assert.deepEqual(values(r), [2, 1, 0]);
  assert.deepEqual(report(r, "停留所")[2], ["C", "17:20", "S1", "S2", 1, 0]);
  assert.equal(report(r, "停留所").at(-1)[4], 0);
  assert.equal(values(bus({ rides: "S1 A B", skip: "S1" }))[0], 0);
  assert.throws(() => bus({ rides: "S1 C A" }), /降車地点/);
  assert.throws(() => bus({ skip: "S7" }), /一覧/);
  assert.throws(() => bus({ stops: "A 10:00\nB 9:00" }), /時刻順/);
});

test("匿名採点のCSVを内部用と採点係用に分け、見出し・BOM・0点・欠席・空欄を読み戻す", () => {
  const initial = exam({ scores: "", issued: "" });
  const external = csv(initial.tables[0]);
  assert.doesNotMatch(external, /S[1-4]|生徒|クラス/);
  const issued = csv(initial.tables[1]);
  const scores = external.replace('"M0001",""', '"M0001","0"').replace('"M0002",""', '"M0002","欠"');
  const r = exam({ issued, scores, pattern: "442" });
  assert.deepEqual(values(r), [0, 1, 1, 2]);
  assert.deepEqual(r.tables[1], initial.tables[1]);
  const returned = r.tables[2].rows.find(row => row[2] === "M0001");
  assert.equal(returned[3], 0);
  assert.equal(returned[1], initial.tables[1].rows.find(row => row[1] === "M0001")[0]);
  assert.deepEqual(exam({ issued, scores: scores.replaceAll('"', "") }), r);
  assert.deepEqual(values(exam()), [1, 1, 1, 2]);
  assert.equal(exam().tables[1].rows.at(-1)[1], "M0004");
});

test("匿名採点の対応表が欠けたままの採点や番号重複、不正な点数は拒否", () => {
  const r = exam({ students: "M0001 A", issued: "", scores: "" });
  assert.deepEqual(r.tables[0].rows, [["M0002", ""]]);
  assert.throws(() => exam({ issued: "S2 S1" }), /生徒ID/);
  assert.throws(() => exam({ issued: "" }), /発行済み/);
  assert.throws(() => exam({ issued: "S1 M001\nS2 M001" }), /重複/);
  assert.throws(() => exam({ scores: "M0001 101" }), /100/);
  assert.throws(() => exam({ scores: "M0001,\nM0001,23" }), /重複/);
  assert.throws(() => exam({ scores: "M1234 0" }), /一覧/);
  assert.throws(() => exam({ scores: "M0001,12,23" }), /2列/);
});

test("答案袋は受け渡しの順に追跡し、枚数が元に戻っても途中の差を残す", () => {
  assert.deepEqual(values(bags()), [2, 1, 2]);
  const r = bags({ bags: "B1 T1 HQ 30 16:30", transfers: "B1 16:50 T2 HQ 30\nB1 16:10 T1 T2 29" });
  assert.deepEqual(values(r), [1, 0, 1]);
  assert.deepEqual(r.tables[0].rows[0].slice(4), ["遅延到着", 30, 30, 0, 2]);
  assert.deepEqual(r.tables[1].rows.map(r => r[5]), [-1, 1]);
  assert.equal(bags({ transfers: "" }).tables[0].rows[1][4], "期限間近");
  assert.throws(() => bags({ transfers: "B1 16:51 T1 HQ 30" }), /記録時刻/);
});

test("折り返しは優先順・準備・再架電待ちと担当者ごとの利用不可時間を守る", () => {
  assert.deepEqual(values(calls()), [3, 1, 1]);
  const r = calls({ busy: "T1 16:43 17:00" });
  assert.deepEqual(values(r), [4, 0, 1]);
  assert.deepEqual(r.tables[0].rows.find(row => row[0] === "C2"), ["C2", "T1", "16:30", "16:40", "16:43", "通常"]);
  assert.ok(r.events.every(e => !e.title.includes("C")));
  const crowded = calls({ calls: "A T1 16:00 17:00 30 通常\nB T1 16:00 17:00 30 優先", log: "", busy: "" });
  assert.equal(crowded.tables[0].rows[0][0], "B");
  assert.throws(() => calls({ log: "C1 15:00 完了\nC1 16:00 不在" }), /完了済み/);
  assert.throws(() => calls({ busy: "T5 16:00 18:00" }), /担当/);
});

test("年間予定は閏日、休校日の開講、時刻変更、休講を反映し、ICSに日本時間で出力", () => {
  const r = calendar({
    from: "2028-02-28", to: "2028-03-02", classes: "E 月火水木 15:00 60 3",
    holidays: "2028-02-29", exceptions: "E 2028-02-29 17:00\nE 2028-03-01 休講\nE 2028-03-02 18:00",
  });
  assert.deepEqual(values(r), [3, 0, 0]);
  assert.deepEqual(r.tables[1].rows, [["E", "2028-02", 2, 120], ["E", "2028-03", 1, 60]]);
  assert.deepEqual(r.tables[2].rows.map(x => x[6]), ["通常", "臨時", "時刻変更"]);
  assert.match(scheduleICS("class-calendar", r.events, 1), /DTSTART:20280229T080000Z/);
  assert.throws(() => calendar({ holidays: "2027-02-29" }), /実在/);
  assert.throws(() => calendar({ classes: "A 月月 15:00 60 10" }), /曜日/);
  assert.throws(() => calendar({ exceptions: "M1 2027-06-09 休講" }), /元の授業/);
  assert.throws(() => calendar({ exceptions: "M1 2027-06-10 23:00" }), /日付/);
  assert.throws(() => calendar({ from: "2026-06-01" }), /366/);
});

test("代講は確定した依頼だけ予定に出力。欠勤者、講師の準備時間と上限を反映", () => {
  const r = cover();
  assert.deepEqual(values(r), [1, 2, 1]);
  assert.deepEqual(r.events, [{ date: "2027-06-07", start: "17:00", duration: 60, title: "代講 L1 T2" }]);
  assert.match(report(r, "個別")[0][2], /お願いできますか/);
  const vv = { staff: "T1 16:00 20:00 数学 2\nT2 16:00 20:00 数学 2", busy: "", fixed: "",
    absences: "L1 T1 数学 17:00 18:00\nL2 T1 数学 18:05 19:00" };
  assert.deepEqual(values(cover(vv)), [0, 2, 0]);
  assert.deepEqual(values(cover({ ...vv, rest: "6" })), [0, 1, 1]);
  assert.deepEqual(values(cover({ ...vv, staff: "T2 16:00 20:00 数学 1" })), [0, 1, 1]);
  assert.throws(() => cover({ ...vv, fixed: "L2 T1" }), /合いません/);
  assert.throws(() => cover({ fixed: "L1 T1", busy: "T1 18:04 19:00" }), /合いません/);
});

test("研修は兼務・無期限と更新を反映し、最終日を含む。未知の役割は警告", () => {
  const r = training();
  assert.deepEqual(values(r), [2, 1, 1]);
  assert.deepEqual(r.tables[1].rows[1], ["K2", 3, 1, 1, 2]);
  const v = { staff: "T1 講師/主任\nT2 事務", courses: "K1 全員 0\nK2 講師/主任 30",
    asOf: "2028-02-29", history: "T1 K2 2028-01-31\nT1 K2 2027-11-30\nT1 K1 2026-03-01" };
  const due = training(v);
  assert.deepEqual(values(due), [1, 0, 1]);
  assert.match(due.note, /事務/);
  assert.equal(due.events[0].date, "2028-02-29");
  assert.deepEqual(values(training({ ...v, asOf: "2028-03-01" })), [1, 1, 0]);
  assert.throws(() => training({ history: "T1 K1 2029-01-01" }), /確認日/);
  assert.throws(() => training({ courses: "K1 講師 120", staff: "T4 主任" }), /必須研修/);
});

test("忘れ物は一致数順、色違いと返却済みを除外。不明色も候補に残す", () => {
  const r = lost();
  assert.deepEqual(values(r), [3, 2, 1]);
  assert.deepEqual(r.tables[0].rows.map(x => x[1]), ["F1", "F2"]);
  assert.equal(values(lost({ days: "0" }))[1], 1);
  const x = lost({ reports: "L1 2027-06-05 傘 白 -", returned: "F2 - 2027-06-06" });
  assert.deepEqual(values(x), [3, 0, 1]);
  assert.throws(() => lost({ returned: "F1 L1 2027-06-06" }), /日付/);
  assert.throws(() => lost({ returned: "F2 L3 2027-06-07" }), /紛失/);
  assert.throws(() => lost({ returned: "F1 L1 2027-06-07\nF2 L1 2027-06-07" }), /重複/);
});

test("継続率は月末退塾を除き、未観測の月を0扱いせず、入塾人数で加重する", () => {
  const r = retention();
  assert.deepEqual(values(r), [5, 4, "75%"]);
  assert.deepEqual(r.tables[0].rows.at(-1), ["2027-04", 1, "100%", "100%", "—", "—"]);
  assert.deepEqual(r.tables[1].rows.at(-1), ["3か月後", 4, 3, "75%"]);
  const v = { students: "S1 A 2027-12-31 2028-02-29 転居\nS2 B 2028-01-31 - -", segment: "", months: "2" };
  assert.deepEqual(values(retention({ ...v, asOf: "2028-02-29" })), [2, 1, "0%"]);
  const current = retention({ students: "X 中学 2027-06-01 - -" });
  assert.deepEqual(values(current), [1, 0, "—"]);
  assert.equal(current.bars, undefined);
  assert.throws(() => retention({ students: "S1 中学 2027-04-01 2027-03-31 転居" }), /順序/);
  assert.throws(() => retention({ segment: "高校" }), /区分/);
});

test("家庭ごとに1件だけ選び、停止と未確認、対象外の家庭と重複する宛先を除外", () => {
  const r = family();
  assert.deepEqual(values(r), [4, 3, 1, 1]);
  assert.deepEqual(report(r, "手段別"), [["アプリ", "P1", "F1"]]);
  assert.deepEqual(report(r, "候補から").map(item => item[3]), ["停止", "他の家庭と同じ宛先"]);
  assert.deepEqual(values(family({ classes: "", sent: "" })), [5, 4, 2, 2]);
  assert.deepEqual(report(family({ priority: "メール/アプリ" }), "手段別"), [["メール", "P2", "F1"]]);
  assert.equal(values(family({ contacts: "F1 P1 アプリ 未確認" }))[2], 0);
  assert.throws(() => family({ priority: "メール/メール" }), /重複/);
  assert.throws(() => family({ classes: "A/B/D" }), /名簿/);
  assert.throws(() => family({ sent: "F4" }), /対象家庭/);
});

test("ID・重複・空行・列の不足を検出し、全角の時刻・カンマ・TSVを取り込む", () => {
  assert.deepEqual(bus({ stops: "Ａ　１７：００\nＢ，１７：１０\nＣ\t１７：２０\nＤ、１７：３５" }), bus());
  assert.throws(() => family({ students: "=S1 F1 A" }), /ID/);
  assert.throws(() => family({ students: "S1 F1 A\nS1 F1 A" }), /重複/);
  assert.throws(() => family({ students: "S1 F1 A\n\nS2 F2 A" }), /空行/);
  assert.throws(() => family({ students: "S1,,A" }), /3列/);
  assert.throws(() => bus({ seats: "1.5" }), /整数/);
  assert.throws(() => bus({ seats: "0" }), /150/);
});
