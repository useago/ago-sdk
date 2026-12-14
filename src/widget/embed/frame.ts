import {
  createEmbedFormView,
  type EmbedFormViewOptions,
} from "../renderEmbedForm";

type FrameData = Pick<
  EmbedFormViewOptions,
  | "embedHtml"
  | "description"
  | "ticket"
  | "email"
  | "labels"
  | "message"
  | "successMessage"
>;

window.addEventListener(
  "message",
  (event: MessageEvent<FrameData>) => {
    if (event.source !== window.parent || !event.ports[0]) return;
    const channel = event.ports[0];
    const view = createEmbedFormView({
      ...event.data,
      state: { status: "loading" },
      onSubmitted: (values) => channel.postMessage(values),
    });
    document.body.appendChild(view.el);
  },
  { once: true },
);
