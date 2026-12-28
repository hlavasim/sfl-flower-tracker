import { test } from "node:test";
import assert from "node:assert";
import { renderFrame, freshness, bindFrames } from "../../ui/frame.mjs";

// The panel frame: title, freshness, ↻, the panel's controls and its body.

test("freshness reads the store entry: loading, ok with age, stale, error", () => {
  const now = 10 * 60_000;
  assert.deepStrictEqual(freshness(null, now), { text: "loading…", level: "loading" });
  assert.deepStrictEqual(freshness({ status: "ok", asOf: now - 30_000 }, now), { text: "now", level: "ok" });
  assert.deepStrictEqual(freshness({ status: "ok", asOf: now - 5 * 60_000 }, now), { text: "5 min ago", level: "ok" });
  // a failed refresh says what went wrong in plain words; the raw error is the tooltip
  assert.deepStrictEqual(freshness({ status: "error", stale: true, asOf: now - 3 * 60_000, error: "/api/proxy 429" }, now),
    { text: "older data · 3 min ago · rate-limited", level: "stale", title: "Showing the last good data (3 min ago); the refresh failed: /api/proxy 429" });
  assert.deepStrictEqual(freshness({ status: "error", stale: false, error: "/api/compute 502" }, now),
    { text: "failed · server error", level: "error", title: "Could not load: /api/compute 502 — press ↻ to try again" });
  assert.strictEqual(freshness({ status: "error", error: "Failed to fetch" }, now).text, "failed · offline?");
  assert.strictEqual(freshness({ status: "error", error: "/api/x 401" }, now).text, "failed · not allowed");
  assert.strictEqual(freshness({ status: "error", error: "boom" }, now).text, "failed · boom");
  // the badge's tooltip is the full story
  assert.match(renderFrame({ id: "x", title: "X", body: "", fresh: freshness({ status: "error", error: "/api/proxy 429" }, now) }),
    /title="Could not load: \/api\/proxy 429 — press ↻ to try again">failed · rate-limited</);
});

test("a panel: title (escaped), badge, ↻, its controls above its body; no cog, pin or board controls", () => {
  const html = renderFrame({ id: "page:x", title: "Do sudu <teď>", body: "<p>B</p>", controls: "<i>C</i>", fresh: { text: "teď", level: "ok" } });
  assert.match(html, /data-frame="page:x"/);
  assert.match(html, /Do sudu &lt;teď&gt;/);
  assert.match(html, /w-fresh-ok[^>]*>teď/);
  assert.deepStrictEqual([...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]), ["refresh"]);
  assert.match(html, /<div class="w-ctl"><i>C<\/i><\/div><div class="w-body"><p>B<\/p>/);
  assert.doesNotMatch(renderFrame({ id: "x", title: "X", body: "" }), /w-ctl/, "nothing to control: no empty line");
});

// A minimal stand-in for the DOM the delegation touches: closest() and dataset.
function el(attrs, parent) {
  return {
    parent, attrs, dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()), v])),
    type: attrs.type, value: attrs.value, checked: attrs.checked,
    closest(sel) {
      const want = sel.match(/^\[(.+)\]$/)[1];
      for (let n = this; n; n = n.parent) if (want in n.attrs) return n;
      return null;
    },
  };
}

test("delegated events: an action inside a frame reaches the handler with frame id, action, value", () => {
  const listeners = {};
  const root = { addEventListener: (t, fn) => { listeners[t] = fn; }, removeEventListener: (t) => { delete listeners[t]; } };
  const got = [];
  const off = bindFrames(root, (frame, action, value) => got.push([frame, action, value]));
  const frame = el({ "data-frame": "w1" });
  listeners.click({ target: el({ "data-action": "remove", "data-value": "" }, frame) });
  listeners.click({ target: el({ "data-action": "sort", "data-value": "qty" }, el({}, frame)) });
  listeners.change({ target: el({ "data-action": "rows-top", type: "number", value: "7" }, frame) });
  listeners.change({ target: el({ "data-action": "opt:size", type: "range", value: "120" }, frame) });
  listeners.click({ target: el({ "data-action": "rows-top", type: "number", value: "7" }, frame) });
  listeners.click({ target: el({ "data-action": "x" }, null) });
  assert.deepStrictEqual(got, [["w1", "remove", ""], ["w1", "sort", "qty"], ["w1", "rows-top", "7"], ["w1", "opt:size", "120"]]);
  off();
  assert.deepStrictEqual(Object.keys(listeners), []);
});

test("live settings: typing a number or dragging a slider applies after a short pause, without leaving the field", async () => {
  const listeners = {};
  const frame = el({ "data-frame": "w1" });
  let focused = null;
  const fresh = { focus() { focused = "new"; }, setSelectionRange() {} };
  const root = { addEventListener: (t, fn) => { listeners[t] = fn; }, removeEventListener() {},
    querySelector: (sel) => (sel === '[data-frame="w1"] [data-action="opt:size"]' || sel === '[data-frame="w1"] [data-action="opt:n"]' ? fresh : null) };
  const got = [];
  bindFrames(root, (f, action, value) => got.push([f, action, value]));
  const range = el({ "data-action": "opt:size", type: "range", value: "110" }, frame);
  listeners.input({ target: range });
  range.value = "120"; listeners.input({ target: range });
  const num = el({ "data-action": "opt:n", type: "number", value: "3" }, frame);
  listeners.input({ target: num });
  // a checkbox acts on click, not on input
  listeners.input({ target: el({ "data-action": "opt:hideDone", type: "checkbox" }, frame) });
  assert.deepStrictEqual(got, [], "nothing until the pause");
  await new Promise((r) => setTimeout(r, 450));
  assert.deepStrictEqual(got, [["w1", "opt:size", "120"], ["w1", "opt:n", "3"]], "the last value of each field, once");
  assert.strictEqual(focused, "new", "the re-rendered field gets the focus back");
  // the change that follows (blur) with the same value is not applied twice
  listeners.change({ target: num });
  assert.strictEqual(got.length, 2);
});

