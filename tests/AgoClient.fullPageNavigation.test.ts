import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgoClient } from "../src/client/AgoClient";
import {
  NAVIGATION_HANDOFF_KEY,
  peekNavigationHandoff,
  writeNavigationHandoff,
} from "../src/state/navigationHandoff";

// Full page loads (multi-page sites): the SDK must navigate only at the turn's
// clean pause point (result submitted, pause persisted), never mid-turn, and
// the next page must resume the turn without re-running anything.

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let i = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (i < chunks.length) controller.enqueue(encoder.encode(chunks[i++]));
        else controller.close();
      },
    }),
    { status: 200 },
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type Route = { match: (url: string) => boolean; respond: () => Response | Promise<Response> };

/** A fetch stub routing by URL, logging every call in order (with `log`). */
function routedFetch(routes: Route[], log: string[]) {
  return vi.fn(async (url: string | URL) => {
    const u = String(url);
    log.push(`fetch ${u.replace("https://x.example.com/api/sdk/v1", "")}`);
    const route = routes.find((r) => r.match(u));
    if (!route) throw new Error(`Unmatched fetch: ${u}`);
    return route.respond();
  });
}

const frame = (data: Record<string, unknown>) => `data: ${JSON.stringify(data)}\n\n`;

/** A turn that says a few words, calls navigateToPage, and pauses. */
function pausedStream(args: Record<string, unknown>, callId = "nav1") {
  return [
    frame({ message_id: "m1", thread: { id: "c1" }, content: "On y va. " }),
    frame({
      tool_call_data: true,
      type: "client_function",
      status: "waiting_input",
      id: callId,
      function_name: "navigateToPage",
      arguments: args,
      thread: { id: "c1" },
    }),
    frame({ message_id: "m1", thread: { id: "c1" }, status: "WAITING_CLIENT", waiting_tool_call_ids: [callId] }),
  ];
}

const RESUMED = [
  frame({ message_id: "m1", thread: { id: "c1" }, content: "Vous y êtes." }),
  frame({ message_id: "m1", thread: { id: "c1" }, status: "DONE" }),
];

const ROUTES = [
  { name: "home", path: "/", description: "Home" },
  { name: "cart", path: "/cart", description: "Cart" },
  { name: "product", path: "/products/:id", description: "A product" },
  { name: "elsewhere", path: "https://evil.example.org/steal", description: "Another site" },
];

function client() {
  return new AgoClient({ baseUrl: "https://x.example.com", agent: "a" });
}

