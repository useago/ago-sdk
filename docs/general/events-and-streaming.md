# Events & streaming

`AgoClient` streams responses over Server-Sent Events and re-emits them as typed
events. You can consume them three ways, from lowest to highest level:

1. Raw events: `client.on(event, handler)`
2. Callback helpers: `onMessage`, `onMessageChunk`, …
3. An async generator: `createMessageStream`

All three are framework-agnostic and live in `@useago/sdk`.

---

## 1. Raw events

```ts
client.on("message:chunk", ({ content }) => append(content)); // append: your own render fn
client.off("message:chunk", handler);
client.once("message:complete", (m) => console.log(m.content));

const final = await client.waitFor("message:complete", { timeout: 10_000 });
```

| Event | Payload |
| --- | --- |
| `message:start` | `{ conversationId, messageId }` |
| `message:chunk` | `{ content, conversationId, messageId }` |
| `message:answer-complete` | `AgoMessage`: the main answer text is done, but follow-up replies may still be pending; fires once, before `message:complete` |
| `message:complete` | `AgoMessage` |
| `message:stopped` | `{ conversationId, messageId }`: the user stopped the turn (`client.stop()`). Fires once the stream has unwound, after the `message:complete` that carries the partial answer with status `CANCELED` (or on its own when there was nothing to complete). `messageId` is `""` when the stop landed before the backend had named the message. See [Stop the answer](core.md#stop-the-answer) |
| `message:waiting-client` | `{ conversationId, messageId, waitingToolCallIds }`: the turn paused on client function call(s) (`clientFunctionsMode: "pause"`). `message:complete` does not fire for the paused stream — it fires when the resumed turn concludes. The SDK submits the results and resumes on its own; listen to this to keep a "working…" indicator up |
| `message:empty` | `{ conversationId, messageId }`: the reply completed as `DONE` with no content, tool calls, or follow-ups (usually an unknown `agent` slug). Fires after `message:complete` AND after `sendMessage` resolves, so subscribing right after the `await` still catches it. Both ids are `""` when the stream carried no message data at all. See [Empty replies](configuration.md#empty-replies). |
| `message:error` | `{ error, code?, conversationId?, messageId? }`: `code` is the stable [error code](configuration.md#error-codes) when the failure was an `AgoError` |
| `conversation:loaded` | `Conversation`: a full conversation was loaded from the server (e.g. after a page reload), with messages and persisted tool calls |
| `context:changed` | `ContextSnapshot \| null`: the client-side context changed (entry added/removed, or a stateful helper updated its store) |
| `toolCall:received` | `ToolCallData` |
| `toolCall:form` | `ToolCallData` (only when the tool call is a form) |
| `function:invoke` | `{ invocationId, functionName, arguments, conversationId, source? }`: WebMCP calls have `source: "web_mcp"` and an empty `conversationId`. |
| `function:awaiting-approval` | `{ invocationId, functionName, arguments, conversationId, source? }`: a call matches `approvalPolicy` or `requiresApproval`. In-app calls require pause mode and hold the turn at `WAITING_CLIENT`; WebMCP calls wait independently of conversations and mode. Call `approveFunction(invocationId)` to run it or `rejectFunction(invocationId)` to decline. See [Approval gate](functions-and-context.md#approval-gate-ask-before-running) and [external approvals](functions-and-context.md#approve-external-calls). |
| `function:result` | `{ invocationId, result, error?, source? }`: WebMCP results, including rejection and cancellation, have `source: "web_mcp"`. |
| `activity:recorded` | `ActivityEntry`: a user- or agent-action was recorded into the activity ledger (via `recordActivity`, or auto-recorded when the agent calls a client function). See [Activity ledger](functions-and-context.md#activity-ledger) |
| `error:captured` | `CapturedError`: the error watcher captured a JavaScript error (uncaught exception, unhandled rejection, `console.error`, or `reportError`). Fires on repeats too, with the updated `count`. Needs `errorWatcher` in the config. See [JavaScript errors](functions-and-context.md#javascript-errors) |
| `form:submitting` | `{ name, values }`: validated submission is about to start |
| `form:submitted` | `{ name, values, result }`: a form collector submitted successfully; `result` is the submit response (the third-party API's answer) |
| `form:error` | `{ name, values, error }`: a form collector submit failed at the network/server level (HTTP non-2xx or a thrown handler/fetch). Validation pre-checks (missing fields, no submit target) do not fire this |
| `connection:status` | `{ connected }` |
| `handoff:changed` | `{ conversationId, handoff }`: a human support agent was requested (`state: "waiting"`), took over (`"human"`, with `agentName`), or handed back (`handoff: null`). See [Human takeover](human-takeover-and-remote-assist.md) |
| `message:handoff-paused` | `{ conversationId, handoff }`: the message was saved for the human agent and the AI did not answer. `message:complete` does not fire and `sendMessage` resolves with an empty message flagged `handoffPaused` |
| `conversation:updated` | `Conversation`: the conversation was refetched because the support agent replied or the handoff changed |
| `remoteAssist:requested` | `RemoteAssistSession`: the support agent asks for remote assistance; show a consent prompt (the built-in one does) |
| `remoteAssist:started` | `RemoteAssistSession`: the visitor accepted in this tab |
| `remoteAssist:ended` | `{ sessionId, reason }`: `reason` is `declined`, `stopped`, `ended`, `expired`, `handoff_ended` or `conversation_changed` |
| `remoteAssist:command` | `{ sessionId, command, status, error? }`: a command (`command.kind` is `function`, `screenshot` or `click`) from the support agent changed status (`running`, `awaiting_approval`, `done`, `failed`, `rejected`) |
| `remoteAssist:approval` | `{ sessionId, commandId, functionName, arguments, agentName }`: a gated function waits for the visitor; answer with `client.remoteAssist.approve(commandId)` or `reject(commandId)` |

`waitFor` rejects if the optional `timeout` (ms) elapses first.

---

For ticket preparation, `toolCall:received` sends `type: "progress_indicator"`
with `toolType: "ago_ticketing"`, then `type: "form"` with the same `id`.
Use that ID to replace your loader with the form. `getConversation()` restores
the saved tool state without replaying live events or starting polling.

The image generation tool sends `toolType: "ago_image_generation"` with
`status: "done"` or `"error"` once the image is ready. The image it creates is on the
answer's `attachments` in `message:answer-complete` and `message:complete`. See
[Images and files in answers](core.md#images-and-files-in-answers).

## 2. Callback helpers

Thin wrappers that return an **unsubscribe** function, handy when you don't want
to keep a reference to the handler.

```ts
import {
  onMessage,
  onMessageChunk,
  onMessageStart,
  onMessageError,
  onToolCall,
  onFunctionInvoke,
} from "@useago/sdk";

const unsub = onMessageChunk(client, ({ content }) => {
  outputEl.textContent += content;
});
// later
unsub();

onMessage(client, (msg) => console.log("complete:", msg.content));
```

| Helper | Subscribes to |
| --- | --- |
| `onMessage(client, cb)` | `message:complete` |
| `onMessageChunk(client, cb)` | `message:chunk` |
| `onMessageStart(client, cb)` | `message:start` |
| `onMessageError(client, cb)` | `message:error` |
| `onToolCall(client, cb)` | `toolCall:received` |
| `onFunctionInvoke(client, cb)` | `function:invoke` |
| `onFormSubmitting(client, cb)` | `form:submitting` |
| `onFormSubmitted(client, cb)` | `form:submitted` |
| `onFormError(client, cb)` | `form:error` |

---

## 3. Async generator

`createMessageStream` fires a message and yields a typed event for each step:
no manual subscribe/unsubscribe, just `for await`.

```ts
import { createMessageStream } from "@useago/sdk";

for await (const ev of createMessageStream(client, "Hello!", { conversationId })) {
  switch (ev.type) {
    case "start":    console.log("started", ev.data.messageId); break;
    case "chunk":    process.stdout.write(ev.data.content); break;
    case "toolCall": console.log("tool call", ev.data); break;
    case "complete": console.log("\ndone:", ev.data.content); break;
    case "error":    console.error(ev.data.error); break;
  }
}
```

Options: `{ conversationId?, agentId?, files? }`. The generator cleans up its
listeners automatically when the loop ends.

---

## Stopping a stream

`client.stop()` interrupts the turn being generated: it closes the stream and
calls the backend to stop generating. Closing the stream alone would leave the
agent running server-side.

```ts
document.getElementById("stop").onclick = () => void client.stop();

client.on("message:stopped", ({ messageId }) => {
  console.log("stopped", messageId);
});
```

The text that already arrived stays: the message is finalized as `CANCELED` and
the pending `sendMessage` resolves with it instead of rejecting.
`message:complete` fires with the partial message, then `message:stopped`.

Finalize your UI on `message:stopped`. It is the one event that always fires,
while `message:complete` is skipped when there is nothing to complete: a stop
that landed before the backend had named the message, and a turn stopped while
it was paused on client functions (no stream is open then). Full details in
[Stop the answer](core.md#stop-the-answer).

---

## Tool calls

When the agent needs structured input (a form), a confirmation, or shows a
status/progress indicator, it emits a tool call. Listen and respond:

```ts
client.on("toolCall:form", async (toolCall) => {
  // toolCall.formSchema describes the fields to render
  const values = await renderFormSomehow(toolCall.formSchema); // render your own form UI here
  await client.submitToolCallForm(toolCall.id, values);
});

client.on("toolCall:received", async (toolCall) => {
  if (toolCall.type === "confirmation_input") {
    const ok = window.confirm(toolCall.message ?? "Confirm?");
    ok ? await client.confirmToolCall(toolCall.id)
       : await client.rejectToolCall(toolCall.id);
  }
});
```

`ToolCallType` is one of: `form`, `confirmation_input`, `status_message`,
`progress_indicator`, `client_function`, `reasoning`, `mcp_ui_resource`.

A `form` tool call from the agent's `ago_ticketing` tool is the ticket form:
`toolName` is `"ago_ticketing"`, `formSchema` is empty, and the fields come from
`getConfig().permissions[0].ticketForm` instead. The call carries the agent's
pre-filled `ticket`, `allowedToCreateTicket`, and for embed-mode forms
`embedHtml`. The vanilla widget renders and submits it for you (see
[Ticket form](widget.md#ticket-form-the-form-tool-call)); a custom UI creates
the ticket with `createTicket()` and then calls `submitToolCallForm(id, { success: true, ticket_id, ticket_url })`.

---

## Framework equivalents

| Framework | How to subscribe |
| --- | --- |
| Core | `client.on(...)` or the helpers above |
| React | `client.on(...)` in `useEffect` (get the client via `useAgoClient()`), or rely on `useChat`/`useMessages` which manage this for you |
| Vue | `useAgoEvents(event, handler)` (auto-cleanup) |
| Angular | `messages$`, `chunks$`, `errors$`, `messageStart$` Observables, or `ago.on(...)` |

---

See also: [Core API](core.md) · [Functions & context](functions-and-context.md)
