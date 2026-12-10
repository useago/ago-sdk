import type { AgoMessage, ToolCallData } from "../client/types";
import en from "../i18n/en";
import { withOverrides } from "../i18n";

/**
 * Client-owned wording for the ticket form and its surrounding chrome.
 * Hosts can customize individual strings through `toolCallForm.labels`.
 */

export interface ToolCallFormLabels {
  useFormToCreateTicket: string;
  yourEmail: string;
  emailPlaceholder: string;
  emailRequired: string;
  emailInvalid: string;
  /** The email asked to an anonymous visitor before their first message. */
  visitorEmailTitle: string;
  visitorEmailDescription: string;
  visitorEmailSubmit: string;
  visitorEmailFailed: string;
  subject: string;
  subjectRequired: string;
  typology: string;
  selectTypology: string;
  typologyRequired: string;
  question: string;
  task: string;
  incident: string;
  priority: string;
  selectPriority: string;
  priorityRequired: string;
  low: string;
  normal: string;
  high: string;
  urgent: string;
  detailedContext: string;
  detailedContextRequired: string;
  /** `{fieldTitle}` is substituted. */
  fieldRequired: string;
  fieldFormatInvalid: string;
  attachments: string;
  selectFile: string;
  submit: string;
  loading: string;
  maxCharacters: string;
  ticketSubmitted: string;
  findTicketHere: string;
  noTicketForm: string;
  notAllowed: string;
  submissionFailed: string;
  submissionFailedDescription: string;
  fileTooLarge: string;
  fileSize: string;
  removeFile: string;
  permissionDenied: string;
  validationFailed: string;
  pleaseCheckFields: string;
  embeddedFormSubmitted: string;
  noEmbedConfigured: string;
  embedSubmitTimeout: string;
  tryAgain: string;
  contactFormCreated: string;
  contactFormRejected: string;
  genericFormComingSoon: string;
  unknownToolCall: string;
  formPending: string;
  ticketCreatedBlocked: string;
  newConversation: string;
  /** Shown in the answer while the image generation tool runs. */
  generatingImage: string;
}

export const DEFAULT_TOOL_CALL_FORM_LABELS: ToolCallFormLabels = en.form;

export function mergeToolCallFormLabels(
  localized: Partial<ToolCallFormLabels> | undefined,
  overrides: Partial<ToolCallFormLabels> | undefined,
): ToolCallFormLabels {
  return withOverrides(withOverrides(DEFAULT_TOOL_CALL_FORM_LABELS, localized), overrides);
}

export function formatFormTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match);
}

/**
 * Server tools that show a progress line in the answer while they run, keyed
 * by `tool_type`. `label` names the line's wording in {@link ToolCallFormLabels};
 * `preview: "image"` adds a placeholder the size of the image to come.
 */
export const TOOL_PROGRESS: Readonly<
  Record<string, { label: keyof ToolCallFormLabels; preview?: "image" }>
> = {
  ago_image_generation: { label: "generatingImage", preview: "image" },
};

/** The {@link TOOL_PROGRESS} entry of a tool type, or undefined. */
export function toolProgressFor(
  toolType: string | null | undefined,
): (typeof TOOL_PROGRESS)[string] | undefined {
  return toolType && Object.prototype.hasOwnProperty.call(TOOL_PROGRESS, toolType)
    ? TOOL_PROGRESS[toolType]
    : undefined;
}

/** Tool statuses after which a tool no longer runs (the backend sends lowercase). */
const FINISHED_TOOL_STATUSES = new Set([
  "done",
  "completed",
  "error",
  "rejected",
  "canceled",
  "cancelled",
]);

/** A running tool of {@link TOOL_PROGRESS}, as {@link runningToolProgress} reports it. */
export interface RunningToolProgress {
  toolCall: ToolCallData;
  /** Key of the wording in {@link ToolCallFormLabels}. */
  label: keyof ToolCallFormLabels;
  preview?: "image";
}

/**
 * The tool of {@link TOOL_PROGRESS} still running in an answer that is still
 * being written, or null. The progress goes away once the tool finishes or
 * fails, and once the answer ends (a stopped or failed turn never leaves it).
 */
export function runningToolProgress(message: AgoMessage): RunningToolProgress | null {
  if (message.role !== "assistant") return null;
  if (message.status !== "IN_PROGRESS" && message.status !== "WAITING_CLIENT") return null;
  const calls = message.toolCalls ?? [];
  for (let i = calls.length - 1; i >= 0; i--) {
    const call = calls[i];
    const progress = toolProgressFor(call.toolType);
    if (!progress) continue;
    if (FINISHED_TOOL_STATUSES.has(String(call.status).toLowerCase())) continue;
    return { toolCall: call, ...progress };
  }
  return null;
}
