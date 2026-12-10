import { useEffect, useRef } from "react";
import { createVisitorEmailGate } from "../../widget/renderVisitorEmailGate";
import { ensureKeyframes } from "../../widget/styles";
import type { ToolCallFormLabels } from "../../widget/toolCallLabels";

export interface VisitorEmailCardProps {
  labels: ToolCallFormLabels;
  /** Saves the email; the card shows a failure when it rejects. */
  onSubmit: (email: string) => Promise<void>;
  /** Focus the field: only when the visitor was already typing, never on page load. */
  autoFocus?: boolean;
}

/** The vanilla widget's email card, so both widgets ask the same way. */
export function VisitorEmailCard({ labels, onSubmit, autoFocus = false }: VisitorEmailCardProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  // The card reads this object again on relabel(), so it is updated in place.
  const labelsRef = useRef<ToolCallFormLabels>({ ...labels });
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const relabelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    ensureKeyframes();
    const gate = createVisitorEmailGate({
      labels: labelsRef.current,
      submit: (email) => onSubmitRef.current(email),
    });
    host.appendChild(gate.el);
    relabelRef.current = gate.relabel;
    if (autoFocus) gate.el.querySelector("input")?.focus({ preventScroll: true });
    return () => {
      relabelRef.current = null;
      gate.el.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    Object.assign(labelsRef.current, labels);
    relabelRef.current?.();
  }, [labels]);

  return <div ref={hostRef} style={{ margin: "auto 0", width: "100%" }} />;
}
