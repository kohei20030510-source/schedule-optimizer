"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/models.js");
const get = id => tools.find(t => t.id === id);
function run(id, overrides = {}) {
  const t = get(id);
  return t.run({ ...t.example, ...overrides });
}
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i).join(",")).join("\n");
const sum = values => values.reduce((s, x) => s + x, 0);
const dot = (a, b) => sum(a.map((x, i) => x * b[i]));
function close(actual, expected, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " ≠ " + expected + " ± " + tolerance);
}

test("5本すべての架空例で図とCSVの計算が再現する", () => {
  assert.equal(tools.length, 5);
  for (const t of tools) {
    const r = run(t.id);
    assert.deepEqual(run(t.id), r);
    assert.ok(r.exhibit);
    assert.ok(r.tables.length >= 3);
    for (const table of r.tables) for (const row of table.rows) {
      assert.equal(row.length, table.headers.length);
      assert.ok(row.every(v => typeof v === "string" || Number.isFinite(v)));
    }
    const first = t.fields[0].key;
    assert.throws(() => run(t.id, { [first]: "" }));
    const coreOnly = Object.fromEntries(t.fields.map(f => [f.key, t.example[f.key]]));
    assert.ok(t.run(coreOnly).exhibit);
  }
});

test("時系列予測では予測対象の回より後で得た値は使わない", () => {
  const r = run("score-forecast");
  const records = get("score-forecast").example.history.split("\n");
  const changed = run("score-forecast", { history: [...records.slice(0, -1), "0,100"].join("\n") });
  const rows = r.exhibit.history;
  for (const [j, [session, , prediction]] of rows.slice(0, -1).entries()) {
    assert.equal(prediction, changed.exhibit.history[j][2]);
    assert.equal(rows[j][6], session - 1);
  }
  assert.notEqual(rows.at(-1)[2], changed.exhibit.history.at(-1)[2]);
  assert.deepEqual(r.tables[0].rows.map(row => row[1]), [2.23069142, 2.375, 2.75]);
  assert.deepEqual(rows.at(-1).slice(3), [87, 85.5, 1, 20]);
});

test("1次のリッジ回帰の閉形式と窓単位のバックテストが一致", () => {
  const history = lines(14, i => [12 + i * 2, 50]);
  const r = run("score-forecast", { history, lags: "1", holdout: "3", window: "6", ridge: "3" });
  for (const [session, , prediction, prev, average, from, to] of r.exhibit.history) {
    // 学習用の5組では y=x+4。標準化後の縮小率は5/(5+λ)。
    close(prediction, prev - 8 + 12 * 5 / 8, 1e-12);
    assert.equal(prev, average);
    assert.deepEqual([from, to], [session - 6, session - 1]);
  }
  const constant = run("score-forecast", { history: lines(20, () => [0, 10]) });
  assert.ok(constant.exhibit.history.every(r => r[2] === 0));
  assert.ok(constant.tables[0].rows.every(r => r[2] === 0));
});

test("得点が満点を超える、学習期間不足、不正なパラメータを拒否", () => {
  for (const changes of [{ history: "51,50" }, { window: "4" }, { ridge: "0" }, { lags: "1.5" }, { holdout: "18" }]) {
    assert.throws(() => run("score-forecast", changes));
  }
});

test("PCAの直交性、固有値、残差のエネルギーを検算", () => {
  for (const scaling of ["center", "standard"]) {
    const d = run("pca-map", { scaling, target: "60" }).exhibit;
    for (const [i, v] of d.axes.entries()) for (const [j, w] of d.axes.entries()) {
      const cross = sum(d.scores.map(row => row[i] * row[j])) / (d.ids.length - 1);
      close(dot(v, w), i === j ? 1 : 0, 1e-12);
      close(cross, i === j ? d.stats[i][1] : 0, 1e-10);
    }
    close(sum(d.q), (d.ids.length - 1) * sum(d.stats.slice(d.keep).map(r => r[1])), 1e-10);
  }
});

