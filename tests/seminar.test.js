"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/seminar.js");
const project = require("../workshops/project.js");
const { csv } = require("../export.js");

const [plans, figures, diff, review, survey] =
  tools.map(t => (updates = {}) => t.run(Object.freeze({ ...t.example, ...updates })));

test("大学向け5本の例・詳細設定なし・入力検証と共通画面での再計算", () => {
  assert.equal(tools.length, 5);
  for (const t of tools) {
    const basic = Object.fromEntries(t.fields.map(f => [f.key, t.example[f.key]]));
    const blank = Object.fromEntries(t.advanced.map(f => [f.key, ""]));
    assert.deepEqual(t.run(basic), t.run({ ...basic, ...blank }));
    assert.deepEqual(Object.keys(t.example), [...t.fields, ...t.advanced].map(f => f.key));
    for (const f of t.fields) assert.throws(() => t.run({ ...t.example, [f.key]: "" }), /[ぁ-ん一-龠]/);
    const result = t.run(t.example);
    assert.deepEqual(project.execute(project.integrated(t, "seminar"), project.frame(t.example, "", 123)), result);
    assert.ok(result.title && result.metrics.length && result.tables.length >= 2);
    if (result.tasks) {
      assert.ok(result.tasks.length <= 500);
      assert.equal(new Set(result.tasks).size, result.tasks.length);
    }
    for (const { headers, rows } of result.tables) {
      assert.ok(rows.length);
      for (const row of rows) {
        assert.equal(row.length, headers.length);
        assert.ok(row.every(cell => typeof cell === "string" || Number.isFinite(cell)));
      }
    }
  }
});

test("履修候補は複数曜日と連続授業の全時限を押さえ、表示上限を超えても総件数を数える", () => {
  const result = plans({ limit: "1" });
  assert.equal(result.metrics[0][1], "5通り");
  assert.deepEqual(result.tables[0].rows, [[1, 8, 2, 0, 25, "基礎英語・研究演習・情報処理・材料実験"]]);
  assert.deepEqual(result.tables[1].rows.map(row => row[1]), ["月1", "月2", "月3", "水1", "水2", "水3"]);
  assert.match(result.tables[2].rows[0][2], /移動に10分不足/);
  assert.equal(plans({ priority: "wish" }).tables[0].rows[0][4], 28);
  assert.equal(plans({ priority: "days" }).tables[0].rows[1][2], 2);
  assert.equal(plans({ blocked: "水１" }).metrics[0][1], "0通り");
});

test("別校地への移動時間が休憩と同じなら履修でき、1分でも不足すれば外れる", () => {
  const input = { courses: "A,必須,1.5,3,東,月2\nB,選択,2,4,西,月1 水1", minimum: "3.5", maximum: "4", travel: "10" };
  assert.equal(plans(input).tables[1].rows[1][6], 0);
  assert.match(plans({ ...input, travel: "11" }).title, /該当なし/);
  const fewer = plans({ ...input, minimum: "1", blocked: "水1" });
  assert.deepEqual(fewer.tables[0].rows, [[1, 1.5, 1, 0, 3, "A"]]);
  assert.match(plans({ ...input, maximum: "120", minimum: "5" }).title, /該当なし/);
});

