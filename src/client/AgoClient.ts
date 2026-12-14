import { mapToolCall } from "./toolCall";
import type { ActivityEntry, ActivityInput } from "../activity/ActivityLedger";
import { ActivityLedger } from "../activity/ActivityLedger";
import { HttpClient, isAbortError } from "../api/HttpClient";
import type {
  CapturedError,
  ErrorWatcherOptions,
} from "../errors/ErrorWatcher";
import { ErrorWatcher } from "../errors/ErrorWatcher";
import {
  annotateStaffNames,
  normalizeRole,
  parseConversationMarker,
  parseHandoff,
} from "../handoff/handoff";
import { LiveConversation } from "../handoff/LiveConversation";
import type {
  FormCollectorDefinition,
  FormCollectorSchema,
  SubmitConfig,
} from "../forms/createFormCollector";
import { FunctionRegistry } from "../functions/FunctionRegistry";
import {
  DEFAULT_SETTLE_TIMEOUT_MS,
  readWhenSettled,
  truncatePageData,
} from "../functions/pageData";
import {
  createListPagesFunction,
  createNavigationFunction,
  LIST_PAGES_FUNCTION,
  matchRoute,
  NAVIGATE_FUNCTION,
  resolveSameOrigin,
} from "../functions/navigation";
import type {
  AgoNavigationOptions,
  NavRoute,
} from "../functions/navigation";
import { createPageStateFunction } from "../functions/pageState";
import type {
  AgoPageDataSource,
  AgoPageStateEnvelope,
  AgoPageStateOptions,
  AgoStateControl,
  ClientFunctionDefinition,
  ClientFunctionHandler,
  ClientFunctionRegisterOptions,
  ClientFunctionSchema,
  RegisteredFunction,
} from "../functions/types";
import { createAgoProactive } from "../proactive/createAgoProactive";
import type { ProactiveController } from "../proactive/types";
import { getRemoteAssistKit } from "../remoteAssist/kit";
import { RemoteAssistController } from "../remoteAssist/RemoteAssistController";
import type {
  ContextEntry,
  ContextSnapshot,
  DynamicContextProvider,
} from "../state/ClientContextRegistry";
import { ClientContextRegistry } from "../state/ClientContextRegistry";
import type { PageStateBaseline } from "../state/pageStateDelta";
import { computePageStateDelta, mergePageState } from "../state/pageStateDelta";
import { mapSuggestedActions } from "./suggestedActions";
import { SSEHandler } from "../streaming/SSEHandler";
import { mapAttachment } from "../utils/attachments";
import { appendFile, isNativeFile } from "../utils/uploadFile";
import { EventEmitter } from "../utils/eventEmitter";
import { byteLength } from "../utils/jsonBytes";
import { logger } from "../utils/logger";
import { onActivated, whenActivated } from "../utils/prerender";
import {
  enableAgentViewTransitions,
  markAgentArrival,
  markAgentNavigation,
  speculateNavigation,
} from "../utils/pageTransitions";
import {
  takeNavigationHandoff,
  writeNavigationHandoff,
} from "../state/navigationHandoff";
import { generateUuid } from "../utils/uuid";
import { attachWebMCP } from "../webmcp/attachWebMCP";
import { reportExternalCall } from "../webmcp/reportExternalCall";
import { AgoConversation, assertMessageContent } from "./AgoConversation";
import type {
  AgoConversationEvents,
  ConversationHost,
  ConversationSendOptions,
} from "./AgoConversation";
import { AgoError } from "./errors";
import { PortalClient, type Portal } from "./Portal";
import type {
  AgoClientEvents,
  AgoConfig,
  AgoEventHandler,
  AgoEventName,
  AgoMessage,
  AgoUploadFile,
  AudioTranscription,
  ClientFunctionInvocation,
  ClientFunctionsMode,
  Conversation,
  CreateTicketInput,
  CreateTicketResult,
  FeedbackDetails,
  FeedbackRating,
  HandoffState,
  PaginatedResult,
  RawHandoff,
  SdkConfig,
  SdkHomePageConfig,
  SendMessageOptions,
  StopMessageResult,
  SubmitToolCallResult,
  TicketForm,
  ToolCallData,
  TranscribeAudioOptions,
} from "./types";
import { normalizeLanguage, formConfigLanguage } from "./language";
import { validateConfig } from "./validateConfig";

/** `GET /api/sdk/v1/config` as the backend serializes it (snake_case). */
interface RawTicketForm {
  embed_description?: string | null;
  id: string;
  name?: string | null;
  mode?: string | null;
  show_subject?: boolean;
  show_body?: boolean;
  show_priority?: boolean;
  show_typology?: boolean;
  priority_typologies?: string[] | null;
  success_message_text?: string | null;
  success_message_url_label?: string | null;
  fields?: Array<{
    id: string;
    external_id?: string | null;
    prefill_aliases?: string[];
    title?: string | null;
    type?: string | null;
    required?: boolean;
    hidden?: boolean;
    active?: boolean;
    always_visible?: boolean;
    regexp_for_validation?: string | null;
    position?: number;
    options?: Array<{
      id: string;
      name?: string | null;
      value?: string | null;
      default?: boolean;
      position?: number | null;
      group?: string | null;
      no_display?: boolean;
      conditional_field_id?: string | null;
      conditional_field_values?: string[] | null;
      message?: string | null;
      message_type?: "info" | "warning" | "danger" | null;
    }>;
    conditional_field_id?: string | null;
    conditional_typologies?: string[] | null;
    conditional_field_value?: string | null;
    conditional_field_values?: string[] | null;
  }>;
}

interface RawHomePage {
  welcome_video_url?: string | null;
  welcome_video_title?: string | null;
  welcome_video_link_text?: string | null;
  title?: string | null;
  subtitle?: string | null;
  widget_starter?: {
    id: string;
    initial_message?: string | null;
    agent_id?: string | null;
  } | null;
  home_starters?: Array<{
    id: string;
    /** The dashboard's internal name; the card shows `description`. */
    title?: string | null;
    description?: string | null;
    initial_message?: string | null;
    agent_id?: string | null;
  }>;
}

interface RawSdkConfig {
  pre_chat_form_status?: {
    form_required: boolean;
    completed_today: boolean;
    assigned_permission_id?: string | null;
    form?: {
      enabled: boolean;
      question_text: string;
      options: Array<{
        id: string;
        label: string;
        order: number;
        permission_id?: string | null;
        permission_name?: string | null;
        permission_display_name?: string | null;
        redirect_url: string;
      }>;
    } | null;
  } | null;
  incident_info_banners?: Array<{
    id: string;
    title: string;
    message: string;
    background_color: string;
    text_color: string;
    agent_ids: string[];
  }>;
  permissions?: Array<{
    id?: string | null;
    name?: string | null;
    display_name?: string | null;
    agents?: Array<{ id: string; name?: string | null }>;
    ticket_form?: RawTicketForm | null;
    home_page?: RawHomePage | null;
    file_attachments_enabled?: boolean;
    voice_enabled?: boolean;
    speech_to_text_enabled?: boolean;
  }>;
  proactive?: { enabled?: boolean };
  live_handoff?: { enabled?: boolean };
  remote_assist?: { enabled?: boolean };
  visitor_email_required?: boolean;
  visitor_email?: string | null;
}

/**
 * Hook run before a paused turn is resumed, so the app controls WHEN the
 * continuation fires (e.g. wait for the destination page to mount after a
 * navigation). It must resolve — throwing or hanging blocks the resume; on
 * timeout-style situations resolve anyway and let the agent conclude.
 */
export type ResumeGate = (info: {
  conversationId: string;
  messageId: string;
}) => Promise<void> | void;

/**
 * Auto-resume bookkeeping for one paused turn. The resume fires only when BOTH
 * signals landed: the stream closed as WAITING_CLIENT (the backend persisted the
 * pause) AND a submit response reported `resume.ready` (every waiting call got
 * its result). Either can arrive first — submits run while the stream is still
 * open, and resuming before the pause is persisted would 409.
 */
type PendingResume = {
  conversationId: string;
  /** Stream closed with WAITING_CLIENT — the backend accepts a continue now. */
  waitingConfirmed: boolean;
  /** A submit response reported every waiting call submitted. */
  resultsReady: boolean;
  /** Guards double-continue (e.g. duplicate submit responses). */
  started: boolean;
};

/** One open stream of a turn (a resume opens a new one for the same turn). */
type TurnStream = {
  controller: AbortController;
  /** The user asked to stop: an abort here is deliberate, not a network drop. */
  stopRequested: boolean;
  /** The stop endpoint was already called for this stream (call it once). */
  stopPosted: boolean;
};

/**
 * One answer, from its send until it ends, across pauses on client functions.
 * Several run at once, at most one per conversation.
 */
type Turn = {
  id: string;
  localId?: string;
  /** The original handle keeps its send queue and Stop until a redirected turn ends. */
  source?: AgoConversation;
  /** Where its frames land. */
  conversation: AgoConversation;
  /** Server conversation id, `null` until a draft's first frame names it. */
  conversationId: string | null;
  /** Assistant message id, captured from the first frame that carries one. */
  messageId: string | null;
  /** `null` while paused on client functions (`WAITING_CLIENT`). */
  stream: TurnStream | null;
};

/**
 * A full page load the agent asked for (`fullPageLoad` navigation). The page
 * must not unload mid-turn, so the navigation waits for the turn's clean pause
 * point: every result submitted and the pause persisted.
 */
type NavigationIntent = {
  url: string;
  go: (path: string) => void;
  /** Tied to the turn whose client function asked for it. */
  bound: boolean;
  conversationId?: string;
  messageId?: string;
  /** The call has an invocation id: the turn pauses (pause mode). */
  pauseMode?: boolean;
};

/** Resolves once the document is parsed and the current task has finished. */
function pageSettled(): Promise<void> {
  return new Promise((resolve) => {
    const next = () => setTimeout(resolve, 0);
    if (typeof document !== "undefined" && document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", next, { once: true });
    } else {
      next();
    }
  });
}

/** Code of the result a background conversation's client-function call gets. */
const CONVERSATION_NOT_ACTIVE = "conversation_not_active";
const CONVERSATION_NOT_ACTIVE_MESSAGE =
  "Not performed: the user switched to another conversation. Tell them what " +
  "you were about to do and offer to do it when they're back.";

/** Context key under which the recent-activity window rides along with messages. */
const ACTIVITY_CONTEXT_KEY = "activity:recent";

/** Context key for the page-state changes since the last message. */
const STATE_DELTA_CONTEXT_KEY = "state:delta";

/** Context key under which the recent JavaScript errors ride along with messages. */
const ERRORS_CONTEXT_KEY = "errors:recent";

/**
 * Name of the read-only companion to a page-state function: `readPageData` for
 * the default `setPageState`, `read<Fn>Data` for a custom name.
 */
function readDataFunctionName(fnName: string): string {
  if (fnName === "setPageState") return "readPageData";
  return `read${fnName.charAt(0).toUpperCase()}${fnName.slice(1)}Data`;
}

/**
 * Main SDK client for AGO Chat integration
 */
export class AgoClient {
  private httpClient: HttpClient;
  readonly portal: Portal = new PortalClient(this);
  private functionRegistry: FunctionRegistry;
  private contextRegistry: ClientContextRegistry;
  private eventEmitter: EventEmitter<AgoClientEvents>;
  private activityLedger: ActivityLedger;
  private errorWatcher: ErrorWatcher | null = null;
  private lastSentPageState: PageStateBaseline | null = null;
  private config: AgoConfig;

  /** Conversations already warned about an empty reply (one warning each). */
  private warnedEmptyConversations = new Set<string>();

  /** Client functions the backend has accepted from a WebMCP call report. */
  private declaredExternally = new Set<string>();

  /** Whether the placeholder-mode page-data warning has already been logged. */
  private warnedPageDataPlaceholder = false;

  /** `readPageData` companions this SDK registered, so cleanup only removes its own. */
  private pageDataCompanions = new Set<string>();

  /** Paused turns awaiting auto-resume, keyed by assistant message id. */
  private pendingResumes = new Map<string, PendingResume>();

  /**
   * Client function invocations held pending user approval, keyed by
   * invocationId (the tool-call id). Populated when {@link requiresApproval}
   * matches; drained by {@link approveFunction} / {@link rejectFunction}.
   */
  private pendingApprovals = new Map<
    string,
    {
      invocation: ClientFunctionInvocation;
      decide?: (decision: "approved" | "user_rejected" | "cancelled") => void;
    }
  >();

  /** App-provided gate deciding WHEN a paused turn resumes (see {@link registerResumeGate}). */
  private resumeGate: ResumeGate | null = null;

  /** Answers running or paused right now, by turn id. */
  private turns = new Map<string, Turn>();

  /** Live conversation objects, by id (a re-keyed draft also keeps its local id). */
  private conversationObjects = new Map<string, AgoConversation>();

  /** The conversation on screen; other conversations' client functions are refused. */
  private activeConversationId: string | null = null;
  /** The app called setActiveConversation: stop following sends and opens. */
  private activeSetByApp = false;

  private generatingListeners = new Set<() => void>();

  /**
   * Turns stopped while they were paused on client functions. A resume may
   * already be queued (or waiting on the resume gate) at that point; this drops
   * it, so a stopped turn is never restarted.
   */
  private stoppedTurnIds = new Set<string>();

  /**
   * Proactive-mode controller, set when the client was created with
   * `proactive` options or when `createAgoProactive(client, opts)` was called.
   * `null` otherwise.
   */
  proactive: ProactiveController | null = null;

  /** Removes the mirrored WebMCP tools; `null` when the bridge is off. */
  private detachWebMCP: (() => void) | null = null;

  /** Client functions of a turn running right now (vs WebMCP or app calls). */
  private turnFunctionDepth = 0;
  /** The agent's full page load, waiting for its turn to pause (see {@link NavigationIntent}). */
  private navigationIntent: NavigationIntent | null = null;
  /** The next-page resume was already looked for on this page. */
  private navigationResumeChecked = false;

  /** The `listPages` companion is live. */
  private listPagesRegistered = false;
  /** Routes of the registered `navigateToPage`, for remote-assist link clicks. */
  private navigationRoutes: NavRoute[] | null = null;

  /** Cancels the remote-assist start still waiting for a prerender to activate. */
  private cancelActivationStart: () => void = () => {};

  /** Handoff state per conversation and the live stream of the active one. */
  private live: LiveConversation;

  /** `GET /config`, fetched once for the features that depend on it. */
  private sdkConfig: Promise<SdkConfig> | null = null;

  /** The active conversation when {@link destroy} ran, restored by {@link reviveAfterDestroy}. */
  private activeBeforeDestroy: { id: string; setByApp: boolean } | null = null;

  /**
   * Remote assistance (visitor side): consent, banner, command execution.
   * Inert unless `remoteAssist` is set in the config and the tenant enabled it.
   * Always off in React Native (`@useago/sdk/native`).
   *
   * ```ts
   * client.on("remoteAssist:requested", (session) => showMyPrompt(session));
   * acceptButton.onclick = () => client.remoteAssist.accept();
   * ```
   */
  readonly remoteAssist: RemoteAssistController;

