import { expect, test, type Page } from "@playwright/test";
import { createQorexMock } from "@qorechain/qorex-wallet-mock";
import { CROSS_VM_CALL_TYPE_URL } from "../src/anchor/anchorCall.js";
import { E2E_SEAL_V2, installFakeChain } from "./fake-chain.js";

/**
 * "Sign and seal with QoreX" (decision 0017). The fake SisirSealV2 checks each signature with real ML-DSA-87 over the
 * QoreSign message, against the canonical key of the mock's account, as pqcVerify does on chain.
 */
async function open(page: Page, profile: "current" | "planned", init?: () => void) {
  const chain = await installFakeChain(page);
  await page.addInitScript({ content: createQorexMock({ profile }).initScript() });
  if (init) await page.addInitScript(init);
  await page.goto("/?lang=en");
  return chain;
}

/** Register the key, then anchor once from QoreX (decision 0018). `connected`: the seal button already connected it. */
async function anchorFirst(page: Page, connected = false) {
  const ledger = page.getByRole("region", { name: "Anchor this report" });
  if (!connected) {
    await ledger.getByRole("button", { name: "Connect QoreX" }).click();
    await page.getByTestId("rk-wallet-option-qorex").click();
  }
  await expect(ledger.getByRole("button", { name: /^Connected: / })).toBeVisible();
  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await ledger.getByRole("button", { name: "Register my key" }).click();
  await expect(ledger.getByText(/^Your ML-DSA-87 key is registered\./)).toBeVisible();
  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await expect(ledger.getByText(/^Anchored in block \d+\./)).toBeVisible();
}

const sealTxs = (txs: Uint8Array[]) => txs.filter((tx) => Buffer.from(tx).includes(Buffer.from(CROSS_VM_CALL_TYPE_URL)) && Buffer.from(tx).includes(Buffer.from(E2E_SEAL_V2)));

test("QoreX signs the report and SisirSealV2 accepts the ML-DSA-87 signature", async ({ page }) => {
  const chain = await open(page, "planned");
  const panel = page.getByRole("region", { name: "Sign the report with your quantum key" });
  const reportHash = await page.getByRole("region", { name: "Anchor this report" }).locator("code").first().getAttribute("title");

  // A fresh account has no key on chain yet: nothing is signed, and the panel says how to get one.
  await panel.getByRole("button", { name: "Sign and seal with QoreX" }).click();
  await expect(panel.getByRole("alert")).toContainText("no registered ML-DSA-87 key");
  expect(sealTxs(chain.nativeTxs)).toHaveLength(0);

  await anchorFirst(page, true);
  await panel.getByRole("button", { name: "Sign and seal with QoreX" }).click();
  await expect(panel.getByText(/^Sealed in block \d+\./)).toBeVisible();
  await expect(panel.getByText(/Signed by 0x.+ with nonce 0\.$/)).toBeVisible();
  expect(chain.seals).toHaveLength(1);
  expect(chain.seals[0]?.reportHash).toBe(reportHash);
  expect(chain.refused).toBe(0);
  expect(sealTxs(chain.nativeTxs)).toHaveLength(1);

  const list = page.getByRole("region", { name: "Signed with QoreSign (signArbitrary)" });
  await expect(list.locator("code.recent__hash").first()).toHaveAttribute("title", reportHash ?? "");
  await expect(list.getByText("Signature checked on chain by pqcVerify")).toBeVisible();
  expect(chain.unknown, "JSON-RPC methods the fake chain did not answer").toEqual([]);
});

test("a forged signature is refused by the simulation and nothing is sent", async ({ page }) => {
  const chain = await open(page, "planned", () => {
    const w = window as unknown as { qorex: { native: { signArbitrary: (...a: unknown[]) => Promise<{ pq: { signature: string } }> } } };
    const real = w.qorex.native.signArbitrary.bind(w.qorex.native);
    w.qorex.native.signArbitrary = async (...a: unknown[]) => {
      const out = await real(...a);
      const bytes = Uint8Array.from(atob(out.pq.signature), (c) => c.charCodeAt(0));
      bytes[100] = bytes[100]! ^ 1;
      out.pq.signature = btoa(String.fromCharCode(...bytes));
      return out;
    };
  });
  await anchorFirst(page);
  const panel = page.getByRole("region", { name: "Sign the report with your quantum key" });
  await panel.getByRole("button", { name: "Sign and seal with QoreX" }).click();
  await expect(panel.getByRole("alert")).toContainText("SisirSealV2 refused the signature");
  expect(chain.refused).toBe(1);
  expect(chain.seals).toHaveLength(0);
  expect(sealTxs(chain.nativeTxs)).toHaveLength(0);
});

test("QoreX today (profile current) refuses signArbitrary, and the panel says so", async ({ page }) => {
  const chain = await open(page, "current");
  await anchorFirst(page);
  const panel = page.getByRole("region", { name: "Sign the report with your quantum key" });
  await panel.getByRole("button", { name: "Sign and seal with QoreX" }).click();
  await expect(panel.getByRole("alert")).toContainText("cannot sign messages yet");
  expect(sealTxs(chain.nativeTxs)).toHaveLength(0);
});

test("the seal panel in Bahasa Melayu", async ({ page }) => {
  await installFakeChain(page);
  await page.goto("/?lang=ms");
  const panel = page.getByRole("region", { name: "Tandatangani laporan dengan kunci kuantum anda" });
  await expect(panel.getByRole("button", { name: "Tandatangan dan meterai dengan QoreX" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Ditandatangani dengan QoreSign (signArbitrary)" })).toBeVisible();
});
