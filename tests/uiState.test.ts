import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgoMessage } from "../src/client/types";
import {
  clearNavigationHandoff,
  NAVIGATION_HANDOFF_KEY,
  peekNavigationHandoff,
  takeNavigationHandoff,
  writeNavigationHandoff,
} from "../src/state/navigationHandoff";
import { createUiStateStore, sanitizeTranscript } from "../src/state/uiState";

function message(over: Partial<AgoMessage> = {}): AgoMessage {
  return {
    id: "m1",
    conversationId: "c1",
    content: "Bonjour",
    role: "assistant",
    status: "DONE",
    createdAt: new Date("2026-12-09T10:00:00Z"),
    ...over,
  };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.useRealTimers();
});

describe("createUiStateStore", () => {
  it("round-trips the panel state per tab, in sessionStorage", () => {
    const store = createUiStateStore();
    store.write({
      open: true,
      screen: "chat",
      conversationId: "c1",
      draft: "Et en taille M",
      scroll: { atBottom: false, top: 120 },
      transcript: [message(), message({ id: "m2", role: "user", content: "Merci" })],
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.getItem("ago_ui_state")).not.toBeNull();

    const read = createUiStateStore().read();
    expect(read).toMatchObject({
      open: true,
      screen: "chat",
      conversationId: "c1",
      draft: "Et en taille M",
      scroll: { atBottom: false, top: 120 },
    });
    // Dates come back as dates, so the transcript renders like a live one.
    expect(read?.transcript?.[0].createdAt).toBeInstanceOf(Date);
    expect(read?.transcript?.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("forgets a state older than its TTL", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
    createUiStateStore().write({ open: true });
    vi.setSystemTime(new Date("2026-12-09T12:30:00Z"));
    expect(createUiStateStore().read()).toBeNull();
    expect(createUiStateStore({ ttlMs: Infinity }).read()).toMatchObject({ open: true });
  });

  it("reads null from garbage, another version, or no storage", () => {
    sessionStorage.setItem("ago_ui_state", "{not json");
    expect(createUiStateStore().read()).toBeNull();
    sessionStorage.setItem("ago_ui_state", JSON.stringify({ v: 2, savedAt: Date.now(), state: {} }));
    expect(createUiStateStore().read()).toBeNull();
    const none = createUiStateStore({ storage: undefined });
    expect(() => none.write({ open: true })).not.toThrow();
  });

  it("keeps the layout when the transcript is too big to store", () => {
    const huge = Array.from({ length: 30 }, (_, i) => message({ id: `m${i}`, content: "x".repeat(10_000) }));
    createUiStateStore().write({ open: true, transcript: huge });
    const read = createUiStateStore().read();
    expect(read?.open).toBe(true);
    expect(read?.transcript).toBeUndefined();
  });

  it("uses its own key, and clear() forgets it", () => {
    const a = createUiStateStore({ key: "ago_ui_state_support" });
    a.write({ open: true });
    expect(createUiStateStore().read()).toBeNull();
    expect(a.read()).toMatchObject({ open: true });
    a.clear();
    expect(a.read()).toBeNull();
  });
});

describe("sanitizeTranscript", () => {
  it("keeps the last 30 messages without hidden ones, the greeting, or attachment URLs", () => {
    const messages = [
      message({ id: "ago-intro-1", content: "Hi" }),
      message({ id: "hidden", hidden: true }),
      ...Array.from({ length: 40 }, (_, i) => message({ id: `m${i}` })),
      message({
        id: "with-file",
        attachments: [{ id: "f", name: "a.png", url: "https://signed.example/a.png?sig=secret", isSafeImage: true }],
      }),
    ];
    const kept = sanitizeTranscript(messages);
    expect(kept).toHaveLength(30);
    expect(kept.some((m) => m.id === "hidden" || m.id.startsWith("ago-intro-"))).toBe(false);
    const file = kept.at(-1)!.attachments![0];
    expect(file.name).toBe("a.png");
    expect(file.url).toBeUndefined();
    expect(JSON.stringify(kept)).not.toContain("sig=secret");
  });

  it("omits private feedback and tool results from saved panels without mutating history", () => {
    const current = message({
      feedback: { reasons: ["technical_issue"], comment: "private comment" },
      toolCalls: [{
        id: "download", type: "file_download", status: "done", toolName: "report",
        result: { download_url: "https://signed.example/report?sig=secret" },
      }],
    });
    const [saved] = sanitizeTranscript([current]);
    expect(saved.feedback).toBeUndefined();
    expect(saved.toolCalls?.[0]).toMatchObject({ id: "download", status: "done" });
    expect(saved.toolCalls?.[0]).not.toHaveProperty("result");
    expect(current.feedback?.comment).toBe("private comment");
    expect(current.toolCalls?.[0].result).toBeDefined();
  });

  it("keeps optimistic bubbles of a turn that left before they got their ids", () => {
    const kept = sanitizeTranscript([
      message({ id: "temp-user-1", role: "user" }),
      message({ id: "temp-assistant-1", status: "IN_PROGRESS", content: "On y va." }),
    ]);
    expect(kept.map((m) => m.id)).toEqual(["temp-user-1", "temp-assistant-1"]);
  });
});

describe("navigation handoff", () => {
  const note = (over = {}) => ({ conversationId: "c1", messageId: "m1", url: "/cart", at: Date.now(), ...over });

  it("is taken once, for the page it names", () => {
    writeNavigationHandoff(note());
    expect(takeNavigationHandoff("/cart")).toMatchObject({ messageId: "m1" });
    expect(takeNavigationHandoff("/cart")).toBeNull();
  });

  it("is dropped, not returned, for another page or once stale", () => {
    writeNavigationHandoff(note());
    expect(takeNavigationHandoff("/products/1")).toBeNull();
    expect(sessionStorage.getItem(NAVIGATION_HANDOFF_KEY)).toBeNull();

    writeNavigationHandoff(note({ at: Date.now() - 61_000 }));
    expect(takeNavigationHandoff("/cart")).toBeNull();
    writeNavigationHandoff(note({ at: Date.now() + 60_000 }));
    expect(takeNavigationHandoff("/cart")).toBeNull();
  });

  it("matches the query string too, and ignores malformed notes", () => {
    writeNavigationHandoff(note({ url: "/search?q=velo" }));
    expect(takeNavigationHandoff("/search?q=gravel")).toBeNull();
    sessionStorage.setItem(NAVIGATION_HANDOFF_KEY, JSON.stringify({ messageId: 1 }));
    expect(peekNavigationHandoff()).toBeNull();
    clearNavigationHandoff();
    expect(sessionStorage.getItem(NAVIGATION_HANDOFF_KEY)).toBeNull();
  });
});
