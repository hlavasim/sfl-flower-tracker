import { test } from "node:test";
import assert from "node:assert";
import { flowerIcons, createHost } from "../../app/widget-host.mjs";
import { PANELS_KEY, parsePanels } from "../../app/panel-settings.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";

// The host glues a panel, its frame, the table and the saved settings.

const T = {
  type: "t", title: "Test", page: "fishing",
  defaults: { rows: { mode: "top", top: 2, picked: [] } },
  rowKey: (r) => r.n, rowLabel: (r) => r.n,
  columns: [{ key: "n", label: "N" }, { key: "v", label: "V" }, { key: "x", label: "X", extra: true }],
  build: ({ list }) => ({ rows: list || [], footer: "<i>F</i>", empty: "prázdno" }),
};
const DATA = { list: [{ n: "a", v: 1 }, { n: "b", v: 3 }, { n: "c", v: 2 }] };

function mem() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const rowsIn = (html) => [...html.matchAll(/data-row="([^"]+)"/g)].map((x) => x[1]);

test("the registry knows the first widget", () => {
  assert.ok(WIDGETS["fishing-age-now"]);
});

test("page render: the widget's defaults apply; footer shown; empty message when no rows", () => {
  const h = createHost({ registry: { t: T }, storage: mem() });
  const html = h.renderPage("t", { data: DATA });
  assert.match(html, /data-frame="page:t"/);
  assert.deepStrictEqual(rowsIn(html), ["a", "b"]);
  assert.match(html, /<i>F<\/i>/);
  assert.match(h.renderPage("t", { data: { list: [] } }), /prázdno/);
});

test("a table action on the page saves that widget's page settings (synced key) and re-renders", () => {
  const storage = mem(), changed = [];
  const h = createHost({ registry: { t: T }, storage, onChange: (id) => changed.push(id) });
  assert.strictEqual(h.handle("page:t", "sort", "v"), true);
  assert.deepStrictEqual(rowsIn(h.renderPage("t", { data: DATA })), ["b", "c"]);
  assert.deepStrictEqual(JSON.parse(storage.m.get(PANELS_KEY)).page.t.sort, { key: "v", dir: "desc" });
  assert.deepStrictEqual(changed, ["page:t"]);
});

test("a widget that throws while building shows the error in its frame, the page survives", () => {
  const bad = { ...T, build: () => { throw new Error("kaboom"); } };
  const html = createHost({ registry: { t: bad }, storage: mem() }).renderPage("t", { data: DATA });
  assert.match(html, /data-frame="page:t"/);
  assert.match(html, /kaboom/);
});

test("loadData: a widget's needs go through the store; a need named farm gets the game farm", async () => {
  const W = { ...T, needs: (farm) => ({ farm: { res: "farm", farm }, extra: { res: "x", farm } }) };
  const asked = [];
  const store = { get: async (q) => { asked.push(q); return q.res === "farm" ? { status: "ok", asOf: 5, data: { farm: { inventory: { a: 1 } } } } : { status: "error", asOf: null, error: "e", data: null }; } };
  const h = createHost({ registry: { t: W }, storage: mem() });
  const { data, entries } = await h.loadData("t", 77, store);
  assert.deepStrictEqual(asked, [{ res: "farm", farm: 77 }, { res: "x", farm: 77 }]);
  assert.deepStrictEqual(data, { farm: { inventory: { a: 1 } }, extra: null });
  assert.strictEqual(entries.length, 2);
  assert.deepStrictEqual(await h.loadData("gone", 77, store), { data: {}, entries: [] });
});

test("freshOf: the worst of a widget's entries decides the badge", () => {
  const h = createHost({ registry: { t: T }, storage: mem() });
  const now = 10 * 60_000;
  assert.strictEqual(h.freshOf([{ status: "ok", asOf: now - 60_000 }, { status: "ok", asOf: now - 4 * 60_000 }], now).text, "4 min ago");
  assert.strictEqual(h.freshOf([{ status: "ok", asOf: now }, { status: "error", stale: false, error: "x" }], now).level, "error");
  assert.strictEqual(h.freshOf([], now).level, "loading");
});

