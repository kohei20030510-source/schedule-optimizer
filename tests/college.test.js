"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/college.js");
const { scheduleICS } = require("../studios/calendar.js");

function run(id, updates = {}) {
  const t = tools.find(tool => tool.id === id);
  return t.run(Object.freeze({ ...t.example, ...updates }));
}

test("履修・研究の全8件で入力例と詳細設定の初期値が使え、空欄の必須項目を拒否する", () => {
  assert.equal(tools.length, 8);
  for (const t of tools) {
    assert.deepEqual([...t.fields, ...t.advanced].map(f => f.key), Object.keys(t.example));
    const defaults = Object.fromEntries(t.advanced.map(f => [f.key, f.initial ?? f.options?.[0][0] ?? ""]));
    for (const data of [run(t.id), run(t.id, defaults)]) {
      assert.ok(data.title && data.tables.length);
      assert.doesNotMatch(JSON.stringify(data), /NaN|Infinity|undefined/);
      for (const { title, headers, rows } of data.tables) {
        assert.ok(title && headers.length && rows.length);
        for (const row of rows) {
          assert.equal(row.length, headers.length);
          assert.ok(row.every(cell => typeof cell === "string" || Number.isFinite(cell)));
        }
      }
      if (data.tasks) assert.equal(data.tasks.length, new Set(data.tasks).size);
    }
    for (const { key } of t.fields) assert.throws(() => run(t.id, { [key]: "" }), undefined, `${t.id} / ${key}`);
  }
});

test("卒業単位は算入上限を適用し、区分不足と総数不足を二重に足さない", () => {
  const result = run("credits-audit");
  assert.deepEqual(result.tables[0].rows, [
    ["修得済のみ", 100, 20, 10, 20, 2],
    ["履修中も修得", 108, 12, 4, 12, 2],
    ["追加予定も修得", 116, 4, 2, 4, 1],
  ]);
  assert.deepEqual(result.tables[1].rows[1], ["教養", 20, 24, 24, 24, 0, 4]);
  const testCase = { total: "0.3", credits: "基礎,0.3,0.1,0.2\n自由,0,1,0", planned: "", compulsory: "" };
  const cases = run("credits-audit", testCase).tables[0].rows;
  assert.equal(cases[0][4], 0.2);
  assert.equal(cases[1][4], 0);
  assert.match(run("credits-audit", { ...testCase, credits: "基礎,0,0,0,0.1" }).title, /届きません/);
});

test("単位区分の矛盾、重複、未知の区分、桁数、必修の状態を検証する", () => {
  for (const credits of ["A,4,0,0,3", "A,1,0,0\nA,1,0,1", "A,0,0.001,0", "A,1,-1,2", "A,1,Infinity,0"]) {
    assert.throws(() => run("credits-audit", { credits, planned: "" }));
  }
  assert.throws(() => run("credits-audit", { planned: "未登録,1" }), /区分/);
  assert.throws(() => run("credits-audit", { compulsory: "研究,見込み" }), /状態/);
});

test("目標科目から逆にたどり、修得済み科目と無関係な科目を外し、開講待ちを挿入する", () => {
  const changes = { courses: "C,後期,A|B\nA,前期,-\nB,後期,-\nD,毎期,-", done: "A", goals: "C", firstTerm: "後期" };
  const plan = run("prerequisites", changes);
  assert.deepEqual(plan.tables[0].rows, [[1, "後期", "B", "―"], [2, "前期", "開講待ち", "―"], [3, "後期", "C", "期限外"]]);
  assert.deepEqual(plan.tables[2].rows.at(-1), ["C", "後期", "B", "A"]);
  assert.equal(run("prerequisites", { ...changes, done: "C" }).tasks.length, 0);
  assert.equal(run("prerequisites", { ...changes, done: "", goals: "A|B" }).tasks.length, 2);
});

test("前提が循環する場合は経路を示し、未登録の前提・重複・開講時期の誤りを拒否する", () => {
  assert.throws(() => run("prerequisites", { courses: "A,毎期,B\nB,後期,A", goals: "", done: "" }), /A → B → A/);
  for (const courses of ["A,前期,B", "A,前期,-\nA,後期,-", "A,夏学期,-", "A,毎期,A"]) {
    assert.throws(() => run("prerequisites", { courses, goals: "", done: "" }));
  }
});

