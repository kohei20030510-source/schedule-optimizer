"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/desk.js");
const [balance, roster, match, checks, cash] = tools.map(t => (patch = {}) => t.run({ ...t.example, ...patch }));
const values = result => result.metrics.map(([, amount]) => amount);
const report = (result, title) => result.tables.find(t => t.title === title).rows;

test("5本すべての入力例、初期値、省略、必須欄の空入力、表とチェックリスト", () => {
  assert.equal(tools.length, 5);
  for (const tool of tools) {
    const keys = [...tool.fields, ...tool.advanced].map(f => f.key);
    assert.deepEqual(keys, Object.keys(tool.example));
    const r = tool.run(Object.freeze({ ...tool.example }));
    assert.ok(r.tasks.length && r.tasks.length <= 500);
    assert.ok(r.tables.length >= 2);
    for (const tab of r.tables) {
      assert.ok(tab.rows.length);
      for (const row of tab.rows) {
        assert.equal(row.length, tab.headers.length);
        assert.ok(row.every(x => typeof x === "string" || Number.isFinite(x)));
      }
    }
    const basic = Object.fromEntries(tool.fields.map(f => [f.key, tool.example[f.key]]));
    const clear = Object.fromEntries(tool.advanced.map(f => [f.key, ""]));
    const initial = Object.fromEntries(tool.advanced.map(f => [f.key, f.initial ?? f.options?.[0][0] ?? ""]));
    assert.deepEqual(tool.run(basic), tool.run({ ...basic, ...clear }));
    assert.deepEqual(tool.run(basic), tool.run({ ...basic, ...initial }));
    for (const field of tool.fields.filter(f => !f.optional)) {
      assert.throws(() => tool.run({ ...tool.example, [field.key]: "" }), /[ぁ-ん一-龠]/);
    }
  }
});

test("残コマは期限が近い契約から分割充当し、取消・欠席・開始前・失効分を区別", () => {
  const r = balance();
  assert.deepEqual(values(r), ["5 コマ", "3 コマ", "1 コマ"]);
  assert.deepEqual(r.tables[0].rows[2], ["S2", "M", 0, 0, 2, 3, 1, "—"]);
  assert.deepEqual(r.tables[2].rows.map(t => t[6]), ["C2 1コマ", "—", "C2 1コマ、C1 1コマ", "—", "—"]);
  assert.equal(r.events.find(e => e.title.includes("C3")).date, "2027-05-05");
  assert.deepEqual(values(balance({ absence: "charge" })), ["4 コマ", "3 コマ", "1 コマ"]);
  assert.equal(balance({ history: "" }).tables.length, 2);
});

test("同日有効な契約を当日中に充当し、別コース、開始前、期限後の記録には流用しない", () => {
  const r = balance({
    contracts: "C1 S1 M 2028-02-29 2028-02-29 2",
    history: "R1 S1 M 2028-03-01 1 実施\nR2 S1 M 2028-02-28 1 実施\nR3 S1 E 2028-02-29 1 実施\nR4 S1 M 2028-02-29 1 実施",
    extensions: "", asOf: "2028-03-01",
  });
  assert.deepEqual(values(r), ["0 コマ", "1 コマ", "3 コマ"]);
  assert.deepEqual(r.tables[2].rows.map(t => t[7]), [1, 1, 0, 1]);
  assert.deepEqual(r.tables[2].rows.map(t => t[8]), ["授業日が契約期間外", "契約の登録なし", "—", "授業日が契約期間外"]);
  assert.equal(balance({ history: "R S1 M 2027-04-10 8 実施" }).tables[2].rows[0][8], "有効な契約の残数不足");
  assert.equal(r.events, undefined);
});

