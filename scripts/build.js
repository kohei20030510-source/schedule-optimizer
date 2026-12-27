"use strict";

// Package an offline copy without modifying the source files.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const hash = text => "'sha256-" + createHash("sha256").update(text).digest("base64") + "'";

const styles = [];
const scripts = [];
const document = read("index.html")
  .replace(/<script src="([^"]+\.js)"><\/script>/g, (_, file) => {
    const code = read(file).replaceAll("\r\n", "\n");
    if (/<\/script/i.test(code)) throw new Error("Unexpected script end tag in " + file);
    scripts.push(hash(code));
    return "<script>" + code + "</script>";
  })
  .replace(/(?:src|href)="(assets\/[a-z]+\.svg)"/g, (attr, file) =>
    attr.replace(file, "data:image/svg+xml;base64," + Buffer.from(read(file)).toString("base64")))
  .replace(/<link rel="stylesheet" href="([^"]+\.css)">/g, (_, file) => {
    const css = read(file).replaceAll("\r\n", "\n");
    styles.push(hash(css));
    return "<style>" + css + "</style>";
  })
  .replace("script-src 'self'", "script-src " + scripts.join(" "))
  .replace("style-src 'self'", "style-src " + styles.join(" "))
  .replace("img-src 'self' data:", "img-src data:");

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "manabi-tools.html"), document);
