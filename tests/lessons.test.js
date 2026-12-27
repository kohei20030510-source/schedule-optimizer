"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const project = require("../workshops/project.js");
const { csv, plainText } = require("../export.js");
const lessons = require("../tools/lessons.js");

function run(id, values = {}) {
  const tool = lessons.find(t => t.id === id);
  return tool.run({ ...tool.example, ...values });
}

test("教科指導12本で配布・採点を分離し、出題と採点・進捗を再現できる", () => {
  assert.equal(lessons.length, 12);
  for (const source of lessons) {
    const t = project.integrated(source, "teaching");
    const b = new project.Book(project.frame(t.example, "組A", 91));
    const result = project.execute(t, b.current);
    if (result.practice) {
      assert.equal(plainText(result, false).includes(result.answers), false);
      assert.equal(plainText(result, true).includes(result.answers), true);
      for (const c of result.practice) assert.ok(c.question && c.answer);
      b.update(project.grade(b.current.progress, 0, "答", 0, result.practice.length));
    } else b.update({ ...b.current.progress, done: [0] });
    assert.ok(result.tables.every(t => t.headers.length && t.rows.every(r => r.length === t.headers.length)));
    b.pin();
    const loaded = project.restore(t, JSON.parse(JSON.stringify(b.data())));
    assert.deepEqual(project.execute(t, loaded.current), result);
    assert.deepEqual(loaded.current.progress, b.current.progress);
  }
});

test("漢字は指定箇所だけを隠し、同じ読みを持つ別の表記を答え合わせで示す", () => {
  const data = run("kanji-context", { mode: "write", limit: "1" });
  assert.equal(data.practice.length, 1);
  assert.match(data.practice[0].question, /【たいしょう】/);
  assert.equal(data.tables[0].rows[0][3], "□□");
  assert.match(data.answers, /対照/);
  assert.doesNotMatch(plainText(data, false), /対象|対照/);
  assert.equal(run("kanji-context", { mode: "read" }).practice[2].answer, "たしかめる");
  assert.equal(run("kanji-context", { sentences: "ちがいを[比べる|くらべる]。" }).practice[0].answer, "比べる");
  assert.equal(run("kanji-context", { sentences: "［𠮷｜よし］と読む。" }).tables[0].rows[0][3], "□");
});

test("空の漢字欄、例文の重複、複数の指定や読みの取り違えを検出", () => {
  for (const sentences of ["", "［山｜やま］", "［山｜やま］と［川｜かわ］", "［あ｜あ］です。", "［山｜山］へ。", "［山｜やま］へ。\n［山｜やま］へ。"]) {
    assert.throws(() => run("kanji-context", { sentences }));
  }
});

test("抜き出しは段落内の位置、句読点、補助漢字、長い答えの両端を扱う", () => {
  const sheet = run("passage-evidence", {
    body: "𠮷。さくらの花、満開。\nさくらの花、満開。", prompts: "何が見えるか。,さくらの花、満開,1", answer: "edges", size: "max", guide: "show",
  });
  assert.match(sheet.practice[0].question, /第1段落から10字以内/);
  assert.equal(sheet.practice[0].answer, "さくら 〜 、満開");
  assert.match(sheet.answers, /3〜10字目/);
  assert.equal(run("passage-evidence", { answer: "edges" }).practice[0].answer, "翌朝");
});

test("抜き出しは重なりを含む複数の一致、表記違い、未掲載の段落を検出", () => {
  for (const [body, prompts] of [["あああ", "問,ああ,-"], ["風\n風", "問,風,-"], ["雨。", "問,雨、,-"], ["雪", "問,雪,2"]]) {
    assert.throws(() => run("passage-evidence", { body, prompts }));
  }
});