test("peekData: renders from what the store already has; pending only while a required need is missing", () => {
  const W = { ...T, needs: (farm) => ({ farm: { res: "farm", farm }, slow: { res: "slow", farm } }), optional: ["slow"] };
  const have = new Map();
  const store = { peek: (q) => have.get(q.res) || null };
  const h = createHost({ registry: { t: W }, storage: mem() });
  assert.strictEqual(h.peekData("t", 1, store).pending, true);
  have.set("farm", { status: "ok", asOf: 1, data: { farm: { x: 1 } } });
  const p = h.peekData("t", 1, store);
  assert.strictEqual(p.pending, false);
  assert.deepStrictEqual(p.data, { farm: { x: 1 }, slow: null });
  assert.strictEqual(p.entries.length, 1);
  assert.deepStrictEqual(h.needsOf("t", 1), [{ res: "farm", farm: 1 }, { res: "slow", farm: 1 }]);
  assert.deepStrictEqual(h.needsOf("gone", 1), []);
});

test("a widget's summary (tiles, a big bar) renders above its table, also when every row is hidden", () => {
  const S = { ...T, build: ({ list }) => ({ rows: list || [], footer: "", empty: "none", summary: "<p class=s>SUM</p>" }) };
  const h = createHost({ registry: { s: S }, storage: mem() });
  const html = h.renderPage("s", { data: DATA });
  assert.ok(html.indexOf("<p class=s>SUM</p>") < html.indexOf("<table"));
  assert.match(h.renderPage("s", { data: { list: [] } }), /<p class=s>SUM<\/p><div class="w-empty-msg">none/);
});

test("the boards saved by the old version stay in the document untouched, and their hidden settings never apply", () => {
  const storage = mem(), boards = [{ id: "main", name: "M", cols: 6, items: [{ i: "a", type: "t", w: 6, settings: { look: "x" } }] }];
  storage.setItem(PANELS_KEY, JSON.stringify({ schema: 1, last: "main", boards, page: { t: { columns: ["n"], title: "Mine", summary: "off", rows: { mode: "picked", picked: ["a"] } } } }));
  const h = createHost({ registry: { t: T }, storage });
  const html = h.renderPage("t", { data: DATA });
  assert.match(html, /class="w-title">Test</);
  assert.deepStrictEqual(rowsIn(html), ["a", "b"], "the panel's own rows, not the picked one");
  assert.match(html, /data-sort="v"/, "no column stays hidden");
  h.handle("page:t", "sort", "v");
  const saved = JSON.parse(storage.m.get(PANELS_KEY));
  assert.deepStrictEqual([saved.boards, saved.last], [boards, "main"]);
});

test("a malformed settings document reads as empty", () => {
  for (const bad of [null, "", "{", "[]", '{"schema":2}', '{"schema":1,"page":[]}']) assert.deepStrictEqual(parsePanels(bad).page, {}, String(bad));
  assert.deepStrictEqual(parsePanels('{"schema":1,"page":{"t":{"sort":{"key":"v","dir":"up"},"filters":{"a":"b"},"opts":{"x":{}}}}}').page.t, { opts: {}, filters: {} });
});

test("refresh: the frame offers it and the host hands it to the page with the panel's type and options", () => {
  const got = [];
  const h = createHost({ registry: { t: T }, storage: mem(), onRefresh: (...a) => got.push(a) });
  assert.match(h.renderPage("t", { data: DATA }), /data-action="refresh"/);
  assert.strictEqual(h.handle("page:t", "refresh", ""), true);
  assert.deepStrictEqual(got, [["page:t", "t", {}]]);
});

