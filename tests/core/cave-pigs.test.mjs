import { test } from "node:test";
import assert from "node:assert";
import { sideValue, sideState, pigDay, pigSlot, truffleValue, caveBatch, caveDay, farmPigs, farmBins, sideCavePigsNow, pigBeetle, slopFeedPrices } from "../../core/engine/side-values.mjs";

/*
 * Cave Dwellers (game source 2026-11-02): pigs give Truffles for Slop, the cave's Myco Bins dig a
 * 25-tile patch every 12 h. Nothing new trades yet, so the outputs are valued by what they replace
 * on the farm; these pin the game's numbers and those valuation rules.
 */
const prices = { Potato: 0.0002, Sunflower: 0.0002, Carrot: 0.002, Wheat: 0.0135, Egg: 0.0245, Honey: 0.097, Rice: 0.21,
  Wood: 0.0107, Stone: 0.0202, Eggplant: 0.02, Grape: 0.3, Beetroot: 0.004 };
const pig = (xp) => ({ type: "Pig", experience: xp });
const farm = (extra = {}) => ({
  bumpkin: { skills: {} },
  pigpen: { level: 1, animals: { 0: pig(200), 1: pig(200), 2: pig(1500) } },
  cave: { tier: 1, machines: { 1: {} } },
  ...extra,
});
const ctx = (f, o = {}) => ({ farm: f, prices, coinsPerSFL: 320, sflPerXP: 0.0001, isActive: () => false, ...o });

test("pig levels follow the Cow thresholds; bins are one per cave tier", () => {
  assert.deepEqual(farmPigs(farm()), [1, 1, 5]);
  assert.equal(farmBins(farm()), 1);
  assert.equal(farmBins({}), 0);
});

test("a pig's day: Truffles by level, fed the cheapest Slop per XP back to ready", () => {
  const c = ctx(farm()), st = sideState(c);
  const l1 = pigDay(c, st, 1);
  assert.equal(l1.truffles, 1);
  // 180 XP to L2; Basic Slop is the favourite (60 XP) = 3 Slops of 150 Potato.
  assert.ok(Math.abs(l1.feed - 3 * 150 * 0.0002) < 1e-12);
  assert.equal(pigDay(c, st, 5).truffles, 2);
  assert.equal(pigDay(c, st, 15).truffles, 4);
});

test("a Truffle is worth its best recipe's XP over the other ingredients until it trades", () => {
  const c = ctx(farm());
  // Risotto 32,000 XP for 8 Truffles + 3 Rice + 5 Wild Mushroom (= a Rich Slop: 6 Wheat beats 6 Eggplant).
  const risotto = (32000 * 0.0001 - 3 * 0.21 - 5 * 6 * 0.0135) / 8;
  const cake = (30000 * 0.0001 - 30 * 0.0135 - 30 * 0.0245 - 5 * 0.097) / 15;
  assert.ok(Math.abs(truffleValue(c) - Math.max(risotto, cake, 1000 * 0.0001 - 30 * 0.0002)) < 1e-12);
  // Sold, it keeps 90 % of the p2p price — and wins when that beats cooking.
  assert.ok(Math.abs(truffleValue(ctx(farm(), { prices: { ...prices, Truffle: 0.5 } })) - 0.45) < 1e-12, "a sale less the 10 % fee");
  assert.ok(Math.abs(truffleValue(ctx(farm(), { prices: { ...prices, Truffle: 0.01 } })) - truffleValue(c)) < 1e-12, "cooking wins over a cheap sale");
});

test("Truffle Yield multiplies the Truffles; Swill Savvy pays its debuff on the other animals", () => {
  const c = ctx(farm());
  const ty = sideValue("Truffle Yield", c, 1);
  assert.equal(ty.cat, "pigs");
  // Valued on the pen's long run: three slots, each a pig kept at L15 (4 Truffles) — no Bristle price here.
  assert.ok(Math.abs(ty.perDay - 3 * 0.1 * 4 * truffleValue(c)) < 1e-12);
  const calls = [];
  const withDebuff = ctx(farm(), { catGain: (cat, eff) => { calls.push([cat, eff[0].value]); return -1; } });
  const ss = sideValue("Swill Savvy", withDebuff, 1);
  assert.deepEqual(calls.map((x) => x[0]).sort(), ["chickens", "cows", "sheep"]);
  assert.ok(Math.abs(calls[0][1] - 0.5) < 1e-12, "+50% feed for every other animal at rank 1");
  assert.ok(ss.perDay < sideValue("Swill Savvy", c, 1).perDay, "the debuff lowers its value");
});

