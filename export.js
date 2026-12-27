(function () {
  "use strict";

  function plainText({ title, metrics, text, tables, note, answers }, showAnswers) {
    const lines = [title, metrics?.map(([label, value]) => label + "　" + value).join("\n"), text];
    for (const table of tables || []) {
      const rows = [table.headers, ...table.rows].map(row => row.map(cell => safeCell(cell).replace(/[\n\r\t]/g, " ")).join("\t"));
      lines.push([table.title, ...rows].filter(Boolean).join("\n"));
    }
    lines.push(note);
    if (showAnswers && answers) lines.push("解答\n" + answers);
    return lines.filter(Boolean).join("\n\n");
  }

  function safeCell(value) {
    // Prefix text that spreadsheet software could interpret as a formula.
    let raw = String(value);
    if (/^[+-](?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:%| 円)?$/u.test(raw)) return raw;
    if (typeof value === "string" && /^[\s\p{Cf}]*[=+@＝＋＠－-]/u.test(raw)) raw = "'" + raw;
    return raw;
  }

  function csvCell(value) {
    return '"' + safeCell(value).replaceAll('"', '""') + '"';
  }

  function csv(table) {
    return "\ufeff" + [table.headers, ...table.rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  const helpers = { plainText, csv };
  if (typeof module !== "undefined" && module.exports) module.exports = helpers;
  else Object.assign(window.manabi, helpers);
})();
