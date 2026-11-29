// 🧌 Cave merchant: the Goblin Cave Merchant's offers this visit (cave.merchantVisit, rolled by the
// server, types/caveMerchant.ts) — what each trade brings in FLOWER (section=prices' marketValue:
// p2p, else what the item costs to make) and how many of them the stock pays for. Mud and Wild
// Mushroom have no market: they count as spare cave output (0), so the trade is all gain.
// The stock of one item goes to the offers best per unit first.
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fl = (v) => (v == null ? "" : `${(+v).toFixed(2)} 🌸`);

// The open visit's offers for this tier, priced and shared out over the stock.
function offers(farm, prices, now) {
  const cave = farm && farm.cave, visit = cave && cave.merchantVisit;
  if (!visit || !Array.isArray(visit.offers)) return { open: false };
  if (!(now >= visit.opensAt && now < visit.closesAt)) return { open: false, visit };
  const mv = (prices && prices.marketValue) || {};
  const bought = ((cave.merchant && cave.merchant.purchases) || {})[String(visit.index)] || {};
  const tier = Number(cave.tier) || 0;
  const rows = visit.offers.filter((o) => o.slot <= tier).map((o) => {
    const left = Math.max(0, o.limit - (bought[o.slot] || 0));
    const value = o.reward.amount * (mv[o.reward.item] || 0), costValue = o.cost.amount * (mv[o.cost.item] || 0);
    return { slot: o.slot, cost: o.cost.item, costAmount: o.cost.amount, reward: o.reward.item, rewardAmount: o.reward.amount,
      limit: o.limit, left, value, costValue, net: value - costValue, perCost: (value - costValue) / o.cost.amount, can: 0 };
  }).filter((r) => r.left > 0);
  const stock = {};
  for (const r of [...rows].sort((a, b) => b.perCost - a.perCost)) {
    if (!(r.cost in stock)) stock[r.cost] = Number((farm.inventory || {})[r.cost]) || 0;
    r.can = r.net > 0 ? Math.min(r.left, Math.floor(stock[r.cost] / r.costAmount)) : 0;
    stock[r.cost] -= r.can * r.costAmount;
  }
  rows.sort((a, b) => b.net - a.net);
  return { open: true, visit, rows, locked: visit.offers.filter((o) => o.slot > tier).length, tier,
    total: rows.reduce((t, r) => t + r.can * r.net, 0) };
}
const away = (o, ctx, now) => (o.visit && o.visit.nextOpensAt > now && typeof ctx.countdown === "function"
  ? `The merchant is away — back in ${ctx.countdown(o.visit.nextOpensAt - now)}.` : "The merchant is away.");
const ico = (ctx, n) => (typeof ctx.icon === "function" ? ctx.icon(n) || "" : "");

export const caveMerchant = {
  type: "cave-merchant",
  title: "🧌 Cave merchant",
  page: "chores",
  look: "number-list-2",
  needs: (farmId) => ({ farm: { res: "farm", farm: farmId }, prices: { res: "compute", farm: farmId, section: "prices" } }),
  defaults: { sort: { key: "net", dir: "desc" } },
  rowKey: (r) => String(r.slot),
  rowLabel: (r) => `${r.costAmount} ${r.cost} → ${r.rewardAmount} ${r.reward}`,
  rowClass: (r) => (r.can > 0 ? "w-st-ready" : ""),
  columns: [
    { key: "reward", label: "trade", fmt: (v, r) => `<span style="white-space:nowrap">${r.iconCost}${r.costAmount} ${esc(r.cost)} → ${r.iconReward}${r.rewardAmount} ${esc(v)}</span>` },
    { key: "left", label: "left", align: "right", fmt: (v, r) => `${v}/${r.limit}` },
    { key: "can", label: "you can", align: "right", fmt: (v) => (v > 0 ? `<b>${v}×</b>` : `<span style="color:var(--text-dim)">0</span>`) },
    { key: "value", label: "gets", align: "right", fmt: (v) => fl(v) },
    { key: "costValue", label: "gives", align: "right", fmt: (v) => (v > 0 ? fl(v) : `<span style="color:var(--text-dim)" title="no market price: spare cave output">—</span>`) },
    { key: "net", label: "net / trade", align: "right", fmt: (v) => fl(v) },
    { key: "perCost", label: "per 1 given", align: "right", extra: true, fmt: (v) => (+v).toFixed(4) },
  ],

  // data: { farm, prices: section=prices }; ctx: { countdown(ms) → text, icon?(name), now? }
  build({ farm, prices } = {}, ctx = {}) {
    if (!farm) return { rows: [], footer: "", empty: "No farm data." };
    const now = ctx.now || Date.now();
    const o = offers(farm, prices, now);
    if (!o.open) return { rows: [], footer: "", empty: away(o, ctx, now) };
    const rows = o.rows.map((r) => ({ ...r, iconCost: ico(ctx, r.cost), iconReward: ico(ctx, r.reward) }));
    const leaves = typeof ctx.countdown === "function" ? `leaves in ${ctx.countdown(o.visit.closesAt - now)}` : "";
    const footer = `<div style="color:var(--text-dim)">${[leaves, `doable now ${fl(o.total)}`, o.locked ? `${o.locked} more offers at cave tier ${o.tier + 1}` : ""]
      .filter(Boolean).join(" · ")}<br>Mud and Wild Mushroom have no market — counted as spare cave output (0). Food is valued at what it costs to cook.</div>`;
    return { rows, footer, empty: "Everything is sold out this visit." };
  },

  glanceModel({ farm, prices } = {}, ctx = {}) {
    if (!farm) return { empty: "No farm data." };
    const now = ctx.now || Date.now();
    const o = offers(farm, prices, now);
    if (!o.open) return { empty: away(o, ctx, now) };
    if (!o.rows.length) return { empty: "Everything is sold out this visit." };
    return {
      head: { value: o.total.toFixed(2), unit: " 🌸", tone: o.total > 0 ? "ok" : "",
        cap: `doable now · leaves in ${typeof ctx.countdown === "function" ? ctx.countdown(o.visit.closesAt - now) : "?"}` },
      items: o.rows.map((r) => ({ icon: ico(ctx, r.reward), name: `${r.rewardAmount} ${r.reward}`, sub: `for ${r.costAmount} ${r.cost}`,
        value: r.can > 0 ? `${r.can}× · +${fl(r.can * r.net)}` : `${r.left} left` })),
      foot: `${o.rows.filter((r) => r.can > 0).length} of ${o.rows.length} offers doable`,
    };
  },
};
