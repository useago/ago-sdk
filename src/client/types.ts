import type { ActivityEntry } from "../activity/ActivityLedger";
import type {
  CapturedError,
  ErrorWatcherOptions,
} from "../errors/ErrorWatcher";
import type { ClientFunctionSchema } from "../functions/types";
import type {
  ProactiveNudgeInstance,
  ProactiveOptions,
} from "../proactive/types";
import type {
  RemoteAssistApprovalRequest,
  RemoteAssistCallEvent,
  RemoteAssistCommandEvent,
  RemoteAssistEndReason,
  RemoteAssistOptions,
  RemoteAssistSession,
} from "../remoteAssist/types";
import type { ContextSnapshot } from "../state/ClientContextRegistry";
import type { StorageLike } from "../state/createStore";

/**
 * A file referenced by URI, the shape React Native pickers return
 * (`expo-image-picker`, `expo-document-picker`, `expo-audio` recordings).
 * React Native's `FormData` uploads it from the URI.
 */
export interface AgoNativeFile {
  /** Local URI of the file (`file://`, `content://`). */
  uri: string;
  /** File name, including its extension. */
  name: string;
  /** MIME type, e.g. `"image/jpeg"`. */
  type: string;
  /** Size in bytes, when known. */
  size?: number;
}

/**
 * The slice of `fetch` the SDK calls: a URL string and a plain init. Narrower
 * than `typeof fetch` so `expo/fetch` fits without a cast.
 */
export type AgoFetch = (url: string, init: RequestInit) => Promise<Response>;

/** A file to upload: a browser `File`, or a URI-based {@link AgoNativeFile}. */
export type AgoUploadFile = File | AgoNativeFile;

/**
 * SDK Configuration
 */
