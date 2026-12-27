"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/branch.js");
const project = require("../workshops/project.js");
const { scheduleICS } = require("../studios/calendar.js");
const { csv, plainText } = require("../export.js");
const [transfer, budget, attendance, exams, reliability, survey, merge, grading] =
  tools.map(t => (settings = {}) => t.run({ ...t.example, ...settings }));
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const sum = xs => xs.reduce((a, b) => a + b, 0);
const near = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, x + " ≈ " + y);
const better = (a, b) => {
  const i = a.findIndex((n, j) => n !== b[j]);
  return i >= 0 && a[i] < b[i];
};

test("実務8本は必須・上限・不正な入力を検査し、保存済みの値から操作用データも復元できる", () => {
  assert.equal(tools.length, 8);
  for (const spec of tools) {
    const tool = project.integrated(spec, "office");
    const b = new project.Book(project.frame(tool.example, "検証", 17));
    const answer = project.execute(tool, b.current);
    assert.ok(answer.note && answer.exhibit && answer.tables.length > 0);
    assert.doesNotMatch(JSON.stringify(answer), /NaN|Infinity|undefined/);
    for (const t of answer.tables) {
      assert.ok(t.rows.every(row => row.length === t.headers.length));
      assert.match(csv(t), /^\ufeff/);
    }
    b.pin();
    const copy = project.restore(tool, JSON.parse(JSON.stringify(b.data())));
    assert.deepEqual(project.execute(tool, copy.current), answer);
    assert.deepEqual(project.compare(tool, copy.current, copy.variants[0]).rows, []);
    for (const f of tool.fields) {
      const set = value => spec.run({ ...spec.example, [f.key]: value });
      if (!f.optional) assert.throws(() => set("  "));
      if (f.type === "number") {
        for (const v of [f.min - 1, f.max + 1, "?", "1e309"]) assert.throws(() => set(String(v)));
        if (f.step === 1) assert.throws(() => set(f.min + .5));
      } else {
        if (f.options) assert.throws(() => set("該当なし"));
        assert.throws(() => set("x".repeat((f.maxLength ?? 10000) + 1)));
        assert.throws(() => set("A\u202eB"));
      }
    }
  }
});

test("教材の移送は中継校の入荷順と全校の総冊数を保ち、無料の循環は使わない", () => {
  const r = transfer();
  const { balances } = r.exhibit;
  const stock = new Map(balances.map(b => [b.id, b.current]));
  let paid = 0;
  for (const [, , from, to, n, unit] of r.tables[0].rows) {
    assert.ok(stock.get(from) >= n);
    stock.set(from, stock.get(from) - n);
    stock.set(to, stock.get(to) + n);
    paid += n * unit;
  }
  assert.equal(paid, 855);
  assert.deepEqual(balances.map(b => b.after), balances.map(b => stock.get(b.id)));
  const v = { stock: "A,4,1\nB,0,0\nC,0,3", routes: "A,B,0,4\nB,A,0,4\nB,C,2,3\nA,C,5,3" };
  assert.deepEqual(transfer(v).metrics.map(m => m[1]), ["3 / 3", "0冊", "6円"]);
  assert.equal(transfer({ ...v, closed: "B,C" }).metrics[2][1], "15円");
  assert.equal(transfer({ ...v, closed: "B,C\nA,C" }).metrics[1][1], "3冊");
  assert.equal(transfer({ ...v, safety: "1" }).metrics[1][1], "3冊");
});

test("移送の逆辺による割当修正を、独立した小規模な全探索で検算する", () => {
  const stock = "A,2,0\nB,2,0\nC,0,2\nD,0,2";
  const edges = ["A,C", "A,D", "B,C", "B,D"];
  for (let mask = 0; mask < 32; mask++) {
    const cost = mask & 16 ? [1, 2, 3, 22] : [5, 2, 1, 9];
    const cap = edges.map((_, i) => mask & (1 << i) ? 1 : 2);
    const routes = edges.map((s, i) => [s, cost[i], cap[i]].join(",")).join("\n");
    let best = [0, 0];
    for (let state = 0; state < 81; state++) {
      const x = edges.map((_, i) => Math.floor(state / 3 ** i) % 3);
      const [a, b, c, d] = x;
      if (x.some((n, i) => n > cap[i]) || Math.max(a + b, c + d, a + c, b + d) > 2) continue;
      const score = [-sum(x), sum(x.map((n, i) => n * cost[i]))];
      if (better(score, best)) best = score;
    }
    const solution = transfer({ stock, routes }).exhibit.links;
    assert.deepEqual([-sum(solution.map(l => l.units)), sum(solution.map(l => l.fee * l.units))], best);
  }
});

