"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/office.js");

const [invoice, stock, loan, trial, application, waitlist, print, form] =
  tools.map(t => (changed = {}) => t.run({ ...t.example, ...changed }));

test("全8本の例・詳細項目なし・必須入力の空欄", () => {
  assert.equal(tools.length, 8);
  for (const t of tools) {
    const fields = [...t.fields, ...t.advanced];
    assert.deepEqual(Object.keys(t.example), fields.map(f => f.key));
    const basic = Object.fromEntries(t.fields.map(f => [f.key, t.example[f.key]]));
    const blankExtras = Object.fromEntries(t.advanced.map(f => [f.key, ""]));
    assert.deepEqual(t.run(basic), t.run({ ...basic, ...blankExtras }));
    const result = t.run(Object.freeze({ ...t.example }));
    assert.ok(result.tables.length >= 2);
    assert.ok(result.tasks.length > 0 && result.tasks.length <= 500);
    for (const table of result.tables) {
      assert.ok(table.rows.length);
      for (const row of table.rows) {
        assert.equal(row.length, table.headers.length);
        assert.ok(row.every(c => typeof c === "string" || Number.isFinite(c)));
      }
    }
    for (const f of t.fields.filter(f => !f.optional)) {
      assert.throws(() => t.run({ ...t.example, [f.key]: "" }), /[ぁ-ん一-龠]/);
    }
  }
});

test("個別指定を先に充当し、指定なしの入金は同一生徒の請求に期限順で分割する", () => {
  const r = invoice();
  assert.deepEqual(r.metrics.map(x => x[1]), ["19,000 円", "5,000 円", "500 円"]);
  assert.deepEqual(r.tables[2].rows.map(([id, , bill, , n]) => [id, bill, n]),
    [["P02", "B01", 1000], ["P03", "B03", 9000], ["P01", "B01", 7000], ["P01", "B02", 2000]]);
  assert.equal(r.tables[1].rows[0][3], 500);
  assert.equal(invoice({ payments: "" }).tables[0].rows[0][6], "2日超過");
  assert.equal(invoice({ allocation: "" }).metrics[2][1], "9,500 円");
});

test("不明な請求番号と請求先相違を保留し、重複・未来日・不正な金額を拒否", () => {
  const p = "P01 S01 2027-04-10 2000 ";
  const r = invoice({ payments: p + "B03\nP02 S01 2027-04-10 550 XX" });
  assert.deepEqual(r.tables[1].rows.map(row => row[4]), ["生徒IDが不一致", "請求IDが未登録"]);
  assert.throws(() => invoice({ payments: p + "B01\n" + p + "B02" }), /重複/);
  assert.throws(() => invoice({ payments: "P1 S1 2027-04-13 20" }), /基準日/);
  for (const bad of ["NaN", "Infinity", "-10", "0", "0.5", "1e-500"]) {
    assert.throws(() => invoice({ invoices: "B1 S1 2027-04-13 " + bad }), /金額/);
  }
});

test("在庫は取置・発注残・予備・ロットを反映し、納品前不足と予算超過を分ける", () => {
  const r = stock();
  assert.deepEqual(r.tables[0].rows[0], ["M01", 2, 5, 10, 800, 8000]);
  assert.deepEqual(r.tables[1].rows[1], ["E01", 3, 10, "2027-04-05", 3, 2]);
  assert.match(r.text, /1,000 円超過/);
  const direct = stock({ leadDays: "0", items: "A 1 2 1 20 4", incoming: "", reserve: "0" });
  assert.deepEqual(direct.tables[0].rows[0], ["A", 1, 4, 4, 20, 80]);
});

test("納品前だけ不足する場合も注意を示し、予測期間外の入荷を拒否", () => {
  const r = stock({ items: "A 0 0 7 50 1", incoming: "A 2027-04-08 30" });
  assert.match(r.title, /納品前に不足/);
  assert.deepEqual(r.tables[0].rows[0], ["A", 0, 30, "2027-04-02", 6, 9]);
  assert.equal(r.events, undefined);
  assert.throws(() => stock({ incoming: "M01 2027-04-23 1" }), /入荷日/);
  assert.throws(() => stock({ items: "M01 1 2 3 4 0" }), /発注単位/);
});

