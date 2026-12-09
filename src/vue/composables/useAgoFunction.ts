import { onMounted, onUnmounted } from "vue";
import type { AgoNavigationOptions } from "../../functions/navigation";
import type {
  AgoPageStateOptions,
  AgoStateControl,
  ClientFunctionHandler,
  ClientFunctionSchema,
  WebMCPToolMeta,
} from "../../functions/types";
import { useAgo } from "./useAgo";

/**
 * Register a client-side function with auto-cleanup on unmount.
 *
 * ```ts
 * useAgoFunction("showToast", {
 *   description: "Show a toast",
 *   parameters: { type: "object", properties: { message: { type: "string" } } },
 *   handler: async (args) => { toast(args.message); return { shown: true }; },
 * });
 * ```
 */
export function useAgoFunction(
  name: string,
  options: {
    description: string;
    parameters: ClientFunctionSchema["parameters"];
    handler: ClientFunctionHandler;
    /**
     * Max serialized result size in bytes before the SDK truncates it to a
     * flagged preview (default: `AgoConfig.maxFunctionResultBytes`, 50 000).
     * `Infinity` disables the guard for this function.
     */
    maxResultBytes?: number;
    /**
     * Require explicit user approval before this function runs (pause mode
     * only). See `AgoConfig.approvalPolicy`.
     */
    requiresApproval?: boolean;
    /**
     * WebMCP metadata, read only when the bridge is on (`AgoConfig.webmcp`).
     * `false` keeps this function out of WebMCP.
     */
    webmcp?: WebMCPToolMeta | false;
    /** `false` keeps this function away from remote assistance. */
    remote?: boolean;
  }
): void {
  const client = useAgo();

  onMounted(() => {
    client.registerFunction(name, options.handler, {
      description: options.description,
      parameters: options.parameters,
      maxResultBytes: options.maxResultBytes,
      requiresApproval: options.requiresApproval,
      webmcp: options.webmcp,
      remote: options.remote,
    });
  });

  onUnmounted(() => {
    client.unregisterFunction(name);
  });
}

export interface AgoRoute {
  name: string;
  path: string;
  description: string;
  /** Groups this route for `catalogue: "onDemand"`. Unused otherwise. */
  section?: string;
}

/**
 * Register navigation routes with auto-cleanup on unmount.
 * Works with vue-router's `useRouter().push`.
 *
 * ```ts
 * const router = useRouter();
 * useAgoNavigation((path) => router.push(path), [
 *   { name: "dashboard", path: "/dashboard", description: "Main dashboard" },
 * ]);
 * ```
 */
export function useAgoNavigation(
  navigate: ((path: string) => void) | null,
  routes: AgoRoute[],
  opts?: AgoNavigationOptions
): void {
  const client = useAgo();

  onMounted(() => {
    client.registerNavigationFunction(navigate, routes, {
      catalogue: opts?.catalogue === "onDemand" ? "onDemand" : "inline",
      getCurrentPath: opts?.getCurrentPath,
      fullPageLoad: opts?.fullPageLoad,
      prerender: opts?.prerender,
      viewTransition: opts?.viewTransition,
    });
  });

  onUnmounted(() => {
    client.unregisterNavigationFunction();
  });
}

/**
 * Register editable page-state controls with auto-cleanup on unmount.
 * The state-mutation mirror of `useAgoNavigation`: the agent can change the
 * current page's state (filters, sort, view mode…) and read it back.
 *
 * ```ts
 * const status = ref("all");
 * useAgoPageState([
 *   {
 *     name: "statusFilter",
 *     description: "Filter the list by review status",
 *     schema: { type: "string", enum: ["all", "pending", "approved"] },
 *     get: () => status.value,
 *     set: (v) => { status.value = v as string; },
 *   },
 * ]);
 * ```
 *
 * Pass `opts.data` to also hand the agent what the page ends up displaying, as
 * the result of its own `setPageState` call:
 *
 * ```ts
 * useAgoPageState(controls, {
 *   data: {
 *     description: "The rows matching the current filters.",
 *     get: () => rows.value,
 *     isLoading: () => isFetching.value,
 *   },
 * });
 * ```
 */
export function useAgoPageState(
  controls: AgoStateControl[],
  opts?: AgoPageStateOptions
): void {
  const client = useAgo();
  const fnName = opts?.functionName ?? "setPageState";

  onMounted(() => {
    // Closures over refs are already live in Vue, so the options go through
    // untouched — only the name is defaulted.
    client.registerPageStateFunction(controls, { ...opts, functionName: fnName });
  });

  onUnmounted(() => {
    client.unregisterPageStateFunction(fnName);
  });
}
