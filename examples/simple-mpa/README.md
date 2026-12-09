# simple-mpa

A five-page shop made of static HTML, where every link loads a new page, the
way PrestaShop, WordPress or Magento work. Each page loads the SDK from one
module script in its `<head>` (`theme/ago.js`), like a theme would. The agent can
open pages, and the conversation carries over.

```bash
npm install && npm run build      # at the repo root: the example uses dist/
node examples/simple-mpa/serve.mjs
```

Open http://127.0.0.1:8791/examples/simple-mpa/ and ask the assistant to show
you the city bike. It answers from the public playground.

## Scripted backend

`mock-backend.mjs` answers like the real backend, with the same endpoints and
stream frames, but its agent always does the same thing. Ask for "la visite" and
it walks you through three pages in a row; ask for "un long guide" for a slow
answer you can click away from.

```bash
node examples/simple-mpa/mock-backend.mjs   # http://127.0.0.1:8792
```

Then open http://127.0.0.1:8791/examples/simple-mpa/?backend=http://127.0.0.1:8792

## Switches

Kept for the tab, so they survive the page loads:

| Query | Effect |
| --- | --- |
| `?backend=URL` | Use another backend (the scripted one above). |
| `?smooth=0` | No prerender, no view transition. |
| `?legacy=1` | Navigate the old way, from inside the function, to compare. |
| `?autotour=1&report=1` | Used by the browser test: start the tour alone and report each page's prerender and transition facts to the scripted backend. |

The browser test is `tests/e2e/simple-mpa.spec.ts` (`npm run test:e2e`). See
[Multi-page sites](../../docs/general/multi-page-sites.md).
