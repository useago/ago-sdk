import { useEffect, useState } from "react";
import { AgoProvider } from "@useago/sdk/react";
import { BrowserRouter } from "react-router-dom";
import { Portal } from "./Portal";
import { language, t } from "./locale";

import {
  anonymous,
  brand,
  meta,
  sessionURL,
  loginURL,
  demoAccountKey,
  resetPage,
  changeAccount,
  demoAccounts,
} from "./host";
type Session = { subject: string; userJwt?: string; expiresAt?: number };
const initial = demoAccounts
  ? (sessionStorage.getItem(demoAccountKey) ?? "1")
  : "default";
export function SessionRoot() {
  const [session, setSession] = useState<Session | null>(
    sessionURL || !initial ? null : { subject: initial },
  );
  const [status, setStatus] = useState<
    "opening" | "login" | "error" | "logoutFailed"
  >(sessionURL ? "opening" : "login");
  const [signedOut, leave] = useState(false);
  useEffect(() => {
    if (!sessionURL || signedOut) return;
    const url = sessionURL;
    const controller = new AbortController();
    let timer = 0,
      previous = "";
    async function load() {
      try {
        const response = await fetch(url, {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setSession(null);
          setStatus("login");
          return;
        }
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (
          !data.subject ||
          typeof data.subject !== "string" ||
          !data.userJwt ||
          typeof data.userJwt !== "string" ||
          !Number.isFinite(data.expiresAt) ||
          data.expiresAt * 1000 <= Date.now()
        )
          throw Error();
        if (previous && previous !== data.subject) {
          setSession(null);
          resetPage();
          return;
        }
        previous = data.subject;
        setSession(data);
        const ttl = data.expiresAt * 1000 - Date.now();
        timer = window.setTimeout(
          load,
          Math.min(2147483647, ttl - Math.min(60000, ttl / 3)),
        );
      } catch {
        if (!controller.signal.aborted) {
          setSession(null);
          setStatus("error");
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [signedOut]);
  async function logout() {
    setSession(null);
    leave(true);
    setStatus("opening");
    if (demoAccounts) {
      changeAccount("");
      return;
    }
    if (sessionURL) {
      try {
        const response = await fetch(sessionURL, {
          method: "DELETE",
          credentials: "same-origin",
          redirect: "error",
          headers: { "X-Requested-With": "AGO-Portal" },
        });
        if (!response.ok && response.status !== 401) throw Error();
      } catch {
        setStatus("logoutFailed");
        return;
      }
    }
    window.history.replaceState(null, "", "/");
    setStatus("login");
  }
  if (!session)
    return (
      <div className="center">
        <h2>{brand.name}</h2>
        {status === "opening" ? (
          <p>{t("Ouverture du portail…")}</p>
        ) : status === "logoutFailed" ? (
          <button className="primary" onClick={logout}>
            {t("Réessayer la déconnexion")}
          </button>
        ) : status === "error" ? (
          <button className="primary" onClick={() => location.reload()}>
            {t("Réessayer")}
          </button>
        ) : demoAccounts ? (
          Array.from({ length: demoAccounts }, (_, i) => (
            <button
              key={i}
              className="primary"
              onClick={() => changeAccount(String(i + 1))}
            >
              {t("Compte de démonstration")} {i + 1}
            </button>
          ))
        ) : (
          <a className="primary" href={loginURL}>
            {t("Se connecter")}
          </a>
        )}
      </div>
    );
  return (
    <AgoProvider
      key={session.subject}
      baseUrl={meta("api") || location.origin}
      language={language}
      userJwt={session.userJwt}
      fetch={
        demoAccounts
          ? (url, init) => {
              const headers = new Headers(init.headers);
              headers.set("X-AGO-Demo-Account", session.subject);
              return fetch(url, { ...init, headers });
            }
          : anonymous
            ? (url, init) => fetch(url, { ...init, credentials: "omit" })
            : undefined
      }
    >
      <BrowserRouter>
        <Portal
          logout={sessionURL || demoAccounts ? logout : undefined}
          accountId={session.subject}
        />
      </BrowserRouter>
    </AgoProvider>
  );
}
