import { defineConfig, loadEnv } from "vite";
import type { IncomingMessage } from "node:http";
import react from "@vitejs/plugin-react";

function localUI(req: IncomingMessage) {
  return (
    req.headers["sec-fetch-site"] === "same-origin" &&
    req.headers.host?.startsWith("localhost:")
  );
}

export default defineConfig(({ mode, command, isPreview }) => {
  const { AGO_API, AGO_DEMO_TOKEN, AGO_DEMO_TOKEN_2, AGO_LOCAL_HOST } = loadEnv(
    mode,
    process.cwd(),
    "AGO_",
  );
  const anonymous = mode === "anonymous";
  const dev = command === "serve" && !isPreview;
  return {
    plugins: [
      react(),
      anonymous && {
        name: "ago-anonymous",
        transformIndexHtml() {
          return [
            { tag: "meta", attrs: { name: "ago-mode", content: "anonymous" } },
          ];
        },
      },
    ],
    define: {
      __AGO_DEMO_ACCOUNTS__: JSON.stringify(
        dev && !anonymous && AGO_API && AGO_DEMO_TOKEN
          ? AGO_DEMO_TOKEN_2
            ? 2
            : 1
          : 0,
      ),
    },
    resolve: { dedupe: ["react", "react-dom"] },
    server: {
      host: "localhost",
      cors: false,
      proxy:
        dev && AGO_API && (anonymous || AGO_DEMO_TOKEN)
          ? {
              "^/api/sdk/v1/": {
                target: AGO_API,
                changeOrigin: true,
                configure(proxy) {
                  proxy.on("proxyReq", (request, incoming) => {
                    if (anonymous) {
                      request.removeHeader("cookie");
                      request.removeHeader("authorization");
                      return;
                    }
                    const token =
                      incoming.headers["x-ago-demo-account"] === "2"
                        ? AGO_DEMO_TOKEN_2
                        : AGO_DEMO_TOKEN;
                    request.removeHeader("x-ago-demo-account");
                    if (AGO_LOCAL_HOST)
                      request.setHeader("Host", AGO_LOCAL_HOST);
                    if (!incoming.headers.authorization && token)
                      request.setHeader("Authorization", "Bearer " + token);
                  });
                },
                bypass(req) {
                  if (!localUI(req)) return false;
                },
              },
            }
          : undefined,
    },
  };
});
