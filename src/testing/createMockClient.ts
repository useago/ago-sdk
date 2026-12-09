import type { AgoClient } from "../client/AgoClient";
import type {
  AgoClientEvents,
  AgoEventName,
  AgoMessage,
  Conversation,
} from "../client/types";
import type { ClientFunctionSchema } from "../functions/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = (...args: any[]) => any;

export interface MockAgoClientOptions {
  overrides?: Partial<Record<string, MockFn>>;
}

export interface MockAgoClient extends AgoClient {
  /**
   * Simulate a server-pushed event.
   * ```ts
   * mock.__emitEvent("message:complete", { id: "1", content: "hi", ... });
   * ```
   */
  __emitEvent<K extends AgoEventName>(event: K, data: AgoClientEvents[K]): void;

  /**
   * All recorded method calls: `[methodName, ...args][]`
   */
  __calls: Array<{ method: string; args: unknown[] }>;

  /**
   * Get calls for a specific method.
   */
  __callsFor(method: string): Array<{ method: string; args: unknown[] }>;
}

/**
 * Create a mock AgoClient for testing. Works with any framework.
 *
 * ```ts
 * import { createMockClient } from "@useago/sdk/testing";
 *
 * const mock = createMockClient();
 * mock.__emitEvent("message:complete", someMessage);
 * expect(mock.__callsFor("sendMessage")).toHaveLength(1);
 * ```
 */
export function createMockClient(
  options: MockAgoClientOptions = {}
): MockAgoClient {
  const { overrides = {} } = options;

  const noopMessage: AgoMessage = {
    id: "mock-msg-1",
    conversationId: "mock-conv-1",
    content: "Mock response",
    role: "assistant",
    status: "DONE",
    createdAt: new Date(),
  };

  const noopConversation: Conversation = {
    id: "mock-conv-1",
    title: "Mock Conversation",
    lastMessageDate: new Date(),
  };

  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const defaults: Record<string, MockFn> = {
    sendMessage: async () => noopMessage,
    transcribeAudio: async () => ({ text: "Mock transcription" }),
    continueMessage: async () => noopMessage,
    stop: async () => null,
    stopMessage: async () => ({ status: "not_running" }),
    isGenerating: () => false,
    setActiveConversation: () => undefined,
    _followUser: () => undefined,
    getActiveConversation: () => null,
    onGeneratingChanged: () => () => undefined,
    resumePendingClientFunctions: async () => null,
    registerResumeGate: () => () => undefined,
    getConversations: async () => [noopConversation],
    getConversation: async () => noopConversation,
    getMessages: async () => [noopMessage],
    submitToolCallForm: async () => ({ status: "completed" }),
    confirmToolCall: async () => undefined,
    rejectToolCall: async () => undefined,
    getConfig: async () => ({
      permissions: [],
      proactive: { enabled: false },
      liveHandoff: { enabled: false },
      remoteAssist: { enabled: false },
      visitorEmailRequired: false,
    }),
    submitVisitorEmail: async (email: string) => email,
    setConversationVisible: () => undefined,
    getHandoff: () => null,
    createTicket: async () => ({
      id: "mock-ticket-1",
      url: "https://example.test/tickets/mock-ticket-1",
    }),
    submitFeedback: async () => undefined,
    // Mirrors the real return: the message id the report landed on.
    submitConversationFeedback: async () => noopMessage.id,
    registerFunction: () => undefined,
    unregisterFunction: () => true,
    getRegisteredFunctions: () => [] as ClientFunctionSchema[],
    executeClientFunction: async () => undefined,
    getContextSnapshot: () => null,
    notifyContextChanged: () => undefined,
    setContext: () => undefined,
    removeContext: () => true,
    addDynamicContext: () => undefined,
    removeDynamicContext: () => true,
    registerNavigationFunction: () => undefined,
    unregisterNavigationFunction: () => undefined,
    getConfiguredAgent: () => undefined,
    getUserIdentity: () => ({ email: undefined, hasJwt: false }),
    // Minimal transport stub: a proactive engine attached to the mock sees an
    // empty config (→ kill-switch stays off) and swallows POSTs.
    getHttp: () => ({
      get: async () => ({}),
      post: async () => ({}),
    }),
    // Forward nudge events into the mock's listener map so __emitEvent-style
    // flows and a real controller both reach `client.on("nudge:*")` handlers.
    emitProactiveEvent: (event: string, data: unknown) => {
      const handlers = listeners.get(event);
      if (handlers) [...handlers].forEach((h) => h(data));
    },
    on: (event: string, handler: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off: (event: string, handler: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(handler);
    },
    once: (event: string, handler: (...args: unknown[]) => void) => {
      const wrapper = (...args: unknown[]) => {
        listeners.get(event)?.delete(wrapper);
        handler(...args);
      };
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(wrapper);
    },
    waitFor: (event: string, options?: { timeout?: number }) => {
      return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const handler = (data: unknown) => {
          if (timer) clearTimeout(timer);
          listeners.get(event)?.delete(handler);
          resolve(data);
        };
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(handler);
        if (options?.timeout) {
          timer = setTimeout(() => {
            listeners.get(event)?.delete(handler);
            reject(new Error(`waitFor("${event}") timed out after ${options.timeout}ms`));
          }, options.timeout);
        }
      });
    },
    updateConfig: () => undefined,
    destroy: () => {
      listeners.clear();
    },
  };

  const merged = { ...defaults, ...overrides } as Record<string, MockFn>;

  // Wrap all methods to record calls
  const mock: Record<string, unknown> = {};

  for (const [key, fn] of Object.entries(merged)) {
    mock[key] = (...args: unknown[]) => {
      calls.push({ method: key, args });
      return (fn as MockFn)(...args);
    };
  }

  // Plain value properties (not wrapped)
  mock.proactive = null;
  // An idle remote-assistance controller: no session ever starts on the mock.
  const idleSnapshot = { state: "idle", session: null, pendingApproval: null, accepting: false, call: null };
  mock.remoteAssist = {
    isEnabled: () => false,
    getState: () => "idle",
    getSnapshot: () => idleSnapshot,
    subscribe: () => () => undefined,
    accept: async () => false,
    decline: () => undefined,
    stop: () => undefined,
    approve: () => undefined,
    reject: () => undefined,
    acceptCall: async () => false,
    declineCall: () => undefined,
    hangUpCall: () => undefined,
    setCallMuted: () => undefined,
    isAccepting: () => false,
  };

  // Test helpers (not recorded)
  mock.__calls = calls;
  mock.__callsFor = (method: string) => calls.filter((c) => c.method === method);
  mock.__emitEvent = (event: string, data: unknown) => {
    // Copy the set to avoid mutation during iteration (once handlers remove themselves)
    const handlers = listeners.get(event);
    if (handlers) {
      [...handlers].forEach((h) => h(data));
    }
  };

  return mock as unknown as MockAgoClient;
}