export interface AgoConfig {
  /** API base URL (e.g., https://YOUR-DOMAIN.useago.com) */
  baseUrl: string;
  /** Per-visitor anonymous ID (X-User-Anon-Id header). Auto-generated if not provided. */
  widgetId?: string;
  /**
   * Where the auto-generated `widgetId` is persisted so a returning visitor keeps
   * the same id. Defaults to `localStorage` when it exists, otherwise the id
   * lives in memory only. Any synchronous `{ getItem, setItem }` works (e.g.
   * MMKV or `expo-sqlite/kv-store` in React Native). Ignored when `widgetId`
   * is set.
   */
  storage?: StorageLike;
  /**
   * The `fetch` implementation used for every request. Defaults to the global
   * `fetch`. Replies stream, so it must expose `response.body` as a readable
   * stream. In React Native, pass `fetch` from `expo/fetch`: React Native's own
   * `fetch` has no streaming body (recent Expo SDKs already install
   * `expo/fetch` globally).
   */
  fetch?: AgoFetch;
  /** Default agent (id or slug) for new conversations. Shorthand for `defaultAgentId`. */
  agent?: string;
  /** Default agent ID for new conversations. Prefer `agent`. */
  defaultAgentId?: string;
  /** Permission name to apply to all requests (sent as `X-Widget-Permission`). Mirrors the widget's `window.AGO.permission`. */
  permission?: string;
  /** Interface locale selected by the host app, sent as Accept-Language. Null clears the override. */
  language?: string | null;
  /** User email for identification */
  userEmail?: string;
  /** JWT token for authenticated users */
  userJwt?: string;
  /** User metadata sent with messages. Use null to stop sending defaults. Not an authentication credential. */
  metadata?: Record<string, unknown> | null;
  /** Enable debug logging */
  debug?: boolean;
  /**
   * Warn on the console when a reply completes with empty content and no tool
   * calls (the usual cause is an unknown `agent` slug, which the backend
   * currently answers with an empty 200). Default `true`. The `message:empty`
   * event fires regardless of this setting.
   */
  warnOnEmptyReply?: boolean;
  /**
   * How the agent loop treats client function calls (requires backend support):
   * - `"pause"` (default): the turn stops on client function call(s) with status
   *   `WAITING_CLIENT`; once every result is submitted, the SDK resumes the SAME
   *   turn via `POST /messages/{id}/continue`, so the agent sees the real results.
   * - `"placeholder"` (legacy): the turn continues immediately on a placeholder
   *   result; the real result is only visible to the agent on later turns.
   * Older backends ignore the flag, so `"pause"` degrades to legacy behavior.
   */
  clientFunctionsMode?: ClientFunctionsMode;
  /**
   * Gate client function calls behind explicit user approval. Return `true` for
   * an invocation the user must approve/reject before it runs; return `false`
   * (or omit the policy) to let it run immediately as before.
   *
   * Conversation calls require pause mode (`clientFunctionsMode: "pause"`): a gated call
   * holds at `WAITING_CLIENT`, the SDK emits `function:awaiting-approval`, and it
   * runs (and the turn resumes) only after `approveFunction(invocationId)`; a
   * `rejectFunction(invocationId)` submits a rejection so the agent sees the
   * decline. In placeholder mode there is no pause to hold, so the policy is a
   * no-op and the call runs normally. A per-function `requiresApproval: true`
   * also gates a call; the policy and the flag OR together. WebMCP calls use
   * the same gate regardless of conversation mode and resolve locally.
   */
  approvalPolicy?: (invocation: ClientFunctionInvocation) => boolean;
  /**
   * Max serialized size (bytes) of a client function result before the SDK
   * replaces it with a flagged, truncated preview. Everything a handler
   * returns is sent into the LLM context, so this caps runaway payloads
   * (raw API responses, full tables). Default `50000`. Override per function
   * with `maxResultBytes` on its definition; `Infinity` disables the guard.
   */
  maxFunctionResultBytes?: number;
  /**
   * Max number of recent actions kept in the in-memory activity ledger that
   * rides along as the `activity:recent` context entry. Older entries drop
   * first. Default `10`. Larger values give the agent more history at the cost
   * of tokens on every message. Each entry's `data` is also size-clamped (long
   * strings truncated, large arrays capped) so one event can't bloat the context.
   */
  maxActivityEntries?: number;
  /**
   * Enable the proactive mode: declarative triggers evaluated client-side
   * against friction signals (dwell/idle time, rage clicks, route bounces…)
   * that can surface a nudge before the user opens the chat. Equivalent to
   * calling `createAgoProactive(client, proactive)` — the resulting controller
   * is available as `client.proactive`. Requires the tenant-level kill-switch
   * (`GET /api/sdk/v1/config` → `proactive.enabled`) to be on; disabled by
   * default otherwise.
   */
  proactive?: ProactiveOptions;
  /**
   * Capture the page's JavaScript errors as agent context. When set, the SDK
   * listens for uncaught exceptions and unhandled promise rejections, wraps
   * `console.error` (calling through; restored on `destroy`), and sends the
   * recent errors (deduplicated, capped, pruned after 10 min) as the
   * `errors:recent` context entry on every message. `true` uses the defaults;
   * pass {@link ErrorWatcherOptions} to tune the caps or add a `filter` that
   * redacts messages. Off by default: error messages can carry PII or internal
   * URLs, so enabling it is the host's call. Errors also feed the proactive
   * mode's `jsErrors` signal. See `client.reportError()` for caught errors.
   */
  errorWatcher?: boolean | ErrorWatcherOptions;
  /** Mirror every registered client function into the browser's WebMCP registry
   * (`document.modelContext`), so an external agent can call the same functions
   * the in-app agent calls. Off by default; no-ops without WebMCP.
   *
   * Mirrored functions respect `requiresApproval` and {@link approvalPolicy}.
   * Handle `function:awaiting-approval` even when no conversation is open.
   * Use `webmcp: false` on a definition to keep it out.
   */
  webmcp?: boolean;
  /**
   * Let a human support agent who took over a conversation assist the visitor
   * on this page: see the page and its declared state, run the client
   * functions the AI can run, and (if allowed here) take screenshots. Every
   * session starts with a consent prompt in the visitor's browser and shows a
   * banner with a Stop button for as long as it lasts.
   *
   * Off by default. Also requires the tenant setting (`GET /config` →
   * `remote_assist.enabled`). `true` enables it without screenshots; pass
   * {@link RemoteAssistOptions} to allow screenshots or to render your own UI.
   */
  remoteAssist?: boolean | RemoteAssistOptions;
}

/** See {@link AgoConfig.clientFunctionsMode}. */
export type ClientFunctionsMode = "placeholder" | "pause";

/** Options for `AgoClient.transcribeAudio`. */
export interface TranscribeAudioOptions {
  /** Cancel the upload or stop waiting for its transcription. */
  signal?: AbortSignal;
}

/** Editable text returned by `AgoClient.transcribeAudio`. */
export interface AudioTranscription {
  text: string;
  transcriptionId?: string;
}

/**
 * Options for sending a message
 */
export interface SendMessageOptions {
  /** Replaces config.metadata for this message; null omits metadata for this message. */
  metadata?: Record<string, unknown> | null;
  /** Existing conversation ID */
  conversationId?: string;
  /** New conversations only. Set at most one of starterId, shareOf and forkOf. */
  starterId?: string;
  /** Reply to a share using its share ID. */
  shareOf?: string;
  /** Start a separate conversation from a readable conversation ID. */
  forkOf?: string;
  /** Agent group selected by a signed-in portal customer. */
  permissionId?: string;
  /** Dictation IDs that contributed to this draft. */
  transcriptionIds?: string[];
  /** Override default agent */
  agentId?: string;
  /** File attachments */
  files?: AgoUploadFile[];
  /**
   * Mark this message as hidden. The backend keeps it in the model's context but
   * flags it so the UI never displays it. Used by auto-continuation to nudge the
   * agent after a navigation without polluting the visible transcript.
   * Requires backend support for the `hidden` flag; older backends ignore it.
   */
  hidden?: boolean;
  /** Per-message override of {@link AgoConfig.clientFunctionsMode}. */
  clientFunctionsMode?: ClientFunctionsMode;
}