test("契約延長で過去の不足も再計算し、不正な延長や重複記録を拒否", () => {
  assert.deepEqual(values(balance({ extensions: "C4 2027-04-22" })), ["7 コマ", "0 コマ", "0 コマ"]);
  assert.throws(() => balance({ extensions: "C1 2027-02-28" }), /最終期限/);
  assert.throws(() => balance({ contracts: "C1 S1 M 2027-04-10 2027-04-09 4" }), /開始日/);
  assert.throws(() => balance({ history: "R S1 M 2027-04-20 1 実施\nR S1 M 2027-04-20 1 取消" }), /重複/);
  assert.throws(() => balance({ history: "R S1 M 2027-04-23 1 実施" }), /集計日/);
  assert.throws(() => balance({ history: "R S1 M 2027-04-10 0.5 欠席" }), /コマ数/);
});

test("新旧名簿をIDで照合し、同じ人数でも流入と流出を別に数える", () => {
  const r = roster();
  assert.deepEqual(values(r), ["5 人", "4 人", "1 人"]);
  const changes = report(r, "ID別の変更と予定との差");
  assert.deepEqual(changes.map(t => t[1]), ["クラス異動", "継続", "卒業候補", "継続", "退塾・転出候補", "新規・転入"]);
  assert.deepEqual(changes.slice(0, 2).map(t => t[8]), ["—", "学年"]);
  assert.deepEqual(report(r, "クラス別の在籍数")[1], ["B", 2, 1, 1, 2, 0]);
  assert.deepEqual(report(r, "学年別の在籍数").find(row => row[0] === "中1"), ["中1", 1, 2, 1]);
});

test("名簿案では学校段階の繰り上がりと卒業、例外、クラス移行を反映", () => {
  assert.deepEqual(roster({ after: "" }).tables[0].rows, [
    ["S1", "中1", "B"], ["S2", "中2", "B"], ["S4", "高2", "D"], ["S5", "中3", "B"],
  ]);
  const input = { before: "AB 中3 X\nCD 高3 Y", after: "", exceptions: "", moves: "" };
  assert.deepEqual(roster(input).tables[0].rows, [["AB", "高1", "X"]]);
  assert.deepEqual(roster({ ...input, promotion: "stay" }).tables[0].rows, [["AB", "中3", "X"], ["CD", "高3", "Y"]]);
  assert.deepEqual(values(roster({ ...input, after: "-" })), ["2 人", "0 人", "0 人"]);
  assert.deepEqual(values(roster({ ...input, before: "-", after: "AB 小1 X" })), ["0 人", "1 人", "0 人"]);
});

test("名簿の重複、不正学年、存在しない移行元や例外を拒否", () => {
  assert.throws(() => roster({ before: "S1 小1 B\nＳ１ 小2 C" }), /重複/);
  assert.throws(() => roster({ after: "S1 中4 A" }), /学年/);
  assert.throws(() => roster({ moves: "Q Z" }), /旧クラス/);
  assert.throws(() => roster({ exceptions: "ZZ 中1" }), /一覧/);
  assert.throws(() => roster({ before: "-", after: "-" }), /1人/);
});

test("担当可能な講師が限られる生徒のため、先に割り当てた生徒を再配置できる", () => {
  const r = match({
    teachers: "T1 小1 高3 数学/英語 1\nT2 小1 高3 数学 1",
    students: "S1 中1 数学 T1\nS2 中1 数学/英語", exclusions: "", fixed: "",
  });
  assert.deepEqual(r.tables[0].rows.map(t => t[4]), ["T2", "T1"]);
  assert.deepEqual(values(r), ["2 人", "0 人", "0 人"]);
});

test("担当上限・固定・除外、未割当の理由、継続優先と既存人数の扱い", () => {
  const r = match();
  assert.deepEqual(values(r), ["5 人", "1 人", "2 人"]);
  assert.deepEqual(r.tables[0].rows.map(t => t[4]), ["T2", "T1", "T2", "T3", "T1", "—"]);
  assert.match(r.tables[0].rows[5][5], /全科目/);
  assert.deepEqual(r.tables[1].rows.map(row => row[4]), [3, 2, 2]);
  const base = { teachers: "T1 中1 中3 数学 2 1\nT2 中1 中3 数学 1", students: "S1 中2 数学", fixed: "", exclusions: "" };
  assert.equal(match(base).tables[0].rows[0][4], "T2");
  assert.equal(match({ ...base, students: "S1 中2 数学 T1" }).tables[0].rows[0][4], "T1");
  assert.match(match({ ...base, exclusions: "S1 T1\nS1 T2" }).tables[0].rows[0][5], /全員除外/);
  assert.match(match({ ...base, students: "S1 高1 数学" }).tables[0].rows[0][5], /対象学年/);
});

