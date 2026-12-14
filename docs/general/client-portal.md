# Build a client portal

```ts
import { AgoClient } from "@useago/sdk";

export async function openPortal(baseUrl: string, userJwt: string, language = "en") {
  const client = new AgoClient({ baseUrl, userJwt, language });
  const home = await client.portal.getHome();
  const [history, links, unread] = await Promise.all([
    client.getConversations({ pageSize: 20 }),
    client.portal.getKnowledgeHome(),
    client.getUnreadCount(),
  ]);
  return { client, home, history, links, unread };
}
```

Pass your workspace API URL and the current customer's signed JWT. Your workspace
must trust the issuer's signing keys and allow the customer's email or domain
in Access Control. Send `sub`, `email` and `email_verified: true`. The public
playground and an anonymous widget ID cannot provide this access.
For visitor access to documentation, go straight to [Knowledge base](#knowledge-base).

Keep one client per signed-in customer. Refresh the token with
`client.updateConfig({ userJwt })` and call `client.destroy()` at sign-out.
Your app owns routing, sign-in and rendering.

## Home

Read the title, Markdown subtitle and starter cards from
`home.config.permissions[0]?.homePage`. Show the welcome video when
`welcomeVideoUrl` is set and `home.user.hasSeenWelcomeVideo` is false.
Call `client.portal.dismissWelcomeVideo()` when it closes.

If `home.config.preChatFormStatus?.formRequired` is true, show the question
and options in its `form`. Call `client.submitPreChatForm(option.id)`, follow
any configured redirect and reload `client.portal.getHome()` for the new
permission. Use `home.config.incidentInfoBanners` for announcements.

Use `home.displayAgentsSelectionPanel` on the home page and
`home.displayAgentsPanelInChat` in the conversation. Show selectable agents in
`home.agentGroups`, grouped by permission. An agent can appear in several
groups. Filter both groups and agents by `uiSelectable`. Match the selected
group’s `permissionId` to `home.config.permissions[].id` for its welcome content.
Omit `agentId` to use the group’s default agent.

```ts
// When the user selects an agent and sends a question
const reply = await client.sendMessage(question, {
  agentId: agent.id,
  permissionId: group.permissionId,
});
const id = reply.conversationId;
const state = await client.portal.getConversationState(id);
```

For a starter card, call `client.portal.startConversation(card)` instead.
It also accepts a starter ID from a link. Use `client.portal.getStarter(id)`
to preview the message before sending it.

## Conversations, tickets and sharing

Render `history.data` and use `history.hasMore` for pagination. Skip disabled
rows when opening a conversation. Load `client.getConversation(id)` for the
messages and `client.portal.getConversationState(id)` for the controls.
Use `readOnly` to disable the composer. The state includes the customer's
ticket, permission to create a ticket and links already created for messages.

When `state.satisfaction?.state` is `pending`, keep its `noAction` value,
show its question and call
`client.portal.submitSatisfaction(requestId, response)` with `"yes"`, `"neutral"`
or `"no"`. Map happy and unhappy faces to `"yes"` and `"no"`. For a negative
response, follow `noAction`. Show a thank-you for `message_only`, collect
feedback for `feedback_form`, or refresh the state for `ticket_form`.
The last option returns `show_form` when the customer reopens the conversation.

For imported conversations, `state.provenance` gives the source and external ID.
Use `message.externalAgent` to label an external human or AI author. A handoff
with state `external` means the conversation is being handled outside AGO.
Render handoff events from `message.marker` in chronological order.

### Tool results and decisions

Use `message.toolCalls` for both live responses and history. Each call may
include `progress`, `variant` and `result`. Render only supported result shapes.
For a tool with a custom name, identify its kind by `toolType` when available.

Only show confirmation controls if a tool actually supplies a visible call
with status `waiting_confirmation` to the signed-in owner. Use
`await client.confirmToolCall(call.id)` or `await client.rejectToolCall(call.id)`.
This records the decision. It does not execute or retry an external action.
Reload the conversation if another tab already made a different choice.

### Guided questions and feedback

Read `message.suggestedActions?.questions` on the last assistant reply,
including a reply with no text. Each question has a `question` and an array
of string `options`. Let the customer choose an option, type an answer or skip.
Send the answered question and answer pairs together with `client.sendMessage`,
keeping the same `conversationId` and `agentId`. The history includes the
questions. Keep unfinished answers in your app.

Use `message.reaction` for the rating. The verified owner can reopen a detailed
report from `message.feedback` in history. Submit all selected reasons and
the updated comment to replace that report.

```ts
await client.submitFeedback(message.id, "negative", {
  reasons: ["incomplete"],
  comment: "Please include the last step.",
});
```

### Ticket forms

For a writable conversation owned by the customer, check
`state.allowedToCreateTicket` and the latest form call. Use the permission
that matches `call.ticketFormId` when present. Omit `call` for a standalone
native form. Embedded forms require the agent's call and run in a sandboxed
iframe. A provider that needs access to the parent document may not work.

```ts
import { isTicketingCall, mountTicketForm } from "@useago/sdk/widget";

const call = message.toolCalls?.filter(item => item.type === "form").at(-1);
if (state.isOwner && !state.readOnly && state.allowedToCreateTicket &&
    !state.ticket && call && isTicketingCall(call) && !call.data?.success) {
  const removeForm = mountTicketForm(host, {
    client, conversationId: id, call, email: home.user.email,
    ticketForm: permission.ticketForm,
    allowFiles: permission.fileAttachmentsEnabled,
    onSubmitted: async (error) => {
      removeForm();
      if (error) console.warn("The form was sent but confirmation failed", error);
      const refreshed = await client.portal.getConversationState(id);
      console.log(refreshed.ticket);
    },
  });
}
```

The form applies prefilled values, validates the visible fields and confirms
submission to the tool. A field with `conditionalTypologies` only applies to
the listed request types. An empty list allows every type. A confirmation
error can occur after submission. Check the conversation before retrying.
After a ticket is created, offer a new conversation. Keep chat available
when a handoff is active or the history contains a handoff marker.

### Sharing

```ts
// Sender
const link = await client.portal.createShare(messageId);

// Recipient opens link.path in their app under their own identity
const excerpt = await recipient.portal.getShare(link.id);
const answer = await recipient.sendMessage("What comes next?", {
  shareOf: excerpt.id,
});
const copy = await recipient.getConversation(answer.conversationId);
```

A share ends at the selected message. Another customer replies in a private
copy. Keep the returned conversation ID for later turns. To log an export,
pass the message ID from the excerpt to
`recipient.portal.recordExport(message.id, excerpt.id)`. Those message IDs
are specific to the share. For a regular conversation, omit the share ID.

When a customer can open another customer's thread directly, send the first
reply with `{ forkOf: threadId }`. Use only one of `forkOf`, `shareOf` or
`starterId` and omit `conversationId` on that first turn. The SDK reloads the
copy after sending. Use `state.inheritedMessageIds` to separate the original
messages from private replies. If the reload fails, request the history
again without resending the message.

## Knowledge base

Use the same client as chat. A visitor can call `getKnowledgeHome()` without
a JWT or a call to `getHome()`.

1. Enable **Display Knowledge Home Page in Widget**. On the source, enable
   **Show documents in chat** and link it to an active agent the visitor can use.
2. In **Client portal** > **Knowledge home**, add an active link for each
   article, including child pages. Leave **External link** off and enter the
   article path, for example `/docs/Account%20guide/profile`.
3. Under **Access Control**, select a permission the visitor receives and save.
   If a pre-chat option grants that permission, call `getKnowledgeHome()` again
   after `client.submitPreChatForm(option.id)` succeeds.

```ts
import { AgoClient } from "@useago/sdk";

const visitor = new AgoClient({ baseUrl: "https://YOUR-DOMAIN.api.useago.com" });
const items = await visitor.portal.getKnowledgeHome();
const link = items.find(item => !item.isExternal);
if (link) {
  const page = await visitor.portal.getKnowledgePage({ linkId: link.id });
  console.log(page.title, page.content, page.tree);
}
```

Call `visitor.portal.recordKnowledgeClick(link.id)` when a visitor selects a link.
An empty list means no items are visible to this visitor. Chat can cite an
article even if it has no visible link. When a visitor requests an unlisted
or internal article, the API returns `404`, even by ID. Turning the widget
setting off returns `403` for visitors.

Render `page.content` as Markdown for `page.type === "markdown"`. For
`"openapi"`, parse the JSON and display the available operations and schemas.
Resolve relative links against `page.sourcePath` or `page.pageId`, look up the
target in `page.tree` and preserve the fragment. When `breadcrumbsEnabled` is
true, show the ancestors of the current node from that same tree.

Follow external URLs directly. For article routes pass `{ sourceName, pageId }`.
When a customer clicks a tree node, pass `{ documentId: node.id, includeTree: false }`
to keep the current navigation. For a citation, use `source.documentId` to
open the article, or follow `source.url` when `source.isExternal` is true.
For signed-in customers, call `client.portal.recordSourceClick(message.id, source.documentId)`
when they select a citation with a document ID.

## Voice

Check the permission's `voiceEnabled` flag and the agent's `isVoiceAgent`.
Your app supplies microphone capture and playback. Use base64-encoded
little-endian mono PCM16 at 24 kHz in both directions.

```ts
const call = await client.portal.connectVoice({
  agentId: agent.id,
  onEvent(event) {
    if (event.type === "ready") console.log(event.conversationId);
    if (event.type === "transcript") console.log(event.role, event.text);
    if (event.type === "error") console.error(event.reason);
  },
});
```

After `ready`, send each microphone chunk with `call.sendAudio(base64)`.
Play `audio` events, clear queued playback on `flush` and use `persisted` to
match captions to saved messages. Call `call.close()` and release the microphone
on hang-up. Pass `conversationId` when opening a call to continue a conversation
the customer owns. Each client handles one live voice connection at a time.