test("unknown frames, types and actions are ignored, not thrown", () => {
  const h = createHost({ registry: { t: T }, storage: mem() });
  for (const [id, a] of [["page:nope", "sort"], ["b:main:x", "remove"], ["page:t", "fly"], ["garbage", "sort"]]) assert.strictEqual(h.handle(id, a, "v"), false);
});

test("reload picks up a document changed elsewhere (prefs pull)", () => {
  const storage = mem(), h = createHost({ registry: { t: T }, storage });
  createHost({ registry: { t: T }, storage }).handle("page:t", "sort", "v");
  assert.deepStrictEqual(rowsIn(h.renderPage("t", { data: DATA })), ["a", "b"]);
  h.reload();
  assert.deepStrictEqual(rowsIn(h.renderPage("t", { data: DATA })), ["b", "c"]);
});

test("a panel that throws offers a reset, so a bad saved setting is no dead end", () => {
  const bad = { ...T, build: () => { throw new Error("kaboom"); } };
  assert.match(createHost({ registry: { t: bad }, storage: mem() }).renderPage("t", { data: DATA }), /data-action="reset"/);
});

const O = { ...T, options: [{ key: "cat", label: "Kategorie", kind: "select", choices: [["a", "A"], ["b", "B"]] },
  { key: "top", label: "Top", kind: "number", min: 1, max: 9 }], defaults: { opts: { cat: "a" } },
  needs: (farm, o = {}) => ({ d: { res: "compute", farm, q: { cat: o.cat } } }),
  build: (d, ctx, opts) => ({ rows: [{ n: String(opts.cat) }], footer: "", empty: "" }) };

test("a page variant: its own frame and settings; an option the page fixes has no control", () => {
  const storage = mem(), h = createHost({ registry: { t: O }, storage });
  const html = h.renderPage("t", { data: {}, ctx: {}, variant: "b", force: { cat: "b" } });
  assert.match(html, /data-frame="page:t@b"/);
  assert.deepStrictEqual(rowsIn(html), ["b"]);
  assert.doesNotMatch(html, /data-action="opt:cat"/);
  assert.match(html, /data-action="opt:top"/);
  h.handle("page:t@b", "opt:top", "4");
  assert.deepStrictEqual(JSON.parse(storage.getItem(PANELS_KEY)).page["t@b"].opts, { cat: "a", top: 4 }, "the forced value is not saved");
  assert.deepStrictEqual(rowsIn(h.renderPage("t", { data: {}, ctx: {} })), ["a"]);
});

test("the data asked for follows the panel's options; a saved value of a dropped option is ignored", () => {
  const storage = mem();
  storage.setItem(PANELS_KEY, JSON.stringify({ schema: 1, page: { t: { opts: { gone: "x" } } } }));
  const h = createHost({ registry: { t: O }, storage });
  assert.deepStrictEqual(h.pageOpts("t"), { cat: "a" });
  h.handle("page:t", "opt:cat", "b");
  assert.strictEqual(h.needsOf("t", 7, h.pageOpts("t"))[0].q.cat, "b");
  assert.strictEqual(h.needsOf("t", 7, h.pageOpts("t", "", { cat: "a" }))[0].q.cat, "a");
});

test("🌸 behind an amount is drawn as the FLOWER token, a label, an attribute and an option keep it", () => {
  const f = (s) => flowerIcons(s, "[T]");
  assert.equal(f("<b>1.5</b> 🌸/day"), "<b>1.5</b> [T]/day");
  assert.equal(f("12k 🌸 · 5 sats/🌸"), "12k [T] · 5 sats/[T]");
  assert.equal(f("<td>5</td><td>🌸 Flowers</td>"), "<td>5</td><td>🌸 Flowers</td>");
  assert.equal(f('<i title="a > 5 🌸">x</i><option>5 🌸</option><p>5 🌸</p>'), '<i title="a > 5 🌸">x</i><option>5 🌸</option><p>5 [T]</p>');
  assert.equal(flowerIcons("5 🌸", ""), "5 🌸");
});
