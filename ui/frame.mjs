// The frame around every panel. Plain HTML with data-frame / data-action attributes (no element ids);
// bindFrames() delegates the events of everything inside a root to one handler.

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// What went wrong, in a few words, from the store's error ("/api/proxy 429", "Failed to fetch"…).
function why(error) {
  const e = String(error || "");
  const code = Number((e.match(/\b([45]\d\d)\b/) || [])[1]);
  if (code === 429) return "rate-limited";
  if (code === 401 || code === 403) return "not allowed";
  if (code === 404) return "not found";
  if (code >= 500) return "server error";
  if (/failed to fetch|network|load failed/i.test(e)) return "offline?";
  return e.length > 40 ? e.slice(0, 40) + "…" : e || "error";
}

// A store entry → the freshness badge: { text, level: loading|ok|stale|error, title? (the tooltip) }.
export function freshness(entry, now = Date.now()) {
  if (!entry) return { text: "loading…", level: "loading" };
  const age = (t) => {
    const min = Math.floor((now - t) / 60_000);
    return min < 1 ? "now" : `${min} min ago`;
  };
  if (entry.status === "ok") return { text: age(entry.asOf), level: "ok" };
  if (entry.stale) return { text: `older data · ${age(entry.asOf)} · ${why(entry.error)}`, level: "stale",
    title: `Showing the last good data (${age(entry.asOf)}); the refresh failed: ${entry.error}` };
  return { text: `failed · ${why(entry.error)}`, level: "error", title: `Could not load: ${entry.error} — press ↻ to try again` };
}

// title, how fresh the data is, ↻ — then the panel's own controls (ui/table.mjs controlsHtml) and its body.
export function renderFrame({ id, title, body, fresh, controls = "" }) {
  const badge = fresh ? `<span class="w-fresh w-fresh-${fresh.level}" title="${esc(fresh.title || fresh.text)}">${esc(fresh.text)}</span>` : "";
  return `<section class="w-frame pixel-panel" data-frame="${esc(id)}">` +
    `<header class="w-head"><span class="w-title">${esc(title)}</span>${badge}` +
    `<button type="button" class="w-btn" data-action="refresh" data-value="" title="reload" aria-label="reload">↻</button></header>` +
    (controls ? `<div class="w-ctl">${controls}</div>` : "") + `<div class="w-body">${body}</div></section>`;
}

// Inputs that report a value (number, range, text, select) act on change, and number / range /
// text also live while typing or dragging (after a short pause, the field keeps the focus across
// the re-render); everything else (buttons, headers, checkboxes) acts on click. handler(frameId, action, value, event).
const VALUE_INPUT = new Set(["number", "range", "text", "select-one"]);
const LIVE_INPUT = new Set(["number", "range", "text"]);
const LIVE_MS = 350;

// The focused control inside a frame, as something that survives a re-render of that frame.
export function focusKey(t) {
  const frame = t && t.closest ? t.closest("[data-frame]") : null;
  if (!frame || !t.dataset || !t.dataset.action) return null;
  return { frame: frame.dataset.frame, action: t.dataset.action };
}
export function refocus(root, key) {
  if (!key || !root || !root.querySelector) return;
  const el = root.querySelector(`[data-frame="${key.frame}"] [data-action="${key.action}"]`);
  if (!el || typeof el.focus !== "function") return;
  el.focus();
  try { if (el.type === "text" && el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* not selectable */ }
}

export function bindFrames(root, handler) {
  const fire = (kind) => (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-action]") : null;
    if (!t) return;
    const isValue = VALUE_INPUT.has(t.type) || t.tagName === "SELECT";
    if ((kind === "change") !== isValue) return;
    const frame = t.closest("[data-frame]");
    if (!frame) return;
    if (kind === "change" && t._wSent === t.value) return;   // already applied while typing
    const key = isValue ? focusKey(t) : null;
    handler(frame.dataset.frame, t.dataset.action, isValue ? t.value : (t.dataset.value ?? ""), e);
    if (key) refocus(root, key);
  };
  const timers = new Map();   // "frame|action" → pending live update
  const onInput = (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-action]") : null;
    if (!t || !LIVE_INPUT.has(t.type)) return;
    const key = focusKey(t);
    if (!key) return;
    const k = key.frame + "|" + key.action;
    clearTimeout(timers.get(k));
    timers.set(k, setTimeout(() => {
      timers.delete(k);
      t._wSent = t.value;
      handler(key.frame, key.action, t.value, e);
      refocus(root, key);
    }, LIVE_MS));
  };
  const onClick = fire("click"), onChange = fire("change");
  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("input", onInput);
  return () => { root.removeEventListener("click", onClick); root.removeEventListener("change", onChange); root.removeEventListener("input", onInput); };
}
