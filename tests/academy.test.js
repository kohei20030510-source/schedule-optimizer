"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../tools/academy.js");
const project = require("../workshops/project.js");
const { scheduleICS } = require("../studios/calendar.js");
const { csv } = require("../export.js");

const [schedule, quiz, memory, risk, queue] = tools.map(t => (options = {}) => t.run({ ...t.example, ...options }));
const near = (a, b, err = 1e-8) => assert.ok(Math.abs(a - b) <= err, a + " ≈ " + b);
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const sum = values => values.reduce((s, x) => s + x, 0);

test("塾の応用5本は設定と記録だけで図表を含めて復元でき、空欄・範囲外・不正選択を検査する", () => {
  assert.equal(tools.length, 5);
  for (const t of tools) {
    const tool = project.integrated(t, "classroom");
    const b = new project.Book(project.frame(tool.example, "条件A", 7));
    b.pin();
    const result = project.execute(tool, b.current);
    const restored = project.restore(tool, JSON.parse(JSON.stringify(b.data())));
    assert.deepEqual(project.execute(tool, restored.current), result);
    assert.ok(result.exhibit && result.note && result.tables.length);
    for (const table of result.tables) {
      assert.ok(csv(table).startsWith("\ufeff"));
      assert.ok(table.rows.every(r => r.length === table.headers.length));
    }
    assert.doesNotMatch(JSON.stringify(result), /Infinity|NaN|undefined/);
    for (const field of tool.fields) {
      if (!field.optional) assert.throws(() => t.run({ ...t.example, [field.key]: "" }));
      if (field.options || field.type === "number") assert.throws(() => t.run({ ...t.example, [field.key]: "NaN" }));
      if (field.type === "number") {
        assert.throws(() => t.run({ ...t.example, [field.key]: String(field.max + 1) }));
        if (field.step === 1) assert.throws(() => t.run({ ...t.example, [field.key]: String(field.min + .5) }));
      }
    }
  }
});

test("時間割は既存優先と希望優先で優先順位が変わり、固定・担当禁止・生徒の同時在室を守る", () => {
  const a = schedule(), b = schedule({ priority: "rank" });
  assert.deepEqual(a.metrics.map(m => m[1]), ["6 / 6", 0, 1, 1]);
  assert.deepEqual(b.metrics.map(m => m[1]), ["6 / 6", 0, 2, 0]);
  for (const r of [a, b]) {
    const selected = r.exhibit.assigned;
    assert.equal(selected[0].status, "固定");
    assert.equal(selected.find(c => c.id === "L5").teacher, "T2");
    assert.ok(selected.every(c => c.students.length <= (c.room === "R1" ? 3 : 2)));
    assert.doesNotMatch(scheduleICS("timetable-repair", r.events, 2), /S1|S2/);
    const locked = r.exhibit.baseline.map(([id, slot, t, room]) => [id, slot, t, room, "固定"].join(",")).join("\n");
    assert.ok(schedule({ current: locked }).exhibit.assigned.every(c => c.status === "固定"));
  }
});
const twoSlots = {
  slots: "A,2027-04-05,17:00,18:00\nB,2027-04-05,18:00,19:00",
  staff: "P,英語,*,2\nQ,英語,*,2", rooms: "R,2,*\nS,3,*", current: "", excluded: "",
  lessons: "X,英語,A,A\nY,英語,A,B",
};

test("別IDの重複枠も排除し、授業取消や競合の理由を報告する", () => {
  assert.equal(schedule(twoSlots).events.length, 2);
  const clash = { ...twoSlots, slots: twoSlots.slots.replace("18:00,19", "17:50,19") };
  const result = schedule(clash);
  assert.equal(result.events.length, 1);
  assert.match(result.tables[0].rows[0].at(-1), /生徒/);
  assert.throws(() => schedule({ ...clash, current: "X,A,P,R,固定\nY,B,Q,S,固定" }), /固定/);
  assert.throws(() => schedule({ ...clash, current: "X,B,P,R,固定" }), /固定/);
  assert.throws(() => schedule({ ...twoSlots, excluded: "A,G" }), /登録/);
  const dropped = schedule({ ...twoSlots, staff: "P,数学,*,1", current: "X,A,P,R,可" });
  assert.equal(dropped.events.length, 0);
  assert.equal(dropped.metrics[2][1], 1);
  assert.equal(dropped.exhibit.baseline.length, 1);
});

