// section=plan — the PLAN page: the money plan (what to buy, in payback order, with a share of the
// income taken out), every resource with what is owned and what is missing, and the skills. It only
// shapes what section=roadmap (run with PLAN_RULE) and section=power computed: one valuation.
import { POWER_CATEGORIES, getCapacityCount } from "../engine/power-helpers.mjs";

export const RED_LINE_YEARS = 5;
// leveling: FLOWER a day spent on XP, off the income before it is split
export const planRule = (share, startCash = 0, leveling = 0) => ({ leveling, withdrawShare: share, maxPaybackDays: RED_LINE_YEARS * 365, byPayback: true, startCash });

export function buildPlanSection(rm, power, farm, share, leveling = null) {
  // the lava pits' daily bill is in the price of the nodes it builds, not in the income: no part of the cards' sum
  const income = rm.startIncome, byCat = {}, lava = -(((rm.currentProd.inputs || []).find((b) => b.cat === "obsidian") || {}).sfl || 0);
  for (const b of rm.currentProd.breakdown) byCat[b.cat] = b.sfl;
  for (const b of rm.currentProd.inputs || []) if (b.cat !== "obsidian") byCat[b.cat] = b.sfl;
  const row = (r, extra) => ({ name: r.name, type: r.type, boost: r.boost || "", price: r.floor, cats: r.cats || [], ...extra });
  // above the line: the plan, in buying order; a bundle is paid back as a whole
  const plan = rm.sim.timeline.filter((t) => t.kind === "econ").map((t, i) => row(t, { n: i + 1, gain: t.gainThen, today: t.marginal,
    payback: t.payback, atDay: t.atDay, rateAfter: t.rateAfter, bundle: t.bundle || 0, swept: t.swept || 0 }));
  // below it: worth something, but slower than the line (at what is owned once the plan is done)
  const below = [], idle = [];
  for (const r of rm.sim.ranked) {
    if (r.status === "beyond") below.push(row(r, { gain: r.gainThen, today: r.value, payback: r.gainThen > 0 ? r.floor / r.gainThen : null }));
    else if (r.status === "conditional") idle.push(row(r, { gain: r.value, reason: r.reason || "", payback: null }));
  }
  below.sort((a, b) => (a.payback ?? Infinity) - (b.payback ?? Infinity));
  // owned items and what each adds now, per category
  const vals = power.boostValues || {}, owned = [], count = {};
  for (const b of power.boostItems) {
    const has = b.has || b.owned;
    for (const c of b.categories || []) { const n = (count[c] ||= { owned: 0, total: 0 }); if (b.type !== "Skill") { n.total++; if (has) n.owned++; } }
    if (!has || b.type === "Skill") continue;
    const parts = (b.categories || []).map((c) => [c, ((vals[c] || {})[b.name] || {}).synergy || 0]).filter(([, v]) => Math.abs(v) > 1e-6);
    owned.push({ name: b.name, type: b.type, boost: b.boost || "", price: b.floor || 0, cats: b.categories || [], gain: parts.reduce((t, [, v]) => t + v, 0), by: Object.fromEntries(parts),
      reason: parts.length ? "" : b.noValueReason || (b.categories || []).map((c) => ((vals[c] || {})[b.name] || {}).zeroReason).find(Boolean) || "" });
  }
  owned.sort((a, b) => b.gain - a.gain);
  const cats = new Set([...Object.keys(byCat), ...(lava > 0 ? ["obsidian"] : []), ...plan.flatMap((r) => r.cats), ...below.flatMap((r) => r.cats), ...owned.filter((r) => r.gain).flatMap((r) => r.cats)]);
  const cards = [...cats].map((id) => {
    const def = POWER_CATEGORIES[id] || {}, mine = (r) => r.cats.includes(id);
    let nodes = 0; try { nodes = getCapacityCount(id, power.capacity) || 0; } catch { /* no node count */ }
    return { id, main: !!def.quantifiable || id === "pets", nodes, perDay: byCat[id] ?? null, ...(id === "obsidian" && lava > 0 ? { inNodes: lava } : {}), boosts: owned.filter(mine).reduce((t, r) => t + (r.by[id] || 0), 0),
      owned: (count[id] || {}).owned || 0, total: (count[id] || {}).total || 0,
      next: plan.find(mine) || below.find(mine) || null };
  });
  const sk = (rm.extras && rm.extras.skills) || { rows: [] };
  const skillCats = new Map(power.boostItems.filter((b) => b.type === "Skill").map((b) => [b.name, b.categories || []]));
  return { income, earned: income + (leveling ? leveling.budget : 0), leveling, share, redYears: RED_LINE_YEARS, balance: parseFloat(farm.balance) || 0, plan, below, idle, owned, cards,
    skills: { rows: sk.rows.map((r) => ({ ...r, cats: skillCats.get(r.name) || [] })), ranks: power.skillRanks || null, freePts: sk.freePts || 0, level: sk.level, sflPerPt: sk.sflPerPt || 0 },
    effUnmeasured: !!rm.effUnmeasured };
}