test("PCAは2列の完全相関、同一固有値、100%復元を扱う", () => {
  const data = "id\tx\ty\na\t1\t2\nb\t2\t4\nc\t3\t6";
  const r = run("pca-map", { data, target: "100" });
  assert.equal(r.exhibit.keep, 1);
  close(r.exhibit.stats[0][1], 2);
  assert.deepEqual(r.tables[1].rows, [["x", 1, "―"], ["y", 1, "―"]]);
  assert.deepEqual(r.tables[3].rows.map(row => row.slice(-2)), [[1, 2], [2, 4], [3, 6]]);
  const raw = run("pca-map", { data, scaling: "center" });
  close(raw.exhibit.stats[0][1], 5);
  const tied = run("pca-map", { data: "id,x,y\na,-1,0\nb,1,0\nc,0,1\nd,0,-1" });
  assert.match(tied.text, /安定しません/);
});

test("観測表の重複・欠損・定数列・行数制限を検出", () => {
  for (const id of ["pca-map", "cluster-lab"]) {
    for (const data of ["id,x,y\na,1,2\na,2,3\nb,3,4", "id,x,x\na,1,2\nb,2,3\nc,3,4",
      "id,x,y\na,1,2\nb,,3\nc,3,4", "id,x,y\na,1,2\nb,1,3\nc,1,4", "id,x,y\n" + lines(241, i => [i, i, i])]) {
      assert.throws(() => run(id, { data }));
    }
    assert.throws(() => run(id, { scaling: "other" }));
  }
});

test("2群での群内二乗和とシルエット係数を距離から検算", () => {
  const data = "ID,X,Y\na,0,0\nb,1,1\nc,9,9\nd,10,10";
  const d = run("cluster-lab", { data, groups: "2", scaling: "center" }).exhibit;
  assert.deepEqual(d.labels, [0, 0, 1, 1]);
  assert.deepEqual(d.original, [[0.5, 0.5], [9.5, 9.5]]);
  close(d.summary[0][1], 2);
  close(d.scores[0], 1 - 1 / 9.5);
  close(d.scores[1], 1 - 1 / 8.5);
  close(d.summary[0][2], sum(d.scores) / 4);
  assert.equal(d.summary.at(-1)[0], 3);
});

test("重複点と1件の群、再試行回数、比較する群数の制約", () => {
  const data = "ID,X,Y\na,0,0\nb,0,0\nc,9,9";
  const d = run("cluster-lab", { data, groups: "2" }).exhibit;
  assert.deepEqual(d.scores, [1, 1, 0]);
  assert.throws(() => run("cluster-lab", { data }), /クラスタ数/);
  const once = run("cluster-lab", { restarts: "1" }).exhibit;
  const more = run("cluster-lab", { restarts: "8" }).exhibit;
  more.summary.forEach((row, i) => assert.ok(row[1] <= once.summary[i][1]));
  assert.deepEqual(more.labels, run("cluster-lab", { maximum: "2", restarts: "8" }).exhibit.labels);
});

test("決定木は検証用・推論用の特徴量を変更しても同じ規則を学習", () => {
  const { nodes, traced, labels } = run("tree-lab").exhibit;
  const replace = new Set(traced.filter(r => r.section === "検証").map(r => r.id));
  assert.equal(replace.size, 6);
  const data = get("tree-lab").example.data.split("\n").map(line => {
    const row = line.split(",");
    if (replace.has(row[0])) row[1] = "-5000";
    return row.join(",");
  }).join("\n");
  const changed = run("tree-lab", { data, queries: "" });
  assert.deepEqual(changed.exhibit.nodes, nodes);
  assert.equal(changed.exhibit.traced.length, 18);
  assert.deepEqual(traced.slice(0, 2).map(r => labels[r.prediction]), ["振動大", "発熱"]);
  for (const r of traced) {
    let current = nodes[0];
    for (const next of r.path.slice(1)) {
      assert.equal(next, r.row[current.variable] <= current.threshold ? current.left : current.right);
      current = nodes[next];
    }
    assert.equal(current.variable, undefined);
    assert.equal(current.prediction, r.prediction);
    close(current.counts[r.prediction] / current.size, r.fraction);
  }
});

test("決定木のジニ不純度とエントロピー、境界値、分岐停止条件", () => {
  const data = "試料,x,分類\na,1,A\nb,1,A\nc,5,B\nd,5,B";
  const v = { data, leaf: "1", queries: "e,3\nf,3.00001" };
  for (const criterion of ["gini", "entropy"]) {
    const r = run("tree-lab", { ...v, criterion });
    const root = r.exhibit.nodes[0];
    assert.equal(root.threshold, 3);
    close(root.gain, criterion === "gini" ? 0.5 : 1);
    assert.deepEqual(r.exhibit.traced.slice(0, 2).map(row => row.prediction), [0, 1]);
    assert.deepEqual(r.tables[0].rows, [["A", 1, 0], ["B", 0, 1]]);
  }
  const leaf = run("tree-lab", { ...v, leaf: "2" });
  assert.equal(leaf.exhibit.nodes.length, 1);
  assert.deepEqual(leaf.tables[1].rows[1], ["B", 1, 0, "―", 0, 0]);
});

