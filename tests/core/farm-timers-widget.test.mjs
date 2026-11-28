import { test } from "node:test";
import assert from "node:assert";
import { farmTimers, farmTimerRows } from "../../widgets/farm-timers.mjs";
import { renderLook, looksFor } from "../../ui/glance-templates.mjs";

// 🌸 Farm (widgets/farm-timers.mjs): the iPhone card over section=widget's timers.
const NOW = Date.UTC(2026, 10, 28, 18);
const MIN = 60000;
const t = (cat, name, readyAt, extra = {}) => ({ cat, name, icon: "•", readyAt, count: 1, ...extra });
const timers = [
  t("stone", "Stone Rock", NOW + 10 * MIN, { count: 15, amount: 50, flower: 1.1 }),
  t("stone", "Reinforced Stone Rock", NOW + 10 * MIN + 30000, { amount: 54, flower: 1.2 }),
  t("chickenLove", "Chicken love", NOW - MIN),
  t("crafting", "Cluck Doll", NOW - 5 * MIN),
  t("oil", "Oil Reserve", NOW - 30 * 3600000),
];

test("one line per resource, love hidden, every ready row (a day-old one too), weather gaps as rows", () => {
  const alerts = [{ cat: "weather_protection", name: "Mangrove: renew", icon: "🌪️" }, { cat: "pet_neglect", name: "Burro" }];
  const { ready, running, list } = farmTimerRows([...timers, t("crop", "Wheat", NOW - 2 * MIN), t("crop", "Kale", NOW - 8 * 86400000)], NOW, { alerts });
  assert.deepStrictEqual(ready.map((r) => r.name), ["Oil", "Cluck Doll", "Wheat", "Mangrove: renew"], "the love row and the week-old row are off");
  assert.deepStrictEqual(running.map((r) => [r.name, r.count, r.amount, r.flower]), [["Stone", 16, 104, 2.3]]);
  assert.strictEqual(list.length, 5);
});

test("its natural look is the farm card: ring, tally, READY and the countdown over the clock time", () => {
  const m = farmTimers.glanceModel({ w: { timers } }, { now: NOW });
  assert.ok(looksFor(m).includes("timers-4"));
  const html = renderLook(m, "timers-4", { now: NOW }).html;
  assert.match(html, /2 ready<\/b> · 1 running/);
  assert.match(html, /READY/);
  assert.match(html, /data-at="\d+">10m</);
  assert.match(html, /2\.30&nbsp;🌸/, "a space between the amount and the flower");
});

test("the last minute of a countdown is in seconds; before that minutes", async () => {
  const { countdown } = await import("../../ui/glance-templates.mjs");
  assert.strictEqual(countdown(NOW + 45000, NOW), "45s");
  assert.strictEqual(countdown(NOW + 60000, NOW), "1m");
  assert.strictEqual(countdown(NOW + 90 * 60000, NOW), "1h 30m");
  assert.strictEqual(countdown(NOW - 1, NOW), "Ready");
});
