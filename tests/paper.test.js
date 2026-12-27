"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sample, compose, mix, grade } = require("../studios/paper.js");
const math = require("../tools/math.js");

function completeTest() {
  const config = sample();
  const template = config.sections[0];
  config.sections = math.map(({ id }, i) => ({
    ...template, topic: id, uid: i + 1, count: 10, points: i + 1
  }));
  return config;
}

test("数学テスト ／ 設定のJSON保存と再読込で、問題と配点と解説が再現される", () => {
  const config = sample();
  const result = compose(config);
  assert.equal(result.count, 6);
  assert.equal(result.total, 30);
  assert.deepEqual(result.sections.map(s => s.subtotal), [15, 15]);
  assert.deepEqual(compose(JSON.parse(JSON.stringify(config))), result);
  assert.deepEqual(config, sample());
  assert.notDeepEqual(compose({ ...config, seed: 129 }).sections[0].items, result.sections[0].items);
});

test("数学テスト ／ 全分野を一度に設定して120問の解答と解説を対応させる", () => {
  const config = completeTest();
  const result = compose(config);
  assert.equal(result.count, 120);
  assert.equal(result.total, 780);
  const questions = new Set();
  for (const section of result.sections) {
    assert.equal(section.items.length, 10);
    for (const { question, answer, work } of section.items) {
      assert.ok(question && answer && work);
      assert.doesNotMatch(question + answer + work, /undefined|NaN|Infinity/);
      questions.add(question);
    }
  }
  assert.equal(questions.size, 120);
});

test("数学テスト ／ 既存の36形式それぞれと問題・正答・解説が一致する", () => {
  for (const tool of math) {
    for (const [kind] of tool.fields.find(f => f.key === "kind").options) {
      const config = sample();
      config.sections = [{ ...config.sections[0], topic: tool.id, kind, count: 4 }];
      const [section] = compose(config).sections;
      const original = tool.run({ kind, count: "4", seed: String(config.seed) });
      const text = section.items.map((item, i) => `問${i + 1}　${item.question}`).join("\n\n");
      const answers = section.items.map((item, i) => `問${i + 1}　${item.answer}\n${item.work}`).join("\n\n");
      assert.equal(text, original.text);
      assert.equal(answers, original.answers);
    }
  }
});

test("数学テスト ／ 同じ分野・形式でも重複せず、大問の移動や配点変更で問題が変わらない", () => {
  const config = sample();
  config.sections = config.sections.map(s => ({ ...s, topic: "counting", kind: "permute", count: 10 }));
  const initial = compose(config);
  assert.equal(new Set(initial.sections.flatMap(s => s.items.map(item => item.question))).size, 20);
  config.sections.reverse();
  config.sections[0].points = 100;
  config.sections[1].space = "none";
  const moved = compose(config);
  assert.equal(moved.total, 1050);
  assert.deepEqual(moved.sections[0].items, initial.sections[1].items);
  assert.deepEqual(moved.sections[1].items, initial.sections[0].items);
});

test("数学テスト ／ 同じ角度と三角比の組を使い切ったら重複印刷を止める", () => {
  const config = sample();
  config.sections = config.sections.map(s => ({ ...s, topic: "trigonometry", kind: "angles", count: 10 }));
  assert.throws(() => compose(config), /重複しない問題/);
});

test("数学テスト ／ 自動ミックスは分野が重ならず配点・解答欄・問題数を保持する", () => {
  const config = completeTest();
  const mixed = mix(config);
  assert.deepEqual(mix(config), mixed);
  assert.equal(new Set(mixed.sections.map(s => s.topic)).size, 12);
  for (const [i, section] of mixed.sections.entries()) {
    assert.deepEqual(section, { ...config.sections[i], topic: section.topic, kind: "mixed" });
  }
  assert.equal(compose(mixed).total, compose(config).total);
});

test("数学テスト ／ 設定ファイルの欠損・余分な項目・型・数値範囲・未対応の組合せを拒否", () => {
  const config = sample();
  const [section] = config.sections;
  assert.throws(() => compose(null), /設定/);
  assert.throws(() => compose({ ...config, extra: {} }), /設定/);
  for (const title of [123, "", " ", "a\nb", "名".repeat(41)]) {
    assert.throws(() => compose({ ...config, title }), /タイトル/);
  }
  for (const seed of [undefined, null, "1", 0, 1.5, NaN, 1000000]) {
    assert.throws(() => compose({ ...config, seed }), /プリント番号/);
  }
  for (const minutes of [0, 301, Infinity, true]) {
    assert.throws(() => compose({ ...config, minutes }), /試験時間/);
  }
  for (const sections of [null, [], [null], Array(13).fill(section), [section, section]]) {
    assert.throws(() => compose({ ...config, sections }), /大問/);
  }
  for (const patch of [
    { uid: 0 }, { uid: 13 }, { topic: "__proto__" }, { kind: "dice" }, { kind: "constructor" },
    { space: "bad" }, { points: 0 }, { points: 101 }, { count: 0 }, { count: 11 }, { count: 0.5 },
    { count: "5" }, { answers: ["bad"] }
  ]) {
    assert.throws(() => compose({ ...config, sections: [{ ...section, ...patch }] }), /大問1/);
  }
  assert.doesNotThrow(() => compose({ ...config, title: "名".repeat(40), seed: 999999, minutes: 300 }));
});

test("数学テスト ／ 部分点・未採点・0点の区別、採点CSVの元データ、範囲外の得点", () => {
  const paper = compose(sample());
  const [first, second, third] = paper.sections[0].items;
  const marks = new Map([[first.question, 5], [second.question, 0], [third.question, 3]]);
  const { score, checked, rows } = grade(paper, marks);
  assert.equal(score, 8);
  assert.equal(checked, 3);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[2], [1, "方程式", 3, 5, 3, third.answer]);
  assert.equal(rows[1][4], 0);
  assert.equal(rows[3][4], "未採点");
  for (const invalid of [-1, 6, 2.5, NaN]) {
    marks.set(second.question, invalid);
    assert.throws(() => grade(paper, marks), /大問1（2）の得点/);
  }
});
