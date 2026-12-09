// A scripted AGO backend for examples/simple-mpa: same endpoints and SSE
// frames as the real one, but the agent always does the same thing, so a
// browser test can assert on it. No dependency: `node mock-backend.mjs`.
//
// Ask for "la visite" and the agent walks the visitor through three pages
// (bikes, city bike, gravel bike), pausing on each navigation the way pause
// mode does: the turn stops at WAITING_CLIENT, the page submits the result,
// then calls /continue. Anything out of order is refused and counted in
// GET /__mock/state, which the test checks.
//
// Ask for "un long guide" to get a slow answer (to click a link mid-answer).
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT || 8792);
/** Delay between two streamed words, in ms. */
const WORD_MS = Number(process.env.WORD_MS || 25);

const TOUR = [
  { text: "Je vous emmène voir nos vélos. ", page: "bikes" },
  { text: "Voici toute la gamme. Regardons d'abord le vélo de ville. ", page: "cityBike" },
  { text: "Le Lyon coûte 649 €, idéal pour la ville. Passons au gravel. ", page: "gravelBike" },
  {
    text:
      "Le Vercors coûte 1 290 €. Son cadre en aluminium, ses freins à disque " +
      "hydrauliques et ses pneus de 40 mm en font un vélo polyvalent, aussi à " +
      "l'aise sur les chemins que sur la route. Fin de la visite.",
    followUps: ["Comparer les deux", "Ajouter le Vercors au panier"],
  },
];

const LONG_GUIDE = Array.from(
  { length: 30 },
  (_, i) => `Étape ${i + 1} : vérifiez la pression, la chaîne, les freins et l'éclairage avant de rouler.`,
).join(" ") + " Fin du guide.";

/** conversationId → { id, visitor, title, messages: [...] } */
const conversations = new Map();
/** toolCallId → { conversationId, messageId, submitted } */
const toolCalls = new Map();
const stats = {
  streamsCutBeforeEnd: 0,
  submits: 0,
  continues: 0,
  refusedContinues: 0,
  navigations: [],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
}

