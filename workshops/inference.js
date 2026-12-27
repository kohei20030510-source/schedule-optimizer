(function () {
  "use strict";

  const { view, plot, panel, draw, line, text, short, fmt, integerTicks, palette } = window.manabi.modelCharts;
  const [green, blue, red] = palette;
  const ink = "#193a37", muted = "#556f70";
  const percent = x => x === null ? "未定義" : fmt(x * 100, 4) + "%";
  const probability = p => p < 1e-12 ? "1e-12未満" : fmt(p);
  const interval = r => fmt(r.low) + " 〜 " + fmt(r.high);
  const unit = [0, 1];
  const seq = n => Array.from({ length: n }, (_, i) => i);
  const choose = (control, label) => control.setAttribute("aria-valuetext", label);
  function band({ svg, px, py }, samples) {
    const points = [...samples.map(r => [r.x, r.low]), ...samples.slice().reverse().map(r => [r.x, r.high])];
    draw(svg, "polygon", { points: points.map(([x, y]) => px(x) + "," + py(y)).join(" "),
      fill: green, "fill-opacity": 0.12, "pointer-events": "none" });
  }

  // 研究ごとの区間、群間の比較、要因効果は同じ読み方で選べるようにする。
  // 表は常に全件を保持し、図では選択行を中心に最大10件を拡大表示する。
  function forest({ title, data, summary, active, select, axis, zero = true }) {
    const start = Math.max(0, Math.min(active - 4, data.length - 10));
    const visible = data.slice(start, start + 10);
    const entries = summary ? [...visible, summary] : visible;
    const bottom = 60 + 32 * entries.length, svg = panel(title, bottom + 68);
    const all = (summary ? [...data, summary] : data).flatMap(r => [r.low, r.high, ...(r.samples || [])]);
    if (zero) all.push(0);
    const lo = Math.min(...all), hi = Math.max(...all);
    const scale = hi - lo || 1;
    const px = v => 205 + 324 * (v - lo) / scale;
    let ticks = seq(5).map(i => lo + scale * i / 4);
    const offset = new Set(ticks.map(x => fmt(x, 4))).size < 5 ? lo : 0;
    if (!offset) {
      const unit = 10 ** Math.floor(Math.log10(scale / 5));
      const step = unit * [1, 2, 2.5, 5, 10].find(f => f * unit >= scale / 5);
      const first = Math.ceil(lo / step), count = Math.floor(hi / step) - first + 1;
      if (count >= 3 && count <= 6) ticks = seq(count).map(i => (first + i) * step);
    }
    for (const x of ticks) {
      line(svg, px(x), 48, px(x), bottom, "#dde7e4");
      text(svg, px(x), bottom + 21, fmt(x - offset, 4), muted, "middle", 13);
    }
    if (zero) line(svg, px(0), 48, px(0), bottom, "#95a9a9", 1.4, "4 4");
    text(svg, 367, bottom + 51, axis + (offset ? "（" + offset + "からの差）" : ""), muted);
    text(svg, 637, 30, "推定値", muted, "end", 14);
    entries.forEach((r, i) => {
      const overall = r === summary;
      const selected = !overall && start + i === active;
      const y = 70 + 32 * i;
      const g = draw(svg, "g", { cursor: overall ? "default" : "pointer" });
      if (!overall) g.onclick = select(start + i);
      const color = overall ? blue : selected ? red : green;
      draw(g, "title", {}, r.label + "　" + fmt(r.effect) + "（" + interval(r) + "）");
      draw(g, "rect", { x: 10, y: y - 15, width: 644, height: 30, rx: 6, fill: color, "fill-opacity": selected || overall ? 0.09 : 0 });
      text(g, 20, y + 5, short(r.label, 11), selected ? red : ink, "start", 14);
      text(g, 639, y + 5, fmt(r.effect), color, "end", 14);
      if (r.samples) r.samples.forEach((x, j) => draw(g, "circle", { cx: px(x), cy: y + (j % 5 - 2) * 4, r: 2.9, fill: blue, "fill-opacity": 0.52 }));
      const x = px(r.effect), a = px(r.low), b = px(r.high);
      if (overall) {
        draw(g, "polygon", { points: a + "," + y + " " + x + "," + (y - 8) + " " + b + "," + y + " " + x + "," + (y + 8), fill: color });
      } else {
        line(g, a, y, b, y, color, 2);
        for (const t of [a, b]) line(g, t, y - 5, t, y + 5, color, 1.8);
        const size = r.weight ? 20 * Math.sqrt(r.weight) : 9;
        draw(g, "rect", { x: x - size / 2, y: y - size / 2, width: size, height: size, fill: color });
      }
    });
    const range = data.length > 10 ? "全" + data.length + "件のうち" + (start + 1) + "〜" + (start + visible.length) + "件を表示。選択欄で移動できます。" : "";
    return { svg, range };
  }

  function survival(id, d, ui) {
    const v = view(id, ["生存曲線", "リスク集合"], ui);
    const time = v.range("観測時刻を選択", d.times.length, Math.floor(d.times.length / 2), [0, 1]);
    const emphasis = v.picker("信頼区間を表示する群", d.groups.map(g => g.label));
    return v.build(mode => {
      const t = d.times[+time.value], max = d.times.at(-1);
      choose(time, String(t));
      const chart = plot({
        title: mode ? "観測を続けている件数" : "Kaplan–Meier 生存曲線", xName: "経過時間", yName: mode ? "時点直後の件数" : "生存率",
        xs: [0, max], ys: unit, xBounds: [0, max], yBounds: mode ? [0, Math.max(...d.groups.map(g => g.size))] : unit,
        keys: d.groups.map((g, i) => [short(g.label, 6), palette[i]]),
      });
      const { svg, px, py, path, mark } = chart;
      if (!mode && d.horizon < max) {
        draw(svg, "rect", { x: px(d.horizon), y: 65, width: px(max) - px(d.horizon), height: 236,
          fill: muted, "fill-opacity": 0.08 });
      }
      line(svg, px(t), 65, px(t), 301, red, 1.6, "5 3");
      const readings = [];
      d.groups.forEach((g, i) => {
        const color = palette[i];
        let current = mode ? g.size : 1;
        const poly = [[0, current]];
        for (const item of g.path) {
          const y = mode ? (item.risk - item.d - item.c) : item.s;
          poly.push([item.t, current], [item.t, y]);
          current = y;
          if (!mode && i === emphasis.selectedIndex && item.low !== null) {
            line(svg, px(item.t), py(item.low), px(item.t), py(item.high), "#99bbb3", 2);
            for (const bound of [item.low, item.high]) line(svg, px(item.t) - 4, py(bound), px(item.t) + 4, py(bound), "#99bbb3", 1.8);
          }
          if (item.c) line(svg, px(item.t), py(y) - 6, px(item.t), py(y) + 6, color, 2);
        }
        path(poly, color);
        const before = g.path.find(r => r.t >= t);
        const at = g.path.findLast(r => r.t <= t);
        if (!before) { readings.push(g.label + "　観測終了"); return; }
        const s = at?.s ?? 1;
        const after = before.t === t ? before.risk - before.d - before.c : before.risk;
        mark(t, mode ? after : s, color, g.label, null, true);
        readings.push(g.label + "　" + percent(s) + "（直前 " + before.risk + " → 直後 " + after + "件）");
      });
      return { svg, reading: "時刻 " + fmt(t) + "　" + readings.join(" ／ "),
        caption: mode ? "各時点で事象が発生した分と打ち切られた分を除いて、観測が続く件数を示します。" :
          "縦の短い印は打ち切り、薄い縦線は選んだ群の各時点の" + d.confidence + "%信頼区間です。" +
          (d.horizon < max ? "灰色の範囲は共通の期限 " + fmt(d.horizon) + " を過ぎた期間です。" : "曲線は各群の最終観測時刻で止まります。") };
    });
  }

  function anova(id, d, ui) {
    const v = view(id, ["平均と測定値", "平均差の同時区間"], ui);
    const focus = v.picker("群を選択", d.groups.map(g => g.label));
    const contrast = v.picker("比較する組", d.pairs.map(p => p.a + " − " + p.b), 0, [1]);
    return v.build(mode => {
      const target = mode ? contrast : focus;
      const data = mode ? d.pairs.map(p => ({ ...p, label: p.a + " − " + p.b })) :
        d.groups.map(g => ({ ...g, effect: g.avg, samples: g.data }));
      const { svg, range } = forest({ title: mode ? "平均差と" + d.confidence + "%同時信頼区間" : "各群の平均と" + d.confidence + "%信頼区間",
        data, active: target.selectedIndex, select: i => v.focus(target, i), axis: mode ? "平均差（左 − 右）" : "測定値", zero: !!mode });
      const r = data[target.selectedIndex];
      return { svg, reading: r.label + "　" + fmt(r.effect) + "（" + interval(r) + "）" +
          (mode ? " ／ Holm補正 p = " + probability(r.adjusted) : " ／ " + r.n + "件"),
        caption: range + (mode ? "0を含まない区間はBonferroni補正で差がある組です。" : "青い点が個別の観測、四角が平均です。各群の区間の重なりだけで群間差を判断しないでください。") };
    });
  }

  function roc(id, d, ui) {
    const v = view(id, ["ROC曲線", "適合率・再現率", "損失"], ui);
    const cursor = v.range("しきい値を変更", d.points.length, d.best, [0, 1, 2]);
    return v.build(mode => {
      const index = +cursor.value;
      const r = d.points[index];
      choose(cursor, r.rule);
      const xs = d.points.map(p => !mode ? p.fpr : mode === 1 ? p.recall : p.tp + p.fp);
      const ys = d.points.map(p => !mode ? p.recall : mode === 1 ? p.precision ?? 1 : p.loss);
      const loss = mode === 2;
      const { svg, px, py, mark, path } = plot({
        title: ["ROC曲線", "適合率と再現率", "判定件数と損失"][mode],
        xName: ["偽陽性率", "再現率", "対象と判定した件数"][mode], yName: ["感度", "適合率", "総損失"][mode], xs, ys,
        xBounds: loss ? undefined : unit, yBounds: loss ? undefined : unit, keys: [["選択中", red], ["最小損失", blue]],
      });
      if (!loss) line(svg, px(0), py(mode ? d.baseline : 0), px(1), py(mode ? d.baseline : 1), muted, 1, "4 5");
      const points = [];
      d.points.forEach((p, i) => {
        if (mode === 1 && i) points.push([xs[i - 1], ys[i]]);
        points.push([xs[i], ys[i]]);
      });
      path(points, green);
      d.points.forEach((p, i) => mark(xs[i], ys[i], p.allowed ? green : "#a6b1b0", p.rule, v.focus(cursor, i)));
      mark(xs[d.best], ys[d.best], blue, "最小損失 " + d.points[d.best].rule, v.focus(cursor, d.best), true);
      mark(xs[index], ys[index], red, r.rule, null, index !== d.best);
      return { svg, reading: r.rule + (r.allowed ? "" : "（感度未達）") + "　感度 " + percent(r.recall) + " ／ 適合率 " + percent(r.precision) +
          " ／ 見逃し " + r.fn + " ／ 誤検出 " + r.fp + " ／ 損失 " + fmt(r.loss),
        caption: ["対角線は無作為な判定の目安です。", "破線は対象の割合です。全て対象外の点は描画上のみ適合率1とします。",
          "同点をまとめて判定するため、選べるのは実際の点だけです。"][mode] + "灰色の点は必要な感度に届きません。青い輪が推奨条件です。" };
    });
  }

  function odds(id, d, ui) {
    const v = view(id, ["条件と成功確率", "観測と推定", "逸脱度残差"], ui);
    const variable = v.picker("変化させる説明変数", d.columns.map(c => c.label));
    const cursor = v.range("条件の値", d.curves[0].length, 40);
    const sample = v.picker("測定行", d.diagnostics.map(r => r.id + "行目　" + r.n + "試行"), 0, [1, 2]);
    return v.build(mode => {
      if (!mode) {
        const col = d.columns[variable.selectedIndex], curve = d.curves[variable.selectedIndex];
        const r = curve[+cursor.value];
        choose(cursor, fmt(r.x));
        const chart = plot({ title: "他の条件を平均に固定", xs: [col.min, col.max], ys: unit, yBounds: unit, xName: col.label, yName: "推定成功確率" });
        const { svg, path, mark, px } = chart;
        band(chart, curve);
        path(curve.map(row => [row.x, row.estimate]), green);
        line(svg, px(r.x), 65, px(r.x), 301, muted, 1.5, "5 4");
        mark(r.x, r.estimate, green, null, null, true);
        return { svg, reading: col.label + " = " + fmt(r.x) + "　推定確率 " + percent(r.estimate) + "（" + percent(r.low) + " 〜 " + percent(r.high) + "）",
          caption: "帯は各位置での" + d.confidence + "%信頼区間です。他の変数は試行数で重み付けした平均値に固定します。実際に観測した組み合わせとは限りません。" };
      }
      const residual = mode === 2;
      const xs = d.diagnostics.map(r => r.estimate), ys = d.diagnostics.map(r => residual ? r.residual : r.obs);
      const { svg, path, mark } = plot({ title: residual ? "推定と逸脱度残差" : "推定確率と観測成功率", xName: "推定成功確率",
        yName: residual ? "逸脱度残差" : "観測成功率", xs, ys: [0, ...ys], xBounds: unit, yBounds: residual ? undefined : unit });
      path([[0, 0], [1, residual ? 0 : 1]], muted, true);
      d.diagnostics.forEach((r, i) => mark(xs[i], ys[i], sample.selectedIndex === i ? red : blue, r.id + "行目", v.focus(sample, i), sample.selectedIndex === i));
      const r = d.diagnostics[sample.selectedIndex];
      return { svg, reading: r.id + "行目　観測 " + percent(r.obs) + " ／ 推定 " + percent(r.estimate) + " ／ 逸脱度残差 " + fmt(r.residual),
        caption: "1点が1行に対応します。" + (residual ? "正の点は実際の成功率が予測を上回った行です。" : "破線上では推定と観測が一致します。") };
    });
  }

  function meta(id, d, ui) {
    const v = view(id, ["フォレスト", "1件ずつ除外", "ファンネル"], ui);
    const select = v.picker("研究を選択", d.data.map(r => r.label), 0, [0, 1, 2]);
    return v.build(mode => {
      const active = select.selectedIndex, r = d.data[active], overall = d.summary;
      const axis = d.log ? "効果（自然対数）" : "効果の推定値";
      if (mode === 2) {
        const se = Math.max(...d.data.map(r => r.se));
        const left = overall.effect - 1.96 * se, right = overall.effect + 1.96 * se;
        const { svg, path, mark } = plot({ title: "研究の精度と推定値", xName: axis, yName: "標準誤差（下ほど大）",
          xs: [left, right, ...d.data.map(r => r.effect)], ys: [0, se], yBounds: [1.05 * se, 0] });
        path([[left, se], [overall.effect, 0], [right, se]], muted, true);
        path([[overall.effect, 0], [overall.effect, se]], green);
        d.data.forEach((row, i) => mark(row.effect, row.se, i === active ? red : blue, row.label, v.focus(select, i), i === active));
        return { svg, reading: r.label + "　推定値 " + fmt(r.effect) + " ／ 標準誤差 " + fmt(r.se),
          caption: "破線は統合効果±1.96×各研究の標準誤差です。研究間の異質性を含みません。非対称性だけで出版バイアスを断定できません。" };
      }
      const data = mode ? d.omitted : d.data.map((row, j) => ({ ...row, weight: overall.weights[j] }));
      const { svg, range } = forest({ title: mode ? "各研究を外した統合結果" : "各研究と" + d.confidence + "%信頼区間",
        data, summary: { ...overall, label: "全体" }, active, select: i => v.focus(select, i), axis });
      const s = data[active];
      return { svg, reading: s.label + (mode ? " を除外" : "") + "　" + fmt(s.effect) + "（" + interval(s) + "） ／ " +
          (mode ? "変化量 " + fmt(s.effect - overall.effect) : "重み " + percent(s.weight)),
        caption: range + (mode ? "四角は該当研究だけを除いて再推定した効果です。" : "四角の面積は各研究の重みに比例します。") + "青いひし形は全研究を統合した区間です。" };
    });
  }

  function changes(id, d, ui) {
    const v = view(id, ["区間平均", "区間内の残差", "分割数と誤差"], ui);
    const options = v.picker("図で試す区間数", d.options.map(r => r.k + "区間" + (d.k === r.k ? "（採用）" : "")), d.k - 1, [0, 1, 2]);
    const cursor = v.range("測定の位置", d.values.length, 0, [0, 1]);
    const metric = v.picker("見る指標", ["費用を含む値", "区間内二乗和"], 0, [2]);
    return v.build(mode => {
      const chosen = d.options[options.selectedIndex];
      if (mode === 2) {
        const xs = d.options.map(r => r.k), ys = d.options.map(r => metric.selectedIndex ? r.loss : r.score);
        const { svg, path, mark } = plot({ title: "区間を増やす効果", xName: "区間数", yName: metric.selectedOptions[0].text, xs, ys, xTicks: xs });
        path(xs.map((x, i) => [x, ys[i]]), green);
        xs.forEach((x, i) => mark(x, ys[i], x === chosen.k ? red : green, x + "区間", v.focus(options, i), chosen.k === x));
        return { svg, reading: chosen.k + "区間　区間内二乗和 " + fmt(chosen.loss) + " ／ 費用込み " + fmt(chosen.score),
          caption: "点を選び、区間平均や残差の図で同じ分割を確認できます。出力表は再計算するまで変わりません。" };
      }
      const xs = seq(d.values.length).map(i => i + 1);
      const groups = chosen.parts.flatMap((p, i) => Array(p.to - p.from + 1).fill(i));
      const ys = d.values.map((x, i) => mode ? x - chosen.parts[groups[i]].avg : x);
      const index = +cursor.value, current = chosen.parts[groups[index]];
      choose(cursor, d.labels[index]);
      const { svg, px, path, mark } = plot({ title: chosen.k + "区間での" + (mode ? "残差" : "平均と観測値"), xName: "測定番号",
        yName: mode ? "残差" : "測定値", xs, ys, xTicks: integerTicks(xs), xBounds: [0.5, xs.length + 0.5] });
      if (!mode) path(xs.map((x, i) => [x, ys[i]]), "#92aaa8");
      for (const [i, p] of chosen.parts.entries()) {
        if (i) line(svg, px(p.from - 0.5), 65, px(p.from - 0.5), 301, muted, 1, "4 4");
        path([[p.from - 0.5, mode ? 0 : p.avg], [p.to + 0.5, mode ? 0 : p.avg]], i % 2 ? blue : green);
      }
      xs.forEach((x, i) => mark(x, ys[i], i === index ? red : groups[i] % 2 ? blue : green, d.labels[i], v.focus(cursor, i), i === index));
      return { svg, reading: d.labels[index] + "　観測 " + fmt(d.values[index]) + " ／ 区間 " + current.from + "〜" + current.to +
          " の平均 " + fmt(current.avg) + " ／ 残差 " + fmt(d.values[index] - current.avg),
        caption: "破線が区間の境界です。表に反映するには、詳細設定の「採用する区間数」を変更して再計算します。" };
    });
  }

  function factorial(id, d, ui) {
    const v = view(id, ["主効果と交互作用", "2要因の組み合わせ"], ui);
    const selected = v.picker("効果を選択", d.effects.map(e => e.label));
    const x = v.picker("横軸の要因", d.names, 0, [1]);
    const second = v.picker("線を分ける要因", d.names.filter((_, i) => i !== 0), 0, [1]);
    let prev = 0;
    return v.build(mode => {
      if (!mode) {
        const r = d.effects[selected.selectedIndex];
        const { svg, range } = forest({ title: "絶対効果の大きい順", data: d.effects, active: selected.selectedIndex,
          select: i => v.focus(selected, i), axis: "効果と個別の" + d.confidence + "%信頼区間" });
        return { svg, reading: r.label + "　効果 " + fmt(r.effect) + "（" + interval(r) + "） ／ Holm補正 p = " + probability(r.adjusted),
          caption: range + "効果の符号は、符号積が正の条件と負の条件のどちらで応答が大きいかを示します。" };
      }
      const i = x.selectedIndex;
      if (i !== prev) {
        const other = d.names.filter((_, k) => k !== prev)[second.selectedIndex];
        const labels = d.names.filter((_, k) => k !== i);
        second.replaceChildren(...labels.map((name, j) => new Option(name, String(j))));
        second.selectedIndex = labels.indexOf(d.names[i] === other ? d.names[prev] : other);
        prev = i;
      }
      const j = second.selectedIndex < i ? second.selectedIndex : second.selectedIndex + 1;
      const xs = d.levels[i];
      const averages = d.levels[j].map(a => xs.map(b => {
        const subset = d.cells.filter(c => c.x[i] === b && c.x[j] === a);
        return subset.reduce((s, r) => s + r.avg, 0) / subset.length;
      }));
      const { svg, path, mark } = plot({ title: "2要因の平均応答", xs, ys: averages.flat(), xName: d.names[i], yName: d.response,
        xTicks: xs, keys: [["低水準", green], ["高水準", blue]] });
      averages.forEach((pair, k) => {
        path(xs.map((x, j) => [x, pair[j]]), palette[k]);
        xs.forEach((x, j) => mark(x, pair[j], palette[k], fmt(pair[j])));
      });
      const difference = averages.map(pair => pair[1] - pair[0]);
      return { svg, reading: d.names[i] + " を高くしたときの変化　" + d.levels[j].map((a, k) => d.names[j] + " = " + a + " で " + fmt(difference[k])).join(" ／ "),
        caption: "線は" + d.names[j] + "の水準を示します。他の要因は平均しています。傾きの違いが交互作用の目安です。" };
    });
  }

  const modes = {
    "survival-curve": survival, "group-anova": anova, "roc-threshold": roc, "odds-model": odds,
    "meta-forest": meta, "change-points": changes, "factorial-design": factorial,
  };
  window.manabi.inferenceView = (id, data, ui) => {
    const figure = modes[id](id, data, ui);
    figure.classList.add("inference-view");
    return figure;
  };
})();
