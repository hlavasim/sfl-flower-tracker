/*
 * GET /api/shot?farm=<id>&size=small|medium|large&shot=<base64url JSON {t, s}>
 *   → a PNG of one tracker widget at an iPhone widget's size, for a Scriptable script to show.
 *
 * The page itself draws the widget: flowers.html?page=board&shot=… renders that one widget (type t,
 * its saved settings s) as a glance of the size asked, in an in-memory board, and sets
 * window.__shotReady when its data has arrived. Headless Chromium photographs it at 3× (an
 * iPhone's pixel ratio). Owner-only widgets are not rendered: this URL is public.
 *
 * The CDN keeps a picture 10 minutes (and serves a stale one while a new one renders), so a home
 * screen refreshing every few minutes costs one render per 10 minutes per widget.
 */
// iPhone widget sizes in points; tall = the iOS 26 extra-large portrait widget (2×3 on the home screen)
const SIZES = { small: [170, 170], medium: [364, 170], large: [364, 382], tall: [364, 586] };
const OWNER_ONLY = /^(inv-|spec-)/; // the DIFF investment ledger and SPEKULACE read with the owner key only
const LOCAL_CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";

function parseSpec(raw) {
  if (typeof raw !== "string" || raw.length > 3000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const j = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return j && typeof j.t === "string" && /^[a-z0-9-]{1,40}$/.test(j.t) ? j : null;
  } catch { return null; }
}

async function launch() {
  const puppeteer = (await import("puppeteer-core")).default;
  if (process.env.VERCEL) {
    const chromium = (await import("@sparticuz/chromium")).default;
    const executablePath = await chromium.executablePath();
    // The Lambda Chromium ships no color-emoji font: Noto Color Emoji (OFL, api/fonts) goes into the
    // directory its fontconfig reads (FONTCONFIG_PATH, /tmp/fonts) before the browser starts.
    try {
      const fs = await import("node:fs"), path = await import("node:path"), os = await import("node:os");
      const dir = process.env.FONTCONFIG_PATH || path.join(os.tmpdir(), "fonts");
      const dest = path.join(dir, "NotoColorEmoji.ttf");
      if (!fs.existsSync(dest)) { fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(new URL("./fonts/NotoColorEmoji.ttf", import.meta.url), dest); }
    } catch (e) { console.warn("[shot] emoji font:", e && e.message); }
    return puppeteer.launch({ args: chromium.args, executablePath, headless: true });
  }
  // locally (dev-server.mjs): the installed Chrome
  return puppeteer.launch({ executablePath: process.env.CHROME_PATH || LOCAL_CHROME, headless: true, args: ["--no-sandbox"] });
}

export default async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
  const farm = String(q.farm || "");
  const size = SIZES[q.size] ? q.size : "large";
  const spec = parseSpec(q.shot);
  if (!/^\d{1,20}$/.test(farm) || !spec) { res.statusCode = 400; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ error: "farm and shot are required" })); return; }
  if (OWNER_ONLY.test(spec.t)) { res.statusCode = 403; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ error: "owner-only widget" })); return; }
  // the phone's own widget size in points and its pixel ratio (the script reads them off the device),
  // so the picture is exactly the widget's pixels and iOS never scales it; else the 430-pt iPhone's
  const pt = (v) => (Number.isInteger(Number(v)) && Number(v) >= 100 && Number(v) <= 900 ? Number(v) : 0);
  const w = pt(q.w) || SIZES[size][0], h = pt(q.h) || SIZES[size][1];
  const scale = [1, 2, 3].includes(Number(q.scale)) ? Number(q.scale) : 3;
  const proto = req.headers["x-forwarded-proto"] || (process.env.VERCEL ? "https" : "http");
  const origin = `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
  const page_url = `${origin}/flowers.html?farm=${farm}&page=board&board=__shot&size=${size}&w=${w}&h=${h}&shot=${q.shot}`;
  let browser = null;
  try {
    browser = await launch();
    const page = await browser.newPage();
    await page.setViewport({ width: w + 40, height: h + 40, deviceScaleFactor: scale });
    // clock times in the picture are the phone's (the server runs in UTC): ?tz=, else Prague
    await page.emulateTimezone(typeof q.tz === "string" && /^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$/.test(q.tz) ? q.tz : "Europe/Prague");
    await page.goto(page_url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForFunction("window.__shotReady === true", { timeout: 40000 });
    // item icons and fonts
    await page.waitForNetworkIdle({ idleTime: 400, timeout: 8000 }).catch(() => {});
    const el = await page.$("body.shot .w-board > .w-frame");
    if (!el) throw new Error("the widget did not render");
    const png = await el.screenshot({ type: "png", omitBackground: true });
    res.statusCode = 200;
    res.setHeader("Content-Type", "image/png");
    // a widget asks every ~5 minutes: the CDN answers repeats within 2 minutes, never older than 3
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120, stale-while-revalidate=60");
    res.end(Buffer.from(png));
  } catch (e) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ error: String((e && e.message) || e) }));
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
