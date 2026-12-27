(function () {
  "use strict";

  const maxVariants = 8;
  const historyLimit = 20;
  const maxSeed = 2147483646;
  const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const shape = (obj, keys) => isObject(obj) && Object.keys(obj).length === keys.length &&
    keys.every(k => Object.hasOwn(obj, k));
  const integer = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
  const validText = (s, length) => typeof s === "string" && s.length <= length && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function attach(tool, extension) {
    if (!extension) throw new Error(tool.id + " の詳細設定がありません。");
    return {
      ...tool, extension,
      fields: [...tool.fields, ...extension.fields],
      example: { ...tool.example, ...extension.example },
      keywords: [tool.keywords, extension.summary, ...extension.fields.map(f => f.label)].join(" "),
    };
  }

  // 入力と詳細設定をひとつの計算処理で扱うツールも、同じ保存・復元の仕組みを使う。
  function integrated(tool, group) {
    return attach({ ...tool, group }, {
      fields: tool.advanced.map(field => ({ ...field, optional: true })),
      summary: tool.description,
      example: {},
      refine: (_, result) => result,
    });
  }

  // 保存するのは入力値と抽選の初期値。計算結果は同じロジックで再構成する。
  function execute(tool, frame) {
    if (!frame.seed) return null;
    const values = Object.fromEntries(tool.fields.map(({ key, preserveWhitespace }) =>
      [key, preserveWhitespace ? frame.values[key] : frame.values[key].trim()]));
    let state = frame.seed;
    function random() {
      state = state * 48271 % 2147483647;
      return state / 2147483647;
    }
    if (tool.group === "math" && !values.seed) values.seed = String(1 + Math.floor(random() * 999999));
    const base = tool.generate ? tool.generate(values) : tool.run(values, random);
    return tool.extension.refine(values, base, tool, random);
  }

  const blankProgress = () => ({ done: [], marks: [], position: 0, responses: {} });
  const frame = (values, name = "", seed = 0) => ({ values: { ...values }, name, seed, progress: blankProgress() });
  const newSeed = () => 1 + Math.floor(Math.random() * maxSeed);
  const blankValues = tool => Object.fromEntries(tool.fields.map(f => [f.key, String(f.initial ?? f.options?.[0][0] ?? "")]));

  function checkValues(tool, values, applied) {
    if (!shape(values, tool.fields.map(f => f.key))) throw new Error("保存した入力項目が一致しません。");
    for (const f of tool.fields) {
      const v = values[f.key];
      const error = () => { throw new Error("「" + f.label + "」の保存内容を確認してください。"); };
      if (!validText(v, applied ? f.maxLength ?? 10000 : 500000) || (f.type !== "textarea" && /[\r\n]/.test(v))) error();
      if (f.options && !f.options.some(([value]) => value === v)) error();
      if (!v.trim()) {
        if (applied && !f.optional) error();
        continue;
      }
      if (f.type === "number") {
        const num = Number(v);
        if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(v) || !Number.isFinite(num)) error();
        if (applied && (num < f.min || num > f.max || (f.step === 1 && !Number.isInteger(num)))) error();
      }
      if (f.type === "date") {
        const day = new Date(v + "T00:00:00Z");
        if (!/^\d{4}-\d\d-\d\d$/.test(v) || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== v) error();
      }
      if (f.type === "time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) error();
    }
  }

  function checkProgress(progress, result) {
    const taskCount = result?.tasks?.length || 0;
    const cards = result?.practice || [];
    const error = () => { throw new Error("進捗や採点記録が現在の問題と一致しません。"); };
    if (!shape(progress, ["done", "marks", "position", "responses"]) || !Array.isArray(progress.done) ||
        !Array.isArray(progress.marks) || progress.done.length > taskCount || progress.marks.length > cards.length ||
        !integer(progress.position, 0, Math.max(0, cards.length - 1))) error();
    if (new Set(progress.done).size !== progress.done.length || !progress.done.every(i => integer(i, 0, taskCount - 1))) error();
    if (!isObject(progress.responses) || Object.entries(progress.responses).some(([key, value]) =>
        !/^(0|[1-9]\d*)$/.test(key) || !integer(Number(key), 0, cards.length - 1) || !validText(value, 1000))) error();
    const seen = new Set();
    for (const m of progress.marks) {
      if (!shape(m, ["index", "response", "score", "first", "attempts"]) || !integer(m.index, 0, cards.length - 1) ||
          seen.has(m.index) || !validText(m.response, 1000) || !integer(m.attempts, 1, 100000)) error();
      const points = cards[m.index].points ?? 1;
      if (!integer(m.score, 0, points) || !integer(m.first, 0, points) || (m.attempts === 1 && m.first !== m.score)) error();
      seen.add(m.index);
    }
  }

  function restore(tool, document) {
    if (!shape(document, ["version", "current", "variants"]) || document.version !== 2 ||
        !Array.isArray(document.variants) || document.variants.length > maxVariants) throw new Error("作業ファイルの形式が違います。");
    for (const item of [document.current, ...document.variants]) {
      if (!shape(item, ["name", "values", "seed", "progress"]) || !validText(item.name, 60) ||
          /[\r\n\t]/.test(item.name) || !integer(item.seed, item === document.current ? 0 : 1, maxSeed)) {
        throw new Error("作業内容または案の形式を確認してください。");
      }
      checkValues(tool, item.values, !!item.seed);
      checkProgress(item.progress, execute(tool, item));
    }
    return new Book(document.current, document.variants);
  }

  class Book {
    constructor(current, variants = []) {
      this.current = current;
      this.variants = variants;
      this.past = [];
      this.future = [];
    }
    data() {
      return { version: 2, current: this.current, variants: this.variants };
    }
    change(next) {
      if (same(next, this.current)) return;
      this.past = [...this.past.slice(1 - historyLimit), this.current];
      this.future = [];
      this.current = next;
    }
    edit(values) {
      // 変換中の一文字ずつではなく、結果を確定するまでを1回の編集とする。
      if (this.current.seed) this.change(frame(values, this.current.name));
      else {
        this.current.values = { ...values };
        this.future = [];
      }
    }
    apply(tool, values, seed = newSeed()) {
      const next = frame(values, this.current.name, seed);
      const result = execute(tool, next);
      if (this.current.seed) this.change(next);
      else {
        this.current = next;
        this.future = [];
      }
      return result;
    }
    update(progress) {
      this.change({ ...this.current, progress });
    }
    travel(back) {
      const [from, to] = back ? [this.past, this.future] : [this.future, this.past];
      if (from.length) {
        to.push(this.current);
        this.current = from.pop();
      }
    }
    pin() {
      if (!this.current.seed) throw new Error("結果を更新してから案を残してください。");
      if (this.variants.length >= maxVariants) throw new Error("残せる案は8件までです。不要な案を削除してください。");
      this.variants.push(structuredClone(this.current));
    }
    use(index) {
      if (this.variants[index]) this.change(structuredClone(this.variants[index]));
    }
  }

  function grade(progress, index, response, score, size) {
    const previous = progress.marks.find(m => m.index === index);
    const mark = { index, response, score, first: previous?.first ?? score, attempts: (previous?.attempts ?? 0) + 1 };
    const marks = [...progress.marks.filter(m => m !== previous), mark];
    const seen = new Set(marks.map(m => m.index));
    let position = (index + 1) % size;
    for (let i = 0; i < size && seen.has(position); i++) position = (position + 1) % size;
    const responses = { ...progress.responses };
    delete responses[index];
    return { ...progress, marks, position, responses };
  }

  // 比較画面に解答、採点メモ、学習カードを混ぜない。
  function compare(tool, saved, current) {
    const first = execute(tool, saved);
    const last = execute(tool, current);
    const rows = [];
    const add = (label, a, b) => {
      if (!same(a, b)) rows.push([label, a ?? "―", b ?? "―"]);
    };
    for (const f of tool.fields) {
      if (f.raster) {
        const description = raw => raw ? raw.split(":", 2).join(" × ") + " px" : "見本";
        const a = saved.values[f.key], b = current.values[f.key];
        if (a !== b) rows.push([f.label, description(a), description(b) + "（画像変更）"]);
        continue;
      }
      const display = value => f.options?.find(([id]) => id === value)?.[1] ?? value;
      add(f.label, display(saved.values[f.key]), display(current.values[f.key]));
    }
    const a = new Map(first.metrics);
    const b = new Map(last.metrics);
    for (const key of new Set([...a.keys(), ...b.keys()])) add(key, a.get(key), b.get(key));
    add("表題", first.title, last.title);
    add("本文", first.text, last.text);
    const tables = Math.max(first.tables?.length || 0, last.tables?.length || 0);
    for (let i = 0; i < tables; i++) {
      const left = first.tables?.[i], right = last.tables?.[i];
      const title = right?.title ?? left?.title ?? "表" + (i + 1);
      add(title + " 見出し", left?.headers.join(" ｜ "), right?.headers.join(" ｜ "));
      const length = Math.max(left?.rows.length || 0, right?.rows.length || 0);
      for (let j = 0; j < length; j++) {
        add(title + " " + (j + 1) + "行目", left?.rows[j]?.join(" ｜ "), right?.rows[j]?.join(" ｜ "));
      }
    }
    return { headers: ["変更項目", "残した案", "現在"], rows };
  }

  const api = { Book, execute, attach, integrated, frame, newSeed, blankValues, restore, compare, grade, maxVariants };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.manabi.project = api;
})();