test("五文型の判別から修飾語を除外し、目的語と補語を区別する", () => {
  const sheet = run("sentence-pattern");
  assert.deepEqual(sheet.practice.map(c => c.form), ["SV", "SVC", "SVO", "SVOO", "SVOC"]);
  assert.ok(sheet.practice[3].answer.includes("O・O"));
  assert.ok(sheet.practice[4].answer.includes("O・C"));
  assert.doesNotMatch(plainText(sheet, false), /第4文型/);
  const sample = { mode: "modifier", clauses: "M:At noon, / S:we / V:walked / M:home.", split: "hide" };
  const card = run("sentence-pattern", sample).practice[0];
  assert.equal(card.answer, "At noon, ／ home.");
  assert.match(card.question, /At noon, we walked home\./);
  assert.throws(() => run("sentence-pattern", { filter: "SVOC", clauses: "S:It/V:works." }));
  assert.throws(() => run("sentence-pattern", { clauses: "V:runs/S:He" }));
  assert.throws(() => run("sentence-pattern", { clauses: "S:It/will/V:work" }));
});

test("動詞のつづりの型と問ごとの空欄の数が採点に反映される", () => {
  const data = run("verb-forms", { pattern: "ABB", mode: "past" });
  assert.equal(data.practice.length, 2);
  assert.equal(data.metrics[1][1], "4点");
  assert.doesNotMatch(plainText(data, false), /taught|brought/);
  assert.match(data.answers, /過去形 taught ／ 過去分詞 taught/);
  for (const [pattern, word] of [["AAA", "put"], ["ABA", "come"], ["ABC", "begin"]]) {
    const sheet = run("verb-forms", { pattern, mode: "all" });
    assert.equal(sheet.tables[0].rows[0][2], word);
    assert.ok(sheet.practice.every(c => c.points === 4));
  }
  assert.match(run("verb-forms", { mode: "now" }).practice[1].answer, /beginning.*begins/);
  assert.throws(() => run("verb-forms", { pattern: "AAB" }));
  assert.throws(() => run("verb-forms", { verbs: "行く,go,went,gone,go ing,goes" }));
});

test("番号で出題順を固定し、上限を指定しても同じ順の先頭から取る", () => {
  const ids = ["kanji-context", "sentence-pattern", "verb-forms"];
  for (const id of ids) {
    const version = "799321";
    const sheet = run(id, { version });
    assert.deepEqual(run(id, { version, limit: "2" }).practice, sheet.practice.slice(0, 2));
    assert.notDeepEqual(run(id, { version: "0" }).practice, sheet.practice);
    assert.throws(() => run(id, { version: "-1" }));
    assert.throws(() => run(id, { limit: "1.5" }));
  }
});

test("同年の出来事は同順位、紀元前1年→西暦1年の経過は1年", () => {
  const events = "1,出来事あ\n-1,出来事い\n1,出来事う";
  const data = run("event-timeline", { events, version: "0", years: "omit" });
  assert.equal(data.practice.at(-2).answer, "B → A＝C");
  assert.equal(data.practice.at(-1).answer, "1年");
  assert.doesNotMatch(plainText(data, false), /紀元前1年|西暦1年/);
  const study = run("event-timeline", { events: "-101,甲\n-100,乙\n100,丙\n101,丁", version: "0", mode: "study" });
  assert.deepEqual(study.practice.map(c => c.answer), ["紀元前2世紀", "紀元前1世紀", "1世紀", "2世紀", "201年"]);
  assert.equal(study.tables[0].rows[0][1], "紀元前101年");
  for (const events of ["0,開館\n1,開設", "1,開館\n2,開館", "1,開館\n1,開設"]) {
    assert.throws(() => run("event-timeline", { events }));
  }
});

test("時差は各区間の到着と待ち時間を順に反映し、帰国時刻と全所要を区別する", () => {
  const data = run("world-clock");
  assert.deepEqual(data.practice.map(c => c.answer), ["2026-12-31 18:00", "2027-01-01 03:40", "2027-01-01 17:40"]);
  assert.equal(run("world-clock", { clock: "end" }).practice.at(-1).answer, "16時間10分");
  const leg = run("world-clock", { date: "2028-02-28", start: "23:45", origin: "-3.5", legs: "A,5.75,45,0" });
  assert.equal(leg.practice[0].answer, "2028-02-29 09:45");
  const edge = run("world-clock", { origin: "-12", legs: "A,14,1440,0" });
  assert.equal(edge.practice[0].answer, "2027-01-03 03:30");
});