function json(res, status, body) {
  cors(res);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

function openStream(req, res) {
  cors(res);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const state = { closed: false, ended: false };
  res.on("close", () => {
    state.closed = true;
    if (!state.ended) stats.streamsCutBeforeEnd += 1;
  });
  return {
    get closed() {
      return state.closed;
    },
    send(data) {
      if (!state.closed) res.write(`data: ${JSON.stringify(data)}\n\n`);
    },
    end() {
      state.ended = true;
      res.end();
    },
  };
}

/**
 * Stream one step of an answer into `message`. The message is persisted as it
 * goes, like the real backend: a stream the browser cuts leaves it running
 * (IN_PROGRESS) and the server finishes it on its own.
 */
async function runStep(stream, conv, message, step) {
  const frame = (extra) => ({ message_id: message.id, thread: { id: conv.id }, ...extra });
  stream.send(frame({}));
  const words = step.text.match(/\S+\s*/g) ?? [];
  const size = step.wordsPerChunk ?? 1;
  for (let i = 0; i < words.length; i += size) {
    const chunk = words.slice(i, i + size).join("");
    await sleep(WORD_MS);
    message.content += chunk;
    stream.send(frame({ content: chunk }));
  }
  if (step.page) {
    const id = `tc-${randomUUID()}`;
    const call = {
      id,
      type: "client_function",
      status: "waiting_input",
      function_name: "navigateToPage",
      arguments: { page: step.page },
    };
    message.tool_call_data.push(call);
    toolCalls.set(id, { conversationId: conv.id, messageId: message.id, submitted: false });
    message.status = "WAITING_CLIENT";
    message.waiting = id;
    stream.send({ tool_call_data: true, ...call, thread: { id: conv.id } });
    await sleep(30);
    stream.send(frame({ status: "WAITING_CLIENT", waiting_tool_call_ids: [id] }));
  } else {
    message.status = "DONE";
    if (step.followUps) message.follow_up_replies = step.followUps;
    stream.send(frame({ status: "DONE" }));
    if (step.followUps) stream.send(frame({ follow_up_replies: step.followUps }));
  }
  stream.end();
}

/** The visitor's anonymous id: each browser only sees its own conversations. */
const visitorOf = (req) => String(req.headers["x-user-anon-id"] || "anonymous");

/** What the pages report about themselves (prerender, view transitions). */
const reports = [];

function newConversation(id, visitor) {
  const conv = { id: id || randomUUID(), visitor, title: "Visite", messages: [] };
  conversations.set(conv.id, conv);
  return conv;
}

function publicMessage(m) {
  return {
    id: m.id,
    role: m.role,
    // Like the real backend: an answer's text is saved when it ends, so a
    // running (or paused) answer comes back empty.
    content: m.role === "assistant" && m.status !== "DONE" ? "" : m.content,
    status: m.status,
    created_at: m.created_at,
    tool_call_data: m.tool_call_data,
    follow_up_replies: m.follow_up_replies,
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    return res.end();
  }

  if (path === "/__mock/state") return json(res, 200, stats);
  if (path === "/__mock/report" && req.method === "POST") {
    reports.push(await readBody(req));
    return json(res, 200, { ok: true });
  }
  if (path === "/__mock/reports") return json(res, 200, reports);
  if (path === "/__mock/reset" && req.method === "POST") {
    conversations.clear();
    toolCalls.clear();
    reports.length = 0;
    Object.assign(stats, { streamsCutBeforeEnd: 0, submits: 0, continues: 0, refusedContinues: 0, navigations: [] });
    return json(res, 200, { ok: true });
  }
  if (path === "/__mock/conversations") {
    return json(res, 200, [...conversations.values()].map((c) => ({ ...c, messages: c.messages.map((m) => ({ ...publicMessage(m), content: m.content })) })));
  }
  if (path === "/api/sdk/v1/config") return json(res, 200, { permissions: [] });

  if (path === "/api/sdk/v1/conversations" && req.method === "GET") {
    return json(res, 200, {
      data: [...conversations.values()].filter((c) => c.visitor === visitorOf(req)).map((c) => ({
        id: c.id,
        title: c.title,
        last_message_at: c.messages.at(-1)?.created_at ?? new Date().toISOString(),
      })),
      has_more: false,
      total: conversations.size,
    });
  }

  const convMatch = path.match(/^\/api\/sdk\/v1\/conversations\/([^/]+)$/);
  if (convMatch && req.method === "GET") {
    const conv = conversations.get(convMatch[1]);
    if (!conv || conv.visitor !== visitorOf(req)) return json(res, 404, { detail: "Not found" });
    return json(res, 200, {
      id: conv.id,
      title: conv.title,
      last_message_at: conv.messages.at(-1)?.created_at,
      messages: conv.messages.map(publicMessage),
    });
  }

  if (path === "/api/sdk/v1/messages" && req.method === "POST") {
    const body = await readBody(req);
    const conv = conversations.get(body.conversation_id) ?? newConversation(body.conversation_id, visitorOf(req));
    const now = new Date().toISOString();
    conv.messages.push({ id: randomUUID(), role: "user", content: body.content, status: "DONE", created_at: now, tool_call_data: [] });
    const message = { id: randomUUID(), role: "assistant", content: "", status: "IN_PROGRESS", created_at: now, tool_call_data: [] };
    conv.messages.push(message);
    const text = String(body.content || "").toLowerCase();
    const stream = openStream(req, res);
    if (text.includes("visite")) {
      message.script = TOUR;
      message.step = 0;
      return runStep(stream, conv, message, TOUR[0]);
    }
    return runStep(stream, conv, message, {
      text: text.includes("long") ? LONG_GUIDE : "Bonjour ! Demandez-moi la visite.",
      wordsPerChunk: 4,
    });
  }

  const submitMatch = path.match(/^\/api\/sdk\/v1\/tool-calls\/([^/]+)\/submit$/);
  if (submitMatch && req.method === "POST") {
    const body = await readBody(req);
    const call = toolCalls.get(submitMatch[1]);
    if (!call) return json(res, 404, { detail: "Unknown tool call" });
    stats.submits += 1;
    call.submitted = true;
    const conv = conversations.get(call.conversationId);
    const message = conv.messages.find((m) => m.id === call.messageId);
    const tc = message.tool_call_data.find((t) => t.id === submitMatch[1]);
    tc.status = "completed";
    tc.result = body.formData?.result;
    stats.navigations.push(body.formData?.result?.navigatedTo ?? null);
    return json(res, 200, { status: "completed", resume: { message_id: call.messageId, ready: true } });
  }

  const continueMatch = path.match(/^\/api\/sdk\/v1\/messages\/([^/]+)\/continue$/);
  if (continueMatch && req.method === "POST") {
    await readBody(req);
    let conv;
    let message;
    for (const c of conversations.values()) {
      const m = c.messages.find((x) => x.id === continueMatch[1]);
      if (m) {
        conv = c;
        message = m;
      }
    }
    const call = message?.waiting ? toolCalls.get(message.waiting) : undefined;
    // The real backend's rule: continue only a paused turn whose results are all in.
    if (!message || message.status !== "WAITING_CLIENT" || !call?.submitted) {
      stats.refusedContinues += 1;
      return json(res, 409, { detail: "Turn is not waiting for a continue" });
    }
    stats.continues += 1;
    message.status = "IN_PROGRESS";
    message.waiting = undefined;
    message.step += 1;
    const stream = openStream(req, res);
    return runStep(stream, conv, message, message.script[message.step]);
  }

  json(res, 404, { detail: `No mock for ${req.method} ${path}` });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`AGO mock backend on http://127.0.0.1:${PORT}`);
});