  constructor(config: AgoConfig) {
    validateConfig(config, "AgoClient");
    this.config = config;
    this.activityLedger = new ActivityLedger(config.maxActivityEntries);
    this.httpClient = new HttpClient(config);
    this.functionRegistry = new FunctionRegistry({
      maxResultBytes: config.maxFunctionResultBytes,
    });
    this.contextRegistry = new ClientContextRegistry();
    this.eventEmitter = new EventEmitter();
    this.registerActivityContext();

    this.functionRegistry.onChange(() => {
      this.eventEmitter.emit(
        "functions:changed",
        this.functionRegistry.getSchemas(),
      );
    });

    if (config.debug) {
      logger.enable();
    }

    if (config.errorWatcher) {
      this.enableErrorWatcher(
        config.errorWatcher === true ? undefined : config.errorWatcher,
      );
    }

    if (config.proactive) {
      createAgoProactive(this, config.proactive);
    }

    this.attachWebMCPBridge();

    this.remoteAssist = new RemoteAssistController(
      {
        http: this.httpClient,
        emit: (event, data) => this.eventEmitter.emit(event, data),
        serverEnabled: async () =>
          (await this.getSdkConfigOnce()).remoteAssist.enabled,
        getActiveConversation: () => this.liveConversationId(),
        watchConversation: (id) => this.watchConversation(id),
        getFunction: (name) => this.functionRegistry.get(name),
        getFunctions: () => this.functionRegistry.getAll(),
        execute: (name, args) => this.functionRegistry.execute(name, args),
        requiresApproval: (invocation) => this.requiresApproval(invocation),
        recordActivity: (entry) => this.addActivity(entry),
        getPageState: () => {
          const state = mergePageState(
            this.contextRegistry.getSnapshot()?.entries ?? {},
          );
          return Object.keys(state).length > 0 ? state : null;
        },
        getErrors: () => this.errorWatcher?.getErrors() ?? null,
        onFunctionsChanged: (listener) => this.functionRegistry.onChange(listener),
        onContextChanged: (listener) => {
          this.eventEmitter.on("context:changed", listener);
          return () => this.eventEmitter.off("context:changed", listener);
        },
        available: () => getRemoteAssistKit() !== null,
        capture: (options) => {
          const kit = getRemoteAssistKit();
          return kit
            ? kit.capture(options)
            : Promise.reject(
                new AgoError("Screenshots need a browser.", "remote_assist_screenshot_unavailable"),
              );
        },
        loadUi: (actions) => {
          const kit = getRemoteAssistKit();
          return kit
            ? kit.loadUi(actions, this.config.language)
            : Promise.reject(new AgoError("The remote-assistance UI needs a browser.", "remote_assist_ui_unavailable"));
        },
        storage: () => getRemoteAssistKit()?.storage() ?? null,
        canRecord: () => getRemoteAssistKit()?.canRecord() ?? false,
        record: (emit, mask) => {
          const kit = getRemoteAssistKit();
          return kit
            ? kit.record(emit, mask)
            : Promise.reject(new AgoError("The live view needs a browser.", "remote_assist_live_view_unavailable"));
        },
        getRoutes: () => this.navigationRoutes,
        canCall: () => getRemoteAssistKit()?.canCall() ?? false,
        answerCall: (options) => {
          const kit = getRemoteAssistKit();
          return kit
            ? kit.answerCall(options)
            : Promise.reject(new AgoError("Voice calls need a browser.", "remote_assist_voice_unavailable"));
        },
      },
      config.remoteAssist,
    );
    this.live = this.createLiveConversation();
    // A prerendered page must not pick up a remote-assistance session: the
    // visitor is not looking at it yet.
    this.cancelActivationStart = onActivated(() => this.remoteAssist.start());

    logger.log("AgoClient initialized");
  }

  private createLiveConversation(): LiveConversation {
    return new LiveConversation({
      http: this.httpClient,
      emit: (event, data) => {
        // Staff replies and markers reach a conversation object only this way.
        if (event === "conversation:updated") {
          const updated = data as AgoClientEvents["conversation:updated"];
          this.conversationObjects.get(updated.id)?._serverUpdate(updated);
        }
        this.eventEmitter.emit(event, data);
      },
      fetchConversation: (id) => this.fetchConversation(id),
      isStreaming: (id) =>
        [...this.turns.values()].some((turn) => turn.stream && this.turnIn(turn, id)),
      streamQuery: () => this.remoteAssist.liveQuery(),
      onReady: (id) => this.remoteAssist.onLiveSignal(id),
      onRemoteAssistUpdate: (id) => this.remoteAssist.onLiveSignal(id),
      onActiveChange: (id) => this.remoteAssist.onActiveConversationChange(id),
      onHandoffChange: (id, handoff) =>
        this.remoteAssist.onHandoffChange(id, handoff),
    });
  }

  private getSdkConfigOnce(): Promise<SdkConfig> {
    if (!this.sdkConfig) {
      this.sdkConfig = this.getConfig().catch((error) => {
        this.sdkConfig = null;
        throw error;
      });
    }
    return this.sdkConfig;
  }

  /** The active conversation once the server named it (a draft has no live state). */
  private liveConversationId(): string | null {
    const id = this.activeConversationId;
    if (!id || this.conversationObjects.get(id)?.isDraft) return null;
    return id;
  }

  /** Follow `conversationId` when nothing is active yet (remote-assist resume after a reload). */
  private watchConversation(conversationId: string): void {
    if (this.activeConversationId) return;
    this._followUser(conversationId);
    if (this.activeConversationId === conversationId && !this.live.hasHandoff(conversationId)) {
      this.fetchConversation(conversationId).catch((error) =>
        logger.warn("Loading the conversation's handoff state failed:", error),
      );
    }
  }

  private attachWebMCPBridge(): void {
    if (!this.config.webmcp || this.detachWebMCP) return;
    this.detachWebMCP = attachWebMCP(this);
  }

  // ─────────────────────────────────────────────────────────────────
  // Messaging
  // ─────────────────────────────────────────────────────────────────

  /**
   * Send a message and receive a streaming response. Goes through the
   * conversation object of `options.conversationId` (a new conversation when
   * omitted), so while that conversation is answering the message waits for
   * the answer to end.
   */
  async sendMessage(
    content: string,
    options?: SendMessageOptions,
  ): Promise<AgoMessage> {
    assertMessageContent(content);
    const { conversationId, ...rest } = options ?? {};
    return this.conversation(conversationId).sendMessage(content, rest);
  }

  /** Open the streaming request of one send, its frames feeding `conversation`. */
  private async runSend(
    conversation: AgoConversation,
    content: string,
    options: ConversationSendOptions,
    localId: string,
  ): Promise<AgoMessage> {
    const clientFunctions = this.functionRegistry.getSchemas();

    const clientContext = this.buildSendContext();

    const configAgent = this.config.agent || this.config.defaultAgentId;
    const conversationId = conversation.isDraft ? undefined : conversation.id;

    const mode = this.resolveClientFunctionsMode(options);
    const metadata =
      options.metadata !== undefined ? options.metadata : this.config.metadata;
    // Validate serializability before opening a turn (also used by FormData).
    const serializedMetadata =
      metadata != null ? JSON.stringify(metadata) : undefined;

    const body: Record<string, unknown> = {
      content,
      conversation_id: conversationId,
      agent_id: options.agentId || configAgent,
    };
    const start = {
      starter_id: options.starterId,
      share_of: options.shareOf,
      fork_of: options.forkOf,
      permission_id: options.permissionId,
    };
    Object.assign(body, start);
    if (options.transcriptionIds?.length) body.transcription_ids = options.transcriptionIds;
    if (metadata != null) body.metadata = metadata;

    // Include client functions if any are registered
    if (clientFunctions.length > 0) {
      body.client_functions = clientFunctions;
      if (mode === "pause") {
        body.client_functions_mode = mode;
      }
    }

    // Include client-supplied context if any is registered
    if (clientContext) {
      body.client_context = clientContext;
    }

    // Hidden messages stay in the model's context but are not displayed.
    if (options.hidden) {
      body.hidden = true;
    }

    const turn = this.beginTurn(conversation);
    turn.localId = localId;
    const stream = turn.stream!;
    let response: Response | null;

    if (options.files && options.files.length > 0) {
      const files = options.files;
      // Use FormData for file uploads
      const formData = new FormData();
      formData.append("content", content);
      for (const [key, value] of Object.entries(start)) {
        if (value !== undefined) formData.append(key, value);
      }
      if (options.transcriptionIds?.length) {
        formData.append("transcription_ids", JSON.stringify(options.transcriptionIds));
      }
      if (serializedMetadata !== undefined) {
        formData.append("metadata", serializedMetadata);
      }

      if (conversationId) {
        formData.append("conversation_id", conversationId);
      }

      if (options.agentId || configAgent) {
        formData.append("agent_id", options.agentId || configAgent || "");
      }

      if (clientFunctions.length > 0) {
        formData.append("client_functions", JSON.stringify(clientFunctions));
        if (mode === "pause") {
          formData.append("client_functions_mode", mode);
        }
      }

      if (clientContext) {
        formData.append("client_context", JSON.stringify(clientContext));
      }

      if (options.hidden) {
        formData.append("hidden", "true");
      }

      for (const file of files) {
        appendFile(formData, "files", file);
      }

      response = await this.sendRequest(turn, stream, () =>
        this.httpClient.postFormData("/api/sdk/v1/messages", formData, {
          signal: stream.controller.signal,
          uriFiles: files.some(isNativeFile),
        }),
      );
    } else {
      response = await this.sendRequest(turn, stream, () =>
        this.httpClient.postStream("/api/sdk/v1/messages", body, {
          signal: stream.controller.signal,
        }),
      );
    }

    // Stopped before the response arrived (see sendRequest): nothing streamed.
    if (!response) return this.buildStoppedMessage(turn, stream);

    const reply = await this.processSSEResponse(response, turn);
    if ((options.shareOf || options.forkOf || turn.conversation !== conversation) && turn.conversationId) {
      // The server alone knows the inherited prefix. A failed read must never resend the turn.
      const copy = this.conversation(turn.conversationId);
      if (!copy.isGenerating()) await copy._loadInherited().catch(() => undefined);
    }
    return reply;
  }

  /**
   * Fire the streaming request, returning `null` when the user stopped before
   * the response came back. Any other failure ends the turn and propagates, so
   * a real error still reaches the caller.
   */
  private async sendRequest(
    turn: Turn,
    stream: TurnStream,
    request: () => Promise<Response>,
  ): Promise<Response | null> {
    try {
      return await request();
    } catch (error) {
      this.endStream(turn, stream, false);
      if (isAbortError(error)) return null;
      throw error;
    }
  }

  /** Emit globally, and to the conversation the event belongs to. */
  private emitFor<K extends keyof AgoConversationEvents & AgoEventName>(
    conversation: AgoConversation | undefined,
    event: K,
    data: AgoClientEvents[K],
  ): void {
    this.eventEmitter.emit(event, data);
    conversation?._dispatch(event, data as AgoConversationEvents[K]);
  }

