import { peekNavigationHandoff } from "../state/navigationHandoff";

/**
 * Helpers that make an agent's full page load look like an in-app transition.
 * All opt-in and feature-detected: where the browser lacks the API they do
 * nothing and the page simply loads.
 */

/** Id of the speculation rules / prefetch element the SDK owns. */
export const SPECULATION_ELEMENT_ID = "ago-speculation";
/** Id of the `<style>` that opts the document into cross-document view transitions. */
export const VIEW_TRANSITION_STYLE_ID = "ago-view-transition";
/** `view-transition-name` of the chat panel, stable across pages. */
export const PANEL_TRANSITION_NAME = "ago-panel";

type ScriptWithSupports = typeof HTMLScriptElement & {
  supports?: (type: string) => boolean;
};

function supportsSpeculationRules(): boolean {
  if (typeof HTMLScriptElement === "undefined") return false;
  const supports = (HTMLScriptElement as ScriptWithSupports).supports;
  return typeof supports === "function" && supports("speculationrules");
}

/**
 * Load `url` in the background: a prerender (or a prefetch) through
 * Speculation Rules, else a `<link rel="prefetch">`. Replaces the previous
 * speculation, so only the latest target is kept. Returns a remove function.
 */
export function speculateNavigation(
  url: string,
  mode: "prerender" | "prefetch" = "prerender",
): () => void {
  if (typeof document === "undefined" || !document.head) return () => {};
  document.getElementById(SPECULATION_ELEMENT_ID)?.remove();
  let el: HTMLElement;
  if (supportsSpeculationRules()) {
    const script = document.createElement("script");
    script.type = "speculationrules";
    script.textContent = JSON.stringify({
      [mode]: [{ source: "list", urls: [url], eagerness: "immediate" }],
    });
    el = script;
  } else {
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = url;
    el = link;
  }
  el.id = SPECULATION_ELEMENT_ID;
  document.head.appendChild(el);
  return () => el.remove();
}

/** Set right before the SDK itself navigates, read by the `pageswap` listener. */
let agentNavigating = false;

/** @internal The next `pageswap` is the agent's navigation. */
export function markAgentNavigation(): void {
  agentNavigating = true;
}

/** This page was opened by the agent (its handoff was already consumed). */
let agentArrival = false;

/** @internal This document is the target of the agent's navigation. */
export function markAgentArrival(): void {
  agentArrival = true;
}

interface PageViewTransition {
  skipTransition(): void;
  ready: Promise<void>;
  updateCallbackDone?: Promise<void>;
  finished?: Promise<void>;
}

interface ViewTransitionEvent extends Event {
  viewTransition?: PageViewTransition | null;
}

/**
 * Skip a transition without leaving a rejected promise behind: `ready` rejects
 * on skip, and nobody else awaits it, so the host page would log an uncaught
 * "Transition was skipped" (and error monitors would report it).
 */
function skip(transition: PageViewTransition | null | undefined): void {
  if (!transition) return;
  const ignore = () => {};
  transition.ready?.catch(ignore);
  transition.updateCallbackDone?.catch(ignore);
  transition.finished?.catch(ignore);
  transition.skipTransition();
}

let viewTransitionsEnabled = false;

function supportsCrossDocumentViewTransitions(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { CSSViewTransitionRule?: unknown }).CSSViewTransitionRule !==
      "undefined"
  );
}

/**
 * Opt this document into cross-document view transitions for the agent's
 * navigations only. `@view-transition` is a document-wide rule by nature, so a
 * navigation the visitor makes (a link, back/forward) has its transition
 * skipped on both sides: the site keeps its own behavior. Idempotent.
 */
export function enableAgentViewTransitions(): void {
  if (viewTransitionsEnabled || typeof document === "undefined") return;
  if (!supportsCrossDocumentViewTransitions() || !document.head) return;
  viewTransitionsEnabled = true;

  const style = document.createElement("style");
  style.id = VIEW_TRANSITION_STYLE_ID;
  style.textContent = "@view-transition{navigation:auto}";
  document.head.appendChild(style);

  // Old page: only the agent's own navigation animates.
  window.addEventListener("pageswap", (event: ViewTransitionEvent) => {
    if (!agentNavigating) skip(event.viewTransition);
    agentNavigating = false;
  });
  // New page: animate only when the previous page left a handoff for us.
  window.addEventListener("pagereveal", (event: ViewTransitionEvent) => {
    if (!agentArrival && !peekNavigationHandoff()) skip(event.viewTransition);
  });
}