test("時差の刻み、実在する日付、最終地点の待ちを検査", () => {
  assert.throws(() => run("world-clock", { origin: "2.1" }));
  assert.throws(() => run("world-clock", { date: "2027-02-29" }));
  assert.throws(() => run("world-clock", { legs: "A,5,12,1" }));
  assert.throws(() => run("world-clock", { legs: "A,5,0,0" }));
});

test("月別資料の比較、同じ極値の月、年末からの3か月と負の平均を正確に扱う", () => {
  const sheet = run("climate-chart");
  assert.equal(sheet.practice.at(-1).answer, "Bが335 mm多い");
  assert.equal(sheet.practice[3].answer, "140 mm");
  assert.match(sheet.practice[4].answer, /6月・7月/);
  assert.equal(sheet.curves[1].series[1].points[11][1], 80);
  const monthly = Array.from({ length: 12 }, (_, i) => (i < 6 ? "-1.2" : "-1.3") + ",0.1").join("\n");
  const single = run("climate-chart", { monthly, other: "", graphs: "hide" });
  assert.equal(single.practice[1].answer, "-1.3℃");
  assert.match(single.practice[2].answer, /1\.2 mm/);
  assert.equal(single.practice[3].answer, "0.3 mm");
  assert.equal(single.curves.length, 0);
  assert.equal(single.practice.length, 4);
});

test("気候資料の欠測、降水量の負数、小数桁超過を検出", () => {
  for (const monthly of ["", "2,3", "1,-0.1\n".repeat(12), "3.12,1\n".repeat(12), "1,1\n".repeat(13)]) {
    assert.throws(() => run("climate-chart", { monthly }));
  }
});


test("凸レンズの焦点・等大・実像・虚像の位置、向きと倍率", () => {
  const sheet = run("lens-image");
  const [far, same, near, focus, virtual] = sheet.tables[0].rows;
  assert.deepEqual(far.slice(2), ["倒立実像・縮小", 15, 0.5, 1]);
  assert.deepEqual(same.slice(2), ["倒立実像・等大", 20, 1, 2]);
  assert.deepEqual(near.slice(2), ["倒立実像・拡大", 30, 2, 4]);
  assert.deepEqual(focus.slice(2), ["有限の位置に像なし", "―", "―", "―"]);
  assert.deepEqual(virtual.slice(2), ["正立虚像・拡大", -15, 2.5, 5]);
  const rays = sheet.curves[0].series;
  assert.deepEqual(rays[0].points.at(-1), [30, -4]);
  assert.deepEqual(rays[1].points.at(-1), [30, -4]);
  assert.deepEqual(run("lens-image", { draw: "5" }).curves[0].markers.at(-1), [-15, 5]);
  assert.equal(run("lens-image", { focal: "0.3", positions: "0.3", draw: "1" }).curves[0].series.length, 3);
  assert.throws(() => run("lens-image", { positions: "3 3.0" }));
  assert.throws(() => run("lens-image", { draw: "6" }));
  assert.throws(() => run("lens-image", { focal: "0" }));
});

test("地震波は日付境界を越えた発生日時と震源・震央の距離を区別", () => {
  const sheet = run("seismic-wave");
  assert.deepEqual(sheet.tables[1].rows[0], ["A", 5, 42, "2027-04-01 23:59:50.0", 36.93]);
  assert.equal(sheet.tables[1].rows[2][3], "2027-04-01 23:59:50.0");
  assert.equal(sheet.curves[0].markers.length, 6);
  const sites = "A,2028-03-01,00:00:00,00:00:05\nB,2028-03-01,00:00:03,00:00:08";
  const wave = run("seismic-wave", { sites, depth: "" });
  assert.equal(wave.tables[1].rows[0][3], "2028-02-29 23:59:53.0");
  assert.equal(wave.tables[1].rows[0][4], "―");
  assert.match(wave.practice.at(-1).answer, /目安を超える/);
  assert.match(run("seismic-wave", { sites, gap: "3" }).practice.at(-1).answer, /目安以内/);
  assert.equal(run("seismic-wave", { sites, depth: "42" }).tables[1].rows[0][4], 0);
});

