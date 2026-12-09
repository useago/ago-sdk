import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgoClient } from "../src/client/AgoClient";
import { writeNavigationHandoff } from "../src/state/navigationHandoff";
import { isPrerendering, onActivated, whenActivated } from "../src/utils/prerender";

// A page the browser prerenders (Speculation Rules) runs the SDK before the
// visitor sees it. Until it is activated, the SDK must not touch the network:
// no stream, no session, no signals, no visits.

function setPrerendering(value: boolean) {
  Object.defineProperty(document, "prerendering", { value, configurable: true });
}

function activate() {
  setPrerendering(false);
  document.dispatchEvent(new Event("prerenderingchange"));
}

const settle = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => {
  sessionStorage.clear();
  setPrerendering(true);
});

afterEach(() => {
  setPrerendering(false);
  document.dispatchEvent(new Event("prerenderingchange"));
  vi.unstubAllGlobals();
});

describe("prerender guard", () => {
  it("reports and waits for activation", async () => {
    expect(isPrerendering()).toBe(true);
    const ran = vi.fn();
    const cancelled = vi.fn();
    onActivated(ran);
    onActivated(cancelled)();
    let resolved = false;
    void whenActivated().then(() => (resolved = true));
    await settle();
    expect(resolved).toBe(false);
    expect(ran).not.toHaveBeenCalled();

    activate();
    await settle();
    expect(resolved).toBe(true);
    expect(ran).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("runs at once on a page that is not prerendered", () => {
    setPrerendering(false);
    const ran = vi.fn();
    onActivated(ran);
    expect(ran).toHaveBeenCalledOnce();
  });

  it("keeps every SDK request until the page is shown", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const client = new AgoClient({ baseUrl: "https://x.example.com" });

    const list = client.getConversations();
    await settle();
    expect(fetchSpy).not.toHaveBeenCalled();

    activate();
    await expect(list).resolves.toMatchObject({ data: [] });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("does not open the resumed turn's stream before the page is shown", async () => {
    window.history.replaceState(null, "", "/cart");
    writeNavigationHandoff({ conversationId: "c1", messageId: "m1", url: "/cart", at: Date.now() });
    const fetchSpy = vi.fn(async () => new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const client = new AgoClient({ baseUrl: "https://x.example.com" });
    client.registerNavigationFunction(vi.fn(), [{ name: "cart", path: "/cart", description: "Cart" }], {
      fullPageLoad: true,
    });
    await settle();
    expect(fetchSpy).not.toHaveBeenCalled();

    activate();
    await settle();
    await settle();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toContain("/messages/m1/continue");
  });

  it("starts proactive signals (dwell time, nudges) only once shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const client = new AgoClient({
      baseUrl: "https://x.example.com",
      proactive: { triggers: [] },
    });
    const before = client.proactive!.getSignalsSnapshot();
    expect(before.route).toBe("");

    activate();
    await settle();
    expect(client.proactive!.getSignalsSnapshot().route).toBe(window.location.pathname);
    client.destroy();
  });
});