  /**
   * Read one stream. One stream == one turn == one assistant message: every
   * frame is attributed to `turn` and its conversation by the stream it came
   * on, never by the ids a frame may or may not carry.
   */
  private async processSSEResponse(
    response: Response,
    turn: Turn,
  ): Promise<AgoMessage> {
    const stream = turn.stream!;
    let conversation = turn.conversation;
    const ids = () => ({
      conversationId: turn.conversationId ?? "",
      messageId: turn.messageId ?? "",
    });

    const handler = new SSEHandler(
      {
        onRawChunk: (data) => {
          const fork = data.conversation_forked;
          if (
            fork && turn.localId && !turn.messageId && fork.from === conversation.id &&
            fork.to && fork.to !== fork.from && fork.to === data.thread?.id
          ) {
            const source = conversation;
            conversation = this.conversation(fork.to);
            turn.source = source;
            turn.conversation = conversation;
            turn.conversationId = fork.to;
            source._moveQuestion(turn.localId, conversation);
            if (this.activeConversationId === fork.from) this._followUser(fork.to);
          }
          // Capture the ids the moment they appear: `stop()` addresses the turn by
          // message id, and a stop can land before the first content chunk.
          if (data.thread?.id && !turn.conversationId) {
            turn.conversationId = data.thread.id;
            conversation._rekey(data.thread.id);
          }
          if (data.message_id && !turn.messageId) {
            turn.messageId = data.message_id;
            conversation._messageStarted(turn);
          }
          if (data.full_content !== undefined && turn.messageId) {
            conversation._setText(turn, data.full_content);
          }
          const threadId = data.thread?.id ?? turn.conversationId;
          if (threadId && "handoff" in data) {
            this.live.updateHandoff(threadId, data.handoff as RawHandoff | null);
          }
          this.eventEmitter.emit("stream:message", data);
        },
        onStart: (data) => {
          conversation._messageStarted(turn);
          this.emitFor(conversation, "message:start", data);
        },
        onChunk: (data) => {
          conversation._appendText(turn, data.content);
          this.emitFor(conversation, "message:chunk", data);
        },
        onToolCall: (received) => {
          const toolCall: ToolCallData = {
            ...received,
            conversationId: received.conversationId ?? (turn.conversationId || undefined),
            messageId: received.messageId ?? (turn.messageId || undefined),
          };
          conversation._toolCall(turn, toolCall);
          this.emitFor(conversation, "toolCall:received", toolCall);

          if (toolCall.type === "form") {
            this.eventEmitter.emit("toolCall:form", toolCall);
          }
        },
        onClientFunction: async (data) => {
          const invocation: ClientFunctionInvocation = {
            ...data,
            conversationId: data.conversationId || ids().conversationId,
            ...(turn.messageId ? { messageId: turn.messageId } : {}),
          };
          if (!this.mayRunFunctionsFor(conversation)) {
            await this.refuseClientFunction(invocation, conversation);
            return;
          }
          conversation._functionInvoked(turn, invocation);
          this.emitFor(conversation, "function:invoke", invocation);
          this.recordAgentAction(invocation);
          // Gate on approval only when there's a pause to hold onto (invocationId
          // present == pause mode). Otherwise run immediately, as before.
          if (invocation.invocationId && this.requiresApproval(invocation)) {
            this.pendingApprovals.set(invocation.invocationId, { invocation });
            conversation._functionStatus(invocation, "awaiting_approval");
            this.emitFor(conversation, "function:awaiting-approval", invocation);
            return;
          }
          await this.handleClientFunctionInvocation(invocation, conversation);
        },
        onTitle: (data) => {
          conversation._title(data.title);
          this.emitFor(conversation, "conversation:title", data);
        },
        onAnswerComplete: (message) => {
          conversation._answerComplete(turn, message);
          this.emitFor(conversation, "message:answer-complete", message);
        },
        onWaitingClient: (data) => {
          conversation._waiting(turn);
          this.emitFor(conversation, "message:waiting-client", data);
          this.markResumeSignal(
            data.messageId,
            data.conversationId,
            "waitingConfirmed",
          );
        },
        onHandoffPaused: ({ conversationId }) => {
          const id = conversationId || turn.conversationId || "";
          this.emitFor(conversation, "message:handoff-paused", {
            conversationId: id,
            handoff: id ? this.live.getHandoff(id) : null,
          });
        },
        onComplete: (message) => {
          // A turn stopped before the backend named its message has nothing to
          // complete: emitting it would land a blank bubble in the transcript.
          // `message:stopped` still fires, and that is what UIs finalize on.
          if (stream.stopRequested && !message.id) return;
          conversation._complete(turn, message);
          this.emitFor(conversation, "message:complete", message);
        },
        onError: (error) => {
          conversation._error(turn, error);
          this.emitFor(conversation, "message:error", {
            error: error.message,
            code: error instanceof AgoError ? error.code : undefined,
            ...ids(),
          });
        },
      },
      { signal: stream.controller.signal },
    );

    let paused = false;
    try {
      const message = await handler.processStream(response);

      if (stream.stopRequested) {
        // A stop pressed before any frame carried a message id had nothing to
        // address. The id may have arrived in the frames parsed before the abort
        // landed — use it now, or the turn runs to completion server-side with
        // the user believing it stopped.
        void this.postStopForStream(stream, turn.messageId ?? message.id);
        conversation._stopped(turn);
        this.emitFor(conversation, "message:stopped", {
          conversationId: turn.conversationId ?? message.conversationId ?? "",
          messageId: turn.messageId ?? message.id ?? "",
        });
      }

      paused = message.status === "WAITING_CLIENT" && !stream.stopRequested;
      if (!paused && !message.handoffPaused) this.maybeFlagEmptyReply(message, conversation);
      if (!paused) {
        // The turn is over. A full page load it asked for goes now when the
        // answer finished (placeholder mode has no pause point), or is dropped
        // (stopped, failed, or a pause that never came).
        const intent = this.takeNavigationIntent(turn.messageId ?? message.id ?? null);
        if (
          intent &&
          !intent.pauseMode &&
          !stream.stopRequested &&
          message.status === "DONE"
        ) {
          this.leaveForNavigation(intent, null);
        }
      }
      return message;
    } finally {
      this.endStream(turn, stream, paused);
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Stop generation
  // ─────────────────────────────────────────────────────────────────

  /**
   * Stop generating: closes the stream so the UI stops immediately, and tells
   * the backend to stop generating. With a `conversationId`, stops that
   * conversation's answer only; without, stops the active conversation's
   * answer, or every running answer when no conversation is active.
   *
   * Both halves matter. Closing the stream alone does NOT stop the agent — it
   * keeps running and the full answer reappears the next time the conversation
   * is loaded. The backend unwinds at its next safe point (any tool already
   * running finishes, no further tool or reasoning round starts), keeps the text
   * produced so far and finalizes the message as `CANCELED`.
   *
   * The in-flight `sendMessage` / `continueMessage` promise resolves normally
   * with that partial message (it does not reject), `message:complete` fires
   * with status `CANCELED`, then `message:stopped`.
   *
   * ```ts
   * // "Stop" button of the conversation on screen
   * stopButton.onclick = () => void client.stop(conversationId);
   * ```
   *
   * Returns the backend's verdict (the first one when several answers
   * stopped), or `null` when nothing was generating or the stop landed before
   * the message had an id (the stream is still closed).
   */
  async stop(conversationId?: string): Promise<StopMessageResult | null> {
    conversationId ??= this.activeConversationId ?? undefined;
    const turns = [...this.turns.values()].filter(
      (turn) => conversationId === undefined || this.turnIn(turn, conversationId),
    );
    const polled =
      conversationId === undefined
        ? [...this.conversationObjects.values()]
        : [this.conversationObjects.get(conversationId)].filter(
            (c): c is AgoConversation => c !== undefined,
          );
    const results = await Promise.all([
      ...turns.map((turn) => this.stopTurn(turn)),
      ...polled.map((conversation) => conversation._stopPolled()),
    ]);
    return results.find((result) => result !== null) ?? null;
  }

  private async stopTurn(turn: Turn): Promise<StopMessageResult | null> {
    const stream = turn.stream;
    if (stream) {
      stream.stopRequested = true;
      const messageId = turn.messageId;
      // Abort first so the UI stops on the spot; the POST below is what actually
      // stops the agent. The id is posted from processSSEResponse when it only
      // shows up in the frames parsed before the abort landed.
      stream.controller.abort();
      if (!messageId) return null;
      return this.postStopForStream(stream, messageId);
    }

    // No open stream, but a turn paused on client functions is still live.
    const messageId = turn.messageId!;
    this.turns.delete(turn.id);
    // Drop the queued auto-resume: a stopped turn must not be restarted. The
    // flag covers a resume already waiting on the gate, which the map no longer
    // holds.
    this.pendingResumes.delete(messageId);
    this.stoppedTurnIds.add(messageId);

    let result: StopMessageResult | null = null;
    try {
      result = await this.stopMessage(messageId);
    } catch (error) {
      logger.warn("Failed to stop the paused turn:", error);
    }
    turn.conversation._stopped(turn);
    this.emitFor(turn.conversation, "message:stopped", {
      conversationId: turn.conversationId ?? turn.conversation.id,
      messageId,
    });
    this.releaseTurn(turn);
    return result;
  }

  /**
   * Ask the backend to stop a specific in-flight turn, without touching any
   * local stream. Idempotent — stopping a finished turn answers
   * `{ status: "not_running" }` rather than failing. Most apps want
   * {@link stop} instead; use this to stop a turn started elsewhere (e.g. one
   * still running after a page reload, found via `getConversation`).
   */
  async stopMessage(messageId: string): Promise<StopMessageResult> {
    const response = await this.httpClient.post<{
      status: StopMessageResult["status"];
      message_status?: AgoMessage["status"];
    }>(`/api/sdk/v1/messages/${messageId}/stop`);
    return {
      status: response.status,
      messageStatus: response.message_status,
    };
  }

  /**
   * Whether {@link stop} has something to stop: in the given conversation, or
   * without one, in the active conversation (any conversation when none is
   * active).
   */
  isGenerating(conversationId?: string): boolean {
    conversationId ??= this.activeConversationId ?? undefined;
    if (conversationId === undefined) {
      return (
        this.turns.size > 0 ||
        [...this.conversationObjects.values()].some((c) => c.isGenerating())
      );
    }
    return (
      [...this.turns.values()].some((turn) => this.turnIn(turn, conversationId)) ||
      (this.conversationObjects.get(conversationId)?.isGenerating() ?? false)
    );
  }

  /**
   * Open a stream for `conversation`. A resume (`messageId` given) reopens the
   * paused turn of that message rather than starting another one.
   */
  private beginTurn(conversation: AgoConversation, messageId?: string): Turn {
    const stream: TurnStream = {
      controller: new AbortController(),
      stopRequested: false,
      stopPosted: false,
    };
    let turn = messageId
      ? [...this.turns.values()].find((t) => t.messageId === messageId)
      : undefined;
    if (turn) {
      turn.stream = stream;
    } else {
      turn = {
        id: generateUuid(),
        conversation,
        conversationId: conversation.isDraft ? null : conversation.id,
        messageId: messageId ?? null,
        stream,
      };
      this.turns.set(turn.id, turn);
    }
    conversation._turnStarted();
    if (messageId) conversation._messageStarted(turn);
    return turn;
  }

  /**
   * The stream closed. A paused turn stays live (stoppable, resumable) with no
   * stream; anything else ends the turn. A resume that already reopened the
   * turn owns it now, so a stale stream leaves it alone.
   */
  private endStream(turn: Turn, stream: TurnStream, paused: boolean): void {
    if (turn.stream !== stream) return;
    turn.stream = null;
    this.live.onTurnEnd(turn.conversationId);
    if (paused && this.turns.has(turn.id)) {
      this.generatingChanged();
      return;
    }
    this.turns.delete(turn.id);
    this.releaseTurn(turn);
  }

  private releaseTurn(turn: Turn): void {
    turn.conversation._turnEnded();
    this.releaseIfUnused(turn.conversation);
    if (turn.source) {
      turn.source._turnEnded();
      this.releaseIfUnused(turn.source);
    }
  }

  /** POST the stop for a stream, once, never letting the failure escape. */
  private async postStopForStream(
    stream: TurnStream,
    messageId: string,
  ): Promise<StopMessageResult | null> {
    if (!messageId || stream.stopPosted) return null;
    stream.stopPosted = true;
    try {
      return await this.stopMessage(messageId);
    } catch (error) {
      // Best effort: the stream is closed either way, so the UI has stopped.
      // Worst case the backend finishes the turn and the text shows up on the
      // next load.
      logger.warn("Failed to stop the turn server-side:", error);
      return null;
    }
  }

  /** The message a caller gets back when the stop beat the response. */
  private buildStoppedMessage(turn: Turn, stream: TurnStream): AgoMessage {
    const message: AgoMessage = {
      id: turn.messageId ?? "",
      conversationId: turn.conversationId ?? "",
      content: "",
      role: "assistant",
      status: "CANCELED",
      createdAt: new Date(),
    };
    // Only a named message is worth completing: an unnamed one would land in a
    // transcript as a blank bubble. `message:stopped` always fires, and that is
    // what UIs finalize on.
    if (message.id) this.emitFor(turn.conversation, "message:complete", message);
    turn.conversation._stopped(turn);
    this.emitFor(turn.conversation, "message:stopped", {
      conversationId: message.conversationId,
      messageId: message.id,
    });
    this.endStream(turn, stream, false);
    return message;
  }

  // ─────────────────────────────────────────────────────────────────
  // Conversations as objects
  // ─────────────────────────────────────────────────────────────────

  /**
   * The object of one conversation: its messages with their live activity, its
   * answer and its Stop. The same id returns the same object while it is alive
   * (active, answering, or subscribed to); otherwise it is dropped and a later
   * call fetches the conversation again. Without an id, returns a new
   * conversation, which takes its server id from its first answer (`"id"`
   * event); its local `draft-…` id keeps finding it after that.
   *
   * ```ts
   * const a = client.conversation("c-a");
   * const b = client.conversation();
   * client.setActiveConversation(b.id);
   * void a.sendMessage("Summarize last week"); // keeps answering in the background
   * ```
   */
  conversation(conversationId?: string): AgoConversation {
    if (conversationId) {
      const known = this.conversationObjects.get(conversationId);
      if (known) return known;
    }
    const conversation = conversationId
      ? new AgoConversation(this.conversationHost, conversationId, false)
      : new AgoConversation(this.conversationHost, `draft-${generateUuid()}`, true);
    this.conversationObjects.set(conversation.id, conversation);
    return conversation;
  }

  /**
   * Name the conversation on screen. A turn of any other conversation that
   * calls a client function gets it refused (the agent is told the user moved
   * on, and why), so a background answer never navigates or acts on the page.
   * Until the app calls this, the active conversation is the one the user last
   * sent in or opened with {@link getConversation}. `null` refuses nothing.
   */
  setActiveConversation(conversationId: string | null): void {
    this.activeSetByApp = true;
    this.applyActive(conversationId);
  }

  /**
   * @internal The conversation the user sends in or opens is the one on
   * screen, until the app names it with {@link setActiveConversation}.
   */
  _followUser(conversationId: string | null): void {
    if (!this.activeSetByApp) this.applyActive(conversationId);
  }

  private applyActive(conversationId: string | null): void {
    const previous = this.activeConversationId;
    // A re-keyed draft is still known by its local id: store its server id.
    const next = conversationId
      ? this.conversationObjects.get(conversationId)?.id ?? conversationId
      : null;
    if (previous === next) return;
    this.activeConversationId = next;
    const left = previous ? this.conversationObjects.get(previous) : undefined;
    if (left) {
      left._activeChanged();
      this.releaseIfUnused(left);
    }
    if (next) this.conversationObjects.get(next)?._activeChanged();
    this.live.setActive(this.liveConversationId());
  }

  /** The conversation on screen (see {@link setActiveConversation}), or `null`. */
  getActiveConversation(): string | null {
    return this.activeConversationId;
  }

  /**
   * Listen to conversations starting or ending an answer, e.g. to show a
   * spinner per conversation with {@link isGenerating}. Returns the unsubscribe
   * function.
   */
  onGeneratingChanged(listener: () => void): () => void {
    this.generatingListeners.add(listener);
    return () => {
      this.generatingListeners.delete(listener);
    };
  }

  private generatingChanged(): void {
    for (const listener of [...this.generatingListeners]) {
      try {
        listener();
      } catch (error) {
        logger.error("onGeneratingChanged listener threw:", error);
      }
    }
  }

  private mayRunFunctionsFor(conversation: AgoConversation): boolean {
    return (
      this.activeConversationId === null ||
      this.activeConversationId === conversation.id
    );
  }

  /** Drop a conversation object nothing keeps alive any more (under every id it had). */
  private releaseIfUnused(conversation: AgoConversation): void {
    if (this.activeConversationId === conversation.id) return;
    if (conversation._isRetained()) return;
    for (const [id, known] of this.conversationObjects) {
      if (known === conversation) this.conversationObjects.delete(id);
    }
  }

  /** Whether `turn` belongs to the conversation known as `conversationId`. */
  private turnIn(turn: Turn, conversationId: string): boolean {
    return (
      turn.conversationId === conversationId ||
      turn.source?.id === conversationId ||
      turn.conversation === this.conversationObjects.get(conversationId)
    );
  }

  private readonly conversationHost: ConversationHost = {
    runSend: (conversation, content, options, localId) =>
      this.runSend(conversation, content, options, localId),
    stopConversation: async (conversation) => {
      const results = await Promise.all([
        ...[...this.turns.values()]
          .filter((turn) => turn.conversation === conversation || turn.source === conversation)
          .map((turn) => this.stopTurn(turn)),
        conversation._stopPolled(),
      ]);
      return results.find((result) => result !== null) ?? null;
    },
    hasTurn: (conversation) =>
      [...this.turns.values()].some((turn) => turn.conversation === conversation || turn.source === conversation),
    isActive: (conversation) => this.activeConversationId === conversation.id,
    userSent: (conversation) => this._followUser(conversation.id),
    getConversation: (id) => this.loadConversation(id),
    fetchConversation: (id) => this.fetchConversation(id),
    stopMessage: (id) => this.stopMessage(id),
    emitStopped: (conversation, messageId) =>
      this.emitFor(conversation, "message:stopped", {
        conversationId: conversation.id,
        messageId,
      }),
    rekeyed: (conversation, previousId) => {
      // Never displace the object already known by that id: it may be on screen.
      if (!this.conversationObjects.has(conversation.id)) {
        this.conversationObjects.set(conversation.id, conversation);
      }
      if (this.activeConversationId === previousId) {
        this.activeConversationId = conversation.id;
        this.live.setActive(this.liveConversationId());
      }
    },
    retain: (conversation) => {
      if (!this.conversationObjects.has(conversation.id)) {
        this.conversationObjects.set(conversation.id, conversation);
      }
    },
    release: (conversation) => this.releaseIfUnused(conversation),
    generatingChanged: () => this.generatingChanged(),
  };

  // ─────────────────────────────────────────────────────────────────
  // Pause / resume (client_functions_mode: "pause")
  // ─────────────────────────────────────────────────────────────────

  private resolveClientFunctionsMode(
    options?: SendMessageOptions,
  ): ClientFunctionsMode {
    return (
      options?.clientFunctionsMode ?? this.config.clientFunctionsMode ?? "pause"
    );
  }

  /**
   * Register a gate deciding WHEN a paused turn resumes. The SDK still decides
   * *whether* (it resumes once every waiting result is submitted); the gate only
   * delays the continue call — e.g. `useAgoAutoContinueAfterNavigation` waits for
   * the destination page to register its page state. One gate at a time (last
   * registration wins). Returns an unregister function.
   */
  registerResumeGate(gate: ResumeGate): () => void {
    this.resumeGate = gate;
    return () => {
      if (this.resumeGate === gate) this.resumeGate = null;
    };
  }

  /**
   * Resume a turn paused on client function results (`WAITING_CLIENT`).
   *
   * Sends the CURRENT page's registered functions and context — the page may
   * have changed since the pause (that's the point of pausing on a navigation) —
   * and streams the continuation through the same event pipeline as
   * `sendMessage`, so `message:chunk` / `message:complete` (or another
   * `message:waiting-client` for chained pauses) fire as usual.
   *
   * The SDK calls this automatically after submitting the waiting results; call
   * it manually only for custom flows (e.g. after restoring a reloaded page via
   * {@link resumePendingClientFunctions}). Pass the `conversationId` when the
   * paused turn did not start on this page (after a reload), so the answer
   * streams into that conversation.
   */
  async continueMessage(messageId: string, conversationId?: string): Promise<AgoMessage> {
    return this.continueTurn(messageId, conversationId);
  }

  /** Resume `messageId` in the conversation its paused turn (or the caller) names. */
  private async continueTurn(
    messageId: string,
    conversationId?: string,
  ): Promise<AgoMessage> {
    const clientFunctions = this.functionRegistry.getSchemas();
    const clientContext = this.buildSendContext();

    const body: Record<string, unknown> = {};
    if (clientFunctions.length > 0) {
      body.client_functions = clientFunctions;
    }
    if (clientContext) {
      body.client_context = clientContext;
    }

    const paused = [...this.turns.values()].find((t) => t.messageId === messageId);
    const conversation = paused?.conversation ?? this.conversation(conversationId);
    // The resumed turn keeps the same assistant message, so it is stoppable from
    // the first millisecond — no need to wait for a frame to name it.
    const turn = this.beginTurn(conversation, messageId);
    if (!turn.conversationId && conversationId) turn.conversationId = conversationId;
    const stream = turn.stream!;
    const response = await this.sendRequest(turn, stream, () =>
      this.httpClient.postStream(
        `/api/sdk/v1/messages/${messageId}/continue`,
        body,
        { signal: stream.controller.signal },
      ),
    );
    if (!response) return this.buildStoppedMessage(turn, stream);
    return this.processSSEResponse(response, turn);
  }

  /**
   * Record one of the two auto-resume preconditions for a paused turn and fire
   * the resume when both are in (see {@link PendingResume}).
   */
  private markResumeSignal(
    messageId: string,
    conversationId: string,
    signal: "waitingConfirmed" | "resultsReady",
  ): void {
    if (!messageId) return;
    const pending: PendingResume = this.pendingResumes.get(messageId) ?? {
      conversationId,
      waitingConfirmed: false,
      resultsReady: false,
      started: false,
    };
    pending[signal] = true;
    if (conversationId) pending.conversationId = conversationId;
    this.pendingResumes.set(messageId, pending);

    if (!pending.waitingConfirmed || !pending.resultsReady || pending.started) {
      return;
    }
    pending.started = true;
    // The clean pause point: every result is in and the pause is persisted. A
    // full page load the agent asked for happens now, and the next page resumes.
    const intent = this.takeNavigationIntent(messageId);
    if (intent) {
      this.pendingResumes.delete(messageId);
      if (this.stoppedTurnIds.delete(messageId)) return;
      this.leaveForNavigation(intent, {
        conversationId: pending.conversationId,
        messageId,
      });
      return;
    }
    void this.runAutoResume(messageId, pending.conversationId);
  }

  private async runAutoResume(
    messageId: string,
    conversationId: string,
  ): Promise<void> {
    try {
      if (this.resumeGate) {
        await this.resumeGate({ conversationId, messageId });
      }
    } catch (gateError) {
      // The gate is a "when", not a "whether": never let it strand a paused
      // turn — resume anyway and let the agent conclude with what it has.
      logger.warn("Resume gate threw; resuming anyway:", gateError);
    }

    this.pendingResumes.delete(messageId);

    // The user stopped the turn while it was paused (possibly while the gate
    // above was holding). Resuming it now would restart what they just stopped.
    if (this.stoppedTurnIds.delete(messageId)) return;

    try {
      await this.continueTurn(messageId, conversationId || undefined);
    } catch (error) {
      // A 409 means the turn moved on (new user message abandoned it, or a
      // concurrent continue won). That is a normal outcome, not an app error.
      logger.warn("Auto-resume of paused turn failed:", error);
    }
  }

  /**
   * Detect a reply that completed as DONE with no content and no activity —
   * today's backend answers an unknown `agent` slug with an empty 200, which
   * otherwise fails silently. Emits `message:empty` (always) and warns on the
   * console once per conversation (unless `warnOnEmptyReply: false`).
   *
   * Deferred with setTimeout(0) so both land AFTER `sendMessage` resolves:
   * `await client.sendMessage(...)` followed by `client.waitFor("message:empty")`
   * must not race. TEMPORARY heuristic: remove once the backend returns an
   * explicit error for unknown agents (see TODOS.md, backend issue).
   */
  private maybeFlagEmptyReply(
    message: AgoMessage,
    conversation: AgoConversation,
  ): void {
    const ranFunctions = conversation
      .getMessages()
      .some((m) => m.id === message.id && (m.functionCalls?.length ?? 0) > 0);
    const isEmpty =
      message.status === "DONE" &&
      (message.content ?? "").trim() === "" &&
      !ranFunctions &&
      !(message.toolCalls && message.toolCalls.length > 0) &&
      !message.suggestedActions &&
      !(message.followUpReplies && message.followUpReplies.length > 0);

    if (!isEmpty) return;

    setTimeout(() => {
      this.eventEmitter.emit("message:empty", {
        conversationId: message.conversationId ?? "",
        messageId: message.id ?? "",
      });

      if (this.config.warnOnEmptyReply === false) return;

      const conversationKey = message.conversationId || "(no conversation)";
      if (this.warnedEmptyConversations.has(conversationKey)) return;
      this.warnedEmptyConversations.add(conversationKey);

      const agent = this.config.agent || this.config.defaultAgentId;
      if (!message.id) {
        // Stream completed without any message data at all. Live backends
        // currently answer an UNKNOWN AGENT SLUG this way too (empty 200, no
        // envelope), so name both causes when an agent is configured.
        console.warn(
          "[AGO] The stream completed without any message data. Possible causes: " +
            (agent
              ? `the agent "${agent}" may not exist for this tenant, or `
              : "") +
            "`baseUrl` does not point at an AGO endpoint that returns server-sent " +
            "events. Listen for the `message:empty` event to handle this in your " +
            "app; silence this warning with `warnOnEmptyReply: false`.",
        );
      } else {
        console.warn(
          "[AGO] Reply completed with empty content. Possible causes: " +
            (agent
              ? `the agent "${agent}" may not exist for this tenant, `
              : "an unknown `agent` slug, ") +
            "or the agent replied with no text. Listen for the `message:empty` " +
            "event to handle this in your app; silence this warning with " +
            "`warnOnEmptyReply: false`.",
        );
      }
    }, 0);
  }

  private async handleClientFunctionInvocation(
    data: ClientFunctionInvocation,
    conversation?: AgoConversation,
  ): Promise<void> {
    const owner = conversation ?? this.conversationObjects.get(data.conversationId);
    owner?._functionStatus(data, "running");
    let result: unknown;
    let error: string | undefined;

    try {
      result = await this.executeTurnFunction(data);
    } catch (err) {
      error = err instanceof Error ? err.message : "Unknown error";
      logger.error("Client function execution failed:", err);
    }

    // Submit result back to backend using existing tool-call submit endpoint.
    // The raw state SSE event carries no invocationId — in that flow the backend
    // already continued with a placeholder, so we just emit the local event.
    if (data.invocationId) {
      try {
        const submitResult = await this.submitToolCallForm(data.invocationId, {
          result,
          error,
          _type: "client_function_result",
        });
        // Pause mode: the backend flags when EVERY waiting call of the paused
        // turn has its result. Combined with the stream's WAITING_CLIENT close,
        // this triggers the auto-resume (see markResumeSignal).
        if (submitResult?.resume?.ready) {
          this.markResumeSignal(
            submitResult.resume.message_id,
            data.conversationId,
            "resultsReady",
          );
        }
      } catch (submitError) {
        logger.error("Failed to submit function result:", submitError);
      }
    }

    owner?._functionStatus(data, error ? "error" : "done", error);
    this.emitFor(owner, "function:result", {
      invocationId: data.invocationId,
      result,
      error,
      ...AgoClient.callIds(data),
    });
  }

  /** The ids a `function:result` carries for a conversation call. */
  private static callIds(
    invocation: ClientFunctionInvocation,
  ): { conversationId?: string; messageId?: string } {
    return {
      ...(invocation.conversationId ? { conversationId: invocation.conversationId } : {}),
      ...(invocation.messageId ? { messageId: invocation.messageId } : {}),
    };
  }

  /**
   * Answer a call made by a conversation that is not the active one, without
   * running it: the agent gets the reason so it can tell the user, and the
   * paused turn resumes as usual. Returns whether the turn is ready to resume.
   */
  private async refuseClientFunction(
    invocation: ClientFunctionInvocation,
    conversation: AgoConversation | undefined,
    markResume = true,
  ): Promise<boolean> {
    const result = { performed: false, code: CONVERSATION_NOT_ACTIVE };
    const error = CONVERSATION_NOT_ACTIVE_MESSAGE;
    let ready = false;
    if (invocation.invocationId) {
      try {
        const submitResult = await this.submitToolCallForm(invocation.invocationId, {
          result,
          error,
          _type: "client_function_result",
        });
        ready = submitResult?.resume?.ready ?? false;
        if (ready && markResume) {
          this.markResumeSignal(
            submitResult.resume!.message_id,
            invocation.conversationId,
            "resultsReady",
          );
        }
      } catch (submitError) {
        logger.error("Failed to submit the refused function call:", submitError);
      }
    }
    this.emitFor(conversation, "function:result", {
      invocationId: invocation.invocationId,
      result,
      error,
      ...AgoClient.callIds(invocation),
    });
    return ready;
  }

  /**
   * Whether a client function invocation must wait for explicit user approval.
   * True when the {@link AgoConfig.approvalPolicy} returns true OR the function
   * was registered with `requiresApproval: true` — the two OR together.
   */
  private requiresApproval(invocation: ClientFunctionInvocation): boolean {
    const policy = this.config.approvalPolicy;
    if (policy) {
      try {
        if (policy(invocation)) return true;
      } catch (err) {
        // A throwing policy must never strand a turn — treat it as "no gate".
        logger.warn("approvalPolicy threw; not gating this call:", err);
      }
    }
    return (
      this.functionRegistry.get(invocation.functionName)?.requiresApproval ===
      true
    );
  }

  /**
   * Approve a client function call held by the approval gate: run it, submit its
   * result, and let the paused turn resume. No-op if the invocation is unknown
   * (already handled, or never gated).
   */
  async approveFunction(invocationId: string): Promise<void> {
    const pending = this.pendingApprovals.get(invocationId);
    if (!pending) return;
    if (pending.decide) return pending.decide("approved");
    this.pendingApprovals.delete(invocationId);
    await this.handleClientFunctionInvocation(pending.invocation);
  }

  /**
   * Reject a client function call held by the approval gate: submit a rejection
   * result so the agent sees the user declined, and let the paused turn resume
   * (the agent decides what to do next). No-op if the invocation is unknown.
   */
  async rejectFunction(
    invocationId: string,
    reason: "user_rejected" | "cancelled" = "user_rejected",
  ): Promise<void> {
    const pending = this.pendingApprovals.get(invocationId);
    if (!pending) return;
    if (pending.decide) return pending.decide(reason);
    const data = pending.invocation;
    this.pendingApprovals.delete(invocationId);

    const rejection = { approved: false, reason };
    try {
      const submitResult = await this.submitToolCallForm(invocationId, {
        result: rejection,
        _type: "client_function_result",
      });
      if (submitResult?.resume?.ready) {
        this.markResumeSignal(
          submitResult.resume.message_id,
          data.conversationId,
          "resultsReady",
        );
      }
    } catch (submitError) {
      logger.error("Failed to submit function rejection:", submitError);
    }

    const owner = this.conversationObjects.get(data.conversationId);
    owner?._functionStatus(data, "rejected");
    this.emitFor(owner, "function:result", {
      invocationId,
      result: rejection,
      ...AgoClient.callIds(data),
    });
  }

  /** Pending requests, including WebMCP calls with no conversation. */
  getPendingApprovals(): ClientFunctionInvocation[] {
    return [...this.pendingApprovals.values()].map(({ invocation }) => invocation);
  }

  private waitForExternalApproval(
    invocation: ClientFunctionInvocation,
    signal?: AbortSignal,
  ): Promise<"approved" | "user_rejected" | "cancelled"> {
    const registration = this.functionRegistry.get(invocation.functionName);
    return new Promise((resolve) => {
      const finish = (decision: "approved" | "user_rejected" | "cancelled") => {
        this.pendingApprovals.delete(invocation.invocationId);
        unsubscribe();
        signal?.removeEventListener("abort", cancel);
        resolve(decision);
      };
      const cancel = () => finish("cancelled");
      const unsubscribe = this.functionRegistry.onChange(() => {
        if (this.functionRegistry.get(invocation.functionName) !== registration) {
          cancel();
        }
      });
      this.pendingApprovals.set(invocation.invocationId, {
        invocation,
        decide: finish,
      });
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
      else this.eventEmitter.emit("function:awaiting-approval", invocation);
    });
  }

  /** @internal Execute a WebMCP call, waiting for approval when required. */
  async runExternalFunction(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    // The approved arguments must not change while the external caller waits.
    const input = structuredClone(args);
    const invocation: ClientFunctionInvocation = {
      invocationId: `webmcp-${generateUuid()}`,
      functionName: name,
      arguments: structuredClone(input),
      conversationId: "",
      source: "web_mcp",
    };
    const { invocationId } = invocation;
    const registration = this.functionRegistry.get(name);
    const gated = this.requiresApproval(invocation);
    this.eventEmitter.emit("function:invoke", invocation);

    const startedAt = Date.now();
    try {
      const decision = signal?.aborted || this.functionRegistry.get(name) !== registration
        ? "cancelled"
        : gated
          ? await this.waitForExternalApproval(invocation, signal)
          : "approved";
      // Recheck after awaiting: approval and navigation can happen in the same tick.
      const cancelled = signal?.aborted || this.functionRegistry.get(name) !== registration;
      const result = decision !== "approved" || cancelled
        ? { approved: false, reason: cancelled ? "cancelled" : decision }
        : await this.functionRegistry.execute(name, input);
      this.eventEmitter.emit("function:result", {
        invocationId,
        result,
        source: "web_mcp",
      });
      this.reportExternalCall(name, input, startedAt, { result });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.eventEmitter.emit("function:result", {
        invocationId,
        result: null,
        error: message,
        source: "web_mcp",
      });
      this.reportExternalCall(name, input, startedAt, { error: message });
      throw error;
    }
  }

  /**
   * Best-effort analytics for one WebMCP call. No agent: the caller is someone
   * else's agent and cannot be known from `execute`.
   */
  private reportExternalCall(
    name: string,
    args: Record<string, unknown>,
    startedAt: number,
    outcome: { result?: unknown; error?: string },
  ): void {
    const registration = this.functionRegistry.get(name);
    if (!registration) return;

    reportExternalCall(
      {
        post: (path, body, options) => this.httpClient.post(path, body, options),
        declared: this.declaredExternally,
      },
      {
        schema: registration.schema,
        args,
        durationMs: Date.now() - startedAt,
        navigates: registration.webmcp
          ? registration.webmcp.navigates
          : undefined,
        ...outcome,
      },
    );
  }

  // ─────────────────────────────────────────────────────────────────
  // Conversations
  // ─────────────────────────────────────────────────────────────────

  /**
   * Get a page of conversations, newest-first. `pageSize` is capped at 100 by
   * the backend (default 50). Returns the `{ data, has_more, total }` envelope
   * so callers can page; `total` counts across all pages.
   */
  async getConversations(options?: {
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<Conversation>> {
    const query = new URLSearchParams();
    if (options?.page !== undefined) query.set("page", String(options.page));
    if (options?.pageSize !== undefined)
      query.set("page_size", String(options.pageSize));
    const qs = query.toString();

    const response = await this.httpClient.get<{
      data?: Array<{
        id: string;
        title?: string | null;
        created_at?: string | null;
        last_message_at?: string | null;
        is_disabled?: boolean;
      }>;
      has_more?: boolean;
      total?: number;
    }>(`/api/sdk/v1/conversations${qs ? `?${qs}` : ""}`);

    const rows = Array.isArray(response.data) ? response.data : [];
    const data: Conversation[] = rows.map((row) => ({
      id: String(row.id),
      title: row.title ?? "",
      isDisabled: row.is_disabled,
      lastMessageDate: new Date(row.last_message_at ?? row.created_at ?? 0),
    }));

    return {
      data,
      hasMore: response.has_more ?? false,
      total: response.total ?? data.length,
    };
  }

  /**
   * Get a specific conversation with messages
   */
  async getConversation(conversationId: string): Promise<Conversation> {
    this._followUser(conversationId);
    return this.loadConversation(conversationId);
  }

  /** `getConversation` without following the user (a conversation object loading itself). */
  private async loadConversation(conversationId: string): Promise<Conversation> {
    const conversation = await this.fetchConversation(conversationId);

    // Let stateful helpers (e.g. createFormCollector) replay the conversation's
    // tool calls to restore their state. Fires only on an explicit server load —
    // never during live streaming — so it can't clobber freshly built state.
    this.eventEmitter.emit("conversation:loaded", conversation);

    return conversation;
  }

  /**
   * `getConversation` without the `conversation:loaded` event (used to poll),
   * with the conversation's handoff state recorded.
   */
  private async fetchConversation(conversationId: string): Promise<Conversation> {
    const response = await this.httpClient.get<{
      id: string;
      title: string;
      created_at?: string | null;
      last_message_at?: string | null;
      handoff?: RawHandoff | null;
      messages: Array<{
        id: string;
        content: string;
        role: string;
        status: string;
        created_at: string;
        hidden?: boolean;
        tool_call_data?: import("./types").SSEChunkData[];
        external_agent?: AgoMessage["externalAgent"] | null;
        attachments?: Array<Record<string, unknown>>;
        agent?: { id: string; name?: string; display_name?: string | null; icon?: string | null } | null;
        reaction?: boolean | null;
        feedback?: { reasons: FeedbackDetails["reasons"]; comment: string | null } | null;
        suggested_actions?: AgoMessage["suggestedActions"] | null;
        used_speech_to_text?: boolean;
        sources?: Array<{ id: string; document_id?: string; is_external?: boolean; title: string; url?: string | null }>;
        follow_up_replies?: string[];
      }>;
    }>(`/api/sdk/v1/conversations/${conversationId}`);

    const handoff: HandoffState | null = parseHandoff(response.handoff);
    const conversation: Conversation = {
      id: response.id,
      title: response.title,
      lastMessageDate: new Date(
        response.last_message_at ?? response.created_at ?? 0,
      ),
      handoff,
      messages: response.messages.map((m) => {
        const role = normalizeRole(m.role);
        const marker =
          role === "system" ? parseConversationMarker(m.content) : null;
        return {
          id: m.id,
          conversationId: response.id,
          content: m.content ?? "",
          role,
          ...(marker ? { marker } : {}),
          status: m.status as AgoMessage["status"],
          createdAt: new Date(m.created_at),
          hidden: m.hidden,
          agent: m.agent ? {
            id: m.agent.id,
            name: m.agent.name ?? "",
            displayName: m.agent.display_name ?? undefined,
            icon: m.agent.icon ?? undefined,
          } : undefined,
          externalAgent: m.external_agent ?? undefined,
          reaction: m.reaction,
          feedback: m.feedback
            ? { reasons: m.feedback.reasons, comment: m.feedback.comment ?? undefined }
            : undefined,
          suggestedActions: mapSuggestedActions(m.suggested_actions),
          usedSpeechToText: m.used_speech_to_text,
          isVoiceMessage: m.role === "voice",
          sources:
            m.sources && m.sources.length > 0
              ? m.sources.map(({ id, document_id, is_external, title, url }) => ({
                  id,
                  documentId: document_id,
                  isExternal: is_external,
                  title,
                  url: url ?? undefined,
                }))
              : undefined,
          toolCalls: m.tool_call_data?.length ? m.tool_call_data.map(mapToolCall) : undefined,
          attachments:
            m.attachments && m.attachments.length > 0
              ? m.attachments.map(mapAttachment)
              : undefined,
          // Re-render the follow-up pills under the last answer on reload; the
          // widget only shows them on the last message (see renderMessage isLast).
          followUpReplies:
            m.follow_up_replies && m.follow_up_replies.length > 0
              ? m.follow_up_replies
              : undefined,
        };
      }),
    };
    annotateStaffNames(conversation.messages ?? [], handoff);
    // Older backends omit the field: only a present one says anything.
    if ("handoff" in response) {
      this.live.setHandoff(conversation.id, handoff);
    }
    return conversation;
  }

  // ─────────────────────────────────────────────────────────────────
  // Live human takeover
  // ─────────────────────────────────────────────────────────────────

  /**
   * Whether the active conversation is on screen (e.g. your chat panel is
   * open). Read receipts are only sent while it is AND the tab is visible.
   * Default `true`; the bundled widget reports its panel state itself. While
   * a human handles the active conversation (see
   * {@link setActiveConversation}), the SDK keeps a live stream open, refetches
   * it on changes (`conversation:updated`) and sends read receipts.
   */
  setConversationVisible(visible: boolean): void {
    this.live.setVisible(visible);
  }

  /**
   * Live human takeover state of a conversation: `null` while the AI answers
   * (or when the SDK has not loaded it yet).
   */
  getHandoff(conversationId: string): HandoffState | null {
    return this.live.getHandoff(conversationId);
  }

  // ─────────────────────────────────────────────────────────────────
  // Audio, config and tickets
  // ─────────────────────────────────────────────────────────────────

  /**
   * Transcribe an audio file into editable text (`POST /api/sdk/v1/audio/transcriptions`).
   * Requires speech to text to be enabled for the tenant. Supports FLAC, MP3,
   * MP4, MPEG, MPGA, M4A, OGG, WAV and WebM files up to 25 MB.
   * The filename must include the matching extension. For a MediaRecorder blob,
   * wrap it in a File with the recording's extension and MIME type. In React
   * Native, pass the recording as `{ uri, name, type }`.
   * Show the returned text as a draft; call `sendMessage` when the user sends it.
   */
  async transcribeAudio(
    file: AgoUploadFile,
    options?: TranscribeAudioOptions
  ): Promise<AudioTranscription> {
    const formData = new FormData();
    appendFile(formData, "file", file);
    const response = await this.httpClient.postFormData(
      "/api/sdk/v1/audio/transcriptions",
      formData,
      { signal: options?.signal, uriFiles: isNativeFile(file) }
    );
    const raw: { text: string; transcription_id?: string } = await response.json();
    return { ...raw, transcriptionId: raw.transcription_id };
  }

  /** The requested language, before UI fallback. */
  getLanguage(): string | null {
    return normalizeLanguage(this.config.language);
  }

  /**
   * The tenant's SDK configuration (`GET /api/sdk/v1/config`): per-permission
   * agents, the ticket form the agent's `ago_ticketing` tool opens, and the
   * file-attachment and speech-to-text flags. The vanilla widget fetches it
   * once, when a ticket form first appears in a conversation.
   */
  async getConfig(): Promise<SdkConfig> {
    const query = new URLSearchParams({ ticket_form_i18n: "1" });
    query.set("language", formConfigLanguage(this.config.language));
    const raw = await this.httpClient.get<RawSdkConfig>(`/api/sdk/v1/config?${query}`);
    const status = raw.pre_chat_form_status;
    return {
      preChatFormStatus: status ? {
        formRequired: status.form_required,
        completedToday: status.completed_today,
        assignedPermissionId: status.assigned_permission_id ?? undefined,
        form: status.form ? {
          enabled: status.form.enabled,
          questionText: status.form.question_text,
          options: status.form.options.map((option) => ({
            id: option.id,
            label: option.label,
            order: option.order,
            permissionId: option.permission_id ?? undefined,
            permissionName: option.permission_name ?? undefined,
            permissionDisplayName: option.permission_display_name ?? undefined,
            redirectUrl: option.redirect_url || undefined,
          })),
        } : undefined,
      } : undefined,
      incidentInfoBanners: raw.incident_info_banners?.map((banner) => ({
        id: banner.id,
        title: banner.title,
        message: banner.message,
        backgroundColor: banner.background_color,
        textColor: banner.text_color,
        agentIds: banner.agent_ids,
      })),
      permissions: (raw.permissions ?? []).map((p) => ({
        id: p.id ?? undefined,
        name: p.name ?? undefined,
        displayName: p.display_name ?? undefined,
        agents: (p.agents ?? []).map((a) => ({
          id: a.id,
          name: a.name ?? undefined,
        })),
        ticketForm: p.ticket_form
          ? AgoClient.mapTicketForm(p.ticket_form)
          : undefined,
        homePage: p.home_page ? AgoClient.mapHomePage(p.home_page) : undefined,
        fileAttachmentsEnabled: !!p.file_attachments_enabled,
        voiceEnabled: !!p.voice_enabled,
        speechToTextEnabled: !!p.speech_to_text_enabled,
      })),
      proactive: { enabled: !!raw.proactive?.enabled },
      liveHandoff: { enabled: !!raw.live_handoff?.enabled },
      remoteAssist: { enabled: !!raw.remote_assist?.enabled },
      visitorEmailRequired: !!raw.visitor_email_required,
      visitorEmail: raw.visitor_email || undefined,
    };
  }

  async submitPreChatForm(optionId: string): Promise<{
    assignedPermissionId: string;
    visitorEmailRequired: boolean;
  }> {
    const response = await this.httpClient.post<{
      assigned_permission_id: string;
      visitor_email_required: boolean;
    }>("/api/sdk/v1/pre-chat-form/submit", { option_id: optionId });
    return {
      assignedPermissionId: response.assigned_permission_id,
      visitorEmailRequired: response.visitor_email_required,
    };
  }

  async getUnreadCount(): Promise<{ unreadCount: number; lastUnreadConversationId: string | null }> {
    const unread = await this.httpClient.get<{
      unread_count: number;
      last_unread_conversation_id: string | null;
    }>("/api/sdk/v1/conversations/unread");
    return {
      unreadCount: unread.unread_count,
      lastUnreadConversationId: unread.last_unread_conversation_id,
    };
  }

  /**
   * Give the email of an anonymous visitor (`POST /api/sdk/v1/visitor-email`).
   * Required before their first message when their permission asks for it:
   * sending then fails with code `visitor_email_required`. Resolves to the
   * saved address; an invalid one rejects with a 400 `AgoApiError`.
   */
  async submitVisitorEmail(email: string): Promise<string> {
    const saved = await this.httpClient.post<{ email: string }>(
      "/api/sdk/v1/visitor-email",
      { email },
    );
    return saved.email;
  }

  /**
   * The dashboard's home screen content. A starter card shows its
   * `description` and sends its `initial_message`; one with neither is
   * unusable and is dropped rather than rendered as an empty card.
   */
  private static mapHomePage(raw: RawHomePage): SdkHomePageConfig {
    const starter = raw.widget_starter;
    return {
      title: raw.title ?? undefined,
      subtitle: raw.subtitle ?? undefined,
      welcomeVideoUrl: raw.welcome_video_url ?? undefined,
      welcomeVideoTitle: raw.welcome_video_title ?? undefined,
      welcomeVideoLinkText: raw.welcome_video_link_text ?? undefined,
      starters: (raw.home_starters ?? []).flatMap((s) => {
        const label = s.description || s.title || "";
        const message = s.initial_message || label;
        if (!label || !message) return [];
        return [
          {
            id: s.id,
            label,
            message,
            agentId: s.agent_id ?? undefined,
          },
        ];
      }),
      widgetStarter:
        starter && starter.initial_message
          ? {
              id: starter.id,
              message: starter.initial_message,
              agentId: starter.agent_id ?? undefined,
            }
          : undefined,
    };
  }

  private static mapTicketForm(raw: RawTicketForm): TicketForm {
    return {
      id: raw.id,
      name: raw.name ?? undefined,
      embedDescription: raw.embed_description ?? undefined,
      mode: raw.mode === "embed" ? "embed" : "form",
      showSubject: raw.show_subject ?? true,
      showBody: raw.show_body ?? true,
      showPriority: raw.show_priority ?? true,
      showTypology: raw.show_typology ?? true,
      priorityTypologies: raw.priority_typologies ?? undefined,
      successMessageText: raw.success_message_text ?? undefined,
      successMessageUrlLabel: raw.success_message_url_label ?? undefined,
      fields: (raw.fields ?? []).map((f) => ({
        id: f.id,
        externalId: f.external_id ?? undefined,
        title: f.title ?? undefined,
        prefillAliases: f.prefill_aliases,
        type: f.type ?? undefined,
        required: !!f.required,
        hidden: !!f.hidden,
        active: f.active,
        alwaysVisible: f.always_visible,
        regexpForValidation: f.regexp_for_validation ?? undefined,
        position: f.position ?? 0,
        options: (f.options ?? []).map((o) => ({
          id: o.id,
          name: o.name ?? undefined,
          value: o.value ?? undefined,
          default: !!o.default,
          position: o.position ?? undefined,
          group: o.group ?? undefined,
          noDisplay: o.no_display,
          conditionalFieldId: o.conditional_field_id ?? undefined,
          conditionalFieldValues: o.conditional_field_values ?? undefined,
          message: o.message ?? undefined,
          messageType: o.message_type ?? "info",
        })),
        conditionalFieldId: f.conditional_field_id ?? undefined,
        conditionalTypologies: f.conditional_typologies ?? undefined,
        conditionalFieldValue: f.conditional_field_value ?? undefined,
        conditionalFieldValues: f.conditional_field_values ?? undefined,
      })),
    };
  }

  /**
   * Create a support ticket (`POST /api/sdk/v1/tickets`, multipart). This is
   * what the ticket form in the conversation does before it completes the
   * `form` tool call with {@link submitToolCallForm}.
   */
  async createTicket(input: CreateTicketInput): Promise<CreateTicketResult> {
    const fd = new FormData();
    fd.append("subject", input.subject);
    fd.append("body", input.body);
    if (input.priority) fd.append("priority", input.priority);
    if (input.typology) fd.append("typology", input.typology);
    if (input.conversationId)
      fd.append("conversation_id", input.conversationId);
    if (input.email) fd.append("email", input.email);
    if (input.customFields && input.customFields.length > 0) {
      fd.append("custom_fields", JSON.stringify(input.customFields));
    }
    for (const file of input.files ?? []) appendFile(fd, "files", file);
    if (input.ticketFormId) fd.append("ticket_form_id", input.ticketFormId);
    const response = await this.httpClient.postFormData(
      "/api/sdk/v1/tickets",
      fd,
      { uriFiles: (input.files ?? []).some(isNativeFile) },
    );
    const json = (await response.json()) as { id?: unknown; url?: unknown };
    return {
      id: String(json.id ?? ""),
      url: typeof json.url === "string" && json.url ? json.url : undefined,
    };
  }

  /**
   * Get messages for a conversation
   */
  async getMessages(conversationId: string): Promise<AgoMessage[]> {
    const conversation = await this.getConversation(conversationId);
    return conversation.messages || [];
  }

  /**
   * Resume a turn left paused on client function results by a page reload.
   *
   * A paused turn (pause mode) survives a full reload: the backend keeps the
   * assistant message in `WAITING_CLIENT` with its waiting tool calls. After
   * restoring the conversation (`getConversation`) and re-registering the page's
   * functions, call this: it re-executes each waiting client function through the
   * registry, submits the results, and continues the turn.
   *
   * Opt-in on purpose — re-running functions on reload can be surprising (e.g. a
   * navigation function would navigate again), so the app decides. Returns the
   * resumed turn's final message, or `null` when there was nothing to resume,
   * some waiting function is not registered on this page, or a waiting call is
   * gated by the approval policy (it is held for `approveFunction` /
   * `rejectFunction` and the turn stays paused, exactly as on the live stream).
   */
  async resumePendingClientFunctions(
    conversation: Conversation,
  ): Promise<AgoMessage | null> {
    const paused = [...(conversation.messages ?? [])]
      .reverse()
      .find((m) => m.role === "assistant" && m.status === "WAITING_CLIENT");
    if (!paused) return null;

    const waitingCalls = (paused.toolCalls ?? []).filter(
      (tc) =>
        tc.type === "client_function" &&
        tc.status === "waiting_input" &&
        tc.functionName,
    );

    const registered = new Set(
      this.functionRegistry.getSchemas().map((f) => f.name),
    );
    const missing = waitingCalls.filter(
      (tc) => !registered.has(tc.functionName!),
    );
    if (missing.length > 0) {
      logger.warn(
        "Cannot resume paused turn: function(s) not registered on this page:",
        missing.map((tc) => tc.functionName),
      );
      return null;
    }

    const owner = this.conversation(conversation.id);
    const turnRef = { id: `resume-${paused.id}`, messageId: paused.id };
    let ready = waitingCalls.length === 0;
    for (const call of waitingCalls) {
      const invocation: ClientFunctionInvocation = {
        invocationId: call.id,
        functionName: call.functionName!,
        arguments: call.arguments ?? {},
        conversationId: conversation.id,
        messageId: paused.id,
      };
      // Same rule as the live stream: a conversation that is not on screen
      // must not act on the page.
      if (!this.mayRunFunctionsFor(owner)) {
        ready = (await this.refuseClientFunction(invocation, owner, false)) || ready;
        continue;
      }
      owner._functionInvoked(turnRef, invocation);
      // Apply the same approval gate as the live stream (see onClientFunction):
      // a gated call must not run unattended on reload. Hold it for
      // approveFunction / rejectFunction and keep the turn paused.
      if (this.requiresApproval(invocation)) {
        this.pendingApprovals.set(call.id, { invocation });
        // The backend already persisted this turn as WAITING_CLIENT (that's why
        // it restored paused), so record the "waiting confirmed" resume signal
        // now. Without it, a later approveFunction/rejectFunction would submit
        // the result (resultsReady) but never fire the auto-resume, stranding the
        // turn forever — the live path gets this signal from the stream close.
        this.markResumeSignal(paused.id, conversation.id, "waitingConfirmed");
        owner._functionStatus(invocation, "awaiting_approval");
        this.emitFor(owner, "function:awaiting-approval", invocation);
        ready = false;
        continue;
      }
      // Same events as the live stream, so a UI showing what the agent is
      // doing keeps working for calls that run after a reload instead of
      // silently sitting on a spinner.
      this.emitFor(owner, "function:invoke", invocation);
      let result: unknown;
      let error: string | undefined;
      try {
        result = await this.executeTurnFunction(invocation);
      } catch (err) {
        error = err instanceof Error ? err.message : "Unknown error";
        logger.error("Client function execution failed:", err);
      }
      owner._functionStatus(invocation, error ? "error" : "done", error);
      this.emitFor(owner, "function:result", {
        invocationId: call.id,
        result,
        error,
        ...AgoClient.callIds(invocation),
      });
      const submitResult = await this.submitToolCallForm(call.id, {
        result,
        error,
        _type: "client_function_result",
      });
      ready = submitResult?.resume?.ready ?? ready;
    }

    if (!ready) return null;
    // A re-run navigation that loads another page leaves now, and that page
    // resumes the turn (re-running it again there would loop).
    const intent = this.takeNavigationIntent(paused.id);
    if (intent) {
      this.leaveForNavigation(intent, {
        conversationId: conversation.id,
        messageId: paused.id,
      });
      return null;
    }
    return this.continueTurn(paused.id, conversation.id);
  }

  /**
   * Run a client function the agent called in a turn. A full page load it
   * asks for is tied to that turn, to happen at the turn's pause point.
   */
  private async executeTurnFunction(
    invocation: ClientFunctionInvocation,
  ): Promise<unknown> {
    const inTurn = !!invocation.conversationId;
    if (inTurn) this.turnFunctionDepth += 1;
    try {
      return await this.functionRegistry.execute(
        invocation.functionName,
        invocation.arguments ?? {},
      );
    } finally {
      if (inTurn) this.turnFunctionDepth -= 1;
      const intent = this.navigationIntent;
      if (inTurn && intent && !intent.bound) {
        intent.bound = true;
        intent.conversationId = invocation.conversationId;
        intent.messageId = invocation.messageId;
        intent.pauseMode = !!invocation.invocationId;
      }
    }
  }

  /** The bound navigation of `messageId`'s turn, removed from the client. */
  private takeNavigationIntent(messageId: string | null): NavigationIntent | null {
    const intent = this.navigationIntent;
    if (!intent?.bound) return null;
    if (intent.messageId && messageId && intent.messageId !== messageId) return null;
    this.navigationIntent = null;
    return intent;
  }

  /**
   * Called by a `fullPageLoad` navigation function. Inside a turn, only note
   * the target (the page must not unload mid-turn) and start loading it in the
   * background; outside one (a WebMCP call, a nudge action), go now.
   */
  private requestDocumentNavigation(
    path: string,
    go: (path: string) => void,
    opts?: AgoNavigationOptions,
  ): void {
    if (this.turnFunctionDepth === 0) {
      markAgentNavigation();
      go(path);
      return;
    }
    this.navigationIntent = { url: path, go, bound: false };
    if (opts?.prerender) {
      const target = resolveSameOrigin(path);
      if (target) {
        speculateNavigation(
          target.href,
          opts.prerender === "prefetch" ? "prefetch" : "prerender",
        );
      }
    }
  }

  /**
   * Leave for the agent's target. With a paused turn, first leave the next
   * page a note (per tab) so it resumes the turn: the results are already
   * submitted, nothing is re-run there.
   */
  private leaveForNavigation(
    intent: NavigationIntent,
    paused: { conversationId: string; messageId: string } | null,
  ): void {
    const target = resolveSameOrigin(intent.url);
    if (paused && target) {
      writeNavigationHandoff({
        conversationId: paused.conversationId,
        messageId: paused.messageId,
        url: `${target.pathname}${target.search}`,
        at: Date.now(),
      });
    }
    this.eventEmitter.emit("navigation:leaving", {
      url: intent.url,
      conversationId: paused?.conversationId ?? intent.conversationId ?? null,
      messageId: paused?.messageId ?? intent.messageId ?? null,
    });
    markAgentNavigation();
    intent.go(intent.url);
  }

  /**
   * Resume the turn the previous page paused to open this one (full page
   * loads, see `registerNavigationFunction`). Runs on its own once a
   * `fullPageLoad` navigation function is registered; call it yourself only in
   * a custom setup. Waits for a prerendered page to be shown, for the page to
   * finish loading, and for the resume gate. Returns the resumed turn's final
   * message, or `null` when this page was not opened by the agent.
   *
   * Only this tab's own note counts, it is used once, and it must name this URL
   * and be under a minute old. A call held for approval was never navigated
   * away from (the page waits for the decision), so there is nothing to hold here.
   */
  async resumeAfterNavigation(): Promise<AgoMessage | null> {
    if (typeof window === "undefined" || !window.location) return null;
    // A prerendered page reads its storage only once shown: before that it
    // sees a copy taken when the prerender started, before the note existed.
    await whenActivated();
    const handoff = takeNavigationHandoff(
      `${window.location.pathname}${window.location.search}`,
    );
    if (!handoff) return null;
    markAgentArrival();
    // Let the page register its functions and page state first.
    await pageSettled();
    this._followUser(handoff.conversationId);
    this.eventEmitter.emit("navigation:arrived", {
      conversationId: handoff.conversationId,
      messageId: handoff.messageId,
    });
    try {
      if (this.resumeGate) {
        await this.resumeGate({
          conversationId: handoff.conversationId,
          messageId: handoff.messageId,
        });
      }
    } catch (gateError) {
      logger.warn("Resume gate threw; resuming anyway:", gateError);
    }
    try {
      return await this.continueTurn(handoff.messageId, handoff.conversationId);
    } catch (error) {
      // 409: the turn moved on meanwhile (another tab, a new message).
      logger.warn("Resuming the turn after navigation failed:", error);
      return null;
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // Tool Calls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Submit form data for a tool call. The response's `resume` field (pause mode
   * only) tells whether the paused turn is ready to be resumed.
   */
  async submitToolCallForm(
    toolCallId: string,
    formData: Record<string, unknown>,
  ): Promise<SubmitToolCallResult> {
    return this.httpClient.post<SubmitToolCallResult>(
      `/api/sdk/v1/tool-calls/${toolCallId}/submit`,
      { formData },
    );
  }

  /**
   * Confirm a tool call
   */
  async confirmToolCall(toolCallId: string): Promise<void> {
    await this.httpClient.post(`/api/sdk/v1/tool-calls/${encodeURIComponent(toolCallId)}/confirm`);
  }

  /**
   * Reject a tool call
   */
  async rejectToolCall(toolCallId: string): Promise<void> {
    await this.httpClient.post(`/api/sdk/v1/tool-calls/${encodeURIComponent(toolCallId)}/reject`);
  }

  // ─────────────────────────────────────────────────────────────────
  // Forms
  // ─────────────────────────────────────────────────────────────────

  /**
   * Fetch a backend-stored form collector definition by name (the single source
   * of truth for the form's description, schema, and submit target). Used by
   * `loadFormCollector` / the name-only form of `useFormCollector` so the schema
   * lives in the backend instead of being hardcoded in client code.
   */
  async getFormCollector(name: string): Promise<FormCollectorDefinition> {
    const response = await this.httpClient.get<{
      name: string;
      description: string;
      schema: FormCollectorSchema;
      submit?: SubmitConfig | null;
    }>(`/api/sdk/v1/forms/${encodeURIComponent(name)}`);

    return {
      name: response.name,
      description: response.description,
      schema: response.schema,
      // Backend stores null for "collect only"; the SDK uses `undefined`/`false`.
      submit: response.submit ?? undefined,
    };
  }

  /**
   * Relay a completed form collector's values to a server-configured destination.
   *
   * Used by `createFormCollector` / `useFormCollector` in `{ via: "backend" }` mode:
   * the browser never holds the destination name, URL, or its secret — the backend
   * resolves the destination from the named form's stored definition and forwards
   * the values from the server.
   */
  async submitFormCollector(
    name: string,
    values: Record<string, unknown>,
    conversationId?: string,
  ): Promise<unknown> {
    return this.httpClient.post("/api/sdk/v1/forms/submit", {
      name,
      values,
      conversation_id: conversationId,
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // Feedback
  // ─────────────────────────────────────────────────────────────────

  /**
   * Report an answer: thumbs up/down, optionally with what went wrong.
   *
   * ```ts
   * await client.submitFeedback(message.id, "negative", {
   *   reasons: ["inaccurate"],
   *   comment: "The price it quoted is from last year.",
   * });
   * ```
   *
   * A bare rating is a reaction (the thumbs counted in the dashboard). Adding a
   * reason or a comment also files it in the feedback list, the analytics and
   * the CSV export, so someone can act on it.
   */
  async submitFeedback(
    messageId: string,
    rating: FeedbackRating,
    details?: FeedbackDetails,
  ): Promise<void> {
    const comment = details?.comment?.trim();
    // De-duplicated because the backend bounds the list before it looks at what
    // is in it: more entries than there are reasons is a 422, so a caller that
    // sent the same reason twice would have its report refused rather than
    // recorded.
    const reasons = details?.reasons?.length
      ? [...new Set(details.reasons)]
      : [];

    await this.httpClient.post(`/api/sdk/v1/messages/${messageId}/feedback`, {
      rating,
      ...(reasons.length ? { reasons } : {}),
      ...(comment ? { comment } : {}),
    });
  }

  /**
   * Report a whole conversation ("this chat is not working").
   *
   * ```ts
   * await client.submitConversationFeedback(conversationId, "negative", {
   *   reasons: ["information_not_found"],
   *   comment: "It never answered my question.",
   * });
   * ```
   *
   * Feedback is stored per message, so this attaches the report to the last
   * answer of the conversation, which is the one the user is reacting to.
   * Returns the message id it landed on.
   *
   * Pass `lastMessageId` when you already have it (the widget does) to skip the
   * lookup round-trip.
   */
  async submitConversationFeedback(
    conversationId: string,
    rating: FeedbackRating,
    details?: FeedbackDetails & { lastMessageId?: string },
  ): Promise<string> {
    let messageId = details?.lastMessageId;

    if (!messageId) {
      const conversation = await this.getConversation(conversationId);
      // The last answer the user has actually read: an in-flight turn is not
      // something they can judge yet, and an empty bubble carries no answer to
      // report. Both are what the widget's own thumbs wait for.
      const lastAnswer = [...(conversation.messages ?? [])]
        .reverse()
        .find(
          (message) =>
            message.role === "assistant" &&
            !message.hidden &&
            !!message.content &&
            message.status !== "IN_PROGRESS" &&
            message.status !== "WAITING_CLIENT",
        );

      if (!lastAnswer) {
        throw new AgoError(
          `Conversation ${conversationId} has no finished answer to report feedback on. ` +
            "Wait for the turn to complete, or pass `lastMessageId`.",
          "feedback_no_message",
        );
      }
      messageId = lastAnswer.id;
    }

    await this.submitFeedback(messageId, rating, details);
    return messageId;
  }

  // ─────────────────────────────────────────────────────────────────
  // Client-side Functions
  // ─────────────────────────────────────────────────────────────────

  /**
   * Register a client-side function that AGO can call.
   * Accepts either a definition object or (name, handler, schema) args.
   *
   * ```ts
   * // Single-object (preferred)
   * client.registerFunction({
   *   name: "lookupOrder",
   *   description: "Look up an order",
   *   parameters: { type: "object", properties: { id: { type: "string" } } },
   *   handler: async (args) => fetchOrder(args.id),
   * });
   *
   * // Classic 3-arg form
   * client.registerFunction("lookupOrder", handler, schema);
   * ```
   */
  registerFunction(definition: ClientFunctionDefinition): void;
  registerFunction(
    name: string,
    handler: ClientFunctionHandler,
    schema: ClientFunctionRegisterOptions,
  ): void;
  registerFunction(
    nameOrDef: string | ClientFunctionDefinition,
    handler?: ClientFunctionHandler,
    schema?: ClientFunctionRegisterOptions,
  ): void {
    if (typeof nameOrDef === "object") {
      this.functionRegistry.register(nameOrDef);
    } else {
      this.functionRegistry.register(nameOrDef, handler!, schema!);
    }
  }

  /**
   * Short alias for `registerFunction`. Also accepts an array of definitions.
   *
   * ```ts
   * client.register(lookupOrder);
   * client.register([lookupOrder, cancelOrder]);
   * ```
   */
  register(
    definition: ClientFunctionDefinition | ClientFunctionDefinition[],
  ): void {
    if (Array.isArray(definition)) {
      for (const def of definition) {
        this.functionRegistry.register(def);
      }
    } else {
      this.functionRegistry.register(definition);
    }
  }

  /**
   * Unregister a client-side function
   */
  unregisterFunction(name: string): boolean {
    return this.functionRegistry.unregister(name);
  }

  /**
   * Get all registered function schemas
   */
  getRegisteredFunctions(): ClientFunctionSchema[] {
    return this.functionRegistry.getSchemas();
  }

  /** The callback form of `functions:changed`. Returns an unsubscribe. */
  onFunctionsChanged(listener: () => void): () => void {
    return this.functionRegistry.onChange(listener);
  }

  /**
   * @internal Every registration with the SDK-side settings
   * {@link getRegisteredFunctions} drops (`requiresApproval`, WebMCP metadata).
   */
  getFunctionRegistrations(): Array<RegisteredFunction & { name: string }> {
    return this.functionRegistry.getAll();
  }

  /**
   * Execute a registered client function locally, through the same
   * FunctionRegistry path (result-size guard, error wrapping) as agent-invoked
   * calls. Used by proactive nudge actions, where the user's explicit click on
   * the action button constitutes the approval — nothing is submitted to the
   * backend (there is no tool call to answer).
   */
  async executeClientFunction(
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    return this.functionRegistry.execute(name, args);
  }

  /**
   * Register a navigation function that lets AGO navigate users to different pages.
   *
   * Also registers a dynamic context entry (`current-page`) that reports the page
   * the user is currently on, by route name, on every message. This is what lets
   * the agent know *where* it is after it navigates (e.g. so auto-continuation
   * can apply page state on the destination), not just how to navigate away.
   *
   * Routes may contain `:param` placeholders (`/users/:id`). Each distinct
   * placeholder becomes a top-level string argument of `navigateToPage`
   * (`{ page: "userDetail", id: "42" }`), so one route covers every detail
   * page of an entity. Flat arguments only: nested object parameters are not
   * reliably rendered to the model, so placeholders must not be named `page`.
   *
   * For a large table, `{ catalogue: "onDemand" }` moves the route descriptions
   * into a read-only `listPages` companion, leaving only the page names in the
   * per-message schema. Routes may carry a `section` to group that companion.
   *
   * @param navigate - A callback that performs the navigation (e.g. react-router's navigate).
   *   Pass `null` on a site where every link loads a new page: the SDK then
   *   loads the page itself, at the turn's pause point, and resumes the turn on
   *   the next page (see `fullPageLoad`).
   * @param routes - Map of route names to paths, with descriptions for the LLM
   * @param opts - Where the catalogue lives; `"inline"` by default
   */
  registerNavigationFunction(
    navigate: ((path: string) => void) | null | undefined,
    routes: NavRoute[],
    opts?: AgoNavigationOptions,
  ): void {
    const fullPageLoad = opts?.fullPageLoad ?? !navigate;
    const go =
      navigate ??
      ((path: string) => {
        if (typeof window !== "undefined") window.location.assign(path);
      });
    this.registerFunction(
      fullPageLoad
        ? createNavigationFunction(
            (path) => this.requestDocumentNavigation(path, go, opts),
            routes,
            { ...opts, fullPageLoad: true },
          )
        : createNavigationFunction(go, routes, opts),
    );
    if (fullPageLoad) {
      if (opts?.viewTransition) enableAgentViewTransitions();
      // This page may be the one the agent just opened: pick the turn up.
      if (!this.navigationResumeChecked) {
        this.navigationResumeChecked = true;
        void this.resumeAfterNavigation();
      }
    }
    this.navigationRoutes = routes;

    // Flipping back to "inline" must drop the companion, or it keeps answering
    // for the old route table.
    if (opts?.catalogue === "onDemand") {
      this.registerFunction(createListPagesFunction(routes));
      this.listPagesRegistered = true;
    } else if (this.listPagesRegistered) {
      this.unregisterFunction(LIST_PAGES_FUNCTION);
      this.listPagesRegistered = false;
    }

    // Report the current page (by route name) as dynamic context, re-evaluated
    // on every message. Without this the agent knows how to navigate but never
    // which page the user is actually on.
    const getCurrentPath = opts?.getCurrentPath;
    this.addDynamicContext("current-page", () => {
      let data: Record<string, unknown>;
      let pathname: string | null | undefined;
      if (getCurrentPath) {
        pathname = getCurrentPath();
        if (!pathname) return null;
        data = { path: pathname };
      } else {
        if (typeof window === "undefined" || !window.location) return null;
        pathname = window.location.pathname;
        data = { url: window.location.href };
      }

      const match = matchRoute(pathname, routes);
      if (match) data.page = match.name;

      return {
        name: "Current page",
        description: "The page the user is currently viewing.",
        data,
      };
    });
  }

  /**
   * Unregister the navigation function and its `current-page` context provider.
   */
  unregisterNavigationFunction(): void {
    this.unregisterFunction(NAVIGATE_FUNCTION);
    this.navigationRoutes = null;
    if (this.listPagesRegistered) {
      this.unregisterFunction(LIST_PAGES_FUNCTION);
      this.listPagesRegistered = false;
    }
    this.removeDynamicContext("current-page");
  }

  /**
   * Register a "page state" function that lets AGO change the current page's
   * state (filters, sort, view mode, selection…) and reads the current state
   * back as dynamic context. This is the state-mutation mirror of
   * {@link registerNavigationFunction}.
   *
   * It does two things:
   * - Synthesizes ONE client function (default name `setPageState`) whose
   *   properties are the controls — all optional, so the agent sets only the
   *   ones the user asked for.
   * - Registers a dynamic context provider (keyed `page-state:<fnName>`) that
   *   reports each control's current `get()` value on every message.
   *
   * ```ts
   * client.registerPageStateFunction([
   *   {
   *     name: "statusFilter",
   *     description: "Filter the list by review status",
   *     schema: { type: "string", enum: ["all", "pending", "approved"] },
   *     get: () => filters.status,
   *     set: (v) => setFilters({ ...filters, status: v }),
   *   },
   * ]);
   * ```
   *
   * Pass `opts.data` and the agent also gets back **what the page now shows**,
   * as the result of its own call, instead of having to wait for the next
   * message's context. That also registers a read-only `readPageData`
   * companion. See {@link AgoPageDataSource}.
   */
  registerPageStateFunction(
    controls: AgoStateControl[],
    opts?: AgoPageStateOptions,
  ): void {
    const fnName = opts?.functionName ?? "setPageState";
    const dataSource = opts?.data;

    this.registerFunction(
      createPageStateFunction(controls, {
        name: fnName,
        requiresApproval: opts?.requiresApproval,
        remote: opts?.remote,
        getResultBudget: () =>
          dataSource
            ? this.pageDataBudget(dataSource)
            : this.functionRegistry.getDefaultMaxResultBytes(),
        data: dataSource
          ? {
              description: dataSource.description,
              maxResultBytes: dataSource.maxResultBytes,
              read: async (envelope) =>
                truncatePageData(
                  fnName,
                  await this.readPageData(fnName, dataSource, opts),
                  this.pageDataBudget(dataSource) -
                    this.envelopeBytes(envelope),
                ),
            }
          : undefined,
      }),
    );

    const companion = readDataFunctionName(fnName);
    if (dataSource) {
      this.warnIfPlaceholderMode(fnName);
      this.registerFunction(
        companion,
        async () => ({
          data: truncatePageData(
            fnName,
            await this.readPageData(fnName, dataSource, opts),
            this.pageDataBudget(dataSource) - this.envelopeBytes({}),
          ),
        }),
        {
          description: `Read what the current page is displaying, without changing anything: ${dataSource.description}`,
          parameters: { type: "object", properties: {} },
          maxResultBytes: dataSource.maxResultBytes,
          remote: opts?.remote,
        },
      );
      this.pageDataCompanions.add(companion);
    } else if (this.pageDataCompanions.delete(companion)) {
      // Re-registering the same page-state function without a data source:
      // drop the companion this SDK created earlier, or it keeps answering
      // with the previous page's rows.
      this.unregisterFunction(companion);
    }

    // Surface the current value of every control that can be read, so the agent
    // knows what to change. Re-evaluated on every message (like navigation is
    // static, this mirror is live).
    this.addDynamicContext(`page-state:${fnName}`, () => {
      const readable = controls.filter((c) => typeof c.get === "function");
      if (readable.length === 0) return null;
      const data: Record<string, unknown> = {};
      for (const control of readable) {
        data[control.name] = control.get!();
      }
      return {
        name: "Page state",
        description: "Current, editable state of the page the user is viewing.",
        data,
      };
    });
  }

  /**
   * Unregister a page state function, its `readPageData` companion, and its
   * dynamic context provider. Mirror of unregistering `navigateToPage`.
   */
  unregisterPageStateFunction(functionName?: string): void {
    const fnName = functionName ?? "setPageState";
    this.unregisterFunction(fnName);
    // Only remove the companion if this SDK created it. `readPageData` is a
    // name a host app could plausibly use for its own function, and unmounting
    // a page-state hook must not delete it.
    const companion = readDataFunctionName(fnName);
    if (this.pageDataCompanions.delete(companion)) {
      this.unregisterFunction(companion);
    }
    this.removeDynamicContext(`page-state:${fnName}`);
  }

  /**
   * Size ceiling for a page snapshot, before the envelope is accounted for.
   * Read at call time, not at registration, so `updateConfig` moves it.
   */
  private pageDataBudget(source: AgoPageDataSource): number {
    return (
      source.maxResultBytes ?? this.functionRegistry.getDefaultMaxResultBytes()
    );
  }

  /** Bytes the non-`data` part of the result costs, `data` included as `null`. */
  private envelopeBytes(rest: Partial<AgoPageStateEnvelope>): number {
    return byteLength(JSON.stringify({ ...rest, data: null })) - 4; // "null"
  }

  /**
   * Wait for the page to stop reloading, then read the snapshot. `get` and
   * `isLoading` are re-read from `source` on every tick so a re-render that
   * swaps the closures (without re-registering) is picked up mid-wait.
   */
  private readPageData(
    fnName: string,
    source: AgoPageDataSource,
    opts?: AgoPageStateOptions,
  ): Promise<unknown> {
    return readWhenSettled(
      () => source,
      opts?.settleTimeoutMs ?? DEFAULT_SETTLE_TIMEOUT_MS,
    ).catch((error) => {
      logger.warn(`Reading page data for "${fnName}" failed:`, error);
      // Returning undefined would drop the `data` key entirely on the way to
      // JSON, and the agent would read that as "no results" rather than "the
      // read failed". Say so explicitly instead.
      return {
        error: "page_data_unavailable",
        message: error instanceof Error ? error.message : String(error),
      };
    });
  }

  /**
   * The snapshot only reaches the agent inside the same turn in pause mode,
   * where the SDK submits the tool result and resumes. In placeholder mode the
   * turn is already over, so a `data` source looks broken from the outside:
   * say so once rather than let the integrator hunt for an SDK bug.
   */
  private warnIfPlaceholderMode(fnName: string): void {
    if (this.warnedPageDataPlaceholder) return;
    if (this.config.clientFunctionsMode !== "placeholder") return;
    this.warnedPageDataPlaceholder = true;
    logger.warn(
      `"${fnName}" declares a data source, but clientFunctionsMode is ` +
        `"placeholder": the agent will not see that data during the turn it ` +
        `calls the function. Switch to "pause" (the default) for the data to ` +
        "come back as the result of its own call.",
    );
  }

  // ─────────────────────────────────────────────────────────────────
  // Client Context
  // ─────────────────────────────────────────────────────────────────

  /**
   * Register or update a piece of client-side context.
   * This context is sent with every message so the AI understands the user's situation.
   *
   * ```ts
   * client.setContext("order-page", {
   *   name: "Order detail",
   *   description: "User is viewing order #123",
   *   data: { orderId: "123", status: "shipped" },
   * });
   * ```
   */
  setContext(key: string, entry: ContextEntry): void {
    this.contextRegistry.set(key, entry);
    this.notifyContextChanged();
  }

  /**
   * Remove a previously registered context entry.
   */
  removeContext(key: string): boolean {
    const removed = this.contextRegistry.remove(key);
    if (removed) this.notifyContextChanged();
    return removed;
  }

  /**
   * Register a dynamic context provider. The callback is invoked every time
   * a message is sent, so the AI always gets the freshest data.
   *
   * Use this for context that lives outside React state — global stores,
   * refs, or computed values.
   *
   * ```ts
   * client.addDynamicContext("cart", () => ({
   *   name: "Checkout",
   *   data: { itemCount: cart.items.length, total: cart.total },
   * }));
   * ```
   */
  addDynamicContext(key: string, provider: DynamicContextProvider): void {
    this.contextRegistry.addDynamicProvider(key, provider);
    this.notifyContextChanged();
  }

  /**
   * Remove a dynamic context provider.
   */
  removeDynamicContext(key: string): boolean {
    const removed = this.contextRegistry.removeDynamicProvider(key);
    if (removed) this.notifyContextChanged();
    return removed;
  }

  /**
   * Broadcast that the client-side context changed by emitting `context:changed`
   * with the fresh snapshot. The context-mutating methods call this automatically;
   * stateful helpers whose context lives in a store (e.g. `createFormCollector`)
   * call it when their store updates so observers like the dev panel stay live.
   */
  notifyContextChanged(): void {
    this.eventEmitter.emit(
      "context:changed",
      this.contextRegistry.getSnapshot(),
    );
  }

  /**
   * @internal Surface a form collector's submit lifecycle on the client event bus.
   * Used by {@link createFormCollector} so consumers can listen via
   * `client.on("form:submitting" | "form:submitted" | "form:error", ...)` without exposing a generic
   * `emit`.
   */
  emitFormEvent<K extends "form:submitting" | "form:submitted" | "form:error">(
    event: K,
    data: AgoClientEvents[K],
  ): void {
    this.eventEmitter.emit(event, data);
  }

  /**
   * @internal Surface a proactive nudge event on the client event bus. Used by
   * the proactive engine (see {@link createAgoProactive}) so consumers can
   * listen via `client.on("nudge:ready" | "nudge:shown" | ...)` without
   * exposing a generic `emit`.
   */
  emitProactiveEvent<
    K extends
      | "nudge:ready"
      | "nudge:shown"
      | "nudge:dismissed"
      | "nudge:accepted",
  >(event: K, data: AgoClientEvents[K]): void {
    this.eventEmitter.emit(event, data);
  }

  /**
   * @internal Transport shared with SDK-internal attachments (proactive
   * engine, event tracker) so their calls carry the same auth headers as
   * every other SDK request.
   */
  getHttp(): HttpClient {
    return this.httpClient;
  }

  /** @internal The agent (id or slug) the client is configured to talk to. */
  getConfiguredAgent(): string | undefined {
    return this.config.agent || this.config.defaultAgentId;
  }

  /**
   * How the SDK identifies the visitor: the configured `userEmail`, and
   * whether a `userJwt` is set. The ticket form asks for an email when it has
   * neither.
   */
  getUserIdentity(): { email?: string; hasJwt: boolean } {
    return {
      email: this.config.userEmail || undefined,
      hasJwt: !!this.config.userJwt,
    };
  }

  /**
   * Enable automatic capture of the current browser page (URL + title).
   * Injected as a dynamic context entry named `browser-page`.
   */
  enableAutoPageContext(): void {
    this.addDynamicContext("browser-page", () => {
      const url =
        typeof window !== "undefined" ? window.location.href : undefined;
      const title =
        typeof document !== "undefined" ? document.title : undefined;
      if (!url && !title) return null;
      return {
        name: "Browser page",
        description: "Current page the user is viewing",
        data: { url, title },
      };
    });
  }

  /**
   * Get the current context snapshot.
   */
  getContextSnapshot(): ContextSnapshot | null {
    return this.contextRegistry.getSnapshot();
  }

  // Snapshot for an outgoing message: advances the page-state baseline and
  // appends a `state:delta` entry describing what changed since the last send.
  private buildSendContext(): ContextSnapshot | null {
    const snapshot = this.contextRegistry.getSnapshot();
    const entries = snapshot?.entries ?? {};
    const { changes, baseline } = computePageStateDelta(
      this.lastSentPageState,
      entries,
    );
    this.lastSentPageState = baseline;
    if (changes.length === 0) return snapshot;
    return {
      entries: {
        ...entries,
        [STATE_DELTA_CONTEXT_KEY]: {
          name: "State changes",
          description:
            "Fields in the page state that changed since your last message, " +
            "as field: <old> -> <new>.",
          data: { changes },
        },
      },
    };
  }

  // ─────────────────────────────────────────────────────────────────
  // Activity ledger
  // ─────────────────────────────────────────────────────────────────

  /**
   * Record something the user just did so the agent is aware of it on the next
   * message. `actor` defaults to `"user"`. Keep `summary` short and high-signal
   * (no raw payloads, secrets, or PII).
   */
  recordActivity(entry: ActivityInput): void {
    this.addActivity(entry);
  }

  /** Recent user + agent actions, oldest first (a copy). */
  getRecentActivity(): ActivityEntry[] {
    return this.activityLedger.getRecent();
  }

  clearActivity(): void {
    this.activityLedger.clear();
  }

  private addActivity(entry: ActivityInput): void {
    const recorded = this.activityLedger.add(entry);
    this.eventEmitter.emit("activity:recorded", recorded);
  }

  private recordAgentAction(data: ClientFunctionInvocation): void {
    const fn = data.functionName;
    const args = data.arguments;
    let name: string;
    let summary: string;
    if (fn === "navigateToPage") {
      const page = args?.page;
      name = "agent.navigate";
      summary = page
        ? `Agent navigated to "${String(page)}"`
        : "Agent navigated";
    } else if (fn === "setPageState") {
      name = "agent.page_state";
      summary = "Agent changed the page state";
    } else {
      name = `agent.${fn}`;
      summary = `Agent ran "${fn}"`;
    }
    this.addActivity({
      actor: "agent",
      name,
      summary,
      ...(args && Object.keys(args).length > 0
        ? { data: { arguments: args } }
        : {}),
    });
  }

  // Re-registered from reviveAfterDestroy (destroy clears the context registry,
  // but the ledger itself survives on the instance).
  private registerActivityContext(): void {
    this.contextRegistry.addDynamicProvider(ACTIVITY_CONTEXT_KEY, () => {
      const events = this.activityLedger.getRecent();
      if (events.length === 0) return null;
      return {
        name: "Recent activity",
        description:
          "Recent actions by the user, the agent and a human support agent " +
          "(actor \"support\") in the app, oldest first. " +
          "Use this to understand what just happened before this message. " +
          "Use current-page for the user’s current location.",
        data: { events },
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // Error watcher
  // ─────────────────────────────────────────────────────────────────

  /**
   * Start capturing the page's JavaScript errors (uncaught exceptions,
   * unhandled rejections, `console.error` calls, {@link reportError}) and send
   * the recent ones as the `errors:recent` context entry on every message.
   * Same as setting `errorWatcher` in the config. Calling it again replaces
   * the watcher (and its options); the captured errors are not kept.
   */
  enableErrorWatcher(options?: ErrorWatcherOptions): void {
    this.disableErrorWatcher();
    const watcher = new ErrorWatcher(options);
    this.errorWatcher = watcher;
    watcher.start();
    watcher.subscribe((error) => {
      this.eventEmitter.emit("error:captured", error);
      this.notifyContextChanged();
    });
    this.contextRegistry.addDynamicProvider(ERRORS_CONTEXT_KEY, () => {
      const errors = watcher.getErrors();
      if (errors.length === 0) return null;
      const now = Date.now();
      return {
        name: "Recent JavaScript errors",
        description:
          "JavaScript errors captured on the page in the last minutes, oldest " +
          "first, with how long ago each last fired (ageMs) and how many times " +
          "(count). Use them to diagnose when the user reports something broken " +
          "or unresponsive; do not bring them up otherwise.",
        data: {
          errors: errors.map(({ firstAt, lastAt, ...rest }) => ({
            ...rest,
            ageMs: Math.max(0, now - lastAt),
            ...(firstAt !== lastAt
              ? { firstSeenAgoMs: Math.max(0, now - firstAt) }
              : {}),
          })),
        },
      };
    });
  }

  /** Stop capturing errors and drop the `errors:recent` context entry. */
  disableErrorWatcher(): void {
    if (!this.errorWatcher) return;
    this.errorWatcher.destroy();
    this.errorWatcher = null;
    this.contextRegistry.removeDynamicProvider(ERRORS_CONTEXT_KEY);
  }

  /**
   * Record an error the app caught itself (React error boundary, Vue
   * `errorHandler`, Angular `ErrorHandler`, a try/catch) so the agent sees it
   * like an uncaught one. No-op unless the error watcher is enabled. `context`
   * is size-clamped before it is stored; keep it small and free of secrets.
   */
  reportError(error: unknown, context?: Record<string, unknown>): void {
    if (!this.errorWatcher) {
      logger.warn(
        "reportError() ignored: enable the error watcher first (errorWatcher: true).",
      );
      return;
    }
    this.errorWatcher.report(error, context);
  }

  /** Errors the watcher currently holds, oldest first (a copy). Empty when disabled. */
  getRecentErrors(): CapturedError[] {
    return this.errorWatcher?.getErrors() ?? [];
  }

  clearErrors(): void {
    this.errorWatcher?.clear();
  }

  // ─────────────────────────────────────────────────────────────────
  // Events
  // ─────────────────────────────────────────────────────────────────

  /**
   * Subscribe to an event
   */
  on<K extends AgoEventName>(event: K, handler: AgoEventHandler<K>): void {
    this.eventEmitter.on(event, handler);
  }

  /**
   * Unsubscribe from an event
   */
  off<K extends AgoEventName>(event: K, handler: AgoEventHandler<K>): void {
    this.eventEmitter.off(event, handler);
  }

  /**
   * Subscribe to an event once — auto-unsubscribes after the first call.
   */
  once<K extends AgoEventName>(event: K, handler: AgoEventHandler<K>): void {
    this.eventEmitter.once(event, handler);
  }

  /**
   * Returns a Promise that resolves the next time `event` fires.
   *
   * ```ts
   * const msg = await client.waitFor("message:complete", { timeout: 10000 });
   * ```
   */
  waitFor<K extends AgoEventName>(
    event: K,
    options?: { timeout?: number },
  ): Promise<AgoClientEvents[K]> {
    return this.eventEmitter.waitFor(event, options);
  }

  // ─────────────────────────────────────────────────────────────────
  // Configuration
  // ─────────────────────────────────────────────────────────────────

  /**
   * Update client configuration
   *
   * Validates the MERGED config before committing: omitting a key (or passing
   * it as `undefined`, common with spread-built partials) keeps the current
   * value; an explicit empty/non-string `baseUrl` throws `config_missing_base_url`
   * and leaves the client unchanged (no half-updated state).
   */
  updateConfig(config: Partial<AgoConfig>): void {
    // Normalize explicit `undefined` to "absent" (standard optional-property
    // semantics) so it cannot clobber the stored value through the spread.
    const cleaned: Partial<AgoConfig> = {};
    for (const [key, value] of Object.entries(config)) {
      if (value !== undefined) {
        (cleaned as Record<string, unknown>)[key] = value;
      }
    }

    const merged = { ...this.config, ...cleaned };
    validateConfig(merged, "AgoClient.updateConfig");

    const language = normalizeLanguage(merged.language);
    const languageChanged = language !== normalizeLanguage(this.config.language);
    this.config = merged;
    this.httpClient.updateConfig(cleaned);
    if (languageChanged) {
      this.eventEmitter.emit("config:changed", { language });
    }

    if (cleaned.debug !== undefined) {
      if (cleaned.debug) {
        logger.enable();
      } else {
        logger.disable();
      }
    }

    if (cleaned.maxFunctionResultBytes !== undefined) {
      this.functionRegistry.setDefaultMaxResultBytes(
        cleaned.maxFunctionResultBytes,
      );
    }

    if (cleaned.remoteAssist !== undefined) {
      this.remoteAssist.configure(cleaned.remoteAssist);
    }

    if (cleaned.errorWatcher !== undefined) {
      if (cleaned.errorWatcher) {
        this.enableErrorWatcher(
          cleaned.errorWatcher === true ? undefined : cleaned.errorWatcher,
        );
      } else {
        this.disableErrorWatcher();
      }
    }
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    this.portal.disconnectVoice();
    this.proactive?.destroy();
    this.proactive = null;
    this.errorWatcher?.destroy();
    this.errorWatcher = null;
    this.detachWebMCP?.();
    this.detachWebMCP = null;
    // Close any stream still open, so a destroyed client stops reading (and its
    // in-flight sendMessage resolves) instead of streaming into nothing.
    for (const turn of this.turns.values()) turn.stream?.controller.abort();
    this.turns.clear();
    for (const conversation of this.conversationObjects.values()) {
      conversation._dispose();
    }
    this.conversationObjects.clear();
    this.activeBeforeDestroy = this.activeConversationId
      ? { id: this.activeConversationId, setByApp: this.activeSetByApp }
      : null;
    this.activeConversationId = null;
    this.live.stop();
    this.cancelActivationStart();
    this.remoteAssist.destroy();
    this.generatingListeners.clear();
    this.stoppedTurnIds.clear();
    for (const pending of this.pendingApprovals.values()) {
      pending.decide?.("cancelled");
    }
    this.eventEmitter.removeAllListeners();
    this.functionRegistry.clear();
    this.listPagesRegistered = false;
    this.navigationRoutes = null;
    this.contextRegistry.clear();
    this.pendingResumes.clear();
    this.pendingApprovals.clear();
    this.resumeGate = null;
    this.navigationIntent = null;
    logger.log("AgoClient destroyed");
  }

  /**
   * @internal Re-attach constructor-owned attachments after a {@link destroy}.
   *
   * React StrictMode's simulated unmount runs `useAgo`'s cleanup — which
   * destroys the memoized client — then remounts with the SAME instance.
   * Hooks re-register their functions, listeners and context on their own in
   * their re-run effects; the constructor-owned attachments (the proactive
   * controller, the WebMCP bridge) must be revived explicitly.
   */
  reviveAfterDestroy(): void {
    this.registerActivityContext();
    if (this.config.errorWatcher && !this.errorWatcher) {
      this.enableErrorWatcher(
        this.config.errorWatcher === true
          ? undefined
          : this.config.errorWatcher,
      );
    }
    if (this.config.proactive && !this.proactive) {
      createAgoProactive(this, this.config.proactive);
    }
    this.attachWebMCPBridge();
    // StrictMode's remount must not lose the conversation on screen: it keeps
    // client functions scoped and the live takeover stream open.
    const active = this.activeBeforeDestroy;
    this.activeBeforeDestroy = null;
    if (active && this.activeConversationId === null) {
      this.activeSetByApp = active.setByApp;
      this.applyActive(active.id);
    }
    this.cancelActivationStart = onActivated(() => this.remoteAssist.start());
  }
}