test("移送元・経路・停止条件に重複や未登録があるときは結果を出さない", () => {
  for (const v of [{ stock: "A,3,5\nA,2,1" }, { routes: "駅前,駅前,1,10" }, { routes: "駅前,A,10,10" },
    { routes: "駅前,中央,20,5\n駅前,中央,2,8" }, { closed: "南町,駅前" }, { routes: "駅前,中央,2,-3" }]) assert.throws(() => transfer(v));
});

test("広告費の限界効果による配分と全組み合わせを、目的・予算・受入上限別に照合する", () => {
  const schools = "A,5,8,8,1,6,8,1\nB,10,12,7,0,7,5,3\nC,4,2,5,1,6,6,4";
  const reach = (x, prev, count, half, cap) => Math.min(cap, count * (1 - 2 ** (-x / half)) / (1 - 2 ** (-prev / half)));
  for (const goal of ["入塾人数", "増分利益"]) {
    for (let cap = 2; cap <= 20; cap++) {
      let max = -Infinity;
      for (let a = 1; a <= 6; a++) for (let b = 0; b <= 7; b++) for (let c = 1; c <= 6; c++) {
        if (a + b + c > cap) continue;
        const x = reach(a, 5, 8, 8, 8), y = reach(b, 10, 12, 7, 5), z = reach(c, 4, 2, 5, 6);
        max = Math.max(max, goal === "入塾人数" ? x + y + z : x + 3 * y + 4 * z - a - b - c);
      }
      const result = budget({ schools, goal, unit: 1, budget: cap });
      near(result.exhibit.trace.at(-1)[goal === "入塾人数" ? 1 : 2], max);
      assert.ok(result.exhibit.schools.every(s => s.allocated >= s.min && s.allocated <= s.max && s.forecast <= s.limit));
    }
  }
});

test("広告の反応ゼロ・空きなし・不正な配分単位と最低額を検査する", () => {
  assert.equal(budget({ factor: 0 }).exhibit.trace.length, 1);
  assert.equal(budget({ schools: "A,20000,5,10000,0,20000,0,1000" }).exhibit.trace[0][0], 0);
  assert.throws(() => budget({ budget: 1 }), /最低/);
  assert.throws(() => budget({ unit: 1 }), /3,000/);
  assert.throws(() => budget({ unit: 3000 }), /整数倍/);
  assert.throws(() => budget({ schools: "A,0,0,10,0,0,10,5" }), /広告費/);
});

test("欠席の集中は組合せによる片側確率と比較数で補正し、直近の連続とは別に判定する", () => {
  const p = attendance().exhibit.people.find(x => x.id === "S01");
  const mon = p.tests.find(t => t.key === "月曜");
  // 月曜6回の全てで欠席した配置は、12回から6回を選ぶ924通りの1通りだけ。
  near(mon.p, 1 / 924);
  near(mon.q, 3 / 924);
  assert.deepEqual(p.flags, ["月曜に集中"]);
  assert.equal(p.streak, 0);
  const history = "A,2027-05-13,遅\nA,2027-05-10,欠\nA,2027-05-12,欠\nA,2027-05-11,休";
  assert.equal(attendance({ history }).exhibit.people[0].streak, 0);
  assert.equal(attendance({ history, late: "欠席扱い" }).exhibit.people[0].streak, 3);
});

