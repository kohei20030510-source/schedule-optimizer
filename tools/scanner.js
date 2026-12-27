(function () {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const { input, area, num, table, value, rows, round } = node ? require("./common.js") : window.manabi.common;
  const letters = "ABCDE";
  const maxSheets = 300, maxResponseLength = 25000;
  const validId = id => /^[a-z0-9][\w-]{0,23}$/i.test(id);
  const anchors = [[65, 75], [935, 75], [935, 1339], [65, 1339]];
  const center = (q, k) => [187 + Math.floor(q / 20) * 441 + k * 62, 269 + q % 20 * 52];
  function bits(n, count) {
    return "1101" + n.toString(2).padStart(6, "0") + count.toString(2).padStart(3, "0") + "01";
  }
  const tag = i => [234 + i * 38, 166];

  // 単位正方形から画像四角形への射影写像を作る。入力は左上から時計回り。
  function transform(corners) {
    if (corners.length !== 4) throw new Error("四隅を指定してください。");
    for (let i = 0; i < 4; i++) {
      const [a, b, c] = [0, 1, 2].map(j => corners[(i + j) % 4]);
      if (!((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 100)) {
        throw new Error("左上、右上、右下、左下の順に四角の中心を指定してください。");
      }
    }
    const [p, q, r, s] = corners;
    const dx = q[0] - r[0], dy = q[1] - r[1], ex = s[0] - r[0], ey = s[1] - r[1];
    const fx = p[0] - q[0] + r[0] - s[0], fy = p[1] - q[1] + r[1] - s[1];
    const det = dx * ey - ex * dy;
    const g = (fx * ey - ex * fy) / det, h = (dx * fy - fx * dy) / det;
    return (x, y) => {
      const u = (x - 65) / 870, v = (y - 75) / 1264, denominator = 1 + g * u + h * v;
      const coord = k => (p[k] * (1 - u - v) + (1 + g) * q[k] * u + (1 + h) * s[k] * v) / denominator;
      return [coord(0), coord(1)];
    };
  }

  // 暗い画素の4近傍連結成分から、高い充填率と用紙端への近さで位置合わせ用の黒四角を選ぶ。
  function detect({ width, height, gray }) {
    const n = width * height;
    const hist = new Uint32Array(256);
    for (const x of gray) hist[x]++;
    let acc = 0, light = 0;
    while (light < 255 && (acc += hist[light]) < n * 0.75) light++;
    const level = Math.min(148, Math.max(55, light * 0.61));
    const seen = new Uint8Array(n), queue = new Int32Array(n);
    const best = Array(4).fill(null), d = Math.min(width, height);
    function add(k) {
      if (!seen[k] && gray[k] < level) { seen[k] = 1; queue[end++] = k; }
    }
    let end;
    for (let i = 0; i < n; i++) {
      if (seen[i] || gray[i] >= level) continue;
      let head = 0, x0 = width, x1 = 0, y0 = height, y1 = 0, sx = 0, sy = 0;
      end = 0;
      add(i);
      while (head < end) {
        const j = queue[head++], x = j % width, y = Math.floor(j / width);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        sx += x; sy += y;
        if (x) add(j - 1);
        if (x < width - 1) add(j + 1);
        if (y) add(j - width);
        if (y < height - 1) add(j + width);
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (w < d * 0.013 || h < d * 0.013 || w > d * 0.085 || h > d * 0.085 || Math.max(w / h, h / w) > 2 ||
          end / (w * h) < 0.56 || x0 === 0 || y0 === 0 || x1 === width - 1 || y1 === height - 1) continue;
      const cx = sx / end, cy = sy / end, a = cx / width, b = cy / height;
      const corner = b < 0.5 ? (a < 0.5 ? 0 : 1) : (a < 0.5 ? 3 : 2);
      const distance = Math.hypot(Math.min(a, 1 - a), Math.min(b, 1 - b));
      const score = end * (1 - distance) ** 4;
      if (!best[corner] || best[corner].score < score) best[corner] = { point: [cx, cy], score };
    }
    return best.every(Boolean) ? best.map(v => v.point) : null;
  }

  // 上部の識別欄だけでは下の二隅のずれを検出できない。用紙座標で黒四角（辺37）の
  // 縦横の両端を探し、指で押した位置の小さなずれを実際の辺の中点へ補正する。
  function alignCorners({ gray, width, height }, project) {
    return anchors.map(([x, y], i) => {
      const name = ["左上", "右上", "右下", "左下"][i];
      const fail = () => { throw new Error(name + "の黒い四角の中心を確認できません。"); };
      function brightness(dx, dy) {
        const [u, v] = project(x + dx, y + dy).map(Math.round);
        if (u < 0 || u >= width || v < 0 || v >= height) return null;
        return gray[v * width + u];
      }
      const paper = [];
      for (const d of [-40, -36, 36, 40]) {
        for (const value of [brightness(d, 0), brightness(0, d)]) {
          if (value !== null) paper.push(value);
        }
      }
      // 余白が狭い写真では用紙外の画素を除き、近くの明るい紙面を白基準に使う。
      const ink = brightness(0, 0);
      const white = paper.sort((a, b) => a - b)[Math.floor(paper.length * .75)];
      if (!paper.length || ink === null || white - ink < 55) fail();
      const threshold = (white + ink) / 2;
      function edge(dx, dy) {
        // 平行な3本を調べ、紙の汚れや白抜けが1点あっても境界を見失わないようにする。
        for (let step = 1; step <= 38; step++) {
          let bright = 0;
          for (const lane of [-3, 0, 3]) {
            const value = brightness(dx * step - dy * lane, dy * step + dx * lane);
            if (value !== null && value > threshold) bright++;
          }
          if (bright >= 2) return step;
        }
        fail();
      }
      function offset(dx, dy) {
        const a = edge(dx, dy), b = edge(-dx, -dy);
        if (a + b < 23 || a + b > 55 || Math.abs(a - b) > 26) fail();
        return (a - b) / 2;
      }
      return project(x + offset(1, 0), y + offset(0, 1));
    });
  }

  function inspect(image, corners, config) {
    const { n, count, threshold } = config;
    if (!corners) throw new Error("四隅を検出できません。手動で位置を指定してください。");
    const { gray, width, height } = image;
    const expected = bits(n, count);
    for (let turn = 0; turn < 4; turn++) {
      const guess = corners.slice(turn).concat(corners.slice(0, turn));
      let project = transform(guess);
      function sample(x, y, radius) {
        let sum = 0, samples = 0;
        for (let i = -radius; i <= radius; i += 2) for (let j = -radius; j <= radius; j += 2) {
          if (i * i + j * j > radius * radius) continue;
          const [a, b] = project(x + i, y + j).map(Math.round);
          if (a < 0 || b < 0 || a >= width || b >= height) throw new Error("用紙が画像からはみ出しています。");
          sum += gray[b * width + a];
          samples++;
        }
        return sum / samples;
      }
      const code = Array.from(expected, (_, i) => sample(...tag(i), 6));
      const black = Math.min(...code), white = Math.max(...code);
      if (white - black < 65 || code.map(v => v < (black + white) / 2 ? 1 : 0).join("") !== expected) continue;
      const points = alignCorners(image, project);
      project = transform(points);
      const lines = Array.from({ length: n }, (_, q) => {
        const bubbles = Array.from({ length: count }, (_, k) => {
          const [x, y] = center(q, k);
          // 上下の余白を同じ列の白基準とし、照明のむらを局所的に補正する。
          const reference = (sample(x, y - 22, 3) + sample(x, y + 22, 3)) / 2;
          const darkness = Math.round(100 * (1 - sample(x, y, 9) / Math.max(1, reference)));
          return { point: project(x, y), darkness: Math.max(0, darkness), dim: reference < 75 };
        });
        const marked = bubbles.map((v, i) => v.darkness >= threshold ? letters[i] : "").join("");
        const uncertain = bubbles.some(v => Math.abs(v.darkness - threshold) <= 9 || v.dim);
        return {
          bubbles, selected: uncertain || marked.length > 1 ? "?" : marked || "-",
          reason: marked.length > 1 ? "複数マーク" : uncertain ? "濃さを確認" : marked ? "検出" : "無記入候補",
        };
      });
      return { points, lines };
    }
    throw new Error("識別欄が一致しません。問題数・選択肢数、四隅の位置、画像の鮮明さを確認してください。");
  }

  function hasPendingEdits(scan, id, answer) {
    return Boolean(scan && (id || answer !== scan.lines.map(line => line.selected).join("")));
  }

  // 失敗時に入力欄も読取中の答案も変更しないよう、書き込み前にまとめて検査する。
  function appendResponse(raw, id, marks, { n, count }) {
    if (!validId(id)) throw new Error("受験IDを24文字以内の半角英数字などで指定してください。");
    const prior = raw.trim();
    const lines = prior ? prior.split(/\r?\n/) : [];
    if (lines.length >= maxSheets) throw new Error("答案は300枚までです。現在の作業を保存し、別の表に分けてください。");
    if (lines.some(line => line.split(/[,\t，]/)[0].trim() === id)) {
      throw new Error("同じ受験IDがあります。IDか入力済みの行を確認してください。");
    }
    if (marks.length !== n || [...marks].some(x => !(letters.slice(0, count) + "-?").includes(x))) {
      throw new Error(n + "問分を英字または -、? で入力してください。");
    }
    const next = (prior ? prior + "\n" : "") + id + "," + marks;
    if (next.length > maxResponseLength) throw new Error("答案欄の文字数が上限を超えます。別の表に分けてください。");
    return next;
  }

  function run(v) {
    const count = value(v.choices, "選択肢の数", 2, 5, true);
    const threshold = value(v.threshold || "38", "塗りつぶし判定", 15, 85, true);
    const normalize = s => s.normalize("NFKC").toUpperCase().replace(/[\s,]+/g, "");
    const key = normalize(v.key), n = key.length;
    const valid = letters.slice(0, count);
    if (!n || n > 40 || [...key].some(c => !valid.includes(c))) throw new Error("正解は1〜40問で、A〜" + valid.at(-1) + "の英字を並べてください。");
    const weights = v.weights?.trim() ? v.weights.trim().normalize("NFKC").split(/[,\s]+/).map(x => value(x, "配点", 1, 100, true)) : Array(n).fill(1);
    if (weights.length !== n) throw new Error("配点は問題数と同じ個数にしてください。空欄なら各1点です。");
    const full = weights.reduce((a, b) => a + b, 0);
    const ids = new Set(), summary = [], issues = [];
    const rates = Array.from({ length: n }, () => Array(count + 2).fill(0));
    for (const row of v.responses?.trim() ? rows(v.responses, "答案", maxSheets) : []) {
      const [id, line, ...extra] = row.split(/[,\t，]/).map(x => x.trim());
      if (!validId(id) || ids.has(id)) throw new Error("受験IDは重複しない半角英数字・下線・ハイフン24文字以内です。");
      ids.add(id);
      const answer = normalize(line || "");
      if (extra.length || answer.length !== n || [...answer].some(c => !(valid + "-?").includes(c))) {
        throw new Error(id + "の解答を" + n + "問分入力してください。空欄は -、保留は ? です。");
      }
      let score = 0, outstanding = 0;
      [...answer].forEach((c, i) => {
        rates[i][(valid + "-?").indexOf(c)]++;
        if (c === key[i]) score += weights[i];
        if (c === "?") { outstanding += weights[i]; issues.push([id, i + 1, weights[i]]); }
      });
      summary.push([id, answer, outstanding ? "保留" : score, score, score + outstanding, full]);
    }
    const tables = [table("受験ID別の得点", ["受験ID", "解答", "確定点", "最低点", "最高点", "満点"], summary)];
    if (issues.length) tables.push(table("原本の確認が必要な箇所", ["受験ID", "問", "配点"], issues));
    tables.push(table("選択肢別の件数", ["問", "正解", "配点", ...valid, "無答", "保留", "正答率%"],
      rates.map((t, i) => {
        const graded = ids.size - t.at(-1);
        return [i + 1, key[i], weights[i], ...t, graded ? round(100 * t[valid.indexOf(key[i])] / graded, 1) : "―"];
      })));
    return {
      title: "専用マークシートの読取と採点",
      metrics: [["設問", n + "問"], ["答案", summary.length + "枚"], ["保留", issues.length + "か所"]],
      exhibit: { n, count, threshold }, tables,
      note: "設問別正答率はその設問の保留だけを除き、無答は不正解とします。識別欄は問題数と選択肢数のみを表し、同じ形式の別の試験は区別しません。返却前に原本と必ず照合してください。",
    };
  }
  const scanner = {
    id: "sheet-scan", title: "マークシートの画像読取と採点", action: "用紙と採点表を更新",
    description: "専用の解答用紙を作り、写真の傾きや遠近を補正してマークを読み取ります。二重マークは保留できます。",
    keywords: "OMR 模試 解答用紙 回答 採点 自動 読み取り 画像処理 スキャン",
    fields: [
      input("key", "正解を順に入力（A〜E）", { hint: "例　BACD　1〜40問です。用紙に正解は印刷されません。" }),
      num("choices", "各問の選択肢数", 2, 5, { step: 1, initial: "4" }),
      area("responses", "受験ID、解答", "画像からの追加先。例　S01,BACD　無答は -、保留は ? です。新しい試験では見本の2行を消してください。300枚まで。", { optional: true, maxLength: maxResponseLength }),
    ],
    advanced: [input("weights", "各問の配点", { hint: "空欄は各1点。指定する場合は各1〜100点の整数をカンマで区切ります。" }),
      num("threshold", "マーク中心の濃さの基準（%）", 15, 85, { step: 1, initial: "38" })],
    example: { key: "ABDCACDBADCB", choices: "4", responses: "S01,ABDCACDBA-CA\nS02,A?DCACDBBDCB", weights: "", threshold: "38" },
    run,
  };
  const api = { anchors, center, tag, bits, transform, detect, inspect, letters, appendResponse, hasPendingEdits };
  if (node) {
    module.exports = [scanner];
    module.exports.reader = api;
  } else {
    window.manabi.scanner = [scanner];
    window.manabi.sheetReader = api;
  }
})();
