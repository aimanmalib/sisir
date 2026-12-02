import { expect, test, type Page } from "@playwright/test";
import { createQorexMock } from "@qorechain/qorex-wallet-mock";
import { CROSS_VM_CALL_TYPE_URL } from "../src/anchor/anchorCall.js";
import { toJson } from "../src/anchor/snapshot.js";
import { E2E_LEDGER, E2E_SEALS, installFakeChain } from "./fake-chain.js";

type Profile = "current" | "planned";

async function open(page: Page, profile: Profile, autoApprove = true) {
  const chain = await installFakeChain(page);
  await page.addInitScript({ content: createQorexMock({ profile, autoApprove }).initScript() });
  await page.goto("/?lang=en");
  return chain;
}

/** Step 1: pick the QoreX connector (RainbowKit also lists the mock under its own EIP-6963 name). */
async function connect(page: Page) {
  const ledger = page.getByRole("region", { name: "Anchor this report" });
  await ledger.getByRole("button", { name: "Connect QoreX" }).click();
  await page.getByTestId("rk-wallet-option-qorex").click();
  await expect(ledger.getByRole("button", { name: /^Connected: / })).toBeVisible();
  return ledger;
}

function contains(haystack: Uint8Array, needle: string): boolean {
  return Buffer.from(haystack).includes(Buffer.from(needle, "utf8"));
}

test("the report slip shows the hashes the CLI computes, before any wallet", async ({ page }) => {
  await open(page, "current");
  const ledger = page.getByRole("region", { name: "Anchor this report" });
  await expect(ledger.getByText("QDayVault_v0_buggy.sol")).toBeVisible();
  await expect(ledger.locator("code").first()).toHaveAttribute("title", /^0x[0-9a-f]{64}$/);
  await expect(page.getByRole("region", { name: "Recent anchors" }).getByText("No anchors yet.")).toBeVisible();
});

test("the signed reports panel reads SisirSeal and says pqcVerify checked each signature", async ({ page }) => {
  const chain = await open(page, "current");
  const seals = page.getByRole("region", { name: "Signed reports" });
  await expect(seals.locator("code.recent__hash").first()).toHaveAttribute("title", E2E_SEALS[0]!.reportHash);
  await expect(seals.getByText("Signature checked on chain by pqcVerify")).toBeVisible();
  await expect(seals.getByText("Nonce 0")).toBeVisible();
  // Accounts and the contract open the testnet explorer, never mainnet.
  const links = page.locator('a[href*="explore.qore.network"]');
  expect(await links.count()).toBeGreaterThan(0);
  for (const href of await links.evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).href))) expect(href).toContain("network=testnet");
  expect(chain.unknown, "JSON-RPC methods the fake chain did not answer").toEqual([]);
});

test("the signed reports panel in Bahasa Melayu", async ({ page }) => {
  await installFakeChain(page);
  await page.goto("/?lang=ms");
  const seals = page.getByRole("region", { name: "Laporan bertandatangan" });
  await expect(seals.getByText("Tandatangan disemak dalam rantaian oleh pqcVerify")).toBeVisible();
});

test("with no QoreX in the browser the ledger shows the main route: one Native transaction, no window", async ({ page }) => {
  const chain = await installFakeChain(page);
  await page.goto("/?lang=en");
  const ledger = page.getByRole("region", { name: "Anchor this report" });
  await expect(ledger.getByRole("heading", { name: "Anchor from QoreX" })).toBeVisible();
  await expect(ledger.getByText(/^QoreX is not in this browser yet/)).toBeVisible();
  await expect(ledger.getByRole("button", { name: "Open window in QoreX" })).toHaveCount(0);
  await page.goto("/?lang=ms");
  await expect(page.getByText(/^QoreX belum ada dalam pelayar ini/)).toBeVisible();
  expect(chain.nativeTxs).toHaveLength(0);
});

