import type { AgoClient } from "../client/AgoClient";
import type { TicketForm, ToolCallData } from "../client/types";
import { uiCatalog } from "../i18n";
import {
  createTicketFormState,
  createTicketFormView,
  renderTicketDenied,
} from "./renderTicketForm";
import { isTicketingCall } from "./renderToolCall";
import { ticketSubmission, embedSubmission } from "./ticketSubmission";
import {
  mergeToolCallFormLabels,
  type ToolCallFormLabels,
} from "./toolCallLabels";

declare const __AGO_TICKET_FRAME__: string;

export interface MountTicketFormOptions {
  client: Pick<
    AgoClient,
    "getLanguage" | "createTicket" | "submitToolCallForm"
  >;
  conversationId: string;
  ticketForm?: TicketForm;
  /** Omit for a standalone native ticket. */
  call?: ToolCallData;
  email?: string;
  allowFiles?: boolean;
  labels?: Partial<ToolCallFormLabels>;
  onBusyChange?: (busy: boolean) => void;
  /** The form has been sent. A failed acknowledgement must never recreate the ticket. */
  onSubmitted: (acknowledgementError?: Error) => void;
}

/** Mount a single support form outside the chat widget. Returns its cleanup function. */
export function mountTicketForm(
  host: HTMLElement,
  options: MountTicketFormOptions,
): () => void {
  const { client, conversationId, ticketForm, call, email } = options;
  const language = client.getLanguage();
  const labels = mergeToolCallFormLabels(
    uiCatalog(language).form,
    options.labels,
  );
  let disposed = false;
  let channel: MessageChannel | undefined;

  async function complete(data: Record<string, unknown>) {
    let failure: Error | undefined;
    try {
      if (call) await client.submitToolCallForm(call.id, data);
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
    }
    if (!disposed) options.onSubmitted(failure);
  }

  if (
    call &&
    (!isTicketingCall(call) || call.allowedToCreateTicket === false)
  ) {
    host.replaceChildren(renderTicketDenied(labels.notAllowed));
  } else if (call?.data?.success === true) {
    host.textContent = labels.ticketSubmitted;
  } else if (call?.mode === "embed" && call.embedHtml) {
    const frame = document.createElement("iframe");
    frame.title =
      ticketForm?.name || call.toolDisplayName || labels.useFormToCreateTicket;
    frame.setAttribute("sandbox", "allow-forms allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.style.cssText = "width:100%;height:55vh;border:0";
    // Only the SDK bootstrap is executable here. Send the form as data over a
    // private port, without granting provider scripts the portal's origin.
    frame.srcdoc =
      '<!doctype html><meta charset="utf-8"><body style="font:16px sans-serif;margin:0"><script>' +
      __AGO_TICKET_FRAME__.replace(/<\/script/gi, "<\\/script") +
      "</script>";
    frame.addEventListener(
      "load",
      () => {
        if (disposed || !frame.contentWindow) return;
        channel = new MessageChannel();
        channel.port1.onmessage = ({ data }) => {
          channel?.port1.close();
          if (disposed) return;
          options.onBusyChange?.(true);
          void complete(embedSubmission(conversationId, data));
        };
        frame.contentWindow.postMessage(
          {
            embedHtml: call.embedHtml,
            ticket: call.ticket,
            email,
            labels,
            description: ticketForm?.embedDescription ?? call.embedDescription,
            message: call.message,
            successMessage: ticketForm?.successMessageText,
          },
          "*",
          [channel.port2],
        );
      },
      { once: true },
    );
    host.replaceChildren(frame);
  } else if (
    !ticketForm ||
    ticketForm.mode !== "form" ||
    call?.mode === "embed" ||
    (call?.ticketFormId && call.ticketFormId !== ticketForm.id)
  ) {
    host.textContent = labels.noTicketForm;
  } else {
    const view = createTicketFormView({
      state: createTicketFormState(
        call?.ticket,
        ticketForm,
        email ?? "",
        language,
      ),
      ticketForm,
      labels,
      message: call?.message,
      requireEmail: !email,
      allowFiles: !!options.allowFiles,
      createTicket: (payload) => {
        options.onBusyChange?.(true);
        return client.createTicket({ ...payload, conversationId });
      },
      onCreated: (result, state) =>
        void complete(ticketSubmission(result, state)),
      onError: () => {
        if (!disposed) options.onBusyChange?.(false);
      },
    });
    host.replaceChildren(view.el);
  }
  return () => {
    disposed = true;
    channel?.port1.close();
    host.replaceChildren();
  };
}
