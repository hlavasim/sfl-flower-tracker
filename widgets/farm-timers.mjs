// 🌸 Farm: every countdown on the farm as the phone widget sees it — section=widget's `timers`
// (core/engine/farm-timers.mjs: the game's own readiness code on the server, with yields and FLOWER
// value). Its natural look (ui/glance-templates "timers-4") is the iPhone card: a ring of ready vs
// running, then the rows with their value and when (READY, or the countdown and the clock time).
import { ITEM_ICONS } from "../app/item-icons.mjs";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MIN = 60000, DAY = 86400000;
// Not on the card: animal love and petting (the phone widget keeps them off by default too).
const HIDDEN = new Set(["chickenLove", "cowLove", "sheepLove", "pigLove", "pet_caress"]);
// Resource nodes read as one line per resource ("Stone", not Stone Rock + Reinforced Stone Rock).
const RESOURCE = { tree: "Tree", stone: "Stone", iron: "Iron", gold: "Gold", crimstone: "Crimstone", sunstone: "Sunstone", oil: "Oil" };

export function byResource(rows) {
  const out = [], open = {};
  for (const r of [...rows].sort((a, b) => a.readyAt - b.readyAt)) {
    const label = RESOURCE[r.cat];
    if (!label) { out.push(r); continue; }
    const g = open[r.cat];
    if (g && r.readyAt - g.readyAt <= MIN) {
      g.count += r.count;
      for (const k of ["amount", "flower", "czk"]) if (r[k] != null) g[k] = +((g[k] || 0) + r[k]).toFixed(4);
      continue;
    }
    const row = { ...r, name: label };
    out.push(row); open[r.cat] = row;
  }
  return out;
}

// The rows the card lists, as the phone widget lists them: everything ready (the oldest first) —
// a day or more only the two newest of those, never a week — then the running ones, soonest first.
// Weather gaps (alerts) are rows too, ready now.
export function farmTimerRows(timers, now, { alerts = [] } = {}) {
  const gaps = (alerts || []).filter((a) => a.cat === "weather_protection")
    .map((a) => ({ cat: a.cat, name: a.name, icon: a.icon, readyAt: now, count: 1 }));
  const rows = byResource([...(timers || []).filter((t) => !HIDDEN.has(t.cat) && now - t.readyAt < 7 * DAY), ...gaps]);
  const old = rows.filter((r) => now - r.readyAt >= DAY).slice(-2);
  const ready = rows.filter((r) => r.readyAt <= now && (now - r.readyAt < DAY || old.includes(r)));
  const running = rows.filter((r) => r.readyAt > now);
  return { ready, running, list: [...ready, ...running] };
}

// The game's own picture for a row (app/item-icons.mjs): the resource for a node line, else what it
// makes, else its name (a weather gap without its ": renew"); none → the row's emoji.
const ICON_FOR = { tree: "Tree", stone: "Stone", iron: "Iron", gold: "Gold", crimstone: "Crimstone", sunstone: "Sunstone", oil: "Oil",
  salt_farm: "Salt", beehive: "Honey", floating_island: "Love Charm", crab_trap: "Crab Pot", land_expansion: "Basic Land", pet_feed: "Pet Cookie" };
export function gameIcon(r) {
  for (const n of [ICON_FOR[r.cat], r.product, r.name, String(r.name || "").split(":")[0], String(r.name || "").replace(/^Myco Bin /, "")])
    if (n && ITEM_ICONS[n]) return ITEM_ICONS[n];
  return null;
}

const flower = (v) => (v == null ? "" : `${v.toFixed(2)} 🌸`);

export const farmTimers = {
  type: "farm-timers",
  title: "🌸 Farm",
  page: "chores",
  look: "timers-4",
  needs: (farmId) => ({ w: { res: "compute", farm: farmId, section: "widget" } }),
  defaults: { sort: { key: "when", dir: "asc" } },
  rowKey: (r) => `${r.cat}|${r.name}|${r.readyAt}`,
  rowLabel: (r) => r.name,
  rowClass: (r) => (r.ready ? "w-st-ready" : ""),
  columns: [
    { key: "when", label: "when", get: (r) => r.readyAt,
      fmt: (v, r) => (r.ready ? `<span class="v-pill v-ok">READY</span>` : `<span class="v-pill v-run growing-bed-time" data-ready="${r.readyAt}">${esc(r.countdown)}</span>`) },
    { key: "name", label: "what", fmt: (v, r) => `<span style="white-space:nowrap">${r.icon} ${esc(v)}</span>${r.note && r.note.length > 2 ? `<div class="dash-detail">${esc(r.note)}</div>` : ""}` },
    { key: "count", label: "×", align: "right" },
    { key: "amount", label: "yield", align: "right", fmt: (v) => (v == null ? "" : v >= 100 ? Math.round(v) : (+v).toFixed(1)) },
    { key: "flower", label: "FLOWER", align: "right", fmt: (v) => flower(v) },
    { key: "cat", label: "type", extra: true, filter: true },
  ],

  // data: { w: section=widget }; ctx: { countdown(ms) → text, now? }
  build({ w } = {}, ctx = {}) {
    if (!w || !Array.isArray(w.timers)) return { rows: [], footer: "", empty: (w && w.error) || "No timers yet." };
    const now = ctx.now || Date.now();
    const { ready, running } = farmTimerRows(w.timers, now, { alerts: w.alerts });
    const rows = [...ready, ...running].map((r) => ({ ...r, ready: r.readyAt <= now,
      countdown: r.readyAt > now && typeof ctx.countdown === "function" ? ctx.countdown(r.readyAt - now) : "" }));
    return { rows, footer: `<div style="color:var(--text-dim)">${ready.length} ready · ${running.length} running</div>`, empty: "Nothing running." };
  },

  glanceModel({ w } = {}, ctx = {}) {
    if (!w || !Array.isArray(w.timers)) return { empty: (w && w.error) || "No timers yet." };
    const now = ctx.now || Date.now();
    const { ready, running, list } = farmTimerRows(w.timers, now, { alerts: w.alerts });
    const all = ready.length + running.length;
    const waiting = ready.reduce((t, r) => t + (r.flower > 0 ? r.flower : 0), 0);
    return {
      head: { value: ready.length, cap: `ready · ${running.length} running`, ring: all ? (100 * ready.length) / all : 0, tone: ready.length ? "ok" : "" },
      // the card's own rows (template timers-*); `items` feeds the catalogue's other looks
      timers: list.map((r) => ({ icon: r.icon, img: gameIcon(r), name: r.name, count: r.count, flower: r.flower, at: r.readyAt })),
      summary: { ready: ready.length, running: running.length, waiting },
      items: list.map((r) => ({ icon: gameIcon(r) ? `<img class="gx-tm-img" src="${esc(gameIcon(r))}" alt="">` : `<span class="gx-emoji">${r.icon}</span>`, name: r.count > 1 ? `${r.name} ×${r.count}` : r.name, at: r.readyAt })),
    };
  },
};