/**
 * An uploaded file attached to a message.
 *
 * `url` is a presigned, time-limited URL the backend generates per request (or a
 * local `blob:` URL for an optimistic preview). `isSafeImage` is the backend's
 * verdict that the file is a real, script-free image safe to embed inline; the
 * UI only renders an `<img>` when it is true and otherwise shows a download link.
 */
export interface AgoAttachment {
  id: string;
  name: string;
  /** MIME type reported by the backend (e.g. `image/png`). */
  contentType?: string;
  /** Size in bytes. */
  fileSize?: number;
  /** Presigned download/preview URL, or a local `blob:` URL before upload. */
  url?: string;
  /** True only when the backend verified the file is a safe inline image. */
  isSafeImage: boolean;
}

/**
 * Who wrote a message. `staff` is a human support agent replying after a
 * handoff; `system` carries a conversation marker (see {@link ConversationMarker}).
 */
export type MessageRole = "user" | "assistant" | "staff" | "system";

/**
 * A conversation event carried by a `system` message, to render as a centered
 * line (never as a bubble). `agentName` is the agent's first name when known.
 */
export type ConversationMarker =
  | { event: "handoff_requested"; available: boolean }
  | { event: "handoff_accepted"; agentName: string | null }
  | { event: "handoff_transferred"; agentName: string | null }
  | { event: "handoff_ended" };

/**
 * Live human takeover state of a conversation. `null` (on
 * {@link Conversation.handoff}) means the AI answers.
 * - `waiting`: the visitor asked for a human; nobody picked it up yet.
 * - `human`: a support agent owns the conversation; the AI stays silent.
 * - `external`: an agent outside AGO is handling the conversation.
 */
export interface HandoffState {
  state: "waiting" | "human" | "external";
  /** First name of the agent who took the conversation, when known. */
  agentName: string | null;
  requestedAt: Date | null;
}

export interface GuidedQuestion {
  question: string;
  options: string[];
}

export interface SuggestedActions {
  questions: GuidedQuestion[];
}

/**
 * Message from AGO
 */
export interface AgoMessage {
  id: string;
  conversationId: string;
  content: string;
  role: MessageRole;
  /** Parsed marker of a `system` message. Absent when the content is not a known marker. */
  marker?: ConversationMarker;
  /**
   * First name of the support agent who wrote a `staff` message, when known
   * (from the handoff markers before it, or the current handoff).
   */
  staffName?: string;
  externalAgent?: { name: string; type: "human" | "ai" };
  /**
   * Set on the message `sendMessage` resolves with when a human owns the
   * conversation: the visitor's message was saved and no AI answer follows.
   * Its `id` and `content` are empty.
   */
  handoffPaused?: boolean;
  status: MessageStatus;
  agent?: AgoAgent;
  usedSpeechToText?: boolean;
  /** The user spoke during a live voice conversation. */
  isVoiceMessage?: boolean;
  reaction?: boolean | null;
  /** Latest detailed report, available to the verified owner on reload. */
  feedback?: FeedbackDetails;
  suggestedActions?: SuggestedActions;
  sources?: AgoSource[];
  toolCalls?: ToolCallData[];
  followUpReplies?: string[];
  /**
   * Files on this message: the user's uploads, or files a tool attached to the
   * answer (a generated image, for example). On an answer they arrive with the
   * stream's final frame and on every conversation load.
   */
  attachments?: AgoAttachment[];
  /**
   * True when the backend flagged this message as hidden (e.g. an
   * auto-continuation nudge). Kept in the model's context but not displayed;
   * UI helpers like `useMessages`/`ChatWidget` filter these out.
   */
  hidden?: boolean;
  /**
   * Client functions the agent called during this turn, with their live status.
   * Only filled on messages held by a conversation object
   * (`client.conversation(id)`); `toolCalls` keeps server tools only.
   */
  functionCalls?: FunctionCallState[];
  createdAt: Date;
}

/** Where a client-function call of a turn stands. */
export type FunctionCallStatus =
  | "running"
  | "awaiting_approval"
  | "done"
  | "error"
  | "rejected";

/** A client function the agent called during a turn (see {@link AgoMessage.functionCalls}). */
export interface FunctionCallState {
  invocationId: string;
  functionName: string;
  arguments: Record<string, unknown>;
  status: FunctionCallStatus;
  /** The handler's error message, when `status` is `"error"`. */
  error?: string;
  /**
   * Length of the message's text when the call started, so a UI can place the
   * call between the text that came before and after it.
   */
  contentOffset: number;
}

