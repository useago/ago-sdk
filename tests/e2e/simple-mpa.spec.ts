import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";

// examples/simple-mpa: a multi-page shop where every link reloads the page,
// against the scripted mock backend (examples/simple-mpa/mock-backend.mjs).
const SITE = "http://127.0.0.1:4791/examples/simple-mpa/";
const MOCK = "http://127.0.0.1:4792";

const TOUR_PAGES = ["velos/", "velos/ville/", "velos/gravel/"];
/** Every sentence the agent says during the tour, in order. */
const TOUR_TEXT = [
  "Je vous emmène voir nos vélos.",
  "Voici toute la gamme. Regardons d'abord le vélo de ville.",
  "Le Lyon coûte 649 €, idéal pour la ville. Passons au gravel.",
  "Le Vercors coûte 1 290 €.",
  "Fin de la visite.",
];

type MockState = {
  streamsCutBeforeEnd: number;
  submits: number;
  continues: number;
  refusedContinues: number;
  navigations: string[];
};

async function mockState(): Promise<MockState> {
  return (await fetch(`${MOCK}/__mock/state`)).json() as Promise<MockState>;
}

/** What the visitor sees in the panel. */
function panel(page: Page) {
  return page.evaluate(() => {
    const wrap = document.querySelector<HTMLElement>(".ago-chat-widget-bubble");
    const list = wrap?.querySelector<HTMLElement>("[aria-busy]");
    const t = (window as unknown as { __agoT?: Record<string, number> }).__agoT ?? {};
    return {
      open: !!wrap && getComputedStyle(wrap).display !== "none",
      text: wrap?.querySelector<HTMLElement>(".ago-chat-widget__main")?.innerText.replace(/\s+/g, " ") ?? "",
      draft: wrap?.querySelector("textarea")?.value ?? "",
      scrollTop: list ? Math.round(list.scrollTop) : null,
      teaser: !!document.querySelector(".ago-chat-widget-teaser"),
      // Timeline of this document (see the init script below).
      panelVisibleAt: t.panelVisible ?? null,
      transcriptAt: t.transcript ?? null,
      fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await fetch(`${MOCK}/__mock/reset`, { method: "POST" });
  // Record, per document, when the panel and the transcript showed up and
  // when the first contentful paint happened.
  await page.addInitScript(() => {
    const t: Record<string, number> = {};
    (window as unknown as { __agoT: typeof t }).__agoT = t;
    new MutationObserver(() => {
      const wrap = document.querySelector<HTMLElement>(".ago-chat-widget-bubble");
      if (!wrap) return;
      const now = performance.now();
      if (t.panelVisible === undefined && getComputedStyle(wrap).display !== "none") t.panelVisible = now;
      if (t.transcript === undefined && wrap.innerText.includes("Fais-moi la visite")) t.transcript = now;
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
});

test("the agent walks the visitor across three pages without losing a word", async ({ page }) => {
  // Playwright's DevTools connection disables prerendering anyway; the
  // prerender path has its own test below.
  await page.goto(`${SITE}?backend=${MOCK}&smooth=0`);
  await page.click(".ago-chat-widget-launcher");
  const composer = page.locator(".ago-chat-widget-bubble textarea").first();
  await composer.fill("Fais-moi la visite");
  await composer.press("Enter");

  for (const target of TOUR_PAGES) {
    await page.waitForURL((url) => url.pathname.endsWith(`/simple-mpa/${target}`));
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
    const seen = await panel(page);
    // Back in the same state before the first paint: open, with the transcript.
    expect(seen.open, `panel open on ${target}`).toBe(true);
    expect(seen.panelVisibleAt, `panel shown on ${target}`).not.toBeNull();
    expect(seen.transcriptAt, `transcript shown on ${target}`).not.toBeNull();
    expect(seen.fcp).not.toBeNull();
    expect(seen.panelVisibleAt!).toBeLessThanOrEqual(seen.fcp!);
    expect(seen.transcriptAt!).toBeLessThanOrEqual(seen.fcp!);
    expect(seen.teaser).toBe(false);
  }

  // The turn resumed on its own on every page and finished.
  await expect(page.locator(".ago-chat-widget-bubble")).toContainText("Fin de la visite.", { timeout: 15_000 });
  await expect(page.locator(".ago-chat-widget-bubble")).toContainText("Ajouter le Vercors au panier");
  const { text, open } = await panel(page);
  expect(open).toBe(true);
  for (const sentence of TOUR_TEXT) expect(text).toContain(sentence);

  // No answer was cut: every stream ran to its end, every result was submitted
  // before the page left, and every continue was accepted.
  const state = await mockState();
  expect(state.streamsCutBeforeEnd).toBe(0);
  expect(state.submits).toBe(3);
  expect(state.continues).toBe(3);
  expect(state.refusedContinues).toBe(0);
  expect(state.navigations.map((p) => p.replace(/^.*simple-mpa\//, ""))).toEqual(TOUR_PAGES);

  // The server holds the whole answer, in one message.
  const conversations = (await (await fetch(`${MOCK}/__mock/conversations`)).json()) as Array<{
    messages: Array<{ role: string; status: string; content: string }>;
  }>;
  const answer = conversations[0].messages.at(-1)!;
  expect(answer.status).toBe("DONE");
  for (const sentence of TOUR_TEXT) expect(answer.content).toContain(sentence);

  // A reload of the last page does not resume the finished turn again.
  await page.reload();
  await page.waitForTimeout(1_000);
  expect((await mockState()).continues).toBe(3);
});

test("an answer the visitor walks away from is finished on the next page", async ({ page }) => {
  await page.goto(`${SITE}?backend=${MOCK}&smooth=0`);
  await page.click(".ago-chat-widget-launcher");
  const composer = page.locator(".ago-chat-widget-bubble textarea").first();
  await composer.fill("Écris-moi un long guide");
  await composer.press("Enter");
  await expect(page.locator(".ago-chat-widget-bubble")).toContainText("Étape 3");

  // Mid-answer, the visitor clicks a link of the site.
  await page.click("header.shop a[href$='velos/']");
  await page.waitForURL(/\/velos\/$/);
  expect((await panel(page)).open).toBe(true);
  // The backend returns a running answer without its text (it saves it at the
  // end): what was on screen stays there, it is never blanked...
  for (let i = 0; i < 6; i++) {
    expect(await panel(page).then((p) => p.text)).toContain("Étape 3");
    await page.waitForTimeout(300);
  }
  // ...and the whole answer shows once the server has it.
  await expect(page.locator(".ago-chat-widget-bubble")).toContainText("Fin du guide.", { timeout: 20_000 });
});

test("draft, scroll position and panel state survive a link click", async ({ page }) => {
  await page.goto(`${SITE}?backend=${MOCK}&smooth=0`);
  await page.click(".ago-chat-widget-launcher");
  const composer = page.locator(".ago-chat-widget-bubble textarea").first();
  await composer.fill("Écris-moi un long guide");
  await composer.press("Enter");
  await expect(page.locator(".ago-chat-widget-bubble")).toContainText("Fin du guide.", { timeout: 20_000 });

  // Scroll the conversation up and leave a draft.
  await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(".ago-chat-widget-bubble [aria-busy]")!;
    list.scrollTop = 60;
    list.dispatchEvent(new Event("scroll"));
  });
  await composer.fill("Et pour un vélo de ville, il");
  const before = await panel(page);
  expect(before.scrollTop).toBe(60);

  await page.click("header.shop a[href$='panier/']");
  await page.waitForURL(/\/panier\/$/);
  const after = await panel(page);
  expect(after.open).toBe(true);
  expect(after.draft).toBe("Et pour un vélo de ville, il");
  expect(after.scrollTop).toBe(60);
  expect(after.teaser).toBe(false);

  // Closed stays closed.
  await page.click(".ago-chat-widget-launcher");
  await page.click("header.shop a[href$='velos/']");
  await page.waitForURL(/\/velos\/$/);
  expect((await panel(page)).open).toBe(false);
});

// Playwright drives Chrome through DevTools, and Chrome turns prerendering off
// while DevTools is attached. So this test starts the same Chrome on its own,
// lets the example run the tour by itself, and reads what each page reported
// to the mock backend.
test("prerendered pages stay silent until shown, and the panel stays in place", async () => {
  const profile = mkdtempSync(join(tmpdir(), "ago-mpa-"));
  const args = [
    "--headless=new",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,800",
    "--use-mock-keychain",
    // Keeps headless Chrome alive; nothing connects to it.
    "--remote-debugging-port=0",
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    `${SITE}?backend=${MOCK}&smooth=1&autotour=1&report=1`,
  ];
  const browser = spawn(chromium.executablePath(), args, { stdio: "ignore" });
  try {
    type Report = {
      path: string;
      prerendered: boolean;
      sdkRequestsWhilePrerendering: number;
      panelOpen: boolean;
      viewTransition: string | null;
    };
    // The pages the agent opened (the home page, where the tour starts, was
    // loaded by the visitor and reports too).
    let reports: Report[] = [];
    await expect
      .poll(
        async () => {
          const all = (await (await fetch(`${MOCK}/__mock/reports`)).json()) as Report[];
          reports = all.filter((r) => !r.path.endsWith("/simple-mpa/"));
          return reports.length;
        },
        { timeout: 30_000 },
      )
      .toBe(3);
    await expect.poll(async () => (await mockState()).continues, { timeout: 15_000 }).toBe(3);

    expect(reports.map((r) => r.path.replace(/^.*simple-mpa\//, ""))).toEqual(TOUR_PAGES);
    for (const report of reports) {
      expect(report.prerendered, report.path).toBe(true);
      expect(report.sdkRequestsWhilePrerendering, report.path).toBe(0);
      expect(report.panelOpen, report.path).toBe(true);
      expect(report.viewTransition, report.path).toBe("ran");
    }
    const state = await mockState();
    expect(state.streamsCutBeforeEnd).toBe(0);
    expect(state.refusedContinues).toBe(0);
  } finally {
    const exited = browser.exitCode === null ? once(browser, "exit") : Promise.resolve();
    browser.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
