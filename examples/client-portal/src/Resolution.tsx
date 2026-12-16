import { t } from "./locale";
import { useEffect, useRef, useState } from "react";
import type {
  PortalConversationState,
  SdkPermissionConfig,
  ToolCallData,
} from "@useago/sdk";
import { useAgoClient } from "@useago/sdk/react";
import { mountTicketForm } from "@useago/sdk/widget";
import { Failure, Modal, webUrl } from "./ui";

function SupportDialog({
  id,
  email,
  config,
  call,
  onSubmitted,
  close,
}: {
  id: string;
  email: string;
  config?: SdkPermissionConfig;
  call?: ToolCallData;
  onSubmitted: (error?: Error) => void;
  close: () => void;
}) {
  const client = useAgoClient();
  const host = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const submitted = useRef(onSubmitted);
  submitted.current = onSubmitted;
  useEffect(
    () =>
      mountTicketForm(host.current!, {
        client,
        conversationId: id,
        call,
        email,
        ticketForm: config?.ticketForm,
        allowFiles: config?.fileAttachmentsEnabled,
        labels: {
          subject: t("Objet"),
          detailedContext: t("Description"),
          submit: t("Envoyer la demande"),
          typology: t("Type de demande"),
        },
        onBusyChange: setBusy,
        onSubmitted: (error) => submitted.current(error),
      }),
    [client, id, call, email, config],
  );
  return (
    <Modal title={t("Contacter le support")} close={busy ? undefined : close}>
      <div className="ticket-host" ref={host} />
    </Modal>
  );
}

export function Resolution({
  id,
  state,
  email,
  config,
  call,
  created,
  openFeedback,
  reload,
}: {
  id: string;
  state: PortalConversationState | null | undefined;
  email: string;
  config?: SdkPermissionConfig;
  call?: ToolCallData;
  created: (error?: Error) => void;
  openFeedback: (messageId: string) => void;
  reload: () => void;
}) {
  const client = useAgoClient();
  const question = state?.satisfaction;
  const [open, show] = useState(!!call || question?.state === "show_form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answered, answer] = useState(false);
  const available =
    (state ? state.allowedToCreateTicket : !!call) &&
    call?.allowedToCreateTicket !== false;
  const canOpen =
    available &&
    (call?.mode === "embed"
      ? !!call.embedHtml
      : config?.ticketForm?.mode === "form");
  const requested = !!call || question?.state === "show_form";

  async function vote(choice: "yes" | "neutral" | "no") {
    if (!question || busy) return;
    setBusy(true);
    setError("");
    try {
      await client.portal.submitSatisfaction(question.requestId, choice);
      if (
        choice === "no" &&
        (question.noAction || "ticket_form") === "ticket_form"
      ) {
        reload();
      } else {
        answer(true);
        if (choice === "no" && question.noAction === "feedback_form")
          openFeedback(question.messageId);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (state && (state.readOnly || !state.isOwner)) return null;
  if (state?.ticket) {
    const url = /^https?:\/\//i.test(state.ticket.url)
      ? webUrl(state.ticket.url)
      : undefined;
    return (
      <p role="status">
        {t("Ticket créé")}{" "}
        {url ? (
          <a href={url}>{state.ticket.subject || t("Ouvrir")}</a>
        ) : (
          state.ticket.subject
        )}
      </p>
    );
  }
  if (answered) return <p role="status">{t("Merci pour votre retour !")}</p>;
  return (
    <div className="resolution">
      {question?.state === "pending" && !call ? (
        <>
          <p>{question.question || t("Votre problème est-il résolu ?")}</p>
          {question.helperText && (
            <p className="muted">{question.helperText}</p>
          )}
          {(["yes", "neutral", "no"] as const).map((choice) => {
            const smileys = question.responseType === "smiley_3";
            if (!smileys && choice === "neutral") return null;
            return (
              <button
                key={choice}
                disabled={busy}
                className="chip"
                onClick={() => vote(choice)}
              >
                {smileys
                  ? {
                      yes: t("😊 Satisfait"),
                      neutral: t("😐 Neutre"),
                      no: t("🙁 Insatisfait"),
                    }[choice]
                  : choice === "yes"
                    ? t("Oui")
                    : t("Non")}
              </button>
            );
          })}
        </>
      ) : canOpen ? (
        <button className="link" onClick={() => show(true)}>
          {requested
            ? t("Poursuivre avec le support")
            : t("Contacter le support")}
        </button>
      ) : (
        requested && (
          <p>
            {!available
              ? state?.messageIfNotAllowed ||
                t("La création de tickets est indisponible.")
              : t("Formulaire indisponible.")}
          </p>
        )
      )}
      {error && <Failure error={error} />}
      {open && canOpen && (
        <SupportDialog
          id={id}
          call={call}
          email={email}
          config={config}
          close={() => show(false)}
          onSubmitted={created}
        />
      )}
    </div>
  );
}
