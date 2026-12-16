import { expect, test, type Page } from "@playwright/test";
import { createServer, preview, type PreviewServer } from "vite";
import {
  createServer as httpServer,
  type IncomingHttpHeaders,
} from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let server: PreviewServer;
test.beforeAll(async () => {
  server = await preview({
    configFile: false,
    preview: { host: "localhost", port: 0, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});

async function setHostMetadata(page: Page, tags: string) {
  const app = server.resolvedUrls!.local[0];
  await page.route(app + "**", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace("<head>", "<head>" + tags),
    });
  });
}

async function openPortal(
  page: Page,
  options: {
    prechat?: boolean;
    knowledgeRequiresPrechat?: boolean;
    requireEmail?: boolean;
    readOnly?: boolean;
    retry?: boolean;
    answer?: Record<string, unknown>;
    state?: Record<string, unknown>;
    form?: Record<string, unknown>;
    marker?: boolean;
    groups?: boolean;
    voice?: boolean;
    banners?: boolean;
    video?: string;
  } = {},
) {
  const messages: Record<string, string>[] = [];
  const requests: string[] = [];
  const unexpected: string[] = [];
  const answer = {
    id: "answer",
    role: "assistant",
    content: "Ouvrez **Mon compte**.",
    status: "DONE",
    sources: [{ id: "source", document_id: "doc", title: "Guide du compte" }],
    ...options.answer,
  };
  const group = {
    permission_id: "group",
    default_agent_id: "a",
    ui_selectable: true,
    agents: [
      {
        id: "a",
        name: "Support",
        ui_selectable: true,
        is_voice_agent: options.voice,
      },
      { id: "b", name: "Facturation", ui_selectable: true },
    ],
  };
  const permission = {
    id: "group",
    home_page: {
      title: "Bienvenue",
      welcome_video_url: options.video,
      home_starters: [
        {
          id: "start",
          description: "Mes factures",
          initial_message: "Où sont mes factures ?",
          agent_id: "b",
        },
      ],
    },
    file_attachments_enabled: true,
    voice_enabled: options.voice,
    ticket_form: {
      id: "form",
      show_typology: false,
      show_priority: false,
      fields: [],
      ...options.form,
    },
  };
  let prechat = options.prechat;
  let requireEmail = options.requireEmail;
  let ticket = "";
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/sdk\/v1\//, "");
    requests.push(path + url.search);
    const json = (body: unknown) => route.fulfill({ json: body });
    const ok = () => route.fulfill({ status: 204 });
    switch (path) {
      case "portal":
        return json({
          user: {
            id: "reader",
            email: "test@example.org",
            first_name: "Alex",
            last_name: "Martin",
            has_seen_welcome_video: !options.video,
          },
          agent_groups: options.groups
            ? [
                group,
                {
                  ...group,
                  permission_id: "billing",
                  display_name: "Paiements",
                  default_agent_id: "b",
                  agents: [group.agents[1]],
                },
              ]
            : [group],
          display_agents_panel_in_chat: options.retry,
        });
      case "config":
        return json({
          permissions: [permission],
          visitor_email_required: requireEmail,
          incident_info_banners: options.banners
            ? [
                {
                  id: "b",
                  title: "Incident",
                  message: "[État du service](https://example.org/status)",
                  agent_ids: ["b"],
                },
              ]
            : [],
          pre_chat_form_status: prechat
            ? {
                form_required: true,
                form: {
                  enabled: true,
                  question_text: "Votre service ?",
                  options: [
                    { id: "help", label: "Assistance", permission_id: "group" },
                  ],
                },
              }
            : null,
        });
      case "visitor-email":
        requireEmail = false;
        return json({ email: req.postDataJSON().email });
      case "pre-chat-form/submit":
        prechat = false;
        return json({ assigned_permission_id: "group" });
      case "portal/welcome-video/dismiss":
        return ok();
      case "portal/knowledge":
        if (prechat && options.knowledgeRequiresPrechat) return json([]);
        return json([
          {
            id: "link",
            display_name: "Compte",
            description: "Ouvrir mon profil",
            is_external: false,
          },
        ]);
      case "portal/knowledge/page":
        return json({
          id: "doc",
          title: "Comment modifier mon compte ?",
          source_name: "Guide",
          page_id: "profil",
          content: "Sélectionnez **Profil**.",
          tree: {
            id: "guide",
            title: "Guide",
            page_id: "guide",
            children: [
              { id: "doc", title: "Profil", page_id: "profil", children: [] },
            ],
          },
        });
      case "portal/knowledge/links/link/clicks":
      case "messages/answer/feedback":
        return ok();
      case "conversations/unread":
        return json({ unread_count: 0 });
      case "conversations":
        return json({
          data: [
            {
              id: "previous",
              title: "Ancienne question",
              created_at: "2026-03-10T12:00:00Z",
            },
          ],
          has_more: false,
          total: 1,
        });
      case "portal/conversations/previous":
      case "portal/conversations/new":
        return json({
          is_owner: true,
          shares: {},
          read_only: options.readOnly ?? false,
          allowed_to_create_ticket: true,
          inherited_message_ids:
            path.endsWith("/new") &&
            messages.some((m) => m.share_of || m.fork_of)
              ? ["answer"]
              : [],
          ticket: ticket
            ? { id: "created", subject: "Assistance demandée" }
            : null,
          ...options.state,
        });
      case "conversations/previous":
      case "conversations/new":
        return json({
          id: path.split("/")[1],
          title: "Ma demande",
          messages:
            path === "conversations/new" &&
            messages.some((m) => m.share_of || m.fork_of)
              ? [
                  answer,
                  {
                    id: "asked",
                    role: "user",
                    content: "Suite",
                    status: "DONE",
                  },
                  {
                    id: "response",
                    role: "assistant",
                    content: "Voici la réponse.",
                    status: "DONE",
                  },
                ]
              : [
                  {
                    id: "old",
                    role: "user",
                    content: "Ancien message",
                    status: "DONE",
                  },
                  ...(options.marker
                    ? [
                        {
                          id: "evt",
                          role: "system",
                          content: JSON.stringify({ event: "handoff_ended" }),
                          status: "DONE",
                        },
                      ]
                    : []),
                  answer,
                ],
        });
      case "portal/messages/answer/share":
        return json({ id: "cut", path: "/share/cut" });
      case "portal/shares/cut":
        return json({ id: "cut", title: "Extrait", messages: [answer] });
      case "tickets":
        ticket = req.postData() || "";
        return json({ id: "created" });
      case "messages":
        const payload = req.postDataJSON();
        messages.push(payload);
        return route.fulfill({
          contentType: "text/event-stream",
          body:
            'data: {"message_id":"response","thread":{"id":"' +
            (payload.conversation_id || "new") +
            '"},"agent":{"id":"b","name":"Facturation"}}\n\n' +
            'data: {"content":"Voici la réponse.","status":"DONE"}\n\n',
        });
      default:
        unexpected.push(req.method() + " " + path);
        return route.fulfill({ status: 404 });
    }
  });
  await page.goto(server.resolvedUrls!.local[0]);
  return {
    messages,
    requests,
    unexpected,
    get ticket() {
      return ticket;
    },
  };
}