/** The Native lane (decision 0015): one hybrid-signed MsgCrossVMCall runs SisirLedger.anchor, with no EVM window. */
async function anchorsThroughNative(page: Page, profile: Profile) {
  const chain = await open(page, profile);
  const ledger = await connect(page);
  const reportHash = await ledger.locator("code").first().getAttribute("title");
  await expect(ledger.getByRole("button", { name: "Open window in QoreX" })).toHaveCount(0);

  // A fresh QoreX account has no ML-DSA-87 key: the page stops before the wallet and offers the key step (decision 0018).
  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await expect(ledger.getByRole("alert")).toContainText("no ML-DSA-87 key on chain yet");
  expect(chain.nativeTxs).toHaveLength(0);
  await ledger.getByRole("button", { name: "Register my key" }).click();
  await expect(ledger.getByText(/^Your ML-DSA-87 key is registered\./)).toBeVisible();
  expect(chain.nativeTxs.some((tx) => contains(tx, "/cosmos.bank.v1beta1.MsgSend"))).toBe(true);
  expect(chain.nativeTxs.filter((tx) => contains(tx, CROSS_VM_CALL_TYPE_URL))).toHaveLength(0);

  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await expect(ledger.getByText(/^Anchored in block \d+\./)).toBeVisible();
  await expect(ledger.getByText("ML-DSA-87 layer: present", { exact: false })).toBeVisible();
  await expect(ledger.getByText(/^The ledger records it for 0x/)).toBeVisible();
  await expect(ledger.getByRole("link", { name: /^Transaction / }).last()).toHaveAttribute("href", /^https:\/\/explore\.qore\.network\/tx\/.+\?network=testnet$/);

  const crossVm = chain.nativeTxs.filter((tx) => contains(tx, CROSS_VM_CALL_TYPE_URL));
  expect(crossVm).toHaveLength(1);
  expect(contains(crossVm[0]!, E2E_LEDGER)).toBe(true);
  expect(chain.nativeTxs.some((tx) => contains(tx, "/qorechain.pqc.v1.MsgOpenEVMWindow"))).toBe(false);
  expect(chain.anchors).toHaveLength(1);
  expect(chain.anchors[0]?.reportHash).toBe(reportHash);
  expect(chain.anchors[0]?.findings).toBe(2);
  const recent = page.getByRole("region", { name: "Recent anchors" });
  await expect(recent.locator("code").first()).toHaveAttribute("title", reportHash ?? "");
  await expect(recent.getByText(/ UTC$/).first()).toBeVisible();
  expect(chain.unknown, "JSON-RPC methods the fake chain did not answer").toEqual([]);
}

test("QoreX today: one hybrid-signed Native call anchors the report, with no EVM window", async ({ page }) => {
  await anchorsThroughNative(page, "current");
});

test("QoreX as announced takes the same Native lane", async ({ page }) => {
  await anchorsThroughNative(page, "planned");
});

/**
 * A QoreX that does not declare `signAndBroadcast` gets the older EVM lane: the hybrid-signed window, then the ledger
 * call as an EVM transaction. The planned profile signs EVM transactions; only the capability is taken away, after the
 * mock has injected itself.
 */
test("a QoreX without the Native capability opens a window, then anchors on the EVM lane", async ({ page }) => {
  const chain = await installFakeChain(page);
  await page.addInitScript({ content: createQorexMock({ profile: "planned" }).initScript() });
  await page.addInitScript(() => {
    const caps = (window as unknown as { qorex?: { native?: { capabilities?: string[] } } }).qorex?.native?.capabilities;
    const at = caps?.indexOf("signAndBroadcast") ?? -1;
    if (!caps || at < 0) throw new Error("e2e: the mock no longer declares signAndBroadcast");
    caps.splice(at, 1);
  });
  await page.goto("/?lang=en");
  const ledger = await connect(page);
  const reportHash = await ledger.locator("code").first().getAttribute("title");

  await ledger.getByRole("button", { name: "Open window in QoreX" }).click();
  await expect(ledger.getByText(/^Window open for 0x/)).toBeVisible();
  await expect(ledger.getByText("ML-DSA-87 layer: present", { exact: false })).toBeVisible();
  // QoreX may register the account's ML-DSA-87 key in a transaction of its own first; one carries the window.
  const windows = chain.nativeTxs.filter((tx) => contains(tx, "/qorechain.pqc.v1.MsgOpenEVMWindow"));
  expect(windows).toHaveLength(1);
  expect(contains(windows[0]!, E2E_LEDGER)).toBe(true);

  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await expect(ledger.getByText(/^Anchored in block \d+\./)).toBeVisible();
  expect(chain.anchors).toHaveLength(1);
  expect(chain.anchors[0]?.reportHash).toBe(reportHash);
  expect(chain.nativeTxs.filter((tx) => contains(tx, CROSS_VM_CALL_TYPE_URL))).toHaveLength(0);
  await expect(page.getByRole("region", { name: "Recent anchors" }).locator("code").first()).toHaveAttribute("title", reportHash ?? "");
  expect(chain.unknown, "JSON-RPC methods the fake chain did not answer").toEqual([]);
});

