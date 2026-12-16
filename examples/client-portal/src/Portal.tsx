import { useEffect, useState, useRef } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router-dom";
import {
  BookOpen,
  ChevronDown,
  Menu,
  MessageCircle,
  PanelLeft,
  Plus,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { useAgoClient } from "@useago/sdk/react";
import type { Conversation, SdkConfig } from "@useago/sdk";
import { anonymous, brand, demoAccounts, changeAccount } from "./host";
import { t, language, languages, setLanguage } from "./locale";
import { Chat } from "./Chat";
import { Knowledge } from "./Knowledge";
import { Failure, Modal, useResource, webUrl } from "./ui";

function period(date: Date) {
  const day = (d: Date) =>
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const age = day(new Date()) - day(date);
  return age <= 0
    ? t("Aujourd’hui")
    : age === 1
      ? t("Hier")
      : age <= 7
        ? t("7 derniers jours")
        : age <= 30
          ? t("30 derniers jours")
          : t("Plus anciennes");
}

function History({ revision }: { revision: number }) {
  const client = useAgoClient();
  const current = useMatch("/chat/:id");
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [search, showSearch] = useState(false);
  const [items, setItems] = useState<Conversation[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    client
      .getConversations({ pageSize: 25, page })
      .then((result) => {
        if (!active) return;
        setItems((previous) =>
          page === 1
            ? result.data
            : [
                ...new Map(
                  [...previous, ...result.data].map((item) => [item.id, item]),
                ).values(),
              ],
        );
        setMore(result.hasMore);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, page, revision]);
  useEffect(() => {
    setPage(1);
  }, [revision]);
  const groups = new Map<string, Conversation[]>();
  for (const item of items) {
    if (!item.title.toLowerCase().includes(filter.toLowerCase().trim()))
      continue;
    const label = period(item.lastMessageDate);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(item);
  }
  return (
    <>
      <div className="new-chat">
        <Link to="/" className="primary">
          <Plus size={19} />
          {t("Nouvelle conversation")}
        </Link>
        <button
          className="icon search"
          aria-label={t("Rechercher une conversation")}
          aria-expanded={search}
          onClick={() => {
            showSearch(!search);
            setFilter("");
            requestAnimationFrame(() => input.current?.focus());
          }}
        >
          <Search size={18} />
        </button>
      </div>
      {search && (
        <input
          type="search"
          ref={input}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t("Rechercher dans les titres")}
          aria-label={t("Rechercher dans les titres")}
        />
      )}
      <div className="history">
        {[...groups].map(([label, rows]) => (
          <section key={label}>
            <h3>{label}</h3>
            {rows.map((item) =>
              item.isDisabled ? (
                <span className="muted" key={item.id}>
                  {t("Conversation indisponible")}
                </span>
              ) : (
                <Link
                  key={item.id}
                  to={"/chat/" + item.id}
                  aria-current={
                    current?.params.id === item.id ? "page" : undefined
                  }
                  title={item.title}
                >
                  {item.title || t("Sans titre")}
                </Link>
              ),
            )}
          </section>
        ))}
        {loading && <p role="status">{t("Chargement…")}</p>}
        {error && <Failure error={error} />}
        {!loading && !error && !groups.size && (
          <p>{filter ? t("Aucun résultat") : t("Aucune conversation")}</p>
        )}
        {more && (
          <button
            className="link"
            disabled={loading}
            onClick={() => setPage((n) => n + 1)}
          >
            {t("Afficher la suite")}
          </button>
        )}
      </div>
    </>
  );
}

function Welcome({
  config,
  refresh,
}: {
  config: SdkConfig;
  refresh: () => void;
}) {
  const client = useAgoClient();
  const status = config.preChatFormStatus;
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  if (anonymous && config.visitorEmailRequired && !status?.formRequired)
    return (
      <Modal title={t("Votre adresse e-mail")}>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            const email = new FormData(event.currentTarget).get("email");
            setPending(true);
            try {
              await client.submitVisitorEmail(String(email).trim());
              refresh();
            } catch (e) {
              setError((e as Error).message);
              setPending(false);
            }
          }}
        >
          <input
            required
            name="email"
            type="email"
            autoComplete="email"
            aria-label={t("Votre adresse e-mail")}
          />
          {error && <Failure error={error} />}
          <button type="submit" className="primary" disabled={pending}>
            {t("Continuer")}
          </button>
        </form>
      </Modal>
    );
  if (!status?.formRequired || !status.form) return null;
  return (
    <Modal title={status.form.questionText}>
      {status.form.options.map((option) => (
        <button
          key={option.id}
          className="choice"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              await client.submitPreChatForm(option.id);
              const redirect = webUrl(option.redirectUrl);
              if (redirect) location.assign(redirect);
              else refresh();
            } catch (e) {
              setError((e as Error).message);
              setPending(false);
            }
          }}
        >
          {option.label}
        </button>
      ))}
      {error && <Failure error={error} />}
    </Modal>
  );
}