test("a pen slot: keep the pig at L15, or raise it to L and trade it in for its Bristles", () => {
  const c = ctx(farm(), { prices: { ...prices, Truffle: 0.7, "Pig Bristles": 6.4 } }), st = sideState(c);
  const slot = pigSlot(c, st);
  // Bristles from L3 (1) to L15 (12); a cycle to L takes L days and pays Truffles at levels 1…L.
  assert.deepEqual(slot.cycles.map((x) => x.level), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  const l15 = slot.cycles.find((x) => x.level === 15);
  assert.equal(l15.bristles, 12);
  assert.equal(l15.truffles, 3 * 1 + 4 * 2 + 7 * 3 + 4);
  assert.ok(Math.abs(l15.total - (36 * 0.7 * 0.9 - l15.feed + 12 * 6.4 * 0.9 - 100 / 320)) < 1e-9, "both sold, less the fee");
  assert.equal(slot.tradeIn, true, "at 6.4 a Bristle, trading in beats keeping");
  assert.ok(Math.abs(slot.keep - pigDay(c, st, 15).net) < 1e-12);
  // Without a Bristle price there is nothing to trade for: keep.
  assert.equal(pigSlot(ctx(farm(), { prices: { ...prices, Truffle: 0.7 } }), st).tradeIn, false);
  // Bristle Payout is worth something only through the trade-in.
  assert.ok(sideValue("Bristle Payout", c, 1).perDay > 0);
});

test("a Myco Bin batch: the recipe's tiles, Mud ×2 on the Mud recipe, skills move tiles from Mud", () => {
  const c = ctx(farm()), st = sideState(c);
  const mud = caveBatch(c, st, "Mud", 0);
  assert.equal(mud.mud, 40);
  assert.equal(mud.mushrooms, 3);
  assert.equal(mud.beetles, 2);
  const bloom = caveBatch(c, { ...st, overrides: { "Mushroom Bloom": 2 } }, "Mud", 0);
  assert.equal(bloom.mushrooms, 5);
  assert.equal(bloom.mud, 36, "two Mud tiles became Mushroom tiles");
  // Beetle Nest only on the Beetle recipe (28f8d3411).
  assert.equal(caveBatch(c, { ...st, overrides: { "Beetle Nest": 3 } }, "Mushroom", 0).beetles, 2);
  assert.equal(caveBatch(c, { ...st, overrides: { "Beetle Nest": 3 } }, "Beetle", 0).beetles, 8);
  // 25 tiles dug with Sand Shovels: 20 coins + 2 Wood + 1 Stone each. The drill needs Oil,
  // Crimstone and Leather, unpriced here, so it is not taken as the cheap route.
  assert.ok(Math.abs(mud.dig - 25 * (20 / 320 + 2 * 0.0107 + 0.0202)) < 1e-12);
});

test("VIP Beetle Bonus: +10 % Beetles during Cave Dwellers, on top of Twin Beetles", () => {
  const inChapter = Date.UTC(2026, 10, 23), after = Date.UTC(2027, 1, 1);
  const vipFarm = { ...farm(), vip: { expiresAt: Date.UTC(2027, 5, 1) } };
  const st = sideState(ctx(farm()));
  const beetles = (f, now, s = st) => caveBatch({ ...ctx(f), now }, s, "Beetle", 0).beetles;
  assert.equal(beetles(farm(), inChapter), 5, "no VIP, no bonus");
  assert.ok(Math.abs(beetles(vipFarm, inChapter) - 5.5) < 1e-12);
  assert.equal(beetles(vipFarm, after), 5, "the perk ends with the chapter");
  const twin = { ...st, overrides: { "Twin Beetles": 3 } };
  assert.ok(Math.abs(beetles(vipFarm, inChapter, twin) - 5 * 1.25) < 1e-12, "own roll: adds to Twin Beetles' 15 %");
});

test("a Beetle is worth the better of its market price and its feed XP", () => {
  // No slop crops priced: feed XP is worth 0 and mushrooms too, so the batch is its Beetles at market.
  const beetles = { "Green Beetle": 1.379, "Blue Beetle": 1.4, "Pink Beetle": 4.4, "Amber Beetle": 7.8 };
  const c = ctx(farm(), { prices: { Egg: 0.0245, ...beetles } }), st = sideState(c);
  // Base odds 40/30/20/10: 0.4·1.379 + 0.3·1.4 + 0.2·4.4 + 0.1·7.8 = 2.6316 a Beetle, sold for 90 %, 5 on the Beetle recipe.
  assert.ok(Math.abs(caveBatch(c, st, "Beetle", 0).gross - 5 * 2.6316 * 0.9) < 1e-9);
  // Without a market price a Beetle falls back to its feed XP (here 0).
  assert.equal(caveBatch(ctx(farm(), { prices: { Egg: 0.0245 } }), st, "Beetle", 0).gross, 0);
});

test("a Beetle fed to a pig replaces the cheapest Slop per XP at that level, against its sale", () => {
  // Green sells for 0.07 (0.063 kept); Potato Basic Slop: 150 × 0.0002 / 60 XP = 0.0005 per XP.
  const pr = { Potato: 0.0002, Grape: 0.3, Eggplant: 0.01, "Green Beetle": 0.07 };
  const c = ctx(farm(), { prices: pr }), st = sideState(c);
  const l1 = pigBeetle(c, st, 1);
  assert.equal(l1.crop, "Potato");
  assert.ok(Math.abs(l1.cropPerGreen - 250) < 1e-9, "100 XP = 5/3 Basic Slop = 250 Potato");
  const g1 = l1.beetles.find((b) => b.name === "Green Beetle");
  assert.ok(Math.abs(g1.feed - 0.05) < 1e-12);
  assert.equal(g1.feedIt, false, "0.05 of feed < 0.063 from a sale");
  // L10: Gourmet (Grape 0.3 / 80) and Basic at 10 XP (0.003) lose to Rich at 30 XP (6 Eggplant = 0.06 / 30 = 0.002 per XP): feed it.
  const l10 = pigBeetle(c, st, 10);
  assert.equal(l10.slop, "Rich Slop");
  assert.ok(Math.abs(l10.cropPerGreen - 20) < 1e-9, "100 / 30 Rich Slop × 6 Eggplant");
  assert.equal(l10.beetles.find((b) => b.name === "Green Beetle").feedIt, true);
  // Pig Onesie boosts the Slop but not the Beetle: the Slop gets cheaper per XP.
  const onesie = ctx(farm(), { prices: pr, isActive: (n) => n === "Pig Onesie" });
  assert.ok(pigBeetle(onesie, sideState(onesie), 1).perXp < l1.perXp);
});

test("Mud is worth a coat's feed saving, but only as much Mud as the pigs can use", () => {
  const c = ctx(farm()), st = sideState(c);
  const one = caveDay(c, st, 1), many = caveDay(c, st, 6);
  const used = many.bins.reduce((t, b) => t + b.mudUsed, 0);
  assert.ok(used <= 3 * 25 + 1e-9, "three pigs, one 25-Mud coat a claim each");
  // With no pigs, Mud is worth nothing.
  const noPigs = caveDay(ctx(farm({ pigpen: undefined })), st, 1);
  assert.equal(noPigs.bins[0].mudUsed, 0);
  assert.ok(one.batchesPerDay === 2);
});

test("the farm's pigs and cave as they stand", () => {
  const now = sideCavePigsNow(ctx(farm()));
  assert.equal(now.pigs.length, 3);
  // Every level with what to feed it (L0–2 favourite Basic Slop: 150 Potato is the cheapest crop here).
  assert.equal(now.levels.length, 16);
  const fp = now.levels[1].feedPick;
  assert.deepEqual([fp.slop, fp.crop, fp.cropQty, fp.feeds], ["Basic Slop", "Potato", 150, 3]);
  assert.ok(Math.abs(now.levels[1].feed - 3 * 150 * 0.0002) < 1e-12);
  // All three Myco Bin recipes side by side.
  assert.deepEqual(now.recipes.map((r) => r.recipe), ["Mushroom", "Beetle", "Mud"]);
  assert.equal(now.cave.bins.length, 1);
  assert.ok(isFinite(now.pigsNet) && isFinite(now.cave.net));
});

test("fish, mushrooms and crustaceans make a Slop too, one each (types/pigFeeds.ts)", () => {
  // L10 favourite Gourmet (80 XP): a Tuna at 0.05 beats a Grape at 0.3; Rich via 1 Anchovy (0.03) beats 6 Eggplant (0.12).
  const pr = { Grape: 0.3, Eggplant: 0.02, Tuna: 0.05, Anchovy: 0.03, Potato: 0.0002 };
  const c = ctx(farm(), { prices: pr }), st = sideState(c);
  const l10 = sideCavePigsNow(c).levels[10].feedPick;
  assert.deepEqual([l10.slop, l10.crop, l10.cropQty], ["Gourmet Slop", "Tuna", 1]);
  const l6 = sideCavePigsNow(c).levels[6].feedPick;
  assert.deepEqual([l6.slop, l6.crop, l6.cropQty], ["Rich Slop", "Anchovy", 1]);
  // Tier 3 crustaceans (Isopod, Barnacle) and Wild Mushroom are Rich; the other pot catches and Magic Mushroom Gourmet.
  const only = (item, price) => sideCavePigsNow(ctx(farm(), { prices: { [item]: price } })).levels[10].feedPick.slop;
  assert.equal(only("Isopod", 0.01), "Rich Slop");
  assert.equal(only("Wild Mushroom", 0.01), "Rich Slop");
  assert.equal(only("Lobster", 0.01), "Gourmet Slop");
  assert.equal(only("Magic Mushroom", 0.01), "Gourmet Slop");
  assert.equal(only("Weakfish", 0.01), "Gourmet Slop");
  assert.equal(only("Muskellunge", 0.01), "Rich Slop");
});

test("fish without a market price feed pigs at one plain reel each; a market price still wins", () => {
  // The p2p feed has no fish: slopFeedPrices prices them like BUMPKIN's "reels only" (rod + worm / fish per cast).
  const p2p = { Wood: 0.0135, Stone: 0.0202, Iron: 0.07325, Gold: 0.2705, Leather: 0.073, Egg: 0.0259, Feather: 0.0056,
    "Merino Wool": 0.009, Sunflower: 0.0003, Potato: 0.0003, Grape: 0.2481, Banana: 0.0226,
    Rhubarb: 0.0007, Carrot: 0.0015, Zucchini: 0.0007, Pepper: 0.006, Yam: 0.0031, Cabbage: 0.0014 };
  const fp = slopFeedPrices(farm(), p2p, 1127.85);
  assert.ok(fp.Anchovy > 0 && fp["Olive Flounder"] > 0, "fish get a reel price");
  assert.equal(fp.Grape, undefined, "a priced crop is left to the market");
  const c = ctx(farm(), { prices: p2p, feedPrices: fp });
  const l10 = sideCavePigsNow(c).levels[10].feedPick;
  assert.equal(l10.slop, "Gourmet Slop");
  assert.ok(["Olive Flounder", "Moray Eel"].includes(l10.crop), l10.crop);
  // A market price beats the fallback.
  const c2 = ctx(farm(), { prices: { ...p2p, Tuna: 0.001 }, feedPrices: { ...fp, Tuna: 5 } });
  assert.equal(sideCavePigsNow(c2).levels[10].feedPick.crop, "Tuna");
});
