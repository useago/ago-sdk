# Changelog

All notable changes to `@useago/sdk` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.22.2] - 2026-12-28

### Fixed

- **Widget on phones:** the 1.22.1 keyboard and scrolling fixes were missing from the published package.

## [1.22.1] - 2026-12-22

### Changed

- **Widget on phones** (inline and side placements): the keyboard stays open after a message is sent, from the keyboard, the send button or a suggested reply. The field stays typable while the agent answers; only sending waits for the answer. The bubble placement keeps its behavior.
- **Widget**: the jump-to-latest button scrolls smoothly instead of jumping (instant with reduced motion). A long way up, it skips most of the distance first so the animation stays short.

### Fixed

- **Widget on phones**: opening the keyboard in the full-screen chat no longer pushes the first messages off screen (mostly on iPhone). The full-screen chat now fits the visible part of the screen, and the bubble placement's full-screen panel shrinks above the keyboard instead of sitting under it.

## [1.22.0] - 2026-12-16

### Added

- [Build a signed-in client portal](docs/general/client-portal.md) with `client.portal`. Load each customer's agents and documentation, share an excerpt and continue in a private conversation. Requires an AGO workspace with the portal API and verified customer identity.
- [React portal example](examples/client-portal) with guided questions, customer feedback, ticket forms and conversation history. Its anonymous mode lets visitors chat and browse [articles shared with them](docs/general/client-portal.md#knowledge-base) without a JWT. Use `mountTicketForm` from `@useago/sdk/widget` to show a support form in your own interface.
- **Multi-page sites** (PrestaShop, WordPress, Magento: every link loads a new page). Register the navigation without a callback, `registerNavigationFunction(null, routes)`, or give `mountChatWidget` a `navigation: { routes }` option without `navigate`. When the agent opens a page, the SDK submits the result, waits for the turn to pause, then loads the page; the next page resumes the turn by itself (`POST /messages/{id}/continue`), once, with its own functions and context. Same-origin declared routes only; a call that needs approval is decided before the page changes. `resumeAfterNavigation()` and the `navigation:leaving` / `navigation:arrived` events for custom panels. See [Multi-page sites](docs/general/multi-page-sites.md).
- The widget keeps its UI per tab across page loads (`keepUiState`, on by default with full-page navigation): open or closed, screen, unsent draft, scroll position and the last 30 messages (no attachment URLs), drawn at mount so the panel is back before the first paint. The teaser no longer pops up again mid-conversation. `createUiStateStore()` does the same for a custom panel.
- `navigation.prerender` loads the agent's target in the background (Speculation Rules, or a prefetch link) as soon as the agent picks it, and `navigation.viewTransition` keeps the panel in place with a cross-document view transition. Both opt-in and feature-detected; only the agent's navigations animate.
- A prerendered page stays silent: no request, stream, session, proactive signal or visit until it is shown. `isPrerendering()` and `whenActivated()` are exported.
- `useAgoNavigation` (React, Vue) and `AgoService.registerNavigationFunction` accept `null` and pass the new options through.

### Fixed

- React `useChat` / `useMessages`: a `conversationId` given on the first render was never loaded, so the transcript stayed empty (for example when a custom panel reopens the visitor's conversation after a page load). It now loads, and a conversation the hook adopted from its own answer is still not reloaded.
- An agent's navigation on a multi-page site cut the turn: the page unloaded before the result was submitted, and the turn stayed paused forever. Calling `resumePendingClientFunctions` on the next page navigated again, in a loop.
- `mountChatWidget`: a turn that paused on a client function and resumed lost the text written before the pause when it finished (the final message only carries the last stream's text).
- `mountChatWidget`: an answer still running when the visitor followed a link now shows in full on the next page once it ends, instead of staying cut until the next reload. The text already on screen is kept meanwhile (the backend returns a running answer without its text).

## [1.21.0] - 2026-12-10

### Added

- **Visitor email.** When the visitor's permission asks anonymous visitors for their email, `mountChatWidget` (all placements) and `<ChatWidget>` ask for it before a new conversation, in place of the home screen or the composer. Continuing an existing conversation is not affected. For a visitor without `userEmail`, the widget now reads `GET /api/sdk/v1/config` once on mount to know; speech to text shares that request. A message refused for the missing email is held and sent once the email is saved (`<ChatWidget>` keeps it in the composer instead). The ticket form then starts from that email, still editable. For a custom UI: the `visitor_email_required` error code, `client.submitVisitorEmail(email)`, and `visitorEmailRequired` / `visitorEmail` on `getConfig()`. Labels in six languages. Needs an AGO backend with the visitor email setting; older backends never ask. See [Visitor email](docs/general/core.md#visitor-email).

## [1.20.0] - 2026-12-08

### Added

- **Images and files in answers.** Files a tool attaches to the answer (the image generation tool's image, for example) arrive with the stream's final frame on the answer's `attachments`, so they show without a reload, and again on every `getConversation`. `<Message>`, `<ChatWidget>` and `mountChatWidget` (both placements) show an image on an answer large, after the text (full width, up to 28rem tall, click to open in a new tab); the visitor's uploads stay thumbnails. Inline only when `isSafeImage` is true, as before. See [Images and files in answers](docs/general/core.md#images-and-files-in-answers).
- "Creating the image…" with a placeholder where the image goes, shown while the backend reports the image generation tool as running. In six languages; override it with `toolCallForm.labels.generatingImage`. For a custom UI: `runningToolProgress(message)`, `toolProgressFor(toolType)` and `TOOL_PROGRESS` from `@useago/sdk`. Today's backend reports the tool only once the image is ready, so this shows once the backend sends a start frame.
- Angular: `AgoService.toolCalls$`, the tool calls of the answer as they start and finish.

### Changed

- React `useMessages` now puts a running image generation tool call on the answer being written, so `<Message>` can show its progress.

### Fixed

- The name of a non-image file the visitor sent was white on a white chip in `<Message>` and `mountChatWidget` (inline and side placements). It now uses the text color.

## [1.19.0] - 2026-11-30

### Added

- **Recorded sessions** for remote assistance (`remoteAssist.recording`, off by default). When the AGO workspace records its sessions and the page allows it next to `liveView`, the live view is kept so the support team can replay the session. The consent prompt says so before the visitor accepts and the banner shows "Recorded". `RemoteAssistSession.recording` tells a custom UI to announce it. Labels in six languages. Needs an AGO backend with session recording; older backends never record.

## [1.18.0] - 2026-11-28

### Added

- **Voice calls** for remote assistance (`remoteAssist.voice`, off by default). During an accepted session, the support agent can call the visitor: "Jane is calling you" with Answer and Decline, then Mute and Hang up in the banner. The browser asks for the microphone when the visitor answers; refusing it declines the call. The audio goes browser to browser through an encrypted relay that also hides each side's address, and is not recorded. Either side hangs up without ending the session. `RemoteAssistSnapshot.call`, `RemoteAssistSession.voice`, `client.remoteAssist.acceptCall()`, `declineCall()`, `hangUpCall()`, `setCallMuted()`, the same actions on `useRemoteAssist` (React, Vue), the `remoteAssist:call` event, and labels in six languages. Needs an AGO backend with voice calls; older backends never ring.

### Fixed

- **Live view**: the support agent sees the visitor's pointer stop exactly where the mouse stopped (the last moves of a gesture were dropped) and follow it with less delay.

## [1.17.0] - 2026-11-27

### Added

- **Human takeover.** Replies from a person on your team show with their name (`role: "staff"`, `staffName`), takeover events render as centered lines (`role: "system"`, parsed `marker`), and a status line says "Waiting for an agent" or "You are talking with Jane". Replies arrive live for the conversation on screen (the active conversation) while a person is involved, and the agent sees when they were read. New: `useHandoff` (React, Vue), `useChat().handoff`, `client.getHandoff()`, `client.setConversationVisible()`, and the `handoff:changed`, `conversation:updated` and `message:handoff-paused` events. In six languages.
- **Remote assistance** (`remoteAssist`, off by default). During a takeover, the support agent can ask the visitor for help on the page. Once the visitor accepts, in that tab only, the agent sees the page and its state, the recent JavaScript errors when `errorWatcher` is on, calls your registered functions (approval rules apply), and, with `screenshot`, takes a screenshot of the viewport with password, card, one-time-code and `data-ago-mask` fields painted over. A banner with a Stop button stays up for the whole session. Keep a function from the agent with `remote: false`. Build your own prompt with `useRemoteAssist` (React, Vue) or `client.remoteAssist`. See [Human takeover and remote assistance](docs/general/human-takeover-and-remote-assist.md).
- `ActivityActor` gains `"support"` for actions run by the support agent.
- **Live view** for remote assistance (`remoteAssist.liveView`, off by default). Once the visitor accepts, the support agent watches the page live and can click in it. A click only runs the registered function the clicked element is declared for: `data-ago-action` (with `data-ago-args`), `data-ago-state` and `data-ago-value` (typed by the page-state function's schema, `data-ago-state-function` to pick another function), or a same-origin link to a route given to `registerNavigationFunction` (`navigateToPage`). `data-ago-ignore` stops it. `remote: false` and approval rules apply as for any remote call, and the click is refused if the page changed since the agent saw it. Password, card, one-time-code and `data-ago-mask` fields, the selectors in `liveView.mask` and the SDK's own prompts are left out of the recording. The recorder (rrweb) is a separate file loaded only when a session with live view starts. `RemoteAssistSession.liveView`, `RemoteAssistCommand.kind` `"click"`, and a consent line in six languages.

### Changed

- A message sent while a person has the conversation no longer ends in an empty assistant bubble or an empty-reply warning: `sendMessage` resolves with `handoffPaused: true` and `message:complete` does not fire.
- `capturePage` and `collectSupportEvidence` now render with the same bundled renderer as remote assistance (modern-screenshot). `html2canvas-pro` is no longer a dependency, so installs are lighter. Same options, same exclusions.

## [1.16.0] - 2026-11-12

### Added

- **Several conversations at once.** `client.conversation(id?)` returns one object per conversation, with its own messages, answer and Stop. Answers keep streaming in the background and never show up in another conversation. See [Several conversations at once](docs/general/conversations.md).
- React `useConversationChat(conversationId?)` hook built on it.
- A conversation that is not on screen gets its client-function calls refused (code `conversation_not_active`), and the agent is told why. The conversation on screen is the one the user last sent in, opened with `getConversation`, or shows with `useConversationChat`; `client.setActiveConversation(id | null)` names it yourself (`null` refuses nothing).
- `client.onGeneratingChanged(listener)` and `client.getActiveConversation()`.
- `AgoMessage.functionCalls` (client-function calls with their live status) on messages held by a conversation object, and `contentOffset` on their calls.
- Optional `messageId` on `ClientFunctionInvocation`, and optional `conversationId` and `messageId` on `function:result`. `message:error` now fills its optional `conversationId` and `messageId`.
- The active conversation polls the server while a reload left its last answer running. Sending a message stops the polling instead of waiting for it.
- Backend form submissions (`{ via: "backend" }`) send the conversation the form was filled in, so AGO links each submission to its conversation. `submitFormCollector` takes an optional `conversationId` for submissions made outside a collector.
- `continueMessage(messageId, conversationId?)`: name the conversation when resuming a turn paused before a reload.

### Changed

- `useMessages` and `useChat` (React and Vue) no longer receive other conversations' events.
- `stop()` and `isGenerating()` with no argument apply to the conversation on screen (before: the last answer started), or to every conversation when none is active. Pass a `conversationId` for one conversation.
- A second `sendMessage` in the same conversation waits for the running answer to end (before: both streamed at once).
- `@useago/sdk/angular`: `function:result` and `function:invoke` payloads carry the new optional ids.

## [1.15.0] - 2026-11-03

### Added

- `@useago/sdk/support` exports `collectSupportEvidence` and `capturePage` to prepare error logs and optional screenshots as regular ticket attachments. The screenshot renderer loads on demand; collection does not upload files or submit a ticket.
- Approval gates for WebMCP function calls, using the existing approval policy and approve/reject APIs.
- **React Native (Expo) support.** New `@useago/sdk/native` entry with the provider and hooks, without DOM components. See the [React Native guide](docs/frameworks/react-native.md) and `examples/simple-expo`.
- `fetch` config option to pass the `fetch` implementation (e.g. `expo/fetch`, which streams).
- `storage` config option to persist the generated `widgetId` where there is no `localStorage`.
- File uploads (`sendMessage`, `transcribeAudio`, `createTicket`) accept React Native `{ uri, name, type }` files, sent with `XMLHttpRequest` (no `fetch` can upload them). `toAgoFile` maps Expo picker assets to that shape.
- `getCurrentPath` navigation option, so the `current-page` context works without a URL bar (e.g. expo-router's `usePathname()`).

### Changed

- A reply without a streaming body (React Native's built-in `fetch`) is now read in one piece instead of failing with `stream_no_body`.
- Streamed replies decode without a global `TextDecoder`.

## [1.14.2] - 2026-10-28

### Added

- Tool identity metadata in streamed events and conversation history, including `toolType` for ticket-form loading UIs.

### Fixed

- Tool statuses such as `running` and `waiting_input` no longer overwrite the assistant message status.

## [1.14.1] - 2026-10-22

### Fixed

- **Launcher theming.** `colors.button` (and `theme.launcherBg`, `theme.brand` for side panels) now reaches the floating launcher. It is mounted outside the panel, so it never inherited the `--ago-*` tokens and stayed `#007bff`.
- **Numbered lists in the widget.** Steps separated by blank lines (`1. ...\n\n2. ...`) now render as one list instead of a run of "1." lists. Indented paragraphs under an item stay inside it, and a list that resumes after other content keeps its number (`start`).

## [1.14.0] - 2026-10-19

### Added

- UI and configured ticket-form translations in six languages. Language switching preserves drafts, attachments and submission state; explicit wording overrides remain supported.

## [1.13.3] - 2026-10-13

### Added

- **Form submission start notifications.** Use `form:submitting`, the
  `onFormSubmitting` helper, or the widget callback to show a loading state
  after validation and before submission starts. Concurrent submits share one
  start notification; success and failure use the existing outcome events.

- **WebMCP `consequentialHint` and `debugging` annotations.** Both are now
  supported in `webmcp.annotations` and forwarded to browser agents.
  `consequentialHint` describes significant, real-world, or irreversible
  effects; `debugging` marks developer tools. These annotations do not change
  AGO's in-app agent or approval behavior. `consequentialHint` remains
  independent of `requiresApproval`.

## [1.13.1] - 2026-09-21

### Added

- **`catalogue: "onDemand"` for navigation.** Route descriptions ride in the
  prompt on every message, so a large table costs on every turn. Pass
  `registerNavigationFunction(navigate, routes, { catalogue: "onDemand" })`, or
  the same third argument to `useAgoNavigation`, and they move into a read-only
  `listPages` companion instead. `navigateToPage` keeps the page names as its
  `page` enum, and an unknown page answers with the valid names. On a large
  table this can cut the tool's schema by around 70%.
- **`section` on a route.** Makes `section` a required argument of `listPages`,
  so the agent asks for one group at a time and no single answer has to carry
  the whole catalogue. Only read under `catalogue: "onDemand"`.

Without `catalogue` the generated schema is unchanged.

- **WebMCP calls are reported to AGO for analytics.** With `webmcp` on, each call
  an external agent makes through the bridge is sent to AGO, so it shows up in
  the dashboard alongside the calls your AGO agent makes. One request per call,
  carrying the function name, arguments, the handler's result or its failure,
  the duration, and a per-tab id that groups one external agent's run of calls.
  The result is the same value your AGO agent's calls already store, under the
  same `maxResultBytes`. Best-effort: nothing blocks the call, and a failed
  report is not retried. There is no separate switch: turning `webmcp` on also
  turns reporting on.

### Fixed

- **`useAgoFunction` no longer re-registers on every render.** `parameters` was
  compared by identity, so a component that re-renders on navigation (anything
  calling react-router's `useNavigate`) unregistered and re-registered its
  function on every route change. Now compared by value, like `webmcp` already
  was.
- **A WebMCP navigation no longer triggers a continuation on the next turn.**
  `autoContinue` watched `function:invoke` without checking where the call came
  from, and the flag it sets is sticky. An external `navigateToPage` would sit on
  that flag until the user's next message completed, which then fired a hidden
  continuation prompt for something the agent never did.

## [1.13.0] - 2026-09-10

### Added

- **Knowledge language from your application.** Set `language: "fr"` on the
  client or `<AgoProvider language={locale}>` to send `Accept-Language` with
  SDK requests. Change it with `client.updateConfig({ language: "de" })`
  without recreating the client. AGO selects available knowledge translations
  and source titles. `null` clears the override; invalid locales are rejected
  before changing the configuration. `createAgo` accepts the same option.
- **Audio transcription.** Call `client.transcribeAudio(file, { signal })` to
  turn an audio file into editable text. The method uses the SDK's existing
  authentication and supports cancellation. It is also available through the
  Angular service and mock client. `getConfig()` exposes `speechToTextEnabled`
  for each permission, defaulting to `false` on older backends.
- **Dictation in the chat composer.** Set `speechToText: true` on
  `mountChatWidget`, or use `<ChatWidget speechToText />` in React. When the
  tenant enables transcription, the microphone opens a volume waveform with
  a timer and cancel/confirm controls. Confirming appends the transcript to
  the draft for editing before sending. Recordings stop after two minutes;
  closing the widget or changing conversations releases the microphone and
  cancels pending transcription.
- **Reusable React dictation controls.** Use `<ChatInput speechToText />` or
  `<SpeechToTextButton onTranscript={setDraft} />` in a custom composer.
  Translate the controls with `SpeechToTextLabels` and
  `DEFAULT_SPEECH_TO_TEXT_LABELS`. The waveform respects reduced motion.
- **WebMCP bridge (`webmcp` config).** Set `webmcp: true` and every registered
  client function is also registered as a
  [WebMCP](https://github.com/webmachinelearning/webmcp) tool on
  `document.modelContext`, so the tools written for AGO's agent are offered to
  whatever agent the user brings. A tool a page registers on mount is withdrawn
  when that page unmounts. In React it is a prop on `AgoProvider`. Off by
  default, and a no-op in browsers without WebMCP. Calls emit `function:invoke`
  and `function:result` like any other. There is no approval gate on them, and
  cancelling a call does not stop the handler.
- **`webmcp` on a function definition.** WebMCP-only metadata the AGO schema has
  no room for: `annotations` (`readOnlyHint`, `untrustedContentHint`) and
  `navigates`. `webmcp: false` keeps one function private to your own agent
  while the bridge is on.
- **`webmcp: { navigates: true }`.** A navigating function's WebMCP call is held
  open until the function registry has been quiet for 150ms (600ms when the
  destination registers nothing, 4s ceiling), so the caller reads the
  destination page's tools instead of the departing page's.
  Already set on the built-in `navigateToPage`, so `registerNavigationFunction`
  and `useAgoNavigation` need no change. Set it yourself on a custom function
  whose handler navigates.
- **`autoScroll: false` on the chat widget.** `mountChatWidget` follows new
  messages and streamed replies while the reader is at the bottom. Pass
  `autoScroll: false` and the reader keeps their position during a reply:
  sending a message or clicking the jump-to-latest button still moves to the end
  once, and nothing follows after that. Automatic following stays the default.

### Fixed

- `getConversation()` and `getMessages()` now preserve knowledge sources,
  including translated titles, when loading conversation history.
- **`webmcp` and `requiresApproval` are no longer dropped by the framework
  wrappers.** React's `useAgoFunction` dropped `webmcp`, and Vue's dropped both
  `webmcp` and `requiresApproval`, so `webmcp: false` was silently ignored and
  the function was mirrored anyway. An inline `webmcp` object is compared by
  value, so it does not re-register the function on every render.
- **`functions:changed` event** and `client.onFunctionsChanged(listener)`, fired
  when a function is registered, unregistered, or the registry is cleared. The
  dev panel now repaints its function list from it instead of waiting for a
  manual refresh.

## [1.12.0] - 2026-09-07

### Added

- **User metadata on messages.** Set `metadata` on the client config (or in
  `window.AGO.metadata`) and the JSON-serializable object rides along with every
  new message, both JSON and multipart uploads. `sendMessage(text, { metadata })`
  replaces the defaults for that message, `null` omits the field, and
  `updateConfig({ metadata })` changes it at runtime. In React, `useAgo`
  re-applies the `metadata` prop without recreating the client. The API stores
  it as widget metadata on the user, where field mappings can pull selected
  values into tickets. It is untrusted browser-supplied context, not a
  credential.
- **JavaScript errors as agent context.** Set `errorWatcher: true` (or options)
  on the client config and the page's recent JS errors ride along with every
  message as the `errors:recent` context entry: uncaught exceptions with file,
  line and stack, unhandled promise rejections, `console.error` calls (the
  method is wrapped, calls through, and is restored on `destroy()`), and
  errors the app hands over with `client.reportError(error, context?)`.
  Deduplicated with a `count`, capped at 10, pruned after 10 minutes, messages
  and stacks truncated. Options `maxErrors`, `maxAgeMs`, `maxStackChars`,
  `filter`. New client methods `enableErrorWatcher`, `disableErrorWatcher`,
  `reportError`, `getRecentErrors`, `clearErrors`; new event `error:captured`;
  new exports `ErrorWatcher`, `CapturedError`, `ErrorWatcherOptions`. Off by
  default: error messages can carry PII.
- **`jsErrors` proactive matcher.** Captured errors count as friction on the
  current route (`SignalsSnapshot.jsErrors`, reset on navigation), so a
  trigger can nudge right after a crash with `when: { jsErrors: 1 }`. Needs
  `errorWatcher` on; counts only, the messages stay in `client_context`.

### Fixed

- Ticket attachments become available when the dashboard form configuration
  finishes loading.
- Ticket forms now support multiple condition values, nested questions and
  conditional choices across ticketing providers. Changing a branch clears
  answers that no longer apply. Required questions are checked before sending,
  including those not yet revealed.
- Ticket forms respect option groups and order, fields marked always visible,
  format validation, priority by request type and dashboard success messages
  when the API supplies these settings.

## [1.11.0] - 2026-09-04

### Added

- **`loadHomeConfig` on the bubble widget: the home screen from the AGO
  dashboard.** `mountChatWidget(el, { placement: "bubble", loadHomeConfig: true })`
  takes the home title, the markdown subtitle and the starter cards from
  `GET /config` instead of the options, the way the hosted widget does. One
  request on mount, off the critical path: the panel renders with whatever the
  options set and re-renders when the config lands, and a failed request leaves
  the options in place. Each part is replaced only when the dashboard has a
  value for it, and the header keeps the `title` option. The dashboard's
  _widget starter_ (an opening message the agent sends by itself) fires when the
  panel is first opened, on a fresh visit only, never over a resumed thread.
- **`agentId` on `ConversationStarter`.** A starter card can name the agent
  that answers it. Dashboard starters carry their own.
- **`SdkPermissionConfig.homePage`.** `AgoClient.getConfig()` now maps the
  `home_page` block (`title`, `subtitle`, `home_starters`, `widget_starter`)
  when the backend sends one. A starter card shows its `description` and sends
  its `initial_message`; one with neither is dropped. New types
  `SdkHomePageConfig`, `SdkHomeStarter`, `SdkWidgetStarter`.

## [1.10.0] - 2026-09-03

### Added

- **`placement: "bubble"` on `mountChatWidget`.** The hosted embed widget
  without the iframe: a 54px launcher bottom right, a teaser bubble one second
  after mount, and a 550px panel with a home screen (title, markdown
  `subtitle`, `conversationStarters` cards), a conversation screen, and a chat
  history screen with relative times and a "New conversation" pill. Reopens
  the visitor's most recent thread when its last message is under two hours
  old (`autoResume`), goes full screen under 450px, closes on Escape, and
  takes the embed snippet's `colors` (`button`, `header` with gradients,
  `agentMessage`, `background`, `font`, `userMessage`) with the header text
  derived for contrast. New options `prompt`, `icon`, `colors`, `hideFooter`,
  `subtitle`, `conversationStarters`, `autoResume`, `labels`; new handle
  members `screen`, `showScreen`, `openConversation`, `newConversation`. New
  theme tokens `--ago-launcher-background`, `--ago-launcher-text-color`,
  `--ago-send-button-background`, `--ago-user-bubble-background`,
  `--ago-user-bubble-text-color`, `--ago-agent-bubble-text-color`,
  `--ago-panel-width`.
- **The ticket form renders in the vanilla widget.** The `form` tool call the
  agent's `ago_ticketing` tool opens now shows the tenant's contact form in the
  conversation, on every placement: inline fields from `GET /config`, the
  embedded (HubSpot) variant, the "not allowed" notice, a green success block,
  and the composer replaced by a "complete the form" card, then "ticket
  created" with a New conversation button. New `toolCallForm` option (labels,
  success text, `userEmail`, callbacks).
- **`AgoClient.getConfig()`, `AgoClient.createTicket()`, and
  `AgoClient.getUserIdentity()`.** `ToolCallData` carries the ticketing fields
  (`displayMode`, `askToTalkToHuman`, `allowedToCreateTicket`, `ticket`,
  `mode`, `ticketFormId`, `embedHtml`, `embedDescription`), streamed and
  persisted alike. New exported types `TicketForm`, `TicketField`,
  `SdkConfig`, `CreateTicketInput`, `CreateTicketResult`.

### Changed

- Nothing for the existing `inline`, `left`, and `right` placements. The
  `newConversation()` handle method is new on all of them.

## [1.9.0] - 2026-08-28

### Changed

- **`setPageState` result shape.** `applied` is now an array of field names
  (was a value map). The result also includes `unchanged: string[]` (always
  present) and `rejected?: Record<string, string>` (present when any field was
  refused). `success` is `false` when `rejected` is non-empty, `true` otherwise.

### Added

- **Per-field validation.** `setPageState` validates each field's type and enum
  against the declared schema before calling `set()`. Unknown control names are
  rejected with the list of available controls. A value equal to the current
  `get()` is skipped without calling `set()`.
- **Placeholder dropping.** `null`, `undefined`, and `""` are silently dropped
  instead of being applied. They appear in no result bucket.
- **`clearable` option on string controls.** When set, `""` means "clear the
  field" and is applied instead of dropped. The SDK adds `""` to the enum (if
  one exists) and appends a clearing hint to the description.
- **Tagged setter outcomes.** `set()` can return `{ result: "rejected", reason }`
  to refuse a value, or `{ result: "unchanged" }` to signal the field already
  holds the requested state. Returning nothing (void) means applied.
- **Result budget preservation.** When the result exceeds `maxResultBytes`, the
  SDK preserves `success`, `applied`, `unchanged`, and `rejected` keys before
  truncating `data`. Without a data source, oversized rejection reasons are
  shortened in order rather than replaced wholesale.
- **React `useAgoPageState` re-registration.** The hook re-registers when a
  control's model-visible signature changes (name, description, schema,
  `clearable`), so an enum populated by an async fetch updates the advertised
  schema and runtime validation.
- **Dev panel local function runner.** `initDevPanel({ enableFunctionRunner: true })`
  adds a runner that executes registered functions locally via
  `executeClientFunction`. The function list tracks route changes and the
  diagnostic sections are collapsible.
- **Dev panel disposal.** `initDevPanel` now returns an idempotent disposer that
  removes its panels and unsubscribes all event handlers. Return it from a React
  effect to keep one connected panel under Strict Mode.

## [1.8.0] - 2026-08-11

### Added

- User feedback: a visitor can say that an answer, or a whole conversation, does
  not work, and the report reaches the AGO feedback dashboard.
  - `client.submitFeedback(messageId, rating, { reasons, comment })` now takes
    what went wrong on top of the thumb. `reasons` is any of `"inaccurate"`,
    `"incomplete"`, `"information_not_found"`, `"technical_issue"` (exported as
    `FEEDBACK_REASONS`).
  - `client.submitConversationFeedback(conversationId, rating, details?)` reports
    a whole chat. Feedback is stored per message, so it attaches to the
    conversation's last answer and returns that message id; pass
    `details.lastMessageId` to skip the lookup.
  - `feedback: true` on `mountChatWidget`, and `<ChatWidget feedback />`, render
    a thumbs row under each finished answer with a "what went wrong?" panel on a
    thumbs-down. Every string is overridable (`labels`), `askWhy: false` keeps
    thumbs only, and `onSubmit` / `onError` report what went out.
  - React: `useFeedback()` and `<MessageFeedback messageId={...} />`. Vue:
    `useFeedback()`. Angular: `AgoService.submitFeedback` /
    `submitConversationFeedback`.

### Notes

- The details need a backend that accepts them.
  `POST /api/sdk/v1/messages/{id}/feedback` used to take `rating` only and
  silently dropped everything else, so reasons and comments never reached the
  dashboard. It now also takes `reasons` and `comment` and writes the same
  feedback record the in-app modal creates. The demo account
  (`https://playground.api.useago.com`) already runs it; a self-hosted tenant on
  an older build still accepts the rating and ignores the details.

## [1.7.2] - 2026-08-10

### Changed

- Every "try the SDK" instruction now points at the same public demo account
  (`https://playground.api.useago.com`, agent `generic-guide`). The examples
  under `examples/` still pointed at a second backend, so a reader following the
  README and a reader cloning an example were testing against different
  tenants. Docs, README, and examples now agree, and the wording is "demo
  account" everywhere instead of a mix of "live demo", "demo backend", and
  "demo endpoint".
- The `config_missing_base_url` error hint names the demo account and its agent
  slug, so the message is copy-pasteable on its own.
- The copy-paste prompt for coding agents in the README now installs the SDK and
  names the demo agent to wire up (`https://playground.api.useago.com`, agent
  `generic-guide`). It only told the agent to read `llms-full.txt` and
  integrate, so the install was implicit and the agent had to pick a `baseUrl`
  and slug on its own. Pasting the prompt now ends on a chat that answers.

## [1.7.1] - 2026-08-10

### Fixed

- The `setPageState` function synthesized by `registerPageStateFunction` /
  `useAgoPageState` now sends an explicit `required: []` in its parameter
  schema. Backends that treat a missing `required` array as "every property is
  required" forced the agent to set all controls on every call; controls are
  optional, and the agent sets only the ones the user asked for.

## [1.7.0] - 2026-08-07

### Added

- `registerPageStateFunction` / `useAgoPageState` accept a `data` source, so the
  agent gets back **what the page displays** as the result of its own
  `setPageState` call instead of only as context on the next message. An agent
  that filters a list can now say what it found.

  ```ts
  useAgoPageState(controls, {
    data: {
      description: "The users matching the current filters.",
      get: () => users ?? [],
      isLoading: () => isFetching, // isFetching, not isLoading
    },
  });
  ```

  `setPageState` then returns `{ success, applied, data }`. Declaring `data`
  also registers a read-only `readPageData` companion (no parameters, changes
  nothing, returns `{ data }`) for "what's on screen?" questions; it is removed
  by `unregisterPageStateFunction`.

- The SDK waits for the work a control change triggered before reading the
  snapshot. Two ways to tell it when that work is done:
  - **`get()` returns a promise** (preferred): awaiting it _is_ the completion
    signal, so the SDK is exact. `get: () => queryClient.ensureQueryData({...})`
    shares the single in-flight request with the UI.
  - **`isLoading` is declared**: the SDK polls it every 50 ms and treats two
    consecutive idle readings as settled. A heuristic, and a flag raised more
    than ~100 ms after the change (a debounced fetch) is missed, so the agent
    reads the previous rows.

  Both are capped by `settleTimeoutMs` (10 s by default); a promise that never
  settles no longer holds the turn open, and a rejected `get()` is reported to
  the agent as a failed read instead of an empty page.

- Oversized snapshots are truncated **by item**: the first whole items that fit
  the budget (`data.maxResultBytes`, defaulting to `maxFunctionResultBytes`) plus
  a `truncation` field carrying `{ truncated, returnedItems, totalItems, hint }`.
  The counts are nested so they cannot overwrite a same-named field of your own
  snapshot. `success` and `applied` are never dropped, so a filter that worked is
  never reported as an unusable blob. When the snapshot's other fields overflow
  on their own, it falls back to a size-bounded preview rather than returning
  something over the ceiling.
- A `readPageData` companion is only removed by the SDK if the SDK registered it,
  so a host app that already has a function by that name keeps it, and
  re-registering a page-state function without `data` drops the stale companion
  instead of letting it answer with the previous page's rows.
- `AgoPageDataSource` is exported from the root, `/react`, `/vue` and `/angular`
  entries.
- `<ChatWidget>` now says **what the agent is doing** while it works, instead of
  three dots. While a client function is running it shows a status row naming it
  ("Updating the page", "Looking up prices"), which matters most during a
  pause/resume loop: the per-message dots disappear as soon as the first token
  lands, so a tool pause after some text had been written showed nothing at all.

  ```tsx
  <ChatWidget functionLabels={{ lookupFlavorPrices: "Je regarde les prix" }} />
  ```

  The row shows the latest step of the current turn and **keeps it until
  something replaces it** (another call, a reasoning step) or the turn ends.
  Clearing it when the call returned made a fast function flash for a few frames
  and read as nothing at all. The agent's `reasoning` steps are included by
  default (`showReasoning={false}` to leave them out), so the row does not go
  blank between two calls.

  `functionLabels` takes a map, or a function `(name, args) => string` for full
  control. Unmapped names fall back to a prettified function name, so the row
  works with no configuration. Pass `false` to keep the plain indicator. The row
  is a `role="status"` live region and is driven by the existing
  `useAgoActivity` hook, so it covers server-side tool calls and approval holds
  too. It is scoped to the assistant message being written, so a new turn never
  opens showing the previous one's last step.

  The label itself is animated: a slow sheen keeps travelling across the text,
  so a step that sits for several seconds (a fetch, a settle wait) reads as
  still working rather than stuck, and each new step fades in as its own node so
  one visibly gives way to the next instead of the characters swapping in place.
  Colours go through `--ago-activity-color` / `--ago-activity-sheen` /
  `--ago-activity-bg`; the sheen is behind `@supports (background-clip: text)`
  and stops under `prefers-reduced-motion`.

  The label carries no animated dots, and the answer bubble above it drops its
  own while the row is up: the text already reads as progress, and the two
  together were just noise. `<Message>` takes a `showStreamingDots` prop for
  the same reason in a custom UI (`false` removes the empty bubble entirely
  rather than leaving a blank box). It renders simple inline Markdown
  (`**bold**`, `*italic*`, `` `code` ``) so a backend reasoning step keeps its
  emphasis; block Markdown is deliberately not supported there, since a
  paragraph or a table would break a one-line row.

Omit `data` and the result stays exactly `{ success, applied }`, byte for byte.
The snapshot stays out of the `page-state:` context entry, so it travels only
when the agent asks for it. The intra-turn round trip requires
`clientFunctionsMode: "pause"` (the default); the SDK warns once if `data` is
declared in `"placeholder"` mode.

### Fixed

- Client functions executed on the resume path (after a reload, via
  `resumePendingClientFunctions`) now emit `function:invoke` and
  `function:result` like the live stream does. A UI driven by those events used
  to sit on a spinner for those calls.
- An agent calling the same client function twice in one turn no longer strands
  the turn. The per-stream dedupe (which exists because the backend emits one
  call under two SSE shapes) keyed on function name + arguments alone, so a
  second call with identical arguments was swallowed: its result was never
  submitted, the backend never saw every result, and the paused turn stayed in
  `WAITING_CLIENT` forever. It now uses the invocation id to tell a repeat call
  apart from a repeat _emission_ of the same call. Zero-argument functions (such
  as the new `readPageData`) hit this every time.
- Vue's `useAgoPageState` no longer drops `requiresApproval` (and now forwards
  every option, matching React and Angular).

## [1.6.2] - 2026-08-06

### Fixed

- Side-placement panels (`placement: "left" | "right"`) now get the mobile
  treatment the inline card already had. On a small viewport the open panel
  tracks the visible viewport, so the on-screen keyboard no longer covers the
  composer, and it is exposed as a real dialog (`role="dialog"`, `aria-modal`,
  Tab trap, Escape to close). Opening it moves focus into the panel rather than
  the text field, so the keyboard no longer opens unprompted.
- A desktop side panel is explicitly **not** modal: it no longer traps Tab or
  locks the page behind it, so the host page stays usable beside it.
- The background scroll lock now restores the host page's own inline `<body>` /
  `<html>` styles instead of deleting them. A host that had already pinned its
  own body (for its own modal) is left exactly as it was found.
- The scroll lock is tracked per owner instead of by a counter, so overlapping
  open / close / destroy paths can no longer release a lock they don't hold,
  and `destroy()` is idempotent.
- `destroy()` during an opening animation no longer re-pins the page after
  teardown, which could leave `<body>` fixed with no owner left to release it.
- `destroy()` now drops its keydown and `visualViewport` listeners for every
  placement; side-placement widgets previously leaked them.
- A phone in landscape (short viewport, e.g. 844x390) now counts as mobile, so
  it keeps the full-screen sheet and the keyboard handling instead of falling
  back to the desktop layout mid-conversation.
- A streamed answer no longer rebuilds the whole thread on every token. Screen
  readers announced the entire conversation per chunk, and the rebuild collapsed
  the pane's scroll height, which is what made a "follow the bottom" check latch
  off after the first token.
- The message pane now follows new content only while you are already at the
  bottom. Scroll up to re-read something and the stream stops yanking you back;
  a "jump to latest" button returns you. Sending always re-attaches.
- On a compact viewport the composer is no longer re-focused after every answer,
  which was re-opening the on-screen keyboard over the reply you were reading.
- A failed send no longer destroys the message: the text (and any attachments)
  go back into the composer instead of being lost.
- Touch targets are at least 44px across both the vanilla widget and the React
  components: send, stop, attach, remove-attachment, suggested replies, and both
  close buttons.

### Added

- Bottom-sheet presentation for compact viewports, opt-in via the new `sheet`
  option on the React `<ChatWidget>`. It rests as a `peek` bar pinned to the
  bottom edge (named header, two-line preview of the last reply, composer) and
  expands to a `full` screen with `role="dialog"`, a background scroll lock and
  Escape to collapse. `peek` is deliberately never modal: the page behind it
  stays scrollable and keyboard-reachable.
- `createSheetController` (`@useago/sdk/widget`): the framework-agnostic state
  machine behind it. It returns a **props bag** rather than touching the DOM, so
  the React binding, the vanilla widget and any Vue or Angular binding drive the
  same implementation.
- `useSheet` (`@useago/sdk/react`), which reads that controller through
  `useSyncExternalStore` with a non-compact server snapshot, so `matchMedia`
  never runs during render and hydration matches.
- `<ChatWidget>` now forwards a ref exposing `expand()`, `collapse()`,
  `toggle()` and the current `state`.
- `sheet.bottomOffset` leaves room for a host page that already owns the bottom
  edge (a bottom nav, a sticky checkout bar). `sheet: false` (the default) keeps
  the widget out of the host's fixed layers entirely.
- `thinkingLabel` on `<ChatWidget>`: what the collapsed sheet says next to the
  animated dots while the agent is working and has produced no text yet.
- `--ago-sheet-height`: the collapsed sheet measures itself and publishes its
  footprint as a custom property on the host document. A fixed bar covers the end
  of the page, so hosts need to reserve that space, and a constant in their CSS
  would drift from the real height (which depends on their own composer styling).
  Use it as `padding-bottom: var(--ago-sheet-height, 0px)`.

### Changed

- The streaming dots now paint in `currentColor` instead of a fixed grey, so
  they stay legible on a dark surface as well as a light one.
- React `<ChatInput>`'s `onSend` may now return a boolean (or a promise of one).
  Returning `false` tells the composer the send failed so it can restore the
  draft. Existing handlers that return nothing keep working unchanged.

## [1.6.1] - 2026-08-05

### Added

- The React `<ChatInput>` textarea now exposes an
  `ago-chat-input__field` class for stable custom styling.

### Fixed

- React `<ChatWidget>` auto-scroll now stays inside the message pane instead of
  moving ancestor containers or the whole page, and preserves the reader's
  position while they review earlier messages.

## [1.6.0] - 2026-08-04

### Added

- Stop generation. `client.stop()` interrupts the turn being generated: it
  closes the stream and calls the new `POST /api/sdk/v1/messages/{id}/stop`, so
  the agent really stops instead of finishing in the background. The text
  produced so far is kept and the message ends as `CANCELED`; the in-flight
  `sendMessage` resolves with it rather than rejecting.
- `message:stopped` event, fired once the stopped turn has unwound.
- `client.stopMessage(messageId)` to stop a turn by id (e.g. one still running
  after a page reload), and `client.isGenerating()` to know whether there is
  anything to stop.
- `stop()` on the React `useMessages` / `useChat` hooks, the Vue `useMessages` /
  `useChat` composables, the Angular `AgoService`, and the vanilla widget handle.
- The React `<ChatWidget>` and the vanilla widget now show a Stop button in
  place of the send button while the agent answers. Opt out with
  `allowStop: false`.

## [1.5.6] - 2026-07-29

### Fixed

- `getConversation` now maps each message's `follow_up_replies`, so follow-up
  pills survive a reload instead of disappearing on a reopened thread.

## [1.5.5] - 2026-07-28

### Added

- `conversation:title` event: the backend streams a generated conversation
  title once at the end of the first turn, so the UI can update a header
  without a refetch.

### Changed

- `getConversations(options?)` is now paginated. It accepts `{ page, pageSize }`
  (`pageSize` capped at 100 by the backend) and returns a
  `PaginatedResult<Conversation>` envelope (`{ data, hasMore, total }`) instead
  of a plain array.

## [1.5.4] - 2026-07-22

### Added

- `AgoClient.recordActivity(entry)`: record a user (or agent) action into an
  activity ledger so the agent knows what just happened. The recent window (last
  10 by default) rides along as the `activity:recent` context entry; the agent's
  own client-function calls are recorded automatically. Read or clear with
  `getRecentActivity()` / `clearActivity()`, observe via the `activity:recorded`
  event, or use the React `useAgoActivityLog()` hook.
- `AgoConfig.maxActivityEntries`: override how many recent actions the activity
  ledger keeps (default `10`). Each entry's `data` is size-clamped before storage
  (long strings truncated, large arrays capped) so a single event can't bloat the
  context sent on every message.
- Page-state changes are now reported to the agent: each message includes a
  `state:delta` entry listing the page-state fields that changed since the last
  message. A navigation resets the baseline instead of reporting a diff.

## [1.5.2] - 2026-07-13

### Added

- `ContextEntry.stable`: mark a client-context entry as constant for the whole
  conversation. The backend pins stable entries right after the system prompt,
  where LLM providers cache them across turns, instead of re-sending them next
  to every new user message. Backends without support ignore the flag.

### Changed

- Form collectors register two context entries instead of one: a stable
  `form:<name>:definition` entry carrying the description and full schema
  (cached across turns), and the existing `form:<name>` entry carrying only
  the live state (values, missing, complete, submitted). The agent sees the
  same information; the schema just stops being re-processed on every message.
  The duplicated "Data collected so far" copy of the values was dropped from
  the description (they ride in `data`). `FormCollector` exposes the new
  `definitionContextKey` / `definitionContextProvider`; `install` registers
  and removes both entries.

### Fixed

- Widget: lock background scroll on mobile full-screen panels so the page behind
  the sheet no longer scrolls or rubber-bands (notably iOS Safari, where
  `overflow: hidden` does not stop touch scrolling). The body is pinned with the
  fixed-body method and its scroll position restored on close; ref-counted so
  stacked widgets don't clobber each other's saved offset.

## [1.5.1] - 2026-07-08

### Added

- Approval gate for client functions (pause mode): `AgoConfig.approvalPolicy`
  and a per-function `requiresApproval: true` flag (on `registerFunction`,
  `useAgoFunction`, and `useAgoPageState`) hold a call at `WAITING_CLIENT`
  instead of running it. The SDK emits `function:awaiting-approval`; call
  `client.approveFunction(invocationId)` to run and resume the turn, or
  `client.rejectFunction(invocationId)` to submit a rejection the agent sees.
  Placeholder mode has no paused turn to hold, so the gate is a no-op there. The
  gate also applies after a page reload: `resumePendingClientFunctions` holds a
  gated call for approval instead of re-running it unattended.
- React: `useAgoActivity()` hook, a normalized live feed of the agent's actions
  (navigations, page-state changes, forms, confirmations, status, progress)
  with `approve` / `reject` / `submitForm` controls for items awaiting the user.
  The feed survives a page refresh, rebuilding the resolved activity from a
  restored conversation.

## [1.5.0] - 2026-07-07

### Added

- `attachAutoContinueAfterNavigation(client, options?)`: the auto-continue
  behavior ("go to page B and change X" in one user message) is now a
  framework-agnostic core export, returning a detach function. The React hook
  keeps its API and delegates to it.
- Angular: `AgoService.enableAutoContinueAfterNavigation(options?)` enables
  auto-continue after navigation and returns the disable function (call it in
  `ngOnDestroy`). `AgoAutoContinueOptions` is exported from
  `@useago/sdk/angular`.
- `AgoConfig.warnOnEmptyReply` (default `true`) and a `message:empty` event:
  a reply that completes `DONE` with no content, tool calls, or follow-ups
  (usually an unknown `agent` slug) now warns on the console once per
  conversation and emits a host-consumable event instead of failing silently.
- Stable error codes as the compatibility surface (match on `code`, not
  message text): `config_missing_base_url`, `config_suspect_base_url`
  (warning), `stream_no_body`, `function_invalid_registration`. Code registry
  documented in `docs/general/configuration.md#error-codes`.
- `message:error` events now carry the stable `code` when the failure was an
  `AgoError`.
- `validateConfig` is exported.
- CI now runs lint, typecheck, build and `check:package`, plus a Node 18
  packed-tarball smoke test (ESM import + CJS require + instantiation).

### Changed

- `clientFunctionsMode` now defaults to `"pause"`: with client functions
  registered, the turn stops on the client function call(s) and resumes the
  SAME turn once the results are submitted, so the agent sees the real
  results. Backends without pause/resume support ignore the flag and keep the
  old placeholder behavior. Set `clientFunctionsMode: "placeholder"` (config
  or per message) to opt back into the legacy mode.
- `new AgoClient({})` (or missing/empty `baseUrl`) now throws an actionable
  `AgoError` (`config_missing_base_url`) instead of a raw `TypeError`.
  Same-origin `/path` baseUrls remain supported; a baseUrl with no protocol
  and no leading slash logs a one-time warning.
- `updateConfig` validates the merged config and no longer half-applies an
  invalid update; explicit `undefined` values are treated as absent.
- Error messages now include a one-line fix hint (network, no-body stream,
  401/403/404 HTTP errors) and surface the server's `doc_url` when present.
- `createAgo()` and `mountChatWidget` throw coded `AgoError`s for missing
  config instead of plain `Error`s.
- The `simple-html` examples import the published package from
  `https://esm.sh/@useago/sdk@1`, so opening the file directly in a browser
  works with no build step.
- The visitor anonymous id is now sent as the `X-User-Anon-Id` header. The
  `widgetId` config option and the `ago_widget_id` storage key are unchanged.

### Fixed

- `generateAnonId` no longer crashes on stock Node 18 (global
  `crypto.randomUUID` is flag-gated there); it feature-detects and falls back.
- `AgoProvider` no longer constructs a throwaway internal client when an
  external `client` prop is provided.
- `examples/simple-html/test.html` imported from a wrong-depth path.

## [1.0.0] - 2026-06-11

First stable public release.

### Added

- `@useago/sdk/testing` entry point exposing `createMockClient`.

### Changed

- **License is now Apache 2.0.** The SDK is officially open source. A `LICENSE`
  and `NOTICE` file ship with the package.

## [0.4.7]

### Fixed

- Follow-up replies now only render on the last chat message.
- Dev panel context display.

## [0.4.6]

### Added

- Form schema and collection status are exposed in the agent context.
- Markdown rendering in the vanilla chat widget.
- Conditional field requirements in the form collector.
- Theming support for the widget via `--ago-*` CSS tokens and a `theme` option.

## [0.4.1]

### Added

- Conversational form collector restores its state when a conversation is reloaded.
- Single widget-id session with the last thread cached on the front end.
- Tool calls are included in the SDK conversation detail (`tool_call_data`).

### Fixed

- Form collector missing values now show in the dev panel from the start.

## [0.4.0]

### Added

- Conversation persistence and session management for the chat widget.
- Dev panel shows the live agent context instead of raw store state.

## [0.3.4]

### Added

- Complete chat widget: form creator, suggested replies, and vanilla `mountChatWidget`.
- Conversational form collector with optional backend relay.
- In-browser debug panel (`@useago/sdk/devtools`) with store persistence.
- Tool-call result submit route in the SDK API.

### Fixed

- Devtools DOM ids and storage keys are namespaced to avoid host-page collisions.

## [0.3.0]

### Added

- Observable store with `createStore`, plus `useAgoStore` bindings for React and Vue.

## [0.2.1]

### Added

- Comprehensive README and per-framework guides (core, React, Vue, Angular, widget).

## [0.1.x]

Initial public releases establishing the SDK foundation:

- Framework-agnostic `AgoClient` with SSE streaming.
- React hooks/components, Vue composables, and Angular service bindings.
- Client-side functions (`defineFunction`, `registerFunction`) and pre-built helpers.
- Client/page context API and programmatic navigation.
- Zero-config auto-detection (`createAgo`) and a mock client for testing.

[1.0.0]: https://github.com/useago/ago-sdk/releases/tag/v1.0.0
[0.4.7]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.4.7
[0.4.6]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.4.6
[0.4.1]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.4.1
[0.4.0]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.4.0
[0.3.4]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.3.4
[0.3.0]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.3.0
[0.2.1]: https://github.com/useago/ago-chat/releases/tag/sdk-v0.2.1