test("検証標本が足りない決定木や重複する新規IDを拒否", () => {
  assert.throws(() => run("tree-lab", { data: "id,x,c\na,1,A\nb,2,A\nc,3,C" }), /最低2件/);
  assert.throws(() => run("tree-lab", { queries: "A01,1,2" }), /重複/);
  assert.throws(() => run("tree-lab", { queries: "x,1" }), /数値列/);
});

test("重み付き最小二乗法で既知の3種類の曲線を再現", () => {
  const models = [
    ["decay", x => 2 + 4 * Math.exp(-(x + 4) / 2.3), [2, 4, 2.3]],
    ["sigmoid", x => 7 - 8 / (1 + Math.exp(-(x - 1) / 0.8)), [7, -8, 1, 0.8]],
    ["gaussian", x => 4 + 7 * Math.exp(-((x + 1) ** 2) / 2), [4, 7, -1, 1]],
  ];
  for (const [family, f, params] of models) {
    const pairs = lines(21, i => [i / 2 - 4, f(i / 2 - 4), i + 1]);
    const r = run("curve-fit", { family, pairs, predict: "0.75" });
    assert.equal(r.exhibit.status, "勾配基準で収束");
    r.tables[0].rows.forEach(([, x, error], i) => {
      close(x, params[i]);
      close(error, 0);
    });
    close(r.tables[1].rows[0][1], f(0.75));
    const trace = r.exhibit.trace;
    assert.ok(trace.every((x, i) => !i || x <= trace[i - 1]));
    close(trace.at(-1), sum(r.exhibit.fitted.map(row => row[5])));
  }
});

test("非線形回帰の相対重みと標準誤差、収束しなかった場合の表示", () => {
  const r = run("curve-fit");
  const heavier = get("curve-fit").example.pairs.split("\n").map(line => line + ",10").join("\n");
  const repeated = run("curve-fit", { pairs: heavier });
  r.tables[0].rows.forEach((row, i) => {
    close(row[1], repeated.tables[0].rows[i][1], 1e-6);
    close(row[2], repeated.tables[0].rows[i][2], 1e-6);
  });
  close(r.exhibit.trace.at(-1) * 10, repeated.exhibit.trace.at(-1));
  const limit = run("curve-fit", { initials: "20,40,2", iterations: "1" });
  assert.equal(limit.exhibit.status, "反復上限");
  assert.ok(limit.tables[0].rows.every(row => row[2] === "―"));
  assert.match(limit.text, /暫定/);
  const edge = run("curve-fit", { initials: "1,1,1", iterations: "1" });
  assert.equal(edge.exhibit.status, "推定範囲の端");
  assert.ok(edge.tables[0].rows.every(row => row[2] === "―"));
});

test("観測範囲外の推定、非正の重み・幅、変化不足、列数不一致を拒否", () => {
  for (const changes of [{ predict: "13" }, { pairs: "0,1,0" }, { initials: "0,2,0" },
    { pairs: lines(8, i => [i, 5]) }, { pairs: "1,1\n2,3,4" }, { pairs: "1,2\n1,4\n2,5\n2,6" }]) {
    assert.throws(() => run("curve-fit", changes));
  }
});

test("幅の狭いガウス型でも測定範囲の端とピークを描く", () => {
  const pairs = lines(240, i => [i / 20, 1 + Math.exp(-(((i / 20 - 2.123) / 0.08) ** 2) / 2)]);
  const d = run("curve-fit", { family: "gaussian", pairs, initials: "1,1,2.125,0.08", predict: "" }).exhibit;
  assert.equal(d.curve[0][0], 0);
  assert.equal(d.curve.at(-1)[0], 11.95);
  assert.ok(d.detail.every(([x]) => x >= 0 && x <= 11.95));
  const peak = d.detail.reduce((a, b) => a[1] > b[1] ? a : b);
  close(peak[0], 2.123);
  close(peak[1], 2);
});
