import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WIDGETS } from "../../widgets/registry.mjs";
import { planMoney, planCards, planTable, planSkills, planShare, planQuery, groupRows, skillPicks, tierMissing, payTone, fmtPay } from "../../widgets/plan.mjs";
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
  for (const w of [planMoney, planCards, planTable, planSkills]) assert.strictEqual(WIDGETS[w.type], w);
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
  assert.match(planSkills.view({ plan: { ...plan, skills: { ...plan.skills, rows: rows.map((r) => ({ ...r, has: false })), ranks } } }, {}).html, /opens after 3 more points in Crops/);
});

test("small helpers", () => {
  assert.deepEqual([300, 900, 1500, 1826, null].map((d) => payTone(d)), ["ok", "mid", "slow", "bad", "bad"]);
  assert.deepEqual([20, 300, 2920, null].map(fmtPay), ["20 days", "10 months", "8.0 years", "never"]);
  assert.equal(groupRows(plan.plan)[1].lastPay, 900);
  assert.match(homeMoney.view({ plan }, {}).html, /50\.0\/day[\s\S]*Idol/);
  for (const w of [planMoney, planCards, planTable, planSkills, homeMoney]) assert.ok(w.view({}, {}).empty);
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

test("the PLAN page hands the slider's share and a failed load to the widget", () => {
  assert.match(readFileSync(new URL("../../flowers.html", import.meta.url), "utf8"), /share: q\.share, failed: entry && !entry\.data \?/);
});