test("地震波は非現実的な観測時刻や速さ、深さとの矛盾を明示", () => {
  for (const arg of [
    { p: "3.5" }, { p: "6.01" }, { depth: "42.01" }, { sites: "A,2027-01-01,00:00:20,00:00:01" },
    { sites: "A,2027-01-01,00:00:00,00:00:00" }, { sites: "B,2027-01-01,23:59:60,00:00:30" },
  ]) assert.throws(() => run("seismic-wave", arg));
});

test("旅人算の休憩中と再出発後の追い越し、途中休憩と出発の時刻が重なる場合", () => {
  const sheet = run("journey-graph");
  assert.deepEqual(sheet.curves[0].markers, [[10, 600], [18, 1200]]);
  assert.deepEqual(run("journey-graph", { after: "6", rest: "2", delay: "6", b: "300" }).curves[0].markers, [[8, 600]]);
  assert.throws(() => run("journey-graph", { rest: "" }));
  assert.throws(() => run("journey-graph", { after: "30" }));
});

test("追いつきなし、同時出発の同速区間、出会いと同着の端点", () => {
  const solve = opts => run("journey-graph", { after: "", rest: "", delay: "0", ...opts }).practice[1].answer;
  assert.equal(solve({}), "なし");
  assert.equal(solve({ b: "100" }), "0〜30分後の間（0〜3000 m）");
  assert.equal(solve({ direction: "opposite", b: "100" }), "15分後、1500 m地点");
  assert.equal(solve({ direction: "opposite", delay: "30" }), "30分後、3000 m地点");
  assert.equal(solve({ direction: "opposite", delay: "31" }), "なし");
  assert.equal(solve({ b: "150", delay: "10" }), "30分後、3000 m地点");
});

test("理科・算数の配布用モードでは解説図や計算結果を複写しない", () => {
  for (const [id, result] of [["lens-image", "倒立実像"], ["seismic-wave", "23:59:50"], ["journey-graph", "1200 m"]]) {
    const sheet = run(id, { diagram: "quiz" });
    assert.ok(!sheet.curves);
    assert.ok(!plainText(sheet, false).includes(result));
    assert.ok(plainText(sheet, true).includes(result));
    assert.ok(!sheet.tables.some(t => csv(t).includes(result)));
  }
});

test("誤答の解消後だけ再発を数え、対象を絞ると他の生徒の記録は表に入れない", () => {
  const data = run("mistake-map");
  assert.deepEqual(data.metrics.map(m => m[1]), ["2件", "1件", "1回"]);
  assert.deepEqual(data.tables[0].rows[0].slice(0, 8), ["S01", "方程式", "符号", "2027-04-08", "再発後", 0, 1, 6]);
  const one = run("mistake-map", { student: "S01", asof: "2027-04-05" });
  assert.doesNotMatch(JSON.stringify(one), /S02|2027-04-08/);
  assert.equal(one.tables[0].rows[0][4], "再確認中");
  assert.deepEqual(run("mistake-map", { student: "S02", view: "open" }).tasks, []);
  assert.equal(run("mistake-map", { streak: "3" }).metrics[2][1], "0回");
});

