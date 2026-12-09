import { logger } from "../utils/logger";
import type { ClientFunctionDefinition } from "./types";

/** A navigable page. `path` may carry `:param` placeholders. */
export interface NavRoute {
  name: string;
  path: string;
  description: string;
  /** Only read under `catalogue: "onDemand"`. */
  section?: string;
}

/**
 * Where the route catalogue lives: `"inline"` (default) in `navigateToPage`'s
 * description, or `"onDemand"` in a `listPages` companion's result.
 *
 * `getCurrentPath` returns the path the user is on, matched against the routes
 * to report the current page. Defaults to `window.location.pathname`; pass it
 * where there is no URL bar, e.g. expo-router's `usePathname()` in React Native.
 */
export type AgoNavigationOptions = (
  | { catalogue?: "inline" }
  | { catalogue: "onDemand" }
) & {
  getCurrentPath?: () => string | null | undefined;
  /**
   * The site reloads the whole page on navigation (PrestaShop, WordPress,
   * Magento...). The SDK then navigates only at a clean pause point (the result
   * is submitted and the turn paused), and resumes the turn on the next page.
   * Defaults to `true` when no `navigate` callback is passed.
   */
  fullPageLoad?: boolean;
  /**
   * Full page loads only: load the target in the background as soon as the
   * agent picks it, so the switch is instant. `true` prerenders (Speculation
   * Rules), `"prefetch"` only fetches the HTML. Browsers without Speculation
   * Rules get a `<link rel="prefetch">`. Default `false`.
   */
  prerender?: boolean | "prefetch";
  /**
   * Full page loads only: animate agent navigations with a cross-document view
   * transition (`@view-transition { navigation: auto }`), so the chat panel
   * stays in place. Navigations the visitor makes keep the site's own behavior.
   * Ignored where the browser lacks it. Default `false`.
   */
  viewTransition?: boolean;
};

export const NAVIGATE_FUNCTION = "navigateToPage";
export const LIST_PAGES_FUNCTION = "listPages";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Names of the `:param` placeholders in a route path, in order. */
export function routeParamNames(path: string): string[] {
  return path
    .split("/")
    .filter((seg) => seg.startsWith(":"))
    .map((seg) => seg.slice(1));
}

/**
 * Fill the `:param` placeholders of a route path with agent-supplied values.
 * Returns the resolved path plus the placeholders that had no value, so the
 * caller can send the agent a correctable error instead of a broken URL.
 */
export function fillRouteParams(
  path: string,
  params: Record<string, unknown>
): { path: string; missing: string[] } {
  const missing: string[] = [];
  const filled = path
    .split("/")
    .map((seg) => {
      if (!seg.startsWith(":")) return seg;
      const name = seg.slice(1);
      const value = params[name];
      if (value === undefined || value === null || value === "") {
        missing.push(name);
        return seg;
      }
      return encodeURIComponent(String(value));
    })
    .join("/");
  return { path: filled, missing };
}

/**
 * Resolve which registered route a pathname corresponds to, so the agent can be
 * told the current page by the same name it uses to navigate.
 *
 * Precedence: exact path, then parameterised path (`/users/:id`), then the
 * longest static path that prefixes the pathname (nested routes). Returns
 * `undefined` when nothing matches.
 */
