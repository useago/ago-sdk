/**
 * Prerender guard. A page the browser prerenders (Speculation Rules) runs its
 * scripts, the SDK included, before the visitor ever sees it. Until it is
 * activated (`document.prerendering` turns false, `prerenderingchange` fires)
 * the SDK must stay silent: no network, no stream, no session, no signals and
 * no visits, or a page the visitor never opened would count as one.
 */

type PrerenderDocument = Document & { prerendering?: boolean };

function doc(): PrerenderDocument | null {
  return typeof document === "undefined" ? null : (document as PrerenderDocument);
}

/** The current document is being prerendered and not shown yet. */
export function isPrerendering(): boolean {
  return doc()?.prerendering === true;
}

let activation: Promise<void> | null = null;

/**
 * Resolves once the document is shown: at once outside a prerender (and
 * outside a browser), on `prerenderingchange` inside one.
 */
export function whenActivated(): Promise<void> {
  const d = doc();
  if (!d || d.prerendering !== true) return Promise.resolve();
  if (!activation) {
    activation = new Promise<void>((resolve) => {
      d.addEventListener(
        "prerenderingchange",
        () => {
          activation = null;
          resolve();
        },
        { once: true },
      );
    });
  }
  return activation;
}

/**
 * Run `fn` now when the document is shown, or once it is activated. Returns a
 * cancel function (a no-op once `fn` ran).
 */
export function onActivated(fn: () => void): () => void {
  if (!isPrerendering()) {
    fn();
    return () => {};
  }
  let cancelled = false;
  void whenActivated().then(() => {
    if (!cancelled) fn();
  });
  return () => {
    cancelled = true;
  };
}
