import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { planMoney, planCards, planTable, planLevelingTable, planLeveling, levelingAt, levelingPos, planShare, planQuery, groupRows, skillPicks, tierMissing, payTone, fmtPay } from "../../widgets/plan.mjs";
import { homeMoney } from "../../widgets/home.mjs";

const ls = (v) => ({ getItem: () => v });
const item = (name, payback, x = {}) => ({ name, type: "Collectible", boost: "+1", price: 100, gain: 1, payback, cats: ["iron"], ...x });
const plan = { income: 100, share: 0.5, redYears: 5, balance: 40,
  plan: [item("Idol", 300, { atDay: 0, rateAfter: 101 }), item("Buy Iron node", 400, { type: "Node", atDay: 5, rateAfter: 102 }), item("Buy Iron node", 900, { type: "Node", atDay: 30, rateAfter: 103, price: 220 }), item("Hoe", 200, { cats: ["crops"], atDay: 40, rateAfter: 104 })],
  below: [item("Turtle", 2920), item("Buy Iron node", 2000, { type: "Node" })], idle: [item("Obie", null, { reason: "if you grow Eggplant" })],
  owned: [{ ...item("Beetle"), gain: 5, by: { iron: 2, gold: 3 }, cats: ["iron", "gold"] }],
  cards: [{ id: "iron", nodes: 20, perDay: 15, boosts: 2, owned: 1, total: 3, next: item("Idol", 300) }, { id: "oil", nodes: 6, perDay: -12, boosts: 0, owned: 0, total: 0, next: null }],
  skills: { rows: [], ranks: [], freePts: 1, level: 10, sflPerPt: 0 } };

test("the share comes from the page's key, 50 % when unset or broken", () => {
  assert.deepEqual([null, "", "x", "0", "75", "180"].map((v) => planShare(ls(v))), [50, 50, 50, 0, 75, 100]);
  assert.deepEqual(planQuery(7), { res: "plan", farm: 7, share: 50 });
  for (const w of [planMoney, planCards, planTable, planLevelingTable]) assert.strictEqual(WIDGETS[w.type], w);
});

test("money: what to take out, buy now against later, the date BTC is back", () => {
  const { html } = planMoney.view({ plan }, { now: Date.parse("2027-01-01T00:00:00Z"), btc: () => ({ btc: 0.5, flower: 2060 }) });
  assert.match(html, /50\.0<\/b><span>a day to take out \(350 a week\)/);
  assert.ok(html.indexOf("Buy now") < html.indexOf("Idol") && html.indexOf("Idol") < html.indexOf("<h4>Then"));
  // 50 a day to day 40 (≈2,038), then all of 104 a day → within February
  assert.match(html, /Feb 2027<\/b><span>BTC investment back/);
  assert.match(planMoney.view({ plan }, { btc: () => ({ error: "locked" }) }).html, /BTC investment back: locked/);
  assert.doesNotMatch(planMoney.view({ plan }, {}).html, /BTC/);
});

test("table: sorted by payback, one row for a repeated purchase, slower items under the red line", () => {
  const { html } = planTable.view({ plan }, { cat: "", show: "buy" });
  const at = (s) => html.indexOf(s);
  assert.ok(at("Hoe") < at("Idol") && at("Idol") < at("Buy Iron node") && at("Buy Iron node") < at("v-plan-line") && at("v-plan-line") < at("Turtle"));
  assert.equal(html.split("Buy Iron node").length - 1, 1);
  assert.match(html, /×2/);
  assert.match(html, /8\.0 years/);
  assert.doesNotMatch(html, /Beetle/);
  assert.match(planTable.view({ plan }, { show: "have" }).html, /Beetle/);
});

test("an item that pays back fast but gets no money stands above the red line, with why", () => {
  const { html } = planTable.view({ plan: { ...plan, below: [...plan.below, item("Astrolabe", 640)] } }, { show: "buy" });
  const at = html.indexOf("Astrolabe");
  assert.ok(at > 0 && at < html.indexOf("v-plan-line") && html.indexOf("v-plan-line") < html.indexOf("Turtle"));
  assert.match(html.slice(at, html.indexOf("v-plan-line")), /no money left for it/);
});