test("引用番号の範囲と重複、見出し以降の除外、貼り付け前の行番号を確認する", () => {
  const result = run("citation-check", { firstLine: "11" });
  assert.deepEqual(result.tables[0].rows, [
    ["2", "識別子重複", 11, 2], ["3", "文献情報なし", 12, 0], ["4", "本文未引用", "―", 1],
  ]);
  assert.deepEqual(result.tables[1].rows[1], ["2", 2, "11、12", "調査票の設計例\n分析記録 B"]);
  const body = "先行結果[1–3]と[1]。";
  const aligned = run("citation-check", { body, references: "1,A,B\n2,C\n3,D", stopAt: "" });
  assert.equal(aligned.tasks.length, 0);
  assert.deepEqual(aligned.tables[0].rows[0], ["1", 2, "1", "A,B"]);
  const shifted = run("citation-check", { body: "\n\n研究方法[1]", references: "1,分析記録", stopAt: "" });
  assert.equal(shifted.tables[0].rows[0][2], "3");
});

test("LaTeXと文字識別子の引用は大文字と小文字を区別し、異常な番号範囲を拒否する", () => {
  const info = { references: "A1,実験記録\nB2,調査例", stopAt: "" };
  assert.equal(run("citation-check", { ...info, style: "latex", body: "\\cite{A1,B2}" }).tasks.length, 0);
  assert.equal(run("citation-check", { ...info, style: "key", body: "[a1,B2]" }).tasks.length, 2);
  for (const body of ["[0]", "[5-2]", "[1-300]", "[1,,2]", "[1-200]".repeat(16)]) {
    assert.throws(() => run("citation-check", { body, stopAt: "" }));
  }
  assert.throws(() => run("citation-check", { stopAt: "不一致" }), /見出し/);
});

test("クリティカルパスの前進・後退計算と担当の重複、土日と休みをまたぐ完了日を検算する", () => {
  const result = run("critical-path");
  assert.match(result.text, /設計 → 調査 → 執筆 → 校正/);
  assert.deepEqual(result.tables[0].rows[2], ["作図", "B", "2027-04-06", "2027-04-07", "2027-04-07", 1, "―"]);
  assert.deepEqual(result.tables[1].rows, [["B", "調査", "作図", "2027-04-06"]]);
  assert.equal(result.events.at(-1).date, "2027-04-14");
  assert.equal(scheduleICS("critical-path", result.events, 123).match(/BEGIN:VEVENT/g).length, 5);
  const equal = run("critical-path", { jobs: "A,X,1,-\nB,Y,1,-\nC,Z,1,A|B", deadline: "2027-04-05" });
  assert.ok(equal.tables[0].rows.every(row => row[5] === 0));
  assert.equal(equal.metrics[2][1], "-1 日");
});

test("工程表の循環、無効日、休み過多、作業日数、担当IDを検証する", () => {
  for (const changes of [{ jobs: "A,X,1,B\nB,Y,1,A" }, { jobs: "A,X,0,-" }, { jobs: "A,実名,3,-" },
    { start: "2027-02-29" }, { skip: "日月火水木金土" }, { holidays: "2027-09-31" }, { start: "9999-12-31" }]) {
    assert.throws(() => run("critical-path", changes));
  }
});

test("発表の実演は短縮せず、原稿を読む秒数に比例して調整する", () => {
  const base = { minutes: "4", reserve: "1", buffer: "0", sections: "導入,300,1:30,60\n実演,0,30,30\n結論,600,2:00,120" };
  const result = run("talk-rehearsal", base);
  assert.deepEqual(result.tables[0].rows.map(row => [row[2], row[5], row[6]]), [
    ["0分50秒", 250, 50], ["0分30秒", 0, 0], ["1分40秒", 500, 100],
  ]);
  assert.deepEqual(result.tables[1].rows, [[1, "4分00秒", 60], [2, "3分30秒", 30]]);
  assert.equal(run("talk-rehearsal", { ...base, pace: "slowest" }).metrics[1][1], "4分00秒");
  assert.equal(run("talk-rehearsal", { ...base, sections: "実演,0,180" }).tasks.length, 0);
  for (const sections of ["A,500,1:61", "A,10,60,60\nB,10,30", "A,0,181", "A,10,0", "A,-5,10"]) {
    assert.throws(() => run("talk-rehearsal", { ...base, sections }));
  }
});