test("固定の条件違反・上限超過、学年の逆転、科目の空欄を拒否", () => {
  assert.throws(() => match({ fixed: "S4 T1" }), /除外/);
  assert.throws(() => match({ fixed: "S6 T1" }), /学年・科目/);
  assert.throws(() => match({ fixed: "S4 T3\nS5 T3" }), /上限/);
  assert.throws(() => match({ teachers: "T1 高1 中2 数学 1" }), /逆順/);
  assert.throws(() => match({ students: "S 中1 数学//英語" }), /科目/);
  assert.throws(() => match({ teachers: "T 中1 中3 数学 Infinity 1" }), /上限/);
});

test("3人×2講師の全64通りの除外条件で、最大人数・継続数・負担の最適性を全探索と照合", () => {
  const prev = ["T1", "T2", "-"];
  for (let mask = 0; mask < 64; mask++) {
    const exclusions = [];
    for (let k = 0; k < 6; k++) if ((mask >> k) & 1) exclusions.push("S" + (k >> 1) + " T" + (k % 2 + 1));
    const r = match({
      teachers: "T1 中1 高3 英語 3 1\nT2 中1 高3 英語 2",
      students: prev.map((id, i) => "S" + i + " 中2 英語 " + id).join("\n"),
      exclusions: exclusions.join("\n"), fixed: "",
    });
    const objective = choices => {
      let assigned = 0, kept = 0;
      const loads = { T1: 1, T2: 0 };
      for (const [i, t] of choices.entries()) {
        if (!t) continue;
        if (exclusions.includes("S" + i + " " + t)) return -Infinity;
        if (++loads[t] > (t === "T1" ? 3 : 2)) return -Infinity;
        assigned++;
        if (prev[i] === t) kept++;
      }
      return assigned * 100 + kept * 20 - loads.T1 ** 2 - loads.T2 ** 2;
    };
    let best = -Infinity;
    const options = [null, "T1", "T2"];
    for (const a of options) for (const b of options) for (const c of options) best = Math.max(best, objective([a, b, c]));
    assert.equal(objective(r.tables[0].rows.map(row => row[4] === "—" ? null : row[4])), best, "除外条件 " + mask);
  }
});

test("開校曜日、休校と臨時開校、変更後の担当、代理実施を反映し予定は開始単位でまとめる", () => {
  const r = checks();
  assert.deepEqual(values(r), ["3 / 15 件", "1 件", "1 件"]);
  const rows = r.tables[0].rows;
  assert.equal(rows.some(row => row[0] === "2027-04-07"), false);
  assert.equal(rows.at(-1)[0], "2027-04-11");
  assert.equal(rows[1][7], "代理完了");
  assert.deepEqual(r.tables[1].rows[2], ["T3", 1, 0, 0, 0, 1, 1]);
  assert.equal(r.events.length, 9);
  assert.equal(r.events[0].start, "22:00");
  assert.match(r.events[2].description, /T3 K2/);
  assert.equal(r.tasks.length, 12);
});

test("隔週は開始日を含む月曜始まりの週から、第n曜日は暦月で数える", () => {
  const r = checks({
    from: "2027-04-07", to: "2027-05-14", checks: "K1 開校 備品 隔週木 T1\nK2 閉校 掲示 第2木 T2",
    closed: "", extraDays: "", changes: "", log: "", openAt: "", closeAt: "",
  });
  const dates = id => r.tables[0].rows.filter(x => x[3] === id).map(x => x[0]);
  assert.deepEqual(dates("K1"), ["2027-04-08", "2027-04-22", "2027-05-06"]);
  assert.deepEqual(dates("K2"), ["2027-04-08", "2027-05-13"]);
  assert.ok(r.events.every(e => !e.start));
});

