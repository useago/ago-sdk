import { t } from "./locale";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useMatch, useNavigate } from "react-router-dom";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Paperclip,
  PlayCircle,
  Square,
  X,
} from "lucide-react";
import {
  SpeechToTextButton,
  useAgoClient,
  useConversationChat,
  useHandoff,
} from "@useago/sdk/react";
import type {
  AgoMessage,
  FeedbackDetails,
  PortalHome,
  SdkConfig,
  SdkWidgetStarter,
} from "@useago/sdk";
import {
  agentName,
  Failure,
  Modal,
  SymbolIcon,
  useResource,
  webUrl,
} from "./ui";
import { isTicketingCall } from "@useago/sdk/widget";
import { AnswerActions, FeedbackPanel, Sources } from "./Actions";
import { GuidedQuestions } from "./GuidedQuestions";
import { Resolution } from "./Resolution";
import { createPortal } from "react-dom";
import { anonymous, brand } from "./host";
import { Tools } from "./Tools";
import { Markdown, WelcomeVideo } from "./Content";
import {
  Marker,
  Unavailable,
  invalidFiles,
  FilePreview,
  accept,
} from "./ChatExtras";
import { Voice } from "./Voice";

export function Chat({
  articleIds,
  submittedTickets,
  onTicketSubmitted,
  home,
  config,
  refresh,
  videoSeen,
  onVideoSeen,
}: {
  articleIds?: ReadonlySet<string>;
  submittedTickets: ReadonlySet<string>;
  onTicketSubmitted: (key: string) => void;
  home?: PortalHome;
  config: SdkConfig;
  refresh: () => void;
  videoSeen: boolean;
  onVideoSeen: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const client = useAgoClient();
  const id = useMatch("/chat/:id")?.params.id;
  const share = useMatch("/share/:id");
  const shareId = anonymous ? undefined : share?.params.id;
  const chat = useConversationChat(id);
  const { handoff } = useHandoff(id);
  const state = useResource(
    async () =>
      id && !anonymous ? client.portal.getConversationState(id) : null,
    id || "",
  );
  const shared = useResource(
    async () => (shareId ? client.portal.getShare(shareId) : null),
    shareId || "",
  );
  const lastAgent = chat.messages.filter((m) => m.agent).at(-1)?.agent?.id;
  const [selected, select] = useState<string>();
  const [permission, chooseGroup] = useState<string | undefined>(
    location.state?.permission,
  );
  const agentGroups = home?.agentGroups ?? [];
  const groups = agentGroups.filter((g) => g.uiSelectable);
  const group =
    agentGroups.find((g) => g.permissionId === permission) ??
    agentGroups.find((g) => g.agents.some((a) => a.id === lastAgent)) ??
    groups[0] ??
    agentGroups[0];
  const agents = group?.agents ?? [];
  const choices = agents.filter((a) => group.uiSelectable && a.uiSelectable);
  const activeId =
    selected ||
    (agents.some((a) => a.id === lastAgent) && lastAgent) ||
    location.state?.agentId ||
    group?.defaultAgentId;
  const agent =
    agents.find((a) => a.id === activeId) ?? choices[0] ?? agents[0];
  const selectedConfig =
    config.permissions.find(
      (p) =>
        p.id ===
        (group?.permissionId ?? config.preChatFormStatus?.assignedPermissionId),
    ) ?? config.permissions[0];
  const welcome = selectedConfig?.homePage;
  const [links, setLinks] = useState<Record<string, string>>({});
  const shares = { ...state.data?.shares, ...links };
  const latestAnswer = chat.messages
    .filter(
      (m) => m.role === "assistant" && m.status === "DONE" && m.content.trim(),
    )
    .at(-1);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  useEffect(() => setHeader(document.getElementById("ago-share")), []);
  const lastQuestion = chat.messages
    .filter((m) => m.role === "user")
    .at(-1)?.content;
  const alternatives = choices.filter((a) => a.id !== agent?.id);
  const [forking, setForking] = useState(false);
  const [picker, setPicker] = useState(false);
  const [draft, setDraft] = useState<string>(location.state?.question || "");
  const [mentionEnd, mention] = useState<number | null>(null);
  const token =
    mentionEnd === null
      ? undefined
      : draft.slice(0, mentionEnd).match(/(?:^|\s)@([^\s@]*)$/u)?.[1];
  const matches =
    token === undefined
      ? []
      : choices.filter((a) =>
          agentName(a).toLowerCase().includes(token.toLowerCase()),
        );
  function mentionAgent(id: string) {
    if (mentionEnd !== null && token !== undefined) {
      setDraft(
        draft.slice(0, mentionEnd - token.length - 1) + draft.slice(mentionEnd),
      );
      mention(null);
      pick(id);
    }
  }
  const [files, attach] = useState<File[]>([]);
  const [recording, setRecording] = useState(false);
  const [video, showVideo] = useState(!id && !shareId && !videoSeen);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const sending = useRef(false);
  const mounted = useRef(true);
  const heading = shared.data?.title || chat.title;
  const idle = !chat.messages.length && !id && !shareId;
  const [feedbackId, openFeedback] = useState<string>();
  const [reports, setReports] = useState<Record<string, FeedbackDetails>>({});
  const [dismissed, dismiss] = useState<string>();
  const last = chat.messages.at(-1);
  const form = chat.messages
    .flatMap((m) => m.toolCalls ?? [])
    .filter((call) => call.type === "form")
    .at(-1);
  const ticketCall = form && isTicketingCall(form) ? form : undefined;
  const ticketKey = ticketCall?.id ?? id;
  const ticketCreated = !!(
    (ticketKey && submittedTickets.has(ticketKey)) ||
    state.data?.ticket ||
    ticketCall?.data?.success
  );
  const closed =
    ticketCreated && !handoff && !chat.messages.some((m) => m.marker);
  const locked =
    closed ||
    forking ||
    chat.isGenerating ||
    chat.isLoading ||
    (!!id && state.pending) ||
    recording ||
    !!state.data?.readOnly;
  const guided =
    !locked &&
    !handoff &&
    (anonymous || state.data?.isOwner) &&
    last?.role === "assistant" &&
    !last.externalAgent &&
    last.status === "DONE" &&
    last.id !== dismissed &&
    !ticketCall &&
    !state.data?.inheritedMessageIds?.includes(last.id)
      ? last.suggestedActions?.questions
      : undefined;
  const feedbackMessage = chat.messages.find((m) => m.id === feedbackId);
  const excerpts = shared.data?.messages ?? [];
  const messages = [...excerpts, ...chat.messages].filter(
    (m) => m.role !== "system" || ("marker" in m && !!m.marker),
  );
  const starterParam = new URLSearchParams(location.search).get("starter");
  const tried = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (
      anonymous ||
      !starterParam ||
      tried.current ||
      !idle ||
      config.preChatFormStatus?.formRequired
    )
      return;
    tried.current = true;
    void client.portal
      .getStarter(starterParam)
      .then((card) => {
        if (mounted.current) void send(card.message, { starter: card });
      })
      .catch((e) => setError(e.message));
  }, [starterParam]);
  useEffect(() => {
    const node = viewport.current;
    if (node && pinned.current) node.scrollTop = node.scrollHeight;
  }, [chat.messages, shared.data, state.data, chat.isGenerating]);
  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [idle, chat.isLoading, shared.pending, state.pending]);
  useEffect(() => {
    const el = input.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 160) + "px";
    }
  }, [draft]);
  async function send(
    text: string,
    {
      starter,
      repeatWith,
      guidedReply,
      fromComposer,
    }: {
      starter?: SdkWidgetStarter;
      repeatWith?: string;
      guidedReply?: boolean;
      fromComposer?: boolean;
    } = {},
  ) {
    if (locked || sending.current || !text.trim()) return;
    sending.current = true;
    setError("");
    pinned.current = true;
    mention(null);
    if (fromComposer) {
      setDraft("");
      attach([]);
    }
    const target = repeatWith || starter?.agentId || agent?.id;
    const options = {
      agentId: target,
      permissionId: agents.some((a) => a.id === target)
        ? group?.permissionId
        : undefined,
      starterId: anonymous ? undefined : starter?.id,
      shareOf: shareId,
      files: fromComposer ? files : undefined,
    };
    if (id && state.data?.isOwner === false) setForking(true);
    const reply =
      id && state.data?.isOwner === false
        ? await client
            .conversation()
            .sendMessage(text, { ...options, forkOf: id })
            .catch((err: Error) => {
              setError(err.message);
              return null;
            })
        : await chat.sendMessage(text, options);
    sending.current = false;
    setForking(false);
    if (reply) refresh();
    if (!mounted.current) return;
    if (!reply) {
      if (guidedReply) {
        dismiss(last?.id);
        setDraft((current) => [current, text].filter(Boolean).join("\n"));
      }
      if (fromComposer) {
        setDraft(text);
        attach(files);
      }
      return;
    }
    if (reply.conversationId && reply.conversationId !== id) {
      navigate("/chat/" + reply.conversationId, {
        replace: !!starterParam,
        state: { permission: options.permissionId, agentId: target },
      });
    } else {
      state.reload();
      input.current?.focus();
    }
  }
  function pick(value: string) {
    select(value);
    setPicker(false);
    requestAnimationFrame(() => input.current?.focus());
  }
  const docUrl = webUrl(welcome?.welcomeVideoUrl);
  const canSend = !locked && !!draft.trim();
  if (
    (id && state.pending && !chat.messages.length) ||
    chat.isLoading ||
    (shareId && shared.pending)
  )
    return (
      <div className="center" role="status">
        {t("Chargement…")}
      </div>
    );
  if (
    shared.error ||
    state.error ||
    (chat.error && !chat.messages.length && id)
  )
    return (
      <Unavailable
        status={
          shared.status ??
          state.status ??
          (chat.error as { statusCode?: number })?.statusCode
        }
        error={shared.error || state.error || chat.error!.message}
        retry={
          shared.error
            ? shared.reload
            : state.error
              ? state.reload
              : () => void chat.conversation.reload().catch(() => {})
        }
      />
    );
  return (
    <div className={idle ? "start" : "thread"}>
      {header &&
        state.data?.isOwner &&
        latestAnswer &&
        !chat.isGenerating &&
        createPortal(
          <AnswerActions
            key={latestAnswer.id}
            header
            latest={Object.keys(shares).length > 0}
            message={latestAnswer}
            canRate={false}
            openFeedback={() => {}}
            existing={shares[latestAnswer.id]}
            onShared={(link) =>
              setLinks((current) => ({ ...current, [latestAnswer.id]: link }))
            }
          />,
          header,
        )}
      {config.incidentInfoBanners
        ?.filter(
          (b) =>
            !b.agentIds.length ||
            (anonymous &&
              config.permissions.some((p) =>
                p.agents.some((a) => b.agentIds.includes(a.id)),
              )) ||
            agentGroups.some((g) =>
              g.agents.some((a) => b.agentIds.includes(a.id)),
            ),
        )
        .map((b) => (
          <div
            key={b.id}
            className="notice"
            style={{ backgroundColor: b.backgroundColor, color: b.textColor }}
          >
            <strong>{b.title}</strong> <Markdown content={b.message || ""} />
          </div>
        ))}
      {idle ? (
        <section className="welcome">
          <img src={brand.icon} className="sparkle" alt="" />
          <h1>{welcome?.title || t("Comment puis-je vous aider ?")}</h1>
          {welcome?.subtitle && (
            <div className="subtitle">
              <Markdown content={welcome.subtitle} />
            </div>
          )}
          {docUrl && (
            <button className="link" onClick={() => showVideo(true)}>
              <PlayCircle size={16} />
              {welcome?.welcomeVideoLinkText ||
                t("Voir la vidéo de présentation")}
            </button>
          )}
          {welcome?.starters.length ? (
            <div className="cards">
              {welcome.starters.map((card) => {
                const target = agents.find((a) => a.id === card.agentId);
                return (
                  <button
                    key={card.id}
                    className="card"
                    disabled={locked}
                    onClick={() => send(card.message, { starter: card })}
                  >
                    <i>
                      <SymbolIcon
                        name={target?.icon || "sparkles"}
                        url={target?.iconUrl}
                      />
                    </i>
                    <span>{card.label}</span>
                    <ArrowUpRight size={17} />
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : (
        <>
          {heading && <div className="thread-title">{heading}</div>}
          <div
            className="messages"
            ref={viewport}
            onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 90;
            }}
          >
            <div className="column">
              {state.data?.provenance && (
                <div className="timeline">
                  {t("Importé depuis")} {state.data.provenance.source} ·{" "}
                  {state.data.provenance.externalId}
                </div>
              )}
              {messages.map((m, i) => {
                const live =
                  "conversationId" in m ? (m as AgoMessage) : undefined;
                if (live?.marker)
                  return <Marker key={m.id} marker={live.marker} />;
                const inherited = state.data?.inheritedMessageIds ?? [];
                const boundary =
                  i > 0 &&
                  inherited.includes(messages[i - 1].id) &&
                  !inherited.includes(m.id);
                const fromUser = m.role === "user" || m.role === "voice";
                const pending =
                  live?.status === "IN_PROGRESS" || live?.status === "TODO";
                return (
                  <section
                    key={m.id}
                    className={fromUser ? "user-turn" : "answer"}
                  >
                    {boundary && (
                      <div className="timeline">{t("Suite privée")}</div>
                    )}
                    {!fromUser && (
                      <h3>
                        <img src={brand.icon} alt="" width="20" />
                        {live?.externalAgent ? (
                          <>
                            {live.externalAgent.name}{" "}
                            <small>
                              {live.externalAgent.type === "human"
                                ? t("Conseiller externe")
                                : t("IA externe")}
                            </small>
                          </>
                        ) : (
                          live?.staffName ||
                          m.agent?.displayName ||
                          m.agent?.name ||
                          agentName(agent)
                        )}
                      </h3>
                    )}
                    {fromUser ? (
                      <div className="bubble">{m.content}</div>
                    ) : (
                      <div className="prose">
                        <Markdown content={m.content} />
                      </div>
                    )}
                    {!!live?.toolCalls?.length && (
                      <Tools
                        calls={live.toolCalls}
                        canDecide={
                          !!state.data?.isOwner &&
                          !state.data.readOnly &&
                          !inherited.includes(m.id) &&
                          !chat.isGenerating
                        }
                        refresh={() => chat.conversation.reload()}
                      />
                    )}
                    {live?.attachments?.map((a) => (
                      <a
                        key={a.id}
                        href={webUrl(a.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="chip"
                      >
                        {a.isSafeImage && webUrl(a.url) ? (
                          <img
                            className="preview"
                            alt={a.name}
                            src={webUrl(a.url)}
                          />
                        ) : (
                          <Paperclip size={14} />
                        )}
                        {a.name}
                      </a>
                    ))}
                    {live && <Sources message={live} articleIds={articleIds} />}
                    {!fromUser && m.content && !pending && (
                      <AnswerActions
                        message={reports[m.id] ? { ...m, reaction: false } : m}
                        canRate={
                          !!live &&
                          m.role === "assistant" &&
                          !live.externalAgent &&
                          (anonymous || !!state.data?.isOwner) &&
                          !state.data?.readOnly &&
                          !state.data?.inheritedMessageIds?.includes(m.id)
                        }
                        openFeedback={() => openFeedback(m.id)}
                        canShare={!anonymous && m.role === "assistant"}
                        shareId={live ? undefined : shareId}
                        existing={shares[m.id]}
                        onShared={(link) =>
                          setLinks((current) => ({ ...current, [m.id]: link }))
                        }
                        question={
                          messages
                            .slice(0, i)
                            .filter((row) => row.role === "user")
                            .at(-1)?.content
                        }
                        exportText={() =>
                          messages
                            .slice(0, i + 1)
                            .map(
                              (row) =>
                                "**" +
                                (row.role === "user" || row.role === "voice"
                                  ? t("Vous")
                                  : brand.name) +
                                "**\n\n" +
                                row.content,
                            )
                            .join("\n\n")
                        }
                      />
                    )}
                    {!guided &&
                      !handoff &&
                      !closed &&
                      i === messages.length - 1 &&
                      live?.followUpReplies?.map((text) => (
                        <button
                          key={text}
                          className="chip"
                          disabled={locked}
                          onClick={() => send(text)}
                        >
                          {text}
                        </button>
                      ))}
                  </section>
                );
              })}
              {chat.isGenerating &&
              (!messages.at(-1)?.content?.trim() ||
                messages.at(-1)?.role === "user") ? (
                <p role="status">{t("Réponse en cours…")}</p>
              ) : null}
              {id &&
                state.data?.isOwner &&
                home?.displayAgentsPanelInChat &&
                last?.role === "assistant" &&
                !last.externalAgent &&
                !guided &&
                !ticketCall &&
                !selected &&
                !handoff &&
                lastQuestion &&
                !locked &&
                alternatives.length > 0 && (
                  <section className="retry-agents">
                    <h3>{t("Poser la même question à un autre agent")}</h3>
                    {alternatives.map((a) => (
                      <button
                        key={a.id}
                        className="chip"
                        onClick={() => {
                          select(a.id);
                          void send(lastQuestion, { repeatWith: a.id });
                        }}
                      >
                        <SymbolIcon name={a.icon} url={a.iconUrl} />
                        {agentName(a)}
                      </button>
                    ))}
                  </section>
                )}
              {id &&
                (state.data || (anonymous && ticketCall)) &&
                !chat.isGenerating &&
                (!ticketCreated || state.data?.ticket) && (
                  <Resolution
                    key={
                      ticketCall?.id ??
                      state.data?.satisfaction?.requestId ??
                      id
                    }
                    state={state.data}
                    email={home?.user.email ?? config.visitorEmail ?? ""}
                    config={
                      ticketCall?.ticketFormId
                        ? config.permissions.find(
                            (p) => p.ticketForm?.id === ticketCall.ticketFormId,
                          )
                        : selectedConfig
                    }
                    call={ticketCall}
                    id={id}
                    openFeedback={openFeedback}
                    created={(failure) => {
                      onTicketSubmitted(ticketKey ?? id);
                      if (failure)
                        setError(
                          t(
                            "Demande envoyée. La confirmation à AGO a échoué. ",
                          ) + failure.message,
                        );
                      state.reload();
                    }}
                    reload={state.reload}
                  />
                )}
              {ticketCreated && !state.data?.ticket && (
                <p role="status">{t("Demande envoyée.")}</p>
              )}
            </div>
          </div>
        </>
      )}
      <div className="composer-wrap column">
        {handoff && (
          <p role="status">
            {handoff.state === "waiting"
              ? t("En attente d’un conseiller…")
              : handoff.state === "external"
                ? t("La conversation est gérée par un service externe.")
                : (handoff.agentName || t("Un conseiller")) +
                  t(" a rejoint la conversation.")}
          </p>
        )}
        {!state.data?.readOnly &&
          (shareId || state.data?.isOwner === false) && (
            <p className="muted">
              {t("Votre réponse se poursuivra dans votre propre conversation.")}
            </p>
          )}
        {state.data?.readOnly ? (
          <p className="muted">
            {t("Cette conversation est en lecture seule.")}
          </p>
        ) : closed ? (
          <div className="closed">
            <p>
              {t("Pour une autre demande, démarrez une nouvelle conversation.")}
            </p>
            <Link to="/" className="primary">
              {t("Nouvelle conversation")}
            </Link>
          </div>
        ) : guided?.length && last ? (
          <GuidedQuestions
            key={last.id}
            questions={guided}
            submit={(text) =>
              void send(text, { repeatWith: last.agent?.id, guidedReply: true })
            }
            dismiss={() => dismiss(last.id)}
          />
        ) : (
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft, { fromComposer: true });
            }}
          >
            {files.map((f, i) => (
              <button
                type="button"
                className="chip"
                key={i}
                onClick={() => attach(files.filter((_, index) => index !== i))}
              >
                <FilePreview file={f} />
                {f.name}
                <X size={14} />
              </button>
            ))}
            {matches.length > 0 && (
              <div className="mentions">
                {matches.map((a) => (
                  <button
                    type="button"
                    className="choice"
                    key={a.id}
                    onClick={() => mentionAgent(a.id)}
                  >
                    @{agentName(a)}
                  </button>
                ))}
              </div>
            )}
            <textarea
              ref={input}
              rows={1}
              placeholder={
                idle ? t("Décrivez votre demande…") : t("Votre message…")
              }
              aria-label={t("Votre message")}
              value={draft}
              readOnly={locked}
              onChange={(e) => {
                setDraft(e.target.value);
                mention(e.target.selectionStart);
              }}
              onClick={(e) => mention(e.currentTarget.selectionStart)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  mention(null);
                  return;
                }
                if (
                  matches.length &&
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  mentionAgent(matches[0].id);
                  return;
                }
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  if (canSend) void send(draft, { fromComposer: true });
                }
              }}
            />
            <div className="tools">
              {selectedConfig?.fileAttachmentsEnabled && (
                <>
                  <input
                    ref={file}
                    type="file"
                    hidden
                    multiple
                    accept={accept}
                    onChange={(e) => {
                      const next = [
                        ...files,
                        ...Array.from(e.target.files || []),
                      ];
                      const issue = invalidFiles(next);
                      setError(issue);
                      if (!issue) attach(next);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    className="icon attach"
                    title={t("Joindre un fichier")}
                    aria-label={t("Joindre un fichier")}
                    onClick={() => file.current?.click()}
                  >
                    <Paperclip />
                  </button>
                </>
              )}
              {(choices.length > 0 || groups.length > 1) && (
                <button
                  type="button"
                  className="agent"
                  disabled={locked}
                  onClick={() => setPicker(true)}
                  aria-label={t("Choisir un agent, ") + agentName(agent)}
                >
                  <SymbolIcon name={agent?.icon} url={agent?.iconUrl} />
                  <span>{agentName(agent)}</span>
                  <ChevronDown size={14} />
                </button>
              )}
              <div className="spacer" />
              {selectedConfig?.speechToTextEnabled && (
                <SpeechToTextButton
                  scopeKey={chat.conversationId}
                  disabled={chat.isGenerating || state.pending}
                  onBusyChange={setRecording}
                  onTranscript={(text) =>
                    setDraft((s) => [s, text].filter(Boolean).join(" "))
                  }
                />
              )}
              {selectedConfig?.voiceEnabled &&
                agent?.isVoiceAgent &&
                !shareId && (
                  <Voice
                    agentId={agent.id}
                    id={id}
                    onEnd={(conversationId) => {
                      refresh();
                      if (conversationId !== id) {
                        navigate("/chat/" + conversationId);
                      } else {
                        state.reload();
                        void chat.conversation.reload().catch(() => {});
                      }
                    }}
                  />
                )}
              {chat.isGenerating ? (
                <button
                  type="button"
                  className="send"
                  aria-label={t("Arrêter")}
                  onClick={() => void chat.stop()}
                >
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button
                  className="send"
                  disabled={!canSend}
                  aria-label={t("Envoyer")}
                >
                  <ArrowUp size={21} />
                </button>
              )}
            </div>
          </form>
        )}
        {(error || chat.error) && (
          <Failure error={error || chat.error!.message} />
        )}
        {idle && home?.displayAgentsSelectionPanel && choices.length > 0 && (
          <section>
            <h2>{home.textAgentsHomePage || t("Nos agents")}</h2>
            <div className="cards">
              {choices.map((a) => (
                <button className="card" key={a.id} onClick={() => pick(a.id)}>
                  <i>
                    <SymbolIcon name={a.icon} url={a.iconUrl} />
                  </i>
                  {agentName(a)}
                </button>
              ))}
            </div>
          </section>
        )}
        <small className="fineprint">
          {t(
            "L’IA peut faire des erreurs. Vérifiez les informations importantes.",
          )}
        </small>
      </div>
      {feedbackMessage && (
        <FeedbackPanel
          key={feedbackMessage.id}
          message={{
            ...feedbackMessage,
            feedback: reports[feedbackMessage.id] ?? feedbackMessage.feedback,
          }}
          close={() => openFeedback(undefined)}
          saved={(details) => {
            setReports({ ...reports, [feedbackMessage.id]: details });
            openFeedback(undefined);
          }}
        />
      )}
      {picker && (
        <Modal title={t("Choisir un agent")} close={() => setPicker(false)}>
          {groups.length > 1 && (
            <label>
              {t("Groupe d’agents")}
              <select
                value={group?.permissionId}
                onChange={(event) => {
                  const next = groups.find(
                    (g) => g.permissionId === event.target.value,
                  );
                  chooseGroup(next?.permissionId);
                  select(next?.defaultAgentId);
                  mention(null);
                }}
              >
                {groups.map((g) => (
                  <option
                    key={g.permissionId}
                    value={g.permissionId}
                    disabled={
                      files.length > 0 &&
                      !config.permissions.find((p) => p.id === g.permissionId)
                        ?.fileAttachmentsEnabled
                    }
                  >
                    {g.displayName || g.permissionName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choices.map((a) => (
            <button
              key={a.id}
              className="choice"
              aria-pressed={a.id === agent?.id}
              onClick={() => pick(a.id)}
            >
              <SymbolIcon name={a.icon} url={a.iconUrl} />
              {agentName(a)}
              {agent?.id === a.id && <Check size={17} />}
            </button>
          ))}
        </Modal>
      )}
      {video && docUrl && (
        <Modal
          title={welcome?.welcomeVideoTitle || t("Bienvenue")}
          close={() => {
            showVideo(false);
            if (anonymous) onVideoSeen();
            else if (!videoSeen)
              void client.portal
                .dismissWelcomeVideo()
                .then(onVideoSeen)
                .catch((e) => setError(e.message));
          }}
        >
          <WelcomeVideo url={docUrl} />
          <a href={docUrl} rel="noreferrer" target="_blank">
            {t("Ouvrir la vidéo")}
          </a>
        </Modal>
      )}
    </div>
  );
}