test("週間時間割は案ごとに独立し、CSVに別の案を含めず、候補がなければ表示しない", () => {
  const result = plans({ limit: "2" });
  const [first, second] = result.timetable.plans;
  assert.equal(result.timetable.plans.length, 2);
  assert.deepEqual(first.headers, ["時限", "月", "火", "水", "木", "金", "土", "日"]);
  assert.equal(first.rows[0][0], "1限\n09:00〜10:30");
  assert.equal(first.rows[0][1], "基礎英語\n（中央）");
  assert.equal(first.rows[0][1], first.rows[0][3]);
  assert.equal(first.rows[1][1], first.rows[2][1]);
  assert.equal(first.rows[1][5], "");
  assert.equal(second.rows[1][5], "文章表現\n（西）");
  assert.match(csv(first), /材料実験/);
  assert.doesNotMatch(csv(first), /文章表現/);
  assert.match(csv(second), /文章表現/);
  assert.doesNotMatch(csv(second), /材料実験/);
  assert.equal(Object.hasOwn(plans({ blocked: "水1" }), "timetable"), false);
  const weekend = plans({ courses: "=X,必須,1,5,中央,土2 日4", minimum: "1", maximum: "1" });
  assert.equal(weekend.timetable.plans[0].rows[3][7], "=X\n（中央）");
  assert.match(csv(weekend.timetable.plans[0]), /'=X/);
});

test("独立した選択16科目の全組合せと同点時の順位を確かめる", () => {
  const courses = Array.from({ length: 16 }, (_, i) => `C${i},選択,2,5,東,${"月火水木"[Math.floor(i / 4)]}${1 + i % 4}`).join("\n");
  const result = plans({ courses, minimum: "2", maximum: "32", limit: "1", priority: "wish" });
  assert.equal(result.metrics[0][1], "65535通り");
  assert.equal(result.tables[0].rows[0][1], 32);
  assert.equal(plans({ courses, minimum: "2", maximum: "2" }).tables[0].rows[0][5], "C0");
  assert.throws(() => plans({ courses: courses + "\nC16,選択,2,5,東,日1" }), /16/);
});

test("履修条件の逆転、時限や科目の重複、未登録の曜日時限、不正な単位を拒否", () => {
  for (const updates of [{ minimum: "20" }, { minimum: "NaN" }, { maximum: "9.2" }, { travel: "-1" },
    { periods: "1,09:00,10:30\n2,10:00,11:00" }, { periods: "2,08:00,09:00" }, { blocked: "月5" },
    { courses: "A,必須,2,0,東,月1 月1" }, { courses: "A,必須,2,0,東,月1\nA,選択,1,4,東,火2" },
    { courses: "A,任意,1,5,東,日1" }, { courses: "A,選択,1,5,東,金1-2" }]) assert.throws(() => plans(updates));
});

test("挿入した図への仮番号を一括で振り直し、後ろの番号に連鎖させない", () => {
  const result = figures();
  assert.match(result.text, /図2のように/);
  assert.match(result.text, /図3から/);
  assert.deepEqual(result.tables[0].rows[3], ["図2", "改番", 2, "11、12", 1]);
  assert.equal(result.tasks.length, 1);
  const swapped = figures({ captions: "図2:乙\n表１　表題\n図1 甲", body: "図 １・図2・図2と表１", tableStart: "10" });
  assert.equal(swapped.text, "図 ２・図1・図1と表１０");
  assert.equal(swapped.tasks.length, 0);
  assert.deepEqual(swapped.tables[0].rows[0], ["図2", "改番", 2, "10", 1]);
});

test("図表番号の重複や未登録、範囲・枝番があれば不用意に本文を置換しない", () => {
  const result = figures({ captions: "図１ 左\n図1 右", body: "図1と図2" });
  assert.deepEqual(result.tables[0].rows.map(row => row[1]), ["番号重複", "図表一覧にない"]);
  for (const body of ["図1〜3", "図1から図2まで", "表1,2", "図1.2", "図1(a)", "図2-1", "図表1", "図5"]) {
    assert.match(figures({ body }).title, /保留/);
  }
  for (const input of [{ captions: "図2-1 題" }, { captions: "図1" }, { body: "図0" }, { body: "表1".repeat(3001) },
    { firstLine: "1.1" }, { body: "字".repeat(60001) }]) assert.throws(() => figures(input));
});

test("原稿比較は文の追加と削除で後続の行番号がずれても照合し、変更の中心部分を示す", () => {
  const result = diff();
  assert.deepEqual(result.tables[1].rows, [[5, 5, 3, 1, 1, 1]]);
  assert.deepEqual(result.tables[2].rows, [["1-2", "1-2", 6, "中", "9時"]]);
  assert.equal(diff({ display: "changes" }).tables[0].rows.length, 3);
  const data = diff({ older: "導入\n実験の回数は2回\nまとめ", newer: "導入\n機材について\n実験の回数は3回\nまとめ", unit: "line" });
  assert.deepEqual(data.tables[0].rows.map(row => row[0]), ["一致", "追加", "変更", "一致"]);
  assert.deepEqual(data.tables[2].rows[0].slice(-2), ["2", "3"]);
});

test("原稿の空白と表記、段落番号、小数点・括弧・重複文を扱う", () => {
  const same = diff({ older: "　Ａ B C。\n\n「1.25か？」", newer: "abc。「1.25か？」", notation: "fold" });
  assert.deepEqual(same.tables[1].rows[0], [2, 2, 2, 0, 0, 0]);
  assert.equal(same.tables[0].rows[1][1], "3-1");
  assert.deepEqual(diff({ older: " A ", newer: "A", spaces: "keep" }).tables[2].rows[0].slice(-2), [" A ", "A"]);
  assert.deepEqual(diff({ older: "甲。乙。甲。", newer: "甲。甲。" }).tables[1].rows[0], [3, 2, 2, 0, 0, 1]);
  assert.deepEqual(diff({ older: "春。夏。", newer: "春。夏。", unit: "line" }).tables[1].rows[0], [1, 1, 1, 0, 0, 0]);
  for (const changes of [{ older: "　" }, { newer: "あ。".repeat(401) }, { unit: "unknown" }, { older: "あ".repeat(30001) }]) {
    assert.throws(() => diff(changes));
  }
});

test("文献数や読書時間は複数のテーマにまたがっても重複させない", () => {
  const result = review();
  assert.deepEqual(result.metrics.map(p => p[1]), ["3本", "2本", "64分"]);
  assert.deepEqual(result.tables[0].rows[0], ["復習", 2, 1, 2, 2, "P01・P02"]);
  assert.equal(result.tables[2].rows.length, 5);
  assert.deepEqual(review({ theme: "復習", keyword: "割付 実験" }).metrics.map(p => p[1]), ["1本", "0本", "40分"]);
  assert.equal(review({ status: "todo" }).tables[1].rows.length, 2);
  assert.equal(review({ log: "" }).tasks.length, 3);
});

test("読書記録は日付優先、同じ日なら下の行を使う。読了後も未記入を確認できる", () => {
  const result = review({ log: "P03,2028-02-29,要追読,8,前半\nP03,2028-02-29,読了,2,後半\nP03,2027-03-01,精読中,10,初回", status: "done" });
  assert.deepEqual(result.tables[3].rows[0], ["P03", "読了", "2028-02-29", 3, 20, "結果・限界・掲載箇所", "後半"]);
  assert.match(result.tasks[0], /補う/);
  const tabs = review({ log: "", papers: "A\t記録,解釈\t学習\t問\t実験\t標本\t結果\t限界\tp.1" });
  assert.equal(tabs.tables[1].rows[0][1], "記録,解釈");
});

test("文献欄と読書記録の誤記、テーマ重複、抽出結果なしを確認する", () => {
  for (const log of ["X,2027-03-01,精読中,1,記録", "P01,2027-02-29,読了,10,-", "P01,2027-03-01,読了,0,-", "P02,2027-03-01,済,8,-"]) {
    assert.throws(() => review({ log }));
  }
  for (const papers of ["A,題,t|t,-,-,-,-,-,-", "A,題,t,-,-,-,-,-", "A,題,t,-,-,-,-,-,-\nA,題,t,-,-,-,-,-,-"]) {
    assert.throws(() => review({ papers, log: "" }));
  }
  assert.throws(() => review({ theme: "未登録" }), /該当/);
});

test("欠損を許容してもαの計算対象は尺度ごとの完全回答者に限る", () => {
  const result = survey();
  assert.deepEqual(result.tables[0].rows[0], ["理解", 3, 2, 6, 3.361, 1.31, 5, 0.9399, "―"]);
  assert.deepEqual(result.tables[1].rows[1].slice(4), [5, 1, 3.2, 4, 1.643, 60]);
  assert.deepEqual(result.bars.rows[1], ["Q2", 60]);
  assert.deepEqual(result.tables[2].rows[1], ["Q2", 1, 1, 0, 2, 1, 1]);
  assert.deepEqual(result.tables[3].rows[1], ["Q2", 1, 2, 0, 1, 1, 1]);
  assert.deepEqual(result.tables[4].rows[0], ["理解", "Q1", 5, 0.8845, 0.9091]);
  assert.doesNotMatch(JSON.stringify(result), /A01|A06/);
  const strict = survey({ minimum: "67", individual: "show" });
  assert.equal(strict.tables[0].rows[0][3], 5);
  assert.equal(strict.tables[0].rows[0][7], 0.9399);
  assert.deepEqual(strict.tables[5].rows[5], ["A06", 2, "―", 2, 4]);
});

test("0始まり・完全一致・負のα・全員欠損・単項目・分散0でも得点を区別", () => {
  const base = { items: "A,X,甲,順\nB,X,乙,逆", high: "4", low: "0", cutoff: "3", responses: "a,0,4\nb,2,2\nc,4,0" };
  assert.deepEqual(survey(base).tables[0].rows[0], ["X", 2, 2, 3, 2, 2, 3, 1, "―"]);
  assert.deepEqual(survey(base).tables[4].rows[0], ["X", "A", 3, 1, "―"]);
  const flat = survey({ ...base, responses: "a,0,0\nb,4,4" });
  assert.deepEqual(flat.tables[0].rows[0].slice(-2), ["―", "合計点の分散が0"]);
  assert.equal(survey({ ...base, responses: "a,0,0\nb,2,1" }).tables[0].rows[0][7], -8);
  const missing = survey({ ...base, responses: "a,NA,-\nb,?,\nc,," });
  assert.deepEqual(missing.tables[0].rows[0].slice(3, 8), [0, "―", "―", 0, "―"]);
  assert.equal(missing.tables[1].rows[0].at(-1), "―");
  assert.deepEqual(missing.bars.rows, []);
  assert.equal(survey({ ...base, items: "A,X,甲,順", responses: "a,0" }).tables[0].rows[0].at(-1), "1項目のため算出不可");
});

test("回答の範囲、重複ID、逆転フラグ、閾値、列不足を検証する", () => {
  for (const responses of ["a,0,1,1,1,1", "a,1,1,2,1,6", "a,1.1,1,2,3,4", "a,1,1,1,1,1\na,2,2,2,2,2", "a,1,2", ",1,1,1,1,1", "a,1,1,1,1,NaN"]) {
    assert.throws(() => survey({ responses }));
  }
  for (const updates of [{ items: "A,X,問,負" }, { items: "A,X,問,順\nA,X,問,逆" }, { cutoff: "6" }, { minimum: "0" }]) {
    assert.throws(() => survey(updates));
  }
});

test("省略した参照やハイフンの別字でも改番を保留し、両方の番号が明示されれば入れ替える", () => {
  const captions = "図2 新\n図1 旧";
  for (const sep of ["または", "又は", "もしくは", "若しくは", "ないし", "‐", "‑", "‒", "–", "—", "−"]) {
    assert.match(figures({ captions, body: "図1" + sep + "2に示す。" }).title, /保留/);
  }
  assert.equal(figures({ captions, body: "図1または図2に示す。" }).text, "図2または図1に示す。");
});

test("互換正規化ではピリオドや句点の文字幅による分割位置のずれを防ぐ", () => {
  for (const [older, newer] of [["Ａ． Ｂ．", "A. B."], ["甲｡乙｡", "甲。乙。"], ["１．２５． Ｂ．", "1.25. B."]]) {
    assert.deepEqual(diff({ older, newer, notation: "fold" }).tables[1].rows[0], [2, 2, 2, 0, 0, 0]);
  }
});

test("表計算から貼り付けた回答の最終タブも、共通画面の入力処理で欠損列として保持する", () => {
  const t = project.integrated(tools.find(t => t.id === "likert"), "seminar");
  const result = project.execute(t, project.frame({ ...t.example, responses: "X1\t1\t2\t3\t4\t" }, "", 123));
  assert.equal(result.tables[1].rows[4][5], 1);
});
