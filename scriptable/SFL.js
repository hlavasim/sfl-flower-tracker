// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: yellow; icon-glyph: seedling;
/*
 * SFL — the farm's "what's ready" on the iPhone home screen (Scriptable).
 *
 * A thin client of the tracker: every time, yield and value comes computed from
 * https://sunflower.sajmonium.quest/api/compute?farm=<id>&section=widget — the game's own
 * readiness code run on the server (core/engine/farm-timers.mjs, harvest-sim.mjs). This file only
 * picks what to show, lays it out and schedules the notifications. No game API key, no game maths.
 *
 * Tap the widget → Scriptable opens this script → the large table, fresh.
 * Source of truth: sfl-flower-tracker/scriptable/SFL.js (copied to iCloud Scriptable).
 */

const CONFIG = {
  FARM_ID: "155498",
  API: "https://sunflower.sajmonium.quest",
  theme: "dark", // "dark" | "light"
  notifications: true,
  lookaheadHours: 10, // ready notifications are scheduled this far ahead
  // Category switches: the keys are the API rows' `cat`.
  show: {
    tree: true, stone: true, iron: true, gold: true, crimstone: true, sunstone: true, oil: true, lava_pit: true,
    crop: true, fruit: true, flower: true, greenhouse: true, mushroom: true, beehive: true,
    chicken: true, cow: true, sheep: true, pig: true,
    chickenLove: false, cowLove: false, sheepLove: false, pigLove: false,
    cooking: true, crafting: true, composter: true, crop_machine: true, crab_trap: true, cave: true,
    aging_shed: true, salt_farm: true, land_expansion: true,
    power: true, boosts: true, weather_protection: true, floating_island: true,
    daily: true, vip_chest: true, bud_box: true, help_limit: true,
    pet_feed: true, pet_caress: false,
  },
  // Footer icons and their notifications.
  alerts: { sick_animal: true, trades: true, social_projects: true, pet_neglect: true, power_soon: true, floating_totem: true, weather_protection: true },
};

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const CACHE_FILE = "sfl-widget-cache.json";
const FRESH_MS = 4 * MIN; // a widget refresh inside this reuses the last answer
const KC = { help: "sfl2_help_baseline", seen: "sfl2_alerts_seen", weatherSeen: "sfl2_weather_seen", totemSent: "sfl2_totem_sent" };

// ── storage ────────────────────────────────────────────────────────────────
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
function kcGet(key, fallback) {
  try { return Keychain.contains(key) ? JSON.parse(Keychain.get(key)) : fallback; } catch (e) { return fallback; }
}
function kcSet(key, value) {
  try { Keychain.set(key, JSON.stringify(value)); } catch (e) { console.warn(`Keychain ${key}: ${e}`); }
}
function readCache() {
  try { return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null; } catch (e) { return null; }
}

// ── data ───────────────────────────────────────────────────────────────────
async function loadData(force) {
  const cached = readCache();
  if (!force && cached && Date.now() - cached.fetchedAt < FRESH_MS) return cached;
  try {
    const r = new Request(`${CONFIG.API}/api/compute?farm=${CONFIG.FARM_ID}&section=widget`);
    r.timeoutInterval = 25;
    const json = await r.loadJSON();
    const d = json && json.data;
    if (!d || !Array.isArray(d.timers)) throw new Error((d && d.error) || (json && json.error) || "no timers in the answer");
    const out = { fetchedAt: Date.now(), farmFetchedAt: Date.parse(json.farmFetchedAt) || Date.now(), data: d };
    fm.writeString(cachePath, JSON.stringify(out));
    return out;
  } catch (e) {
    console.error(`API: ${e}`);
    if (cached) return { ...cached, error: String(e) };
    return { fetchedAt: 0, data: null, error: String(e) };
  }
}

const dayStart = (ms) => Math.floor(ms / DAY) * DAY;