test("declining in the wallet sends nothing and says so", async ({ page }) => {
  const chain = await open(page, "current", false);
  const ledger = page.getByRole("region", { name: "Anchor this report" });
  await ledger.getByRole("button", { name: "Connect QoreX" }).click();
  await page.getByTestId("rk-wallet-option-qorex").click();
  await page.evaluate(() => (window as unknown as { __qorexMock: { approveNext(): void } }).__qorexMock.approveNext());
  await expect(ledger.getByRole("button", { name: /^Connected: / })).toBeVisible();

  // A fresh account is first sent to the key step (decision 0018); declining that send sends nothing.
  await ledger.getByRole("button", { name: "Anchor this report" }).click();
  await expect(ledger.getByRole("alert")).toContainText("no ML-DSA-87 key on chain yet");
  await ledger.getByRole("button", { name: "Register my key" }).click();
  await page.evaluate(() => (window as unknown as { __qorexMock: { rejectNext(): void } }).__qorexMock.rejectNext());
  await expect(ledger.getByRole("alert").filter({ hasText: "You declined in the wallet" })).toBeVisible();
  expect(chain.nativeTxs).toHaveLength(0);
  expect(chain.nativeTxs.filter((tx) => contains(tx, CROSS_VM_CALL_TYPE_URL))).toHaveLength(0);
  expect(chain.anchors).toHaveLength(0);
});

/** Where the dialog box sits against the viewport, and whether the page scrolls sideways. */
async function dialogFit(page: Page) {
  const box = await page.locator('[data-rk] [role="dialog"] [role="document"] > div > div').first().boundingBox();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { left: box?.x ?? -1, right: (box?.x ?? 0) + (box?.width ?? 0), overflow };
}

test.describe("on a 320 px window with a desktop browser", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("the wallet dialogs fit the screen", async ({ page }) => {
    await open(page, "current");
    const ledger = page.getByRole("region", { name: "Anchor this report" });
    await ledger.getByRole("button", { name: "Connect QoreX" }).scrollIntoViewIfNeeded();
    await ledger.getByRole("button", { name: "Connect QoreX" }).click();
    await expect(page.getByTestId("rk-wallet-option-qorex")).toBeVisible();
    const connectFit = await dialogFit(page);
    expect(connectFit.left, "connect dialog left edge").toBeGreaterThanOrEqual(0);
    expect(connectFit.right, "connect dialog right edge").toBeLessThanOrEqual(320);
    expect(connectFit.overflow).toBe(0);

    await page.getByTestId("rk-wallet-option-qorex").click();
    await ledger.getByRole("button", { name: /^Connected: / }).click();
    await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
    const accountFit = await dialogFit(page);
    expect(accountFit.left, "account dialog left edge").toBeGreaterThanOrEqual(0);
    expect(accountFit.right, "account dialog right edge").toBeLessThanOrEqual(320);
    expect(accountFit.overflow).toBe(0);
  });
});

/** Decision 0019: with the public RPC down, the panels show the host's last good copy with its time, not an error. */
test("with the RPC down the panels show the last saved copy and its time", async ({ page }) => {
  await installFakeChain(page);
  await page.route("https://evm-testnet.qore.host/**", (route) => route.fulfill({ status: 503, body: "down" }));
  const anchor = { account: "0x35D2B041f578b6A627681e2dbc911405aB47d503", reportHash: `0x${"ab".repeat(32)}`, sourceHash: `0x${"cd".repeat(32)}`, findings: 2, blockNumber: 10607876n, timestamp: 1763891820n };
  const seal = { ...anchor, nonce: 0n };
  const body = toJson({ at: "2026-12-02T17:00:00.000Z", lists: { ledger: [anchor], seal: [seal], sealV2: [seal] } });
  await page.route("**/data/chain.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body }));
  await page.goto("/?lang=en");
  const recent = page.getByRole("region", { name: "Recent anchors" });
  await expect(recent.getByText(/^The live chain read failed just now\. This is the copy saved at .*2026, 17:00 UTC\.$/)).toBeVisible({ timeout: 45_000 });
  await expect(recent.locator("code").first()).toHaveAttribute("title", anchor.reportHash);
  await expect(recent.getByText("I could not read the ledger just now.")).toHaveCount(0);
  const signed = page.getByRole("region", { name: "Signed with QoreSign (signArbitrary)" });
  await expect(signed.locator("code.recent__hash").first()).toHaveAttribute("title", anchor.reportHash);
});
