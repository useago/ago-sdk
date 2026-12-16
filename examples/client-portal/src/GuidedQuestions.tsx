import { t } from "./locale";
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, X } from "lucide-react";
import type { GuidedQuestion } from "@useago/sdk";

export function GuidedQuestions({
  questions,
  submit,
  dismiss,
}: {
  questions: GuidedQuestion[];
  submit: (text: string) => void;
  dismiss: () => void;
}) {
  const [index, go] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const current = questions[index];
  const draft = drafts[index] ?? "";
  function next(value: string) {
    const updated = { ...answers, [index]: value };
    setAnswers(updated);
    if (index + 1 < questions.length) {
      go(index + 1);
      return;
    }
    const text = questions
      .flatMap((item, i) =>
        updated[i] ? [`Q : ${item.question}\nR : ${updated[i]}`] : [],
      )
      .join("\n");
    if (text) submit(text);
    else dismiss();
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector("dialog[open], .shell.open")
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        next("");
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest("input,textarea,select"))
      )
        return;
      if (/^[1-9]$/.test(event.key)) {
        const value = current.options[Number(event.key) - 1];
        if (value) {
          event.preventDefault();
          next(value);
        }
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  return (
    <section className="guided" aria-label={t("Questions guidées")}>
      <div className="row">
        <span className="muted">
          {t("Question")} {index + 1} {t("sur")} {questions.length}
        </span>
        <button
          className="icon"
          aria-label={t("Fermer les questions")}
          onClick={dismiss}
        >
          <X />
        </button>
      </div>
      <h3 aria-live="polite">{current.question}</h3>
      <div>
        {current.options.map((option, i) => (
          <button
            key={i}
            className="chip"
            aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
            aria-pressed={answers[index] === option}
            onClick={() => next(option)}
          >
            {option}
          </button>
        ))}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim()) next(draft.trim());
        }}
      >
        <input
          value={draft}
          aria-label={t("Autre réponse")}
          placeholder={t("Autre réponse…")}
          onChange={(e) => setDrafts({ ...drafts, [index]: e.target.value })}
        />
        <button
          className="send"
          disabled={!draft.trim()}
          aria-label={t("Valider ma réponse")}
        >
          <ArrowRight size={18} />
        </button>
      </form>
      <div className="row">
        <button
          className="link"
          disabled={!index}
          onClick={() => go(index - 1)}
        >
          <ChevronLeft size={16} />
          {t("Retour")}
        </button>
        <button
          className="link"
          aria-keyshortcuts="Escape"
          onClick={() => next("")}
        >
          {t("Passer")}
        </button>
      </div>
    </section>
  );
}
