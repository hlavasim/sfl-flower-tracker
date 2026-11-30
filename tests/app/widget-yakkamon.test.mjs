import { test } from "node:test";
import assert from "node:assert";
import { ykSell } from "../../widgets/yakkamon.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { YK_GEM_PACKS, YK_COIN_PACKS, YK_MARKET_FEE, ykCoinPrice, ykSellRows } from "../../core/yakkamon.mjs";
import { renderTable } from "../../ui/table.mjs";

// YAKKAMON: is selling a crafted item worth it? The game's own prices, read 2026-11-30.
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
const PRICES = { Lumber: 0.175, "Iron Ore": 0.446, "Clay Brick": 0.59 };

test("yakkamon: the price lists as the game shows them, fee 10%", () => {
  assert.deepStrictEqual(YK_GEM_PACKS.map((p) => p.gems), [100, 650, 1250, 2700, 7000, 15000, 200000]);
  assert.strictEqual(YK_GEM_PACKS[1].usd, 2.97);
  assert.deepStrictEqual(YK_COIN_PACKS, [{ coins: 100, gems: 180 }, { coins: 500, gems: 875 }, { coins: 2000, gems: 3230 }]);
  assert.strictEqual(YK_MARKET_FEE, 0.1);
});

test("yakkamon: a coin's price = $ per gem of the gem pack × gems per coin of the coin pack, in FLOWER", () => {
  const c = ykCoinPrice(1, 1, 0.114);              // 650 gems for $2.97, 500 coins for 875 gems
  near(c.usd, (2.97 / 650) * (875 / 500), "usd");
  near(c.flower, c.usd / 0.114, "flower");
  assert.strictEqual(ykCoinPrice(1, 1, 0).flower, null, "no FLOWER price → no FLOWER figure");
});

test("yakkamon: what the market pays after the fee vs what the coins of the recipe cost", () => {
  const rows = ykSellRows(PRICES, 0.07);
  const lumber = rows.find((r) => r.item === "Lumber");
  assert.strictEqual(lumber.coins, 10);
  near(lumber.net, 0.175 * 0.9, "net after 10%");
  near(lumber.perCoin, 0.175 * 0.9 / 10, "market pays per coin");
  near(lumber.coinCost, 0.7, "10 bought coins");
  assert.strictEqual(lumber.verdict, "spare", "selling pays less than the coins cost: only spare coins");
  // a coin so cheap that even bought ones pay
  assert.strictEqual(ykSellRows(PRICES, 0.01).find((r) => r.item === "Lumber").verdict, "craft");
  // no price typed → no verdict
  assert.strictEqual(ykSellRows({}, 0.07)[0].verdict, "no-price");
});

test("yakkamon: the widget is registered, needs no farm and renders with and without ctx", () => {
  assert.strictEqual(WIDGETS["yk-sell"], ykSell);
  assert.deepStrictEqual(ykSell.needs(1), {});
  const out = ykSell.build({}, { settings: { gemPack: 1, coinPack: 1, prices: PRICES }, flowerUsd: 0.114, flower: "F" });
  assert.strictEqual(out.rows.length, 3);
  const html = renderTable(ykSell.columns, out.rows, ykSell.defaults, { rowKey: ykSell.rowKey });
  assert.match(html, /buy on the market/);
  assert.match(out.summary, /1 coin/);
  assert.ok(ykSell.build({}, {}).rows.length === 3, "empty ctx still lists the recipes");
});

test("yakkamon: every coin-costing item also in gems — market price and the recipe's bought coins", () => {
  const out = ykSell.build({}, { settings: { gemPack: 1, coinPack: 1, prices: PRICES }, flowerUsd: 0.114, flower: "F" });
  const ore = out.rows.find((r) => r.item === "Iron Ore");
  near(ore.marketGems, 0.446 * 0.114 / (2.97 / 650), "market price in gems");
  near(ore.coinGems, 30 * 875 / 500, "30 coins = 52.5 gems");
  const html = renderTable(ykSell.columns, out.rows, ykSell.defaults, { rowKey: ykSell.rowKey });
  assert.match(html, /52\.5 gems/);
  assert.match(html, /≈ 11\.1 gems/);
  const bare = ykSell.build({}, {}).rows.find((r) => r.item === "Clay Brick");
  near(bare.coinGems, 87.5, "coins in gems need no FLOWER price");
  assert.strictEqual(bare.marketGems, null, "no FLOWER price → no market figure in gems");
});