// Helps given today: the farm only has the lifetime count, so the day's first count is kept here.
function helpRow(help, now) {
  if (!help || !CONFIG.show.help_limit) return null;
  const today = new Date(now).toISOString().slice(0, 10);
  let b = kcGet(KC.help, null);
  if (!b || b.date !== today) b = { date: today, baseline: b && b.lastKnown != null ? b.lastKnown : help.total };
  b.lastKnown = help.total;
  kcSet(KC.help, b);
  const left = help.limit - Math.max(0, help.total - b.baseline);
  return left > 0 ? { cat: "help_limit", name: "Helps left", icon: "🤝", readyAt: dayStart(now), count: left } : null;
}

// Weather gaps have no time of their own: a gap is "ready" since this widget first saw it.
function weatherRows(alerts, now) {
  if (!CONFIG.show.weather_protection) return [];
  const gaps = alerts.filter((a) => a.cat === "weather_protection");
  const seen = kcGet(KC.weatherSeen, {});
  const next = {};
  for (const a of gaps) next[a.key] = seen[a.key] || now;
  kcSet(KC.weatherSeen, next);
  return gaps.map((a) => ({ cat: "weather_protection", name: a.name, icon: a.icon, readyAt: next[a.key], count: 1 }));
}

// Resource nodes show as one line per resource ("Stone", not Stone Rock + Reinforced Stone Rock):
// rows of one resource ready within a minute merge, counts, yields and values added up.
const RESOURCE = { tree: "Tree", stone: "Stone", iron: "Iron", gold: "Gold", crimstone: "Crimstone", sunstone: "Sunstone", oil: "Oil" };
function byResource(rows) {
  const out = [], open = {};
  for (const r of [...rows].sort((a, b) => a.readyAt - b.readyAt)) {
    const label = RESOURCE[r.cat];
    if (!label) { out.push(r); continue; }
    const g = open[r.cat];
    if (g && r.readyAt - g.readyAt <= MIN) {
      g.count += r.count;
      for (const k of ["amount", "flower", "czk"]) if (r[k] != null) g[k] = +((g[k] || 0) + r[k]).toFixed(4);
      continue;
    }
    const row = { ...r, name: label };
    out.push(row); open[r.cat] = row;
  }
  return out;
}

function buildRows(d, now) {
  const rows = byResource(d.timers.filter((t) => CONFIG.show[t.cat]));
  const h = helpRow(d.help, now);
  if (h) rows.push(h);
  rows.push(...weatherRows(d.alerts || [], now));
  return rows
    .filter((r) => now - r.readyAt < 7 * DAY)
    // ready first (longest-waiting first), then soonest
    .sort((a, b) => (a.readyAt <= now) !== (b.readyAt <= now) ? (a.readyAt <= now ? -1 : 1) : a.readyAt - b.readyAt);
}

// What the footer flags: [icon, colour, on].
function statusIcons(d, rows, now) {
  const alerts = d.alerts || [];
  const has = (cat) => alerts.some((a) => a.cat === cat);
  const on = CONFIG.alerts;
  return [
    ["⚡", "#FFD700", on.power_soon && d.timers.some((t) => t.cat === "power" && t.name !== "Tree Blitz" && t.readyAt - now < 8 * HOUR)],
    ["💀", "#FF4444", on.pet_neglect && alerts.some((a) => a.cat === "pet_neglect" && a.at - now < 8 * HOUR)],
    ["👷", "#00BFFF", on.social_projects && has("social_projects")],
    ["💰", "#9B59B6", on.trades && has("trades")],
    ["🤢", "#FF6B35", on.sick_animal && has("sick_animal")],
    ["🏝️", "#30D158", on.floating_totem && d.floating && d.floating.totems.length > 0 && d.floating.windows.some((w) => w.startAt <= now && now <= w.endAt)],
  ].filter((x) => x[2]);
}