export function Portal({
  logout,
  accountId,
}: {
  logout?: () => void;
  accountId: string;
}) {
  const client = useAgoClient();
  const location = useLocation();
  const navigate = useNavigate();
  const docs = /^\/(docs|knowledge-base|bundle)(?:\/|$)/.test(
    location.pathname,
  );
  const [revision, update] = useState(0);
  const [articleIds, setArticleIds] = useState<ReadonlySet<string>>();
  const [submittedTickets, setSubmittedTickets] = useState(
    () => new Set<string>(),
  );
  const [videoSeen, markSeen] = useState(false);
  const [account, setAccount] = useState(false);
  const [closed, setClosed] = useState(
    localStorage.getItem("ago-portal-sidebar") === "closed",
  );
  const [drawer, setDrawer] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const home = useResource(async () => {
    const portal = anonymous ? undefined : await client.portal.getHome();
    return { portal, config: portal?.config ?? (await client.getConfig()) };
  }, "home");
  const unread = useResource(() => client.getUnreadCount(), String(revision));
  useEffect(() => {
    setDrawer(false);
    setAccount(false);
  }, [location.key]);
  useEffect(() => {
    const mq = matchMedia("(min-width: 901px)");
    const reset = () => setDrawer(false);
    mq.addEventListener("change", reset);
    return () => mq.removeEventListener("change", reset);
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const aside = menu.current!;
    const content = document.querySelector<HTMLElement>("#ago-portal main")!;
    content.inert = true;
    aside.querySelector("a")?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawer(false);
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      content.inert = false;
      toggle.current?.focus();
    };
  }, [drawer]);
  if (home.error)
    return (
      <div className="center">
        <Failure
          error={
            home.status === 403 ? t("Accès au portail refusé.") : home.error
          }
          retry={home.reload}
        />
        {logout && (
          <button className="link" onClick={logout}>
            {t("Se déconnecter")}
          </button>
        )}
      </div>
    );
  if (!home.data)
    return (
      <div className="center" role="status">
        {t("Ouverture du portail…")}
      </div>
    );
  const { portal, config } = home.data;
  const user = portal?.user;
  const name = user
    ? [user.firstName, user.lastName].filter(Boolean).join(" ")
    : t("Visiteur anonyme");
  const initials = user
    ? (user.firstName[0] || user.email[0]) + (user.lastName[0] || "")
    : "";
  const badge = unread.data;
  return (
    <div
      className={"shell" + (closed ? " folded" : "") + (drawer ? " open" : "")}
    >
      <header>
        <button
          className="icon"
          ref={toggle}
          aria-label={t("Menu de navigation")}
          onClick={() => {
            if (matchMedia("(max-width: 900px)").matches) setDrawer(!drawer);
            else {
              setClosed(!closed);
              localStorage.setItem(
                "ago-portal-sidebar",
                closed ? "open" : "closed",
              );
            }
          }}
        >
          <PanelLeft className="desktop" />
          <Menu className="mobile" />
        </button>
        <Link to="/" aria-label={t("Accueil ") + brand.name} className="brand">
          <img src={brand.logo} alt={brand.name} />
        </Link>
        <div id="ago-share" />
        <button
          className="account"
          onClick={() => setAccount(true)}
          aria-label={anonymous ? name : t("Mon compte")}
        >
          <span>{user?.email || name}</span>
          {!user ? (
            <UserRound size={20} />
          ) : user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" />
          ) : (
            <b>{initials.toUpperCase()}</b>
          )}
          <ChevronDown size={14} />
        </button>
      </header>
      {drawer && (
        <button
          className="scrim"
          onClick={() => setDrawer(false)}
          aria-label={t("Fermer le menu")}
        />
      )}
      <aside ref={menu} aria-label={t("Navigation")}>
        <nav>
          <Link to="/" aria-current={!docs ? "page" : undefined}>
            <MessageCircle />
            {t("Chats")}
          </Link>
          <Link to="/docs" aria-current={docs ? "page" : undefined}>
            <BookOpen />
            {t("Documentation")}
          </Link>
          <button
            className="icon mobile"
            aria-label={t("Masquer")}
            onClick={() => setDrawer(false)}
          >
            <X />
          </button>
        </nav>
        {!docs && badge?.unreadCount && badge.lastUnreadConversationId ? (
          <Link className="link" to={"/chat/" + badge.lastUnreadConversationId}>
            {badge.unreadCount} {t("non lu(s)")}
          </Link>
        ) : null}
        {!docs && <History revision={revision} />}
        {docs && <div id="ago-toc" className="history" />}
      </aside>
      <main>
        {docs ? (
          <Knowledge key={location.pathname} onArticles={setArticleIds} />
        ) : (
          <Chat
            key={location.key}
            articleIds={articleIds}
            submittedTickets={submittedTickets}
            onTicketSubmitted={(key) =>
              setSubmittedTickets((previous) => new Set(previous).add(key))
            }
            home={portal}
            config={config}
            videoSeen={videoSeen || !!user?.hasSeenWelcomeVideo}
            onVideoSeen={() => markSeen(true)}
            refresh={() => update((v) => v + 1)}
          />
        )}
      </main>
      {account && (
        <Modal
          title={anonymous ? name : t("Mon compte")}
          close={() => setAccount(false)}
        >
          {user ? (
            <>
              <h3>{name}</h3>
              <p>{user.email}</p>
            </>
          ) : (
            <p>{t("Votre historique est lié à ce navigateur.")}</p>
          )}
          <label>
            {t("Langue")}
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            >
              {Object.entries(languages).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {demoAccounts > 1 && (
            <button
              className="choice"
              onClick={() => changeAccount(accountId === "2" ? "1" : "2")}
            >
              {t("Changer de compte")}
            </button>
          )}
          {logout && (
            <button className="choice" onClick={logout}>
              {t("Se déconnecter")}
            </button>
          )}
          <button className="choice" onClick={() => navigate("/docs")}>
            <BookOpen />
            {t("Consulter la documentation")}
          </button>
        </Modal>
      )}
      {!(anonymous && docs) && (
        <Welcome
          config={config}
          refresh={() => {
            home.reload();
            update((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}