test("制約付き再編成を全列挙で独立検算し、未配置数と優先順位をともに照合する", () => {
  // 各ケースは3授業、各2枠・2教室・2講師と未配置。直接直積を走査する。
  const choices = [null, ...["A", "B"].flatMap(slot => ["P", "Q"].flatMap(t => ["R", "S"].map(r => [slot, t, r])))];
  const ids = ["X", "Y", "Z"], original = [["B", "P", "R"], ["B", "Q", "S"], null];
  function better(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  }
  for (let mask = 0; mask < 64; mask++) {
    const available = [mask & 1 ? "A" : "AB", mask & 2 ? "B" : "AB", mask & 4 ? "BA" : "AB"];
    const groups = ["U", mask & 8 ? "U" : "V", "W"];
    const cap = mask & 16 ? 1 : 2;
    const valid = rows => {
      let staff = 0;
      for (let i = 0; i < rows.length; i++) {
        if (!rows[i]) continue;
        const [s, t, r] = rows[i];
        if (!available[i].includes(s) || (t === "P" && ++staff > cap) || (mask & 32 && groups[i] === "U" && t === "P")) return false;
        for (let j = 0; j < i; j++) {
          const other = rows[j];
          if (other && other[0] === s && (other[1] === t || other[2] === r || groups[i] === groups[j])) return false;
        }
      }
      return true;
    };
    function score(rows, keep) {
      let missing = 0, change = 0, edits = 0, rank = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i], old = original[i];
        if (!row) missing++;
        else rank += available[i].indexOf(row[0]);
        if (old && (!row || old.join() !== row.join())) {
          change++;
          if (row) edits += old.filter((x, j) => row[j] !== x).length;
        }
      }
      return keep ? [missing, change, edits, rank] : [missing, rank, change, edits];
    }
    for (const keep of [true, false]) {
      let best = [4];
      for (const x of choices) for (const y of choices) for (const z of choices) {
        const trial = [x, y, z];
        if (!valid(trial)) continue;
        const key = score(trial, keep);
        if (better(key, best)) best = key;
      }
      const solved = schedule({
        ...twoSlots, priority: keep ? "keep" : "rank", current: "X,B,P,R,可\nY,B,Q,S,可",
        excluded: mask & 32 ? "U,P" : "", staff: "P,英語,*," + cap + "\nQ,英語,*,2",
        lessons: ids.map((id, i) => [id, "英語", groups[i], available[i].split("").join("/")].join(",")).join("\n"),
      });
      const rows = ids.map(id => {
        const c = solved.exhibit.assigned.find(x => x.id === id);
        return c ? [c.slot, c.teacher, c.room] : null;
      });
      assert.ok(valid(rows));
      assert.deepEqual(score(rows, keep), best);
    }
  }
});

test("候補検査を制限した場合は暫定と明記し、計算規模の上限も守る", () => {
  const v = { ...twoSlots, lessons: many(12, i => "X" + i + ",英語,C" + i + ",*").join("\n"), effort: "10" };
  const out = schedule(v);
  assert.match(out.title, /暫定/);
  assert.equal(out.exhibit.assigned.length, 4);
  assert.throws(() => schedule({
    ...v, staff: many(29, i => "P" + i + ",英語,*,2").join("\n"),
    rooms: many(20, i => "R" + i + ",2,*").join("\n"), lessons: many(20, i => "L" + i + ",英語,C" + i + ",*").join("\n"),
  }), /18,000/);
});

test("適応演習で同じ1問への正誤が次問を変え、推定平均と幅を更新する", () => {
  const start = quiz().exhibit, good = quiz({ responses: "A07,５" }).exhibit, wrong = quiz({ responses: "A07,6" }).exhibit;
  assert.equal(start.next.id, "A07");
  near(start.next.probability, .5);
  assert.equal(good.next.id, "A08");
  assert.equal(wrong.next.id, "A06");
  near(good.stats.mean, -wrong.stats.mean);
  assert.ok(good.stats.sd < start.stats.sd && wrong.stats.sd < start.stats.sd);
  assert.equal(good.history[0].ok, true);
  near(sum(good.posterior), 1);
  // 対称な事前分布、難易度0・識別力1で正答したときの直接計算。
  const expectedMean = 2 * sum(start.theta.map((t, i) => t / (1 + Math.exp(-t)) * start.posterior[i]));
  near(good.stats.mean, expectedMean);
  assert.equal(quiz({ responses: "A07,5", questions: "1" }).exhibit.next, null);
  assert.equal(quiz({ responses: "A07,5\nA08,-2\nA09,!" , precision: "1" }).exhibit.next, null);
});

