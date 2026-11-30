// YAKKAMON: is selling a crafted item worth it? No farm needed. The page hands in through ctx:
//   { settings: { gemPack, coinPack, prices: { item: FLOWER } }, flowerUsd, flower: FLOWER icon HTML }
// The price lists and the recipes are core/yakkamon.mjs.
import { YK_MARKET_FEE, YK_MARKET_SEEN, ykCoinPrice, ykSellRows } from "../core/yakkamon.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v, d = 3) => (v == null ? "—" : (+v).toLocaleString("en-US", { maximumFractionDigits: d }));
const note = (html, tone = "") => `<p class="v-yakkamon-note${tone ? ` v-yakkamon-${tone}` : ""}">${html}</p>`;
const VERDICT = {
  craft: ["v-yakkamon-ok", "✅ sell — pays even with bought coins"],
  spare: ["v-yakkamon-warn", "only spare coins · need it? buy on the market"],
  "no-price": ["v-yakkamon-dim", "type the market price"],
};

export const ykSell = {
  type: "yk-sell",
  title: "💱 Sell or not?",
  page: "yakkamon",
  needs: () => ({}),
  defaults: {},
  rowKey: (r) => r.item,
  rowLabel: (r) => r.item,
  rowClass: (r) => (r.verdict === "craft" ? "w-st-ready" : ""),
  columns: [
    { key: "item", label: "item", fmt: (v, r) => `<b>${esc(v)}</b><br><span class="v-dim">${r.coins} coins + ${Object.entries(r.inputs).map(([k, n]) => `${n} ${esc(k)}`).join(" + ")}</span>` },
    { key: "market", label: "market", align: "right", fmt: (v, r) => `${num(v)}${r.F}${r.marketGems != null ? `<br><span class="v-dim">≈ ${num(r.marketGems, 1)} gems</span>` : ""}` },
    { key: "net", label: "you get (−10%)", align: "right", fmt: (v, r) => `<b>${num(v)}</b>${r.F}` },
    { key: "perCoin", label: "market pays / coin", align: "right", fmt: (v, r) => `${num(v, 4)}${r.F}` },
    { key: "coinCost", label: "bought coins cost", align: "right", fmt: (v, r) => `${num(v)}${r.F}<br><span class="v-dim">= ${num(r.coinGems, 1)} gems</span>` },
    { key: "verdict", label: "verdict", fmt: (v) => `<span class="${VERDICT[v][0]}">${VERDICT[v][1]}</span>` },
  ],

  build(_, ctx = {}) {
    const s = ctx.settings || {}, F = ` ${ctx.flower || "FLOWER"}`;
    const c = ykCoinPrice(s.gemPack ?? 1, s.coinPack ?? 1, ctx.flowerUsd || 0);
    const gemsPerFlower = ctx.flowerUsd > 0 ? ctx.flowerUsd / c.usdPerGem : null;
    const rows = ykSellRows(s.prices || YK_MARKET_SEEN, c.flower).map((r) => ({ ...r, F,
      marketGems: r.market != null && gemsPerFlower != null ? r.market * gemsPerFlower : null, coinGems: r.coins * c.gemsPerCoin }));
    const summary = note(`<b>1 coin</b> bought = <b>${(c.usd * 100).toFixed(2)} ¢</b>${c.flower != null ? ` = <b>${num(c.flower, 4)}${F}</b>` : ""}` +
      ` <span class="v-dim">(${c.gp.gems.toLocaleString("en-US")} gems for $${c.gp.usd} → ${c.cp.coins.toLocaleString("en-US")} coins for ${c.cp.gems.toLocaleString("en-US")} gems${ctx.flowerUsd ? ` · FLOWER $${num(ctx.flowerUsd, 4)}` : ""})</span>`);
    const best = rows.filter((r) => r.perCoin != null).sort((a, b) => b.perCoin - a.perCoin)[0];
    const footer = note(`Gathered resources (wood, stone, clay, water) count as free. The market keeps ${YK_MARKET_FEE * 100}% of a sale.` +
      (best ? ` The market pays at most <b>${num(best.perCoin, 4)}${F}</b> per coin (${esc(best.item)}).` : ""), "dim") +
      note(`<b>How to read it:</b> if “bought coins cost” is above “you get”, never buy coins to craft for sale — and when you need the item yourself, buying it on the market is cheaper than buying the coins. Sell crafted items only from coins you earned and will not need: coins you have to buy back later cost more than the sale brought.`, "dim");
    return { rows, summary, footer, empty: "" };
  },
};
