(function () {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const classroom = node ? require("../tools/classroom.js") : window.manabi.classroom;
  const plan = classroom.find(t => t.id === "meeting-planner").plan;
  const minute = 60000;
  const jstOffset = 9 * 60;
  const weekdays = "日月火水木金土";

  function clock(minutes) {
    const pad = n => String(n).padStart(2, "0");
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }

  // 希望に含まれるだけの空き枠や再調整前の古い割り当てを誤って通知しないよう、
  // 出力対象を現在の計画で照合する。割り当ての計算は一括出力でも1回だけ行う。
  function appointments(data, selection) {
    if (!Array.isArray(selection) || !selection.length) {
      throw new Error("出力する面談がありません。");
    }
    const assigned = new Map(plan(data).assignments.map(a => [a.id, a.slot]));
    const slots = new Map(data.slots.map(s => [s.id, s]));
    const seen = new Set();
    return Array.from(selection, item => {
      if (!item || !assigned.has(item.id) || assigned.get(item.id) !== item.slot) {
        throw new Error("現在の割り当てと一致しません。申込と面談枠を確認してください。");
      }
      if (seen.has(item.id)) throw new Error("同じ申込が複数の予定に含まれています。");
      seen.add(item.id);
      return appointment(slots.get(item.slot), data.duration);
    });
  }

  // 通知とカレンダーで同じ日時を使い、申込IDや希望順位は引き継がない。
  function appointment({ date, time, room }, duration) {
    const day = new Date(date + "T00:00:00Z");
    const [hours, minutes] = time.split(":").map(Number);
    const begin = hours * 60 + minutes;
    const end = begin + duration;

    // 端末のタイムゾーンに依存させず、日本時間からUTCへ変換する。
    const startUTC = day.getTime() + (begin - jstOffset) * minute;
    const dateText = `${day.getUTCFullYear()}年${day.getUTCMonth() + 1}月${day.getUTCDate()}日（${weekdays[day.getUTCDay()]}）`;
    return {
      room, startUTC, endUTC: startUTC + duration * minute,
      when: `${dateText} ${clock(begin)}〜${clock(end)}（${duration}分）`,
    };
  }

  function message(data, assignment) {
    const [{ room, when }] = appointments(data, [assignment]);
    return [
      "いつもお世話になっております。",
      "三者面談の希望日時をお知らせいただき、ありがとうございました。",
      "",
      "下記の日程で三者面談を行います。",
      "",
      `日時　${when}`,
      `会場　${room}`,
      "",
      "ご都合が変わりましたら、ご連絡ください。",
      "当日はどうぞよろしくお願いいたします。",
    ].join("\n");
  }

  function utc(millis) {
    return new Date(millis).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
  }

  // RFC 5545 の折り返しは文字数ではなく、継続行先頭の空白を含めて75バイト以内。
  function fold(line, utf8) {
    if (utf8.encode(line).length <= 75) return line;
    let result = "";
    let length = 0;
    for (const char of line) {
      const bytes = utf8.encode(char).length;
      if (length + bytes > 75) {
        result += "\r\n ";
        length = 1;
      }
      result += char;
      length += bytes;
    }
    return result;
  }

  function ics(data, assignments) {
    const events = appointments(data, assignments).sort((a, b) => a.startUTC - b.startUTC);
    const utf8 = new TextEncoder();
    const stamp = utc(Date.now());
    const lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Manabi Tools//Meeting Planner//JA", "CALSCALE:GREGORIAN",
    ];
    for (const { room, startUTC, endUTC, when } of events) {
      const start = utc(startUTC);
      // 一括・個別とも、部屋と開始日時が同じ予定に同じUIDを使う。申込IDは含めない。
      lines.push(
        "BEGIN:VEVENT",
        `UID:manabi-tools-meeting-${start}-${room}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${start}`,
        `DTEND:${utc(endUTC)}`,
        "SUMMARY:三者面談",
        `LOCATION:${room}`,
        `DESCRIPTION:日本時間 ${when}`,
        "CLASS:PRIVATE",
        "END:VEVENT"
      );
    }
    lines.push("END:VCALENDAR");
    return lines.map(line => fold(line, utf8)).join("\r\n") + "\r\n";
  }


  function escaped(text) {
    return String(text).replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n")
      .replace(/[,;]/g, c => "\\" + c).replace(/[\x00-\x1f\x7f]/g, " ");
  }

  function scheduleICS(id, events, seed) {
    if (!/^[a-z-]+$/.test(id) || !Number.isSafeInteger(seed) || !Array.isArray(events) ||
        !events.length || events.length > 10000) throw new Error("カレンダーには1〜10,000件の予定を書き出せます。");
    const stamp = utc(Date.now());
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Manabi Tools//Schedule//JA", "CALSCALE:GREGORIAN"];
    for (const [i, { date, start, duration, title, description }] of events.entries()) {
      const day = Date.parse(date + "T00:00:00Z");
      const invalid = () => { throw new Error((i + 1) + "件目の予定の日時かタイトルを確認してください。"); };
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(day) ||
          new Date(day).toISOString().slice(0, 10) !== date || !title) invalid();
      lines.push("BEGIN:VEVENT", "UID:manabi-" + id + "-" + seed + "-" + i + "@manabi.invalid", "DTSTAMP:" + stamp);
      if (start) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !Number.isInteger(duration) || duration < 1) invalid();
        const [h, m] = start.split(":").map(Number);
        const begin = day + (h * 60 + m - jstOffset) * minute;
        const end = begin + duration * minute;
        if (!(end < Date.UTC(10000, 0, 1))) invalid();
        lines.push("DTSTART:" + utc(begin), "DTEND:" + utc(end));
      } else {
        lines.push("DTSTART;VALUE=DATE:" + date.replaceAll("-", ""), "DURATION:P1D");
      }
      lines.push("SUMMARY:" + escaped(title), "CLASS:PRIVATE");
      if (description) lines.push("DESCRIPTION:" + escaped(description));
      lines.push("END:VEVENT");
    }
    const utf8 = new TextEncoder();
    return [...lines, "END:VCALENDAR"].map(line => fold(line, utf8)).join("\r\n") + "\r\n";
  }

  const calendar = { ics, message, scheduleICS };
  if (node) module.exports = calendar;
  else window.manabi.calendar = calendar;
})();