test("table on one resource: owned (its own share) and missing together", () => {
  const { html } = planTable.view({ plan }, { cat: "iron", show: "buy" });
  assert.match(html, /Beetle[\s\S]*?\+2\.00/);
  assert.match(html, /if you grow Eggplant/);
  assert.doesNotMatch(html, /Hoe/);
});

test("rows cut by the length limit are announced above the red line, not hidden", () => {
  const many = { ...plan, plan: Array.from({ length: 30 }, (_, i) => item(`N${i}`, 100 + i, { atDay: i, rateAfter: 100 })) };
  const { html } = planTable.view({ plan: many }, { show: "buy" });
  assert.ok(html.indexOf("show 5 more") > 0 && html.indexOf("show 5 more") < html.indexOf("v-plan-line"));
  assert.doesNotMatch(planTable.view({ plan: many }, { show: "buy", all: true }).html, /show \d+ more/);
});

test("cards: income with the nearest boost, a cost is a cost", () => {
  const { html } = planCards.view({ plan }, { cat: "iron" });
  assert.match(html, /v-plan-card on" onclick="_planPick\('iron'\)"/);
  assert.match(html, /20× · 1\/3 boosts/);
  assert.match(html, /cost a day/);
});

test("skills: best per point first, next levels of owned ones among them, a closed tier says so", () => {
  const rows = [{ name: "A", tree: "Crops", tier: 1, points: 1, has: true, net: 1, boost: "" }, { name: "B", tree: "Crops", tier: 1, points: 1, has: false, net: 0.5, boost: "" },
    { name: "C", tree: "Crops", tier: 3, points: 3, has: false, net: 6, boost: "" }, { name: "D", tree: "Crops", tier: 2, points: 2, has: true, net: -1, boost: "" }, { name: "E", tree: "Fish", tier: 1, points: 1, has: false, net: 0, boost: "" }];
  const ranks = [["A", { tier: 1, skillTree: "Crops", has: true, nextLevel: 2, rows: [{ lvl: 2, delta: 0.8, points: 1, shards: 1, text: "Level 2: more" }, { lvl: 3, delta: 9, points: 1, shards: 1, text: "" }] }]];
  const p = skillPicks({ rows, ranks });
  assert.deepEqual(p.take.map((r) => r.name + (r.level || "")), ["C", "A2", "B"]);
  assert.deepEqual([p.drop.map((r) => r.name), p.zero.map((r) => r.name)], [["D"], ["E"]]);
  assert.equal(tierMissing(rows, rows[2]), 0, "tier 3 = all of tier 1 + 1 = 3, spent 1 + 2");
  assert.equal(tierMissing(rows.map((r) => ({ ...r, has: r.name === "A" })), rows[2]), 2);
  assert.match(planTable.view({ plan: { ...plan, skills: { ...plan.skills, rows: rows.map((r) => ({ ...r, has: false })), ranks } } }, {}).html, /opens after 3 more points in Crops/);
});

test("small helpers", () => {
  assert.deepEqual([300, 900, 1500, 1826, null].map((d) => payTone(d)), ["ok", "mid", "slow", "bad", "bad"]);
  assert.deepEqual([20, 300, 2920, null].map(fmtPay), ["20 days", "10 months", "8.0 years", "never"]);
  assert.equal(groupRows(plan.plan)[1].lastPay, 900);
  assert.match(homeMoney.view({ plan }, {}).html, /50\.0 🌸\/day[\s\S]*Idol/);
  for (const w of [planMoney, planCards, planTable, homeMoney]) assert.ok(w.view({}, {}).empty);
});

test("the slider keeps the chosen share while its plan is worked out, and says so when it fails", () => {
  const d = { income: 200, share: 0.5, redYears: 5, balance: 0, plan: [] };
  const html = (ctx) => planMoney.view({ plan: d }, ctx).html;
  const same = html({ share: 50 }), waiting = html({ share: 100 }), failed = html({ share: 100, failed: "502 <x>" });
  assert.match(same, /value="50"/);
  assert.doesNotMatch(same, /v-plan-wait|v-plan-note/);
  assert.match(waiting, /<b>100 %<\/b><input[^>]*value="100"/);
  assert.match(waiting, /<b>200<\/b><span>a day to take out/, "the daily amount follows the slider at once");
  assert.match(waiting, /Working out the plan for 100 %.*still for 50 %/);
  assert.match(waiting, /v-plan-two v-plan-wait/);
  assert.match(failed, /Could not work out the plan for 100 %: 502 &lt;x&gt;.*_wRefresh\(\)/);
  assert.doesNotMatch(failed, /Working out/);
});

test("the PLAN page hands both sliders and a failed load to the widget", () => {
  assert.match(readFileSync(new URL("../../flowers.html", import.meta.url), "utf8"), /share: q\.share, leveling: q\.leveling \?\? null, failed: entry && !entry\.data \?/);
});

// ── leveling ──
const leveling = { budget: 5, now: 0.8, auto: false, max: 60, spent: 5, xpPerDay: 200000, marginal: 1 / 27000, needXp: 4e8, days: 2000,
  eat: [{ name: "Aged Hammerhead shark", where: "Aging Shed", part: 1 }],
  cheapest: [{ name: "Aged Hammerhead shark", where: "Aging Shed", xp: 52000, cost: 1.2, per: 1.2 / 52000 }, { name: "Pizza Margherita", where: "Fire Pit", xp: 3e5, cost: 11.5, per: 11.5 / 3e5 },
    { name: "Aged Trout", where: "Aging Shed", xp: 2700, cost: 0.1, per: 0.1 / 2700 }],
  better: [{ name: "Alba", kind: "collectible", boost: "fish", dXp: 13000, xpPerFlower: 43000, saves: 0.44, price: 121, tradeable: true, payback: 275 },
    { name: "Fishy Feast 2", kind: "skill", boost: "+30% fish XP", dXp: 18000, xpPerFlower: 47000, saves: 0.6, price: null, payback: null, points: 6 }], none: ["Luna's Hat"] };
const withLv = { ...plan, income: 95, earned: 100, leveling };

test("leveling budget: the key, unset = automatic, and a slider scale that is fine near 0", () => {
  assert.deepEqual([null, "", "x", "-1", "0", "2.5"].map((v) => planLeveling(ls(v))), [null, null, null, null, 0, 2.5]);
  assert.equal(levelingAt(0, 60), 0);
  assert.equal(levelingAt(100, 60), 60);
  assert.ok(levelingAt(12, 60) < 1);
  for (const v of [0.8, 5, 30]) assert.ok(Math.abs(levelingAt(levelingPos(v, 60), 60) - v) / v < 0.15, `${v}`);
});

test("leveling comes off the income before the split; a moved slider says the plan is still the old one", () => {
  const same = planMoney.view({ plan: withLv }, { share: 50, leveling: 5 }).html;
  assert.match(same, /100<\/b><span>FLOWER a day now, 5\.00 of it for leveling/);
  assert.match(same, /47\.5<\/b><span>a day to take out/);
  assert.doesNotMatch(same, /v-plan-note/);
  const moved = planMoney.view({ plan: withLv }, { share: 50, leveling: 20 }).html;
  assert.match(moved, /40\.0<\/b><span>a day to take out/);
  assert.match(moved, /Working out the plan for 50 % and 20\.0 FLOWER for leveling/);
  assert.match(planMoney.view({ plan: withLv }, { share: 50, leveling: null }).html, /what you eat now[\s\S]*Working out/);
});

test("leveling table: the food bought, what makes XP cheaper with its payback, points for a skill", () => {
  const { html } = planLevelingTable.view({ plan: withLv }, {});
  assert.ok(html.indexOf("Aged Hammerhead") < html.indexOf("Pizza Margherita"));
  assert.match(html, /1 rarer aged fish together/);
  assert.doesNotMatch(html, /Aged Trout/);
  assert.match(html, /40k<\/b><span>XP per FLOWER/);
  assert.match(html, /Alba[\s\S]*?9 months/);
  assert.match(html, /Fishy Feast · level 2[\s\S]*?6 points/);
  assert.match(html, /Luna's Hat/);
  assert.match(planLevelingTable.view({ plan: { ...withLv, leveling: { ...leveling, budget: 0, better: [] } } }, {}).html, /Give leveling some FLOWER/);
});

test("a picked resource filters the skills too: to take and owned, other resources gone", () => {
  const sk = (name, cats, has, net) => ({ name, cats, has, net, tree: "Mining", tier: 1, points: 1, boost: name });
  const p = { ...plan, skills: { ...plan.skills, rows: [sk("Ferrous Favor", ["iron"], false, 2), sk("Iron Hustle", ["iron"], true, 3), sk("Gold Rush", ["gold"], false, 4), sk("Midas", ["gold"], true, 1)] } };
  const all = planTable.view({ plan: p }, { kind: "skills" }).html, iron = planTable.view({ plan: p }, { kind: "skills", cat: "iron" }).html;
  assert.match(all, /Gold Rush/);
  assert.doesNotMatch(all, /✓ What I have/);
  const at = ["✓ What I have", "Iron Hustle", "Skills to take", "Ferrous Favor"].map((s) => iron.indexOf(s));
  assert.ok(at.every((v, i) => v > 0 && (!i || v > at[i - 1])), `${at}`);
  assert.doesNotMatch(iron, /Gold Rush|Midas/);
  assert.match(planTable.view({ plan: p }, { kind: "skills", cat: "oil" }).html, /No skill to take adds FLOWER here/);
});

test("items and skills share the table, a filter shows one or the other", () => {
  const sk = (name, has, net) => ({ name, cats: ["iron"], has, net, tree: "Mining", tier: 1, points: 2, boost: name });
  const p = { ...plan, skills: { ...plan.skills, rows: [sk("Ferrous Favor", false, 3), sk("Iron Hustle", true, 8), sk("Iron Curse", true, -1), sk("Dud", false, 0)] } };
  const has = (ctx) => { const { html } = planTable.view({ plan: p }, ctx); return ["Idol", "Turtle", "Beetle", "Ferrous Favor", "Iron Hustle", "Iron Curse", "Dud"].filter((n) => html.includes(n)); };
  assert.deepEqual(has({ show: "buy" }), ["Idol", "Turtle", "Ferrous Favor", "Iron Curse", "Dud"]);
  assert.deepEqual(has({ show: "buy", kind: "items" }), ["Idol", "Turtle"]);
  assert.deepEqual(has({ show: "buy", kind: "skills" }), ["Ferrous Favor", "Iron Curse", "Dud"]);
  assert.deepEqual(has({ show: "have", kind: "items" }), ["Beetle"]);
  const { html } = planTable.view({ plan: p }, { show: "have" });
  assert.ok(html.indexOf("Iron Hustle") < html.indexOf("Beetle"), "owned ones are mixed, the most FLOWER a day first (8 against 5)");
  assert.match(planTable.view({ plan: p }, { show: "buy" }).html, /Ferrous Favor[\s\S]*?2 points<\/td>[\s\S]*?\+3\.00[\s\S]*?\+1\.50<\/b><small>per point/);
  assert.match(html, /dash-toggle-btn on" onclick="_planKind\(''\)">Everything/);
});

test("the BTC date follows the share; the left-over money has its own date; amounts carry the token", () => {
  const at = (share) => planMoney.view({ plan: { ...plan, share } }, { now: Date.parse("2027-01-01T00:00:00Z"), btc: () => ({ btc: 0.5, flower: 80000 }), icon: (n) => `[${n}]` }).html;
  const date = (h) => /<b>([^<]*)<\/b><span>(?:BTC investment back|from what you take out)/.exec(h)[1];
  assert.equal(date(at(0)), "never");
  assert.notEqual(date(at(0.5)), date(at(1)));
  const pair = /v-plan-pair"><div><b>([^<]*)<\/b><span>from what you take out<\/span><\/div><div><b>([^<]*)<\/b><span>with the left-over money too/.exec(at(0.5));
  assert.ok(pair && Date.parse(`1 ${pair[2]}`) < Date.parse(`1 ${pair[1]}`), "both dates side by side, the second one sooner");
  assert.doesNotMatch(at(1), /v-plan-pair/);
  assert.match(at(0.5), /<b>\[Flower Token\]100</);
});

test("the money looks 2 years ahead, not to the end of the list or 100 years", () => {
  const far = { ...plan, plan: [item("Idol", 300, { atDay: 100, rateAfter: 150 }), item("Slow", 1500, { atDay: 6000, rateAfter: 400 })] };
  const { html } = planMoney.view({ plan: far }, {});
  assert.match(html, /<b>150<\/b><span>a day in 2 years/);
  assert.doesNotMatch(html, /once all is bought|100 years/);
});

test("a first load that failed says why and can be tried again", () => {
  const { html } = planMoney.view({ plan: null }, { failed: "502 <x>" });
  assert.match(html, /could not be worked out: 502 &lt;x&gt;.*_wRefresh\(\)/);
  assert.match(planMoney.view({ plan: null }, {}).empty, /Working out/);
});

test("cards: a phone gets the first 8 and a button; the picked one always shows", () => {
  const cards = Array.from({ length: 11 }, (_, i) => ({ id: `c${i}`, nodes: 0, perDay: 100 - i, boosts: 0, owned: 0, total: 0, next: null }));
  const html = (ctx) => planCards.view({ plan: { ...plan, cards } }, ctx).html, hidden = (h) => h.split("v-plan-extra").length - 1;
  assert.equal(hidden(html({})), 3);
  assert.match(html({}), /_planAllCards\(\)">show 3 more/);
  assert.equal(hidden(html({ cat: "c9" })), 2);
  assert.equal(hidden(html({ allCards: true })), 0);
});

test("leveling items: the fastest payback first, slow ones under the red line, points and no price apart", () => {
  const it = (name, payback, x = {}) => ({ name, kind: "collectible", boost: "", dXp: 1000, xpPerFlower: 41000, saves: 0.1, price: 50, tradeable: true, payback, ...x });
  const better = [it("Slow", 4000, { dXp: 9e4 }), it("Useless", null), it("Second", 700), it("First", 90), it("Trophy", null, { price: null, tradeable: false }), it("Fishy Feast 2", null, { kind: "skill", price: null, points: 6 })];
  const { html } = planLevelingTable.view({ plan: { ...withLv, leveling: { ...leveling, better } } }, {});
  const at = ["Worth buying", "First", "Second", "For skill points", "Fishy Feast", "No price", "Trophy", "below this line", "Slow", "Useless"].map((s) => html.indexOf(s));
  assert.ok(at.every((v, i) => v > 0 && (!i || v > at[i - 1])), `${at}`);
  assert.match(html.slice(at[9]), /never/);
});

test("an income that was not measured says so, on PLAN and HOME; the Obsidian card notes its bill", () => {
  for (const w of [planMoney, homeMoney]) {
    assert.match(w.view({ plan: { ...plan, effUnmeasured: true, inputsFailed: true } }, {}).html, /history could not be loaded[\s\S]*try again/);
    assert.match(w.view({ plan: { ...plan, effUnmeasured: true } }, {}).html, /No recorded harvests/);
    assert.doesNotMatch(w.view({ plan }, {}).html, /⚠️/);
  }
  const failed = { plan: { ...plan, inputsFailed: true } };
  assert.match(planMoney.view(failed, {}).html, /_wRefresh\(\)/);
  assert.doesNotMatch(homeMoney.view(failed, {}).html, /_wRefresh/, "HOME has no page refresh, only the panel's own");
  const { html } = planCards.view({ plan: { ...plan, cards: [{ id: "obsidian", nodes: 2, perDay: null, inNodes: 20, boosts: 0, owned: 0, total: 0, next: null }] } }, {});
  assert.match(html, /costs 20\.0 a day, counted in the node prices/);
});
