import type { HttpClient } from "../api/HttpClient";
import type { AgoClient } from "./AgoClient";
import type { AgoMessage, SdkConfig, SdkWidgetStarter } from "./types";

import { AgoError } from "./errors";
import {
  openVoiceSocket,
  type PortalVoiceCall,
  type PortalVoiceEvent,
  type PortalVoiceGrant,
} from "./PortalVoice";

const PORTAL = "/api/sdk/v1/portal";

export interface PortalAgent {
  id: string;
  name: string;
  displayName?: string;
  icon?: string;
  iconUrl?: string;
  order?: number;
  uiSelectable: boolean;
  isVoiceAgent: boolean;
}

export interface PortalHome {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    avatarUrl?: string;
    hasSeenWelcomeVideo: boolean;
  };
  agentGroups: Array<{
    permissionId: string;
    permissionName: string;
    displayName?: string;
    priority: number;
    color?: string;
    uiSelectable: boolean;
    defaultAgentId?: string;
    agents: PortalAgent[];
  }>;
  displayAgentsSelectionPanel: boolean;
  displayAgentsPanelInChat: boolean;
  textAgentsHomePage: string;
  config: SdkConfig;
}

interface RawHome {
  user: {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    avatar_url: string | null;
    has_seen_welcome_video: boolean;
  };
  agent_groups: Array<{
    permission_id: string;
    permission_name: string;
    display_name: string | null;
    permission_priority: number;
    permission_color: string | null;
    ui_selectable: boolean;
    default_agent_id: string | null;
    agents: Array<{
      id: string;
      name: string;
      display_name: string | null;
      icon: string | null;
      icon_url: string | null;
      order: number | null;
      ui_selectable: boolean;
      is_voice_agent: boolean;
    }>;
  }>;
  display_agents_selection_panel: boolean;
  display_agents_panel_in_chat: boolean;
  text_agents_home_page: string;
}

export interface KnowledgeLink {
  id: string;
  displayName: string;
  description: string;
  icon: string;
  url: string;
  isExternal: boolean;
}

export type KnowledgePageRequest = (
  | { linkId: string }
  | { documentId: string }
  | { sourceName: string; pageId: string }
) & { includeTree?: boolean };

export interface KnowledgeNode {
  id: string;
  title: string;
  pageId: string;
  sourcePath: string | null;
  children: KnowledgeNode[];
}

export interface KnowledgePage {
  id: string;
  title: string;
  pageId: string;
  sourceName: string;
  sourcePath: string | null;
  type: "markdown" | "openapi";
  content: string;
  relatedQuestions: string;
  breadcrumbsEnabled: boolean;
  tree: KnowledgeNode | null;
}

interface RawNode {
  id: string;
  title: string;
  page_id: string;
  source_path?: string | null;
  children: RawNode[];
}

function mapNode(node: RawNode): KnowledgeNode {
  return {
    id: node.id,
    title: node.title,
    pageId: node.page_id,
    sourcePath: node.source_path ?? null,
    children: node.children.map(mapNode),
  };
}

export interface PortalConversationState {
  isOwner: boolean;
  provenance?: { source: string; externalId: string };
  readOnly: boolean;
  /** Message ID to share ID, for restoring the share button. */
  shares: Record<string, string>;
  inheritedMessageIds: string[];
  ticket: {
    id: string;
    subject: string | null;
    url: string;
    isAutoCreated: boolean;
  } | null;
  allowedToCreateTicket: boolean;
  messageIfNotAllowed: string;
  satisfaction: {
    requestId: string;
    messageId: string;
    state: "pending" | "show_form";
    question: string | null;
    options: string[];
    responseType: string | null;
    helperText: string | null;
    noAction: string | null;
  } | null;
}

export interface ShareLink {
  id: string;
  path: string;
}

/** A read-only excerpt. Its ID is a share ID, never a conversation ID. */
export interface SharedConversation {
  id: string;
  title: string;
  createdAt: Date | null;
  messages: Array<{
    id: string;
    role: "user" | "assistant" | "voice";
    content: string;
    createdAt: Date | null;
    usedSpeechToText: boolean;
    agent: {
      id: string;
      name: string;
      displayName: string | null;
      icon: string | null;
      customIcon: string | null;
    } | null;
  }>;
}

/** Uses the chat identity and language. Visitors can read permitted knowledge items and record link clicks. */
export type Portal = Pick<PortalClient, keyof PortalClient>;

export class PortalClient {
  constructor(private readonly client: AgoClient) {}

  private get http(): HttpClient {
    return this.client.getHttp();
  }