export type MessageStatus =
  | "IN_PROGRESS"
  | "DONE"
  | "ERROR"
  | "TODO"
  | "CANCELED"
  /**
   * The turn paused on client function call(s) (pause mode): the agent waits for
   * every waiting call to be submitted, then the turn resumes via
   * `continueMessage`. Not a final state.
   */
  | "WAITING_CLIENT";

/**
 * Response of `POST /tool-calls/{id}/submit`. `resume` is only present when the
 * tool call belongs to a turn paused on client functions (pause mode): `ready`
 * flips to `true` once ALL waiting calls of that message are submitted, meaning
 * the turn can be resumed via `continueMessage(resume.message_id)`.
 */
export interface SubmitToolCallResult {
  status: string;
  result?: unknown;
  /** Set when `status` is `"error"`. */
  error?: string;
  /** The ticket a ticketing `form` tool call resolved to, when it did. */
  ticket?: { ticket_id: string; ticket_url?: string; [key: string]: unknown };
  resume?: {
    message_id: string;
    ready: boolean;
  };
}

// ── Tickets and the SDK config ─────────────────────────────────────

/** An option of a ticket form field (`GET /config` → `ticket_form.fields[].options[]`). */
export interface TicketFieldOption {
  id: string;
  /** Label shown to the user. */
  name?: string;
  /** Value submitted. Falls back to `name` when absent. */
  value?: string;
  /** Preselected when the form opens. */
  default: boolean;
  /** A note shown under the field once this option is picked. */
  message?: string;
  messageType: "info" | "warning" | "danger";
  position?: number;
  group?: string;
  noDisplay?: boolean;
  conditionalFieldId?: string;
  /** Available when the parent matches any of these values. */
  conditionalFieldValues?: string[];
}

/** A custom field of a ticket form. */
export interface TicketField {
  prefillAliases?: string[];
  id: string;
  /** The key the ticketing backend expects; used as the submit key when set. */
  externalId?: string;
  title?: string;
  /** Field kind, e.g. `"text"`, `"checkbox"`, `"tagger"`. */
  type?: string;
  required: boolean;
  /** Carried in the submission but never shown. */
  hidden: boolean;
  active?: boolean;
  /** Bypass progressive disclosure, while still respecting conditions. */
  alwaysVisible?: boolean;
  regexpForValidation?: string;
  position: number;
  /** Non-empty turns the field into a select. */
  options: TicketFieldOption[];
  /** Show this field only when the parent field holds `conditionalFieldValue`. */
  conditionalFieldId?: string;
  /** Empty or absent means all request types. */
  conditionalTypologies?: string[];
  /** Legacy comma-separated condition values. */
  conditionalFieldValue?: string;
  /** Takes precedence over conditionalFieldValue when non-empty. */
  conditionalFieldValues?: string[];
}

/** The ticket form an agent's `ago_ticketing` tool opens in the conversation. */
export interface TicketForm {
  embedDescription?: string;
  id: string;
  name?: string;
  /** `"form"` renders the SDK's own fields; `"embed"` hosts third-party HTML. */
  mode: "form" | "embed";
  showSubject: boolean;
  showBody: boolean;
  showPriority: boolean;
  showTypology: boolean;
  priorityTypologies?: string[];
  successMessageText?: string;
  successMessageUrlLabel?: string;
  fields: TicketField[];
}

/**
 * A conversation starter card configured in the AGO dashboard. `label` is what
 * the card shows; clicking it sends `message`.
 */
export interface SdkHomeStarter {
  id: string;
  /** The card's text (the starter's `description` in the dashboard). */
  label: string;
  /** What is sent when the card is clicked. */
  message: string;
  /** Answer with this agent instead of the configured default. */
  agentId?: string;
}

/**
 * The starter the dashboard sends by itself on a fresh visit, before the
 * visitor types anything.
 */
export interface SdkWidgetStarter {
  id: string;
  message: string;
  agentId?: string;
}

/** The dashboard's home screen content (title, subtitle, starter cards). */
export interface SdkHomePageConfig {
  title?: string;
  /** Markdown. */
  subtitle?: string;
  welcomeVideoUrl?: string;
  welcomeVideoTitle?: string;
  welcomeVideoLinkText?: string;
  starters: SdkHomeStarter[];
  widgetStarter?: SdkWidgetStarter;
}

/** One permission's configuration in {@link SdkConfig}. */
export interface SdkPermissionConfig {
  id?: string;
  name?: string;
  displayName?: string;
  agents: Array<{ id: string; name?: string }>;
  ticketForm?: TicketForm;
  /** Home screen content, when the tenant configured one. */
  homePage?: SdkHomePageConfig;
  fileAttachmentsEnabled: boolean;
  voiceEnabled: boolean;
  /** Whether audio uploads can be transcribed. Defaults to false on older backends. */
  speechToTextEnabled: boolean;
}

