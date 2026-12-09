# Multi-page sites

On PrestaShop, WordPress, Magento and other classic sites, every link loads a
new page. The SDK carries the conversation across those page loads: the agent
can open a page for the visitor, the panel comes back as it was, and the
agent's answer goes on by itself on the new page.

Paste this in your theme's `<head>`, on every page:

```html
<script type="module" blocking="render">
  import { mountChatWidget } from "https://esm.sh/@useago/sdk@1/widget";

  mountChatWidget(document.body, {
    config: { baseUrl: "https://playground.api.useago.com", agent: "generic-guide" },
    placement: "bubble",
    // No `navigate`: every navigation is a full page load, handled by the SDK.
    navigation: {
      routes: [
        { name: "home", path: "/", description: "Home page" },
        { name: "bikes", path: "/bikes", description: "All bikes" },
        { name: "product", path: "/bikes/:slug", description: "A bike's product page" },
        { name: "cart", path: "/cart", description: "The shopping cart" },
      ],
      prerender: true,
      viewTransition: true,
    },
  });
</script>
```

Ask "show me your bikes" and the agent opens `/bikes`, then keeps talking there.
Swap the `baseUrl` for your own `https://YOUR-DOMAIN.api.useago.com` when you
have a tenant, and the routes for your site's real pages.

`blocking="render"` holds the first paint until the panel is drawn, so it never
flickers closed then open. Browsers that ignore the attribute show it one frame
later.

## What happens when the agent opens a page

1. The agent calls `navigateToPage`. The SDK checks the target is a declared
   route on the same site, and does not leave yet.
2. The SDK submits the function result. The backend pauses the turn
   (`WAITING_CLIENT`). Nothing is streaming, so nothing can be cut off.
3. Only then does the page change. Before it does, the SDK leaves a note in
   `sessionStorage` (this tab only): which paused turn to resume, and on which URL.
4. On the new page, the SDK finds the note, waits until the page is parsed and
   its scripts have registered their functions, then resumes the turn (`POST /messages/{id}/continue`) with that page's
   functions and context. The note is used once and expires after a minute.

Nothing runs twice: the navigation already has its result, so the new page only
resumes. A call that needs the visitor's approval (see
[Approval gate](functions-and-context.md#approval-gate-ask-before-running)) is
approved or rejected on the current page, before anything moves.

## What the panel keeps

Per tab, in `sessionStorage` under `ago_ui_state`, for two hours:

| Kept | Notes |
| --- | --- |
| Open or closed | A panel the visitor closed stays closed. |
| Screen | Home, conversation or chat history. |
| Unsent draft | Text only. Attached files are not kept. |
| Scroll position | Or "at the bottom", which keeps following new text. |
| The last 30 messages | Drawn at once, then replaced by the server's copy. No attachment URLs (they are signed). |

No token or secret is stored. The teaser bubble does not pop up again on the
next page of a conversation.

This is on by default when `navigation` has no `navigate`. On a single-page app,
or without agent navigation, turn it on with `keepUiState: true`.

If the visitor clicks a link while the agent is answering, the answer goes on
on the server. The next page keeps the text that was already on screen and
shows the whole answer as soon as it ends.

## Make it instant (optional)

Both options are off by default and do nothing in browsers that lack them.

- **`prerender: true`** loads the target in the background as soon as the agent
  picks it, through
  [Speculation Rules](https://developer.mozilla.org/docs/Web/API/Speculation_Rules_API).
  By the time the result is submitted, the page is ready. `"prefetch"` only
  fetches its HTML. Browsers without Speculation Rules get a
  `<link rel="prefetch">`. With a Content-Security-Policy, allow inline rules
  with `script-src 'inline-speculation-rules'`.
- **`viewTransition: true`** turns on cross-document view transitions
  (`@view-transition { navigation: auto }`) and names the panel `ago-panel`, so
  it stays in place while the page changes behind it. Only the agent's
  navigations animate: the visitor's own clicks keep your site's behavior.

A prerendered page runs your scripts before anyone sees it. The SDK stays silent
there: no request, no stream, no session, no signal, no visit, until the page is
shown (`document.prerendering` turns false).

## Custom panel on the client

The core client does the same without the widget. Pass `null` instead of a
`navigate` callback:

```ts
import { AgoClient, createUiStateStore } from "@useago/sdk";

const client = new AgoClient({ baseUrl: "https://playground.api.useago.com" });
client.registerNavigationFunction(null, routes, { prerender: true });

// The resumed turn streams like any answer: message:start, message:chunk...
client.on("navigation:arrived", ({ conversationId }) => showConversation(conversationId));

// Keep your own panel's state across pages, before the first paint.
const ui = createUiStateStore({ key: "ago_ui_state_my_panel" });
if (ui.read()?.open) panel.open();
client.on("navigation:leaving", () => ui.write({ open: panel.isOpen() }));
addEventListener("pagehide", () => ui.write({ open: panel.isOpen() }));
```

In React, `useAgoNavigation(null, routes)` does the same. If your own code must
also stay silent on a prerendered page, wait for `whenActivated()`.

## Try it

[`examples/simple-mpa`](../../examples/simple-mpa) is a five-page shop built
from static HTML, loading the SDK the way a theme would. Run it against the
playground, or against the scripted backend next to it to watch the agent visit
three pages in a row.

<details>
<summary><strong>Reference</strong></summary>

`mountChatWidget` options:

| Option | Default | What it does |
| --- | --- | --- |
| `navigation.routes` | | The pages the agent may open. `:param` placeholders become arguments. |
| `navigation.navigate` | | Your router, on a single-page app. Omit it on a multi-page site. |
| `navigation.prerender` | `false` | `true` (prerender) or `"prefetch"`. |
| `navigation.viewTransition` | `false` | Cross-document view transition for the agent's navigations. |
| `navigation.catalogue` | `"inline"` | `"onDemand"` for a large route table, as in [Functions & context](functions-and-context.md). |
| `navigation.fullPageLoad` | `true` without `navigate` | Force the full-page behavior even with a `navigate` callback. |
| `keepUiState` | `true` without `navigate` | Keep the panel's UI per tab. `{ key }` for a second panel. |

Client:

| API | What it does |
| --- | --- |
| `registerNavigationFunction(null, routes, opts)` | Full-page navigation (same options as above). |
| `resumeAfterNavigation()` | Resume the turn that opened this page. Runs by itself once navigation is registered. |
| `navigation:leaving` event | The SDK is about to load the agent's page. Save your UI state. |
| `navigation:arrived` event | This page was opened by the agent; its turn is about to resume. |
| `createUiStateStore(options)` | Read and write a panel's UI state per tab. |
| `isPrerendering()`, `whenActivated()` | The prerender guard the SDK uses. |

The backend contract is the existing pause mode
(`client_functions_mode: "pause"`, the tool-call submit, and
`/messages/{id}/continue`). Nothing new is needed on the server.

One gap, on the backend side: `GET /conversations/{id}` returns an answer that
is still running (or paused) with an empty `content`, because the text is saved
when the answer ends. The SDK keeps what it already shows, so nothing is lost,
but an answer the visitor walked away from only appears in full once it is
done. Saving the partial text while it streams (or a way to re-attach to the
running stream) would let the next page show it filling in.

</details>
