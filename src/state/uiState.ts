import type { AgoMessage } from "../client/types";
import type { StorageLike } from "./createStore";

/**
 * What a chat panel looked like when the page unloaded, so the next page of a
 * multi-page site can draw it the same way before its first paint.
 *
 * Kept per tab (`sessionStorage`) and only for the UI: no secret, no token. The
 * transcript is the conversation the next page fetches anyway, minus signed
 * attachment URLs, cut to the last messages; it only fills the panel until the
 * server copy arrives.
 */
export interface AgoUiState {
  /** The panel was open. */
  open?: boolean;
  /** Which screen was showing (the bubble widget's `"home" | "chat" | "history"`). */
  screen?: string;
  /** The conversation on screen. */
  conversationId?: string;
  /** The mobile full-screen sheet was expanded. */
  expanded?: boolean;
  /** Unsent text in the composer. Files are not kept. */
  draft?: string;
  /** Where the message list was scrolled. */
  scroll?: { atBottom: boolean; top: number };
  /** The last messages on screen (see {@link sanitizeTranscript}). */
  transcript?: AgoMessage[];
}

export interface UiStateStoreOptions {
  /** Storage key. Default `"ago_ui_state"`; set one per panel when a page has several. */
  key?: string;
  /** Storage backend. Default `sessionStorage` (per tab). */
  storage?: StorageLike;
  /** Ignore a state older than this. Default 2 hours, like the conversation resume. */
  ttlMs?: number;
}

export interface UiStateStore {
  /** The saved state, or `null` when there is none, it is stale, or unreadable. */
  read(): AgoUiState | null;
  /** Replace the saved state. */
  write(state: AgoUiState): void;
  /** Forget it (a new conversation, for example). */
  clear(): void;
  readonly key: string;
}

export const DEFAULT_UI_STATE_KEY = "ago_ui_state";
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;
/** Messages kept in the transcript cache. */
const MAX_TRANSCRIPT_MESSAGES = 30;
/** Past this size the transcript is dropped (the server copy still loads). */
const MAX_TRANSCRIPT_CHARS = 200_000;

interface Envelope {
  v: 1;
  savedAt: number;
  state: AgoUiState;
}

function defaultStorage(): StorageLike | undefined {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The messages worth drawing again on the next page: the last
 * {@link MAX_TRANSCRIPT_MESSAGES}, without hidden ones, the typed-out greeting,
 * owner-only feedback or signed URLs in attachments and tool results.
 */
export function sanitizeTranscript(messages: AgoMessage[]): AgoMessage[] {
  return messages
    // A turn that pauses to navigate can leave before its optimistic bubbles
    // got their server ids: keep them, the server copy replaces them anyway.
    .filter((m) => !m.hidden && m.id && !m.id.startsWith("ago-intro-"))
    .slice(-MAX_TRANSCRIPT_MESSAGES)
    .map((m) => {
      const { attachments, functionCalls: _functionCalls, feedback: _feedback, toolCalls, ...rest } = m;
      const kept: AgoMessage = { ...rest };
      if (toolCalls) {
        kept.toolCalls = toolCalls.map(({ result: _result, ...call }) => call);
      }
      if (attachments?.length) {
        kept.attachments = attachments.map(({ url: _url, ...a }) => a);
      }
      return kept;
    });
}

function revive(messages: unknown): AgoMessage[] | undefined {
  if (!Array.isArray(messages)) return undefined;
  return messages
    .filter((m): m is AgoMessage => !!m && typeof m === "object" && typeof (m as AgoMessage).id === "string")
    .map((m) => ({ ...m, createdAt: new Date(m.createdAt as unknown as string) }));
}

/**
 * Save and restore a chat panel's UI across the full page loads of a
 * multi-page site. The bubble widget uses it on its own; a custom panel can use
 * it too:
 *
 * ```ts
 * const ui = createUiStateStore();
 * const saved = ui.read(); // before the first paint
 * if (saved?.open) panel.show();
 * window.addEventListener("pagehide", () => ui.write({ open: panel.isOpen() }));
 * ```
 */
export function createUiStateStore(options: UiStateStoreOptions = {}): UiStateStore {
  const key = options.key ?? DEFAULT_UI_STATE_KEY;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const storage = options.storage ?? defaultStorage();

  return {
    key,
    read() {
      if (!storage) return null;
      try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const env = JSON.parse(raw) as Partial<Envelope>;
        if (env.v !== 1 || typeof env.savedAt !== "number" || !env.state) return null;
        if (Date.now() - env.savedAt > ttlMs) return null;
        const state = { ...env.state };
        const transcript = revive(state.transcript);
        if (transcript) state.transcript = transcript;
        else delete state.transcript;
        return state;
      } catch {
        return null;
      }
    },
    write(state) {
      if (!storage) return;
      const next: AgoUiState = { ...state };
      if (next.transcript) next.transcript = sanitizeTranscript(next.transcript);
      let raw = JSON.stringify({ v: 1, savedAt: Date.now(), state: next } satisfies Envelope);
      if (raw.length > MAX_TRANSCRIPT_CHARS) {
        delete next.transcript;
        raw = JSON.stringify({ v: 1, savedAt: Date.now(), state: next } satisfies Envelope);
      }
      try {
        storage.setItem(key, raw);
      } catch {
        // Quota: keep the layout at least.
        try {
          delete next.transcript;
          storage.setItem(key, JSON.stringify({ v: 1, savedAt: Date.now(), state: next }));
        } catch {
          /* ignore */
        }
      }
    },
    clear() {
      if (!storage) return;
      try {
        const s = storage as StorageLike & Partial<Pick<Storage, "removeItem">>;
        if (s.removeItem) s.removeItem(key);
        else s.setItem(key, "");
      } catch {
        /* ignore */
      }
    },
  };
}