  async getHome(): Promise<PortalHome> {
    const [home, config] = await Promise.all([
      this.http.get<RawHome>(PORTAL),
      this.client.getConfig(),
    ]);
    const { user } = home;
    return {
      config,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        avatarUrl: user.avatar_url ?? undefined,
        hasSeenWelcomeVideo: user.has_seen_welcome_video,
      },
      agentGroups: home.agent_groups.map((group) => ({
        permissionId: group.permission_id,
        permissionName: group.permission_name,
        displayName: group.display_name ?? undefined,
        priority: group.permission_priority,
        color: group.permission_color ?? undefined,
        uiSelectable: group.ui_selectable,
        defaultAgentId: group.default_agent_id ?? undefined,
        agents: group.agents.map((agent) => ({
          id: agent.id,
          name: agent.name,
          displayName: agent.display_name ?? undefined,
          icon: agent.icon ?? undefined,
          iconUrl: agent.icon_url ?? undefined,
          order: agent.order ?? undefined,
          uiSelectable: agent.ui_selectable,
          isVoiceAgent: agent.is_voice_agent,
        })),
      })),
      displayAgentsSelectionPanel: home.display_agents_selection_panel,
      displayAgentsPanelInChat: home.display_agents_panel_in_chat,
      textAgentsHomePage: home.text_agents_home_page,
    };
  }

  dismissWelcomeVideo(): Promise<void> {
    return this.http.post(`${PORTAL}/welcome-video/dismiss`);
  }

  async getStarter(id: string): Promise<SdkWidgetStarter> {
    const starter = await this.http.get<{
      id: string;
      initial_message: string;
      agent_id: string | null;
    }>(`${PORTAL}/starters/${encodeURIComponent(id)}`);
    return {
      id: starter.id,
      message: starter.initial_message,
      agentId: starter.agent_id ?? undefined,
    };
  }

  /** Accept a card from the home screen or resolve a /?starter= link. */
  async startConversation(
    starter: SdkWidgetStarter | string,
  ): Promise<AgoMessage> {
    const card =
      typeof starter === "string" ? await this.getStarter(starter) : starter;
    return this.client.sendMessage(card.message, {
      starterId: card.id,
      agentId: card.agentId,
    });
  }

  async getKnowledgeHome(): Promise<KnowledgeLink[]> {
    const links = await this.http.get<
      Array<{
        id: string;
        display_name: string;
        description: string;
        icon: string;
        url: string;
        is_external: boolean;
      }>
    >(`${PORTAL}/knowledge`);
    return links.map((link) => ({
      id: link.id,
      displayName: link.display_name,
      description: link.description,
      icon: link.icon,
      url: link.url,
      isExternal: link.is_external,
    }));
  }

  async getKnowledgePage(
    request: KnowledgePageRequest,
  ): Promise<KnowledgePage> {
    const query = new URLSearchParams();
    if ("linkId" in request) {
      query.set("link_id", request.linkId);
    } else if ("documentId" in request) {
      query.set("document_id", request.documentId);
    } else {
      query.set("source_name", request.sourceName);
      query.set("page_id", request.pageId);
    }
    if (request.includeTree === false) query.set("include_tree", "false");
    const page = await this.http.get<{
      id: string;
      title: string;
      page_id: string;
      type?: KnowledgePage["type"];
      source_path?: string | null;
      source_name: string;
      content: string | null;
      related_questions: string | null;
      breadcrumbs_enabled: boolean;
      tree: RawNode | null;
    }>(`${PORTAL}/knowledge/page?${query}`);
    return {
      id: page.id,
      title: page.title,
      pageId: page.page_id,
      sourceName: page.source_name,
      type: page.type ?? "markdown",
      sourcePath: page.source_path ?? null,
      content: page.content ?? "",
      relatedQuestions: page.related_questions ?? "",
      breadcrumbsEnabled: page.breadcrumbs_enabled,
      tree: page.tree && mapNode(page.tree),
    };
  }

  recordKnowledgeClick(linkId: string): Promise<void> {
    return this.http.post(
      `${PORTAL}/knowledge/links/${encodeURIComponent(linkId)}/clicks`,
      undefined,
      { keepalive: true },
    );
  }

  recordSourceClick(messageId: string, documentId: string): Promise<void> {
    return this.http.post(
      `${PORTAL}/messages/${encodeURIComponent(messageId)}/sources/${encodeURIComponent(documentId)}/clicks`,
      undefined,
      { keepalive: true },
    );
  }

  createShare(messageId: string): Promise<ShareLink> {
    return this.http.post(
      `${PORTAL}/messages/${encodeURIComponent(messageId)}/share`,
    );
  }

  async getConversationState(
    conversationId: string,
  ): Promise<PortalConversationState> {
    const state = await this.http.get<{
      is_owner: boolean;
      provenance?: { source: string; external_id: string } | null;
      read_only: boolean;
      shares: Record<string, string>;
      inherited_message_ids: string[];
      ticket: {
        id: string;
        subject: string | null;
        url: string;
        is_auto_created: boolean;
      } | null;
      allowed_to_create_ticket: boolean;
      message_if_not_allowed: string;
      satisfaction: {
        request_id: string;
        message_id: string;
        state: "pending" | "show_form";
        question: string | null;
        options: string[];
        response_type: string | null;
        helper_text: string | null;
        no_action: string | null;
      } | null;
    }>(`${PORTAL}/conversations/${encodeURIComponent(conversationId)}`);
    const { ticket, satisfaction } = state;
    return {
      isOwner: state.is_owner,
      provenance: state.provenance
        ? { source: state.provenance.source, externalId: state.provenance.external_id }
        : undefined,
      readOnly: state.read_only,
      shares: state.shares,
      inheritedMessageIds: state.inherited_message_ids,
      allowedToCreateTicket: state.allowed_to_create_ticket,
      messageIfNotAllowed: state.message_if_not_allowed,
      ticket: ticket && {
        id: ticket.id,
        subject: ticket.subject,
        url: ticket.url,
        isAutoCreated: ticket.is_auto_created,
      },
      satisfaction: satisfaction && {
        requestId: satisfaction.request_id,
        messageId: satisfaction.message_id,
        state: satisfaction.state,
        question: satisfaction.question,
        options: satisfaction.options,
        responseType: satisfaction.response_type,
        helperText: satisfaction.helper_text,
        noAction: satisfaction.no_action,
      },
    };
  }

  submitSatisfaction(
    requestId: string,
    response: "yes" | "neutral" | "no",
  ): Promise<void> {
    return this.http.post(
      `${PORTAL}/satisfaction/${encodeURIComponent(requestId)}`,
      { response },
    );
  }

  /** Exchange the current identity for a single-use voice WebSocket grant. */
  async createVoiceSession(
    agentId: string,
    conversationId?: string,
  ): Promise<PortalVoiceGrant> {
    const grant = await this.http.post<{
      token: string;
      ws_url: string;
      conversation_id: string | null;
    }>(`${PORTAL}/voice/sessions`, {
      agent_id: agentId,
      conversation_id: conversationId,
    });
    return {
      token: grant.token,
      wsUrl: grant.ws_url,
      conversationId: grant.conversation_id,
    };
  }

  private voice?: PortalVoiceCall;
  private voiceGeneration = 0;

  /** Opens a single call. Your app supplies capture and playback on its platform. */
  async connectVoice(options: {
    agentId: string;
    conversationId?: string;
    onEvent: (event: PortalVoiceEvent) => void;
  }): Promise<PortalVoiceCall> {
    this.disconnectVoice();
    const generation = this.voiceGeneration;
    const grant = await this.createVoiceSession(
      options.agentId,
      options.conversationId,
    );
    if (generation !== this.voiceGeneration) {
      throw new AgoError("Voice connection cancelled.", "voice_cancelled");
    }
    this.voice = openVoiceSocket(grant, options.onEvent);
    return this.voice;
  }

  disconnectVoice(): void {
    this.voiceGeneration++;
    const call = this.voice;
    this.voice = undefined;
    call?.close();
  }

  async getShare(shareId: string): Promise<SharedConversation> {
    const share = await this.http.get<{
      id: string;
      title: string | null;
      creation_date: string | null;
      messages: Array<{
        id: string;
        role: SharedConversation["messages"][number]["role"];
        content: string | null;
        createdAt: string | null;
        used_speech_to_text: boolean;
        agent: SharedConversation["messages"][number]["agent"];
      }>;
    }>(`${PORTAL}/shares/${encodeURIComponent(shareId)}`);
    return {
      id: share.id,
      title: share.title ?? "",
      createdAt: share.creation_date ? new Date(share.creation_date) : null,
      messages: share.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content ?? "",
        createdAt: message.createdAt ? new Date(message.createdAt) : null,
        usedSpeechToText: message.used_speech_to_text,
        agent: message.agent,
      })),
    };
  }

  /** Record an export made by your UI, optionally from a shared transcript. */
  recordExport(messageId: string, shareId?: string): Promise<void> {
    return this.http.post(
      `${PORTAL}/messages/${encodeURIComponent(messageId)}/exports`,
      { share_id: shareId },
    );
  }
}
