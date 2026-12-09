import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgoClient } from "../src/client/AgoClient";
import type { AgoMessage, Conversation } from "../src/client/types";
import { createUiStateStore } from "../src/state/uiState";
import { mountChatWidget } from "../src/widget/createChatWidget";

// The bubble widget on a multi-page site: its UI is kept per tab and drawn
// again on the next page, synchronously at mount (before the first paint).

const ROUTES = [{ name: "cart", path: "/cart", description: "The cart" }];

function msg(over: Partial<AgoMessage>): AgoMessage {
  return {
    id: "a1",
    conversationId: "c1",
    content: "",
    role: "assistant",
    status: "DONE",
    createdAt: new Date(0),
    ...over,
  };
}

const TRANSCRIPT = [
  msg({ id: "u1", role: "user", content: "Fais-moi la visite" }),
  msg({ id: "a1", content: "Je vous emmène voir nos vélos.", status: "IN_PROGRESS" }),
];

function serverConversation(id: string, messages: AgoMessage[]): Conversation {
  return { id, title: "Visite", lastMessageDate: new Date(), messages };
}

function mount(options: Partial<Parameters<typeof mountChatWidget>[1]> = {}, server?: AgoMessage[]) {
  const client = new AgoClient({ baseUrl: "https://example.test" });
  vi.spyOn(client, "getConversations").mockResolvedValue({ data: [], hasMore: false, total: 0 });
  const getSpy = vi
    .spyOn(client, "getConversation")
    .mockImplementation(async (id) => serverConversation(id, server ?? TRANSCRIPT));
  const widget = mountChatWidget(document.body, {
    client,
    placement: "bubble",
    navigation: { routes: ROUTES, navigate: undefined },
    ...options,
  });
  const panel = () => document.querySelector<HTMLElement>(".ago-chat-widget-bubble")!;
  return {
    client,
    widget,
    getSpy,
    panel,
    text: () => panel().innerText ?? panel().textContent ?? "",
    textarea: () => panel().querySelector("textarea")!,
    teaser: () => document.querySelector(".ago-chat-widget-teaser"),
    cleanup: () => {
      widget.destroy();
      client.destroy();
    },
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("bubble widget across full page loads", () => {
  it("draws the previous page's panel at mount: open, same thread, transcript and draft", () => {
    createUiStateStore().write({
      open: true,
      screen: "chat",
      conversationId: "c1",
      draft: "Et en taille M",
      transcript: TRANSCRIPT,
    });
    const w = mount();
    // Synchronously, before any request answered.
    expect(w.panel().style.display).toBe("block");
    expect(w.panel().textContent).toContain("Je vous emmène voir nos vélos.");
    expect(w.textarea().value).toBe("Et en taille M");
    expect(w.widget.screen).toBe("chat");
    w.cleanup();
  });

  it("does not pop the teaser on the next page of a conversation", async () => {
    vi.useFakeTimers();
    createUiStateStore().write({ open: false, screen: "chat", conversationId: "c1", transcript: TRANSCRIPT });
    const w = mount();
    vi.advanceTimersByTime(2_000);
    expect(w.panel().style.display).toBe("none");
    expect(w.teaser()).toBeNull();
    w.cleanup();
  });

  it("replaces the cached transcript with the server's once it arrives", async () => {
    createUiStateStore().write({ open: true, screen: "chat", conversationId: "c1", transcript: TRANSCRIPT });
    const w = mount({}, [
      msg({ id: "u1", role: "user", content: "Fais-moi la visite" }),
      msg({ id: "a1", content: "Je vous emmène voir nos vélos. Voici la gamme.", status: "DONE", followUpReplies: ["Comparer"] }),
    ]);
    await flush();
    expect(w.panel().textContent).toContain("Voici la gamme.");
    expect(w.panel().textContent).toContain("Comparer");
    w.cleanup();
  });

  it("keeps the text of a running answer the server returns empty", async () => {
    // Today's backend saves an answer's text when it ends: a running or paused
    // answer comes back with no content.
    createUiStateStore().write({ open: true, screen: "chat", conversationId: "c1", transcript: TRANSCRIPT });
    const w = mount({}, [
      msg({ id: "u1", role: "user", content: "Fais-moi la visite" }),
      msg({ id: "a1", content: "", status: "WAITING_CLIENT" }),
    ]);
    await flush();
    expect(w.getSpy).toHaveBeenCalled();
    expect(w.panel().textContent).toContain("Je vous emmène voir nos vélos.");
    w.cleanup();
  });

  it("saves its state when the SDK leaves for the agent's page", () => {
    const w = mount();
    w.widget.open?.();
    w.textarea().value = "brouillon";
    w.client["eventEmitter"].emit("navigation:leaving", { url: "/cart", conversationId: "c1", messageId: "a1" });
    expect(createUiStateStore().read()).toMatchObject({ open: true, draft: "brouillon" });
    w.cleanup();
  });

  it("keeps the panel closed on the next page when the visitor closed it", () => {
    createUiStateStore().write({ open: false, screen: "home" });
    const w = mount({ defaultOpen: true });
    expect(w.panel().style.display).toBe("none");
    w.cleanup();
  });

  it("does not keep UI state on a single-page app unless asked", () => {
    createUiStateStore().write({ open: true, screen: "chat", conversationId: "c1", transcript: TRANSCRIPT });
    const w = mount({ navigation: { routes: ROUTES, navigate: vi.fn() } });
    expect(w.panel().style.display).toBe("none");
    w.cleanup();
    const kept = mount({ navigation: { routes: ROUTES, navigate: vi.fn() }, keepUiState: true });
    expect(kept.panel().style.display).toBe("block");
    kept.cleanup();
  });

  it("shows a turn resumed on this page as answering, and keeps its earlier text", async () => {
    createUiStateStore().write({ open: true, screen: "chat", conversationId: "c1", transcript: TRANSCRIPT });
    const w = mount();
    const emit = w.client["eventEmitter"].emit.bind(w.client["eventEmitter"]) as (e: string, d: unknown) => void;
    emit("message:start", { conversationId: "c1", messageId: "a1" });
    expect(w.panel().querySelector(".ago-chat-input__send")?.getAttribute("aria-label")).toMatch(/stop/i);
    emit("message:chunk", { content: " Voici la gamme.", conversationId: "c1", messageId: "a1" });
    // The resumed stream's final message only holds its own text.
    emit("message:complete", msg({ id: "a1", content: " Voici la gamme.", status: "DONE" }));
    await flush();
    expect(w.panel().textContent).toContain("Je vous emmène voir nos vélos. Voici la gamme.");
    w.cleanup();
  });

  it("registers navigateToPage, as a full page load when no navigate is given", () => {
    const w = mount();
    expect(w.client.getRegisteredFunctions().map((f) => f.name)).toContain("navigateToPage");
    w.cleanup();
    expect(w.client.getRegisteredFunctions().map((f) => f.name)).not.toContain("navigateToPage");
  });

  it("names the panel for cross-document view transitions when asked", () => {
    const w = mount({ navigation: { routes: ROUTES, viewTransition: true } });
    expect(w.panel().style.getPropertyValue("view-transition-name")).toBe("ago-panel");
    w.cleanup();
  });
});
