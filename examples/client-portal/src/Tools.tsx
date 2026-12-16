import { t } from "./locale";
import { useState } from "react";
import { useAgoClient } from "@useago/sdk/react";
import type { ToolCallData } from "@useago/sdk";
import { isTicketingCall } from "@useago/sdk/widget";
import {
  ArrowDownToLine,
  CheckCircle2,
  CircleAlert,
  Clock3,
} from "lucide-react";
import { webUrl, Failure } from "./ui";

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
function label(value: unknown) {
  return typeof value === "string" ? value : "";
}

function Chart({ data }: { data: Record<string, unknown> }) {
  const raw = data.values ?? data.data;
  const labels = Array.isArray(data.labels) ? data.labels : [];
  const points = Array.isArray(raw)
    ? raw.flatMap((item, i) => {
        const row = fields(item);
        const value = typeof item === "number" ? item : row.value;
        return typeof value === "number" && Number.isFinite(value)
          ? [
              {
                name:
                  label(row.label) ||
                  label(row.name) ||
                  label(labels[i]) ||
                  String(i + 1),
                value,
              },
            ]
          : [];
      })
    : [];
  if (!points.length) return <p>{t("Graphique indisponible.")}</p>;
  const largest =
    points.reduce((max, item) => Math.max(max, Math.abs(item.value)), 0) || 1;
  return (
    <figure className="chart">
      <figcaption>{label(data.title)}</figcaption>
      {points.map(({ name, value }, i) => (
        <div key={i}>
          <span>{name}</span>
          <meter
            min={0}
            max={largest}
            value={Math.abs(value)}
            aria-label={name}
          />
          <b>{value}</b>
        </div>
      ))}
    </figure>
  );
}

function Decision({
  id,
  refresh,
}: {
  id: string;
  refresh: () => Promise<unknown>;
}) {
  const client = useAgoClient();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [decision, setDecision] = useState<boolean>();
  async function choose(approve: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (approve) await client.confirmToolCall(id);
      else await client.rejectToolCall(id);
      setDecision(approve);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {decision === undefined ? (
        <div className="row">
          <button
            className="primary"
            disabled={busy}
            onClick={() => choose(true)}
          >
            {t("Confirmer")}
          </button>
          <button
            className="chip"
            disabled={busy}
            onClick={() => choose(false)}
          >
            {t("Refuser")}
          </button>
        </div>
      ) : (
        <p>{decision ? t("Action confirmée") : t("Action refusée")}</p>
      )}
      {error && <Failure error={error} />}
    </>
  );
}

type Options = { canDecide: boolean; refresh: () => Promise<unknown> };
function Card({ call, canDecide, refresh }: Options & { call: ToolCallData }) {
  const data = fields(call.result ?? call.data);
  const url = webUrl(label(data.download_url));
  const failed =
    call.variant === "error" ||
    ["rejected", "error", "failed"].includes(call.status);
  const active = [
    "created",
    "pending",
    "running",
    "in_progress",
    "waiting_confirmation",
  ].includes(call.status);
  const Icon = failed ? CircleAlert : active ? Clock3 : CheckCircle2;
  const message =
    call.status === "confirmed"
      ? t("Action confirmée")
      : call.status === "rejected"
        ? t("Action refusée")
        : call.message;
  const progress = Math.min(100, Math.max(0, call.progress ?? 0));
  const tools = Array.isArray(data.loaded)
    ? data.loaded
        .map((item) => label(item) || label(fields(item).name))
        .filter(Boolean)
    : [];
  return (
    <div className={"tool-card " + (failed ? "failed" : call.variant || "")}>
      <strong>
        <Icon size={16} />
        {call.toolDisplayName || call.toolName || t("Opération")}
      </strong>
      <p>
        {message ||
          (failed
            ? t("Échec de l’opération")
            : active
              ? t("En cours…")
              : t("Terminé"))}
      </p>
      {call.type === "progress_indicator" && (
        <div className="row">
          <progress max={100} value={progress} />
          {progress} %
        </div>
      )}
      {call.type === "file_download" &&
        (url ? (
          <a
            className="chip"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ArrowDownToLine size={16} />
            {label(data.filename) || t("Télécharger")}
          </a>
        ) : (
          <p>{t("Fichier indisponible.")}</p>
        ))}
      {call.type === "chart" && <Chart data={data} />}
      {call.type === "agent_delegation" && label(data.question) && (
        <blockquote>{label(data.question)}</blockquote>
      )}
      {call.type === "tool_discovery" && (
        <p>
          {label(data.task)} {tools.join(", ")}
        </p>
      )}
      {call.type === "confirmation_input" &&
        canDecide &&
        call.status === "waiting_confirmation" && (
          <Decision id={call.id} refresh={refresh} />
        )}
    </div>
  );
}

export function Tools({
  calls,
  ...options
}: Options & { calls: ToolCallData[] }) {
  const publicCalls = calls.filter(
    (c) =>
      !isTicketingCall(c) &&
      c.type !== "client_function" &&
      c.type !== "mcp_ui_resource" &&
      String(c.type) !== "json_mode",
  );
  const collapsible = publicCalls.filter(
    (c) => c.type !== "confirmation_input" && c.displayMode !== "display",
  );
  const inline = publicCalls.filter(
    (c) =>
      c.type === "confirmation_input" ||
      c.displayMode === "display" ||
      c.displayMode === "both",
  );
  const render = (call: ToolCallData) => (
    <Card key={call.id} call={call} {...options} />
  );
  return (
    <>
      {!!collapsible.length && (
        <details className="activity">
          <summary>
            {t("Étapes de la réponse (")}
            {collapsible.length})
          </summary>
          {collapsible.map(render)}
        </details>
      )}
      {inline.map(render)}
    </>
  );
}
