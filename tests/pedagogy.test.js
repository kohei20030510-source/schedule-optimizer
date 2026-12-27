"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/pedagogy.js");
const [forms, scores, errors, board] = tools;
const run = (tool, input = {}) => tool.run({ ...tool.example, ...input });

test("6版の問題文・選択肢・正解と採点結果が入力順に戻る", () => {
  for (const seed of ["1", "13142", "9999999"]) {
    const input = { seed, copies: "6", responses: "" };
    const { versions } = run(forms, input).exhibit;
    const items = forms.example.items.split("\n").map(x => x.split("|"));
    const replies = versions.map(({ name, questions, key }) => {
      const ordered = questions.map(q => q.orig);
      assert.equal(ordered.indexOf(1), ordered.indexOf(0) + 1);
      questions.forEach(({ orig, answers, body, id }, i) => {
        assert.equal(id, items[orig][1]);
        assert.equal(body, items[orig][2]);
        const correct = "ABCDE".indexOf(items[orig][3]);
        assert.equal(answers["ABCDE".indexOf(key[i])], items[orig][4 + correct]);
        assert.deepEqual([...answers].sort(), items[orig].slice(4).sort());
      });
      return ["ID" + name, name, key].join(",");
    });
    const result = run(forms, { ...input, responses: replies.join("\n") });
    assert.deepEqual(result.exhibit.versions, versions);
    assert.equal(result.tables[1].rows.length, 6);
    for (const row of result.tables[1].rows) assert.deepEqual(row.slice(3), ["BCBD", 4, 4, 4]);
  }
});

test("無答は0点、保留は最低点と最高点を分け、答案が空なら冊子だけ作成", () => {
  const key = run(forms).exhibit.versions[0].key;
  const result = run(forms, { responses: "s,A," + key.slice(0, 2) + "-?\nt,B,----" });
  assert.deepEqual(result.tables[1].rows.map(r => r.slice(4)), [["保留", 2, 3], [0, 0, 0]]);
  assert.equal(run(forms, { responses: "" }).tables[1].rows.length, 0);
});

test("誤った答えの対応表を作らないよう、重複や版の指定漏れを検出", () => {
  const item = "g|Q1|問題|A|1|2";
  assert.throws(() => run(forms, { items: item, responses: "" }), /同じ並び/);
  for (const items of ["", item + "\n" + item, "g|x|問|D|1|2", "g|x|問|A|1|1", "g|x|問|A|1|2|3\n" + item]) {
    assert.throws(() => run(forms, { items, copies: "2", responses: "" }), /設問/);
  }
  for (const responses of ["s,A,AA", "s,F,AAAA", "s,A,AAAA\ns,B,BBBB", "s,A,EAAA", "s,,ABCD"]) {
    assert.throws(() => run(forms, { responses }), /受験ID/);
  }
});

test("同点を含む百分位と、異なる満点での対応・外挿制限を手計算と照合", () => {
  const input = { scoresA: "10 10 20 30 30", scoresB: "20 20 40 60 60", maxB: "200", trials: "100" };
  const { curve } = run(scores, input).exhibit;
  assert.deepEqual(curve[10].slice(0, 3), [10, 20, 20]);
  assert.deepEqual(curve[20].slice(0, 3), [20, 50, 40]);
  assert.deepEqual(curve[30].slice(0, 3), [30, 80, 60]);
  assert.equal(curve[0][2], 20);
  assert.equal(curve[100][2], 60);
  assert.ok(Math.abs(curve[15][2] - 100 / 3) < .01);
  assert.deepEqual(run(scores, input).exhibit.curve, curve);
});

test("同じ得点分布なら観測した素点で一致し、換算値と再標本化の帯は単調", () => {
  const { curve } = run(scores, { scoresB: scores.example.scoresA }).exhibit;
  for (const s of scores.example.scoresA.split(" ")) assert.equal(curve[s][2], Number(s));
  curve.forEach((row, i) => {
    assert.ok(row[3] <= row[4]);
    if (i) for (const j of [1, 2, 3, 4]) assert.ok(row[j] >= curve[i - 1][j]);
  });
});

test("得点人数・満点・小数・再標本化回数を検証", () => {
  for (const input of [{ scoresA: "1 2 3 4" }, { scoresB: "1 1 1 1 1" }, { score: "101" },
    { maxA: "0" }, { trials: "99" }, { scoresB: "1,2,3,,4,5" }, { scoresA: "1.5 2 3 4 5" }, { scoresB: "-1 2 3 4 5" }]) {
    assert.throws(() => run(scores, input));
  }
});