test("anonymous visits keep browser history and feedback without private portal requests", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const ids = new Set<string>();
  const credentials: string[] = [];
  await page.context().addCookies([
    {
      name: "host-session",
      value: "private",
      url: server.resolvedUrls!.local[0],
    },
  ]);
  page.on("request", (req) => {
    if (!req.url().includes("/api/sdk/v1/")) return;
    const headers = req.headers();
    ids.add(headers["x-user-anon-id"]);
    if (
      headers.authorization ||
      headers["x-ago-demo-account"] ||
      headers["x-user-email"]
    )
      credentials.push(req.url());
  });
  const first = page.waitForRequest("**/config?*");
  const api = await openPortal(page, { prechat: true });
  expect(await (await first).headerValue("cookie")).toBeNull();
  await page.getByRole("button", { name: "Assistance" }).click();
  await page.getByRole("button", { name: "Mes factures" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  expect(api.messages[0]).toMatchObject({
    content: "Où sont mes factures ?",
    agent_id: "b",
  });
  expect(api.messages[0]).not.toHaveProperty("permission_id");
  expect(api.messages[0]).not.toHaveProperty("starter_id");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Visiteur anonyme" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Documentation" })).toBeVisible();
  await page.getByRole("link", { name: "Ancienne question" }).click();
  const helpful = page.getByRole("button", { name: "Réponse utile" });
  await helpful.click();
  await expect(helpful).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Partager/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Guide du compte" })).toHaveCount(
    0,
  );
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter la conversation" }).click();
  expect((await download).suggestedFilename()).toBe("conversation-ago.md");
  expect(ids.size).toBe(1);
  expect([...ids][0]).toBeTruthy();
  expect(credentials).toEqual([]);
  expect(api.requests.some((path) => path.startsWith("portal"))).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test("the anonymous dev proxy uses the chat workspace and visitor for documentation, including denials", async ({
  page,
}) => {
  const calls: { path: string; headers: IncomingHttpHeaders }[] = [];
  let denied = true;
  const workspace = httpServer((req, res) => {
    const path = req.url!.split("?")[0];
    calls.push({ path, headers: req.headers });
    res.setHeader("Content-Type", "application/json");
    if (path === "/api/sdk/v1/config") return res.end('{"permissions":[]}');
    if (path === "/api/sdk/v1/conversations/unread")
      return res.end('{"unread_count":0}');
    if (path === "/api/sdk/v1/conversations") return res.end('{"data":[]}');
    if (path === "/api/sdk/v1/portal/knowledge" && !denied)
      return res.end("[]");
    res.statusCode = 403;
    res.end(
      JSON.stringify({
        error: {
          code: "insufficient_scope",
          message: "Verified customer required",
        },
      }),
    );
  });
  const cacheDir = await mkdtemp(join(tmpdir(), "ago-portal-"));
  await new Promise<void>((resolve) =>
    workspace.listen(0, "localhost", resolve),
  );
  const address = workspace.address();
  if (!address || typeof address === "string") throw Error("No workspace port");
  const env = process.env;
  let dev: Awaited<ReturnType<typeof createServer>> | undefined;
  try {
    process.env = {
      ...env,
      AGO_API: "http://localhost:" + address.port,
      AGO_DEMO_TOKEN: "must-not-be-sent",
    };
    dev = await createServer({
      mode: "anonymous",
      cacheDir,
      server: {
        host: "localhost",
        port: 0,
        strictPort: true,
        hmr: false,
        watch: null,
      },
    });
    process.env = env;
    await dev.listen();
    const origin = dev.resolvedUrls!.local[0];
    await page.goto(origin);
    await expect(page.getByText("Aucune conversation")).toBeVisible();
    await page
      .getByRole("link", { name: "Documentation", exact: true })
      .click();
    const restricted = page.getByText(/Un compte client vérifié/);
    await expect(restricted).toBeVisible();
    await expect(page.locator(".card, .tree, .searchbox")).toHaveCount(0);
    await page.goto(origin + "docs/article/example");
    await expect(restricted).toBeVisible();
    denied = false;
    await page.goto(origin + "docs");
    await expect(
      page.getByText("Aucune rubrique disponible pour le moment."),
    ).toBeVisible();
    await expect(restricted).toHaveCount(0);
    await expect(page.locator(".card, .tree, .searchbox")).toHaveCount(0);
    const paths = calls.map(({ path }) => path);
    expect(paths).toContain("/api/sdk/v1/config");
    expect(paths).toContain("/api/sdk/v1/portal/knowledge/page");
    expect(
      paths.filter((path) => path === "/api/sdk/v1/portal/knowledge"),
    ).toHaveLength(2);
    const visitor = calls[0].headers["x-user-anon-id"];
    expect(visitor).toBeTruthy();
    for (const { headers } of calls) {
      expect(headers["x-user-anon-id"]).toBe(visitor);
      expect(headers.authorization).toBeUndefined();
      expect(headers.cookie).toBeUndefined();
    }
  } finally {
    process.env = env;
    await dev?.close();
    workspace.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test("reopens anonymous documentation with the permission granted by pre-chat", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const api = await openPortal(page, {
    prechat: true,
    knowledgeRequiresPrechat: true,
  });
  await page.goto(server.resolvedUrls!.local[0] + "docs");
  await expect(
    page.getByText("Aucune rubrique disponible pour le moment."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Chats" }).click();
  const submission = page.waitForRequest("**/pre-chat-form/submit");
  await page.getByRole("button", { name: "Assistance" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Documentation" }).click();
  const click = page.waitForRequest("**/knowledge/links/link/clicks");
  await page.getByRole("button", { name: /Ouvrir mon profil/ }).click();
  await expect(page.locator("article h1")).toHaveText(
    "Comment modifier mon compte ?",
  );
  const visitor = await (await submission).headerValue("x-user-anon-id");
  expect(visitor).toBeTruthy();
  expect(await (await click).headerValue("x-user-anon-id")).toBe(visitor);
  expect(api.requests).not.toContain("portal");
  expect(api.unexpected).toEqual([]);
});

test("uses the SDK link and article and preserves the question through pre-chat", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const api = await openPortal(page, { prechat: true });
  await page.goto(server.resolvedUrls!.local[0] + "docs");
  await page.getByRole("button", { name: /Ouvrir mon profil/ }).click();
  await expect(page.locator("article h1")).toHaveText(
    "Comment modifier mon compte ?",
  );
  await page.getByRole("link", { name: /Poser une question/ }).click();
  await page.getByRole("button", { name: "Assistance" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Votre message")).toHaveValue(
    "Comment modifier mon compte ?",
  );
  expect(api.requests).toContain("portal/knowledge/links/link/clicks");
  expect(api.requests).toContain("portal/knowledge/page?link_id=link");
  expect(api.messages).toEqual([]);
  expect(api.unexpected).toEqual([]);
});

test("anonymous citations return to documents found in the SDK reader", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const api = await openPortal(page, {
    answer: {
      sources: [
        {
          id: "s1",
          document_id: "doc",
          title: "Profil",
          url: "https://example.org/profile",
        },
        {
          id: "s2",
          document_id: "other",
          title: "Aide",
          url: "https://example.org/help",
        },
        {
          id: "s3",
          document_id: "doc",
          title: "Site externe",
          url: "https://example.org/external",
          is_external: true,
        },
        { id: "s4", document_id: "guide", title: "Guide de démarrage" },
      ],
    },
  });
  await page.getByRole("link", { name: "Documentation" }).click();
  await page.getByRole("button", { name: /Ouvrir mon profil/ }).click();
  await page.getByRole("link", { name: /Poser une question/ }).click();
  await page.getByRole("link", { name: "Ancienne question" }).click();
  const sources = page.locator(".sources");
  await expect(sources.getByText("Aide")).toHaveAttribute(
    "href",
    "https://example.org/help",
  );
  await expect(sources.getByText("Site externe")).toHaveAttribute(
    "href",
    "https://example.org/external",
  );
  await expect(sources.getByText("Guide de démarrage")).toHaveAttribute(
    "href",
    "/docs/article/guide",
  );
  await expect(sources.getByText("Profil")).toHaveAttribute(
    "href",
    "/docs/article/doc",
  );
  await sources.getByText("Profil").click();
  await expect(page.locator("article h1")).toHaveText(
    "Comment modifier mon compte ?",
  );
  expect(api.requests).toContain("portal/knowledge/page?document_id=doc");
  expect(api.unexpected).toEqual([]);
});

test("asks for an email only when the visitor's workspace requires it", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const api = await openPortal(page, { requireEmail: true, prechat: true });
  await page.getByRole("button", { name: "Assistance" }).click();
  await page
    .getByRole("textbox", { name: "Votre adresse e-mail" })
    .fill("visitor@example.org");
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Votre message")).toBeEditable();
  expect(api.requests.filter((path) => path === "visitor-email")).toHaveLength(
    1,
  );
  expect(api.messages).toEqual([]);
  expect(api.unexpected).toEqual([]);
});

test("keeps the draft and agent through resizing and sends the selected agent once", async ({
  page,
}) => {
  const api = await openPortal(page);
  const draft = page.getByRole("textbox", { name: "Votre message" });
  await draft.fill("Ma facture");
  await page.getByRole("button", { name: /Choisir un agent/ }).click();
  await page.getByRole("button", { name: "Facturation", exact: true }).click();
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(draft).toHaveValue("Ma facture");
    await expect(
      page.getByRole("button", { name: /Choisir un agent, Facturation/ }),
    ).toBeVisible();
    expect(
      await page
        .locator("main, .start, .composer")
        .evaluateAll((els) =>
          els.every((el) => el.clientWidth >= el.scrollWidth),
        ),
    ).toBe(true);
    if (width === 320)
      await expect(
        page.getByRole("button", { name: "Envoyer" }),
      ).toBeInViewport({ ratio: 1 });
  }
  await draft.press("Enter");
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(
    page.getByRole("button", { name: "Choisir un agent, Facturation" }),
  ).toBeVisible();
  expect(api.messages).toEqual([
    expect.objectContaining({
      agent_id: "b",
      content: "Ma facture",
      permission_id: "group",
    }),
  ]);
  expect(api.unexpected).toEqual([]);
});

test("uses a starter's agent and submitted message, independently of its label", async ({
  page,
}) => {
  const api = await openPortal(page);
  await page.getByRole("button", { name: "Mes factures" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  expect(api.messages).toEqual([
    expect.objectContaining({
      starter_id: "start",
      agent_id: "b",
      content: "Où sont mes factures ?",
    }),
  ]);
  expect(api.unexpected).toEqual([]);
});

test("can rate, share and continue an excerpt without sending the original thread id", async ({
  page,
}) => {
  const api = await openPortal(page);
  await page.getByRole("link", { name: "Ancienne question" }).click();
  const helpful = page.getByRole("button", { name: "Réponse utile" });
  await helpful.click();
  await expect(helpful).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Partager la conversation" }).click();
  await page.getByRole("link", { name: "Voir l’extrait" }).click();
  await expect(page.getByText("Ouvrez", { exact: false })).toBeVisible();
  await expect(helpful).toHaveCount(0);
  await page.getByRole("textbox", { name: "Votre message" }).fill("Suite");
  await page.getByRole("button", { name: "Envoyer" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(page.getByText("Suite privée")).toBeVisible();
  await expect(page.getByText(/Ouvrez/)).toBeVisible();
  await expect(helpful).toHaveCount(1);
  expect(api.messages[0]).toMatchObject({ share_of: "cut", content: "Suite" });
  expect(api.messages[0]).not.toHaveProperty("conversation_id");
  expect(api.unexpected).toEqual([]);
});

test("navigates documentation from the mobile drawer and prepares an unsent question", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const api = await openPortal(page);
  await page.getByRole("button", { name: "Menu de navigation" }).click();
  await page.getByRole("link", { name: "Documentation" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("inconnu");
  await expect(page.getByText("Aucun sujet trouvé.")).toBeVisible();
  await search.fill("profil");
  await page.getByRole("button", { name: /Ouvrir mon profil/ }).click();
  await expect(page.locator("article strong")).toHaveText("Profil");
  await page.getByRole("link", { name: /Poser une question/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Votre message" }),
  ).toHaveValue("Comment modifier mon compte ?");
  expect(api.requests).toContain("portal/knowledge/page?link_id=link");
  expect(api.messages).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});

test("handles pre-chat before creating a support ticket for the current conversation", async ({
  page,
}) => {
  const api = await openPortal(page, { prechat: true });
  await page.getByRole("button", { name: "Assistance" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Ancienne question" }).click();
  await page.getByRole("button", { name: "Contacter le support" }).click();
  await page.getByLabel("Objet").fill("Question de test");
  await page.getByLabel("Description").fill("Merci de me contacter");
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByText(/Ticket créé/)).toBeVisible();
  expect(api.ticket).toContain("Merci de me contacter");
  expect(api.ticket).toContain("previous");
  await expect(page.getByLabel("Votre message")).toHaveCount(0);
  await page
    .getByRole("link", { name: "Nouvelle conversation", exact: true })
    .last()
    .click();
  await expect(page.getByLabel("Votre message")).toBeEditable();
  expect(api.unexpected).toEqual([]);
});

test("does not offer a reply or ticket on a read-only conversation", async ({
  page,
}) => {
  const api = await openPortal(page, { readOnly: true });
  await page.getByRole("link", { name: "Ancienne question" }).click();
  await expect(page.getByText(/lecture seule/)).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Votre message" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Contacter le support" }),
  ).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});

test("repeats the last question in the same conversation without sending the next draft", async ({
  page,
}) => {
  const api = await openPortal(page, { retry: true });
  await page.getByRole("link", { name: "Ancienne question" }).click();
  await expect(page.getByText("Ancien message")).toBeVisible();
  const draft = page.getByRole("textbox", { name: "Votre message" });
  await draft.fill("Mon brouillon");
  await page.getByRole("button", { name: "Facturation", exact: true }).click();
  await expect(page.getByText("Voici la réponse.")).toBeVisible();
  expect(api.messages).toEqual([
    expect.objectContaining({
      agent_id: "b",
      content: "Ancien message",
      conversation_id: "previous",
    }),
  ]);
  await expect(draft).toHaveValue("Mon brouillon");
  expect(api.unexpected).toEqual([]);
});

test("sending a visitor suggestion preserves the draft and keeps its files private", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  await openPortal(page, { answer: { follow_up_replies: ["Et ensuite ?"] } });
  await page.getByRole("link", { name: "Ancienne question" }).click();
  await expect(page.getByText("Ancien message")).toBeVisible();
  const draft = page.getByLabel("Votre message");
  await draft.fill("Mon brouillon");
  await page.locator('input[type="file"]').setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Brouillon"),
  });
  const file = page.getByRole("button", { name: "notes.txt" });
  await expect(file).toBeVisible();
  await page.route("**/api/sdk/v1/messages", (route) =>
    route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"message_id":"response","thread":{"id":"previous"},"content":"Suite envoyée","status":"DONE"}\n\n',
    }),
  );
  const sent = page.waitForRequest("**/api/sdk/v1/messages");
  await page.getByRole("button", { name: "Et ensuite ?" }).click();
  const request = await sent;
  expect(request.headers()["content-type"]).toContain("application/json");
  expect(request.postDataJSON().content).toBe("Et ensuite ?");
  await expect(page.getByText("Suite envoyée")).toBeVisible();
  await expect(draft).toHaveValue("Mon brouillon");
  await expect(file).toBeVisible();
});

test("muting before microphone permission prevents audio and hangup refreshes the open chat in place", async ({
  page,
}) => {
  const audio: string[] = [];
  await page.addInitScript(() => {
    const track = { enabled: true, stop() {} };
    const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () =>
          new Promise((resolve) => {
            window.addEventListener("grant", () => resolve(stream), {
              once: true,
            });
          }),
      },
    });
    Object.assign(window, {
      testTrack: track,
      AudioContext: class {
        audioWorklet = { addModule: async () => {} };
        createMediaStreamSource() {
          return { connect() {} };
        }
        close() {}
      },
      AudioWorkletNode: class {
        port = new EventTarget();
        constructor() {
          window.addEventListener("sample", () => {
            Reflect.get(
              this.port,
              "onmessage",
            )({ data: new Int16Array([1]).buffer });
          });
        }
      },
    });
  });
  await page.routeWebSocket("wss://voice.example.org/call", (ws) => {
    ws.onMessage((data) => {
      const event = JSON.parse(String(data));
      if (event.type === "auth")
        ws.send(JSON.stringify({ type: "ready", threadId: "previous" }));
      if (event.type === "audio") audio.push(event.audio);
    });
  });
  await openPortal(page, { voice: true });
  await page.route("**/portal/voice/sessions", (route) =>
    route.fulfill({
      json: {
        token: "test",
        ws_url: "wss://voice.example.org/call",
        conversation_id: "previous",
      },
    }),
  );
  await page.getByRole("link", { name: "Ancienne question" }).click();
  await expect(page.getByText("Ancien message")).toBeVisible();
  const draft = page.getByLabel("Votre message");
  await draft.fill("Après l’appel");
  await page.getByLabel("Démarrer un appel").click();
  await page.getByLabel("Microphone").click();
  await page.evaluate(() => window.dispatchEvent(new Event("grant")));
  await expect(page.getByText("Je vous écoute…")).toBeVisible();
  expect(
    await page.evaluate(() => Reflect.get(window, "testTrack").enabled),
  ).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event("sample")));
  await page.getByLabel("Microphone").click();
  await page.evaluate(() => window.dispatchEvent(new Event("sample")));
  await expect.poll(() => audio).toEqual(["AQA="]);
  await page.route("**/conversations/previous", (route) =>
    route.request().url().includes("/portal/")
      ? route.fallback()
      : route.fulfill({
          json: {
            id: "previous",
            messages: [
              {
                id: "turn",
                role: "assistant",
                content: "Réponse vocale",
                status: "DONE",
              },
            ],
          },
        }),
  );
  await page.getByText("Raccrocher").click();
  await expect(draft).toHaveValue("Après l’appel");
  await expect(page.getByText("Réponse vocale")).toBeVisible();
});

