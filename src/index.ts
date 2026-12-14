import { enableBrowserRemoteAssist } from "./remoteAssist/browserKit";

// Browser entry: remote assistance gets its consent UI and screenshots. Kept by
// bundlers through package.json `sideEffects`; `@useago/sdk/native` never calls it.
enableBrowserRemoteAssist();

// Main SDK exports
export { AgoClient } from "./client/AgoClient";
export type { ResumeGate } from "./client/AgoClient";
export { AgoConversation } from "./client/AgoConversation";
export type {
  AgoConversationEvents,
  AgoConversationSnapshot,
  ConversationSendOptions,
} from "./client/AgoConversation";

// Auto-continue after navigation (framework-agnostic; React/Angular wrap this)
export { attachAutoContinueAfterNavigation } from "./client/autoContinue";
export type { AgoAutoContinueOptions } from "./client/autoContinue";

// Types
export type {
  AgoAgent,
  IncidentInfoBanner,
  PreChatFormStatus,
  SdkHomePageConfig,
  SdkHomeStarter,
  SdkWidgetStarter,
  AgoAttachment,
  AgoClientEvents,
  AgoConfig,
  AgoEventHandler,
  AgoEventName,
  AgoFetch,
  AgoMessage,
  AgoNativeFile,
  AgoSource,
  AgoUploadFile,
  AudioTranscription,
  ClientFunction,
  ClientFunctionInvocation,
  ClientFunctionsMode,
  Conversation,
  ConversationMarker,
  CreateTicketResult,
  TicketForm,
  FeedbackDetails,
  FeedbackRating,
  FeedbackReason,
  GuidedQuestion,
  SuggestedActions,
  FormField,
  FormSchema,
  FunctionCallState,
  FunctionCallStatus,
  FunctionDefinition,
  FunctionSchema,
  HandoffState,
  MessageRole,
  MessageStatus,
  PaginatedResult,
  SendMessageOptions,
  SdkConfig,
  SdkPermissionConfig,
  SSEChunkData,
  StopMessageResult,
  SubmitToolCallResult,
  ToolCallData,
  ToolCallType,
  TranscribeAudioOptions,
} from "./client/types";

// The four feedback reasons, for building a "what went wrong?" picker
export { FEEDBACK_REASONS } from "./client/types";

// Errors
export {
  AgoApiError,
  AgoError,
  AgoFunctionError,
  AgoNetworkError,
  AgoStreamError,
} from "./client/errors";

// Config validation (shared by AgoClient, createAgo and the widget)
export { validateConfig } from "./client/validateConfig";

// Observable store
export { createStore } from "./state/createStore";
export type { Store, PersistOptions, StorageLike } from "./state/createStore";

// Conversation session (stable widget id + front-cached last active thread)
export { createConversationSession } from "./state/createConversationSession";
export type {
  ConversationSession,
  ConversationSessionOptions,
} from "./state/createConversationSession";

// Multi-page sites: the panel's UI across full page loads, and the prerender guard
export { createUiStateStore, sanitizeTranscript } from "./state/uiState";
export type { AgoUiState, UiStateStore, UiStateStoreOptions } from "./state/uiState";
export { isPrerendering, whenActivated } from "./utils/prerender";

// Client Context
export { ClientContextRegistry } from "./state/ClientContextRegistry";
export type {
  ContextEntry,
  ContextSnapshot,
  DynamicContextProvider,
} from "./state/ClientContextRegistry";

export { ActivityLedger, DEFAULT_MAX_ACTIVITY_ENTRIES } from "./activity/ActivityLedger";
export type { ActivityActor, ActivityEntry, ActivityInput } from "./activity/ActivityLedger";

// Live human takeover
export { parseConversationMarker } from "./handoff/handoff";

// Remote assistance (visitor side)
export type { RemoteAssistController } from "./remoteAssist/RemoteAssistController";
export type {
  RemoteAssistApprovalRequest,
  RemoteAssistCall,
  RemoteAssistCallEndReason,
  RemoteAssistCallEvent,
  RemoteAssistCallStatus,
  RemoteAssistCommand,
  RemoteAssistCommandEvent,
  RemoteAssistCommandStatus,
  RemoteAssistEndReason,
  RemoteAssistLiveViewOptions,
  RemoteAssistOptions,
  RemoteAssistScreenshotOptions,
  RemoteAssistSession,
  RemoteAssistSnapshot,
  RemoteAssistState,
} from "./remoteAssist/types";

