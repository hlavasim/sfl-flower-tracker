import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { farmTimers, groupTimers } from "../../core/engine/farm-timers.mjs";

/*
 * The phone widget's countdowns (core/engine/farm-timers.mjs): every one must be the game's own
 * reading of the farm, so these compare against the game's helpers where it has them, and pin the
 * inline UI maths copied from the game (hive full time, pet neglect day, daily resets) where not.
 */
const G = await import("../../core/game-sim/game.bundle.mjs");
const wrap = JSON.parse(readFileSync(new URL("../fixtures/farm-155498.json", import.meta.url)));
const base = wrap.farm || wrap;
const NOW = Date.UTC(2026, 10, 2, 12);
const DAY = 86400000, HOUR = 3600000;
const clone = () => JSON.parse(JSON.stringify(base));
const rows = (farm, opts = {}) => farmTimers(farm, G, { now: NOW, ...opts });

test("the fixture farm gives timers in many categories, each with a time and an icon", () => {
  const t = rows(clone());
  assert.ok(t.timers.length > 10, `${t.timers.length} timers`);
  assert.ok(t.timers.every((r) => Number.isFinite(r.readyAt) && r.icon && r.cat && r.count >= 1));
  const cats = new Set(t.timers.map((r) => r.cat));
  for (const c of ["cooking", "power", "daily"]) assert.ok(cats.has(c), `${c} listed`);
  assert.ok(t.help.limit >= 5 && Number.isFinite(t.help.total));
});

test("cooking times are the game's live queue times (getCookingQueueReadyAts), not the stored ones", () => {
  const farm = clone();
  const t = rows(farm);
  const s = G.makeGame(farm);
  const want = [];
  for (const b of ["Fire Pit", "Kitchen", "Bakery", "Deli", "Smoothie Shack"])
    for (const bld of s.buildings[b] || []) if ((bld.crafting || []).length)
      want.push(...G.getCookingQueueReadyAts({ crafting: bld.crafting, game: s, oil: G.getCookingOil({ building: bld, buildingName: b }) }));
  const got = t.timers.filter((r) => r.cat === "cooking" && r.note !== "Fish Market").map((r) => r.readyAt);
  assert.ok(want.length > 0, "the fixture cooks something");
  assert.deepEqual([...got].sort(), [...new Set(want)].sort());
});

test("a hive is full when 24 h of honey is made, at its current speed (Beehive.tsx)", () => {
  const farm = clone();
  const id = Object.keys(farm.beehives)[0];
  farm.beehives = { [id]: { ...farm.beehives[id], swarm: false,
    honey: { produced: 12 * HOUR, updatedAt: NOW },
    flowers: [{ id: "x", attachedAt: NOW - HOUR, attachedUntil: NOW + 100 * HOUR, rate: 2 }] } };
  const hive = rows(farm).timers.find((r) => r.cat === "beehive");
  assert.strictEqual(hive.readyAt, NOW + (24 * HOUR - 12 * HOUR) / 2);
});

test("daily things: done today counts to the next 00:00 UTC, not done is ready since today's", () => {
  const farm = clone();
  farm.dailyRewards = { chest: { collectedAt: NOW - HOUR } };
  farm.shipments = { restockedAt: NOW - DAY };
  const t = rows(farm).timers;
  const midnight = Math.floor(NOW / DAY) * DAY;
  assert.strictEqual(t.find((r) => r.name === "Daily Reward").readyAt, midnight + DAY);
  assert.strictEqual(t.find((r) => r.name === "Shipments").readyAt, midnight);
});

test("a pet's neglect alert falls on the day the game starts calling it neglected (isPetNeglected)", () => {
  const farm = clone();
  const [name] = Object.keys(farm.pets.common);
  const pet = farm.pets.common[name];
  pet.experience = 100; pet.cheeredAt = 0; pet.requests = { ...pet.requests, fedAt: NOW - 5 * HOUR };
  const at = rows(farm).alerts.find((a) => a.cat === "pet_neglect" && a.key === name).at;
  assert.strictEqual(G.isPetNeglected(pet, at), true, "neglected at `at`");
  assert.strictEqual(G.isPetNeglected(pet, at - 1), false, "not a moment before");
});

test("a weather item placed inside the house and used up asks to be renewed", () => {
  const farm = clone();
  for (const m of [farm.collectibles, farm.home && farm.home.collectibles]) if (m) delete m["Mangrove"];
  farm.interior = { ground: { collectibles: { Mangrove: [{ id: "m", coordinates: { x: 1, y: 1 }, used: true }] } } };
  const a = rows(farm).alerts.find((x) => x.cat === "weather_protection" && x.name.startsWith("Mangrove"));
  assert.strictEqual(a && a.name, "Mangrove: renew");
});

test("a salt node with a stored charge is ready; an empty one counts to its next charge", () => {
  const farm = clone();
  farm.saltFarm = { level: 1, nodes: {
    a: { createdAt: 1, salt: { storedCharges: 1, nextChargeAt: NOW + HOUR } },
    b: { createdAt: 1, salt: { storedCharges: 0, nextChargeAt: NOW + 2 * HOUR } } } };
  const salt = rows(farm).timers.filter((r) => r.cat === "salt_farm");
  assert.ok(salt.some((r) => r.readyAt <= NOW && r.amount === 1), "the charged node is ready");
  assert.ok(salt.some((r) => r.readyAt === NOW + 2 * HOUR), "the empty one waits for its charge");
});

test("rows of one name a minute apart are one row xN; another building's recipe stays its own", () => {
  const g = groupTimers([
    { cat: "crop", name: "Wheat", readyAt: 1000, count: 1, amount: 2, flower: 0.1 },
    { cat: "crop", name: "Wheat", readyAt: 50000, count: 1, amount: 3, flower: 0.2 },
    { cat: "crop", name: "Wheat", readyAt: 200000, count: 1, amount: 1 },
    { cat: "cooking", name: "Cake", readyAt: 1000, count: 1, note: "Bakery" },
    { cat: "cooking", name: "Cake", readyAt: 1000, count: 1, note: "Kitchen" },
  ]);
  const wheat = g.filter((r) => r.name === "Wheat");
  assert.deepEqual(wheat.map((r) => [r.count, r.amount]), [[2, 5], [1, 1]]);
  assert.strictEqual(wheat[0].flower, 0.3);
  assert.strictEqual(g.filter((r) => r.name === "Cake").length, 2);
});

test("Pet 🍖 counts the pets not fed at all today; one fed once today waits for tomorrow", () => {
  const farm = clone();
  const names = Object.keys(farm.pets.common).slice(0, 2);
  farm.pets.common = Object.fromEntries(names.map((n, i) => [n, { ...farm.pets.common[n], experience: 100,
    requests: { food: ["A", "B", "C"], foodFed: i ? [] : ["A"], fedAt: i ? NOW - DAY : NOW - HOUR } }]));
  farm.pets.nfts = {};
  const feed = rows(farm).timers.filter((r) => r.cat === "pet_feed");
  const midnight = Math.floor(NOW / DAY) * DAY;
  assert.deepStrictEqual(feed.map((r) => [r.readyAt, r.count]).sort(), [[midnight, 1], [midnight + DAY, 1]]);
});