test("定期の比較は通常往復、休みの日の片道追加、区間外料金、月境界を含む", () => {
  const base = { start: "2024-02-28", end: "2024-03-01", weekdays: "水木金", fare: "200", price: "750",
    uncovered: "50", absent: "2024-02-29", extraTrips: "2024-02-29,1" };
  const result = run("commuter-pass", base);
  assert.match(result.title, /同額/);
  assert.deepEqual(result.metrics.map(row => row[1]), ["5 回", "片道5回", "2024-03-01"]);
  assert.deepEqual(result.tables[1].rows, [["2024-02", 3, 600, 150], ["2024-03", 2, 400, 100]]);
  assert.equal(run("commuter-pass", { ...base, uncovered: "200" }).metrics[1][1], "到達不可");
  assert.match(run("commuter-pass", { ...base, extraTrips: "", weekdays: "土" }).title, /都度払い/);
  for (const bad of [{ end: "2024-02-27" }, { uncovered: "201" }, { absent: "2024-03-02" }, { extraTrips: "2024-03-01,-1" }]) {
    assert.throws(() => run("commuter-pass", { ...base, ...bad }));
  }
});

test("立替は按分後の端数を配り、既払送金と予算を反映する", () => {
  const result = run("expense-split");
  assert.deepEqual(result.tables[0].rows, [["A", "B", 634], ["C", "B", 156]]);
  assert.equal(result.metrics[3][1], "980 円");
  const small = { expenses: "材料,A,2,全員", transfers: "" };
  const equal = run("expense-split", small);
  assert.deepEqual(equal.tables[1].rows.map(row => row[2]), [1, 1, 0]);
  const paid = run("expense-split", { ...small, transfers: "B,A,1" });
  assert.equal(paid.tasks.length, 0);
  const excess = run("expense-split", { ...small, transfers: "B,A,2" });
  assert.deepEqual(excess.tables[0].rows, [["A", "B", 1]]);
});

test("立替案の送金を適用すると各参加者の残高がゼロになる", () => {
  for (let amount = 1; amount <= 75; amount++) {
    const expenses = `備品,B,${amount},B*3|C*2|A\n調査,C,37,A|B`;
    const result = run("expense-split", { expenses, transfers: "C,A,10" });
    const balances = new Map(result.tables.find(t => t.title === "参加者別の精算").rows.map(row => [row[0], row[4]]));
    for (const [from, to, cost] of result.tables.find(t => t.title === "これからの送金案")?.rows || []) {
      balances.set(from, balances.get(from) + cost);
      balances.set(to, balances.get(to) - cost);
    }
    assert.deepEqual([...balances.values()], [0, 0, 0]);
  }
  for (const expenses of ["材料,A,0,B", "材料,D,10,B", "材料,A,10,B*0", "材料,A,10,B*2|B", "材料,A,2.5,全員"]) {
    assert.throws(() => run("expense-split", { expenses }));
  }
});

test("複数回答は該当なしを有効人数に残し、無回答を外し、同時選択を数える", () => {
  const result = run("survey-cross");
  assert.deepEqual(result.tables[0].rows[0], ["全体", 6, 5, 1, 1, 9]);
  assert.deepEqual(result.tables[1].rows[0], ["本", 3, 1, 2]);
  assert.deepEqual(result.tables[2].rows[0], ["本", "60%", "33.3%", "100%"]);
  assert.deepEqual(result.tables[1].rows.at(-1), ["その他", 0, 0, 0]);
  assert.equal(result.tables[3].rows.length, 3);
  assert.ok(result.tables[3].rows.every(row => row[2] === 2 && row[3] === "40%"));
  assert.doesNotMatch(JSON.stringify(result), /P0[1-6]/);
  const shares = run("survey-cross", { denominator: "choices" });
  assert.deepEqual(shares.tables[2].rows[0], ["本", "33.3%", "25%", "40%"]);
});

test("回答ゼロの割合は未定義とし、回答の重複や未知の選択肢を検出する", () => {
  assert.equal(run("survey-cross", { answers: "A,G,?" }).tables[2].rows[0][1], "―");
  assert.equal(run("survey-cross", { answers: "A,G,-" }).tables[2].rows[0][1], "0%");
  for (const answers of ["A,G,本\nA,H,動画", "A,G,動画|動画", "A,G,音声", "A,G,?|本", "A,G,"]) {
    assert.throws(() => run("survey-cross", { answers }));
  }
});
