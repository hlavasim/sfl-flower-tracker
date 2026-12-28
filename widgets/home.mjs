// 💰 HOME: the money card — income now and the next buys of the ROADMAP plan.
import { kpis } from "../ui/viz.mjs";
import { normRoadmap, fmtFlower, fmtDays } from "./roadmap.mjs";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const homeMoney = {
  type: "home-money",
  title: "💰 What to buy next",
  page: "home",
  needs: (farmId) => ({ roadmap: { res: "roadmap", farm: farmId } }),
  // data: { roadmap }; ctx: { icon(name) → HTML }
  view({ roadmap } = {}, ctx = {}) {
    if (!roadmap || !roadmap.sim) return { empty: "Working out the plan…" };
    const d = normRoadmap(roadmap), sim = d.sim;
    const income = d.startIncome > 0 ? d.startIncome : (d.currentProd || {}).total || 0;
    const next = (sim.timeline || []).filter((t) => t.kind === "econ").slice(0, 4);
    return { html: kpis([{ v: `${fmtFlower(income)}/day`, l: "income now" }, { v: `${fmtFlower(sim.finalRate)}/day`, l: "after the plan" }]) +
      `<table class="w-table"><tbody>` + next.map((t) => `<tr><td>${typeof ctx.icon === "function" ? ctx.icon(t.name) : ""} <b>${esc(t.name)}</b></td>` +
        `<td style="text-align:right">${fmtFlower(t.floor)} 🌸</td><td style="text-align:right">+${fmtFlower(t.marginal)}/day</td><td style="text-align:right">${fmtDays(t.roi)}</td></tr>`).join("") + `</tbody></table>` };
  },
};