export interface PreChatFormStatus {
  formRequired: boolean;
  completedToday: boolean;
  assignedPermissionId?: string;
  form?: {
    enabled: boolean;
    questionText: string;
    options: Array<{
      id: string;
      label: string;
      order: number;
      permissionId?: string;
      permissionName?: string;
      permissionDisplayName?: string;
      redirectUrl?: string;
    }>;
  };
}

export interface IncidentInfoBanner {
  id: string;
  title: string;
  message: string;
  backgroundColor: string;
  textColor: string;
  agentIds: string[];
}

/** Response of `GET /api/sdk/v1/config` (see `AgoClient.getConfig`). */
export interface SdkConfig {
  permissions: SdkPermissionConfig[];
  preChatFormStatus?: PreChatFormStatus;
  incidentInfoBanners?: IncidentInfoBanner[];
  proactive: { enabled: boolean };
  /** Live human takeover is on for the tenant. `false` on older backends. */
  liveHandoff: { enabled: boolean };
  /** Remote assistance is on for the tenant. `false` on older backends. */
  remoteAssist: { enabled: boolean };
  /**
   * The anonymous visitor must give their email (`submitVisitorEmail`) before
   * starting a conversation. `false` on older backends.
   */
  visitorEmailRequired: boolean;
  /** The email the anonymous visitor already gave, to prefill a ticket form. */
  visitorEmail?: string;
}

/** Input of `AgoClient.createTicket` (`POST /api/sdk/v1/tickets`). */
export interface CreateTicketInput {
  subject: string;
  body: string;
  priority?: string;
  typology?: string;
  /** Conversation the ticket is filed from. */
  conversationId?: string;
  /** Reporter email, for a visitor the SDK does not otherwise identify. */
  email?: string;
  customFields?: Array<{ id: string; value: string }>;
  files?: AgoUploadFile[];
  ticketFormId?: string;
}

/** Response of `AgoClient.createTicket`. */
export interface CreateTicketResult {
  id: string;
  url?: string;
}

/** The ticket the agent pre-filled on a ticketing `form` tool call. */
export interface ToolCallTicketPrefill {
  subject?: string;
  body?: string;
  typology?: string;
  priority?: string;
  tag?: string;
  products?: string[];
  /** Keyed by the field's external id, or a lowercased, underscored title. */
  custom_fields?: Record<string, string>;
}

/**
 * Response of `POST /messages/{id}/stop` (see `AgoClient.stopMessage`).
 *
 * - `"stopping"` — the request was accepted; the turn unwinds at its next safe
 *   point and finalizes as `CANCELED`, keeping the text produced so far.
 * - `"not_running"` — the turn had already finished. Harmless.
 * - `"not_supported"` — a background agent run, which cannot be stopped once
 *   started.
 */
export interface StopMessageResult {
  status: "stopping" | "not_running" | "not_supported";
  /** The message's status when the stop was requested. */
  messageStatus?: MessageStatus;
}

/** Thumbs up / thumbs down on an answer. */
export type FeedbackRating = "positive" | "negative";

/**
 * What went wrong with an answer. These are the four buckets the AGO feedback
 * dashboard filters and charts on.
 */
export type FeedbackReason =
  /** The answer states something false. */
  | "inaccurate"
  /** The answer is right but stops short. */
  | "incomplete"
  /** The agent could not find the information. */
  | "information_not_found"
  /** Something broke: the widget, a tool call, the stream. */
  | "technical_issue";

/** The four values of {@link FeedbackReason}, in dashboard order. */
export const FEEDBACK_REASONS: readonly FeedbackReason[] = [
  "inaccurate",
  "incomplete",
  "information_not_found",
  "technical_issue",
];

/**
 * Why the user is reporting a message (see `AgoClient.submitFeedback`).
 *
 * A rating on its own is a reaction (the thumbs count). Add a reason or a
 * comment and the report also lands in the feedback dashboard, the analytics
 * and the CSV export, where someone can act on it.
 */
export interface FeedbackDetails {
  /** What went wrong. Several can apply at once. */
  reasons?: FeedbackReason[];
  /** The user's own words. Trimmed server-side; 5000 characters max. */
  comment?: string;
}

/**
 * Agent information
 */
export interface AgoAgent {
  icon?: string;
  id: string;
  name: string;
  displayName?: string;
}

/**
 * Knowledge source citation
 */
export interface AgoSource {
  /** Stable document ID across streaming and reload. */
  documentId?: string;
  isExternal?: boolean;
  id: string;
  title: string;
  url?: string;
}

/**
 * Conversation/Thread
 */
export interface Conversation {
  isDisabled?: boolean;
  id: string;
  title: string;
  lastMessageDate: Date;
  messages?: AgoMessage[];
  /**
   * Live human takeover state, from `getConversation`. `null` while the AI
   * answers; `undefined` on list items and older backends.
   */
  handoff?: HandoffState | null;
}

/**
 * A page of list results, mirroring the API's `{ data, has_more, total }`
 * envelope. `total` is the count across all pages, not just this page.
 */