// ── formatting ─────────────────────────────────────────────────────────────
const fmtNum = (x) => (x >= 100 ? Math.round(x).toString() : x >= 10 ? x.toFixed(0) : x.toFixed(1));
function valueTag(r) {
  if (r.flower == null) return "";
  const kc = r.czk != null ? ` ${Math.abs(r.czk) < 10 ? r.czk.toFixed(1) : Math.round(r.czk)}Kč` : "";
  return ` (${r.flower.toFixed(2)}🌸${kc})`;
}
const SEASON = { spring: "🌸", summer: "☀️", autumn: "🍂", winter: "❄️" };
const EVENT = { greatFreeze: "❄️", fishFrenzy: "🐟", sunshower: "🌦️", doubleDelivery: "📦", fullMoon: "🌕", tsunami: "🌊", insectPlague: "🐛", bountifulHarvest: "🌾", tornado: "🌪️" };

function theme() {
  return CONFIG.theme === "light"
    ? { bg: "#F2F2F7", alt: "#E5E5EA", text: "#000000", dim: "#6C6C70", ready: "#008000", old: "#CC0000", soon: "#B8860B" }
    : { bg: "#1C1C1E", alt: "#252525", text: "#E5E5E7", dim: "#8E8E93", ready: "#30D158", old: "#FF453A", soon: "#FFD60A" };
}

// ── widget ─────────────────────────────────────────────────────────────────
function layout(family) {
  const compact = !(Device.screenScale() >= 3 && Device.screenSize().width >= 402);
  const rows = family === "large" || family === "extraLarge" ? 21 : 9;
  return { family, small: family === "small", maxRows: rows - (compact ? 1 : 0),
    nameW: family === "small" ? 95 : compact ? 184 : 214, countW: 62, timeW: family === "small" ? 55 : 66 };
}

function pickRows(rows, L, now) {
  // a row ready for a day or more is clutter: small/medium hide them, large keeps the two newest
  const old = rows.filter((r) => now - r.readyAt >= DAY);
  const keepOld = L.family === "large" || L.family === "extraLarge" ? old.slice(-2) : [];
  return rows.filter((r) => now - r.readyAt < DAY || keepOld.includes(r)).slice(0, L.maxRows);
}