test("誤答の時系列を並べ直して集計し、未発生の成功記録を再発に数えない", () => {
  const records = ["2027-01-01,A,計算,符号,0", "2027-01-02,A,計算,符号,4", "2027-01-03,A,計算,符号,0"];
  const result = run("mistake-map", { records: records.join("\n"), streak: "1" });
  assert.equal(result.metrics[2][1], "0回");
  assert.deepEqual(result, run("mistake-map", { records: records.reverse().join("\n"), streak: "1" }));
  const first = run("mistake-map", { records: records[0] });
  assert.equal(first.tables[0].rows[0][4], "未発生");
  assert.deepEqual(first.bars.rows, []);
  for (const arg of [{ student: "なし" }, { student: "X" }, { records: [records[0], records[0]].join("\n") },
    { records: "2027-02-29,A,計算,符号,0" }, { records: "2027-01-01,A,計算,変形,3" }]) {
    assert.throws(() => run("mistake-map", arg));
  }
});

test("小テストの時間制約・必須・除外・単元別の必要数・表示順", () => {
  const data = run("quiz-blueprint");
  assert.deepEqual(data.practice.map(c => c.id), ["A1", "A3", "B2"]);
  assert.deepEqual(data.metrics.map(m => m[1]), ["8分", "14点", "0分"]);
  assert.doesNotMatch(plainText(data, false), /A1|2040円/);
  const allFixed = run("quiz-blueprint", { fixed: "A1 A2 B2", quota: "割合,1\n計算,2", info: "show" });
  assert.deepEqual(allFixed.practice.map(c => c.id), ["B2", "A1", "A2"]);
  assert.match(plainText(allFixed, false), /A1/);
  assert.equal(allFixed.metrics[2][1], "1分");
});

test("出題できない条件は理由と必要時間を表示する", () => {
  assert.throws(() => run("quiz-blueprint", { minutes: "4" }), /最低5分/);
  assert.throws(() => run("quiz-blueprint", { fixed: "B1 B2" }), /必須問題/);
  assert.throws(() => run("quiz-blueprint", { quota: "割合,1" }), /範囲外/);
  assert.throws(() => run("quiz-blueprint", { exclude: "A1" }), /必須と除外/);
  assert.throws(() => run("quiz-blueprint", { exclude: "A2 A3" }), /あと1問/);
  assert.throws(() => run("quiz-blueprint", { fixed: "A99" }), /一覧にありません/);
  assert.throws(() => run("quiz-blueprint", { quota: "計算,1\n計算,2" }), /重複/);
  assert.throws(() => run("quiz-blueprint", { quota: "計算,40\n割合,2" }), /合計40問/);
});

test("小テストの組み合わせを独立に列挙し、最大配点と同点時の最短時間を照合する", () => {
  for (let i = 0; i < 15; i++) {
    const items = Array.from({ length: 8 }, (_, n) =>
      ({ n, unit: n < 4 ? "A" : "B", minutes: (i + n * 5) % 7 + 1, score: (i * n + 2) % 12 + 1 }));
    const bank = items.map(r => [r.n, r.unit, r.minutes, r.score, "問" + r.n, "解" + r.n].join("\t")).join("\n");
    const options = [];
    for (let code = 0; code < 256; code++) {
      const picked = items.filter(r => code & (1 << r.n));
      if (picked.length !== 3 || picked.filter(r => r.unit === "A").length !== 2) continue;
      if (i % 2 && !(code & 1) || i % 3 === 0 && (code & 128)) continue;
      options.push([picked.reduce((s, r) => s + r.score, 0), picked.reduce((s, r) => s + r.minutes, 0)]);
    }
    options.sort(([s, t], [u, v]) => u - s || t - v);
    for (let m = 2; m <= 21; m++) {
      const expected = options.find(([, t]) => t <= m);
      const attempt = () => run("quiz-blueprint", { bank, fixed: i % 2 ? "0" : "", exclude: i % 3 ? "" : "7", quota: "A,2\nB,1", minutes: String(m) });
      if (expected) {
        const { practice } = attempt();
        assert.equal(new Set(practice.map(q => q.id)).size, 3);
        assert.deepEqual([practice.reduce((s, c) => s + c.points, 0), practice.reduce((s, c) => s + c.minutes, 0)], expected);
      } else assert.throws(attempt, /最低/);
    }
  }
});
