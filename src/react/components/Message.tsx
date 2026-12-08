import React from "react";
import type { AgoAttachment, AgoMessage } from "../../client/types";
import {
  canInlineImage,
  formatFileSize,
  safeAttachmentUrl,
} from "../../utils/attachments";
import { markerText } from "../../widget/handoffView";
import {
  AGENT_BUBBLE_BACKGROUND,
  ANSWER_IMAGE_MAX_HEIGHT,
  BORDER_COLOR,
  MUTED_TEXT_COLOR,
} from "../../widget/styles";
import { runningToolProgress } from "../../widget/toolCallLabels";
import { useUiCatalog } from "../hooks/useUiCatalog";
import { Markdown } from "./Markdown";

// ── Subcomponents ───────────────────────────────────────────────────

/**
 * Render one uploaded file. Only files the backend verified as safe images are
 * embedded inline as an `<img>`; everything else (and any unverified or spoofed
 * type) renders as a download link, never embedded. See `utils/attachments`.
 */
const AttachmentCard: React.FC<{
  attachment: AgoAttachment;
  /** An image on an answer is its content (a generated image): shown large. */
  large?: boolean;
}> = ({ attachment, large = false }) => {
  const href = safeAttachmentUrl(attachment.url);

  if (canInlineImage(attachment)) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="ago-message__image-link"
        style={{
          display: large ? "block" : "inline-block",
          maxWidth: "100%",
          textDecoration: "none",
        }}
      >
        <img
          src={href}
          alt={attachment.name}
          loading="lazy"
          className="ago-message__image"
          style={
            large
              ? {
                  maxWidth: "100%",
                  maxHeight: ANSWER_IMAGE_MAX_HEIGHT,
                  width: "auto",
                  height: "auto",
                  objectFit: "contain",
                  borderRadius: "10px",
                  border: `1px solid ${BORDER_COLOR}`,
                  display: "block",
                }
              : {
                  maxWidth: "180px",
                  maxHeight: "160px",
                  objectFit: "cover",
                  borderRadius: "10px",
                  border: "1px solid #dee3e8",
                  display: "block",
                }
          }
        />
      </a>
    );
  }

  const size = formatFileSize(attachment.fileSize);
  const inner = (
    <>
      <span style={{ fontSize: "16px", lineHeight: 1, flexShrink: 0 }} aria-hidden>
        📄
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: "160px",
          }}
          title={attachment.name}
        >
          {attachment.name}
        </span>
        {size && (
          <span style={{ fontSize: "11px", color: "#6b6d6f" }}>{size}</span>
        )}
      </span>
    </>
  );

  const cardStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 12px",
    borderRadius: "10px",
    border: "1px solid #dee3e8",
    // The chip sits on the messages area, outside the colored bubble, for the
    // user too: white text there was unreadable.
    backgroundColor: "#fff",
    color: "#30373e",
    fontSize: "13px",
    textDecoration: "none",
    maxWidth: "220px",
  };

  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="ago-message__file"
      style={cardStyle}
    >
      {inner}
    </a>
  ) : (
    <div className="ago-message__file" style={cardStyle}>
      {inner}
    </div>
  );
};

const Attachments: React.FC<{
  attachments: AgoAttachment[];
  isUser: boolean;
  large?: boolean;
}> = ({ attachments, isUser, large = false }) => (
  <div
    className="ago-message__attachments"
    style={{
      display: "flex",
      flexWrap: "wrap",
      gap: large ? "8px" : "6px",
      marginBottom: large ? 0 : "6px",
      marginTop: large ? "8px" : 0,
      justifyContent: isUser ? "flex-end" : "flex-start",
      maxWidth: large ? "100%" : "75%",
    }}
  >
    {attachments.map((attachment) => (
      <AttachmentCard
        key={attachment.id}
        attachment={attachment}
        large={large}
      />
    ))}
  </div>
);

/**
 * What a long-running tool shows while it works: "Creating the image…" and,
 * for an image, a pulsing placeholder in its place.
 */
