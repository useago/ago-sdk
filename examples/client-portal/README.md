# Client portal with React

This example uses the public AGO SDK for chat, history, sharing, feedback,
documentation and support. In signed-in mode your application supplies the
customer identity. Anonymous mode uses the public chat settings and the
SDK’s browser-specific visitor ID.

## Install and test

```bash
# From the SDK repository
npm ci
npm run build
cd examples/client-portal
npm ci
npx playwright install chromium
npm test
```

The browser tests build the portal and simulate SDK responses and sign-in.
They need no credentials.

## Try anonymous chat

From `examples/client-portal`, run the local proxy without any customer token.

```bash
AGO_API=https://YOUR-DOMAIN.api.useago.com npm run dev -- --mode anonymous
```

Open the localhost URL printed by Vite. Choose a pre-chat option or enter
an email if the workspace requires it. Conversation history stays with this
browser profile and origin. Open a private window to try another visitor.
Attachments, guided questions, feedback and agent-requested support forms
depend on the workspace settings and replies.

Private documentation, sharing excerpts, agent groups and tool approvals
require signed-in access. Authentication failures never switch the portal
to anonymous mode. To build for visitors, run `npm run build -- --mode anonymous`
and configure a public `ago-api` origin or serve the SDK API on the same origin.
Do not configure a sign-in endpoint for this mode.

Chat and documentation use the same SDK client and workspace by default.
To test `/docs`, [share an article with visitors](../../docs/general/client-portal.md#knowledge-base).
If your pre-chat form grants the required permission, open **Chats**, answer
the question and return to **Documentation** in the same browser.

A refused request shows an access notice. An empty list means no items
match this visitor's permissions. During a visit, internal citations to the last article
opened and other articles in its navigation tree reopen the reader.
Other citations use the URLs returned by the SDK. To try the documentation
with a verified customer, use the signed-in mode below.

## Open the signed-in portal locally

Use a test workspace with signed customer identity enabled. Set `AGO_API`
to its API origin and supply a short-lived test customer JWT through your
shell or a local, ignored `.env.local` file. The workspace must trust the
issuer and grant the customer access through Access Control. The anonymous
playground cannot provide a customer's history.

```bash
export AGO_API=https://YOUR-DOMAIN.api.useago.com
read -rs -p "Test customer JWT " AGO_DEMO_TOKEN
export AGO_DEMO_TOKEN
npm run dev
```

Open the localhost URL printed by Vite. To test switching between customers,
supply a second test customer's token in `AGO_DEMO_TOKEN_2` before starting
Vite. Use the account menu to switch or sign out. This resets the page and
clears the current draft. The local proxy forwards SDK requests using these
test identities. Keep the server on localhost and use synthetic accounts.
Anyone with access to the proxy can act as a test customer. The proxy is
absent from the production build.

## Try the customer journeys

- In the account menu, choose French, English, German, Spanish, Italian or
  Portuguese. French is the initial language. Workspace content and custom
  fields depend on the translations available in AGO.
- Choose an agent group, type `@` to select an agent or choose a starter.
  Try an image attachment, a guided question and a follow-up.
- Open a past conversation to rate a reply, share an excerpt, print a
  question with its answer and sources, or export the conversation as
  Markdown. Another customer can continue from an excerpt in a private copy.
- In Documentation, open a topic, follow an article link or prepare a
  question. API pages support local references and composed schemas.
- Try a ticket or a satisfaction question if the workspace offers them.
  Embedded ticket forms run in an isolated iframe. Providers that depend
  on the parent page or its cookies may need additional integration.

Available controls depend on workspace and agent settings. Search filters
the conversation titles and documentation topics already loaded. Mermaid
diagrams load on demand. A chart accepts numeric `values` with optional
`labels` or a list of objects with a name and a numeric value. A confirmation
records the customer's decision. Any external action belongs to the tool
that requested the decision.

## Connect a signed-in application

Set the following optional metadata in the head of `index.html`. Use a
same-origin session endpoint provided by your application. Replace the
example URLs and omit the demo tokens when using this configuration.

```html
<meta name="ago-session" content="/account/ago-session" />
<meta name="ago-login" content="/sign-in" />
<meta name="ago-api" content="https://YOUR-DOMAIN.api.useago.com" />
<meta name="ago-name" content="Help center" />
<meta name="ago-logo" content="/brand/logo.svg" />
<meta name="ago-icon" content="/brand/assistant.svg" />
<meta name="ago-color" content="#03182f" />
```

- `GET` on your session endpoint returns JSON with a stable string
  `subject`, a signed `userJwt` and a numeric `expiresAt` in Unix seconds.
  The JWT must include the customer's `sub`, `email` and
  `email_verified: true`. Return a fresh token before expiry and prevent
  response caching. A `401` or `403` shows the sign-in link.
- The portal holds the token in memory and requests a replacement before
  expiration. A change of subject resets the current page and SDK client.
- `DELETE` on the same endpoint signs the customer out. Validate the session
  and request origin in the host application. The request sends
  `X-Requested-With: AGO-Portal`. Return a success status after sign-out.
- Without `ago-session` or demo credentials the app expects the host to
  authenticate SDK requests. The default API origin is the page origin.

Keep tokens, API keys and signing keys out of bundled code and
`VITE_*` environment variables. Serve the built app over HTTPS with a
fallback to `index.html` for direct links to `/chat/`, `/docs/`,
`/knowledge-base/`, `/bundle/` and `/share/`.