// JS error watcher (attached via `errorWatcher` in the config; usable standalone)
export { ErrorWatcher, DEFAULT_MAX_ERRORS, DEFAULT_MAX_ERROR_AGE_MS } from "./errors/ErrorWatcher";
export type { CapturedError, CapturedErrorType, ErrorWatcherOptions } from "./errors/ErrorWatcher";

// Functions
export { defineFunction } from "./functions/defineFunction";
export { FunctionRegistry } from "./functions/FunctionRegistry";
export type {
  AgoNavigationOptions,
  NavRoute,
} from "./functions/navigation";
export type {
  AgoPageDataSource,
  AgoPageStateEnvelope,
  AgoPageStateOptions,
  AgoPageStateResult,
  AgoStateControl,
  AgoStateSetResult,
  ClientFunctionDefinition,
  ClientFunctionHandler,
  ClientFunctionRegisterOptions,
  ClientFunctionSchema,
  RegisteredFunction,
  WebMCPToolMeta,
} from "./functions/types";

// Form collector
export { createFormCollector, deriveFormStatus, loadFormCollector } from "./forms/createFormCollector";
export type {
  CreateFormCollectorOptions,
  FormCollector,
  FormCollectorDefinition,
  FormCollectorSchema,
  FormCollectorState,
  FormCollectorStatus,
  FormFieldCondition,
  FormFieldLeafCondition,
  FormFieldSchema,
  FormSubmitResult,
  LoadFormCollectorOptions,
  SubmitConfig,
} from "./forms/createFormCollector";

// Testing (also available via @useago/sdk/testing)
export { createMockClient } from "./testing";
export type { MockAgoClient, MockAgoClientOptions } from "./testing";

// Streaming
export { isStreamNetworkError, SSEHandler } from "./streaming/SSEHandler";

// Widget types (also available via @useago/sdk/widget)
export type { AgoWidgetColors, AgoWidgetConfig } from "./widget/types";

// Streaming helpers
export {
  createMessageStream,
  onFormError,
  onFormSubmitted,
  onFormSubmitting,
  onFunctionInvoke,
  onMessage,
  onMessageChunk,
  onMessageError,
  onMessageStart,
  onToolCall,
} from "./streaming/helpers";

// Proactive mode (friction signals → declarative triggers → nudges)
export { createAgoProactive } from "./proactive/createAgoProactive";
export { matchesRoutePattern, matchesWhen, partialDeepMatch } from "./proactive/matchers";
export type {
  NudgeAction,
  ProactiveController,
  ProactiveEvaluateResponse,
  ProactiveNudgeInstance,
  ProactiveOptions,
  ProactiveTrackedEvent,
  ProactiveTrigger,
  ProactiveTriggerWhen,
} from "./proactive/types";

// Friction signal collection (used by the proactive mode; usable standalone)
export { SignalCollector } from "./signals/SignalCollector";
export type { SignalCollectorOptions } from "./signals/SignalCollector";
export type {
  Signal,
  SignalCollectorTuning,
  SignalsSnapshot,
  SignalType,
} from "./signals/types";

// Auto-config / zero-config
export { autoDetectConfig, createAgo } from "./auto/createAgo";

// Pre-built function helpers
export {
  copyToClipboard,
  getLocalStorage,
  getUserLocation,
  highlightElement,
  openUrl,
  scrollToElement,
  setLocalStorage,
  setTheme,
  showConfirmDialog,
  showNotification,
  showToast,
  submitForm,
  trackEvent,
} from "./helpers/functions";

// Helper factory
export { withHandler } from "./helpers/factory";

// Utils (for advanced usage)
export { EventEmitter } from "./utils/eventEmitter";
export { logger } from "./utils/logger";

// Attachment display helpers (for building a custom UI that shows uploads safely)
export {
  canInlineImage,
  formatFileSize,
  safeAttachmentUrl,
} from "./utils/attachments";

// Progress of a long-running tool (image generation) in an answer being written
export {
  runningToolProgress,
  toolProgressFor,
  TOOL_PROGRESS,
} from "./widget/toolCallLabels";
export type { RunningToolProgress } from "./widget/toolCallLabels";

export type {
  Portal,
  PortalHome,
  PortalAgent,
  PortalConversationState,
  KnowledgeLink,
  KnowledgeNode,
  KnowledgePage,
  KnowledgePageRequest,
  SharedConversation,
  ShareLink,
} from "./client/Portal";
export type { PortalVoiceGrant, PortalVoiceEvent, PortalVoiceCall } from "./client/PortalVoice";
