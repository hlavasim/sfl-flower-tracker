import { test } from "node:test";
import assert from "node:assert";
import { visibleColumns, applyRows, renderTable, controlsHtml, applyTableAction } from "../../ui/table.mjs";

// One table for every widget: the widget declares columns, the owner's settings choose what shows.

const COLS = [
  { key: "name", label: "Ryba" },
  { key: "qty", label: "Kusů", fmt: (v) => `${v} ks` },
  { key: "xp", label: "XP", get: (r) => (r.xpEach == null ? null : r.xpEach * r.qty) },
  { key: "note", label: "Pozn.", extra: true },
];
const ROWS = [
  { name: "Tuna", qty: 9, xpEach: 10, note: "a" },
  { name: "Cod", qty: 100, xpEach: 1, note: "b" },
  { name: "Eel", qty: 10, xpEach: null, note: "<b>c</b>" },
];
const key = (r) => r.name;
const names = (rows) => rows.map((r) => r.name);

test("default columns: every non-extra column in definition order", () => {
  assert.deepStrictEqual(visibleColumns(COLS, {}).map((c) => c.key), ["name", "qty", "xp"]);
});

test("sort uses the raw value, not the formatted text; nulls last in both directions", () => {
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, { sort: { key: "qty", dir: "desc" } }).rows), ["Cod", "Eel", "Tuna"]);
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, { sort: { key: "qty", dir: "asc" } }).rows), ["Tuna", "Eel", "Cod"]);
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, { sort: { key: "xp", dir: "asc" } }).rows), ["Tuna", "Cod", "Eel"]);
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, { sort: { key: "xp", dir: "desc" } }).rows), ["Cod", "Tuna", "Eel"]);
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, { sort: { key: "name", dir: "asc" } }).rows), ["Cod", "Eel", "Tuna"]);
});

test("no sort setting keeps the widget's own order", () => {
  assert.deepStrictEqual(names(applyRows(COLS, ROWS, {}).rows), ["Tuna", "Cod", "Eel"]);
});

test("top N applies after the sort", () => {
  const r = applyRows(COLS, ROWS, { sort: { key: "qty", dir: "desc" }, rows: { mode: "top", top: 2 } });
  assert.deepStrictEqual(names(r.rows), ["Cod", "Eel"]);
});

test("render: top N says how many rows it left out", () => {
  assert.match(renderTable(COLS, ROWS, { rows: { mode: "top", top: 2 } }, { rowKey: key }), />show 1 more</);
  assert.doesNotMatch(renderTable(COLS, ROWS, { rows: { mode: "top", top: 3 } }, { rowKey: key }), /more</);
  assert.doesNotMatch(renderTable(COLS, ROWS, {}, { rowKey: key }), /more</);
});

test("render: a header tooltip, a trusted header label, and a widget's row classes", () => {
  const cols = [{ key: "name", label: "Ryba", title: "jméno <ryby>" }, { key: "qty", label: "Q", labelHtml: "<img alt=f>" }];
  const html = renderTable(cols, ROWS, {}, { rowKey: key, rowClass: (r) => (r.name === "Cod" ? "w-row-hl" : "") });
  assert.match(html, /<th[^>]*title="jméno &lt;ryby&gt;"[^>]*>Ryba/);
  assert.match(html, /<th[^>]*><img alt=f><\/th>/);
  assert.match(html, /<tr data-row="Cod" class="w-row-hl">/);
  assert.match(html, /<tr data-row="Tuna">/);
});

test("render: a cumulative column sums in the order shown, also when sorted by another column", () => {
  const cols = [{ key: "name", label: "N" }, { key: "qty", label: "Q" }, { key: "run", label: "Σ", get: (r) => r.qty, cumulative: true, fmt: (v) => `[${v}]` }];
  const plain = renderTable(cols, ROWS, {}, { rowKey: key });
  assert.deepStrictEqual([...plain.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]), [9, 109, 119]);
  const sorted = renderTable(cols, ROWS, { sort: { key: "qty", dir: "asc" } }, { rowKey: key });
  assert.deepStrictEqual([...sorted.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]), [9, 19, 119]);
});

