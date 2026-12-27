(function () {
  "use strict";

  const green = "#116752", warm = "#ad4d17", ink = "#214339";
  const ns = "http://www.w3.org/2000/svg";
  const format = (x, digits = 2) => x.toLocaleString("ja-JP", { maximumFractionDigits: digits });
  const yen = x => format(x, 0) + "円";
  const percent = x => format(100 * x, 1) + "%";
  const date = s => s.slice(5).replace("-", "/");
  const clock = t => String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
  function svg(holder, name, fields, text = "") {
    const node = document.createElementNS(ns, name);
    for (const [key, value] of Object.entries(fields)) node.setAttribute(key, value);
    node.textContent = text;
    holder?.append(node);
    return node;
  }
  function picture(title) {
    const box = svg(null, "svg", {
      viewBox: "0 0 540 306", fill: ink, stroke: "none", "font-size": 16,
      "font-family": "sans-serif", "aria-label": title, role: "img",
    });
    svg(box, "rect", { width: 540, height: 306, fill: "white" });
    svg(box, "text", { x: 19, y: 30, "font-size": 19, "font-weight": 700 }, title);
    return box;
  }
  function axisMark(box, x1, y1, x2, y2, stroke = "#dde6df", dotted = false) {
    svg(box, "line", { x1, y1, x2, y2, stroke, "stroke-width": dotted ? 2 : 1, "stroke-dasharray": dotted ? "6 4" : "none" });
  }
  function graph({ title, points, cursor, reference, xunit, fixedTop, xLabel = compact, yLabel = compact }) {
    const box = picture(title);
    const low = Math.min(0, ...points.map(p => p[1]));
    const high = fixedTop ?? Math.max(0, ...points.map(p => p[1]), reference ?? 0);
    const first = points[0][0], last = points.at(-1)[0];
    const x = n => 100 + 400 * (n - first) / (last - first || 1);
    const y = n => 230 - 175 * (n - low) / (high - low || 1);
    for (let i = 0; i <= 4; i++) {
      const v = low + (high - low || 1) * i / 4;
      axisMark(box, 100, y(v), 500, y(v));
      svg(box, "text", { x: 90, y: y(v) + 5, "text-anchor": "end" }, yLabel(v));
    }
    for (const v of new Set([first, Math.round((last + first) / 2), last])) {
      axisMark(box, x(v), 55, x(v), 230);
      svg(box, "text", { x: x(v), y: 255, "text-anchor": "middle" }, xLabel(v));
    }
    if (reference != null) axisMark(box, 100, y(reference), 500, y(reference), warm, true);
    const pts = points.map(([u, v]) => [x(u).toFixed(2), y(v).toFixed(2)].join(",")).join(" ");
    svg(box, "polyline", { points: pts, stroke: green, fill: "none", "stroke-width": 3 });
    if (cursor) {
      axisMark(box, x(cursor[0]), 48, x(cursor[0]), 230, green, true);
      svg(box, "circle", { cx: x(cursor[0]), cy: y(cursor[1]), r: 6, fill: warm, stroke: "white" });
    }
    svg(box, "text", { x: 305, y: 289, "text-anchor": "middle" }, xunit);
    return box;
  }
  function compact(n) {
    const s = String(Number(n.toPrecision(4)));
    return s.length > 8 ? n.toExponential(1).replace("e+", "e") : s;
  }
  // 条件を編集すると結果全体が組み直される。入力順が変わらない一覧は選択対象を引き継ぐ。
  function setField(key, text, menus = []) {
    const indices = menus.map(menu => menu.selectedIndex);
    const input = document.getElementById("field-" + key);
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("run").click();
    const refreshed = document.querySelectorAll("#result .branch-view select");
    indices.forEach((index, i) => {
      if (!refreshed[i] || refreshed[i].selectedIndex === index) return;
      refreshed[i].selectedIndex = index;
      refreshed[i].dispatchEvent(new Event("change"));
    });
  }
  const lines = data => data.map(row => row.join("\t")).join("\n");

  function panel(root, ui, file) {
    const { el, btn } = ui;
    function controls(...elements) {
      const row = el("div", "branch-controls screen");
      row.append(...elements);
      root.append(row);
      return row;
    }
    function picker(label, items, change) {
      const menu = el("select");
      menu.setAttribute("aria-label", label);
      items.forEach((item, i) => menu.add(new Option(item, String(i))));
      menu.onchange = change;
      return menu;
    }
    function readout() {
      const text = el("p", "branch-note");
      text.setAttribute("role", "status");
      root.append(text);
      return text;
    }
    function chart() {
      const figure = el("figure", "branch-graph"), frame = el("div");
      const save = btn("グラフをSVG保存", "bare screen", () =>
        ui.save(file + ".svg", new XMLSerializer().serializeToString(frame.firstChild), "image/svg+xml;charset=utf-8"));
      figure.append(frame, save);
      root.append(figure);
      return box => frame.replaceChildren(box);
    }
    const title = text => root.append(el("h4", "", text));
    const hint = text => root.append(el("p", "hint", text));
    function meter(label, amount, limit, note, highlight = false) {
      const row = el("div", "branch-meter");
      const track = el("div", "branch-track"), fill = el("div", highlight ? "branch-warn" : "");
      fill.style.width = Math.min(100, 100 * amount / (limit || 1)) + "%";
      track.append(fill);
      row.append(el("span", "", label), track, el("span", "", note));
      return row;
    }
    return { root, ...ui, controls, picker, readout, chart, title, hint, meter };
  }

  function transfer({ balances, links, product }, u) {
    u.title("教材の流れと経路の変更");
    const menu = u.picker("経路の選択", links.map(r => (r.closed ? "停止中　" : "") + r.from + " → " + r.to), draw);
    const change = u.btn("", "btn", () => {
      const next = links.filter((r, i) => i === menu.selectedIndex ? !r.closed : r.closed);
      setField("closed", lines(next.map(r => [r.from, r.to])), [menu, selector]);
    });
    u.controls(menu, change);
    const note = u.readout(), view = u.el("div", "branch-routes");
    u.root.append(view);
    function draw() {
      const r = links[menu.selectedIndex];
      const a = balances.find(b => b.id === r.from), b = balances.find(b => b.id === r.to);
      function card(s) {
        const box = u.el("div");
        box.append(u.el("strong", "", s.id), u.el("span", "", s.current + "冊 → " + s.after + "冊"),
          u.el("span", "", "必要 " + s.demand + "冊"), u.el("span", s.lack ? "branch-flag" : "", "不足 " + s.lack + "冊"));
        return box;
      }
      const path = u.el("div", "branch-path");
      path.append(u.el("span", "", r.closed ? "停止中" : r.units + "冊"), u.el("span", "", "→"), u.el("span", "", yen(r.units * r.fee)));
      view.replaceChildren(card(a), path, card(b));
      change.textContent = r.closed ? "再開して再計算" : "停止して再計算";
      note.textContent = product + "　1冊 " + yen(r.fee) + " ／ 上限 " + r.capacity + "冊 ／ 残り " + (r.closed ? 0 : r.capacity - r.units) + "冊";
    }
    draw();
    u.hint("カードは全経路での移送前後の残数です。停止・再開は詳細設定に反映されます。");
    const selector = u.picker("校舎別に見る", balances.map(b => b.id), show);
    u.controls(selector);
    const summary = u.readout();
    function show() {
      const s = balances[selector.selectedIndex];
      const shipments = links.filter(r => r.units && (r.from === s.id || r.to === s.id));
      const text = shipments.map(r => r.from === s.id ? r.to + "へ " + r.units + "冊" : r.from + "から " + r.units + "冊");
      summary.textContent = s.id + "　" + s.current + " ＋ 入荷 " + s.incoming + " − 発送 " + s.outgoing + " ＝ " + s.after + "冊\n" + (text.join(" ／ ") || "移送なし");
    }
    show();
  }

  function budget({ schools, trace, unit }, u) {
    u.title("追加投資の効果");
    const school = u.picker("予算の詳細", [...schools.map(s => s.id), "全校の累積配分"], show);
    const mode = u.picker("表示する指標", ["入塾見込（人）", "増分利益（円）"], show);
    const slider = u.el("input");
    slider.type = "range";
    slider.setAttribute("aria-label", "配分済みの単位数");
    slider.min = "0";
    slider.max = String(trace.length - 1);
    slider.value = slider.max;
    slider.oninput = show;
    u.controls(school, mode);
    u.controls(slider);
    const text = u.readout(), draw = u.chart();
    u.hint("破線は提案額です。全校の累積配分では、スライダーで1単位ずつ配分をたどれます。");
    function show() {
      const s = schools[school.selectedIndex];
      slider.hidden = !!s;
      const money = mode.selectedIndex === 1;
      const points = (s ? s.curve : trace).map(row => [row[0], row[money ? 2 : 1]]);
      let cursor;
      if (s) {
        text.textContent = s.id + "　提案 " + yen(s.allocated) + " ／ " + format(s.forecast) + "人 ／ 利益 " + yen(s.net) + "\n" +
          (s.extra === null ? "配分上限に到達" : "さらに " + yen(unit) + " で " + format(s.extra, 3) + "人増、利益の変化 " + yen(s.extra * s.margin - unit));
        cursor = [s.allocated, money ? s.net : s.forecast];
      } else {
        const [amount, people, profit, last] = trace[Number(slider.value)];
        cursor = [amount, money ? profit : people];
        text.textContent = "累計 " + yen(amount) + " ／ " + format(people) + "人 ／ 利益 " + yen(profit) + "\n直近の配分先　" + last;
      }
      const factor = money && points.some(a => Math.abs(a[1]) >= 1e5) ? 10000 : 1;
      draw(graph({
        title: money ? "増分利益（" + (factor === 1 ? "円" : "万円") + "）" : "入塾見込（人）",
        points: points.map(([x, y]) => [x, y / factor]), cursor: [cursor[0], cursor[1] / factor],
        xunit: "広告費（円）", reference: money ? 0 : null,
      }));
    }
    show();
  }

  function attendance({ people, late, alpha }, u) {
    u.title("個別の記録を確認");
    const who = u.picker("出欠を確認する生徒", people.map(p => p.id + (p.flags.length ? "　" + p.flags.join("・") : "")), show);
    const day = u.picker("強調する曜日", ["すべての曜日", ..."月火水木金土日"], show);
    u.controls(who, day);
    const text = u.readout();
    const timeline = u.el("div", "branch-days");
    u.root.append(timeline);
    const detail = u.readout();
    u.hint("授業日の順です。休講は除き、遅刻は" + late + "です。日付を選ぶと詳しい記録を確認できます。");
    const scores = u.el("div", "branch-stack");
    u.root.append(scores);
    function show() {
      const p = people[who.selectedIndex];
      const selected = day.selectedIndex ? day.selectedOptions[0].text : null;
      text.textContent = "現在 " + p.streak + "回連続 ／ 最長 " + p.longest + "回連続\n" + (p.flags.join(" ／ ") || "確認基準に該当なし");
      function choose(i) {
        const r = p.records[i];
        for (const [j, b] of [...timeline.children].entries()) b.setAttribute("aria-pressed", String(i === j));
        const label = r.status === "出" ? "出席" : r.status === "遅" ? "遅刻" : "欠席";
        detail.textContent = r.date + "（" + r.weekday + "） " + label + " ／ 対象期間の" + (i + 1) + "回目";
      }
      timeline.replaceChildren(...p.records.map((r, i) => {
        const b = u.btn(date(r.date) + "\n" + r.weekday + "・" + r.status, r.absent ? "branch-absent" : "", () => choose(i));
        if (selected && r.weekday !== selected) b.classList.add("branch-muted");
        return b;
      }));
      const index = p.records.findLastIndex(r => !selected || r.weekday === selected);
      if (index < 0) detail.textContent = "この曜日の記録はありません。";
      else choose(index);
      scores.replaceChildren(u.el("strong", "", "対象内の欠席割合と補正p値（基準 " + alpha + "%）"));
      if (!p.tests.length) scores.append(u.el("p", "hint", "比較に必要な出欠記録が足りません。"));
      for (const t of p.tests) scores.append(u.meter(t.key, t.count, t.size,
        t.count + "/" + t.size + "　p=" + Number(t.q.toPrecision(3)), t.flag));
    }
    show();
  }

  function schedule({ slots, subjects, pairs, students }, u) {
    u.title("試験の配置と受験者の重なり");
    const filter = u.picker("受験者で絞り込み", ["全試験", ...students.map(s => s.id)], show);
    const action = u.btn("この枠に固定", "btn", () => {
      const locks = subjects.filter(c => c.index === selected ? c.fixed === null : c.fixed !== null);
      setField("fixed", lines(locks.map(c => [c.id, slots[c.slot].id])), [filter]);
      document.querySelector('#result .branch-schedule [data-course="' + selected + '"]')?.click();
    });
    u.controls(filter, action);
    let selected = subjects.find(c => c.fixed === null && c.slot >= 0)?.index ?? 0;
    const grid = u.el("div", "branch-schedule");
    u.root.append(grid);
    const text = u.readout(), neighbors = u.el("div", "branch-stack");
    u.root.append(neighbors);
    function show() {
      const subset = students[filter.selectedIndex - 1];
      const visible = subjects.filter(c => !subset || subset.exams.includes(c.index));
      if (!visible.some(c => c.index === selected)) selected = visible[0].index;
      grid.replaceChildren();
      for (const k of [...slots.map(s => s.index), -1]) {
        const exams = visible.filter(c => c.slot === k);
        if (!exams.length) continue;
        const row = u.el("div"), s = slots[k];
        row.append(u.el("span", "", s ? s.id + "　" + date(s.date) + " " + clock(s.start) : "未配置"));
        for (const c of exams) {
          const button = u.btn((c.fixed === null ? "" : "固定　") + c.id + " " + c.label, "", () => { selected = c.index; show(); });
          button.dataset.course = String(c.index);
          button.setAttribute("aria-pressed", String(selected === c.index));
          row.append(button);
        }
        grid.append(row);
      }
      const c = subjects[selected];
      action.disabled = c.slot < 0;
      action.textContent = c.fixed === null ? "この枠に固定" : "固定を解除";
      text.textContent = c.id + "　" + c.label + " ／ 受験者 " + c.enrolled + "人\n許可枠　" + c.allowed.map(i => slots[i].id).join("・");
      neighbors.replaceChildren(u.el("strong", "", "同時実施できない試験の共通人数"));
      const links = pairs.filter(p => p.a === selected || p.b === selected);
      if (!links.length) neighbors.append(u.el("p", "hint", "ほかの試験と重複する受験者はいません。"));
      for (const p of links) {
        const other = subjects[p.a === selected ? p.b : p.a];
        neighbors.append(u.meter(other.id, p.count, c.enrolled, p.count + "人" + (p.close ? "　休憩不足" : ""), p.close));
      }
    }
    show();
  }


  function reliability({ baseline, interval, curve, start, active, horizon, model }, u) {
    u.title("交換時期の試算");
    const mode = u.picker("表示する曲線", ["交換費用（円／台・日）", "未故障率（%）"], show);
    const slider = u.el("input");
    slider.type = "range";
    slider.min = String(start);
    slider.max = String(curve.at(-1)[0]);
    slider.value = String(interval ?? curve.at(-1)[0]);
    slider.setAttribute("aria-label", "何日で交換するか");
    slider.oninput = show;
    const reset = u.btn(interval ? "推奨日数に戻す" : "最長日数に戻す", "bare", () => {
      slider.value = String(interval ?? curve.at(-1)[0]);
      show();
    });
    u.controls(mode, reset);
    u.controls(slider);
    const note = u.readout(), draw = u.chart();
    u.hint("スライダーで交換日数を変えると、期待費用や未故障率の変化を確認できます。費用の横破線は故障時に交換する場合です。");
    function show() {
      const life = mode.selectedIndex === 1;
      const selected = curve[Number(slider.value)];
      const points = [];
      const stride = Math.max(1, Math.floor(curve.length / 300));
      for (const row of curve) {
        if (!life && row[0] < start) continue;
        if (row[0] % stride && row !== selected && row[0] !== start && row !== curve.at(-1)) continue;
        points.push([row[0], life ? row[1] * 100 : row[2]]);
      }
      note.textContent = selected[0] + "日で交換　" + format(selected[2], 3) + "円／日 ／ 未故障率 " + percent(selected[1]) +
        "\n故障時交換との差 " + format(selected[2] - baseline, 3) + "円／日";
      draw(graph({
        title: mode.selectedOptions[0].text, points, cursor: [selected[0], life ? selected[1] * 100 : selected[2]],
        xunit: "使用日数（日）", fixedTop: life ? 100 : null, reference: life ? null : baseline,
      }));
    }
    show();
    if (!active.length) {
      u.hint("稼働中の機器を登録すると、経過日数ごとのリスクを表示します。");
      return;
    }
    const equipment = u.picker("稼働中の備品", active.map(s => s.id), inspect);
    u.controls(equipment);
    const info = u.readout();
    function inspect() {
      const d = active[equipment.selectedIndex];
      info.textContent = d.id + "　使用" + d.age + "日 ／ 今後" + horizon + "日の故障見込 " + percent(d.risk) +
        "\n交換候補 " + (d.due || "故障時") + " ／ 推定形状 " + format(model.shape, 3);
    }
    inspect();
  }

  function surveyBox(data, selected) {
    const box = picture("重要度と満足度");
    const x = i => 80 + (i - 1) * 100, y = i => 238 - (i - 1) * 46;
    const right = x(data.important), up = y(data.target);
    svg(box, "rect", { x: right, y: up, width: 480 - right, height: 238 - up, fill: "#ffeddb" });
    for (let i = 1; i <= 5; i++) {
      axisMark(box, x(i), 54, x(i), 238);
      axisMark(box, 80, y(i), 480, y(i));
      svg(box, "text", { x: x(i), y: 260, "text-anchor": "middle" }, i);
      svg(box, "text", { x: 60, y: y(i) + 6, "text-anchor": "end" }, i);
    }
    axisMark(box, right, 54, right, 238, warm, true);
    axisMark(box, 80, up, 480, up, warm, true);
    svg(box, "text", { x: 280, y: 287, "text-anchor": "middle" }, "重要度");
    svg(box, "text", { x: 22, y: 144, "text-anchor": "middle", transform: "rotate(-90,22,144)" }, "満足度");
    for (const row of [...data.entries.filter(t => t !== selected), selected]) {
      const active = row === selected;
      svg(box, "circle", {
        cx: x(row.importance), cy: y(row.rating), r: active ? 10 : 6,
        fill: active ? warm : green, stroke: "white", "stroke-width": 1.8,
      });
    }
    svg(box, "text", { x: 518, y: 30, "text-anchor": "end" }, "選択中　" + (data.entries.indexOf(selected) + 1) + "番");
    return box;
  }
  function survey(data, u) {
    const { groups, selected, entries, min } = data;
    u.title("項目別の改善マップ");
    const group = u.picker("所属を選択", ["全体", ...groups], () => setField("segment", groups[group.selectedIndex - 1] || "*"));
    group.selectedIndex = groups.indexOf(selected) + 1;
    u.controls(group);
    if (!entries.length) {
      u.hint("表示条件の" + min + "人に達した項目はありません。所属を変更して確認できます。");
      return;
    }
    const item = u.picker("詳細を表示する項目", entries.map((e, i) => (i + 1) + "　" + e.label), show);
    u.controls(item);
    const note = u.readout(), draw = u.chart();
    u.hint("橙色の点は選択中の項目です。薄い橙色の領域は優先改善の対象です。平均が同じ項目の点は重なります。");
    const bars = u.el("div", "branch-stack");
    u.root.append(bars);
    function show() {
      const e = entries[item.selectedIndex];
      note.textContent = e.label + "　" + e.priority + " ／ " + e.n + "人\n重要度 " + format(e.importance) + " ／ 満足度 " + format(e.rating) +
        " ／ 再抽出で優先改善 " + percent(e.ratio);
      draw(surveyBox(data, e));
      bars.replaceChildren(u.el("strong", "", "選んだ項目の満足度別人数"));
      for (let k = 4; k >= 0; k--) {
        const count = e.counts.reduce((n, row) => n + row[k], 0);
        bars.append(u.meter("満足度 " + (k + 1), count, e.n, count + "人", k + 1 < data.target));
      }
    }
    show();
  }

  function merge({ permitted, blocked }, u) {
    u.root.classList.add("screen");
    u.title("宛先を確認して1件ずつ取り出す");
    const overview = u.el("div", "branch-stack"), total = permitted.length + blocked;
    overview.append(u.meter("照合一致", permitted.length, total, permitted.length + "件"), u.meter("保留", blocked, total, blocked + "件", true));
    u.root.append(overview);
    if (!permitted.length) {
      u.hint("名簿と一致する予定がありません。下の表で保留理由を確認してください。");
      return;
    }
    const choose = u.picker("文面を確認する生徒ID", permitted.map(r => r.id + "　" + r.date + " " + r.hour), reset);
    u.controls(choose);
    const source = u.readout();
    const label = u.el("label", "branch-entry", "送信先の画面で確認した宛先ID");
    const check = u.el("input");
    check.type = "text";
    check.autocomplete = "off";
    check.spellcheck = false;
    check.maxLength = 24;
    check.placeholder = "例 F01";
    label.append(check);
    u.root.append(label);
    const inspect = u.btn("宛先を照合して表示", "btn", reveal);
    u.controls(inspect);
    const detail = u.el("section", "branch-private");
    u.root.append(detail);
    function hide() {
      detail.replaceChildren();
      detail.hidden = true;
    }
    check.oninput = hide;
    check.onkeydown = e => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); reveal(); }
    };
    function reset() {
      const p = permitted[choose.selectedIndex];
      check.value = "";
      source.textContent = "生徒 " + p.id + "　" + p.date + " " + p.hour + "\n送信先は別の画面で確認してください。自動送信は行いません。";
      hide();
    }
    function reveal() {
      const p = permitted[choose.selectedIndex];
      hide();
      detail.hidden = false;
      if (p.target !== check.value.trim()) {
        detail.append(u.el("p", "branch-flag", "宛先IDが一致しません。生徒と連絡先を確認してください。"));
        return;
      }
      const body = u.el("div", "branch-letter", p.body);
      const consent = u.el("label", "branch-agree");
      const tick = u.el("input");
      tick.type = "checkbox";
      consent.append(tick, u.el("span", "", p.parent + "（" + p.target + "）宛ての " + p.child + " さんの予定と本文を確認しました"));
      const copy = u.btn("この本文だけコピー", "btn done", async () => {
        if (!tick.checked || p !== permitted[choose.selectedIndex] || p.target !== check.value.trim()) return;
        try {
          await navigator.clipboard.writeText(p.body);
          u.announce("本文を1件コピーしました。貼り付ける前に実際の宛先も確認してください。");
        } catch {
          if (!tick.isConnected || !tick.checked) return;
          const area = u.el("textarea");
          area.value = p.body;
          area.readOnly = true;
          area.setAttribute("aria-label", "手動コピー用の本文");
          area.rows = 7;
          manual.replaceChildren(area);
          area.select();
          u.announce("クリップボードを利用できません。選択した本文をコピーしてください。");
        }
      });
      const download = u.btn("本文をテキスト保存", "bare", () => {
        if (tick.checked && p === permitted[choose.selectedIndex] && p.target === check.value.trim())
          u.save("notice-" + p.id + ".txt", p.body, "text/plain;charset=utf-8");
      });
      const manual = u.el("div"), row = u.el("div", "branch-controls");
      copy.disabled = download.disabled = true;
      tick.onchange = () => {
        copy.disabled = download.disabled = !tick.checked;
        if (!tick.checked) manual.replaceChildren();
      };
      row.append(copy, download, u.btn("本文を閉じる", "bare", reset));
      detail.append(body, consent, row, manual);
    }
    reset();
    u.hint("照合は取り違えを減らすための手順です。本人認証は行いません。画面を共有する前に本文を閉じてください。");
  }

  function grading({ staff, scripts }, u) {
    u.title("担当者の負担と個別の採点票");
    const rows = u.el("div", "branch-stack");
    const grader = u.picker("採点者を選択", staff.map(g => g.id), show);
    const save = u.btn("この人の採点票をCSV保存", "btn", () => {
      const g = staff[grader.selectedIndex];
      const result = { headers: ["担当", "答案", "科目", "得点", "確認メモ"], rows:
        scripts.filter(s => s.assigned.includes(g.id)).map(s => [g.id, s.id, s.subject, "", ""]) };
      u.save("grading-" + g.id + ".csv", u.csv(result), "text/csv;charset=utf-8");
    });
    u.controls(grader, save);
    const text = u.readout();
    u.root.append(rows);
    u.hint("各講師の上限に対する合計件数です。上限に達した行は橙色です。採点票にはほかの講師の情報は含みません。");
    u.title("担当の固定と解除");
    const paper = u.picker("担当を確認する答案", scripts.map(s => s.id + "　" + s.subject), edit);
    u.controls(paper);
    const status = u.readout(), actions = u.controls();
    function show() {
      const g = staff[grader.selectedIndex];
      save.disabled = !g.jobs.length;
      text.textContent = g.id + "　今回 " + g.jobs.length + "件 ／ 残り " + (g.cap - g.after) + "件\n" + (g.jobs.join("・") || "担当なし");
      rows.replaceChildren(...staff.map(a => u.meter(a.id, a.after, a.cap, a.after + "/" + a.cap, a.after === a.cap)));
    }
    function edit() {
      const s = scripts[paper.selectedIndex];
      status.textContent = "必要 " + s.copies + "人 ／ 不足 " + s.missing + "人\n候補　" + (s.eligible.join("・") || "なし");
      actions.replaceChildren();
      for (const id of s.assigned) {
        const held = s.fixed.includes(id);
        const toggle = u.btn(id + (held ? " の固定を解除" : " を固定"), "btn", () => {
          const locks = scripts.flatMap(r => r.fixed.filter(k => r !== s || k !== id).map(k => [r.id, k]));
          if (!held) locks.push([s.id, id]);
          setField("fixed", lines(locks), [grader, paper]);
        });
        actions.append(toggle);
      }
    }
    show();
    edit();
  }

  const views = {
    "branch-transfer": transfer, "ad-budget": budget, "attendance-alert": attendance, "exam-coloring": schedule,
    "asset-reliability": reliability, "family-survey": survey, "family-merge": merge, "grading-roster": grading,
  };
  window.manabi.branchView = function (id, data, ui) {
    const section = ui.el("section", "branch-view");
    views[id](data, panel(section, ui, id));
    return section;
  };
})();