export interface PaginatedResult<T> {
  data: T[];
  hasMore: boolean;
  total: number;
}

/**
 * Tool call data from SSE stream
 */
export interface ToolCallData {
  id: string;
  /** Canonical tool type, independent of its configured name. */
  toolType?: string;
  messageId?: string;
  conversationId?: string;
  type: ToolCallType;
  progress?: number;
  variant?: "success" | "error" | "warning" | "info";
  result?: unknown;
  status: string;
  toolName: string;
  toolDisplayName?: string;
  message?: string;
  formSchema?: FormSchema;
  data?: Record<string, unknown>;
  // For client functions
  functionName?: string;
  arguments?: Record<string, unknown>;
  /**
   * Where the hosted widget shows the call: in the collapsible "reasoning"
   * section, in the message body, or both. Absent means collapsible only.
   */
  displayMode?: "collapsible" | "display" | "both";
  // For the ticketing `form` tool call (`toolName: "ago_ticketing"`)
  /** The user asked to talk to a human. */
  askToTalkToHuman?: boolean;
  /** `false` when the tenant blocks ticket creation for this visitor. */
  allowedToCreateTicket?: boolean;
  /** Fields the agent pre-filled from the conversation. */
  ticket?: ToolCallTicketPrefill;
  /** `"embed"` hosts third-party HTML (`embedHtml`); otherwise the SDK's form. */
  mode?: "form" | "embed";
  ticketFormId?: string;
  embedHtml?: string;
  embedDescription?: string;
  /**
   * Length of the message's text when the call first streamed, set on calls
   * held by a conversation object. Absent on calls loaded from the server.
   */
  contentOffset?: number;
}

export type ToolCallType =
  | "chart"
  | "file_download"
  | "agent_delegation"
  | "tool_discovery"
  | "form"
  | "confirmation_input"
  | "status_message"
  | "progress_indicator"
  | "client_function"
  | "reasoning"
  | "mcp_ui_resource";

/**
 * Form schema for tool calls requiring user input
 */
export interface FormSchema {
  type: "object";
  properties: Record<string, FormField>;
  required?: string[];
}

export interface FormField {
  type: "string" | "number" | "boolean" | "array";
  title?: string;
  description?: string;
  enum?: string[];
  default?: unknown;
}

/**
 * Client-side function types
 */
export interface FunctionSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<
      string,
      {
        type: string;
        description?: string;
        enum?: string[];
      }
    >;
    required?: string[];
  };
}

export type ClientFunction = (
  args: Record<string, unknown>,
) => Promise<unknown> | unknown;

export interface FunctionDefinition {
  name: string;
  schema: FunctionSchema;
  handler: ClientFunction;
}

export interface ClientFunctionInvocation {
  /** Omitted for conversation calls; WebMCP calls have no conversation. */
  source?: "agent" | "web_mcp";
  invocationId: string;
  functionName: string;
  arguments: Record<string, unknown>;
  conversationId: string;
  /** Assistant message of the turn that made the call. Absent for WebMCP calls. */
  messageId?: string;
}

/**
 * SSE stream chunk data
 */
export interface SSEChunkData {
  external_agent?: AgoMessage["externalAgent"];
  conversation_forked?: { from: string; to: string; reason: string };
  progress?: number;
  variant?: ToolCallData["variant"];
  result?: unknown;
  content?: string;
  full_content?: string;
  message_id?: string | null;
  /** Assistant message status, or tool status when tool_call_data is true. */
  status?: string;
  thread?: { id: string };
  /** Generated conversation title, streamed once at the end of the first turn. */
  title?: string;
  agent?: { id: string; name: string; display_name?: string; displayName?: string; icon?: string };
  knowledge_sources?: Array<{
    knowledge_document: {
      knowledge_source?: { documents_use_external_link?: boolean };
      id: string;
      title: string;
      use_external_link: boolean;
      external_link_url?: string;
      internal_link_url?: string;
    };
    position: number;
  }>;
  tool_call_data?: boolean;
  tool_type?: string | null;
  type?: string;
  id?: string;
  tool_name?: string;
  tool_display_name?: string;
  function_name?: string;
  arguments?: Record<string, unknown>;
  form_schema?: FormSchema;
  message?: string;
  data?: Record<string, unknown>;
  suggested_actions?: SuggestedActions;
  follow_up_replies?: string[];
  satisfaction_feedback?: unknown;
  ask_to_talk_to_human?: boolean;
  allowed_to_create_ticket?: boolean;
  ticket?: ToolCallTicketPrefill;
  mode?: "form" | "embed";
  ticket_form_id?: string;
  embed_html?: string;
  embed_description?: string;
  display_mode?: "collapsible" | "display" | "both";
  /** Tool call ids still awaiting a client result, sent with the final `WAITING_CLIENT` event. */
  waiting_tool_call_ids?: string[];
  /** Handoff state, sent when a turn hands off or when a human owns the conversation. */
  handoff?: RawHandoff | null;
  /** The visitor wrote while a human owns the conversation: no AI answer follows. */
  handoff_paused?: boolean;
  /**
   * Files a tool attached to the answer (a generated image, for example). Sent
   * on the final `status: "DONE"` frame, and only when the answer has some.
   */
  attachments?: Array<Record<string, unknown>>;
  /** Run state of a background agent. Its frames never update the answer being streamed. */
  background_agent?: unknown;
}

