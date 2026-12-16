import { t } from "./locale";
import { anonymous } from "./host";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Copy,
  Download,
  FileText,
  Share2,
  Printer,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type { AgoMessage, FeedbackDetails, FeedbackReason } from "@useago/sdk";
import { FEEDBACK_REASONS } from "@useago/sdk";
import { useAgoClient } from "@useago/sdk/react";
import { Failure, Modal, webUrl } from "./ui";

export function AnswerActions({
  message,
  canRate,
  canShare = true,
  openFeedback,
  shareId,
  existing,
  exportText,
  header,
  latest,
  onShared,
  question,
}: {
  message: Pick<AgoMessage, "content" | "id" | "reaction">;
  canRate: boolean;
  canShare?: boolean;
  openFeedback: () => void;
  shareId?: string;
  existing?: string;
  exportText?: () => string;
  header?: boolean;
  latest?: boolean;
  onShared?: (id: string) => void;
  question?: string;
}) {
  const client = useAgoClient();
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [rating, rate] = useState<boolean>();
  const [copied, mark] = useState("");
  const [pending, setPending] = useState(false);
  async function run(action: () => Promise<void>) {
    setError("");
    setPending(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function copy(content: string, key: string) {
    await navigator.clipboard.writeText(content);
    mark(key);
    setTimeout(() => mark(""), 2000);
  }
  async function share() {
    const id = existing ?? (await client.portal.createShare(message.id)).id;
    onShared?.(id);
    const path = "/share/" + encodeURIComponent(id);
    setLink(new URL(path, location.origin).href);
  }
  async function save() {
    const file = URL.createObjectURL(
      new Blob([exportText?.() ?? message.content], {
        type: "text/markdown;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = file;
    a.download = "conversation-ago.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(file), 1000);
    if (!anonymous) await client.portal.recordExport(message.id, shareId);
  }
  return (
    <>
      <div className={header ? "share-header" : "actions"}>
        {!header && (
          <>
            {canRate &&
              [true, false].map((positive) => {
                const Icon = positive ? ThumbsUp : ThumbsDown;
                const text = positive
                  ? t("Réponse utile")
                  : t("Réponse peu utile");
                return (
                  <button
                    key={text}
                    className="icon"
                    title={text}
                    aria-label={text}
                    aria-pressed={(rating ?? message.reaction) === positive}
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        if (
                          !positive &&
                          (rating ?? message.reaction) === false
                        ) {
                          openFeedback();
                          return;
                        }
                        await client.submitFeedback(
                          message.id,
                          positive ? "positive" : "negative",
                        );
                        rate(positive);
                        if (!positive) openFeedback();
                      })
                    }
                  >
                    <Icon />
                  </button>
                );
              })}
            <button
              className="icon"
              aria-label={t("Copier la réponse")}
              title={t("Copier")}
              onClick={() => run(() => copy(message.content, "message"))}
            >
              {copied === "message" ? <Check /> : <Copy />}
            </button>
          </>
        )}
        {canShare && !shareId && (
          <button
            className="icon"
            aria-label={
              header
                ? existing
                  ? t("Copier le lien actuel")
                  : latest
                    ? t("Partager la nouvelle version")
                    : t("Partager la dernière réponse")
                : t("Partager la conversation")
            }
            title={
              header
                ? existing
                  ? t("Copier le lien actuel")
                  : t("Partager la dernière réponse")
                : t("Partager jusqu’ici")
            }
            disabled={pending}
            onClick={() => run(share)}
          >
            <Share2 size={17} />
            {header && latest && !existing && <i />}
          </button>
        )}
        {!header && (
          <>
            <button
              className="icon"
              title={t("Imprimer")}
              aria-label={t("Imprimer la réponse")}
              onClick={(event) => {
                const section = event.currentTarget.closest("section")!;
                section.classList.add("printing");
                try {
                  window.print();
                } finally {
                  section.classList.remove("printing");
                }
                if (!anonymous)
                  void run(() =>
                    client.portal.recordExport(message.id, shareId),
                  );
              }}
            >
              <Printer />
            </button>
            <button
              className="icon"
              aria-label={t("Exporter la conversation")}
              title={t("Exporter jusqu’ici")}
              onClick={() => run(save)}
            >
              <Download />
            </button>
          </>
        )}
      </div>
      {!header && <p className="print-question" data-ago-question={question} />}
      {error && <Failure error={error} />}
      {link && (
        <Modal title={t("Partager la conversation")} close={() => setLink("")}>
          <p>
            {t(
              "Les personnes connectées à votre espace pourront lire les échanges jusqu’à cette réponse. Les messages suivants resteront privés.",
            )}
          </p>
          <input
            readOnly
            aria-label={t("Lien de partage")}
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <div className="row">
            <Link className="link" to={new URL(link).pathname}>
              {t("Voir l’extrait")}
            </Link>
            <button
              className="primary"
              onClick={() => run(() => copy(link, "link"))}
            >
              {copied === "link" ? t("Lien copié") : t("Copier le lien")}
            </button>
          </div>
          {error && <Failure error={error} />}
        </Modal>
      )}
    </>
  );
}

export function Sources({
  message,
  articleIds,
}: {
  message: AgoMessage;
  articleIds?: ReadonlySet<string>;
}) {
  const client = useAgoClient();
  return (
    <div className="sources">
      {message.sources?.map((source) => {
        const target =
          source.documentId &&
          !source.isExternal &&
          (!anonymous || articleIds?.has(source.documentId))
            ? "/docs/article/" + source.documentId
            : webUrl(source.url);
        if (!target) return null;
        const track = () => {
          if (!anonymous && source.documentId)
            void client.portal
              .recordSourceClick(message.id, source.documentId)
              .catch(() => {});
        };
        const label = (
          <>
            <FileText size={15} />
            {source.title}
          </>
        );
        return target.startsWith("/") ? (
          <Link
            key={source.id}
            to={target}
            data-print-url={new URL(target, location.origin).href}
            onClick={track}
          >
            {label}
          </Link>
        ) : (
          <a
            key={source.id}
            href={target}
            data-print-url={target}
            target="_blank"
            rel="noopener noreferrer"
            onClick={track}
          >
            {label}
          </a>
        );
      })}
    </div>
  );
}

const reasons: Record<FeedbackReason, string> = {
  inaccurate: t("Réponse inexacte"),
  incomplete: t("Réponse incomplète"),
  information_not_found: t("Information introuvable"),
  technical_issue: t("Problème technique"),
};

export function FeedbackPanel({
  message,
  close,
  saved,
}: {
  message: AgoMessage;
  close: () => void;
  saved: (details: FeedbackDetails) => void;
}) {
  const client = useAgoClient();
  const [selected, select] = useState(message.feedback?.reasons ?? []);
  const [comment, change] = useState(message.feedback?.comment ?? "");
  const [pending, busy] = useState(false);
  const [error, fail] = useState("");
  async function submit() {
    if (pending) return;
    busy(true);
    const details = { reasons: selected, comment: comment.trim() };
    try {
      await client.submitFeedback(message.id, "negative", details);
      saved(details);
    } catch (e) {
      fail((e as Error).message);
      busy(false);
    }
  }
  return (
    <Modal
      title={message.feedback ? t("Modifier mon avis") : t("Votre avis")}
      close={pending ? undefined : close}
    >
      <p>{t("Que pouvons-nous améliorer dans cette réponse ?")}</p>
      {FEEDBACK_REASONS.map((reason) => (
        <label className="feedback-option" key={reason}>
          <input
            type="checkbox"
            checked={selected.includes(reason)}
            disabled={pending}
            onChange={(event) =>
              select(
                event.target.checked
                  ? [...selected, reason]
                  : selected.filter((item) => item !== reason),
              )
            }
          />
          {reasons[reason]}
        </label>
      ))}
      <textarea
        rows={4}
        maxLength={5000}
        value={comment}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
        aria-label={t("Commentaire")}
        placeholder={t("Précisez votre avis…")}
      />
      {error && <Failure error={error} />}
      <button
        className="primary"
        disabled={pending || (!comment.trim() && !selected.length)}
        onClick={submit}
      >
        {message.feedback
          ? t("Enregistrer les modifications")
          : t("Envoyer mon avis")}
      </button>
    </Modal>
  );
}
