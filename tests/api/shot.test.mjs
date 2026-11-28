import { test } from "node:test";
import assert from "node:assert";
import handler from "../../api/shot.mjs";

/*
 * /api/shot photographs a widget for a public URL: it must refuse a malformed request before it
 * starts a browser, and never render the owner-only widgets (the DIFF ledger, SPEKULACE).
 */
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function call(query) {
  const res = { headers: {}, statusCode: 0, body: null, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await handler({ query, headers: { host: "localhost" } }, res);
  return res;
}

test("a missing or malformed shot / farm is a 400, without a browser", async () => {
  assert.strictEqual((await call({ farm: "155498" })).statusCode, 400);
  assert.strictEqual((await call({ farm: "x1", shot: b64({ t: "dash-actions" }) })).statusCode, 400);
  assert.strictEqual((await call({ farm: "155498", shot: "not base64!" })).statusCode, 400);
  assert.strictEqual((await call({ farm: "155498", shot: b64({ t: "../etc" }) })).statusCode, 400);
});

test("owner-only widgets are refused (403)", async () => {
  for (const t of ["inv-repay", "inv-earning", "spec-calendar", "spec-eggs"])
    assert.strictEqual((await call({ farm: "155498", shot: b64({ t }) })).statusCode, 403, t);
});
