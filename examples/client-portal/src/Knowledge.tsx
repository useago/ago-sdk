import { t } from "./locale";
import { anonymous } from "./host";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useMatch, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  ExternalLink,
  FileText,
  LockKeyhole,
  MessageCircle,
  Search,
} from "lucide-react";
import { useAgoClient } from "@useago/sdk/react";
import { Markdown } from "./Content";
import type {
  KnowledgeLink,
  KnowledgePage,
  KnowledgeNode,
  KnowledgePageRequest,
} from "@useago/sdk";
import { ApiReference } from "./ApiReference";
import { Failure, SymbolIcon, useResource, webUrl } from "./ui";

function Tree({ node, active }: { node: KnowledgeNode; active: string }) {
  return (
    <>
      <Link
        className="tree"
        to={"/docs/article/" + node.id}
        aria-current={node.id === active ? "page" : undefined}
      >
        <FileText size={16} />
        {node.title}
      </Link>
      {node.children.length > 0 && (
        <div className="nodes">
          {node.children.map((child) => (
            <Tree key={child.id} node={child} active={active} />
          ))}
        </div>
      )}
    </>
  );
}

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function pageLinks(page: KnowledgePage) {
  const paths = new Map<string, KnowledgeNode>();
  const articleIds = new Set([page.id]);
  const parents: KnowledgeNode[] = [];
  function key(path: string) {
    return decode(path)
      .replace(/^\/+|\/+$/g, "")
      .toLowerCase();
  }
  function visit(node: KnowledgeNode, ancestors: KnowledgeNode[]) {
    articleIds.add(node.id);
    paths.set(key(node.pageId), node);
    if (node.sourcePath) paths.set(key(node.sourcePath), node);
    if (node.id === page.id) parents.push(...ancestors);
    for (const child of node.children) visit(child, [...ancestors, node]);
  }
  if (page.tree) visit(page.tree, []);
  function resolve(href: string) {
    if (href.startsWith("#")) return location.pathname + location.search + href;
    if (/^\/(docs|knowledge-base|bundle)(?:[/?#]|$)/.test(href)) return href;
    if (!href || /^(?:[\w+.-]+:|[/\\]{2})/.test(href)) return;
    for (const base of [page.sourcePath, page.pageId]) {
      if (!base) continue;
      const path = new URL(
        href,
        "https://docs.invalid/" + base.replace(/^\/+/, ""),
      );
      const target = paths.get(key(path.pathname));
      if (target) return "/docs/article/" + target.id + path.hash;
    }
  }
  return { parents, resolve, articleIds };
}

function DocumentationNotice({ restricted = false }: { restricted?: boolean }) {
  const Icon = restricted ? LockKeyhole : BookOpen;
  return (
    <div className="reader">
      <div className="knowledge">
        <Icon size={34} strokeWidth={1.6} />
        <h1>{t("Documentation")}</h1>
        <p className="subtitle" role="status">
          {restricted
            ? t(
                "Un compte client vérifié est nécessaire pour consulter cette documentation.",
              )
            : t("Aucune rubrique disponible pour le moment.")}
        </p>
        <Link className="link" to="/">
          <MessageCircle size={17} />
          {t("Démarrer une conversation")}
        </Link>
      </div>
    </div>
  );
}

type ReaderProps = { onArticles: (ids: ReadonlySet<string>) => void };

function Article({
  request,
  onArticles,
}: ReaderProps & { request: KnowledgePageRequest }) {
  const client = useAgoClient();
  const {
    data: page,
    status,
    error,
    reload,
  } = useResource(
    () => client.portal.getKnowledgePage(request),
    JSON.stringify(request),
  );
  const article = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  const links = useMemo(() => page && pageLinks(page), [page]);
  useEffect(() => {
    if (anonymous && links) onArticles(links.articleIds);
  }, [links, onArticles]);
  useEffect(() => {
    if (!page || !article.current) return;
    const slugs = new Set<string>();
    const fragment = decode(hash.slice(1)).toLowerCase();
    for (const heading of article.current.querySelectorAll(
      "h1,h2,h3,h4,h5,h6",
    )) {
      const base = (heading.textContent ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\d\s_-]/gu, "")
        .replace(/\s+/g, "-");
      if (!base) continue;
      let slug = base;
      let number = 1;
      while (slugs.has(slug)) slug = base + "-" + number++;
      slugs.add(slug);
      heading.id = slug;
      if (
        fragment &&
        (slug === fragment ||
          slug.normalize("NFD").replace(/\p{M}/gu, "") === fragment)
      )
        heading.scrollIntoView();
    }
  }, [page, hash]);
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  useEffect(() => setSidebar(document.getElementById("ago-toc")), []);
  if (anonymous && status === 403) return <DocumentationNotice restricted />;
  if (error)
    return (
      <div className="center">
        <Failure error={error} retry={reload} />
        <Link to="/docs">{t("Retour à la documentation")}</Link>
      </div>
    );
  if (!page || !links)
    return (
      <div className="center" role="status">
        {t("Chargement de l’article…")}
      </div>
    );
  return (
    <div className="reader">
      {sidebar &&
        createPortal(
          <>
            <Link to="/docs" className="tree">
              <ArrowLeft size={16} />
              {t("Tous les sujets")}
            </Link>
            {page.tree && <Tree node={page.tree} active={page.id} />}
          </>,
          sidebar,
        )}
      <article ref={article}>
        <div className="crumb" role="navigation" aria-label={t("Fil d’Ariane")}>
          <Link to="/docs">
            <BookOpen size={16} /> {t("Documentation")}
          </Link>
          {page.breadcrumbsEnabled &&
            links.parents.map((parent) => (
              <Fragment key={parent.id}>
                <ChevronRight size={14} />
                <Link to={"/docs/article/" + parent.id}>{parent.title}</Link>
              </Fragment>
            ))}
        </div>
        <h1>{page.title}</h1>
        <div className="prose">
          {page.type === "openapi" ? (
            <ApiReference content={page.content} />
          ) : (
            <Markdown
              content={page.content}
              components={{
                a: ({ href = "", children, title }) => {
                  const to = links.resolve(href);
                  if (to)
                    return (
                      <Link to={to} title={title}>
                        {children}
                      </Link>
                    );
                  return (
                    <a
                      href={href}
                      title={title}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {children}
                    </a>
                  );
                },
              }}
            />
          )}
        </div>
        {page.relatedQuestions && (
          <>
            <h2>{t("Questions associées")}</h2>
            <Markdown content={page.relatedQuestions} />
          </>
        )}
        <Link className="link" to="/" state={{ question: page.title }}>
          <MessageCircle size={16} />
          {t("Poser une question sur cet article")}
        </Link>
      </article>
    </div>
  );
}

export function Knowledge({ onArticles }: ReaderProps) {
  const ref = useMatch("/docs/lien/:id");
  const article = useMatch("/docs/article/:id");
  const source = useMatch("/:prefix/:source/*");
  const sourceId = new URLSearchParams(useLocation().search).get("source_id");
  function read(request: KnowledgePageRequest) {
    return <Article request={request} onArticles={onArticles} />;
  }
  if (sourceId) return read({ documentId: sourceId });
  if (ref?.params.id) return read({ linkId: ref.params.id });
  if (article?.params.id) return read({ documentId: article.params.id });
  if (source?.params.source && source.params["*"])
    return read({
      sourceName: source.params.source,
      pageId: source.params["*"],
    });
  return <KnowledgeHome />;
}

function KnowledgeHome() {
  const client = useAgoClient();
  const navigate = useNavigate();
  const links = useResource(() => client.portal.getKnowledgeHome(), "links");
  const [query, search] = useState("");
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  useEffect(() => setSidebar(document.getElementById("ago-toc")), []);
  if (anonymous && links.status === 403)
    return <DocumentationNotice restricted />;
  if (links.data?.length === 0) return <DocumentationNotice />;
  const items = links.data?.filter((item) =>
    (item.displayName + " " + item.description)
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  function open(item: KnowledgeLink) {
    void client.portal.recordKnowledgeClick(item.id).catch(() => {});
    if (!item.isExternal)
      navigate(
        "/docs/lien/" +
          item.id +
          (item.url?.includes("#")
            ? item.url.slice(item.url.indexOf("#"))
            : ""),
      );
    else {
      const url = webUrl(item.url);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    }
  }
  return (
    <div className="reader">
      {sidebar &&
        createPortal(
          <section>
            <h3>{t("Rubriques")}</h3>
            {links.data?.map((item) => (
              <button key={item.id} className="tree" onClick={() => open(item)}>
                <SymbolIcon name={item.icon} />
                {item.displayName}
              </button>
            ))}
          </section>,
          sidebar,
        )}
      <div className="knowledge">
        <BookOpen size={34} strokeWidth={1.6} />
        <h1>{t("Documentation")}</h1>
        <label className="searchbox">
          <Search size={18} />
          <input
            type="search"
            aria-label={t("Rechercher un sujet")}
            placeholder={t("Rechercher un sujet…")}
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        </label>
        {links.error && <Failure error={links.error} retry={links.reload} />}
        {links.pending && <p role="status">{t("Chargement…")}</p>}
        {items && !items.length && <p>{t("Aucun sujet trouvé.")}</p>}
        <div className="cards">
          {items?.map((item) => (
            <button
              key={item.id}
              className="card"
              disabled={item.isExternal && !webUrl(item.url)}
              onClick={() => open(item)}
            >
              <i>
                <SymbolIcon name={item.icon} />
              </i>
              <span>
                {item.displayName}
                <small>{item.description}</small>
              </span>
              {item.isExternal ? (
                <ExternalLink size={16} />
              ) : (
                <ArrowUpRight size={16} />
              )}
            </button>
          ))}
        </div>
        <Link to="/" className="link">
          <MessageCircle size={17} />
          {t("Démarrer une conversation")}
        </Link>
      </div>
    </div>
  );
}
