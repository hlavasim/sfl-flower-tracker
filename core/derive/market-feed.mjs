/*
 * The game's marketplace feed → what the valuations read: the resource price map (p2p), the NFT rows
 * with their boost texts, and the FLOWER / gem / coin rates. One source for compute (through
 * /api/marketplace-orderbook?feed=…) and for the Azure price and NFT collectors.
 *
 * items: [{ c: collection, id, f: floor, ls: latest sale }], names: { collectibles: {id: name}, wearables: … }
 */
import { MARKET_RESOURCES, NOT_NFTS, BOOST_TEXTS, GEM_PACKS_USD, COIN_PACKS_SFL } from "../data/market-items.mjs";

// The game writes "Heart leaf"; every table here has "Heart Leaf".
const PRICE_NAME = { "Heart leaf": "Heart Leaf" };

/** { name: FLOWER } — the floor, or the last sale while nothing is listed. */
export function marketPrices(items, names) {
  const wanted = new Set(MARKET_RESOURCES), out = {};
  for (const it of items) {
    const name = it.c === "collectibles" ? names.collectibles[it.id] : null;
    const price = +it.f || +it.ls || 0;
    if (wanted.has(name) && price > 0) out[PRICE_NAME[name] || name] = price;
  }
  return out;
}

/** { collectibles, wearables }: every NFT traded, and every boost item even with no market (floor 0). */
export function marketNfts(items, names) {
  const goods = new Set(NOT_NFTS), resources = new Set(MARKET_RESOURCES), out = {};
  for (const c of ["collectibles", "wearables"]) {
    const rows = new Map(Object.keys(BOOST_TEXTS[c]).map((id) => [+id, {}]));
    for (const it of items) if (it.c === c && !(c === "collectibles" && (goods.has(+it.id) || resources.has(names[c][it.id])))) rows.set(+it.id, it);
    out[c] = [...rows].filter(([id]) => names[c][id]).map(([id, it]) => {
      const boost = BOOST_TEXTS[c][id] || "";
      return { id, name: names[c][id], collection: c, floor: +it.f || 0, lastSalePrice: +it.ls || 0, have_boost: boost ? 1 : 0, boost_text: boost };
    });
  }
  return out;
}

/** The FLOWER's USD price and the game shop's packs at it. */
export function marketExchange(flowerUsd) {
  const usd = +flowerUsd || 0;
  return { sfl: { usd },
    gems: usd > 0 ? Object.fromEntries(Object.entries(GEM_PACKS_USD).map(([gem, p]) => [gem, { gem: +gem, usd: p, sfl: p / usd }])) : {},
    coins: Object.fromEntries(Object.entries(COIN_PACKS_SFL).map(([coin, sfl]) => [coin, { coin: +coin, sfl }])) };
}

/** The feed's items ({ "collectibles-601": {floor, latestSale…} }) as the list the functions above take. */
export function feedItems(reportItems, parseKey) {
  return Object.entries(reportItems || {}).flatMap(([k, m]) => {
    const key = parseKey(k);
    return key ? [{ c: key.collection, id: key.id, f: m.floor ?? null, ls: m.latestSale ?? null }] : [];
  });
}