/** Wait until queued promises and timers have run. */
const settle = async (ms = 20) => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, ms / 5));
};

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("full page navigation: when the page leaves", () => {
  it("navigates only after the result is submitted and the turn paused", async () => {
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: () => jsonResponse({ status: "completed", resume: { message_id: "m1", ready: true } }),
          },
          { match: (u) => u.includes("/continue"), respond: () => sseResponse(RESUMED) },
        ],
        log,
      ),
    );
    const c = client();
    const navigate = vi.fn((path: string) => log.push(`navigate ${path}`));
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    const leaving = vi.fn();
    c.on("navigation:leaving", leaving);

    const reply = await c.sendMessage("take me to the cart");
    await settle();

    expect(reply.status).toBe("WAITING_CLIENT");
    // Submit first, then leave; never resume here (the next page does).
    expect(log).toEqual(["fetch /messages", "fetch /tool-calls/nav1/submit", "navigate /cart"]);
    expect(leaving).toHaveBeenCalledWith({ url: "/cart", conversationId: "c1", messageId: "m1" });
    expect(peekNavigationHandoff()).toMatchObject({ conversationId: "c1", messageId: "m1", url: "/cart" });
  });

  it("waits for the last result of the turn before leaving", async () => {
    const log: string[] = [];
    const stream = [
      frame({ message_id: "m1", thread: { id: "c1" }, content: "" }),
      frame({ tool_call_data: true, type: "client_function", status: "waiting_input", id: "a", function_name: "noteSomething", arguments: {}, thread: { id: "c1" } }),
      frame({ tool_call_data: true, type: "client_function", status: "waiting_input", id: "nav1", function_name: "navigateToPage", arguments: { page: "cart" }, thread: { id: "c1" } }),
      frame({ message_id: "m1", thread: { id: "c1" }, status: "WAITING_CLIENT", waiting_tool_call_ids: ["a", "nav1"] }),
    ];
    let releaseSlow!: () => void;
    const slow = new Promise<void>((r) => (releaseSlow = r));
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(stream) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: () => jsonResponse({ resume: { message_id: "m1", ready: false } }),
          },
          {
            match: (u) => u.includes("/tool-calls/a/submit"),
            respond: () => jsonResponse({ resume: { message_id: "m1", ready: true } }),
          },
        ],
        log,
      ),
    );
    const c = client();
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    c.registerFunction({
      name: "noteSomething",
      description: "slow",
      parameters: { type: "object", properties: {} },
      handler: async () => {
        await slow;
        return { ok: true };
      },
    });

    await c.sendMessage("go");
    await settle();
    expect(navigate).not.toHaveBeenCalled();

    releaseSlow();
    await settle();
    expect(navigate).toHaveBeenCalledWith("/cart");
  });

  it("holds an approval-gated navigation until the visitor decides", async () => {
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: () => jsonResponse({ resume: { message_id: "m1", ready: true } }),
          },
          { match: (u) => u.includes("/continue"), respond: () => sseResponse(RESUMED) },
        ],
        log,
      ),
    );
    const c = new AgoClient({
      baseUrl: "https://x.example.com",
      approvalPolicy: (inv) => inv.functionName === "navigateToPage",
    });
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });

    await c.sendMessage("go");
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(c.getPendingApprovals()).toHaveLength(1);

    await c.approveFunction("nav1");
    await settle();
    expect(navigate).toHaveBeenCalledWith("/cart");
  });

  it("does not leave when the visitor rejects the navigation; the turn resumes here", async () => {
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: () => jsonResponse({ resume: { message_id: "m1", ready: true } }),
          },
          { match: (u) => u.includes("/continue"), respond: () => sseResponse(RESUMED) },
        ],
        log,
      ),
    );
    const c = new AgoClient({
      baseUrl: "https://x.example.com",
      approvalPolicy: (inv) => inv.functionName === "navigateToPage",
    });
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });

    await c.sendMessage("go");
    await settle();
    await c.rejectFunction("nav1");
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(log).toContain("fetch /messages/m1/continue");
    expect(peekNavigationHandoff()).toBeNull();
  });

  it("refuses a route on another origin", async () => {
    const log: string[] = [];
    const submitted: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        log.push(u);
        if (u.endsWith("/messages")) return sseResponse(pausedStream({ page: "elsewhere" }));
        if (u.includes("/submit")) {
          submitted.push(JSON.parse(String(init?.body)).formData.result);
          return jsonResponse({ resume: { message_id: "m1", ready: true } });
        }
        return sseResponse(RESUMED);
      }),
    );
    const c = client();
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    await c.sendMessage("go");
    await settle();
    expect(navigate).not.toHaveBeenCalled();
    expect(submitted[0]).toMatchObject({ success: false });
  });

  it("stays and resumes in place when the agent picks the page the visitor is on", async () => {
    window.history.replaceState(null, "", "/cart");
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: () => jsonResponse({ resume: { message_id: "m1", ready: true } }),
          },
          { match: (u) => u.includes("/continue"), respond: () => sseResponse(RESUMED) },
        ],
        log,
      ),
    );
    const c = client();
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    const done = new Promise((r) => c.on("message:complete", r));
    await c.sendMessage("go");
    await done;
    expect(navigate).not.toHaveBeenCalled();
    expect(log).toContain("fetch /messages/m1/continue");
  });

  it("drops the navigation when the visitor stops the paused turn", async () => {
    const log: string[] = [];
    let releaseSubmit!: () => void;
    const submitGate = new Promise<void>((r) => (releaseSubmit = r));
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/tool-calls/nav1/submit"),
            respond: async () => {
              await submitGate;
              return jsonResponse({ resume: { message_id: "m1", ready: true } });
            },
          },
          { match: (u) => u.includes("/stop"), respond: () => jsonResponse({ status: "CANCELED" }) },
        ],
        log,
      ),
    );
    const c = client();
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    await c.sendMessage("go");
    await c.stop();
    releaseSubmit();
    await settle();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("in placeholder mode, leaves once the answer is done", async () => {
    const stream = [
      frame({ message_id: "m1", thread: { id: "c1" }, content: "Je vous y emmène." }),
      frame({ type: "client_function", function_name: "navigateToPage", arguments: { page: "cart" }, thread: { id: "c1" } }),
      frame({ message_id: "m1", thread: { id: "c1" }, content: " Voilà." }),
      frame({ message_id: "m1", thread: { id: "c1" }, status: "DONE" }),
    ];
    const order: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse(stream)));
    const c = new AgoClient({ baseUrl: "https://x.example.com", clientFunctionsMode: "placeholder" });
    const navigate = vi.fn(() => order.push("navigate"));
    c.on("message:complete", () => order.push("complete"));
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    await c.sendMessage("go");
    await settle();
    expect(order).toEqual(["complete", "navigate"]);
    // Nothing to resume on the next page.
    expect(peekNavigationHandoff()).toBeNull();
  });

  it("navigates at once outside a turn (an app or WebMCP call)", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const c = client();
    const navigate = vi.fn();
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    await c.executeClientFunction("navigateToPage", { page: "product", id: "42" });
    expect(navigate).toHaveBeenCalledWith("/products/42");
  });

  it("prefetches the target as soon as the agent picks it", async () => {
    const log: string[] = [];
    let seenAtSubmit: string | null = null;
    vi.stubGlobal(
      "fetch",
      routedFetch(
        [
          { match: (u) => u.endsWith("/messages"), respond: () => sseResponse(pausedStream({ page: "cart" })) },
          {
            match: (u) => u.includes("/submit"),
            respond: () => {
              seenAtSubmit = document.getElementById("ago-speculation")?.getAttribute("href") ?? null;
              return jsonResponse({ resume: { message_id: "m1", ready: true } });
            },
          },
        ],
        log,
      ),
    );
    const c = client();
    c.registerNavigationFunction(vi.fn(), ROUTES, { fullPageLoad: true, prerender: true });
    await c.sendMessage("go");
    await settle();
    // jsdom has no Speculation Rules: the fallback is a prefetch link.
    expect(seenAtSubmit).toBe("http://localhost:3000/cart");
    document.getElementById("ago-speculation")?.remove();
  });
});

