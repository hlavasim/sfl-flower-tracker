/*
 * MONEY PLAN — what the PLAN page's purchases bring over the years: a share of the income is taken
 * out every day, the rest buys the next step. What the next step does not need (`swept`: it waits for
 * Obsidian), and all of the rest once the list is bought, is SPARE: counted apart, never as taken out,
 * so the share alone decides how fast the money comes out.
 * Pure arithmetic over the planner's steps ({ atDay, rateAfter, swept }), at today's prices.
 */
export function projectPlan({ startIncome, share, steps }) {
  const segs = [];   // { from, rate, take, spare }: FLOWER/day taken out and left with nothing to buy, from day `from`
  const out = Math.min(1, Math.max(0, share));
  let rate = Math.max(0, startIncome || 0), from = 0;
  for (const s of steps || []) {
    if (s.atDay > from) segs.push({ from, rate, take: rate * out, spare: (s.swept || 0) / (s.atDay - from) });
    from = Math.max(from, s.atDay); rate = s.rateAfter;
  }
  segs.push({ from, rate, take: rate * out, spare: rate * (1 - out) });
  // FLOWER taken out / left over by `day`
  const sumBy = (key) => (day) => segs.reduce((t, s, i) => t + s[key] * Math.max(0, Math.min(day, i + 1 < segs.length ? segs[i + 1].from : Infinity) - s.from), 0);
  const rateAt = (day) => { let r = segs[0].rate; for (const s of segs) if (s.from <= day) r = s.rate; return r; };
  // the day `amount` FLOWER has been taken out (null = never); withSpare: the left-over money taken out too
  const dayOf = (amount, withSpare = false) => {
    if (!(amount > 0)) return 0;
    let got = 0;
    for (let i = 0; i < segs.length; i++) {
      const end = i + 1 < segs.length ? segs[i + 1].from : Infinity, take = segs[i].take + (withSpare ? segs[i].spare : 0), add = take * (end - segs[i].from);
      if (take > 0 && got + add >= amount) return segs[i].from + (amount - got) / take;
      got += take > 0 ? add : 0;
    }
    return null;
  };
  return { segs, takenBy: sumBy("take"), spareBy: sumBy("spare"), rateAt, dayOf, doneDay: from, finalRate: rate };
}
