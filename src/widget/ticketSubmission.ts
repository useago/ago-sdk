import type { CreateTicketResult } from "../client/types";
import type { TicketFormState } from "./renderTicketForm";
import type { CapturedFormData } from "./embed/submitDetector";

export function ticketSubmission(
  result: CreateTicketResult,
  state: TicketFormState,
) {
  return {
    success: true,
    ticket_id: result.id,
    ticket_url: result.url,
    ...state.ticket,
    custom_fields: Object.entries(state.customFields).map(([id, value]) => ({
      id,
      value,
    })),
    created_at: new Date().toISOString(),
  };
}

export function embedSubmission(
  threadId: string | undefined,
  captured: CapturedFormData | null,
) {
  return {
    success: true,
    source: "embed",
    thread_id: threadId,
    captured_form_data: captured,
  };
}