test("restores unsent text and offers a retry after the SDK rejects a message", async ({
  page,
}) => {
  const api = await openPortal(page);
  await page.route(
    "**/api/sdk/v1/messages",
    (route) =>
      route.fulfill({
        status: 422,
        json: {
          error: {
            type: "invalid_request_error",
            message: "Message refusé",
            code: "bad_request",
          },
        },
      }),
    { times: 1 },
  );
  const input = page.getByRole("textbox", { name: "Votre message" });
  await input.fill("Message à conserver");
  await input.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(input).toHaveValue("Message à conserver");
  await page.getByRole("button", { name: "Envoyer" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  expect(api.messages[0].content).toBe("Message à conserver");
});

const existing = (page: Page) =>
  page.getByRole("link", { name: "Ancienne question" }).click();
const ticketCall = {
  id: "ask",
  type: "form",
  status: "waiting_input",
  tool_name: "ago_ticketing",
  allowed_to_create_ticket: true,
  ticket_form_id: "form",
  ticket: { subject: "Connexion", body: "Accès refusé", typology: "Incident" },
};

test("replays guided questions, allows back, skip and custom answers and sends once with the original agent", async ({
  page,
}) => {
  const api = await openPortal(page, {
    answer: {
      content: "",
      agent: { id: "b", name: "Facturation" },
      suggested_actions: {
        questions: [
          { question: "Sujet ?", options: ["Facture", "Compte"] },
          { question: "Pays ?", options: ["France"] },
          { question: "Combien ?", options: ["Un", "Deux"] },
        ],
      },
    },
  });
  await existing(page);
  await page.getByRole("button", { name: "Fermer les questions" }).click();
  await expect(page.getByLabel("Votre message")).toBeEditable();
  await page.reload();
  await page.getByRole("button", { name: "Compte", exact: true }).click();
  await page.getByRole("button", { name: "Retour" }).click();
  await page.getByRole("button", { name: "Facture", exact: true }).click();
  await page.getByRole("button", { name: "Passer" }).click();
  await page.getByLabel("Autre réponse").fill("Trois");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByLabel("Autre réponse").press("Enter");
  await expect(page.getByText("Voici la réponse.")).toBeVisible();
  expect(api.messages).toEqual([
    expect.objectContaining({
      agent_id: "b",
      content: "Q : Sujet ?\nR : Facture\nQ : Combien ?\nR : Trois",
    }),
  ]);
  await expect(page.getByLabel("Questions guidées")).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});

test("reopening a visitor chat does not offer a submitted ticket twice", async ({
  page,
}) => {
  await setHostMetadata(page, '<meta name="ago-mode" content="anonymous">');
  const call = { ...ticketCall, data: { success: false } };
  const api = await openPortal(page, { answer: { tool_call_data: [call] } });
  await page.route("**/tool-calls/ask/submit", (route) => {
    call.data = route.request().postDataJSON().formData;
    return route.fulfill({ json: { status: "ok" } });
  });
  await existing(page);
  const submit = page.getByRole("button", { name: "Envoyer la demande" });
  await page
    .getByRole("textbox", { name: /Votre Email/ })
    .fill("reader@example.org");
  await submit.click();
  await expect(page.getByText("Demande envoyée.")).toBeVisible();
  expect(api.ticket).toContain("previous");
  expect(call.data.success).toBe(true);
  const previous = await page.getByText("Ancien message").elementHandle();
  await existing(page);
  await previous.waitForElementState("hidden");
  await expect(page.getByText("Demande envoyée.")).toBeVisible();
  await expect(submit).toHaveCount(0);
});

test("validates the incident, drops its fields after a type change and confirms the prefilled ticket once", async ({
  page,
}) => {
  const api = await openPortal(page, {
    answer: {
      tool_call_data: [
        {
          ...ticketCall,
          tool_type: "ago_ticketing",
          tool_name: "custom_support_form",
        },
      ],
    },
    form: {
      show_typology: true,
      fields: [
        {
          id: "incident",
          type: "date",
          title: "Date",
          required: true,
          conditional_typologies: ["Incident"],
        },
        {
          id: "code",
          type: "text",
          title: "Code",
          regexp_for_validation: "^[0-9]{4}$",
          required: true,
          always_visible: true,
          conditional_typologies: ["Incident"],
        },
      ],
    },
  });
  const completions: unknown[] = [];
  await page.route("**/tool-calls/ask/submit", (route) => {
    completions.push(route.request().postDataJSON().formData);
    return route.fulfill({ json: { status: "ok" } });
  });
  await existing(page);
  await expect(page.getByLabel("Objet")).toHaveValue("Connexion");
  await page.getByLabel("Date", { exact: true }).fill("2026-03-21");
  await page.getByLabel("Code", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(api.ticket).toBe("");
  await page.getByLabel("Type de demande").selectOption("Question");
  await expect(page.getByLabel("Code", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.locator("dialog input[type=file]").setInputFiles({
    name: "test.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("proof"),
  });
  await page.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(page.getByText(/Ticket créé/)).toBeVisible();
  expect(api.ticket).toContain("test.txt");
  expect(api.ticket).not.toContain("wrong");
  expect(api.ticket).not.toContain("2026-03-21");
  expect(completions).toEqual([
    expect.objectContaining({
      success: true,
      typology: "Question",
      ticket_id: "created",
      custom_fields: [],
    }),
  ]);
  expect(api.unexpected).toEqual([]);
});

test("runs hosted forms in an opaque sandbox and confirms only the matching tool", async ({
  page,
}) => {
  const api = await openPortal(page, {
    form: { mode: "embed" },
    answer: {
      tool_call_data: [
        {
          ...ticketCall,
          mode: "embed",
          embed_html:
            '<form onsubmit="return false"><input name="email"><button>Transmettre</button></form><script>try { parent.document.title="unsafe" } catch { document.body.dataset.isolated="yes" }</script>',
        },
      ],
    },
  });
  const completions: unknown[] = [];
  await page.route("**/tool-calls/ask/submit", (route) => {
    completions.push(route.request().postDataJSON().formData);
    return route.fulfill({ json: { status: "ok" } });
  });
  await existing(page);
  const frame = page.frameLocator("dialog iframe");
  await expect(frame.locator("body")).toHaveAttribute("data-isolated", "yes");
  await expect(frame.locator("[name=email]")).toHaveValue("test@example.org");
  await frame.getByRole("button", { name: "Transmettre" }).click();
  await expect(page.getByText("Demande envoyée.")).toBeVisible();
  expect(completions).toEqual([
    {
      success: true,
      source: "embed",
      thread_id: "previous",
      captured_form_data: { email: "test@example.org" },
    },
  ]);
  expect(api.ticket).toBe("");
  expect(api.unexpected).toEqual([]);
});

test("keeps the composer available after a human handoff created a ticket", async ({
  page,
}) => {
  await openPortal(page, {
    marker: true,
    state: { ticket: { id: "ticket", subject: "Assistance" } },
  });
  await existing(page);
  await expect(page.getByText(/Ticket créé/)).toBeVisible();
  await expect(page.getByLabel("Votre message")).toBeEditable();
});

test("restores and updates the reasons and comment attached to a reply", async ({
  page,
}) => {
  await openPortal(page, {
    answer: {
      reaction: false,
      feedback: { reasons: ["inaccurate"], comment: "Montant" },
    },
  });
  const reports: unknown[] = [];
  await page.route("**/answer/feedback", (route) => {
    reports.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  await existing(page);
  await page.getByRole("button", { name: "Réponse peu utile" }).click();
  await expect(page.getByLabel("Réponse inexacte")).toBeChecked();
  await expect(page.getByLabel("Commentaire")).toHaveValue("Montant");
  await page.getByLabel("Réponse inexacte").uncheck();
  await page.getByLabel("Réponse incomplète").check();
  await page.getByLabel("Commentaire").fill("Détail manquant");
  await page
    .getByRole("button", { name: "Enregistrer les modifications" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(reports).toEqual([
    { rating: "negative", reasons: ["incomplete"], comment: "Détail manquant" },
  ]);
  await page.getByRole("button", { name: "Réponse peu utile" }).click();
  await expect(page.getByLabel("Commentaire")).toHaveValue("Détail manquant");
});

for (const no_action of ["feedback_form", "message_only", "ticket_form"]) {
  test(
    "honours the configured negative satisfaction action " + no_action,
    async ({ page }) => {
      const satisfaction = {
        request_id: "sat",
        message_id: "answer",
        question: "Résolu ?",
        state: "pending",
        no_action,
        helper_text: "Choisissez une réponse",
      };
      const api = await openPortal(page, { state: { satisfaction } });
      await page.route("**/portal/satisfaction/sat", (route) => {
        expect(route.request().postDataJSON()).toEqual({ response: "no" });
        satisfaction.state = "show_form";
        return route.fulfill({ status: 204 });
      });
      await existing(page);
      await expect(page.getByText("Choisissez une réponse")).toBeVisible();
      await page.getByRole("button", { name: "Non", exact: true }).click();
      if (no_action === "message_only") {
        await expect(page.getByText(/Merci pour votre retour/)).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      } else if (no_action === "ticket_form") {
        await expect(page.getByLabel("Objet")).toBeVisible();
        await page.reload();
        await expect(page.getByLabel("Objet")).toBeVisible();
      } else await expect(page.getByLabel("Commentaire")).toBeVisible();
      expect(api.unexpected).toEqual([]);
    },
  );
}

test("resolves legacy URLs, relative paths and fragments within the visible tree and reads OpenAPI", async ({
  page,
}) => {
  await openPortal(page);
  const home = server.resolvedUrls!.local[0];
  const root = { id: "guide", title: "Accueil", page_id: "home", children: [] };
  const intro = {
    id: "one",
    title: "Introduction",
    page_id: "intro",
    source_path: "/start/intro.md",
    children: [],
  };
  const api = {
    id: "two",
    title: "Référence",
    page_id: "billing",
    source_path: "/ref/billing.md",
    children: [],
  };
  await page.route("**/portal/knowledge/page?*", (route) => {
    const search = new URL(route.request().url()).searchParams;
    const target = search.get("document_id") === "two";
    const tree = { ...root, children: [{ ...intro, children: [api] }] };
    if (!target && search.get("document_id") !== "one")
      expect(search.get("source_name")).toBe("Guide");
    return route.fulfill({
      json: {
        tree,
        breadcrumbs_enabled: true,
        source_name: "Guide",
        ...(target
          ? {
              ...api,
              type: "openapi",
              content: JSON.stringify({
                openapi: "3.0.1",
                components: {
                  schemas: {
                    Invoice: {
                      allOf: [
                        {
                          type: "object",
                          properties: {
                            propHeritee: {
                              oneOf: [{ type: "integer" }, { type: "boolean" }],
                            },
                          },
                          required: ["propHeritee"],
                        },
                      ],
                    },
                  },
                },
                paths: {
                  "/invoices": {
                    get: {
                      summary: "Liste des factures",
                      responses: {
                        "200": {
                          description: "Résultat",
                          content: {
                            "application/json": {
                              schema: { $ref: "#/components/schemas/Invoice" },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              }),
            }
          : {
              ...intro,
              content: "[Consulter](../ref/billing.md#liste-des-factures)",
            }),
      },
    });
  });
  for (const path of [
    "knowledge-base/Guide/intro",
    "bundle/Guide/intro",
    "docs?source_id=one",
  ]) {
    await page.goto(home + path);
    await expect(page.getByRole("link", { name: "Consulter" })).toHaveAttribute(
      "href",
      "/docs/article/two#liste-des-factures",
    );
  }
  await page.getByRole("link", { name: "Consulter" }).click();
  await expect(page.locator("article h2#liste-des-factures")).toBeVisible();
  await expect(page.locator(".endpoint")).toContainText("GET /invoices");
  await expect(page.getByText("Invoice", { exact: true })).toBeVisible();
  await expect(page.locator("article")).toContainText("propHeritee *");
  await expect(page.locator("article")).toContainText("integer | boolean");
  await page
    .getByRole("navigation", { name: "Fil d’Ariane" })
    .getByRole("link", { name: "Introduction" })
    .click();
  await expect(page.locator("article h1")).toHaveText("Introduction");
});

test("uses the chosen group for mentions, keeps the draft and renders alerts for every accessible agent", async ({
  page,
}) => {
  const api = await openPortal(page, { groups: true, banners: true });
  await expect(
    page.getByRole("link", { name: "État du service" }),
  ).toHaveAttribute("href", "https://example.org/status");
  const box = page.getByLabel("Votre message");
  await box.fill("Question ");
  await page.getByRole("button", { name: /Choisir un agent/ }).click();
  await page.getByLabel("Groupe d’agents").selectOption("billing");
  await page.locator("dialog .choice").click();
  await box.press("End");
  await box.pressSequentially("@");
  await expect(page.locator(".mentions button")).toHaveCount(1);
  await box.press("Enter");
  await expect(box).toHaveValue("Question ");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/chat\/new$/);
  expect(api.messages[0]).toMatchObject({
    agent_id: "b",
    permission_id: "billing",
  });
});

test("rejects oversized or unsupported chat files and previews only safe images", async ({
  page,
}) => {
  await openPortal(page, {
    answer: {
      attachments: [true, false].map((safe, i) => ({
        id: String(i),
        name: i + ".png",
        file_url: "/ago-logo.png",
        is_safe_image: safe,
        content_type: "image/png",
      })),
    },
  });
  await existing(page);
  await expect(page.locator(".messages .preview")).toHaveCount(1);
  const input = page.locator(".composer input[type=file]");
  const pdf = {
    name: "a.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("pdf"),
  };
  await input.setInputFiles(Array(6).fill(pdf));
  await expect(page.getByRole("alert")).toContainText("5 fichiers");
  await input.setInputFiles({ ...pdf, mimeType: "application/octet-stream" });
  await expect(page.getByRole("alert")).toContainText("Format");
  await input.setInputFiles({
    ...pdf,
    buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
  });
  await expect(page.getByRole("alert")).toContainText("10 Mo");
  await expect(page.locator(".composer .chip")).toHaveCount(0);
  await input.setInputFiles(pdf);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.locator(".composer .chip").click();
  await expect(page.locator(".composer .chip")).toHaveCount(0);
});

test("announces human handoff events, imported sources and the external author", async ({
  page,
}) => {
  await openPortal(page, {
    marker: true,
    readOnly: true,
    state: { provenance: { source: "CRM", external_id: "REF-5" } },
    answer: {
      role: "Staff",
      external_agent: { type: "human", name: "Partenaire" },
    },
  });
  await existing(page);
  await expect(page.getByText(/Importé depuis/)).toContainText("CRM · REF-5");
  await expect(page.getByText("Fin de la prise en charge")).toBeVisible();
  await expect(page.locator(".answer h3")).toContainText("Partenaire");
  await expect(page.getByText("Conseiller externe")).toBeVisible();
  await expect(page.getByLabel("Votre message")).toHaveCount(0);
});

test("uses fork_of on a readable third party conversation, then sends to the private copy", async ({
  page,
}) => {
  const api = await openPortal(page, { state: { is_owner: false } });
  await page.route("**/portal/conversations/new", (route) =>
    route.fulfill({
      json: {
        is_owner: true,
        shares: {},
        read_only: false,
        inherited_message_ids: ["answer"],
      },
    }),
  );
  await existing(page);
  const box = page.getByLabel("Votre message");
  await expect(page.getByText(/Votre réponse se poursuivra/)).toBeVisible();
  await box.fill("Suite");
  await expect(
    page.getByRole("button", { name: "Envoyer", exact: true }),
  ).toBeEnabled();
  await box.press("Enter");
  await expect.poll(() => api.messages.length).toBe(1);
  await expect(page).toHaveURL(/chat\/new$/);
  await expect(page.getByText("Suite privée")).toBeVisible();
  expect(api.messages[0].fork_of).toBe("previous");
  expect(api.messages[0]).not.toHaveProperty("conversation_id");
  await box.fill("Encore");
  await box.press("Enter");
  await expect.poll(() => api.messages.length).toBe(2);
  expect(api.messages[1].conversation_id).toBe("new");
  expect(api.messages[1]).not.toHaveProperty("fork_of");
});

test("restores the latest share and prints the current question and sources", async ({
  page,
}) => {
  const api = await openPortal(page, { state: { shares: { answer: "cut" } } });
  await existing(page);
  await page.locator(".share-header button").click();
  await expect(page.getByLabel("Lien de partage")).toHaveValue(/share\/cut$/);
  const ink = await page
    .locator("#ago-portal")
    .evaluate((el) => getComputedStyle(el).color);
  await expect(page.getByLabel("Lien de partage")).toHaveCSS("color", ink);
  expect(api.requests).not.toContain("portal/messages/answer/share");
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.route("**/portal/messages/answer/exports", (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.evaluate(() => {
    window.print = () => {
      const row = document.querySelector(".printing")!;
      document.title =
        row
          .querySelector(".print-question")!
          .getAttribute("data-ago-question") +
        " " +
        row.querySelector(".sources")!.textContent;
    };
  });
  await page.getByRole("button", { name: "Imprimer la réponse" }).click();
  await expect(page).toHaveTitle("Ancien message Guide du compte");
  await expect(page.locator(".sources a")).toHaveAttribute(
    "data-print-url",
    new URL("/docs/article/doc", page.url()).href,
  );
});

test("reserves number keys for choices outside free text and skips with Escape", async ({
  page,
}) => {
  const api = await openPortal(page, {
    answer: {
      suggested_actions: {
        questions: [
          { question: "Sujet ?", options: ["Compte", "Facture"] },
          { question: "Pays ?", options: ["France"] },
        ],
      },
    },
  });
  await existing(page);
  const other = page.getByLabel("Autre réponse");
  await other.press("2");
  await expect(other).toHaveValue("2");
  await page.getByRole("button", { name: "Passer" }).focus();
  await page.keyboard.press("2");
  await expect(page.getByText("Pays ?")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => api.messages.length).toBe(1);
  expect(api.messages[0].content).toBe("Q : Sujet ?\nR : Facture");
});

test("renders public tool details, chart, safe downloads and confirms a pending decision", async ({
  page,
}) => {
  const call = { status: "done", display_mode: "display", tool_name: "Test" };
  await openPortal(page, {
    answer: {
      tool_call_data: [
        {
          ...call,
          id: "p",
          type: "progress_indicator",
          progress: 60,
          status: "running",
        },
        {
          ...call,
          id: "s",
          type: "status_message",
          message: "Service indisponible",
          variant: "error",
          display_mode: "collapsible",
        },
        {
          ...call,
          id: "c",
          type: "chart",
          result: { values: [1, 3], labels: ["A", "B"] },
        },
        {
          ...call,
          id: "d",
          type: "file_download",
          result: {
            filename: "Compte",
            download_url: "https://example.org/test.pdf",
          },
        },
        {
          ...call,
          id: "e",
          type: "file_download",
          result: { download_url: "javascript:void(0)" },
        },
        {
          ...call,
          id: "q",
          type: "agent_delegation",
          data: { question: "Devis ?" },
        },
        {
          ...call,
          id: "t",
          type: "tool_discovery",
          data: { loaded: ["Calendrier"] },
        },
        {
          ...call,
          id: "f",
          type: "future_card",
          message: "Nouveau format",
          result: { value: "internal-value" },
        },
        {
          ...call,
          id: "v",
          type: "confirmation_input",
          status: "waiting_confirmation",
        },
      ],
    },
  });
  let decisions = 0;
  await page.route("**/tool-calls/v/confirm", (route) => {
    decisions++;
    return route.fulfill({ json: { status: "confirmed" } });
  });
  await existing(page);
  await expect(page.locator("progress")).toHaveAttribute("value", "60");
  await page.locator(".activity summary").click();
  await expect(page.getByText("Service indisponible")).toBeVisible();
  await expect(page.locator("meter")).toHaveCount(2);
  await expect(page.locator(".tool-card a")).toHaveAttribute(
    "href",
    "https://example.org/test.pdf",
  );
  await expect(page.getByText("Devis ?")).toBeVisible();
  await expect(page.getByText("Calendrier")).toBeVisible();
  await expect(page.getByText("Nouveau format")).toBeVisible();
  await expect(page.getByText("internal-value")).toHaveCount(0);
  await page.getByRole("button", { name: "Confirmer" }).click();
  await expect.poll(() => decisions).toBe(1);
});
for (const [status, label] of [
  [403, "Vous n’avez pas accès à cette conversation."],
  [410, "Cette conversation a été désactivée."],
] as const) {
  test("offers a safe return home for " + status, async ({ page }) => {
    await openPortal(page);
    await page.route("**/conversations/previous", (route) =>
      route.fulfill({ status, json: { detail: "Unavailable" } }),
    );
    await existing(page);
    await expect(page.getByText(label)).toBeVisible();
    await expect(page.getByLabel("Votre message")).toHaveCount(0);
    await page.getByRole("link", { name: "Retour à l’accueil" }).click();
    await expect(page.getByLabel("Votre message")).toBeVisible();
  });
}

test("embeds a welcome video, remembers dismissal and renders a Markdown diagram", async ({
  page,
}) => {
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({ body: "", contentType: "text/html" }),
  );
  const api = await openPortal(page, {
    video: "https://youtu.be/Qp1aG9ydv1Q?t=25s",
    answer: { content: "```mermaid\ngraph LR\nA-->B\n```" },
  });
  await expect(page.getByTitle("Vidéo de présentation")).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/Qp1aG9ydv1Q?start=25",
  );
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect
    .poll(() => api.requests)
    .toContain("portal/welcome-video/dismiss");
  await existing(page);
  await expect(page.getByAltText("Diagramme Mermaid")).toHaveAttribute(
    "src",
    /^blob:/,
    { timeout: 10000 },
  );
  await page.getByRole("link", { name: "Nouvelle conversation" }).click();
  await expect(page.getByLabel("Votre message")).toBeVisible();
  await expect(page.getByTitle("Vidéo de présentation")).toHaveCount(0);
});

test("loads a signed session, uses the current token and clears history at sign-out", async ({
  page,
}) => {
  await setHostMetadata(
    page,
    '<meta name="ago-session" content="/my-session"><meta name="ago-name" content="Acme"><meta name="ago-login" content="/sign-in">',
  );
  await page.clock.install();
  let closed = false;
  let refreshes = 0;
  await page.route("**/my-session", (route) => {
    if (route.request().method() === "DELETE") {
      closed = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      json: {
        subject: "user",
        userJwt: ++refreshes === 1 ? "synthetic" : "renewed",
        expiresAt: Math.floor(Date.now() / 1000) + refreshes * 3600,
      },
    });
  });
  const home = page.waitForRequest("**/api/sdk/v1/portal");
  await openPortal(page);
  await expect(
    page.getByRole("link", { name: "Ancienne question" }),
  ).toBeVisible();
  expect((await home).headers().authorization).toBe("Bearer synthetic");
  await expect(page).toHaveTitle(/Acme/);
  const draft = page.getByLabel("Votre message");
  await draft.fill("Mon brouillon");
  await page.clock.fastForward(3550000);
  await expect.poll(() => refreshes).toBe(2);
  await expect(draft).toHaveValue("Mon brouillon");
  const thread = page.waitForRequest("**/api/sdk/v1/conversations/previous");
  await existing(page);
  expect((await thread).headers().authorization).toBe("Bearer renewed");
  await page.getByRole("button", { name: "Mon compte" }).click();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(
    page.getByRole("link", { name: "Se connecter" }),
  ).toHaveAttribute("href", "/sign-in");
  expect(closed).toBe(true);
  await expect(page.getByText("Ancienne question")).toHaveCount(0);
});

test("keeps the language when reopening a conversation", async ({ page }) => {
  await openPortal(page);
  await page.getByRole("button", { name: "Mon compte" }).click();
  await page.getByLabel("Langue").selectOption("de");
  await expect(page.getByRole("button", { name: "Mein Konto" })).toBeVisible();
  await existing(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(
    page.getByRole("button", { name: "Senden", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Support kontaktieren" }).click();
  await expect(page.getByText("Betreff", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Anfrage senden" }),
  ).toBeVisible();
});
