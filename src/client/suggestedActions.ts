import type { GuidedQuestion, SuggestedActions } from "./types";

export function mapSuggestedActions(
  raw?: SuggestedActions | null,
): SuggestedActions | undefined {
  if (!Array.isArray(raw?.questions)) return;
  const questions: GuidedQuestion[] = [];
  for (const item of raw.questions) {
    if (
      typeof item?.question !== "string" ||
      !item.question.trim() ||
      !Array.isArray(item.options)
    )
      continue;
    const options = item.options.filter(
      (option) => typeof option === "string" && option.trim(),
    );
    if (options.length) questions.push({ question: item.question, options });
  }
  return questions.length ? { questions } : undefined;
}