function createWidget(store, family) {
  const now = Date.now();
  const C = theme(), L = layout(family);
  const w = new ListWidget();
  w.backgroundColor = new Color(C.bg);
  w.setPadding(8, 0, 6, 0);
  w.url = URLScheme.forRunningScript();
  const d = store.data;
  if (!d) {
    const t = w.addText(store.error ? `No data: ${store.error}` : "Loading…");
    t.textColor = new Color(C.dim); t.font = Font.systemFont(11);
    return w;
  }
  const all = buildRows(d, now);
  const shown = pickRows(all, L, now);
  if (!shown.length) { const t = w.addText("Nothing running."); t.textColor = new Color(C.dim); t.font = Font.systemFont(12); }
  const fs = L.small ? 10 : 12;
  shown.forEach((r, i) => {
    const row = w.addStack();
    row.layoutHorizontally(); row.centerAlignContent();
    row.backgroundColor = new Color(i % 2 ? C.bg : C.alt);
    row.setPadding(1, 12, 1, 8);
    const left = row.addStack(); left.layoutHorizontally(); left.size = new Size(L.nameW, 0); left.centerAlignContent();
    const ic = left.addText(`${r.icon} `); ic.font = Font.systemFont(fs - 2);
    const nm = left.addText(`${r.name}${L.small && r.count > 1 ? ` x${r.count}` : ""}${L.small ? "" : valueTag(r)}${r.note === "🐝" ? " 🐝" : ""}`);
    nm.font = Font.mediumMonospacedSystemFont(fs); nm.textColor = new Color(C.text); nm.lineLimit = 1; nm.minimumScaleFactor = 0.6;
    left.addSpacer(); // a fixed-width stack centres its content: the spacer keeps the name left-aligned
    if (!L.small) {
      const mid = row.addStack(); mid.layoutHorizontally(); mid.size = new Size(L.countW, 0); mid.centerAlignContent();
      const cnt = mid.addText(r.count > 1 ? `x${r.count}` : ""); cnt.font = Font.mediumMonospacedSystemFont(fs); cnt.textColor = new Color(C.text);
      if (r.amount != null && r.amount > 0) { const y = mid.addText(` ${fmtNum(r.amount)}`); y.font = Font.mediumMonospacedSystemFont(Math.max(7, fs - 3)); y.textColor = new Color(C.dim); }
      mid.addSpacer();
    }
    row.addSpacer();
    const left_ms = r.readyAt - now;
    const tm = row.addDate(new Date(r.readyAt));
    tm.applyTimerStyle(); tm.rightAlignText(); tm.lineLimit = 1; tm.minimumScaleFactor = 0.6;
    tm.font = Font.mediumMonospacedSystemFont(fs);
    tm.textColor = new Color(left_ms <= -DAY ? C.old : left_ms <= 0 ? C.ready : left_ms <= HOUR ? C.soon : C.text);
  });
  w.addSpacer();
  // footer: season · last update · flags
  const f = w.addStack(); f.layoutHorizontally(); f.centerAlignContent(); f.setPadding(0, 12, 0, 8);
  const s = d.season || {};
  const se = f.addText(`${SEASON[s.season] || ""}${(s.events || []).map((e) => EVENT[e] || "").join("")}`); se.font = Font.systemFont(9);
  f.addSpacer();
  const sym = SFSymbol.named("arrow.clockwise"); sym.applyFont(Font.systemFont(8));
  const im = f.addImage(sym.image); im.imageSize = new Size(8, 8); im.tintColor = new Color(store.error ? C.old : C.dim);
  f.addSpacer(3);
  const ago = f.addDate(new Date(store.farmFetchedAt || store.fetchedAt)); ago.applyTimerStyle();
  ago.font = Font.systemFont(9); ago.textColor = new Color(store.error ? C.old : C.dim); ago.lineLimit = 1;
  f.addSpacer();
  for (const [icon, color] of statusIcons(d, all, now)) { const t = f.addText(icon); t.font = Font.systemFont(9); t.textColor = new Color(color); }
  // the next refresh: in 5 minutes, or just after the next shown row turns ready
  const nextReady = shown.map((r) => r.readyAt).filter((t) => t > now).sort((a, b) => a - b)[0];
  const wait = Math.min(5 * MIN, Math.max(MIN, nextReady ? nextReady - now + 5000 : 5 * MIN));
  w.refreshAfterDate = new Date(now + wait);
  return w;
}

// ── notifications ──────────────────────────────────────────────────────────
async function notify(title, body, id, at) {
  const n = new Notification();
  n.identifier = id; n.title = title; n.body = body; n.threadIdentifier = "sfl";
  if (at) n.setTriggerDate(new Date(at));
  await n.schedule();
}

