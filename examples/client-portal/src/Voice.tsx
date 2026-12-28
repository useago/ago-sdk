import { t } from "./locale";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff, PhoneOff } from "lucide-react";
import { useAgoClient } from "@useago/sdk/react";
import type { PortalVoiceCall } from "@useago/sdk";
import { Modal } from "./ui";

export function Voice({
  agentId,
  id,
  onEnd,
}: {
  agentId: string;
  id?: string;
  onEnd: (id: string) => void;
}) {
  const client = useAgoClient();
  const [active, setActive] = useState(false);
  const [muted, mute] = useState(false);
  const mutedRef = useRef(false);
  const [caption, say] = useState("");
  const stream = useRef<MediaStream | undefined>(undefined);
  const thread = useRef<string | undefined>(undefined);
  function setMuted(value: boolean) {
    mutedRef.current = value;
    stream.current
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = !value));
    mute(value);
  }
  useEffect(() => {
    if (!active) return;
    let done = false;
    let context: AudioContext | undefined;
    let call: PortalVoiceCall | undefined;
    const queued = new Set<AudioBufferSourceNode>();
    let cursor = 0;
    function cleanup() {
      done = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = undefined;
      client.portal.disconnectVoice();
      if (context && context.state !== "closed") void context.close();
    }
    async function start() {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (done) {
        mic.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = mic;
      mic
        .getAudioTracks()
        .forEach((track) => (track.enabled = !mutedRef.current));
      const audio = new AudioContext({ sampleRate: 24000 });
      context = audio;
      await audio.audioWorklet.addModule("/capture.js");
      if (done) return;
      const input = new AudioWorkletNode(audio, "ago-capture");
      audio.createMediaStreamSource(mic).connect(input);
      input.port.onmessage = (e) => {
        if (!done && !mutedRef.current)
          call?.sendAudio(btoa(String.fromCharCode(...new Uint8Array(e.data))));
      };
      call = await client.portal.connectVoice({
        agentId,
        conversationId: id,
        onEvent: (event) => {
          if (done) return;
          switch (event.type) {
            case "ready":
              thread.current = event.conversationId;
              say(t("Je vous écoute…"));
              break;
            case "transcript":
              say(event.text);
              break;
            case "audio": {
              const samples = new Int16Array(
                Uint8Array.from(atob(event.audio), (c) => c.charCodeAt(0))
                  .buffer,
              );
              const buffer = audio.createBuffer(1, samples.length, 24000);
              buffer
                .getChannelData(0)
                .set(Float32Array.from(samples, (s) => s / 32768));
              const node = audio.createBufferSource();
              node.buffer = buffer;
              node.connect(audio.destination);
              queued.add(node);
              node.onended = () => queued.delete(node);
              cursor = Math.max(cursor, audio.currentTime);
              node.start(cursor);
              cursor += buffer.duration;
              break;
            }
            case "flush":
              queued.forEach((n) => n.stop());
              cursor = 0;
              break;
            case "ended":
              say(t("Appel terminé."));
              cleanup();
              break;
            case "error":
              say(event.reason);
              cleanup();
              break;
          }
        },
      });
    }
    start().catch((e) => {
      if (!done) {
        say(e.message);
        cleanup();
      }
    });
    return cleanup;
  }, [client, active, agentId, id]);
  function close() {
    setActive(false);
    if (thread.current) onEnd(thread.current);
  }
  return (
    <>
      <button
        className="icon"
        type="button"
        aria-label={t("Démarrer un appel")}
        onClick={() => {
          say(t("Connexion…"));
          thread.current = undefined;
          setMuted(false);
          setActive(true);
        }}
      >
        <AudioLines />
      </button>
      {active && (
        <Modal title={t("Conversation vocale")} close={close}>
          <p role="status">{caption}</p>
          <div className="row">
            <button
              type="button"
              className="icon"
              aria-label={t("Microphone")}
              aria-pressed={!muted}
              onClick={() => setMuted(!muted)}
            >
              {muted ? <MicOff /> : <Mic />}
            </button>
            <button type="button" className="primary" onClick={close}>
              <PhoneOff size={16} />
              {t("Raccrocher")}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
