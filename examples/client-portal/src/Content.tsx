import { t } from "./locale";
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Markdown as SdkMarkdown } from "@useago/sdk/react";
import { Copy, Check } from "lucide-react";

function Diagram({ source }: { source: string }) {
  const id = "ago-diagram-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [image, setImage] = useState("");
  useEffect(() => {
    let url = "";
    let disposed = false;
    setImage("");
    const timeout = setTimeout(async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        if (disposed) return;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          flowchart: { htmlLabels: false },
          suppressErrorRendering: true,
        });
        const { svg } = await mermaid.render(id, source);
        if (disposed) return;
        url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        setImage(url);
      } catch {
        // Incomplete diagrams stay readable as source during streaming.
      }
    }, 200);
    return () => {
      disposed = true;
      clearTimeout(timeout);
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, id]);
  return image ? (
    <img className="diagram" src={image} alt={t("Diagramme Mermaid")} />
  ) : (
    <pre>{source}</pre>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  const [done, setDone] = useState(false);
  const props = isValidElement<{ children?: ReactNode; className?: string }>(
    child,
  )
    ? child.props
    : null;
  const text = String(props?.children ?? "");
  const language = props?.className?.replace(/^language-/, "");
  return (
    <div className="snippet">
      <div className="row">
        <small>{language || t("Code")}</small>
        <button
          className="icon"
          aria-label={t("Copier le code")}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setDone(true);
              setTimeout(() => setDone(false), 1800);
            } catch {
              setDone(false);
            }
          }}
        >
          {done ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      {language === "mermaid" ? (
        <Diagram source={text} />
      ) : (
        <pre>{children}</pre>
      )}
    </div>
  );
}

export function Markdown({
  components,
  ...props
}: ComponentProps<typeof SdkMarkdown>) {
  return (
    <SdkMarkdown {...props} components={{ pre: CodeBlock, ...components }} />
  );
}

function embedUrl(url: URL) {
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) {
    const id =
      host === "youtu.be"
        ? parts[0]
        : parts[0] === "watch"
          ? url.searchParams.get("v")
          : parts[1];
    if (id && /^[\w-]{11}$/.test(id)) {
      const start = (
        url.searchParams.get("t") || url.searchParams.get("start")
      )?.replace(/s$/, "");
      return (
        "https://www.youtube-nocookie.com/embed/" +
        id +
        (start && /^\d+$/.test(start) ? "?start=" + start : "")
      );
    }
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const [, id, hash] =
      url.pathname.match(/^\/(?:video\/)?(\d+)(?:\/([\w-]+))?/) || [];
    const key = hash || url.searchParams.get("h");
    if (id)
      return (
        "https://player.vimeo.com/video/" +
        id +
        (key ? "?h=" + encodeURIComponent(key) : "")
      );
  }
  const id = parts.at(-1);
  if (id && /^[\w-]+$/.test(id)) {
    if (host === "app.guideflow.com" && ["embed", "player"].includes(parts[0]))
      return "https://app.guideflow.com/embed/" + id;
    if (
      ["app.guidde.com", "embed.app.guidde.com"].includes(host) &&
      parts.includes("playbooks")
    )
      return "https://embed.app.guidde.com/playbooks/" + id;
  }
}
export function WelcomeVideo({ url }: { url: string }) {
  const frame = embedUrl(new URL(url));
  return frame ? (
    <iframe
      title={t("Vidéo de présentation")}
      className="video"
      allow="fullscreen; picture-in-picture"
      src={frame}
      referrerPolicy="strict-origin-when-cross-origin"
    />
  ) : (
    <video src={url} controls playsInline />
  );
}
