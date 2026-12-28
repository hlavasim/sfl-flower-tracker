/*
 * MONEY PLAN — what the PLAN page's purchases bring over the years: a share of the income is taken
 * out every day, the rest buys the next step; what the next step does not need (`swept`: it waits for
 * Obsidian) is taken out too, and once the list is bought, all of it.
 * Pure arithmetic over the planner's steps ({ atDay, rateAfter, swept }), at today's prices.
 */
export function projectPlan({ startIncome, share, steps }) {
  const segs = [];   // { from, rate, take }: FLOWER/day taken out from day `from`
  const out = Math.min(1, Math.max(0, share));
  let rate = Math.max(0, startIncome || 0), from = 0;
  for (const s of steps || []) {
    if (s.atDay > from) segs.push({ from, rate, take: rate * out + (s.swept || 0) / (s.atDay - from) });
    from = Math.max(from, s.atDay); rate = s.rateAfter;
  }
  segs.push({ from, rate, take: rate });
  // FLOWER taken out by `day`
  const takenBy = (day) => segs.reduce((t, s, i) => t + s.take * Math.max(0, Math.min(day, i + 1 < segs.length ? segs[i + 1].from : Infinity) - s.from), 0);
  const rateAt = (day) => { let r = segs[0].rate; for (const s of segs) if (s.from <= day) r = s.rate; return r; };
  // the day `amount` FLOWER has been taken out (null = never)
  const dayOf = (amount) => {
    if (!(amount > 0)) return 0;
    let got = 0;
    for (let i = 0; i < segs.length; i++) {
      const end = i + 1 < segs.length ? segs[i + 1].from : Infinity, add = segs[i].take * (end - segs[i].from);
      if (segs[i].take > 0 && got + add >= amount) return segs[i].from + (amount - got) / segs[i].take;
      got += segs[i].take > 0 ? add : 0;
    }
    return null;
  };
  return { segs, takenBy, rateAt, dayOf, doneDay: from, finalRate: rate };
}