test("適応演習は別解や照合方法、全問正解・全問不正解の極端な履歴に対応する", () => {
  const v = { items: "A,0,1,果物,Apple|りんご,英語でも可", responses: "A,apple" };
  assert.equal(quiz(v).exhibit.history[0].ok, true);
  assert.equal(quiz({ ...v, match: "case" }).exhibit.history[0].ok, false);
  for (const answer of ["1", "0"]) {
    const items = many(300, i => "Q" + i + ",3.8,3,計算,1,解説").join("\n");
    const responses = many(300, i => "Q" + i + "," + answer).join("\n");
    const out = quiz({ items, responses, questions: "300", initial: "-3", spread: ".3" });
    assert.equal(out.exhibit.next, null);
    near(sum(out.exhibit.posterior), 1);
    assert.ok(Number.isFinite(out.exhibit.stats.sd));
  }
  for (const responses of ["A07,5\nA07,5", "None,5", "A01,", "A07,5,5"]) assert.throws(() => quiz({ responses }));
  assert.throws(() => quiz({ items: "a,9,1,問,答,例" }), /難易度/);
});

test("忘却曲線では正答で間隔が伸び、誤答では縮まり、当日以内の再予約を避ける", () => {
  const attempts = "X,2027-04-04,初\nX,2027-04-15,";
  const correct = memory({ attempts: attempts + "正" }).exhibit.list[0];
  const wrong = memory({ attempts: attempts + "誤" }).exhibit.list[0];
  assert.ok(correct.days > wrong.days);
  assert.ok(correct.half > wrong.half);
  for (const item of [correct, wrong]) {
    near(item.current, 1);
    assert.ok(item.next > "2027-04-15");
    for (const [i, [, low, mid, high]] of item.curve.entries()) {
      assert.ok(low <= high);
      if (i) assert.ok(mid < item.curve[i - 1][2]);
    }
  }
  const cap = memory({ attempts: "A,2027-04-15,初", horizon: "1" });
  assert.equal(cap.exhibit.list[0].next, "2027-04-16");
  assert.equal(memory({ attempts: "A,2027-04-01,初" }).exhibit.list[0].next, "2027-04-15");
});

test("忘却曲線は記録の順不同を許容し、未来・重複・初回の取り違えを拒否", () => {
  const lines = tools[2].example.attempts.split("\n");
  assert.deepEqual(memory({ attempts: lines.reverse().join("\n") }), memory());
  for (const attempts of ["A,2027-04-16,初", "B,2027-03-03,正", "C,2027-04-01,初\nC,2027-04-01,誤",
    "D,2027-02-29,初", "C,2027-04-01,初\nC,2027-04-02,初", "B,2027-02-03,良"]) {
    assert.throws(() => memory({ attempts }));
  }
  const plan = memory();
  assert.equal(scheduleICS("memory-fit", plan.events, 15).match(/BEGIN:VEVENT/g).length, 4);
});


