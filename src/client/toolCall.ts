import type { SSEChunkData, ToolCallData } from "./types";

export function mapToolCall(data: SSEChunkData): ToolCallData {
  return {
    id: data.id || "",
    type: (data.type as ToolCallData["type"]) || "status_message",
    status: data.status || "unknown",
    toolName: data.tool_name || "",
    toolDisplayName: data.tool_display_name,
    toolType: data.tool_type ?? undefined,
    messageId: data.message_id ?? undefined,
    conversationId: data.thread?.id,
    message: data.message,
    progress: data.progress,
    variant: data.variant,
    result: data.result,
    formSchema: data.form_schema,
    data: data.data,
    functionName: data.function_name,
    arguments: data.arguments,
    displayMode: data.display_mode,
    askToTalkToHuman: data.ask_to_talk_to_human,
    allowedToCreateTicket: data.allowed_to_create_ticket,
    ticket: data.ticket,
    mode: data.mode,
    ticketFormId: data.ticket_form_id,
    embedHtml: data.embed_html,
    embedDescription: data.embed_description,
  };
}