test("直近の欠席急増と出欠の欠落・重複を区別する", () => {
  const history = many(12, i => "S1,2027-06-" + String(i + 1).padStart(2, "0") + (i < 7 ? ",出" : ",欠")).join("\n");
  const [p] = attendance({ history }).exhibit.people;
  assert.equal(p.tests.length, 1);
  near(p.tests[0].p, 1 / 792);
  assert.equal(p.tests[0].flag, true);
  assert.equal(attendance({ history, window: 4 }).exhibit.people[0].streak, 4);
  for (const s of ["A,2027-04-31,欠", "A,2027-04-11,休", "A,2027-04-11,欠\nA,2027-04-11,出", "A,2027-04-11,病"]) {
    assert.throws(() => attendance({ history: s }));
  }
});

test("4科目の全64種類の重複グラフを別途列挙して未配置・使用枠・休憩不足を照合", () => {
  const slots = "A,2027-02-01,10:00,11:00,2\nB,2027-02-01,11:05,12:00,2\nC,2027-02-02,10:00,11:00,2";
  const courses = "E0,科目1,*\nE1,科目2,*\nE2,科目3,*\nE3,科目4,A/B";
  const pairs = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
  for (let mask = 0; mask < 64; mask++) {
    const links = pairs.filter((_, i) => mask & (1 << i));
    const roster = ["S0,E0", ...links.map(([a, b], i) => "S" + (i + 1) + ",E" + a + "/E" + b)].join("\n");
    let best = [5, 5, 10];
    for (let k = 0; k < 64; k++) {
      const a = [0, ...many(3, i => Math.floor(k / 4 ** i) % 4 - 1)];
      if (a[3] === 2 || [0, 1, 2].some(slot => a.filter(x => x === slot).length > 2)) continue;
      if (links.some(([i, j]) => a[i] >= 0 && a[i] === a[j])) continue;
      const score = [a.filter(x => x < 0).length, new Set(a.filter(x => x >= 0)).size,
        links.filter(([i, j]) => a[i] >= 0 && a[j] >= 0 && a[i] + a[j] === 1).length];
      if (better(score, best)) best = score;
    }
    const answer = exams({ slots, courses, roster, fixed: "E0,A" });
    assert.deepEqual(answer.metrics.map(a => a[1]), best);
    assert.equal(answer.events.length, 4 - best[0]);
    assert.equal(answer.exhibit.subjects[0].slot, 0);
  }
});
test("試験時間割は固定の競合・重複する実施枠を拒否し、上限に達した結果は暫定と表示", () => {
  assert.throws(() => exams({ fixed: "M1,A\nE1,A" }), /競合/);
  assert.throws(() => exams({ fixed: "E2,D" }), /固定/);
  assert.throws(() => exams({ slots: "A,2027-01-01,09:00,10:00,1\nB,2027-01-01,09:10,10:10,2" }), /重な/);
  const courses = many(13, i => "E" + i + ",科目" + i + ",*").join("\n");
  assert.match(exams({ courses, roster: "S1,E0", fixed: "", search: 10 }).title, /暫定/);
  assert.equal(scheduleICS("exam-coloring", exams().events, 1).match(/BEGIN:VEVENT/g).length, 6);
});

test("寿命モデルの推定値は右打切りを含む対数尤度を局所最大化する", () => {
  const { model, active, interval, curve } = reliability().exhibit;
  const { shape: k, scale: eta, mean } = model;
  const age = tools[4].example.history.split("\n").map(row => {
    const [, a, b] = row.split(",");
    return [(Date.parse(b === "-" ? "2027-04-01" : b) - Date.parse(a)) / 86400000, b !== "-"];
  });
  const ll = (shape, scale) => sum(age.map(([t, failed]) =>
    (failed ? Math.log(shape / scale) + (shape - 1) * Math.log(t / scale) : 0) - (t / scale) ** shape));
  for (const x of [k * .99, k, k * 1.01]) for (const y of [eta * .99, eta, eta * 1.01]) assert.ok(ll(k, eta) >= ll(x, y));
  const integral = (t, n) => sum(many(n, i => Math.exp(-(((i + .5) * t / n / eta) ** k)))) * t / n;
  near(mean, integral(5000, 25000), 1e-5);
  const rate = t => (75000 - 57000 * Math.exp(-((t / eta) ** k))) / integral(t, 20000);
  near(curve[interval][2], rate(interval), 1e-6);
  assert.ok(rate(interval - 1) > rate(interval) && rate(interval + 1) > rate(interval));
  for (const a of active) {
    const s = x => Math.exp(-((x / eta) ** k));
    near(a.risk, 1 - s(a.age + 60) / s(a.age));
  }
});

