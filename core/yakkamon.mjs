// YAKKAMON economy — read off the game's own screens on 2026-11-30 (Early Access 30% discount on
// gems). Pure, no page state; widgets/yakkamon.mjs reads it. Gems are bought for dollars, coins for
// gems, and a crafted item takes coins plus gathered resources. The market trades in FLOWER and keeps
// 10% of every sale.
export const YK_GEM_PACKS = [
  { gems: 100, usd: 0.59 }, { gems: 650, usd: 2.97 }, { gems: 1250, usd: 5.35 }, { gems: 2700, usd: 10.70 },
  { gems: 7000, usd: 23.79 }, { gems: 15000, usd: 44.62 }, { gems: 200000, usd: 446.24 },
];
export const YK_COIN_PACKS = [{ coins: 100, gems: 180 }, { coins: 500, gems: 875 }, { coins: 2000, gems: 3230 }];
export const YK_MARKET_FEE = 0.10;
// coins + gathered inputs (counted as free: you gather them, nobody sells them to you)
export const YK_RECIPES = [
  { item: "Lumber", coins: 10, inputs: { Wood: 3 } },
  { item: "Iron Ore", coins: 30, inputs: { Stone: 2 } },
  { item: "Clay Brick", coins: 50, inputs: { Clay: 2, Water: 2 } },
];
// the cheapest listing ("From … each") on 2026-11-30 — the page's default until you type your own
export const YK_MARKET_SEEN = { Lumber: 0.175, "Iron Ore": 0.446, "Clay Brick": 0.59 };

// One coin bought with the chosen gem pack and coin pack (indexes into the lists above).
export function ykCoinPrice(gemPack, coinPack, flowerUsd) {
  const gp = YK_GEM_PACKS[gemPack] || YK_GEM_PACKS[1], cp = YK_COIN_PACKS[coinPack] || YK_COIN_PACKS[1];
  const usdPerGem = gp.usd / gp.gems, gemsPerCoin = cp.gems / cp.coins, usd = usdPerGem * gemsPerCoin;
  return { gp, cp, usdPerGem, gemsPerCoin, usd, flower: flowerUsd > 0 ? usd / flowerUsd : null };
}

// Per recipe: what a sale brings after the fee, what that pays per coin, and what the recipe's coins
// cost if bought. verdict: "craft" = pays even with bought coins · "spare" = only coins you earned and
// will not need · "no-price" = no market price to judge by.
export function ykSellRows(prices, coinFlower, fee = YK_MARKET_FEE) {
  return YK_RECIPES.map((r) => {
    const p = Number((prices || {})[r.item]);
    const market = p > 0 ? p : null;
    const net = market == null ? null : market * (1 - fee);
    const coinCost = coinFlower > 0 ? r.coins * coinFlower : null;
    const verdict = net == null ? "no-price" : coinCost != null && net >= coinCost ? "craft" : "spare";
    return { ...r, market, net, perCoin: net == null ? null : net / r.coins, coinCost, verdict };
  });
}
