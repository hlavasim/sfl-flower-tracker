// CHORES · weather items: the seven sold in the Weather Shop, whether each covers its next event, and
// when that event comes. The state per item is core weatherProtection (ctx.weatherRows); this module
// turns it into rows and words.
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const STATE = {
  ok: { mark: "✓ active", color: "var(--green)", tip: (p) => `Placed and ready for the next ${p}.` },
  partial: { mark: "✓/⚠ partly used", color: "#e8a060", tip: () => "Still covered, but some pieces are used up." },
  spent: { mark: "⚠ used up", color: "var(--red)", tip: (p) => `Placed, but used up by the last ${p} — make a new one at the Weather Shop.` },
  none: { mark: "✗ missing", color: "var(--red)", tip: (p) => `Not placed — the next ${p} finds you without it.` },
};
const missing = (s) => s === "none" || s === "spent";

export const weatherProtection = {
  type: "weather-protection",
  title: "🌦 Weather protection",
  page: "chores",
  needs: (farmId) => ({ farm: { res: "farm", farm: farmId } }),
  defaults: {},
  rowKey: (r) => r.name,
  rowLabel: (r) => r.name,
  rowClass: (r) => (missing(r.state) ? "w-st-miss" : ""),
  columns: [
    { key: "name", label: "item", fmt: (v, r) => `<span style="white-space:nowrap">${r.iconHtml || ""} ${esc(v)}</span>` },
    { key: "state", label: "status", filter: true, filterLabel: (v) => (STATE[v] || {}).mark || v,
      fmt: (v, r) => { const s = STATE[v] || STATE.none; return `<span style="color:${s.color}" title="${esc(s.tip(r.prevents))}">${s.mark}</span>`; } },
    { key: "prevents", label: "for", fmt: (v, r) => `<span title="${esc(r.what || "")}">${esc(v)}</span>` },
    { key: "nextEventAt", label: "next one", num: true, fmt: (v, r) => (v ? esc(r.nextText) : `<span class="v-dim">not forecast</span>`) },
  ],

  // ctx: { weatherRows(farm) → [{ name, state, prevents, what, nextEventAt, iconHtml? }] }
  build({ farm }, ctx = {}) {
    if (!farm) return { rows: [], footer: "", empty: "No farm data." };
    if (typeof ctx.weatherRows !== "function") return { rows: [], footer: "", empty: "The DASH weather state did not load." };
    const now = Date.now();
    const rows = ctx.weatherRows(farm).map((r) => ({ ...r, nextText: !r.nextEventAt ? "" : r.nextEventAt <= now ? "now" : ctx.countdown ? `in ${ctx.countdown(r.nextEventAt - now)}` : new Date(r.nextEventAt).toLocaleDateString() }));
    const gaps = rows.filter((r) => missing(r.state));
    const footer = gaps.length
      ? `<div style="color:var(--red)">${gaps.length}/${rows.length} uncovered — ${gaps.map((r) => esc(r.prevents)).join(", ")}</div>`
      : `<div style="color:var(--green)">All ${rows.length} active.</div>`;
    return { rows, footer, empty: "No weather items." };
  },
};
