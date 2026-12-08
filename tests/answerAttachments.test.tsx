import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { createApp, defineComponent, h, nextTick } from "vue";
import { AgoClient } from "../src/client/AgoClient";
import type { AgoMessage, ToolCallData } from "../src/client/types";
import { SSEHandler } from "../src/streaming/SSEHandler";
import { Message } from "../src/react/components/Message";
import { AgoProvider } from "../src/react/context/AgoContext";
import { useMessages } from "../src/react/hooks/useMessages";
import { useMessages as useVueMessages } from "../src/vue/composables/useMessages";
import { AgoService } from "../src/angular/ago.service";
import { renderMessage } from "../src/widget/renderMessage";
import { renderEmbedMessage } from "../src/widget/renderEmbedMessage";
import { runningToolProgress } from "../src/widget/toolCallLabels";
import { createMockClient } from "../src/testing/createMockClient";
import { mountChatWidget } from "../src/widget/createChatWidget";
import { createFakeServer, type FakeServer } from "./helpers/sseServer";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A generated image as the backend serializes it on the DONE frame. */
const RAW_IMAGE = {
  id: "att-1",
  name: "generated-image.jpeg",
  content_type: "image/jpeg",
  file_size: 330553,
  uploaded_at: "2026-12-08T17:40:00+00:00",
  file_url: "https://files.example.com/generated-image.jpeg?sig=1",
  is_safe_image: true,
};

const IMAGE = {
  id: "att-1",
  name: "generated-image.jpeg",
  contentType: "image/jpeg",
  fileSize: 330553,
  url: "https://files.example.com/generated-image.jpeg?sig=1",
  isSafeImage: true,
};

function streamOf(frames: Array<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  const body = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    }),
  );
}

function answer(overrides: Partial<AgoMessage> = {}): AgoMessage {
  return {
    id: "m1",
    conversationId: "c1",
    content: "Here is your terrace.",
    role: "assistant",
    status: "DONE",
    createdAt: new Date(0),
    ...overrides,
  };
}

function imageTool(status: string): ToolCallData {
  return {
    id: "tc-1",
    type: status === "running" ? "progress_indicator" : "status_message",
    status,
    toolName: "visuel",
    toolDisplayName: "Visual",
    toolType: "ago_image_generation",
    messageId: "m1",
    conversationId: "c1",
  };
}

const classicOpts = {
  isLast: true,
  isLastOfBlock: true,
  bubbleStyle: "default" as const,
  showAgentName: false,
  agentBubble: false,
  followUpEnabled: false,
};

const embedOpts = {
  isLast: true,
  followUpEnabled: false,
  agentRowTinted: false,
  agentRowTextTinted: false,
  labels: { errorTitle: "Error", errorDescription: "Try again." },
};

// ─────────────────────────────────────────────────────────────────
// Stream parsing
// ─────────────────────────────────────────────────────────────────

describe("SSEHandler: attachments on the DONE frame", () => {
  it("maps the DONE frame's attachments onto the answer, for answer-complete and complete", async () => {
    const onAnswerComplete = vi.fn();
    const onComplete = vi.fn();
    const handler = new SSEHandler({ onAnswerComplete, onComplete });

    const message = await handler.processStream(
      streamOf([
        { content: "Here", message_id: "m1", thread: { id: "c1" } },
        { status: "DONE", message_id: "m1", thread: { id: "c1" }, attachments: [RAW_IMAGE] },
        { follow_up_replies: ["Another tile?"], message_id: "m1", thread: { id: "c1" } },
      ]),
    );

    expect(message.attachments).toEqual([IMAGE]);
    expect(onAnswerComplete.mock.calls[0][0].attachments).toEqual([IMAGE]);
    // The follow-up frame has no `attachments` key: it leaves them alone.
    expect(onComplete.mock.calls[0][0].attachments).toEqual([IMAGE]);
  });

  it("leaves attachments absent when the DONE frame has none", async () => {
    const handler = new SSEHandler({});
    const message = await handler.processStream(
      streamOf([
        { content: "Hi", message_id: "m1", thread: { id: "c1" } },
        { status: "DONE", message_id: "m1", thread: { id: "c1" } },
      ]),
    );
    expect("attachments" in message).toBe(false);
  });

  it("ignores attachments on a background agent's frame and on another message's frame", async () => {
    const handler = new SSEHandler({});
    const message = await handler.processStream(
      streamOf([
        { content: "Hi", message_id: "m1", thread: { id: "c1" } },
        {
          status: "DONE",
          message_id: "m1",
          thread: { id: "c1" },
          background_agent: { state: "running" },
          attachments: [RAW_IMAGE],
        },
        { status: "DONE", message_id: "other", thread: { id: "c1" }, attachments: [RAW_IMAGE] },
      ]),
    );
    expect(message.attachments).toBeUndefined();
  });

  it("keeps a null file_url and an unsafe verdict as they are", async () => {
    const handler = new SSEHandler({});
    const message = await handler.processStream(
      streamOf([
        { content: "Hi", message_id: "m1", thread: { id: "c1" } },
        {
          status: "DONE",
          message_id: "m1",
          thread: { id: "c1" },
          attachments: [{ ...RAW_IMAGE, file_url: null, is_safe_image: false }],
        },
      ]),
    );
    expect(message.attachments?.[0]).toMatchObject({ url: undefined, isSafeImage: false });
  });
});