describe("full page navigation: the next page", () => {
  function handoffForHere(extra: Partial<{ at: number; url: string }> = {}) {
    writeNavigationHandoff({
      conversationId: "c1",
      messageId: "m1",
      url: window.location.pathname + window.location.search,
      at: Date.now(),
      ...extra,
    });
  }

  it("resumes the paused turn by itself, once, without re-running the navigation", async () => {
    window.history.replaceState(null, "", "/cart");
    handoffForHere();
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch([{ match: (u) => u.includes("/messages/m1/continue"), respond: () => sseResponse(RESUMED) }], log),
    );
    const c = client();
    const navigate = vi.fn();
    const arrived = vi.fn();
    c.on("navigation:arrived", arrived);
    const done = new Promise<{ content: string }>((r) => c.on("message:complete", r));
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });

    expect((await done).content).toContain("Vous y êtes.");
    expect(arrived).toHaveBeenCalledWith({ conversationId: "c1", messageId: "m1" });
    expect(navigate).not.toHaveBeenCalled();
    expect(log).toEqual(["fetch /messages/m1/continue"]);
    expect(sessionStorage.getItem(NAVIGATION_HANDOFF_KEY)).toBeNull();

    // Registering again (another component, a re-render) does not resume twice.
    c.registerNavigationFunction(navigate, ROUTES, { fullPageLoad: true });
    await settle();
    expect(log).toHaveLength(1);
  });

  it("waits for the resume gate before continuing", async () => {
    window.history.replaceState(null, "", "/cart");
    handoffForHere();
    const log: string[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch([{ match: (u) => u.includes("/continue"), respond: () => sseResponse(RESUMED) }], log),
    );
    const c = client();
    let openGate!: () => void;
    c.registerResumeGate(() => new Promise<void>((r) => (openGate = r)));
    c.registerNavigationFunction(vi.fn(), ROUTES, { fullPageLoad: true });
    await settle();
    expect(log).toEqual([]);
    openGate();
    await settle();
    expect(log).toEqual(["fetch /messages/m1/continue"]);
  });

  it("ignores a note for another page, or a stale one, and forgets it", async () => {
    window.history.replaceState(null, "", "/cart");
    const log: string[] = [];
    vi.stubGlobal("fetch", routedFetch([], log));

    handoffForHere({ url: "/products/42" });
    client().registerNavigationFunction(vi.fn(), ROUTES, { fullPageLoad: true });
    await settle();

    handoffForHere({ at: Date.now() - 5 * 60_000 });
    client().registerNavigationFunction(vi.fn(), ROUTES, { fullPageLoad: true });
    await settle();

    expect(log).toEqual([]);
    expect(sessionStorage.getItem(NAVIGATION_HANDOFF_KEY)).toBeNull();
  });

  it("does nothing for a site that navigates in-app (SPA)", async () => {
    window.history.replaceState(null, "", "/cart");
    handoffForHere();
    const log: string[] = [];
    vi.stubGlobal("fetch", routedFetch([], log));
    client().registerNavigationFunction(vi.fn(), ROUTES);
    await settle();
    expect(log).toEqual([]);
  });
});
