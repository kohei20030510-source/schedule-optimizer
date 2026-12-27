"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { plainText, csv } = require("../export.js");

const groups = ["classroom", "operations", "study", "materials", "math", "campus"];
const tools = groups.flatMap(group => require("../tools/" + group + ".js"));
const project = require("../workshops/project.js");
for (const group of ["office", "teaching", "college", "engineering", "desk", "seminar", "lab", "school", "lessons", "undergrad", "research", "design", "academy", "scanner", "logic", "models", "physics", "mechanism",
  "branch", "pedagogy", "computing", "inference", "dynamics"]) {
  for (const tool of require("../tools/" + group + ".js")) tools.push(project.integrated(tool, group));
}

test("分野別196本の識別子と各ツールの入力項目は重複しない", () => {
  assert.equal(tools.length, 196);
  assert.equal(new Set(tools.map(t => t.id)).size, tools.length);
  for (const t of tools) {
    assert.match(t.id, /^[a-z]+(-[a-z]+)*$/);
    assert.equal(new Set(t.fields.map(f => f.key)).size, t.fields.length);
    assert.deepEqual(t.fields.map(f => f.key).sort(), Object.keys(t.example).sort());
  }
});

test("全ツールで入力例が使え、表の列数が一致する", () => {
  for (const t of tools) {
    for (const field of t.fields) {
      const sample = t.example[field.key];
      assert.equal(typeof sample, "string");
      if (!field.optional) assert.ok(sample.trim());
      if (field.options) assert.ok(field.options.some(([id]) => id === sample));
      if (sample && field.type === "number") {
        assert.ok(Number(sample) >= field.min && Number(sample) <= field.max);
      }
    }
    const data = t.run({ ...t.example });
    assert.ok(plainText(data, false).length > 0);
    assert.doesNotMatch(plainText(data, true), /undefined|NaN|Infinity/);
    for (const table of data.tables || []) {
      assert.ok(table.headers.length);
      for (const row of table.rows) assert.equal(row.length, table.headers.length);
    }
  }
});

test("解答は選んだときだけコピーする。授業報告の文面には見出しを付けない", () => {
  const result = { title: "テスト", text: "問1", answers: "解説" };
  assert.equal(plainText(result, false), "テスト\n\n問1");
  assert.equal(plainText(result, true), "テスト\n\n問1\n\n解答\n解説");
  const t = tools.find(t => t.id === "lesson-report");
  const report = t.run(t.example);
  assert.equal(plainText(report, false), report.text);
});

test("CSVはBOMを付け、カンマと二重引用符を含むセルを保持する", () => {
  const table = { headers: ["語句", "例文"], rows: [["a,b", 'say "hi"']] };
  assert.equal(csv(table), '\ufeff"語句","例文"\r\n"a,b","say ""hi"""\r\n');
});

test("CSVと表のコピーで数式のような入力を文字列にする", () => {
  const table = { headers: ["回答"], rows: [["=1+2"], [" +2+3"], ["＠a"], ["-1+1"], [-4], ["+1,000 円"]] };
  const tsv = plainText({ tables: [table] }, false);
  assert.equal(tsv, "回答\n'=1+2\n' +2+3\n'＠a\n'-1+1\n-4\n+1,000 円");
  assert.ok(csv(table).includes('"\'=1+2"'));
  assert.ok(!csv(table).includes("'"+ "-4"));
});

test("ブラウザ用ファイルはローカルの参照だけを使う", () => {
  const root = path.join(__dirname, "..");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /connect-src 'none'/);
  for (const [, file] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    assert.match(file, /^[\w./-]+$/);
    assert.ok(fs.existsSync(path.join(root, file)));
  }
});
