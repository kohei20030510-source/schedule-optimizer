"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const { Script } = require("node:vm");

const root = join(__dirname, "..");
const read = file => readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n");
const offline = read("dist/manabi-tools.html");
const source = read("index.html");

test("配布用HTMLは単一ファイルで、外部参照と通信を必要としない", () => {
  assert.match(offline, /connect-src 'none'/);
  assert.match(offline, /default-src 'none'/);
  assert.doesNotMatch(offline, /<(script|img|link)\b[^>]*?(src|href)="(?!data:)/);
  for (const [, path] of source.matchAll(/(?:src|href)="(assets\/.+?\.svg)"/g)) {
    assert.ok(offline.includes(Buffer.from(read(path)).toString("base64")), path);
  }
});

test("配布版の全スクリプトとスタイルがソースの内容・順序と一致し、実行許可の対象になっている", () => {
  const policy = offline.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  for (const [tag, extension] of [["script", "js"], ["style", "css"]]) {
    const links = [...source.matchAll(new RegExp('(?:src|href)="([^"]+\\.' + extension + ')"', 'g'))];
    const blocks = [...offline.matchAll(new RegExp('<' + tag + '>(.*?)</' + tag + '>', 'gs'))];
    const allowed = policy.split("; ").find(rule => rule.startsWith(tag + "-src ")).split(" ").slice(1);
    assert.ok(links.length);
    assert.equal(blocks.length, links.length);
    assert.equal(blocks.length, allowed.length);
    links.forEach(([, file], index) => {
      const content = blocks[index][1];
      assert.ok(read(file) === content, file + " の変更後に node scripts/build.js を実行してください。");
      const hash = createHash("sha256").update(content).digest("base64");
      assert.equal(allowed[index], "'sha256-" + hash + "'");
      if (tag === "script") new Script(content, { filename: file });
    });
  }
});