const ToolProgress: React.FC<{ label: string; preview?: "image" }> = ({
  label,
  preview,
}) => (
  <div
    className="ago-message__tool-progress"
    role="status"
    aria-live="polite"
    style={{
      display: "flex",
      flexDirection: "column",
      gap: "8px",
      margin: "4px 0 8px",
      width: "100%",
    }}
  >
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "14px",
        color: MUTED_TEXT_COLOR,
      }}
    >
      <StreamingDots />
      <span>{label}</span>
    </div>
    {preview === "image" && (
      <div
        className="ago-message__image-skeleton"
        aria-hidden
        style={{
          width: "100%",
          maxWidth: "320px",
          aspectRatio: "4 / 3",
          borderRadius: "10px",
          border: `1px solid ${BORDER_COLOR}`,
          backgroundColor: AGENT_BUBBLE_BACKGROUND,
          animation: "ago-skeleton-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        }}
      >
        <style>{`@keyframes ago-skeleton-pulse { 50% { opacity: 0.5; } }`}</style>
      </div>
    )}
  </div>
);

const SourceCard: React.FC<{
  source: { id: string; title: string; url?: string };
  index: number;
}> = ({ source, index }) => {
  const card = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        width: "100%",
        minWidth: 0,
      }}
    >
      <div
        style={{
          flexShrink: 0,
          width: "18px",
          height: "18px",
          borderRadius: "3px",
          border: "1px solid #1b5fc4",
          color: "#1b5fc4",
          fontSize: "11px",
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f0f4ff",
        }}
      >
        {index + 1}
      </div>
      <div
        style={{
          fontSize: "12px",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: "#30373e",
        }}
        title={source.title}
      >
        {source.title}
      </div>
    </div>
  );

  const containerStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    padding: "8px 10px",
    border: "1px solid #dee3e8",
    borderRadius: "8px",
    backgroundColor: "#fff",
    cursor: source.url ? "pointer" : "default",
    textDecoration: "none",
    color: "inherit",
    minWidth: 0,
    transition: "border-color 0.15s",
  };

  if (source.url) {
    return (
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        style={containerStyle}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLElement).style.borderColor = "#1b5fc4";
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLElement).style.borderColor = "#dee3e8";
        }}
      >
        {card}
      </a>
    );
  }

  return <div style={containerStyle}>{card}</div>;
};

export const StreamingDots: React.FC = () => (
  <div style={{ display: "flex", gap: "4px", padding: "4px 0" }}>
    {[0, 1, 2].map((i) => (
      <div
        key={i}
        style={{
          width: "6px",
          height: "6px",
          borderRadius: "50%",
          // currentColor, not a fixed grey: the dots are the one thing that has
          // to stay legible on a light panel AND on a dark sheet.
          backgroundColor: "currentColor",
          opacity: 0.55,
          animation: "ago-pulse 1.2s ease-in-out infinite",
          animationDelay: `${i * 0.2}s`,
        }}
      />
    ))}
    <style>{`
      @keyframes ago-pulse {
        0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
        40% { opacity: 1; transform: scale(1); }
      }
    `}</style>
  </div>
);

// ── Main component ──────────────────────────────────────────────────

export interface MessageProps {
  message: AgoMessage;
  className?: string;
  /** Show the agent name above assistant messages. Defaults to `false`. */
  showAgentName?: boolean;
  /**
   * Whether this is the last message in the list. Follow-up suggestions only
   * render on the last message. Defaults to `false`.
   */
  isLast?: boolean;
  /**
   * Called when the user clicks a suggested follow-up reply. When omitted the
   * follow-up buttons render but are not interactive (backwards-compatible).
   */
  onFollowUpClick?: (reply: string) => void;
  /**
   * Show the animated dots for an answer that has not started writing yet.
   * Defaults to `true`. Pass `false` when something else on screen already
   * reports progress (an activity row naming the running function): the empty
   * bubble is then dropped entirely rather than left as a blank box.
   */
  showStreamingDots?: boolean;
  /**
   * Rendered under an assistant bubble, above the suggested replies. Meant for
   * `<MessageFeedback messageId={message.id} />`, but takes any node.
   */
  feedback?: React.ReactNode;
}

