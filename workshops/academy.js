(function () {
  "use strict";

  const ns = "http://www.w3.org/2000/svg";
  const primary = "#116752", secondary = "#a35021", soft = "#d7ece2";
  const dash = "―";
  const decimal = (n, digits = 1) => Number(n.toFixed(digits));
  const percent = n => decimal(n * 100) + "%";
  const plural = (n, unit) => n == null ? dash : n.toLocaleString("ja-JP") + unit;
  const students = data => data.students.join("・");
  const short = x => {
    const label = String(Number(x.toPrecision(4)));
    return label.length > 7 ? x.toExponential(1).replace("e+", "e") : label;
  };
  const pad = n => String(n).padStart(2, "0");
  const clock = minute => pad(Math.floor(minute / 60)) + ":" + pad(Math.floor(minute % 60));
  const fixed = "固定";

  function svg(parent, tag, attributes, text = "") {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    node.textContent = text;
    parent?.append(node);
    return node;
  }

  // x軸のラベルは呼び出し側で指定。上下の幅を持つ予測と、二つの案の比較を同じ縮尺で描画する。
  function chart({ title, domain, ticks, lo, hi, unit, lines, band, cursor, reference, legend, ticksAreBlocks = false, yLabel = short }) {
    if (lo === hi) {
      hi += 1;
      lo -= 1;
    }
    const box = svg(null, "svg", {
      viewBox: "0 0 610 312", role: "img", "aria-label": title + "　" + legend, fill: "#253b35",
      stroke: "none", "font-size": 14, "font-family": "sans-serif",
    });
    const x = t => 87 + (t - domain[0]) / (domain[1] - domain[0]) * 479;
    const y = v => 228 - 164 * (v - lo) / (hi - lo);
    const label = (px, py, s, anchor, attrs = {}) =>
      svg(box, "text", { x: px, y: py, "text-anchor": anchor, ...attrs }, s);
    const path = (d, color, width = 1, options = {}) =>
      svg(box, "path", { d, stroke: color, fill: "none", "stroke-width": width, ...options });
    const points = pairs => pairs.map(([t, v]) => x(t) + "," + y(v)).join(" ");
    svg(box, "rect", { width: 610, height: 312, fill: "white" });
    label(20, 31, title, "start", { "font-size": 19, "font-weight": 700 });
    label(580, 31, unit, "end", { "font-size": 14 });
    if (band) {
      const top = band.map(([t, , b]) => [t, b]);
      const bottom = band.map(([t, a]) => [t, a]).reverse();
      svg(box, "polygon", { points: points([...top, ...bottom]), fill: soft });
    }
    for (let i = 0; i <= 4; i++) {
      const level = lo + (hi - lo) * i / 4;
      const py = y(level);
      path("M87 " + py + "H566", "#d8e3de");
      label(78, py + 5, yLabel(level), "end");
    }
    for (const [t, tick] of ticks) {
      const px = x(t);
      label(px, 253, tick, "middle");
      path("M" + px + " 64V228", "#e0e6e2");
    }
    if (reference !== undefined && reference >= lo && reference <= hi) {
      path("M87 " + y(reference) + "H566", secondary, 2, { "stroke-dasharray": "6 4" });
    }
    if (cursor !== undefined) {
      path("M" + x(cursor) + " 51V228", "#47635e", 1.7, { "stroke-dasharray": "4 3" });
    }
    for (const [i, series] of lines.entries()) {
      const color = i ? secondary : primary;
      // 質問が来なかった時間帯の率や、全員未対応の待ち時間は欠測。線で補間しない。
      if (series.length > 1) {
        const d = series.map(([t, v], j) => {
          const jump = j === 0 || (ticksAreBlocks && t > series[j - 1][0] + 1);
          return (jump ? "M" : "L") + x(t) + "," + y(v);
        }).join("");
        svg(box, "path", { d, stroke: color, fill: "none", "stroke-width": 3,
          "stroke-linecap": "round", "stroke-linejoin": "round", ...(i ? { "stroke-dasharray": "7 5" } : {}) });
      }
      for (const [t, v] of series) {
        if (series.length <= 24 || t === cursor) {
          svg(box, "circle", { cx: x(t), cy: y(v), r: t === cursor ? 5 : 3, fill: color, stroke: "white", "stroke-width": 1 });
        }
      }
    }
    label(305, 290, legend, "middle", { fill: "#405c54" });
    return box;
  }

  function graphHost(container, ui, file) {
    const figure = ui.el("figure", "academy-figure");
    const frame = ui.el("div", "academy-graph");
    const download = ui.btn("グラフをSVGで保存", "bare screen", () => {
      ui.save(file + ".svg", new XMLSerializer().serializeToString(frame.firstChild), "image/svg+xml;charset=utf-8");
    });
    figure.append(frame, download);
    container.append(figure);
    return spec => frame.replaceChildren(chart(spec));
  }

  function picker(label, items, ui, changed) {
    const select = ui.el("select");
    select.setAttribute("aria-label", label);
    for (const [key, text] of items) select.add(new Option(text, key));
    select.onchange = changed;
    return select;
  }

  function setField(key, text) {
    const field = document.getElementById("field-" + key);
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("run").click();
  }
  function appendRecord(key, line) {
    const field = document.getElementById("field-" + key);
    const value = field.value.trimEnd();
    setField(key, value ? value + "\n" + line : line);
  }

  function plan(root, data, ui) {
    const { el, btn } = ui;
    const { assigned, slots, rooms, original, baseline } = data;
    if (!assigned.length) {
      root.append(el("p", "hint", "未配置の理由を確認し、候補を増やしてから再計算してください。"));
      return;
    }
    const controls = el("div", "work-actions screen");
    const wrap = el("div", "table-scroll academy-plan");
    const detail = el("p", "academy-readout");
    detail.setAttribute("role", "status");
    const people = [...new Set(assigned.flatMap(a => a.students))];
    const instructors = [...new Set(assigned.map(a => a.teacher))];
    const filter = picker("時間割に表示する対象", [
      ["all", "全授業"], ["change", "新規・変更のみ"],
      ...instructors.map(id => ["t" + id, "講師　" + id]), ...people.map(id => ["s" + id, "生徒　" + id]),
    ], ui, render);
    let focused = assigned.find(a => a.status === "変更") || assigned[0];
    const toggle = btn("", "btn", () => {
      const entries = original.filter(row => row[0] !== focused.id);
      entries.push([focused.id, focused.slot, focused.teacher, focused.room, focused.status === fixed ? "可" : fixed]);
      setField("current", entries.map(row => row.join(",")).join("\n"));
    });
    const use = btn("この配置を次の基準にする", "bare", () =>
      setField("current", baseline.map(row => row.join(",")).join("\n")));
    controls.append(filter, toggle, use);
    root.append(el("h4", "", "配置案を確認・固定"), controls, wrap, detail,
      el("p", "hint screen", "授業名を選ぶと個別に固定・解除できます。次の基準にすると固定済みの授業と未配置の旧記録を残し、配置した授業を変更前の欄に反映します。"));
    function render() {
      const mode = filter.value;
      const match = assigned.filter(a => mode === "all" || (mode === "change" && ["新規", "変更"].includes(a.status)) ||
        mode === "t" + a.teacher || (mode[0] === "s" && a.students.includes(mode.slice(1))));
      if (!match.includes(focused)) focused = match[0];
      const buttons = [];
      function selectLesson(l) {
        focused = l;
        toggle.disabled = !l;
        toggle.textContent = l?.status === fixed ? "選んだ固定を解除" : "この授業を固定";
        detail.textContent = l ? [l.id, l.subject, "生徒 " + students(l), "講師 " + l.teacher, l.room, l.status].join(" ／ ") : "該当する配置はありません。";
        for (const [id, button] of buttons) button.setAttribute("aria-pressed", String(l?.id === id));
      }
      const grid = el("table");
      grid.setAttribute("aria-label", "教室別の配置");
      const head = grid.createTHead().insertRow();
      for (const title of ["開講枠", ...rooms]) {
        const th = el("th", "", title);
        th.scope = "col";
        head.append(th);
      }
      const body = grid.createTBody();
      for (const s of slots) {
        const row = body.insertRow();
        const th = el("th", "", s.id + "　" + s.date.slice(5).replace("-", "/") + "\n" + s.time);
        th.scope = "row";
        row.append(th);
        for (const room of rooms) {
          const cell = row.insertCell();
          const item = match.find(a => a.slot === s.id && a.room === room);
          if (!item) {
            cell.textContent = dash;
            continue;
          }
          const text = item.id + "　" + item.subject + "\n" + item.teacher + "・" + item.status;
          const button = btn(text, "academy-session", () => selectLesson(item));
          cell.append(button);
          buttons.push([item.id, button]);
        }
      }
      selectLesson(focused);
      wrap.replaceChildren(grid);
    }
    render();
  }

  function quiz(root, data, ui) {
    const { el, btn } = ui;
    const { theta, posterior, next, history, max, stats, reason } = data;
    root.classList.add("academy-quiz");
    const card = el("section", "academy-question");
    const recent = history.at(-1);
    if (recent) {
      const banner = el("p", recent.ok ? "academy-correct" : "academy-retry", recent.id + (recent.ok ? "　正解です" : "　もう一度見直しましょう"));
      const notes = el("details", "screen");
      notes.append(el("summary", "", "直前の問題の解説を確認"),
        el("p", "", recent.prompt + "\n解答　" + recent.answer + "\n正答　" + recent.correct + "\n" + recent.explanation));
      card.append(banner, notes);
    }
    if (next) {
      const label = el("label", "", "第" + (history.length + 1) + "問 ／ 最大" + max + "問　" + next.id);
      label.htmlFor = "academy-response";
      card.append(label, el("p", "academy-prompt", next.prompt));
      const form = el("form", "work-actions screen");
      const answer = el("input", "academy-response");
      answer.id = label.htmlFor;
      answer.autocomplete = "off";
      answer.maxLength = 100;
      answer.required = true;
      answer.placeholder = "解答を入力";
      const send = el("button", "btn done", "解答して次へ");
      send.type = "submit";
      form.append(answer, send);
      form.onsubmit = event => {
        event.preventDefault();
        if (!answer.value.trim() || answer.value.includes("\t")) {
          ui.announce("空欄やタブを使わず解答してください。");
          return;
        }
        appendRecord("responses", next.id + "\t" + answer.value.trim());
        document.getElementById("academy-response")?.focus({ preventScroll: true });
      };
      card.append(form, el("p", "hint", "予測正答率 " + percent(next.probability) + "　期待情報量 " + decimal(next.information, 3)));
    } else card.append(el("p", "academy-prompt", reason), el("p", "", "下の解答履歴を見直してみましょう。"));
    const actions = el("div", "work-actions screen");
    if (recent) {
      actions.append(btn("最後の解答を取り消す", "bare", () => {
        const lines = document.getElementById("field-responses").value.trim().split(/\r?\n/);
        setField("responses", lines.slice(0, -1).join("\n"));
      }));
    }
    actions.append(btn("問題と正答を編集", "bare", () => document.getElementById("field-items").focus()));
    card.append(actions);
    root.append(card);
    const draw = graphHost(root, ui, "adaptive-quiz");
    draw({
      title: "解答後の θ の分布", unit: "確率密度",
      domain: [-5, 5], lo: 0, hi: Math.max(...posterior) * 20, ticks: [-4, -2, 0, 2, 4].map(t => [t, t]),
      lines: [theta.map((t, i) => [t, posterior[i] * 20])],
      band: theta.flatMap((t, i) => t < stats.low || t > stats.high ? [] : [[t, 0, posterior[i] * 20]]),
      cursor: stats.mean, legend: "薄緑は中央90%の範囲、縦の破線は現在の推定値",
    });
  }

  function memory(root, data, ui) {
    const { el, btn } = ui;
    const { list, target, today } = data;
    const menu = picker("忘却曲線を表示する項目", list.map((r, i) => [i, r.label + "　" + r.next]), ui, show);
    const controls = el("div", "work-actions screen");
    controls.append(menu);
    const readout = el("p", "academy-readout");
    readout.setAttribute("role", "status");
    root.append(el("h4", "", "項目を選んで復習を記録"), controls, readout);
    const draw = graphHost(root, ui, "memory-fit");
    const status = el("div", "work-actions screen");
    root.append(status);
    function show() {
      const item = list[menu.selectedIndex];
      const stop = item.curve.at(-1)[0];
      const ticks = [...new Set([0, .25, .5, .75, 1].map(f => Math.round(f * stop)))];
      readout.textContent = item.label + "　現在 " + percent(item.current) + " ／ 次回 " + item.next + " ／ 推定半減期 " + decimal(item.half, 2) + "日";
      draw({
        title: "最終学習からの予測保持率", unit: "%", domain: [0, stop], lo: 0, hi: 100,
        ticks: ticks.map(x => [x, x + "日"]), lines: [item.curve.map(([d, , rate]) => [d, rate * 100])],
        band: item.curve.map(([d, low, , high]) => [d, 100 * low, 100 * high]),
        cursor: item.days, reference: target * 100, legend: "薄緑は中央90%の範囲。横線は目標、縦線は推奨間隔",
      });
      status.replaceChildren();
      if (today === item.last) {
        status.append(el("p", "hint", "基準日の記録があります。次回は基準日を変更してください。"));
        return;
      }
      status.append(el("span", "", today + " に記録"));
      for (const outcome of ["正", "誤"]) {
        status.append(btn(outcome === "正" ? "正解" : "誤答", outcome === "正" ? "btn done" : "btn", () => {
          const raw = document.getElementById("field-attempts").value;
          const line = [item.label, today, outcome].join("\t");
          if (raw.trim().split(/\r?\n/).length >= 3000 || raw.length + line.length >= 130000) {
            ui.announce("履歴の上限です。項目別に分けてください。");
            return;
          }
          appendRecord("attempts", line);
          ui.announce(item.label + " の記録を追加しました。");
        }));
      }
    }
    show();
  }


  function risk(root, data, ui) {
    const { el } = ui;
    const { profiles, threshold, cash, trials } = data;
    const controls = el("div", "work-actions screen");
    const mode = picker("推移を表示する項目", [["cash", "月末資金"], ["net", "月間収支"], ["enrolled", "在籍数"]], ui, show);
    const month = picker("詳しく見る月", profiles.map((row, i) => [i, row.month]), ui, show);
    month.selectedIndex = profiles.length - 1;
    controls.append(mode, month);
    const readout = el("p", "academy-readout");
    readout.setAttribute("role", "status");
    root.append(el("h4", "", "月ごとの見通し　" + trials.toLocaleString("ja-JP") + "試行"), controls, readout);
    const draw = graphHost(root, ui, "academy-risk");
    root.append(el("p", "hint", "この条件では、開始時に " + plural(threshold, "円") + " あれば95%以上の試行で月末残高を0円以上に保てます。入力は " + plural(cash, "円") + " です。"));
    function show() {
      const key = mode.value, selected = month.selectedIndex, target = profiles[selected];
      const values = profiles.map(s => s[key]), points = values.flat();
      const people = key === "enrolled";
      const divisor = !people && Math.max(...points.map(Math.abs)) >= 10000 ? 10000 : 1;
      const band = values.map(([low, , high], i) => [i, low / divisor, high / divisor]);
      const stop = values.length - 1;
      const labels = [...new Set([0, .25, .5, .75, 1].map(f => Math.round(stop * f)))];
      const amounts = target[key].map(n => plural(n, people ? "人" : "円"));
      readout.textContent = target.month + "　中央値 " + amounts[1] + " ／ 10〜90%点 " + amounts[0] + "〜" + amounts[2] +
        " ／ この月までの不足 " + target.shortage + "%（試行による95%信頼区間 " + target.interval.join("〜") + "%）";
      draw({
        title: mode.selectedOptions[0].text + "の推移", unit: people ? "人" : divisor === 1 ? "円" : "万円",
        domain: stop ? [0, stop] : [-.5, .5],
        lo: Math.min(0, ...points) / divisor, hi: Math.max(0, ...points) / divisor,
        ticks: labels.map(i => [i, profiles[i].month.slice(2).replace("-", "/")]),
        lines: [values.map(([, median], i) => [i, median / divisor])],
        band: stop ? band : [[-.04, ...band[0].slice(1)], [.04, ...band[0].slice(1)]],
        cursor: selected, reference: 0, legend: "実線は中央値、薄緑は10〜90%点、縦線は選択月",
      });
    }
    show();
  }

  function queue(root, data, ui) {
    const { el, btn, save, csv } = ui;
    const { first, last, summary, days, blocks, target } = data;
    const controls = el("div", "work-actions screen");
    const menu = picker("比較する項目", [["timely", "目標時間内の対応率"], ["p90", "待ち時間の90%点"], ["unserved", "平均未対応数"], ["sample", "初日の待ち人数"]], ui, show);
    const span = picker("到着時間帯の詳細", blocks.map((b, i) => [i, clock(b.start) + "〜" + clock(b.end)]), ui, show);
    controls.append(menu, span);
    const readout = el("p", "academy-readout");
    readout.setAttribute("role", "status");
    root.append(el("h4", "", "質問の到着時間帯別に比較　" + days + "日分"), controls, readout);
    const draw = graphHost(root, ui, "question-queue");
    const explanation = el("p", "hint");
    root.append(explanation);
    const trace = btn("初日の対応記録をCSV保存", "bare screen", () => {
      const rows = summary.flatMap(s => s.sample.map((job, index) => [
        s.name, index + 1, decimal(job.arrival - first, 3), decimal(job.duration, 3), decimal(job.leave - job.arrival, 3),
        job.served ? job.desk : "未対応", job.served ? decimal(job.finish - first, 3) : dash,
      ]));
      save("question-queue-first.csv", csv({
        headers: ["案", "番号", "到着（開始後の分）", "必要な分", "並んだ分", "担当枠", "終了（開始後の分）"], rows,
      }), "text/csv;charset=utf-8");
    });
    root.append(trace);

    function show() {
      const key = menu.value, index = span.selectedIndex;
      const sample = key === "sample";
      const title = menu.selectedOptions[0].text;
      const unit = { timely: "%", p90: "分", unserved: "人", sample: "人" }[key];
      const lines = summary.map(s => {
        if (!sample) {
          return s.byBlock.flatMap((b, i) => b[key] === null ? [] : [[i, b[key]]]);
        }
        const changes = s.sample.flatMap(job => job.leave === job.arrival ? [] : [[job.arrival, 1], [job.leave, -1]]);
        changes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        let count = 0;
        const points = [[first, 0]];
        for (const [when, delta] of changes) {
          points.push([when, count]);
          count += delta;
          points.push([when, count]);
        }
        points.push([last, 0]);
        return points;
      });
      const ticks = [...new Set([0, .25, .5, .75, 1].map(f => sample ? Math.round(first + (last - first) * f) : Math.round((blocks.length - 1) * f)))];
      const base = blocks[index];
      const peak = line => Math.max(0, ...line.map(point => point[1]));
      const highest = Math.max(1, ...lines.map(peak));
      span.hidden = sample;
      readout.textContent = sample ? "初日の最大待ち人数　現行 " + peak(lines[0]) + "人 ／ 変更案 " + peak(lines[1]) + "人" :
        clock(base.start) + "〜" + clock(base.end) + "　現行（" + base.now + "人配置）" + plural(summary[0].byBlock[index][key], unit) +
        " ／ 変更案（" + base.plan + "人配置）" + plural(summary[1].byBlock[index][key], unit);
      draw({
        title, unit, domain: sample ? [first, last] : blocks.length === 1 ? [-.5, .5] : [0, blocks.length - 1],
        lo: 0, hi: key === "timely" ? 100 : highest, lines,
        ticks: ticks.map(i => [i, clock(sample ? i : blocks[i].start)]),
        ticksAreBlocks: !sample, cursor: sample ? undefined : index, legend: "緑の実線は現行、茶の破線は変更案",
      });
      explanation.textContent = sample ? "初日の一例です。対応中の人を除き、列にいる人だけを数えます。" :
        "横軸は各時間帯の開始時刻で、区間を等幅に表示します。点のない時間帯は算出できなかった区間です。目標は到着後" + target + "分以内の対応開始です。";
    }
    show();
  }

  const views = {
    "timetable-repair": plan,
    "adaptive-quiz": quiz,
    "memory-fit": memory,
    "academy-risk": risk,
    "question-queue": queue,
  };

  window.manabi.academyView = (id, exhibit, ui) => {
    const root = ui.el("section", "academy-view");
    views[id](root, exhibit, ui);
    return root;
  };
})();
