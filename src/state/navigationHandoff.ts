import type { StorageLike as BaseStorageLike } from "./createStore";

/** `getItem`/`setItem`, plus `removeItem` when the backend has it. */
export type StorageLike = BaseStorageLike & Partial<Pick<Storage, "removeItem">>;

/**
 * The note a page leaves for the next one when the agent opens a page with a
 * full page load. It is written only after every result of the paused turn was
 * submitted, right before the document unloads, so the next page can resume
 * the turn without re-running anything. Per tab (`sessionStorage`), one shot.
 */
export interface NavigationHandoff {
  conversationId: string;
  /** The paused assistant message to continue. */
  messageId: string;
  /** Where the agent sent the visitor: pathname + search. */
  url: string;
  /** Epoch ms when the page left. */
  at: number;
}

export const NAVIGATION_HANDOFF_KEY = "ago_nav_handoff";

/** A note older than this is stale: the visitor did not land on the target. */
export const NAVIGATION_HANDOFF_TTL_MS = 60_000;

function sessionStore(): StorageLike | undefined {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : undefined;
  } catch {
    // Storage access can throw (sandboxed iframes, disabled storage).
    return undefined;
  }
}

/** The pathname + search of a URL, the part a handoff is matched on. */
export function handoffUrl(url: string | URL, base?: string): string {
  const u = new URL(String(url), base ?? "http://localhost");
  return `${u.pathname}${u.search}`;
}

export function writeNavigationHandoff(
  handoff: NavigationHandoff,
  storage: StorageLike | undefined = sessionStore(),
): void {
  try {
    storage?.setItem(NAVIGATION_HANDOFF_KEY, JSON.stringify(handoff));
  } catch {
    /* quota or disabled storage: the turn stays paused, nothing worse */
  }
}

/** Read the note without consuming it. */
export function peekNavigationHandoff(
  storage: StorageLike | undefined = sessionStore(),
): NavigationHandoff | null {
  try {
    const raw = storage?.getItem(NAVIGATION_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NavigationHandoff>;
    if (
      typeof parsed.conversationId !== "string" ||
      typeof parsed.messageId !== "string" ||
      typeof parsed.url !== "string" ||
      typeof parsed.at !== "number"
    ) {
      return null;
    }
    return parsed as NavigationHandoff;
  } catch {
    return null;
  }
}

export function clearNavigationHandoff(
  storage: StorageLike | undefined = sessionStore(),
): void {
  try {
    if (storage?.removeItem) storage.removeItem(NAVIGATION_HANDOFF_KEY);
    else storage?.setItem(NAVIGATION_HANDOFF_KEY, "");
  } catch {
    /* ignore */
  }
}

/**
 * Consume the note for the page we are on. Returns it only when it is fresh
 * and names this URL; any note found is removed either way, so a reload of the
 * destination never resumes the same turn twice.
 */
export function takeNavigationHandoff(
  currentUrl: string,
  options: { storage?: StorageLike; now?: number; ttlMs?: number } = {},
): NavigationHandoff | null {
  const storage = "storage" in options ? options.storage : sessionStore();
  const handoff = peekNavigationHandoff(storage);
  if (!handoff) return null;
  clearNavigationHandoff(storage);
  const now = options.now ?? Date.now();
  const ttl = options.ttlMs ?? NAVIGATION_HANDOFF_TTL_MS;
  if (now - handoff.at > ttl || handoff.at > now + 5_000) return null;
  if (handoff.url !== currentUrl) return null;
  return handoff;
}
