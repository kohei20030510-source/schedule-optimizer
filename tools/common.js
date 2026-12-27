(function () {
  "use strict";

  const num = (key, label, min, max, opts = {}) => ({ key, label, type: "number", min, max, step: "any", ...opts });
  const input = (key, label, opts = {}) => ({ key, label, type: "text", ...opts });
  const area = (key, label, hint, opts = {}) => ({ key, label, type: "textarea", hint, rows: 4, ...opts });
  const select = (key, label, options, opts = {}) => ({ key, label, type: "select", options, ...opts });
  const table = (title, headers, rows) => ({ title, headers, rows });

  function value(raw, label, min, max, integer = false) {
    const text = typeof raw === "number" || typeof raw === "string" ? String(raw).normalize("NFKC").trim() : "";
    const n = Number(text);
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
        !Number.isFinite(n) || (integer && !Number.isSafeInteger(n)) || n < min || n > max ||
        (n === 0 && /[1-9]/.test(text.split(/e/i)[0]))) {
      throw new Error(`${label}は${min}〜${max}の${integer ? "整数" : "数値"}で入力してください。`);
    }
    return n;
  }

  function rows(raw, label, limit = 100) {
    const lines = typeof raw === "string" ? raw.replace(/^\uFEFF/, "").split(/\r\n?|\n/) : [];
    let start = 0;
    let end = lines.length;
    while (start < end && !lines[start].trim()) start++;
    while (end > start && !lines[end - 1].trim()) end--;
    if (end === start || end - start > limit) throw new Error(`${label}は1〜${limit}行で入力してください。`);
    return lines.slice(start, end).map((line, i) => {
      if (!line.trim()) throw new Error(`${label}の${i + 1}行目に空行があります。`);
      return line.replace(/^[ 　]+|[ 　]+$/g, "");
    });
  }

  const dayMs = 86400000;
  function day(text, label = "日付") {
    const n = Date.parse(text + "T00:00:00Z");
    if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(text) || !Number.isFinite(n) ||
        new Date(n).toISOString().slice(0, 10) !== text) {
      throw new Error(label + "は実在する日を年4桁・月日各2桁で指定してください。");
    }
    return n / dayMs;
  }

  const minDay = day("1000-01-01");
  const maxDay = day("9999-12-31");
  function iso(n) {
    if (!Number.isInteger(n) || n < minDay || n > maxDay) throw new Error("日付が西暦1000年〜9999年を超えます。");
    return new Date(n * dayMs).toISOString().slice(0, 10);
  }

  function time(text, label = "時刻", allow24 = false) {
    if (allow24 && text === "24:00") return 1440;
    if (typeof text !== "string" || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(text)) throw new Error(label + "を24時間表記で指定してください。");
    const [h, m] = text.split(":").map(Number);
    return 60 * h + m;
  }

  function clock(n) {
    if (!Number.isInteger(n) || n < 0 || n > 1440) throw new Error("時刻は当日の0〜24時の範囲で指定してください。");
    const pad = a => String(a).padStart(2, "0");
    return pad(Math.floor(n / 60)) + ":" + pad(n % 60);
  }

  function round(n, digits = 2) {
    if (!Number.isFinite(n) || !Number.isInteger(digits) || digits < 0 || digits > 100) throw new Error("値または桁数が計算範囲外です。");
    return Number(n.toFixed(digits)) || 0;
  }

  const api = { num, input, area, select, table, value, rows, day, iso, time, clock, round };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.manabi.common = api;
})();