test("返却済みの延滞と現在の延滞を区別し、延長後の期限を使用", () => {
  const r = loan();
  assert.deepEqual(r.tables[0].rows[0], ["S02", 2, 1, "2027-04-09", "BK2、TB1"]);
  assert.deepEqual(r.tables[1].rows[0].slice(-2), ["返却済み", 1]);
  assert.deepEqual(r.events.map(e => e.date), ["2027-04-14", "2027-04-21"]);
  assert.throws(() => loan({ returns: "L01 2027-04-09" }), /重複/);
  assert.throws(() => loan({ extensions: "L04 2027-04-10" }), /元の期限/);
  assert.throws(() => loan({ returns: "L01 2027-03-31" }), /返却日/);
});

test("同じ備品を当日返却して再貸出した場合は入力順に依存しない", () => {
  const r = loan({ loans: "L2 B1 S2 2027-04-01 2027-04-02\nL1 B1 S1 2027-04-01 2027-04-01",
    returns: "L2 2027-04-02\nL1 2027-04-01", extensions: "" });
  assert.equal(r.metrics[2][1], "2 件");
  assert.equal(r.tasks, undefined);
  assert.equal(r.events, undefined);
});

test("体験後の連絡・担当別入塾数・対応前の問い合わせを集計", () => {
  const r = trial();
  assert.deepEqual(r.tables[0].rows[0], ["Q02", "T1", "英語", "体験済み", "体験後の連絡", "2027-04-12", "本日"]);
  assert.deepEqual(r.tables[1].rows[0], ["T1", 2, 2, 1, 1]);
  assert.equal(trial({ history: "", contactDays: "0" }).tasks.length, 4);
});

test("予約日の変更・取消と未実施を扱い、終了後の履歴や不整合を拒否", () => {
  const base = { leads: "Q1 2027-04-01 英語 T1", history: "Q1 2027-04-02 予約 2027-04-14\nQ1 2027-04-05 変更 2027-04-11" };
  assert.equal(trial(base).tables[0].rows[0][4], "実施状況の確認");
  const cancelled = trial({ ...base, history: base.history + "\nQ1 2027-04-10 取消" });
  assert.equal(cancelled.events[0].date, "2027-04-13");
  assert.throws(() => trial({ ...base, history: "Q1 2027-04-02 取消" }), /予約状態/);
  assert.throws(() => trial({ ...base, history: "Q1 2027-04-02 見送り\nQ1 2027-04-03 連絡" }), /終了後/);
  assert.throws(() => trial({ ...base, history: "Q1 2027-04-02 予約" }), /体験日/);
  assert.throws(() => trial({ ...base, history: base.history + "\nQ1 2027-04-12 実施" }), /予約日/);
});

test("出願期限は動かさず準備日から土日・指定日を除外し、前提の進捗を参照", () => {
  const r = application();
  assert.deepEqual(r.tables[0].rows[2].slice(3), ["2027-01-13", "時刻要確認", "必着", "2027-01-07", "前提あり"]);
  assert.equal(r.events[0].start, "15:00");
  assert.ok(!r.events.some(e => e.title.includes("D01")));
  assert.throws(() => application({ links: "D02 D01\nD03 D02\nD01 D03" }), /循環/);
  assert.throws(() => application({ completed: "D02" }), /未完了の前提/);
  assert.throws(() => application({ offDays: "日月火水木金土" }), /週に1日/);
});

test("締切時刻ちょうどは本日期限、過ぎたら期限経過、時刻不明は終日表示", () => {
  const base = { asOf: "2027-01-08", atTime: "15:00" };
  assert.equal(application(base).tables[0].rows[1][7], "本日期限");
  assert.equal(application({ ...base, atTime: "15:01" }).tables[0].rows[1][7], "期限経過");
  assert.equal(application({ asOf: "2027-01-13", atTime: "23:59" }).tables[0].rows[2][7], "本日期限");
  assert.throws(() => application({ atTime: "24:00" }), /24時間/);
});

test("講座ごとに受付順を守り、取消や定員追加による繰り上げを計算", () => {
  const r = waitlist();
  assert.deepEqual(r.tables[1].rows, [["C01", "A04", 1, "2027-07-10"], ["C02", "A01", 1, "2027-07-10"]]);
  const declined = waitlist({ cancellations: "C01 A02\nC01 A04" });
  assert.deepEqual(declined.tables[1].rows[0], ["C01", "A05", 2, "2027-07-10"]);
  const zero = waitlist({ courses: "C1 0", entries: "C1 A", cancellations: "", newLimits: "" });
  assert.deepEqual(zero.tables[0].rows[0], ["C1", 0, 0, 0, 1, 0, 0]);
  assert.equal(zero.events, undefined);
});

