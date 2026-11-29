import { test } from "node:test";
import assert from "node:assert";
import { caveMerchant } from "../../widgets/cave-merchant.mjs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { looksFor, renderLook } from "../../ui/glance-templates.mjs";

// The visit as the game state brings it (cave.merchantVisit, 2026-11-29 on farm 155498).
const H = 3600000, NOW = 1796000000000;
const offer = (slot, ci, ca, ri, ra, limit) => ({ slot, cost: { item: ci, amount: ca }, reward: { item: ri, amount: ra }, limit, curiosity: false });
const farm = (over = {}) => ({
  inventory: { Mud: "784", "Wild Mushroom": "931" },
  cave: {
    tier: 5,
    merchant: { purchases: { 5: { 3: 2 } } },
    merchantVisit: { index: 5, opensAt: NOW - 10 * H, closesAt: NOW + 46 * H, nextOpensAt: NOW + 120 * H, offers: [
      offer(1, "Mud", 40, "Goblin's Treat", 2, 3),
      offer(2, "Mud", 40, "Blue Cheese", 1, 3),
      offer(3, "Wild Mushroom", 8, "Sand Drill", 4, 2),
      offer(5, "Mud", 200, "Cheese", 10, 2),
      offer(6, "Pink Beetle", 10, "Oil", 20, 1),
    ] },
    ...over,
  },
});
// section=prices as the store hands it to a widget (the response's `data`)
const prices = { marketValue: { "Goblin's Treat": 0.27, "Blue Cheese": 0.67, Cheese: 0.24, "Sand Drill": 1, "Pink Beetle": 0.3, Oil: 0.1 } };
const CTX = { now: NOW, countdown: (ms) => `${Math.round(ms / H)}h`, icon: (n) => `<i>${n}</i>` };

test("cave merchant: registered", () => {
  assert.strictEqual(WIDGETS["cave-merchant"], caveMerchant);
});

test("cave merchant: the offers of this tier, best value per trade first, sold out and locked ones out", () => {
  const out = caveMerchant.build({ farm: farm(), prices }, CTX);
  const names = out.rows.map((r) => r.reward);
  // slot 3 sold out (2 of 2 bought), slot 6 above tier 5
  assert.deepStrictEqual(names, ["Cheese", "Blue Cheese", "Goblin's Treat"]);
  const cheese = out.rows[0];
  assert.strictEqual(cheese.left, 2);
  assert.ok(Math.abs(cheese.value - 2.4) < 1e-9, "10 Cheese at 0.24");
  assert.strictEqual(cheese.costValue, 0, "Mud has no market price: counted as spare cave output");
  assert.ok(Math.abs(cheese.perCost - 0.012) < 1e-9, "per Mud");
  assert.strictEqual(cheese.can, 2, "784 Mud covers both");
  assert.match(out.footer, /46h/);
});

test("cave merchant: what the stock pays for, sharing it between offers best per unit first", () => {
  const out = caveMerchant.build({ farm: farm({}), prices }, CTX);
  // 784 Mud: Blue Cheese (0.67/40) and Goblin's Treat (0.54/40) per Mud beat Cheese (2.4/200)
  const by = Object.fromEntries(out.rows.map((r) => [r.reward, r.can]));
  assert.deepStrictEqual(by, { "Blue Cheese": 3, "Goblin's Treat": 3, Cheese: 2 });
  const f = farm(); f.inventory.Mud = "300";
  const few = Object.fromEntries(caveMerchant.build({ farm: f, prices }, CTX).rows.map((r) => [r.reward, r.can]));
  assert.deepStrictEqual(few, { "Blue Cheese": 3, "Goblin's Treat": 3, Cheese: 0 }, "300 Mud: 120 + 120, 60 left is not 200");
});

test("cave merchant: away → when it is back", () => {
  const f = farm(); f.cave.merchantVisit.closesAt = NOW - H;
  const out = caveMerchant.build({ farm: f, prices }, CTX);
  assert.strictEqual(out.rows.length, 0);
  assert.match(out.empty, /back in 120h/);
  assert.match(caveMerchant.glanceModel({ farm: f, prices }, CTX).empty, /back in 120h/);
});

test("cave merchant: glance = FLOWER the doable trades bring, no HTML in the caption", () => {
  const g = caveMerchant.glanceModel({ farm: farm(), prices }, CTX);
  assert.strictEqual(g.head.value, "8.43");
  assert.doesNotMatch(g.head.cap, /</);
  assert.strictEqual(g.items.length, 3);
  for (const id of looksFor(g)) assert.ok(renderLook(g, id, { now: NOW }).html.length > 0, id);
});