test("収支試算は入退塾ゼロの定常状態で給与端数を切り上げ、講習収入と固定費を当月だけ計上", () => {
  const out = risk({
    month: "2027-12", duration: "2", active: "5", capacity: "5", join: "0", quit: "0", fee: "500", cash: "100",
    fixed: "1000", variable: "200", sessions: "1", group: "2", wage: "300", trials: "100",
    courses: "2028-01,100,1000,2,500",
  });
  // 通常 5×500−1000−5×200−3×300 = −400。講習分は 5×1000−3×2×300−500 = 2700。
  assert.deepEqual(out.tables[0].rows, [["2027-12", -300, -300, -300, 100, 100], ["2028-01", 2000, 2000, 2000, 0, 100]]);
  assert.equal(out.exhibit.threshold, 400);
  assert.equal(out.metrics[2][1], "300円");
  assert.deepEqual(out.tables[1].rows.map(r => r.slice(1)), [[5, 5, 5], [5, 5, 5]]);
});
test("入塾と退塾の分布を理論平均と照合し、同一シード・別シードを比較", () => {
  const args = { active: "100", capacity: "500", quit: "10", join: "5", duration: "1", courses: "", trials: "2000" };
  const out = risk(args);
  assert.deepEqual(risk(args), out);
  assert.notDeepEqual(risk({ ...args, seed: "81238" }), out);
  near(out.tables[3].rows[0][1], 5, .3);
  near(out.tables[3].rows[0][2], 10, .35);
  const cap = risk({ ...args, capacity: "100", quit: "0" });
  assert.equal(cap.tables[3].rows[0][1], 0);
  near(cap.tables[3].rows[0][3], 5, .3);
  const empty = risk({ ...args, quit: "100", join: "0" });
  assert.equal(empty.exhibit.profiles[0].enrolled[1], 0);
});
test("収支試算の期間外、過大な入力、重複の講習、定員超過を検出", () => {
  for (const args of [
    { capacity: "1" }, { courses: "2026-01,20,0,2,3" }, { courses: "2027-04,20,1,2,3\n2027-04,20,1,2,3" },
    { month: "2027-00" }, { courses: "2027-04,101,1,1,1" }, { trials: "2000", duration: "24", capacity: "500", quit: "50", join: "100" },
  ]) assert.throws(() => risk(args));
});
test("待ち行列は同じ質問を2案に使い、時間帯別に未対応を含めた集計を行う", () => {
  const same = queue({ slots: "16:00,17:30,25,2,2\n17:30,19:00,18,1,1", days: "100", distribution: "same" });
  const [a, b] = same.exhibit.summary;
  assert.deepEqual(a.sample, b.sample);
  assert.deepEqual(a.aggregate, b.aggregate);
  near(a.aggregate.arrivals, 64.5, 3);
  assert.ok(a.sample.every(r => r.duration === 7));
  const [now, plan] = queue().exhibit.summary;
  assert.deepEqual(now.sample.map(r => [r.arrival, r.duration]), plan.sample.map(r => [r.arrival, r.duration]));
  assert.ok(now.aggregate.timely < plan.aggregate.timely);
  assert.ok(now.aggregate.unserved > plan.aggregate.unserved);
});
test("待ち行列をシフト変化のない受付の最早空き時刻法で照合する", () => {
  const result = queue({ slots: "12:00,14:00,50,2,3", service: "8", patience: "5", days: "10" });
  const seen = [];
  for (const [i, s] of result.exhibit.summary.entries()) {
    const free = Array(i + 2).fill(720);
    for (const row of s.sample) {
      const first = Math.max(Math.min(...free), row.arrival);
      const accepted = first - row.arrival <= 5 && first < 840;
      assert.equal(row.served, accepted);
      if (accepted) {
        near(row.leave, first);
        near(row.finish, first + row.duration);
        free[free.indexOf(Math.min(...free))] = row.finish;
      } else near(row.leave, Math.min(840, row.arrival + 5));
    }
    seen.push(s.sample.length);
  }
  assert.equal(seen[0], seen[1]);
  assert.ok(seen[0] > 40);
});
test("対応中のまま配置が減った区間だけを延長とし、閉場時をまたいだ未対応を扱う", () => {
  const result = queue({ slots: "16:00,16:04,180,1,0\n16:04,16:08,0,0,0\n16:08,16:20,0,1,0",
    days: "10", service: "12", distribution: "same", patience: "0" });
  const [now, none] = result.exhibit.summary;
  assert.equal(now.aggregate.overtime, 4);
  assert.equal(none.aggregate.timely, 0);
  assert.equal(none.aggregate.arrivals, none.aggregate.unserved);
  assert.equal(none.aggregate.mean, null);
  assert.equal(none.byBlock[2].timely, null);
  assert.ok(none.sample.every(s => !s.served && s.arrival === s.leave));
});
test("待ち行列で重複、空白区間、日計0件、計算上限超過を拒否", () => {
  for (const slots of [
    "16:00,17:00,20,1,1\n16:50,17:10,10,1,1", "16:00,17:00,5,1,1\n17:10,17:30,10,1,1",
    "16:00,17:00,0,1,0", "15:00,18:00,150,1,2", "17:00,17:00,3,1,1", "16:00,18:00,120,1,2",
  ]) assert.throws(() => queue({ slots }));
});

test("資金不足の信頼区間をスコア検定の境界式で確かめ、0件・全件にも対応する", () => {
  const out = risk();
  for (const [, hits, trials, point, low, high] of out.tables.at(-1).rows) {
    assert.ok(0 <= low && low <= point && point <= high && high <= 100);
    // Wilson区間の端点は n(p - 推定値)² = z² p(1 − p) を満たす。%表示の丸めを許容。
    for (const q of [low / 100, high / 100]) {
      near(trials * (q - hits / trials) ** 2, 1.959964 ** 2 * q * (1 - q), .005);
    }
  }
  const v = { active: "0", join: "0", courses: "", fixed: "1", trials: "100", duration: "1" };
  assert.deepEqual(risk({ ...v, cash: "0" }).exhibit.profiles[0].interval, [96.3, 100]);
  assert.deepEqual(risk({ ...v, cash: "1" }).exhibit.profiles[0].interval, [0, 3.7]);
});

test("同じ配置では日ごとの差が0、案を交換すると改善日数と悪化日数も入れ替わる", () => {
  const delta = opts => queue(opts).tables.at(-1).rows[0];
  assert.deepEqual(delta({ slots: "16:00,17:00,10,1,1" }), [0, 300, 0, 0, 0, 0, 0]);
  const [more, same, less, gain] = delta({});
  const slots = tools[4].example.slots.split("\n").map(line => {
    const [a, b, rate, present, plan] = line.split(",");
    return [a, b, rate, plan, present].join(",");
  }).join("\n");
  assert.deepEqual(delta({ slots }).slice(0, 4), [less, same, more, -gain]);
});