test("filters: a column marked filter hides the values switched off; the controls get its menu only then", () => {
  const cols = [{ key: "name", label: "N", filter: true }, { key: "qty", label: "Q" }];
  let s = applyTableAction(cols, {}, "filter", "name|Cod");
  assert.deepStrictEqual(s.filters, { name: ["Cod"] });
  assert.deepStrictEqual(applyRows(cols, ROWS, s).rows.map(key), ["Tuna", "Eel"]);
  s = applyTableAction(cols, s, "filter", "name|Cod");
  assert.deepStrictEqual(s.filters, { name: [] });
  assert.strictEqual(applyRows(cols, ROWS, s).rows.length, 3);
  assert.deepStrictEqual(applyTableAction(cols, {}, "filter", "qty|9").filters, undefined);
  const menu = controlsHtml(cols, ROWS, { filters: { name: ["Eel"] } });
  assert.match(menu, /<summary>N \(2 of 3\)<\/summary>/);
  assert.match(menu, /data-action="filter" data-value="name\|Tuna" checked/);
  assert.match(menu, /data-action="filter" data-value="name\|Eel"(?! checked)/);
  assert.doesNotMatch(controlsHtml(COLS, ROWS, {}), /data-action="filter"/);
});

test("top N keeps a row the widget marks (keepRow) visible below a '…' line", () => {
  const html = renderTable(COLS, ROWS, { rows: { mode: "top", top: 1 } }, { rowKey: key, keepRow: (r) => r.name === "Eel" });
  assert.deepStrictEqual([...html.matchAll(/data-row="([^"]+)"/g)].map((m) => m[1]), ["Tuna", "Eel"]);
  assert.match(html, /class="w-gap"/);
  assert.match(html, /show 1 more/);
  const inside = renderTable(COLS, ROWS, { rows: { mode: "top", top: 3 } }, { rowKey: key, keepRow: (r) => r.name === "Eel" });
  assert.doesNotMatch(inside, /w-gap/);
});

test("render: an empty result says so", () => {
  assert.match(renderTable(COLS, [], {}, { rowKey: key, empty: "Nic." }), /Nic\./);
});


test("extra columns show with “more columns”, which is offered only when there are some", () => {
  assert.deepStrictEqual(visibleColumns(COLS, { more: true }).map((c) => c.key), ["name", "qty", "xp", "note"]);
  assert.match(controlsHtml(COLS, ROWS, {}), /data-action="more"[^>]*>more columns</);
  assert.doesNotMatch(controlsHtml(COLS.slice(0, 3), ROWS, {}), /data-action="more"/);
  assert.match(renderTable(COLS, ROWS, { more: true }, { rowKey: key }), /&lt;b&gt;c&lt;\/b&gt;/, "a plain cell is escaped");
});

test("one click shows every row, the next one the first N again", () => {
  const top = { rows: { mode: "top", top: 1 } }, all = applyTableAction(COLS, top, "all", "");
  assert.strictEqual(applyRows(COLS, ROWS, all).rows.length, 3);
  assert.match(renderTable(COLS, ROWS, all, { rowKey: key }), /show the first 1</);
  assert.strictEqual(applyRows(COLS, ROWS, applyTableAction(COLS, all, "all", "")).rows.length, 1);
});

test("actions: sort cycles down, up, off; reset clears; the given settings are never changed", () => {
  const s0 = Object.freeze({ rows: Object.freeze({ mode: "top", top: 2 }) });
  const s1 = applyTableAction(COLS, s0, "sort", "qty"), s2 = applyTableAction(COLS, s1, "sort", "qty"), s3 = applyTableAction(COLS, s2, "sort", "qty");
  assert.deepStrictEqual([s1.sort, s2.sort, s3.sort], [{ key: "qty", dir: "desc" }, { key: "qty", dir: "asc" }, undefined]);
  assert.deepStrictEqual(applyTableAction(COLS, s1, "reset", ""), {});
  assert.deepStrictEqual(s0, { rows: { mode: "top", top: 2 } });
});