/** Handoff state as the backend serializes it. */
export interface RawHandoff {
  state?: string | null;
  agent_name?: string | null;
  requested_at?: string | null;
}

/**
 * SDK Events
 */
export interface AgoClientEvents {
  "config:changed": { language: string | null };
  /**
   * The client-side context changed: a context entry or dynamic provider was
   * added/removed, or a stateful helper (e.g. `createFormCollector`) updated its
   * store. Carries the fresh snapshot so observers — notably the dev panel — can
   * repaint without waiting for the next message. Fires for the form collector's
   * initial install too, so its missing fields show from the start of a conversation.
   */
  "context:changed": ContextSnapshot | null;
  "message:start": {
    conversationId: string;
    messageId: string;
  };
  "message:chunk": {
    content: string;
    conversationId: string;
    messageId: string;
  };
  /**
   * Every raw SSE message parsed off the stream, before the handler interprets it
   * into the higher-level `message:*` / `toolCall:*` / `function:*` events. Carries
   * the chunk verbatim so debugging tools (notably the dev panel) can log the exact
   * wire payload. Heartbeat comments are not messages and don't fire this.
   */
  "stream:message": SSEChunkData;
  /**
   * The main answer text is done (backend emitted `status: "DONE"`), but follow-up
   * replies may still be pending. Fires once, before `message:complete`.
   */
  "message:answer-complete": AgoMessage;
  "message:complete": AgoMessage;
  /**
   * The turn paused on client function call(s) (pause mode): the stream closed
   * with status `WAITING_CLIENT` instead of `DONE`. `message:complete` does NOT
   * fire for this stream — it fires when the resumed turn concludes, so one
   * logical turn still emits exactly one `message:complete`. The SDK submits the
   * function results and resumes automatically; listen to this to know the agent
   * is waiting on the page (e.g. to keep a "working…" indicator up).
   */
  /**
   * The SDK is about to load another page for the agent (`fullPageLoad`
   * navigation), at the turn's pause point. Save any UI state you keep across
   * pages now. `messageId` is the paused turn the next page resumes (`null` in
   * placeholder mode, where the answer already finished).
   */
  "navigation:leaving": {
    url: string;
    conversationId: string | null;
    messageId: string | null;
  };
  /**
   * This page was opened by the agent and the SDK is about to resume the turn
   * that opened it. Show that conversation if your panel is not on it.
   */
  "navigation:arrived": {
    conversationId: string;
    messageId: string;
  };
  "message:waiting-client": {
    conversationId: string;
    messageId: string;
    waitingToolCallIds: string[];
  };
  /**
   * A reply finished as `DONE` with empty content and no tool calls, client
   * functions, or follow-up replies — usually an unknown `agent` slug (the
   * backend currently answers those with an empty 200). Fires after
   * `message:complete` AND after `sendMessage` resolves, so subscribing right
   * after `await sendMessage(...)` still catches it. `messageId` and
   * `conversationId` are empty strings when the stream completed without any
   * message data at all (e.g. a proxy stripped the SSE stream).
   */
  "message:empty": {
    conversationId: string;
    messageId: string;
  };
  /**
   * The user stopped the turn (`client.stop()`): the stream was closed and the
   * backend was told to stop generating. Always fires, so this is the event to
   * finalize a UI on. When there was an answer to keep, a `message:complete`
   * carrying it with status `CANCELED` fires first; there is none when the stop
   * landed before the backend named the message (`messageId` is then an empty
   * string) or when the stopped turn was paused on client functions.
   */
  "message:stopped": {
    conversationId: string;
    messageId: string;
  };
  /**
   * The visitor wrote while a human support agent owns the conversation: the
   * message was saved and the stream ended with no AI answer. Fires instead of
   * `message:complete`, so a UI drops its pending assistant bubble here. The
   * agent's reply arrives later through `conversation:updated`.
   */
  "message:handoff-paused": {
    conversationId: string;
    handoff: HandoffState | null;
  };
  /**
   * The live human takeover state of a conversation changed (from
   * `getConversation`, the message stream or the live stream).
   */
  "handoff:changed": {
    conversationId: string;
    handoff: HandoffState | null;
  };
  /**
   * The active conversation changed while a human handles it (a staff reply,
   * a marker) and was refetched. Carries the full conversation: replace the
   * transcript with `messages`. Never fires while a turn streams for it.
   */
  "conversation:updated": Conversation;
  /** A support agent asks for remote assistance: show a consent prompt. */
  "remoteAssist:requested": RemoteAssistSession;
  /** The visitor accepted (or a reload resumed) a session in this tab. */
  "remoteAssist:started": RemoteAssistSession;
  /** The session ended (declined, stopped, expired or ended by the agent). */
  "remoteAssist:ended": { sessionId: string; reason: RemoteAssistEndReason };
  /** A remote command changed status (running, awaiting approval, done...). */
  "remoteAssist:command": RemoteAssistCommandEvent;
  /**
   * A remote command runs a function that requires approval. Answer with
   * `client.remoteAssist.approve(commandId)` / `reject(commandId)`.
   */
  "remoteAssist:approval": RemoteAssistApprovalRequest;
  /** The agent's voice call rang, connected or ended (see `client.remoteAssist.acceptCall()`). */
  "remoteAssist:call": RemoteAssistCallEvent;
  "message:error": {
    error: string;
    /** Stable error code (see configuration.md#error-codes) when the failure was an AgoError. */
    code?: string;
    conversationId?: string;
    messageId?: string;
  };
  /**
   * A full conversation was loaded from the server (e.g. after a page reload).
   * Carries the messages and their persisted tool calls so stateful helpers —
   * notably `createFormCollector` — can replay them to restore their state.
   */
  "conversation:loaded": Conversation;
  /**
   * The conversation's title was generated and streamed during a live turn
   * (the backend emits it once, at the end of the first turn). Lets the UI
   * update a header without a refetch.
   */
  "conversation:title": { conversationId: string; title: string };
  "toolCall:received": ToolCallData;
  "toolCall:form": ToolCallData;
  "function:invoke": ClientFunctionInvocation;
  /**
   * A client function call is held pending the user's approval (pause mode +
   * an {@link AgoConfig.approvalPolicy}/`requiresApproval` match). The turn stays
   * at `WAITING_CLIENT`; call `approveFunction(invocationId)` to run it and
   * resume, or `rejectFunction(invocationId)` to decline. Fires after
   * `function:invoke` (which still fires for every call) and instead of the
   * call running immediately. For WebMCP, the external call waits instead of
   * a conversation turn; the same approve/reject methods resolve it locally.
   */
  "function:awaiting-approval": ClientFunctionInvocation;
  /** A function was registered or unregistered, or the registry cleared. */
  "functions:changed": ClientFunctionSchema[];
  "function:result": {
    source?: "agent" | "web_mcp";
    invocationId: string;
    result: unknown;
    error?: string;
    /** Set for calls made by a conversation turn; absent for WebMCP calls. */
    conversationId?: string;
    messageId?: string;
  };
  /** A validated form collector submission is about to call its submit target. */
  "form:submitting": {
    name: string;
    values: Record<string, unknown>;
  };
  /**
   * A form collector submitted successfully. `result` is the raw submit response
   * (POST body / handler return value / backend relay result) — the third-party
   * API's answer. `values` is the submitted field set, `name` the collector name.
   */
  "form:submitted": {
    name: string;
    values: Record<string, unknown>;
    result: unknown;
  };
  /**
   * A form collector submit was attempted and failed at the network/server level
   * (HTTP non-2xx, or a thrown handler/fetch). `error` is the message. Validation
   * pre-checks (missing required fields, no submit target) are NOT errors and do
   * not fire this — they are returned to the caller as `{ ok: false }`.
   */
  "form:error": {
    name: string;
    values: Record<string, unknown>;
    error: string;
  };
  "connection:status": {
    connected: boolean;
  };
  /**
   * A proactive nudge passed every governor gate and is ready to display.
   * `useProactiveNudge` / `<AgoNudge>` consume this; custom UIs should call
   * `client.proactive.shown(nudge)` when they render it (impression tracking
   * + frequency caps), then `accept(nudge)` / `dismiss(nudge)`.
   */
  "nudge:ready": ProactiveNudgeInstance;
  /** A nudge was displayed to the user (fires once per nudge). */
  "nudge:shown": { nudge: ProactiveNudgeInstance };
  /** The user dismissed the nudge (its trigger is suppressed, see governor). */
  "nudge:dismissed": { nudge: ProactiveNudgeInstance };
  /** The user accepted the nudge (its action ran / the chat is being seeded). */
  "nudge:accepted": { nudge: ProactiveNudgeInstance };
  /** A user- or agent-action was recorded into the activity ledger. */
  "activity:recorded": ActivityEntry;
  /**
   * The error watcher captured a JavaScript error (uncaught exception,
   * unhandled rejection, `console.error` call, or `reportError`). Fires on
   * repeats too, with the updated `count`. Requires `errorWatcher` in the config.
   */
  "error:captured": CapturedError;
}

export type AgoEventName = keyof AgoClientEvents;
export type AgoEventHandler<K extends AgoEventName> = (
  data: AgoClientEvents[K],
) => void;
