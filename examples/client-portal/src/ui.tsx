import { t } from "./locale";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  BookOpen,
  Bot,
  CreditCard,
  Headset,
  Plug,
  ReceiptText,
  Settings2,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { PortalAgent } from "@useago/sdk";

const icons = {
  users: Users,
  sparkles: Sparkles,
  plug: Plug,
  receipt: ReceiptText,
  book: BookOpen,
  support: Headset,
  billing: CreditCard,
  settings: Settings2,
  bell: Bell,
};
export function SymbolIcon({ name, url }: { name?: string; url?: string }) {
  const Icon =
    name && Object.hasOwn(icons, name)
      ? icons[name as keyof typeof icons]
      : Bot;
  return url ? (
    <img src={url} alt="" width="22" height="22" />
  ) : (
    <Icon size={20} strokeWidth={1.8} />
  );
}

export const agentName = (a?: PortalAgent) =>
  a?.displayName || a?.name || t("Assistant AGO");
export function webUrl(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value, location.origin);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return;
  }
}

export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.();
      }}
    >
      <div className="dialog-body">
        <div className="row">
          <h2>{title}</h2>
          {close && (
            <button
              type="button"
              className="icon"
              aria-label={t("Fermer")}
              onClick={close}
            >
              <X />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function useResource<T>(load: () => Promise<T>, key: string) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
    status?: number;
  }>();
  const [attempt, retry] = useState(0);
  const id = key + "#" + attempt;
  useEffect(() => {
    let current = true;
    load().then(
      (data) => {
        if (current) setResult({ key: id, data });
      },
      (reason) => {
        if (current)
          setResult({
            key: id,
            status: reason.statusCode,
            error: reason.message || t("Chargement impossible."),
          });
      },
    );
    return () => {
      current = false;
    };
  }, [id]);
  const active = result?.key === id ? result : undefined;
  return {
    data: active?.data,
    pending: !active,
    status: active?.status,
    error: active?.error,
    reload: () => retry((n) => n + 1),
  };
}

export function Failure({
  error,
  retry,
}: {
  error: string;
  retry?: () => void;
}) {
  return (
    <div role="alert">
      {error}{" "}
      {retry && (
        <button className="link" onClick={retry}>
          {t("Réessayer")}
        </button>
      )}
    </div>
  );
}
