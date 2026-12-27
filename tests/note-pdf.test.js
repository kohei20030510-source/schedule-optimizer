"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { blank, defaults, dimensions, validate, rotate, fit, layout, buildPdf } = require("../studios/note-pdf.js");

test("写真の保存内容は順序と切り抜きを保ち、不正な形式と上限超過を拒否", () => {
  const photo = { ...defaults(), data: "data:image/jpeg;base64,/9j/", crop: [0, 45, 0, 45] };
  const job = { ...blank(), photos: [photo] };
  const loaded = validate(job);
  assert.deepEqual(loaded, job);
  loaded.photos[0].crop[0] = 8;
  assert.equal(photo.crop[0], 0);
  for (const extra of [{ perPage: 3 }, { title: "x".repeat(49) }, { numbers: 1 }, { size: "constructor" },
    { photos: Array(21).fill(photo) }, { orientation: "free" }, { photos: [null] }]) {
    assert.throws(() => validate({ ...job, ...extra }));
  }
  for (const invalid of [{ angle: 45 }, { mono: "false" }, { crop: [46, 0, 0, 0] }, { data: "https://invalid/" }]) {
    assert.throws(() => validate({ ...job, photos: [{ ...photo, ...invalid }] }));
  }
});

test("90度ずつ回転させても切り抜いた辺が写真と一緒に動く", () => {
  const photo = { ...defaults(), crop: [1, 2, 3, 4] };
  const initial = structuredClone(photo);
  rotate(photo, true);
  assert.deepEqual(photo.crop, [4, 1, 2, 3]);
  rotate(photo, false);
  assert.deepEqual(photo, initial);
  for (let i = 0; i < 4; i++) rotate(photo, false);
  assert.deepEqual(photo, initial);
});

test("A4の縦・横、見出しとページ番号の有無、2枚配置で縦横比・余白を保つ", () => {
  const rect = { x: 0, y: 0, w: 200, h: 100 };
  assert.deepEqual(fit(400, 100, defaults(), rect), { x: 0, y: 25, w: 200, h: 50, scale: 0.5, cx: 100, cy: 50 });
  const cropped = fit(400, 100, { ...defaults(), crop: [0, 25, 0, 25] }, rect);
  assert.equal(cropped.h, 100);
  for (const orientation of ["portrait", "landscape"]) for (const perPage of [1, 2]) {
    for (const numbers of [true, false]) {
      const job = { ...blank(), orientation, perPage, numbers };
      const { width, height, header, margin, slots } = layout(job, 2100);
      assert.deepEqual([width, height], orientation === "portrait" ? [2100, 2970] : [2970, 2100]);
      assert.equal(header > 0, numbers);
      assert.equal(slots.length, perPage);
      if (perPage === 2) assert.ok(slots[1].x > slots[0].x + slots[0].w || slots[1].y > slots[0].y + slots[0].h);
      for (const slot of slots) {
        const fitted = fit(200, 100, { ...defaults(), angle: 90 }, slot);
        const epsilon = 1e-9;
        assert.ok(fitted.x >= margin - epsilon && fitted.y >= margin + header - epsilon);
        assert.ok(fitted.x + fitted.w <= width - margin + epsilon && fitted.y + fitted.h <= height - margin + epsilon);
        assert.equal(fitted.h / fitted.w, 2);
      }
    }
  }
});

test("画像の寸法は展開前にJPEGのマーカーとPNGのヘッダーから読む", () => {
  const jpeg = Uint8Array.from([255,216,255,224,0,4,9,0,255,194,0,12,8,1,0,2,0,2,1,1,0,0,255,217]);
  const png = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,7,0,0,0,9]);
  assert.deepEqual(dimensions(jpeg), [512, 256]);
  assert.deepEqual(dimensions(png), [7, 9]);
  jpeg[5] = 0;
  for (const invalid of [jpeg, png.slice(0, 17), new Uint8Array(48)]) assert.throws(() => dimensions(invalid));
});

test("PDFは2ページ分の画像を別々に参照し、相互参照表が各オブジェクトの先頭を指す", async () => {
  assert.throws(() => buildPdf([], false));
  const jpeg = new Blob([Uint8Array.from([255, 216, 0, 80, 255, 217])]);
  const file = buildPdf(Array(2).fill({ jpeg, width: 297, height: 210 }), true);
  const raw = Buffer.from(await file.arrayBuffer()).toString("latin1");
  assert.match(raw, /^%PDF-1\.4/);
  assert.match(raw, /\/Count 2/);
  assert.equal(raw.match(/\/MediaBox \[0 0 841.89 595.28\]/g).length, 2);
  const offset = Number(raw.match(/startxref\n(\d+)\n%%EOF/)[1]);
  const lines = raw.slice(offset).split("\n");
  assert.equal(lines[0], "xref");
  assert.equal(lines[1], "0 9");
  for (let i = 1; i <= 8; i++) assert.ok(raw.startsWith(i + " 0 obj", Number(lines[2 + i].slice(0, 10))));
});