test("同一講座への二重申込、二重取消、継続者を待機に戻す減員を防ぐ", () => {
  assert.throws(() => waitlist({ entries: "C01 A1\nC01 A1" }), /重複/);
  assert.throws(() => waitlist({ cancellations: "C01 A01\nC01 A01" }), /二重取消/);
  assert.throws(() => waitlist({ newLimits: "C01 0" }), /受講者数/);
});

test("奇数ページ資料は部ごとに空白を確保し、追加購入数と予算残を比較", () => {
  const r = print();
  assert.deepEqual(r.tables[0].rows, [["片面", 245, 712, 196, 908, 1, -8], ["両面", 142, 712, 113.6, 826, 0, 74]]);
  assert.deepEqual(r.tables[1].rows[0], ["P01", 32, 128, 32, 160, 96, 32]);
});

test("印刷代と用紙代を合算してから丸め、印刷面の矛盾や不正な単価を拒否", () => {
  const r = print({ jobs: "P1 1 1 0", mono: "０．２９", paper: ".21", extra: "0", stock: "0", budget: "0" });
  assert.deepEqual(r.tables[0].rows[0], ["片面", 1, 0.29, 0.21, 1, 1, -1]);
  assert.throws(() => print({ jobs: "P1 1 1 2" }), /カラーページ/);
  assert.throws(() => print({ paper: "0.005" }), /小数第2位/);
});

test("配布対象をクラスで限定し、受理、未提出、不備、未確認、未配布を区別", () => {
  const r = form();
  assert.deepEqual(r.tables[0].rows[0].slice(2), [4, 1, 1, 0, 1, 1, "25%"]);
  assert.deepEqual(r.tables[0].rows[1].slice(2), [2, 0, 1, 1, 0, 0, "0%"]);
  assert.equal(form({ log: "" }).tasks.length, 4);
  assert.equal(form({ remind: "0" }).tasks.length, 3);
  assert.equal(form({ log: "F1 S01 2027-04-12 -", asOf: "2027-04-17" }).tables[1].rows[0][7], "期限経過");
});

test("対象外の提出、回収日の逆転、未回収の受理や二重記録を防ぐ", () => {
  assert.throws(() => form({ log: "F2 S03 2027-04-01 -" }), /対象のクラス/);
  assert.throws(() => form({ log: "F1 S01 2027-04-01 2027-03-31" }), /配布日/);
  assert.throws(() => form({ log: "F1 S01 2027-04-01 - 受理" }), /確認結果/);
  assert.throws(() => form({ log: "F1 S01 2027-04-01 -\nF1 S01 2027-04-02 -" }), /重複/);
});

test("表の貼り付けはタブ、カンマ、全角を処理し、列抜け、空行、行数超過を拒否", () => {
  const r = invoice({ invoices: "Ｂ０１\tＳ０１\t２０２７－０４－１０\t８０００", payments: "P1,S01,2027-04-05,500,B01" });
  assert.equal(r.tables[0].rows[0][5], 7500);
  assert.throws(() => invoice({ invoices: "B01,,2027-04-10,8000" }), /列/);
  assert.throws(() => loan({ loans: "L1 B1 T1 2027-04-01 2027-04-01\n\nL2 B2 T2 2027-04-01 2027-04-01" }), /空行/);
  assert.throws(() => print({ jobs: "P1 1 1 0\n".repeat(101) }), /100行/);
  assert.throws(() => print({ jobs: "=P1 1 1 0" }), /英数字/);
});

test("桁区切りのある入金額を請求IDに振り分けない", () => {
  const data = { invoices: "000 S01 2027-04-04 8000", asOf: "2027-04-03", allocation: "hold" };
  for (const payments of ["P01\tS01\t2027-04-01\t8,000", "P01,S01,2027-04-01,8,000", "P01 S01 2027-04-01 8,000"]) {
    assert.throws(() => invoice({ ...data, payments }), /金額|列/);
  }
  const valid = invoice({ ...data, payments: "P01\tS01\t2027-04-01\t8000\t000" });
  assert.equal(valid.metrics[0][1], "8,000 円");
});