async function manageNotifications(d) {
  const pending = await Notification.allPending();
  const ours = pending.filter((n) => (n.identifier || "").startsWith("sfl"));
  if (!CONFIG.notifications) { await Notification.removePending(ours.map((n) => n.identifier)); return; }
  const now = Date.now();
  // Ready notifications: what turns ready in the lookahead, a group per minute.
  const upcoming = buildRows(d, now).filter((r) => r.readyAt > now && r.readyAt - now <= CONFIG.lookaheadHours * HOUR && r.cat !== "help_limit");
  const groups = [];
  for (const r of upcoming) {
    const g = groups.find((x) => r.readyAt - x.at <= MIN && r.readyAt >= x.at);
    if (g) g.rows.push(r); else groups.push({ at: r.readyAt, rows: [r] });
  }
  const want = new Map(groups.map((g) => [`sfl_ready_${Math.floor(g.at / 1000)}`, g]));
  const stale = ours.filter((n) => n.identifier.startsWith("sfl_ready_") && !want.has(n.identifier)).map((n) => n.identifier);
  if (stale.length) await Notification.removePending(stale);
  const have = new Set(ours.map((n) => n.identifier));
  for (const [id, g] of want) {
    if (have.has(id)) continue;
    const parts = g.rows.map((r) => `${r.icon} ${r.name}${r.count > 1 ? ` x${r.count}` : ""}${r.note === "expires" ? " expires" : ""}`);
    await notify("🌸 Ready on the farm", parts.join(", "), id, g.at);
  }
  // Power and pet-neglect warnings, 8 h ahead.
  const warn = new Map();
  if (CONFIG.alerts.power_soon) for (const t of d.timers) if (t.cat === "power" && t.name !== "Tree Blitz" && t.readyAt - now > 8 * HOUR && t.readyAt - now <= 10 * HOUR)
    warn.set(`sfl_power_${t.name}`, ["⚡ Power soon", `${t.name} in under 8 h`, t.readyAt - 8 * HOUR]);
  if (CONFIG.alerts.pet_neglect) for (const a of d.alerts || []) if (a.cat === "pet_neglect" && a.at - now > 8 * HOUR && a.at - now <= 10 * HOUR)
    warn.set(`sfl_neglect_${a.name}`, ["💀 Pet neglect", `${a.name} is neglected in under 8 h — feed or cheer it`, a.at - 8 * HOUR]);
  const staleWarn = ours.filter((n) => /^sfl_(power|neglect)_/.test(n.identifier) && !warn.has(n.identifier)).map((n) => n.identifier);
  if (staleWarn.length) await Notification.removePending(staleWarn);
  for (const [id, [title, body, at]] of warn) if (!have.has(id)) await notify(title, body, id, at);
  // New alerts: notified once when they first appear.
  const seen = new Set(kcGet(KC.seen, []));
  const now_alerts = (d.alerts || []).filter((a) => ["sick_animal", "trades", "social_projects", "weather_protection"].includes(a.cat) && CONFIG.alerts[a.cat]);
  const fresh = now_alerts.filter((a) => !seen.has(`${a.cat}|${a.key}`));
  const TITLES = { sick_animal: "🤢 Animal sick", trades: "💰 Trade done", social_projects: "👷 Village project full", weather_protection: "⛈️ Weather protection missing" };
  for (const cat of Object.keys(TITLES)) {
    const xs = fresh.filter((a) => a.cat === cat);
    if (xs.length) await notify(TITLES[cat], xs.map((a) => a.name + (a.note ? ` (${a.note})` : "")).join(", "), `sfl_alert_${cat}_${now}`);
  }
  kcSet(KC.seen, now_alerts.map((a) => `${a.cat}|${a.key}`));
  // Floating Island: an open window with a totem in the shop, once per window.
  const fl = d.floating;
  if (CONFIG.alerts.floating_totem && fl && fl.totems.length) {
    const open = fl.windows.find((w) => w.startAt <= now && now <= w.endAt);
    const sent = kcGet(KC.totemSent, []).filter((t) => now - t < 2 * DAY);
    if (open && !sent.includes(open.startAt)) {
      const until = new Date(open.endAt).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" });
      const items = fl.totems.map((t) => `${t.name} (${Object.entries(t.cost).map(([k, v]) => `${v} ${k}`).join(", ")})`).join(", ");
      await notify(`🏝️ Floating Island: ${fl.totems.map((t) => t.name).join(", ")}`, `${items} · open until ${until} · you have ${fl.loveCharms} Love Charm`, `sfl_totem_${open.startAt}`);
      sent.push(open.startAt);
    }
    kcSet(KC.totemSent, sent);
  }
}

// ── main ───────────────────────────────────────────────────────────────────
const inWidget = config.runsInWidget;
const store = await loadData(!inWidget);
if (store.data) {
  try { await manageNotifications(store.data); } catch (e) { console.error(`notifications: ${e}`); }
}
const widget = createWidget(store, inWidget ? config.widgetFamily : "large");
if (inWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
