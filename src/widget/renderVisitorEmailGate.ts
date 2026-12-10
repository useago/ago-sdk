import { AgoApiError } from "../client/errors";
import { mailIcon, spinnerIcon } from "./icons";
import {
  applyControlState,
  EMAIL_PATTERN,
  errorEl,
  SUBMIT_BACKGROUND,
} from "./renderTicketForm";
import {
  ACCENT_COLOR,
  AGENT_BUBBLE_BACKGROUND,
  BORDER_COLOR,
  BRAND_TEXT_COLOR,
  css,
  div,
  MUTED_TEXT_COLOR,
  PANEL_BACKGROUND,
  SHADOW_SM,
  TEXT_COLOR,
} from "./styles";
import type { ToolCallFormLabels } from "./toolCallLabels";

export interface VisitorEmailGateOptions {
  /** Read again by `relabel()`: the widget updates this object in place. */
  labels: ToolCallFormLabels;
  /** Saves the email; the gate shows a failure when it rejects. */
  submit: (email: string) => Promise<void>;
}

export interface VisitorEmailGate {
  el: HTMLElement;
  /** Re-apply the labels after a language change, keeping what was typed. */
  relabel: () => void;
}

type GateError = "emailRequired" | "emailInvalid" | "visitorEmailFailed";

/**
 * The email an anonymous visitor gives before their first message, when
 * their permission asks for it. Built once per gate so a half-typed address
 * survives re-renders.
 */
export function createVisitorEmailGate(opts: VisitorEmailGateOptions): VisitorEmailGate {
  const { labels } = opts;
  const form = document.createElement("form");
  form.className = "ago-visitor-email";
  form.noValidate = true;
  form.setAttribute("aria-labelledby", "ago-visitor-email-title");
  css(form, {
    display: "flex",
    flexDirection: "column",
    gap: "20px",
    width: "100%",
    maxWidth: "400px",
    margin: "8px auto 16px",
    padding: "24px 20px",
    boxSizing: "border-box",
    borderRadius: "24px",
    border: `1px solid ${BORDER_COLOR}`,
    boxShadow: SHADOW_SM,
    backgroundColor: PANEL_BACKGROUND,
    color: TEXT_COLOR,
    fontSize: "16px",
    lineHeight: "24px",
  });

  const intro = div({
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
    textAlign: "center",
  });
  const badge = div({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "44px",
    height: "44px",
    marginBottom: "4px",
    borderRadius: "50%",
    backgroundColor: AGENT_BUBBLE_BACKGROUND,
    color: ACCENT_COLOR,
  });
  badge.appendChild(mailIcon({ size: 22 }));
  const title = document.createElement("h3");
  title.id = "ago-visitor-email-title";
  css(title, {
    margin: "0",
    fontFamily: "inherit",
    fontSize: "18px",
    lineHeight: "26px",
    fontWeight: "600",
    letterSpacing: "normal",
    color: TEXT_COLOR,
  });
  const description = document.createElement("p");
  css(description, { margin: "0", fontSize: "14px", lineHeight: "20px", color: MUTED_TEXT_COLOR });
  intro.append(badge, title, description);

  const input = document.createElement("input");
  input.type = "email";
  input.id = "ago-visitor-email";
  input.autocomplete = "email";
  applyControlState(input, false, false);
  css(input, { borderRadius: "12px", padding: "10px 14px", minHeight: "44px" });

  const button = document.createElement("button");
  button.type = "submit";
  button.className = "ago-visitor-email__submit";
  css(button, {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    width: "100%",
    minHeight: "44px",
    padding: "8px 16px",
    border: "none",
    borderRadius: "12px",
    backgroundColor: SUBMIT_BACKGROUND,
    color: BRAND_TEXT_COLOR,
    font: "inherit",
    fontWeight: "600",
    cursor: "pointer",
    transition: "filter 0.15s",
  });
  const buttonLabel = document.createElement("span");
  button.appendChild(buttonLabel);
  button.addEventListener("mouseenter", () => {
    if (!button.disabled) button.style.filter = "brightness(0.9)";
  });
  button.addEventListener("mouseleave", () => {
    button.style.filter = "";
  });

  const field = div({ display: "flex", flexDirection: "column", gap: "8px" });
  field.appendChild(input);

  let error: HTMLParagraphElement | null = null;
  let errorKey: GateError | null = null;
  function showError(key: GateError | null): void {
    error?.remove();
    error = null;
    errorKey = key;
    input.style.borderColor = key ? "#ef4444" : "";
    input.setAttribute("aria-invalid", key ? "true" : "false");
    if (!key) return;
    error = errorEl(labels[key]);
    error.setAttribute("role", "alert");
    field.appendChild(error);
  }

  function relabel(): void {
    title.textContent = labels.visitorEmailTitle;
    description.textContent = labels.visitorEmailDescription;
    input.placeholder = labels.emailPlaceholder;
    input.setAttribute("aria-label", labels.yourEmail);
    buttonLabel.textContent = labels.visitorEmailSubmit;
    if (error && errorKey) error.textContent = labels[errorKey];
  }

  function setSaving(saving: boolean): void {
    button.disabled = saving;
    input.disabled = saving;
    button.setAttribute("aria-busy", saving ? "true" : "false");
    button.style.cursor = saving ? "default" : "pointer";
    button.style.filter = "";
    button.querySelector("svg")?.remove();
    if (!saving) return;
    const spinner = spinnerIcon({ size: 18 });
    spinner.style.animation = "ago-spin 1s linear infinite";
    button.prepend(spinner);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const email = input.value.trim();
    if (!email) return showError("emailRequired");
    if (!EMAIL_PATTERN.test(email)) return showError("emailInvalid");
    showError(null);
    setSaving(true);
    opts.submit(email).catch((err: unknown) => {
      setSaving(false);
      // The server validates too: a 400 is an address it does not accept.
      const rejected = err instanceof AgoApiError && err.statusCode === 400;
      showError(rejected ? "emailInvalid" : "visitorEmailFailed");
      input.focus();
    });
  });

  form.append(intro, field, button);
  relabel();
  return { el: form, relabel };
}