test("故障交換の方が安い場合と故障記録の不足、期間の重複、寿命が全件同じ場合を扱う", () => {
  const r = reliability({ failure: 100, prevent: 50000 });
  assert.equal(r.exhibit.interval, null);
  assert.equal(r.events.length, 0);
  assert.equal(reliability().events.length, 4);
  for (const h of ["A,2026-01-01,-", "A,2026-01-01,2026-04-11\nA,2026-03-01,2026-11-01",
    "A,2026-01-01,2026-01-02\nB,2026-01-01,2026-01-02", "A,2028-01-01,-"]) assert.throws(() => reliability({ history: h }));
  assert.throws(() => reliability({ start: 800, end: 799 }), /最短/);
});

test("優先改善マップの抽出と非表示条件を確認し、同一人物の回答ペアを維持する", () => {
  const answers = "A,G,講習,5,3\nB,G,講習,4,2\nC,G,講習,3,1\nD,H,講習,3,3";
  const r = survey({ answers, segment: "G" });
  const e = r.exhibit.entries[0];
  assert.equal(e.n, 3);
  assert.deepEqual([e.low, e.gap, e.high], [2, 2, 2]);
  assert.equal(e.priority, "優先改善");
  const small = survey({ answers, segment: "H" });
  assert.equal(small.exhibit.entries.length, 0);
  assert.equal(small.tables[0].rows.length, 0);
  const all = survey();
  assert.deepEqual(all, survey());
  assert.notDeepEqual(all, survey({ seed: "333" }));
  assert.doesNotMatch(JSON.stringify(all), /P0[1-6]/);
  assert.deepEqual(all.exhibit.entries.map(x => x.priority), ["優先改善", "経過確認", "重点維持", "維持"]);
});
test("アンケートの重複、評点の範囲外、所属の不一致を検出する", () => {
  for (const answers of ["A,G,資料,1,5\nA,G,資料,2,3", "A,G,資料,2,0", "A,G,資料,5,4\nA,H,講習,4,2"]) {
    assert.throws(() => survey({ answers }));
  }
  assert.throws(() => survey({ segment: "未登録" }), /所属/);
});

test("保護者への差し込みは照合済みだけを処理し、複数人の文面は一覧コピーとCSVから除く", () => {
  const r = merge();
  assert.equal(r.exhibit.permitted.length, 2);
  assert.equal(r.exhibit.blocked, 2);
  assert.match(r.tables[0].rows[2][4], /宛先ID不一致/);
  assert.match(r.tables[0].rows[3][4], /連絡停止/);
  for (const s of [plainText(r, true), csv(r.tables[0])]) assert.doesNotMatch(s, /様|面談担当|学習者[A-D]/);
  assert.equal(r.exhibit.permitted[0].body, "A様\n\nいつもお世話になっております。\n学習者Aさんの面談は、2027/06/05（土）14:00から第1教室で行います。\n学習記録をお持ちください。\nどうぞよろしくお願いいたします。\n\n中央教室　面談担当");
  assert.doesNotMatch(r.exhibit.permitted[1].body, /A様|学習者A|学習記録|^-$|\{.*?\}/m);
  assert.equal(merge({ max: 30 }).exhibit.blocked, 4);
});

test("連絡先の食い違い、重複予定、名簿外、未定義のタグ、本文への差し込み記号を検出する", () => {
  const line = "S01,F01,学習者A,2027-04-01,12:00,教室,-";
  for (const entries of [line + "\n" + line, line.replace("学習者A", "学習者B"), line.replace("S01", "S99")]) {
    assert.equal(merge({ entries }).exhibit.permitted.length, 0);
  }
  for (const message of ["{保護者}", "{保護者}{生徒}{日付}{時刻}{住所}", "{保護者}{生徒}{日付}{時刻}{"]) {
    assert.throws(() => merge({ message }));
  }
  assert.throws(() => merge({ directory: "A,X,児童A,A様,可\nB,X,児童B,B様,可" }), /宛名/);
  assert.throws(() => merge({ entries: line.slice(0, -1) + "{生徒}" }), /波かっこ/);
});