test("全件完了、存在しない点検・未来日の記録、二重登録、休校と開校の矛盾を検証", () => {
  const done = checks({ to: "2027-04-05", closed: "", extraDays: "", changes: "", checks: "K1 開校 清掃 毎日 T1", log: "2027-04-05 K1 T1" });
  assert.equal(done.events, undefined);
  assert.equal(done.tasks, undefined);
  assert.throws(() => checks({ log: "2027-04-07 K1 T1" }), /予定がありません/);
  assert.throws(() => checks({ log: "2027-04-10 K1 T1" }), /確認日/);
  assert.throws(() => checks({ log: "2027-04-05 K1 T1\n2027-04-05 K1 T2" }), /重複/);
  assert.throws(() => checks({ closed: "2027-04-11" }), /両方/);
  assert.throws(() => checks({ days: "月水水金" }), /曜日/);
  assert.throws(() => checks({ closeAt: "12:30" }), /時刻/);
  assert.throws(() => checks({ to: "2027-12-01" }), /93日/);
});

test("小口現金は入出金・過去の実査を日付順に集計して差額の変化を追跡する", () => {
  const r = cash();
  assert.deepEqual(values(r), ["12,930 円", "12,920 円", "-10 円"]);
  assert.deepEqual(r.tables[0].rows.at(-1), ["2027-04-03", 12930, 12920, -10, -10, "現金不足"]);
  assert.deepEqual(r.tables[2].rows[0], ["文具", 0, 1750, -1750, 0]);
  assert.match(r.tasks[1], /V3 の証憑/);
  const reversed = cash({ past: "2027-04-02 14440\n2027-04-01 9455" });
  assert.deepEqual(reversed.tables[0].rows.map(row => row[4]), [5, -15, 0]);
});

test("同日取引の負残高、保管額の上下限、取引なしでの0円・二千円札を扱う", () => {
  const base = { opening: "0", transactions: "", cash: "1 0", past: "" };
  const empty = cash(base);
  assert.equal(empty.tables.length, 2);
  assert.match(empty.tasks[0], /補充/);
  const over = cash({ ...base, cash: "２０００　２", high: "1000", low: "0" });
  assert.equal(over.metrics[1][1], "4,000 円");
  assert.match(over.tasks[1], /上限/);
  const r = cash({ ...base, transactions: "V1 2027-04-01 出金 教材 100\nV2 2027-04-01 入金 補充 100", low: "0" });
  assert.equal(r.tables[1].rows[0][5], -100);
  assert.match(r.tasks[0], /マイナス/);
  assert.equal(r.tables[0].rows[0][5], "一致");
});

test("不正な金種、重複、期間外の仕訳、整数以外の金額、保管額条件の矛盾を拒否", () => {
  assert.throws(() => cash({ cash: "200 2" }), /金種/);
  assert.throws(() => cash({ cash: "50 1\n050 1" }), /重複/);
  assert.throws(() => cash({ past: "2027-04-03 100" }), /前日/);
  assert.throws(() => cash({ transactions: "V1 2027-04-04 入金 教材 10" }), /期間外/);
  assert.throws(() => cash({ high: "100" }), /下限/);
  for (const amount of ["-1", "1.5", "Infinity", "1e-400", "0"]) {
    assert.throws(() => cash({ transactions: "V1 2027-04-02 出金 教材 " + amount }), /金額/);
  }
});

test("表の貼り付けでタブとカンマに対応し、空欄、実名、内部の空行、行数超過を拒否", () => {
  assert.equal(cash({ cash: "１０００\t３\n500,2" }).metrics[1][1], "4,000 円");
  assert.throws(() => balance({ history: "R1,S1,,2027-04-01,1,実施" }), /空欄/);
  assert.throws(() => roster({ after: "匿名 小1 A" }), /英数字/);
  assert.throws(() => cash({ cash: "10 1\n\n5 2" }), /空行/);
  assert.throws(() => roster({ after: "S 小1 A\n".repeat(251) }), /250行/);
});
