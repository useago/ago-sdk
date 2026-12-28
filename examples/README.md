# Examples

Runnable example apps for `@useago/sdk`, one per stack.

| Example | Stack | Entry |
| --- | --- | --- |
| [`client-portal/`](client-portal/) | React + Vite, client portal for anonymous visitors and signed-in customers using the local SDK build | [Setup](client-portal/README.md) |
| `simple-react/` | React + Vite | `npm run dev` |
| `glacier/` | React + Vite (ice-cream shop: functions + navigation) | `npm run dev` |
| `simple-expo/` | React Native (Expo + expo-router): a Tut Tut-style delivery app where the assistant fills the order form, tracks parcels and quotes prices. See its [README](simple-expo/README.md) to test a local SDK build. | `npm start` |
| `simple-vue/` | Vue 3 + Vite | `npm run dev` |
| `simple-angular/` | Angular | `npm run dev` |
| `simple-ts/` | Vanilla TypeScript; `/bubble.html` is the floating bubble | `npm run dev` |
| `simple-html/` | Plain HTML (no build); `bubble-widget.html` is the floating bubble; `error-watcher.html` plants three bugs and lets the agent see them (needs the local build, see the file header) | open the `.html` file |
| `vue-widget/` | Embeddable widget in Vue | open `index.html` |
| `simple-mpa/` | Static multi-page shop (every link reloads, like PrestaShop): the agent opens pages and the chat carries over. Uses the local build | `node examples/simple-mpa/serve.mjs` |

The signed-in portal needs a customer JWT. Most other examples default to the public demo account, so they answer out of the box
with no signup and no API key:

```
baseUrl: https://playground.api.useago.com
agent:   generic-guide
```

Point `baseUrl` at your own domain (e.g. `https://YOUR-DOMAIN.api.useago.com`)
and set `agent` to your own slug to chat with your agents.

## How they depend on the SDK

The npm examples that use the **published package** skip 1.22.1. Its npm
tarball is missing `client.portal` and `getUnreadCount()`. The range accepts
1.22.0 and later 1.x releases starting at 1.22.2.

```json
"@useago/sdk": "1.22.0 || ^1.22.2"
```

```bash
npm install
npm run dev
```

### Plain HTML / CDN

The `simple-html/` files import the published package from a CDN
(`https://esm.sh/@useago/sdk@1/...`), so opening any of them directly in a
browser works with no build step and no server.

## Working on the SDK source

To run an example against your local source instead of the published package,
swap that line in the example's `package.json` for a local monorepo link, then
build the SDK and reinstall:

```jsonc
// in the example's package.json
"@useago/sdk": "file:../.."
```

```bash
npm install && npm run build   # from the repo root, produces dist/
```

The `simple-html/` files each have a commented swap to the local build
(`../../dist/*.js`). Serve the repo (`python3 -m http.server`) and open
`http://localhost:8000/examples/simple-html/chat-widget.html` — `file://` pages
cannot import local modules.

See the [main README](../README.md) and the [docs](https://ago.mintlify.app) for the
full API.
