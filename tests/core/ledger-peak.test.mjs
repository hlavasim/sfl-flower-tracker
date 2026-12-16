import { test } from "node:test";
import assert from "node:assert";
import { ledgerPeakBtc } from "../../core/engine/repay-plan.mjs";

test("ledgerPeakBtc is the running net's high-water mark (the DIFF page's peak), withdrawals first on a day", () => {
  const tx = [
    { tx_date: "2026-01-01", direction: "deposit", btc_amount: "0.2" },
    { tx_date: "2026-02-01", direction: "withdrawal", btc_amount: "0.05" },
    { tx_date: "2026-03-01", direction: "deposit", btc_amount: "0.1" },     // net 0.25 = peak
    // same day: a withdrawal and a re-deposit — withdrawals first, so no 0.30 spike
    { tx_date: "2026-04-01", direction: "deposit", btc_amount: "0.05" },
    { tx_date: "2026-04-01", direction: "withdrawal", btc_amount: "0.05" },
    { tx_date: "2026-05-01", direction: "withdrawal", btc_amount: "0.1" },
  ];
  assert.equal(+ledgerPeakBtc(tx).toFixed(8), 0.25);
});

test("ledgerPeakBtc leaves out the cbBTC rows (they only date on-chain BTC) and is 0 for no ledger", () => {
  assert.equal(ledgerPeakBtc([{ tx_date: "2026-01-01", direction: "deposit", btc_amount: "1", venue: "cbbtc" }]), 0);
  assert.equal(ledgerPeakBtc(null), 0);
});