test("二重採点を独立に全列挙し、総数・カバーする答案数・負担の平方和の順を検算する", () => {
  const graders = "A,*,1,3\nB,*,2,3\nC,*,0,2";
  const ids = ["A", "B", "C"], prior = [1, 2, 0];
  const bitCount = x => ids.filter((_, i) => x & (1 << i)).length;
  for (const fairness of ["既存分を含む", "今回の採点のみ"]) for (let mask = 0; mask < 16; mask++) {
    const exclude = [mask & 7, mask & 8 ? 2 : 0, 1];
    const scripts = exclude.map((x, i) => "P" + i + ",数,2," + (ids.filter((_, j) => x & (1 << j)).join("/") || "-")).join("\n");
    const key = a => {
      const loads = ids.map((_, j) => a.filter(x => x & (1 << j)).length);
      if (loads[0] > 2 || loads[1] > 1 || loads[2] > 2) return null;
      return [-sum(loads), -a.filter(Boolean).length,
        sum(loads.map((x, i) => (x + (fairness === "既存分を含む" ? prior[i] : 0)) ** 2))];
    };
    let best = [1, 1, 100];
    for (let n = 0; n < 512; n++) {
      const a = many(3, i => Math.floor(n / 8 ** i) % 8);
      if (a.some((x, i) => x & exclude[i] || bitCount(x) > 2)) continue;
      const score = key(a);
      if (score && better(score, best)) best = score;
    }
    const solution = grading({ graders, scripts, fairness, fixed: "" }).exhibit;
    const a = solution.scripts.map(s => {
      assert.equal(new Set(s.assigned).size, s.assigned.length);
      assert.ok(s.assigned.every(id => !s.blocked.includes(id)));
      return sum(s.assigned.map(id => 1 << ids.indexOf(id)));
    });
    assert.deepEqual(key(a), best);
  }
});
test("採点の固定と上限は厳守し、担当なしと2人目不足を区別する", () => {
  assert.deepEqual(grading().exhibit.scripts[0].assigned.sort(), ["T2", "T4"]);
  const result = grading({ graders: "T1,英語,0,1", scripts: "P1,英語,2,-\nP2,国語,2,-", fixed: "" });
  assert.deepEqual(result.metrics.map(e => e[1]), ["1 / 4", "1枚", "1枚"]);
  for (const fixed of ["P01,T1", "P01,T2\nP01,T2", "P06,T2", "P05,T3\nP05,T4"]) assert.throws(() => grading({ fixed }));
  assert.throws(() => grading({ graders: "T1,*,0,0\nT2,*,3,3\nT3,*,0,1" }), /上限/);
});

test("予防費と故障費が等しい場合と故障率が時間とともに下がる場合、定期交換は推奨しない", () => {
  const equal = reliability({ prevent: 50000, failure: 50000, end: 7300 });
  assert.equal(equal.exhibit.interval, null);
  assert.ok(equal.exhibit.curve.slice(1).every(p => p[2] >= equal.exhibit.baseline - 1e-9));
  const decreasing = reliability({
    history: "A,2027-02-01,2027-02-02\nB,2027-02-01,2027-02-03\nC,2027-02-01,2027-03-24",
    prevent: 1, failure: 50000, start: 1, end: 60,
  });
  assert.ok(decreasing.exhibit.model.shape < 1);
  assert.equal(decreasing.exhibit.interval, null);
});

test("差し込み文内のカンマと置換用の特殊文字はそのまま残し、同じ宛先の兄弟でも本文は分離する", () => {
  const data = merge({
    directory: "S1,F1,兄,保護者様,可\nS2,F1,弟,保護者様,可",
    entries: "S1\tF1\t兄\t2027-04-02\t14:00\t北\t宿題は1,2番です。$&\nS2,F1,弟,2027-04-01,16:00,南,-",
  });
  const [a, b] = data.exhibit.permitted;
  assert.equal(data.exhibit.blocked, 0);
  assert.match(a.body, /兄さん.*14:00/);
  assert.ok(a.body.includes("宿題は1,2番です。$&"));
  assert.doesNotMatch(b.body, /兄|宿題|北|14:00/);
});