test("1項目・2項目からの誤答の併発を直接数え、人数・リフトと突合", () => {
  const rows = ["000", "000", "001", "010", "100", "101", "111"];
  const input = { topics: "A,B,C", sheets: rows.map((s, i) => "s" + i + "," + s).join("\n"), lift: "0", support: "2" };
  const ranked = run(errors, input).exhibit.ranked;
  assert.equal(ranked.length, 9);
  const frequency = keys => rows.filter(row => keys.every(k => row[k] === "0")).length;
  for (const { lhs, i, given, hit, ratio, base, rate } of ranked) {
    assert.ok(!lhs.includes(i));
    assert.equal(given, frequency(lhs));
    assert.equal(hit, frequency([...lhs, i]));
    assert.equal(base, frequency([i]) / rows.length);
    assert.equal(rate, hit / given);
    assert.ok(Math.abs(rate / base - ratio) < 1e-12);
  }
  assert.equal(run(errors, { ...input, depth: "1" }).exhibit.ranked.length, 6);
  assert.equal(run(errors, { ...input, support: "6" }).exhibit.ranked.length, 0);
});

test("30項目の両端を区別し、全問正解者も全体誤答率の分母に含める", () => {
  const topics = Array.from({ length: 30 }, (_, i) => "Q" + i).join(",");
  const sheets = "s,0" + "1".repeat(28) + "0\nt," + "1".repeat(30);
  const { ranked } = run(errors, { topics, sheets, support: "1" }).exhibit;
  assert.deepEqual(ranked.map(r => [r.lhs[0], r.i, r.ratio]), [[0, 29, 2], [29, 0, 2]]);
});

test("誤答入力の重複IDと列ずれ、集計対象なしを区別", () => {
  const example = { topics: "A,B,C", sheets: "s,111" };
  assert.deepEqual(run(errors, example).exhibit.ranked, []);
  for (const invalid of [{ topics: "A,B,A" }, { sheets: "s,11" }, { sheets: "s,101\ns,010" }, { sheets: "s,01?" }]) {
    assert.throws(() => run(errors, { ...example, ...invalid }));
  }
});

function shapes(input) {
  const { free, steps } = run(board, input).exhibit;
  return Object.fromEntries(tools.board.construct(free, steps).map(s => [s.name, s]));
}
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " ≠ " + y);

test("2円を使う垂直二等分線は2点を動かしても中点を通る", () => {
  for (let i = 1; i <= 40; i++) {
    const x = Math.sin(i) * 8, y = Math.cos(i) * 8;
    const { l, m, M, P, Q, c, d } = shapes({ points: "A,0,0\nB," + x + "," + y });
    near(M.p[0], x / 2); near(M.p[1], y / 2);
    near(l.u[0] * m.u[0] + l.u[1] * m.u[1], 0);
    for (const point of [P, Q]) for (const circle of [c, d]) {
      near(Math.hypot(point.p[0] - circle.p[0], point.p[1] - circle.p[1]), circle.r);
    }
  }
});

test("接点では枝が一致し、割線は直線の向きに従う", () => {
  const { P, Q, R, S, T } = shapes({ points: "A,0,0\nB,2,0\nC,0,2",
    steps: "円 c A B\n直線 l A B\n平行 t C l\n交点 P c t +\n交点 Q t c -\n交点 R c l +\n交点 S l c -\n垂線 k B l\n交点 T k t" });
  assert.deepEqual(P.p, [0, 2]); assert.deepEqual(Q.p, P.p);
  assert.deepEqual(R.p, [2, 0]); assert.deepEqual(S.p, [-2, 0]);
  assert.deepEqual(T.p, [2, 2]);
});

test("不成立の作図と未定義の参照を手順番号付きで止める", () => {
  for (const steps of ["円 c A A", "直線 l A Z", "直線 A A B", "中点 M A B -", "直線 l A B\n平行 m B l\n交点 K l m",
    "円 c A B\n円 d A B\n交点 K c d", "円 c A B\n円 d C D\n交点 K c d +"]) {
    assert.throws(() => shapes({ steps, points: "A,0,0\nB,1,0\nC,3,0\nD,4,0" }), /手順[1-3]/);
  }
});