export function matchRoute(
  pathname: string,
  routes: NavRoute[]
): NavRoute | undefined {
  const exact = routes.find((r) => r.path === pathname);
  if (exact) return exact;

  const parameterised = routes.find((r) => {
    if (!r.path.includes(":")) return false;
    const pattern =
      "^" +
      r.path
        .split("/")
        .map((seg) => (seg.startsWith(":") ? "[^/]+" : escapeRegExp(seg)))
        .join("/") +
      "/?$";
    return new RegExp(pattern).test(pathname);
  });
  if (parameterised) return parameterised;

  return routes
    .filter((r) => r.path !== "/" && pathname.startsWith(r.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

/**
 * The route a pathname IS (exact path, then `:param` pattern), with its
 * decoded params. Unlike {@link matchRoute}, never a prefix match: a link to
 * `/orders/42/edit` is not the `/orders` page.
 */
export function matchRoutePath(
  pathname: string,
  routes: NavRoute[]
): { route: NavRoute; params: Record<string, string> } | undefined {
  const exact = routes.find((r) => r.path === pathname);
  if (exact) return { route: exact, params: {} };

  for (const route of routes) {
    if (!route.path.includes(":")) continue;
    const pattern =
      "^" +
      route.path
        .split("/")
        .map((seg) => (seg.startsWith(":") ? "([^/]+)" : escapeRegExp(seg)))
        .join("/") +
      "/?$";
    const match = new RegExp(pattern).exec(pathname);
    if (!match) continue;
    const params: Record<string, string> = {};
    routeParamNames(route.path).forEach((name, i) => {
      try {
        params[name] = decodeURIComponent(match[i + 1]);
      } catch {
        params[name] = match[i + 1];
      }
    });
    return { route, params };
  }
  return undefined;
}

/** Declared sections, in first-seen order. Empty when no route declares one. */
export function routeSections(routes: NavRoute[]): string[] {
  return [
    ...new Set(routes.map((r) => r.section).filter((s): s is string => !!s)),
  ];
}

/** One `"inline"` catalogue line. */
function catalogueLine(route: NavRoute): string {
  const params = routeParamNames(route.path);
  const note =
    params.length > 0
      ? ` (requires ${params.map((p) => `"${p}"`).join(", ")})`
      : "";
  return `- "${route.name}"${note}: ${route.description}`;
}

/**
 * The `navigateToPage` function. Under `"onDemand"` the catalogue moves to
 * {@link createListPagesFunction} and only the `page` enum stays in the schema.
 */
export function createNavigationFunction(
  navigate: (path: string) => void,
  routes: NavRoute[],
  opts?: AgoNavigationOptions
): ClientFunctionDefinition {
  const onDemand = opts?.catalogue === "onDemand";
  const sections = routeSections(routes);

  if (!onDemand && sections.length > 0) {
    logger.log(
      'registerNavigationFunction: routes declare "section" but catalogue is "inline", so it is unused. Set catalogue: "onDemand" to use it.'
    );
  }
  const continuationDescription =
    "Available functions depend on the current page. After navigation, you will receive the destination page’s available functions and current state. Use them to complete any remaining actions in the user’s request.";
  // The section names are not repeated here: they are already the `section`
  // enum of `listPages`, which the agent reads in the same prompt.
  const description = onDemand
    ? `Navigate the user to a page. Call ${LIST_PAGES_FUNCTION} for what a page name means. ${continuationDescription}`
    : `Navigate the user to a page in the application. ${continuationDescription} Available pages:\n${routes
        .map(catalogueLine)
        .join("\n")}`;

  // One top-level argument per distinct placeholder, listing the pages that
  // need it. Flat scalar properties are what schemas support end to end.
  const paramUsage = new Map<string, string[]>();
  for (const r of routes) {
    for (const param of routeParamNames(r.path)) {
      paramUsage.set(param, [...(paramUsage.get(param) ?? []), r.name]);
    }
  }

  const routeNames = routes.map((r) => r.name);
  const properties: ClientFunctionDefinition["parameters"]["properties"] = {
    page: {
      type: "string",
      description: "The page to navigate to",
      enum: routeNames,
    },
  };
  for (const [param, usedBy] of paramUsage) {
    if (param === "page") {
      logger.error(
        'registerNavigationFunction: a ":page" placeholder collides with the "page" argument and is ignored. Rename the placeholder.'
      );
      continue;
    }
    properties[param] = {
      type: "string",
      description: `Value for ":${param}" in the page path. Required when page is ${usedBy
        .map((n) => `"${n}"`)
        .join(" or ")}.`,
    };
  }

  return {
    name: NAVIGATE_FUNCTION,
    description,
    parameters: { type: "object", properties, required: ["page"] },
    webmcp: { navigates: true },
    handler: async (args) => {
      const pageName = args.page as string;
      const route = routes.find((r) => r.name === pageName);
      if (!route) {
        // Under "onDemand" the names are not in the description, so hand them
        // back: a wrong guess self-heals instead of costing a listPages call.
        return onDemand
          ? {
              success: false,
              error: `Unknown page: ${pageName}`,
              pages: routeNames,
            }
          : { success: false, error: `Unknown page: ${pageName}` };
      }

      // Params arrive as top-level arguments. Some models still nest them
      // under a "params" object (or a JSON string of one); accept those too.
      let nested: Record<string, unknown> = {};
      if (typeof args.params === "string") {
        try {
          nested = JSON.parse(args.params) as Record<string, unknown>;
        } catch {
          // fall through to the missing-params error below
        }
      } else if (args.params && typeof args.params === "object") {
        nested = args.params as Record<string, unknown>;
      }

      const values: Record<string, unknown> = {};
      for (const name of routeParamNames(route.path)) {
        values[name] = args[name] ?? nested[name];
      }

      const { path, missing } = fillRouteParams(route.path, values);
      if (missing.length > 0) {
        const example = missing.map((m) => `"${m}": "..."`).join(", ");
        return {
          success: false,
          error: `Page "${pageName}" needs ${missing
            .map((m) => `"${m}"`)
            .join(", ")}. Retry with { "page": "${pageName}", ${example} }.`,
        };
      }

      if (opts?.fullPageLoad) {
        const target = resolveSameOrigin(path);
        if (!target) {
          return {
            success: false,
            error: `Page "${pageName}" is not on this site.`,
          };
        }
        // Already there: nothing to load, the turn just goes on.
        if (isCurrentUrl(target)) {
          return { success: true, navigatedTo: path, alreadyOnPage: true };
        }
      }

      navigate(path);
      return { success: true, navigatedTo: path };
    },
  };
}

/**
 * `path` as a URL on this page's origin, or `null` when it points elsewhere.
 * A full page load only ever stays on the site it started from.
 */
export function resolveSameOrigin(path: string): URL | null {
  if (typeof window === "undefined" || !window.location) return null;
  try {
    const url = new URL(path, window.location.href);
    if (url.origin !== window.location.origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

function isCurrentUrl(url: URL): boolean {
  const here = window.location;
  return url.pathname === here.pathname && url.search === here.search;
}

/**
 * Carries the catalogue as a call result rather than in every message.
 * Registered only under `catalogue: "onDemand"`.
 */
export function createListPagesFunction(
  routes: NavRoute[]
): ClientFunctionDefinition {
  const sections = routeSections(routes);
  // No `:param` requirement: that parameter's own description already states it.
  const entry = (route: NavRoute) => ({
    name: route.name,
    description: route.description,
  });

  return {
    name: LIST_PAGES_FUNCTION,
    description: `List what each page name of ${NAVIGATE_FUNCTION} means.`,
    parameters: {
      type: "object",
      properties:
        sections.length > 0
          ? {
              section: {
                type: "string",
                description: "Which group of pages to list.",
                enum: sections,
              },
            }
          : {},
      // Declaring sections says the catalogue is too big to answer in one go,
      // so the filter is the whole point of having them. Explicitly empty
      // otherwise, not omitted: an absent `required` can be read as "all".
      required: sections.length > 0 ? ["section"] : [],
    },
    webmcp: { annotations: { readOnlyHint: true } },
    handler: (args) => {
      if (sections.length === 0) return { pages: routes.map(entry) };

      // Required in the schema, but models drop arguments: answer with the
      // valid sections either way so the agent can correct itself.
      const asked = typeof args.section === "string" ? args.section : undefined;
      const match = sections.find(
        (s) => s.toLowerCase() === asked?.toLowerCase()
      );
      if (!match) {
        return {
          pages: [],
          sections,
          error: asked
            ? `Unknown section: ${asked}`
            : `"section" is required. Pick one and call again.`,
        };
      }
      return { pages: routes.filter((r) => r.section === match).map(entry) };
    },
  };
}
