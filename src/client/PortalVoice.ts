export interface PortalVoiceGrant {
  token: string;
  wsUrl: string;
  conversationId: string | null;
}

type Speaker = "user" | "assistant";

export type PortalVoiceEvent =
  | { type: "ready"; conversationId: string; protocol: "live" | "realtime" }
  | { type: "audio"; audio: string }
  | { type: "flush" }
  | { type: "transcript"; role: Speaker; text: string; final: boolean }
  | {
      type: "persisted";
      role: Speaker;
      messageId: string;
      conversationId: string;
      turnIndex: number;
      text?: string;
    }
  | { type: "error"; reason: string; retryAfter?: number }
  | { type: "ended"; reason: string };

export interface PortalVoiceCall {
  /** Base64-encoded mono PCM16, 24 kHz. Returns false before ready and after close. */
  sendAudio(audio: string): boolean;
  close(): void;
}

export function openVoiceSocket(
  grant: PortalVoiceGrant,
  emit: (event: PortalVoiceEvent) => void,
): PortalVoiceCall {
  const socket = new WebSocket(grant.wsUrl);
  let live = false;
  let closed = false;

  function finish(
    event: Extract<PortalVoiceEvent, { type: "error" | "ended" }>,
  ): void {
    if (closed) return;
    closed = true;
    if (socket.readyState < WebSocket.CLOSING) socket.close();
    emit(event);
  }

  socket.onopen = () => {
    if (!closed)
      socket.send(JSON.stringify({ type: "auth", token: grant.token }));
  };
  socket.onmessage = ({ data }) => {
    if (closed) return;
    let frame;
    try {
      frame = JSON.parse(data);
    } catch {
      finish({ type: "error", reason: "invalid_voice_frame" });
      return;
    }
    switch (frame?.type) {
      case "ready":
        live = true;
        emit({
          type: "ready",
          conversationId: frame.threadId,
          protocol: frame.protocol ?? "realtime",
        });
        break;
      case "persisted":
        emit({
          type: "persisted",
          conversationId: frame.threadId,
          role: frame.role,
          messageId: frame.messageId,
          text: frame.text,
          turnIndex: frame.turnIndex,
        });
        break;
      case "transcript":
      case "audio":
      case "flush":
        emit(frame);
        break;
      case "ended":
      case "error":
        finish(frame);
        break;
    }
  };
  socket.onerror = socket.onclose = () =>
    finish({ type: "error", reason: "connection_lost" });

  return {
    sendAudio(audio) {
      if (!live || closed || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "audio", audio }));
      return true;
    },
    close() {
      if (closed) return;
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: "end" }));
      finish({ type: "ended", reason: "client_end" });
    },
  };
}
