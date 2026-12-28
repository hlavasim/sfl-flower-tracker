// 💰 HOME: the money card — income now, what to take out and the next buys of the PLAN page.
import { kpis } from "../ui/viz.mjs";
import { planQuery, fmtF, fmtPay, itemIcon, unmeasured } from "./plan.mjs";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const homeMoney = {
  type: "home-money",
  title: "💰 What to buy next",
  page: "home",
  needs: (farmId) => ({ plan: planQuery(farmId) }),
  // data: { plan }; ctx: { icon(name) → HTML }
  view({ plan: d } = {}, ctx = {}) {
    if (!d) return { empty: "Working out the plan…" };
    return { html: unmeasured(d, "Reload this panel to try again.") + kpis([{ v: `${fmtF(d.earned ?? d.income)} 🌸/day`, l: "income now" }, { v: `${fmtF(d.income * d.share)} 🌸/day`, l: "to take out" }]) +
      `<table class="w-table"><tbody>` + d.plan.slice(0, 5).map((r) => `<tr><td>${itemIcon(ctx, r)} <b>${esc(r.name)}</b></td>` +
        `<td style="text-align:right">${fmtF(r.price)} 🌸</td><td style="text-align:right">+${fmtF(r.gain)} 🌸/day</td><td style="text-align:right">${fmtPay(r.payback)}</td></tr>`).join("") + `</tbody></table>` +
      `<button type="button" class="w-link" onclick="navigateTo('plan')">the whole plan →</button>` };
  },
};
