import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { createHost } from "../../app/widget-host.mjs";

// Every registered panel, rendered with no data yet and with only the farm: it must show its frame
// (a message is fine), never "The panel failed".

const farm = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url))).farm;
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

for (const [type, w] of Object.entries(WIDGETS)) {
  test(`smoke: ${type} renders with no data and with only the farm`, () => {
    const h = createHost({ registry: WIDGETS, storage: mem() });
    for (const data of [{}, { farm }]) {
      const html = h.renderPage(type, { data, ctx: {} });
      assert.match(html, new RegExp(`data-frame="page:${type}"`));
      assert.doesNotMatch(html, /The panel failed/, `${type} with ${Object.keys(data).join(",") || "no data"}: ${(html.match(/The panel failed:[^<]*/) || [""])[0]}`);
    }
  });
}
