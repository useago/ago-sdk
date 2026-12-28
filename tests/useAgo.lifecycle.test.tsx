import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { AgoClient } from "../src/client/AgoClient";
import { useAgo } from "../src/react/hooks/useAgo";

it("releases only the committed client's error watcher when switching widgets in StrictMode", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const original = console.error;
  const root = createRoot(document.createElement("div"));
  let client!: AgoClient;
  function Harness({ widgetId }: { widgetId: string }) {
    client = useAgo({ baseUrl: "https://example.test", widgetId, errorWatcher: true }).client;
    return null;
  }
  const render = (id: string) =>
    act(async () => root.render(<StrictMode><Harness widgetId={id} /></StrictMode>));
  try {
    await render("one");
    const first = client;
    first.reportError(new Error("first"));
    expect(first.getRecentErrors()).toHaveLength(1);

    await render("two");
    expect(client).not.toBe(first);
    expect(first.getRecentErrors()).toEqual([]);
    client.reportError(new Error("second"));
    expect(client.getRecentErrors()).toHaveLength(1);
    await act(async () => root.render(null));
    expect(console.error).toBe(original);
  } finally {
    await act(async () => root.unmount());
    console.error = original;
    vi.unstubAllGlobals();
  }
});
