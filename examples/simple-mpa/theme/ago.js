// What a PrestaShop / WordPress theme would put on every page: one module
// script that mounts the AGO bubble and lets the agent open pages. Every link
// on this site is a full page load.
//
// The SDK comes from the local build (`npm run build` at the repo root). On a
// real site, import it from the CDN instead:
//   import { mountChatWidget } from "https://esm.sh/@useago/sdk@1/widget";
import { mountChatWidget } from "../../../dist/widget.js";

// Demo switches, kept for the tab (they must survive the page loads):
//   ?backend=http://127.0.0.1:8792  use the scripted mock backend
//   ?legacy=1                       navigate the old way (to compare)
//   ?smooth=0                       no prerender, no view transition
//   ?autotour=1&report=1            (tests) start the tour on its own and post
//                                   each page's prerender / transition facts
//                                   to the mock backend
const params = new URLSearchParams(location.search);
for (const name of ["backend", "legacy", "smooth", "autotour", "report"]) {
  if (params.has(name)) sessionStorage.setItem(`ago_demo_${name}`, params.get(name));
}
const setting = (name) => sessionStorage.getItem(`ago_demo_${name}`);
const legacy = setting("legacy") === "1";
const smooth = setting("smooth") !== "0";

// The shop root (`/examples/simple-mpa/` when the repo root is served).
const ROOT = new URL("../", import.meta.url).pathname;
const routes = [
  { name: "home", path: ROOT, description: "Shop home page" },
  { name: "bikes", path: `${ROOT}velos/`, description: "All bikes" },
  { name: "cityBike", path: `${ROOT}velos/ville/`, description: "Product page: the Lyon city bike" },
  { name: "gravelBike", path: `${ROOT}velos/gravel/`, description: "Product page: the Vercors gravel bike" },
  { name: "cart", path: `${ROOT}panier/`, description: "The shopping cart" },
];

const widget = mountChatWidget(document.body, {
  placement: "bubble",
  title: "Vélos Ligerio",
  config: {
    baseUrl: setting("backend") || "https://playground.api.useago.com",
    agent: "generic-guide",
  },
  // No `navigate`: every navigation is a full page load, handled by the SDK.
  navigation: legacy
    ? undefined
    : { routes, prerender: smooth, viewTransition: smooth },
});

// What the visitor is looking at, so the agent can talk about it.
widget.client.addDynamicContext("page-content", () => ({
  name: "Page content",
  description: "The main content of the page the visitor is on.",
  data: { text: document.querySelector("main")?.innerText.trim().slice(0, 1500) ?? "" },
}));

if (legacy) {
  // The old way: navigate from inside the function, mid-turn.
  widget.client.registerNavigationFunction((path) => location.assign(path), routes, {
    fullPageLoad: false,
  });
}

if (setting("report") === "1") reportPage(setting("backend"));
if (setting("autotour") === "1") {
  sessionStorage.setItem("ago_demo_autotour", "done");
  widget.open?.();
  void widget.sendMessage("Fais-moi la visite");
}

/** Tell the mock backend how this page was shown (tests without DevTools). */
function reportPage(backend) {
  const facts = { path: location.pathname, viewTransition: null };
  addEventListener("pagereveal", (event) => {
    const vt = event.viewTransition;
    if (!vt) return;
    facts.viewTransition = "pending";
    vt.ready.then(
      () => (facts.viewTransition = "ran"),
      () => (facts.viewTransition = "skipped"),
    );
  });
  const send = () => {
    const nav = performance.getEntriesByType("navigation")[0];
    const activationStart = nav?.activationStart ?? 0;
    const panel = document.querySelector(".ago-chat-widget-bubble");
    fetch(`${backend}/__mock/report`, {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({
        ...facts,
        prerendered: activationStart > 0,
        // Requests the SDK made before the visitor saw the page: must be 0.
        sdkRequestsWhilePrerendering: performance
          .getEntriesByType("resource")
          .filter((e) => e.name.includes("/api/sdk/") && e.startTime < activationStart).length,
        panelOpen: !!panel && getComputedStyle(panel).display !== "none",
      }),
    });
  };
  const whenShown = () => setTimeout(send, 100);
  if (document.prerendering) document.addEventListener("prerenderingchange", whenShown, { once: true });
  else whenShown();
}

// For the browser test and for poking at it from the console. A demo page may
// do this; the SDK itself never writes to window.
window.agoDemo = widget;