export const Message: React.FC<MessageProps> = ({
  message,
  className = "",
  showAgentName = false,
  isLast = false,
  onFollowUpClick,
  showStreamingDots = true,
  feedback,
}) => {
  const catalog = useUiCatalog();
  if (message.role === "system") {
    // Only known markers render; any other system event is model context.
    if (!message.marker) return null;
    return (
      <div
        className={`ago-message ago-message--system ${className}`}
        role="note"
        style={{
          textAlign: "center",
          color: "#6b6d6f",
          fontSize: "12px",
          lineHeight: "18px",
          margin: "8px 16px 16px",
        }}
      >
        {markerText(message.marker, catalog.handoff)}
      </div>
    );
  }
  const isStaff = message.role === "staff";
  const authorName = isStaff
    ? message.staffName || catalog.handoff.staffFallback
    : message.agent?.displayName || message.agent?.name;
  const isUser = message.role === "user";
  // WAITING_CLIENT = paused on client function results mid-turn: still streaming
  // from the user's point of view (the SDK resumes the same message).
  const isStreaming = message.status === "IN_PROGRESS" || message.status === "WAITING_CLIENT";
  // A long-running tool (image generation) says what it is doing, in place of
  // the dots until the answer text starts.
  const toolProgress = isUser ? null : runningToolProgress(message);
  const hasAttachments = !!message.attachments && message.attachments.length > 0;

  return (
    <div
      className={`ago-message ago-message--${message.role} ${className}`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: isUser ? "flex-end" : "flex-start",
        marginBottom: "16px",
      }}
    >
      {/* Agent name for assistant messages */}
      {!isUser && (isStaff || (showAgentName && message.agent)) && (
        <div
          className="ago-message__agent"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "13px",
            fontWeight: 500,
            color: "#30373e",
            marginBottom: "6px",
            padding: "0 4px",
          }}
        >
          {authorName}
        </div>
      )}

      {/* Sources (above message content, like the main app) */}
      {!isUser && message.sources && message.sources.length > 0 && (
        <div
          className="ago-message__sources"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "6px",
            marginBottom: "10px",
            width: "100%",
            maxWidth: "85%",
          }}
        >
          {message.sources.map((source, i) => (
            <SourceCard key={source.id} source={source} index={i} />
          ))}
        </div>
      )}

      {/* The user's uploads, above their bubble */}
      {isUser && hasAttachments && (
        <Attachments attachments={message.attachments!} isUser />
      )}

      {toolProgress && (
        <ToolProgress
          label={catalog.form[toolProgress.label]}
          preview={toolProgress.preview}
        />
      )}

      {/* Message bubble — hidden for an attachment-only message (no empty box),
          and for a not-yet-written answer when the caller is already showing
          what the agent is doing somewhere else (no dots next to that row). */}
      {(message.content || (isStreaming && showStreamingDots && !toolProgress)) && (
        <div
          className="ago-message__content"
          style={{
            maxWidth: isUser ? "75%" : "100%",
            padding: isUser ? "10px 14px" : "2px 8px",
            borderRadius: isUser ? "16px" : "0",
            backgroundColor: isUser ? "#03182f" : "transparent",
            color: isUser ? "#fff" : "#30373e",
            wordBreak: "break-word",
            fontSize: "16px",
            lineHeight: "1.6",
          }}
        >
          {message.content ? (
            <Markdown content={message.content} />
          ) : (
            isStreaming && showStreamingDots && <StreamingDots />
          )}
        </div>
      )}

      {/* Files on an answer (a generated image) are its content: after the text. */}
      {!isUser && hasAttachments && (
        <Attachments attachments={message.attachments!} isUser={false} large />
      )}

      {/* Thumbs sit right under the answer they judge. */}
      {!isUser && !isStaff && feedback}

      {/* Follow-up replies — only on the last message, so stale suggestions
          disappear once the user sends their next message. */}
      {isLast &&
        message.followUpReplies &&
        message.followUpReplies.length > 0 && (
          <div
            className="ago-message__followups"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              marginTop: "10px",
            }}
          >
            {message.followUpReplies.map((reply, i) => (
              <button
                key={i}
                type="button"
                className="ago-message__followup-btn"
                disabled={!onFollowUpClick}
                onClick={
                  onFollowUpClick ? () => onFollowUpClick(reply) : undefined
                }
                style={{
                  // Suggested replies are the primary tap target of the
                  // suggestion pattern; 36px was under the 44px minimum.
                  minHeight: "44px",
                  padding: "6px 14px",
                  fontSize: "13px",
                  borderRadius: "16px",
                  border: "1px solid #dee3e8",
                  backgroundColor: "#fff",
                  color: "#30373e",
                  cursor: onFollowUpClick ? "pointer" : "default",
                  transition: "border-color 0.15s",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor =
                    "#1b5fc4";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor =
                    "#dee3e8";
                }}
              >
                {reply}
              </button>
            ))}
          </div>
        )}
    </div>
  );
};
