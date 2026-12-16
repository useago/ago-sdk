// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgoClient } from "../src/client/AgoClient";

const baseUrl = "https://portal.example.org";
const api = baseUrl + "/api/sdk/v1";
const json = (body: unknown) => Response.json(body);
const accepted = () => new Response(null, { status: 204 });
const answer = () =>
  new Response(
    'data: {"message_id":"answer","thread":{"id":"new-thread"},"agent":{"id":"agent","name":"support","displayName":"Help"}}\n\n' +
      'data: {"knowledge_sources":[{"knowledge_document":{"id":"document","title":"Guide","internal_link_url":"/docs/guide/a"}}]}\n\n' +
      'data: {"status":"DONE","content":"Hello"}\n\n',
    { headers: { "Content-Type": "text/event-stream" } },
  );

describe("signed-in client portal", () => {
  const request =
    vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  let client: AgoClient;

  beforeEach(() => {
    client = new AgoClient({
      baseUrl,
      fetch: request,
      language: "fr",
      userJwt: "old",
    });
  });

  afterEach(() => {
    client.destroy();
    request.mockReset();
  });

  it("keeps a send error when an earlier history request succeeds", async () => {
    const source = client.conversation("source");
    let finish!: (response: Response) => void;
    request
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "validation_error", message: "Refused" } },
          { status: 422 },
        ),
      );
    const history = source.load();
    await expect(source.sendMessage("Hello")).rejects.toThrow("Refused");
    finish(json({ id: "source", messages: [] }));
    await history;
    expect(source.getSnapshot().error?.message).toContain("Refused");
  });

  it("moves only the redirected turn to the copy and leaves the source intact", async () => {
    const source = client.conversation("source");
    request.mockResolvedValueOnce(
      json({
        id: "source",
        messages: [{ id: "old", role: "user", content: "Public" }],
      }),
    );
    await source.load();
    request
      .mockResolvedValueOnce(
        new Response(
          [
            {
              conversation_forked: { from: "source", to: "copy" },
              thread: { id: "copy" },
            },
            {
              message_id: "a",
              thread: { id: "copy" },
              content: "Private",
              status: "DONE",
            },
          ]
            .map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n")
            .join(""),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      )
      .mockResolvedValueOnce(
        json({
          id: "copy",
          messages: [
            { id: "inherited", role: "user", content: "Public" },
            { id: "private", role: "user", content: "Private question" },
            { id: "a", role: "assistant", content: "Private" },
          ],
        }),
      );
    const snapshots: string[][] = [];
    const off = source.subscribe(() =>
      snapshots.push(source.getMessages().map((m) => m.content)),
    );
    const onLoaded = vi.fn();
    client.on("conversation:loaded", onLoaded);
    const result = await source.sendMessage("Private question");
    expect(onLoaded).not.toHaveBeenCalled();
    expect(result.conversationId).toBe("copy");
    expect(snapshots.flat()).not.toContain("Private");
    expect(source.getMessages().map((m) => m.content)).toEqual(["Public"]);
    expect(
      client
        .conversation("copy")
        .getMessages()
        .map((m) => m.id),
    ).toEqual(["inherited", "private", "a"]);
    off();
  });

  it("keeps the same author and tool payload in the stream and on replay", async () => {
    const external_agent = { type: "human", name: "Partner" };
    const call = {
      id: "op",
      tool_name: "invoice",
      type: "chart",
      tool_call_data: true,
      progress: 60,
      variant: "success",
      result: { values: [1] },
    };
    request
      .mockResolvedValueOnce(
        new Response(
          [
            { message_id: "a", thread: { id: "c" }, external_agent },
            call,
            { content: "Finished", status: "DONE" },
          ]
            .map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n")
            .join(""),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      )
      .mockResolvedValueOnce(
        json({
          id: "c",
          handoff: { state: "external" },
          messages: [
            {
              id: "a",
              role: "assistant",
              external_agent,
              tool_call_data: [call],
            },
          ],
        }),
      );
    for (const msg of [
      await client.sendMessage("Hi", { permissionId: "group" }),
      ...(await client.getMessages("c")),
    ]) {
      expect(msg.externalAgent).toEqual(external_agent);
      expect(msg.toolCalls?.[0]).toMatchObject({
        progress: 60,
        variant: "success",
        result: { values: [1] },
        type: "chart",
      });
    }
    expect(client.getHandoff("c")?.state).toBe("external");
    expect(
      JSON.parse(String(request.mock.calls[0][1].body)).permission_id,
    ).toBe("group");
    request.mockResolvedValueOnce(accepted()).mockResolvedValueOnce(accepted());
    await client.confirmToolCall("op");
    await client.rejectToolCall("second");
    expect(request.mock.calls.slice(-2).map(([url]) => url)).toEqual([
      api + "/tool-calls/op/confirm",
      api + "/tool-calls/second/reject",
    ]);
  });

  it("uses the current identity and combines the agent picker with chat settings", async () => {
    request
      .mockResolvedValueOnce(
        json({
          user: {
            id: "reader",
            first_name: "Reader",
            has_seen_welcome_video: false,
          },
          display_agents_selection_panel: true,
          agent_groups: [
            {
              permission_id: "group",
              default_agent_id: "agent",
              agents: [
                {
                  id: "agent",
                  display_name: "Help",
                  ui_selectable: true,
                  is_voice_agent: true,
                },
              ],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        json({
          permissions: [
            {
              id: "group",
              home_page: { welcome_video_url: "https://example.org/video" },
            },
          ],
          pre_chat_form_status: {
            form_required: true,
            form: {
              enabled: true,
              question_text: "Where?",
              options: [{ id: "a", label: "Help", permission_id: "group" }],
            },
          },
          incident_info_banners: [
            { title: "Offline", agent_ids: ["agent"], text_color: "#000" },
          ],
        }),
      );
    client.updateConfig({ userJwt: "fresh" });
    const home = await client.portal.getHome();
    expect(home).toMatchObject({
      user: { hasSeenWelcomeVideo: false, firstName: "Reader" },
      agentGroups: [
        {
          defaultAgentId: "agent",
          agents: [
            { displayName: "Help", uiSelectable: true, isVoiceAgent: true },
          ],
        },
      ],
      config: {
        permissions: [
          { homePage: { welcomeVideoUrl: "https://example.org/video" } },
        ],
        incidentInfoBanners: [{ agentIds: ["agent"], textColor: "#000" }],
        preChatFormStatus: {
          formRequired: true,
          form: {
            questionText: "Where?",
            options: [{ permissionId: "group" }],
          },
        },
      },
    });
    for (const [, init] of request.mock.calls) {
      expect(init.headers).toMatchObject({
        Authorization: "Bearer fresh",
        "Accept-Language": "fr",
      });
    }
    request
      .mockResolvedValueOnce(accepted())
      .mockResolvedValueOnce(
        json({ assigned_permission_id: "group", visitor_email_required: true }),
      );
    await client.portal.dismissWelcomeVideo();
    expect(await client.submitPreChatForm("a")).toEqual({
      assignedPermissionId: "group",
      visitorEmailRequired: true,
    });
    expect(JSON.parse(String(request.mock.calls.at(-1)?.[1].body))).toEqual({
      option_id: "a",
    });
  });

  it("keeps nested paths and reserved characters intact and follows child IDs without reloading the tree", async () => {
    request.mockResolvedValueOnce(
      json([
        {
          id: "link",
          display_name: "Aide",
          url: "/docs/help/a",
          is_external: false,
        },
      ]),
    );
    const [link] = await client.portal.getKnowledgeHome();
    expect(link).toMatchObject({ displayName: "Aide", isExternal: false });
    const page = {
      id: "root",
      source_name: "API & billing",
      page_id: "a/b?#c",
      title: "Root",
      type: "openapi",
      source_path: "/ref/api.json",
      content: "Body",
    };
    request.mockResolvedValueOnce(
      json({
        ...page,
        tree: {
          ...page,
          children: [{ id: "child", page_id: "a/b", children: [] }],
        },
      }),
    );
    const doc = await client.portal.getKnowledgePage({
      sourceName: page.source_name,
      pageId: page.page_id,
    });
    const url = new URL(request.mock.calls[1][0]);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      source_name: page.source_name,
      page_id: page.page_id,
    });
    expect(doc.type).toBe("openapi");
    expect(doc.sourcePath).toBe("/ref/api.json");
    expect(doc.tree?.sourcePath).toBe(doc.sourcePath);
    expect(doc.tree?.children[0].pageId).toBe("a/b");
    request.mockResolvedValueOnce(json({ ...page, tree: null }));
    await client.portal.getKnowledgePage({
      documentId: doc.tree!.children[0].id,
      includeTree: false,
    });
    expect(request.mock.calls[2][0]).toBe(
      api + "/portal/knowledge/page?document_id=child&include_tree=false",
    );
    request.mockResolvedValueOnce(accepted());
    await client.portal.recordKnowledgeClick(link.id);
    expect(request.mock.calls.at(-1)?.[1]).toMatchObject({
      method: "POST",
      keepalive: true,
    });
    request.mockResolvedValueOnce(json({ ...page, tree: null }));
    await client.portal.getKnowledgePage({ linkId: link.id });
    expect(request.mock.calls.at(-1)?.[0]).toBe(
      api + "/portal/knowledge/page?link_id=link",
    );
  });

  it("sends a starter through the ordinary stream and preserves agent branding and citation IDs on reload", async () => {
    request
      .mockResolvedValueOnce(
        json({ id: "starter", initial_message: "Question", agent_id: "agent" }),
      )
      .mockResolvedValueOnce(answer());
    const reply = await client.portal.startConversation("starter");
    const [, init] = request.mock.calls.find(([url]) =>
      url.endsWith("/messages"),
    )!;
    expect(JSON.parse(String(init.body))).toMatchObject({
      content: "Question",
      starter_id: "starter",
      agent_id: "agent",
    });
    expect(reply.agent?.displayName).toBe("Help");
    expect(reply.sources?.[0].documentId).toBe("document");
    request.mockResolvedValueOnce(
      json({
        id: reply.conversationId,
        messages: [
          {
            id: "answer",
            role: "assistant",
            content: "Hello",
            agent: { id: "agent", name: "support", display_name: "Help" },
            sources: [
              { id: "citation", document_id: "document", title: "Guide" },
            ],
            reaction: false,
            suggested_actions: {
              questions: [{ question: "Plan?", options: ["Free", "Pro"] }],
            },
            feedback: { reasons: ["inaccurate"], comment: "Cost" },
          },
        ],
      }),
    );
    const [saved] = await client.getMessages(reply.conversationId);
    expect(saved).toMatchObject({
      agent: { displayName: "Help" },
      reaction: false,
      suggestedActions: {
        questions: [{ question: "Plan?", options: ["Free", "Pro"] }],
      },
      feedback: { reasons: ["inaccurate"], comment: "Cost" },
      sources: [{ id: "citation", documentId: "document" }],
    });
  });

  it("replies from a share without treating it as the original conversation, including with attachments", async () => {
    request
      .mockResolvedValueOnce(json({ id: "link", path: "/share/link" }))
      .mockResolvedValueOnce(
        json({
          id: "link",
          messages: [
            {
              id: "cut",
              role: "assistant",
              content: "Text",
              createdAt: "2026-03-01T10:00:00Z",
            },
          ],
        }),
      );
    const link = await client.portal.createShare("cut");
    const shared = await client.portal.getShare(link.id);
    expect(shared.messages[0].createdAt).toEqual(
      new Date("2026-03-01T10:00:00Z"),
    );
    request.mockResolvedValueOnce(answer()).mockResolvedValueOnce(
      json({
        id: "new-thread",
        messages: [
          { id: "parent", role: "assistant", content: "Text" },
          { id: "question", role: "user", content: "Question" },
          { id: "answer", role: "assistant", content: "Hello" },
        ],
      }),
    );
    const reply = await client.sendMessage("Question", {
      shareOf: shared.id,
      permissionId: "group",
      files: [new File(["x"], "x.txt")],
      transcriptionIds: ["draft"],
    });
    const form = request.mock.calls.find(([url]) =>
      url.endsWith("/messages"),
    )![1].body as FormData;
    expect(form.get("permission_id")).toBe("group");
    expect(form.get("share_of")).toBe("link");
    expect(
      client
        .conversation(reply.conversationId)
        .getMessages()
        .map((m) => m.id),
    ).toEqual(["parent", "question", "answer"]);
    expect(form.has("conversation_id")).toBe(false);
    expect(form.get("transcription_ids")).toBe('["draft"]');
    expect(reply.conversationId).toBe("new-thread");
    request.mockResolvedValueOnce(accepted());
    await client.portal.recordExport("cut", shared.id);
    expect(JSON.parse(String(request.mock.calls.at(-1)?.[1].body))).toEqual({
      share_id: "link",
    });
  });

  it("restores outstanding satisfaction and ticket state and uses the voice grant for this thread", async () => {
    request
      .mockResolvedValueOnce(
        json({
          is_owner: true,
          shares: { answer: "link" },
          ticket: { id: "t", is_auto_created: false },
          satisfaction: {
            request_id: "question",
            message_id: "answer",
            state: "pending",
            response_type: "yes_no",
          },
        }),
      )
      .mockResolvedValueOnce(accepted())
      .mockResolvedValueOnce(
        json({
          ws_url: "wss://example.org",
          token: "short",
          conversation_id: "thread",
        }),
      );
    const state = await client.portal.getConversationState("thread");
    expect(state).toMatchObject({
      isOwner: true,
      ticket: { isAutoCreated: false },
      shares: { answer: "link" },
      satisfaction: { responseType: "yes_no" },
    });
    await client.portal.submitSatisfaction(state.satisfaction!.requestId, "no");
    expect(request.mock.calls[1][0]).toBe(
      api + "/portal/satisfaction/question",
    );
    const grant = await client.portal.createVoiceSession("agent", "thread");
    expect(grant).toEqual({
      wsUrl: "wss://example.org",
      token: "short",
      conversationId: "thread",
    });
  });
});

describe("portal voice transport", () => {
  class Socket {
    static OPEN = 1;
    static CLOSING = 2;
    static current: Socket;
    readyState = 0;
    onopen!: () => void;
    onclose!: () => void;
    onmessage!: (message: { data: string }) => void;
    send = vi.fn();
    close = vi.fn(() => {
      this.readyState = 3;
    });
    constructor(readonly url: string) {
      Socket.current = this;
    }
    receive(frame: unknown) {
      this.onmessage({ data: JSON.stringify(frame) });
    }
  }
  const grant = {
    token: "short",
    ws_url: "wss://voice.example.org",
    conversation_id: null,
  };
  afterEach(() => vi.unstubAllGlobals());

  it("binds to the conversation chosen by the server, sends only after ready and ends on destroy", async () => {
    vi.stubGlobal("WebSocket", Socket);
    const client = new AgoClient({ baseUrl, fetch: async () => json(grant) });
    const onEvent = vi.fn();
    const call = await client.portal.connectVoice({
      agentId: "voice",
      onEvent,
    });
    const socket = Socket.current;
    expect(socket.url).toBe(grant.ws_url);
    socket.readyState = 1;
    socket.onopen();
    expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({
      type: "auth",
      token: grant.token,
    });
    expect(call.sendAudio("AA==")).toBe(false);
    socket.receive({ type: "ready", threadId: "adopted" });
    expect(onEvent).toHaveBeenCalledWith({
      type: "ready",
      conversationId: "adopted",
      protocol: "realtime",
    });
    expect(call.sendAudio("AAA=")).toBe(true);
    expect(JSON.parse(socket.send.mock.calls[1][0])).toEqual({
      type: "audio",
      audio: "AAA=",
    });
    socket.receive({
      type: "persisted",
      role: "user",
      messageId: "m",
      threadId: "adopted",
      turnIndex: 1,
    });
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "persisted",
        conversationId: "adopted",
        messageId: "m",
      }),
    );
    client.destroy();
    socket.onclose();
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(JSON.parse(socket.send.mock.calls[2][0])).toEqual({ type: "end" });
    expect(onEvent).toHaveBeenCalledTimes(3);
    expect(onEvent).toHaveBeenLastCalledWith({
      type: "ended",
      reason: "client_end",
    });
    expect(call.sendAudio("AAA=")).toBe(false);
  });

  it("cancels a grant still being fetched at sign-out", async () => {
    const client = new AgoClient({ baseUrl, fetch: async () => json(grant) });
    const pending = client.portal.connectVoice({
      agentId: "voice",
      onEvent: vi.fn(),
    });
    client.destroy();
    await expect(pending).rejects.toMatchObject({ code: "voice_cancelled" });
  });

  it("renders a spoken user turn on the user's side", async () => {
    const client = new AgoClient({
      baseUrl,
      fetch: async () =>
        json({
          id: "c",
          messages: [{ id: "m", role: "voice", content: "Hello" }],
        }),
    });
    expect((await client.getMessages("c"))[0]).toMatchObject({
      role: "user",
      isVoiceMessage: true,
    });
    client.destroy();
  });
});