// ─────────────────────────────────────────────────────────────────
// Conversation state
// ─────────────────────────────────────────────────────────────────

describe("conversation: attachments land on the answer", () => {
  let server: FakeServer;
  beforeEach(() => {
    server = createFakeServer();
    vi.stubGlobal("fetch", server.fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("puts the answer's attachments on the assistant message and leaves the user's upload alone", async () => {
    const client = new AgoClient({ baseUrl: "https://x.example.com", agent: "a" });
    const conversation = client.conversation("c1");
    const photo = new File(["x"], "terrace.png", { type: "image/png" });
    const listener = vi.fn();
    conversation.subscribe(listener);

    const sent = conversation.sendMessage("Show me the new tiles", { files: [photo] });
    await vi.waitFor(() => expect(server.streams.length).toBe(1));
    const stream = server.streams[0];
    stream.push({ message_id: "m1", thread: { id: "c1" }, status: "IN_PROGRESS" });
    stream.push({ content: "Here is your terrace.", message_id: "m1", thread: { id: "c1" } });
    stream.push({ status: "DONE", message_id: "m1", thread: { id: "c1" }, attachments: [RAW_IMAGE] });
    stream.end();
    await sent;

    const { messages } = conversation.getSnapshot();
    const user = messages.find((m) => m.role === "user")!;
    const assistant = messages.find((m) => m.role === "assistant")!;
    expect(user.attachments).toHaveLength(1);
    expect(user.attachments![0]).toMatchObject({ name: "terrace.png", id: "local-0-terrace.png" });
    expect(assistant.id).toBe("m1");
    expect(assistant.attachments).toEqual([IMAGE]);
    // The snapshot changed, so subscribers (and the hooks built on them) re-render.
    expect(listener).toHaveBeenCalled();
  });

  it("keeps attachments already on the answer when a later final message has none", () => {
    const client = new AgoClient({ baseUrl: "https://x.example.com", agent: "a" });
    const conversation = client.conversation("c1");
    const turn = { id: "t1", messageId: "m1" };
    conversation._answerComplete(turn, answer({ attachments: [IMAGE] }));
    conversation._complete(turn, answer({ followUpReplies: ["More?"] }));
    expect(conversation.getMessages()[0].attachments).toEqual([IMAGE]);
  });

  it("shows the image again after a reload, from the conversation endpoint", async () => {
    server.onConversation = (id) => ({
      id,
      title: "Terrace",
      messages: [
        {
          id: "u1",
          content: "Show me",
          role: "user",
          status: "DONE",
          created_at: "2026-12-08T17:39:00Z",
          attachments: [{ ...RAW_IMAGE, id: "photo", name: "terrace.png" }],
        },
        {
          id: "m1",
          content: "Here is your terrace.",
          role: "assistant",
          status: "DONE",
          created_at: "2026-12-08T17:40:00Z",
          attachments: [RAW_IMAGE],
        },
      ],
    });
    const client = new AgoClient({ baseUrl: "https://x.example.com", agent: "a" });
    const loaded = await client.conversation("c1").load();
    const assistant = loaded.messages!.find((m) => m.role === "assistant")!;
    expect(assistant.attachments).toEqual([IMAGE]);

    // And it renders large, as the answer's content.
    const el = renderMessage(assistant, classicOpts);
    const img = el.querySelector<HTMLImageElement>("img.ago-message__image")!;
    expect(img.src).toBe(IMAGE.url);
    expect(img.style.maxHeight).toBe("28rem");
  });
});

// ─────────────────────────────────────────────────────────────────
// Rendering: vanilla widget
// ─────────────────────────────────────────────────────────────────

describe("widget renderMessage: files on an answer", () => {
  it("renders a safe image large, after the text, with the file name as alt and a link to open it", () => {
    const el = renderMessage(answer({ attachments: [IMAGE] }), classicOpts);
    const img = el.querySelector<HTMLImageElement>("img.ago-message__image")!;
    expect(img.alt).toBe("generated-image.jpeg");
    expect(img.style.maxWidth).toBe("100%");
    expect(img.style.maxHeight).toBe("28rem");
    expect(img.style.objectFit).toBe("contain");
    const link = img.closest("a")!;
    expect(link.className).toBe("ago-message__image-link");
    expect(link.target).toBe("_blank");
    expect(link.href).toBe(IMAGE.url);
    // The text comes first, the image after it.
    const children = Array.from(el.children);
    const text = el.querySelector(".ago-message__content")!;
    const files = el.querySelector(".ago-message__attachments")!;
    expect(children.indexOf(text)).toBeLessThan(children.indexOf(files));
  });

  it("keeps the user's uploads as thumbnails above their bubble", () => {
    const el = renderMessage(
      answer({ role: "user", content: "Show me", attachments: [IMAGE] }),
      classicOpts,
    );
    const img = el.querySelector<HTMLImageElement>("img")!;
    expect(img.style.maxWidth).toBe("180px");
    const children = Array.from(el.children);
    expect(children.indexOf(el.querySelector(".ago-message__attachments")!)).toBeLessThan(
      children.indexOf(el.querySelector(".ago-message__content")!),
    );
  });

  it("keeps the user's file chip readable on the messages area", () => {
    const el = renderMessage(
      answer({ role: "user", content: "Here", attachments: [{ ...IMAGE, url: undefined }] }),
      classicOpts,
    );
    const chip = el.querySelector<HTMLElement>(".ago-message__file")!;
    expect(chip.style.color).toContain("--ago-text-color");
  });

  it("shows a file chip, never an inline image, when the image is not marked safe", () => {
    const el = renderMessage(answer({ attachments: [{ ...IMAGE, isSafeImage: false }] }), classicOpts);
    expect(el.querySelector("img")).toBeNull();
    const chip = el.querySelector<HTMLAnchorElement>("a.ago-message__file")!;
    expect(chip.textContent).toContain("generated-image.jpeg");
  });

  it("shows a plain file chip without a preview when the URL is null", () => {
    const el = renderMessage(answer({ attachments: [{ ...IMAGE, url: undefined }] }), classicOpts);
    expect(el.querySelector("img")).toBeNull();
    const chip = el.querySelector(".ago-message__file")!;
    expect(chip.tagName).toBe("DIV");
    expect(chip.textContent).toContain("generated-image.jpeg");
  });
});

describe("widget renderEmbedMessage: files on an answer", () => {
  it("renders a safe image large after the answer text", () => {
    const el = renderEmbedMessage(answer({ attachments: [IMAGE] }), embedOpts);
    const img = el.querySelector<HTMLImageElement>("img.ago-message__image")!;
    expect(img.alt).toBe("generated-image.jpeg");
    expect(img.style.maxHeight).toBe("28rem");
    expect(img.closest("a")!.className).toBe("ago-message__image-link");
    const body = el.querySelector(".ago-message__body")!;
    const parts = Array.from(body.children);
    expect(parts.indexOf(body.querySelector(".ago-message__markdown")!)).toBeLessThan(
      parts.indexOf(body.querySelector(".ago-message__attachments")!),
    );
  });

  it("keeps the user's uploads as small previews", () => {
    const el = renderEmbedMessage(
      answer({ role: "user", content: "Show me", attachments: [IMAGE] }),
      embedOpts,
    );
    expect(el.querySelector<HTMLImageElement>("img")!.style.height).toBe("128px");
  });

  it("shows a file chip when the image is unsafe or has no URL", () => {
    for (const att of [{ ...IMAGE, isSafeImage: false }, { ...IMAGE, url: undefined }]) {
      const el = renderEmbedMessage(answer({ attachments: [att] }), embedOpts);
      expect(el.querySelector("img")).toBeNull();
      expect(el.querySelector(".ago-message__file")!.textContent).toContain("generated-image.jpeg");
    }
  });
});

// ─────────────────────────────────────────────────────────────────
// Progress while the image is generated
// ─────────────────────────────────────────────────────────────────

describe("progress while the image generation tool runs", () => {
  const writing = (status: string, extra: Partial<AgoMessage> = {}) =>
    answer({ content: "", status: "IN_PROGRESS", toolCalls: [imageTool(status)], ...extra });

  it("reports the running image tool, and nothing once it is done, failed, or the answer ended", () => {
    expect(runningToolProgress(writing("running"))).toMatchObject({
      label: "generatingImage",
      preview: "image",
    });
    expect(runningToolProgress(writing("done"))).toBeNull();
    expect(runningToolProgress(writing("error"))).toBeNull();
    expect(runningToolProgress(writing("running", { status: "DONE" }))).toBeNull();
    expect(runningToolProgress(writing("running", { status: "CANCELED" }))).toBeNull();
    // A tool type without a progress entry shows nothing.
    expect(
      runningToolProgress(answer({ status: "IN_PROGRESS", toolCalls: [{ ...imageTool("running"), toolType: "toString" }] })),
    ).toBeNull();
  });

  it("widget: shows the line and an image placeholder instead of the dots, then removes them", () => {
    const el = renderMessage(writing("running"), {
      ...classicOpts,
      toolCallLabels: { generatingImage: "Création de l'image…" },
    });
    const progress = el.querySelector(".ago-message__tool-progress")!;
    expect(progress.getAttribute("role")).toBe("status");
    expect(progress.textContent).toContain("Création de l'image…");
    expect(progress.querySelector(".ago-message__image-skeleton")).not.toBeNull();
    expect(el.querySelector(".ago-message__content")).toBeNull();

    const done = renderMessage(writing("done"), classicOpts);
    expect(done.querySelector(".ago-message__tool-progress")).toBeNull();
  });

  it("bubble widget: shows the line in place of the text skeleton", () => {
    const el = renderEmbedMessage(writing("running"), embedOpts);
    expect(el.querySelector(".ago-message__tool-progress")!.textContent).toContain(
      "Creating the image…",
    );
    expect(el.querySelector(".ago-message__skeleton")).toBeNull();
    const failed = renderEmbedMessage(writing("error"), embedOpts);
    expect(failed.querySelector(".ago-message__tool-progress")).toBeNull();
  });

  it("React <Message>: shows the line while the tool runs", () => {
    const html = renderToStaticMarkup(<Message message={writing("running")} />);
    expect(html).toContain("ago-message__tool-progress");
    expect(html).toContain("Creating the image…");
    expect(html).toContain("ago-message__image-skeleton");
    expect(renderToStaticMarkup(<Message message={writing("done")} />)).not.toContain(
      "ago-message__tool-progress",
    );
  });
});

// ─────────────────────────────────────────────────────────────────
// Rendering: React
// ─────────────────────────────────────────────────────────────────

describe("React <Message>: files on an answer", () => {
  function mount(message: AgoMessage): HTMLElement {
    const container = document.createElement("div");
    act(() => {
      createRoot(container).render(<Message message={message} />);
    });
    return container;
  }

  it("renders a safe image large after the text, opening in a new tab", () => {
    const el = mount(answer({ attachments: [IMAGE] }));
    const img = el.querySelector<HTMLImageElement>("img.ago-message__image")!;
    expect(img.alt).toBe("generated-image.jpeg");
    expect(img.style.maxHeight).toBe("28rem");
    expect(img.style.maxWidth).toBe("100%");
    const link = img.closest("a")!;
    expect(link.className).toBe("ago-message__image-link");
    expect(link.target).toBe("_blank");
    const root = el.firstElementChild!;
    const parts = Array.from(root.children);
    expect(parts.indexOf(root.querySelector(".ago-message__content")!)).toBeLessThan(
      parts.indexOf(root.querySelector(".ago-message__attachments")!),
    );
  });

  it("keeps the user's uploads as thumbnails", () => {
    const el = mount(answer({ role: "user", content: "Show me", attachments: [IMAGE] }));
    expect(el.querySelector<HTMLImageElement>("img")!.style.maxWidth).toBe("180px");
  });

  it("shows a file chip when the image is unsafe or has no URL", () => {
    const unsafe = mount(answer({ attachments: [{ ...IMAGE, isSafeImage: false }] }));
    expect(unsafe.querySelector("img")).toBeNull();
    expect(unsafe.querySelector("a.ago-message__file")).not.toBeNull();
    const noUrl = mount(answer({ attachments: [{ ...IMAGE, url: undefined }] }));
    expect(noUrl.querySelector("img")).toBeNull();
    expect(noUrl.querySelector("div.ago-message__file")!.textContent).toContain(
      "generated-image.jpeg",
    );
  });
});

// ─────────────────────────────────────────────────────────────────
// Hooks and services
// ─────────────────────────────────────────────────────────────────

describe("useMessages, Vue useMessages and AgoService expose the answer's attachments", () => {
  it("React: the running image tool lands on the streaming bubble, then the final message brings the image", async () => {
    const client = createMockClient();
    let messages: AgoMessage[] = [];
    function Harness() {
      messages = useMessages().messages;
      return null;
    }
    const container = document.createElement("div");
    await act(async () => {
      createRoot(container).render(
        <AgoProvider client={client}>
          <Harness />
        </AgoProvider>,
      );
    });

    await act(async () => {
      client.__emitEvent("message:start", { conversationId: "c1", messageId: "m1" });
      client.__emitEvent("toolCall:received", imageTool("running"));
    });
    expect(runningToolProgress(messages[0])).not.toBeNull();

    await act(async () => {
      client.__emitEvent("message:complete", answer({ attachments: [IMAGE], toolCalls: [imageTool("done")] }));
    });
    expect(messages[0].attachments).toEqual([IMAGE]);
    expect(runningToolProgress(messages[0])).toBeNull();
  });

  it("Vue: the completed answer carries its attachments", async () => {
    const client = createMockClient();
    let state!: ReturnType<typeof useVueMessages>;
    createApp(
      defineComponent({
        setup() {
          state = useVueMessages({ client });
          return () => h("span");
        },
      }),
    ).mount(document.createElement("div"));
    client.__emitEvent("message:complete", answer({ attachments: [IMAGE] }));
    await nextTick();
    expect(state.messages.value[0].attachments).toEqual([IMAGE]);
  });

  it("Angular: messages$ carries the attachments and toolCalls$ the running tool", () => {
    const service = new AgoService({ baseUrl: "https://test.useago.com" });
    const messages: AgoMessage[] = [];
    const calls: ToolCallData[] = [];
    const a = service.messages$.subscribe({ next: (m) => messages.push(m) });
    const b = service.toolCalls$.subscribe({ next: (c) => calls.push(c) });
    const emitter = (
      service.getClient() as unknown as { eventEmitter: { emit: (e: string, p: unknown) => void } }
    ).eventEmitter;
    emitter.emit("toolCall:received", imageTool("running"));
    emitter.emit("message:complete", answer({ attachments: [IMAGE] }));
    expect(calls[0].toolType).toBe("ago_image_generation");
    expect(messages[0].attachments).toEqual([IMAGE]);
    a.unsubscribe();
    b.unsubscribe();
    service.destroy();
  });
});

// ─────────────────────────────────────────────────────────────────
// Widget end to end (mock client)
// ─────────────────────────────────────────────────────────────────

describe("mountChatWidget: generated image", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ count: 0, items: [] }) })),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  for (const placement of ["inline", "bubble"] as const) {
    it(`${placement}: shows the progress while the tool runs, then the image without a reload`, async () => {
      let resolve!: (m: AgoMessage) => void;
      const client = createMockClient({
        overrides: {
          sendMessage: () => new Promise<AgoMessage>((r) => (resolve = r)),
        },
      });
      const root = document.createElement("div");
      document.body.appendChild(root);
      const widget = mountChatWidget(root, {
        client,
        placement,
        ...(placement === "bubble" ? { defaultOpen: true } : {}),
      } as Parameters<typeof mountChatWidget>[1]);

      const sending = widget.sendMessage("Show me the new tiles");
      client.__emitEvent("message:start", { conversationId: "c1", messageId: "m1" });
      client.__emitEvent("toolCall:received", imageTool("running"));
      await new Promise((r) => setTimeout(r, 0));
      expect(root.querySelector(".ago-message__tool-progress")!.textContent).toContain(
        "Creating the image…",
      );

      const final = answer({ attachments: [IMAGE], toolCalls: [imageTool("done")] });
      client.__emitEvent("message:complete", final);
      resolve(final);
      await sending;
      await new Promise((r) => setTimeout(r, 0));
      expect(root.querySelector(".ago-message__tool-progress")).toBeNull();
      const img = root.querySelector<HTMLImageElement>(".ago-message--assistant img.ago-message__image")!;
      expect(img.src).toBe(IMAGE.url);
      widget.destroy();
    });
  }
});
