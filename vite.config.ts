import { buildSync } from "esbuild";
import { defineConfig } from "vite";
import { resolve } from "path";
import dts from "unplugin-dts/vite";

export default defineConfig({
  // An opaque-origin sandbox cannot import the host's JS modules.
  define: {
    __AGO_TICKET_FRAME__: JSON.stringify(buildSync({
      entryPoints: [resolve(import.meta.dirname, "src/widget/embed/frame.ts")],
      bundle: true, minify: true, write: false, format: "iife",
    }).outputFiles[0].text),
  },
  plugins: [dts({ bundleTypes: true })],
  build: {
    lib: {
      entry: {
        index: resolve(import.meta.dirname, "src/index.ts"),
        react: resolve(import.meta.dirname, "src/react/index.ts"),
        native: resolve(import.meta.dirname, "src/native/index.ts"),
        vue: resolve(import.meta.dirname, "src/vue/index.ts"),
        angular: resolve(import.meta.dirname, "src/angular/index.ts"),
        helpers: resolve(import.meta.dirname, "src/helpers/index.ts"),
        support: resolve(import.meta.dirname, "src/support/index.ts"),
        widget: resolve(import.meta.dirname, "src/widget/index.ts"),
        devtools: resolve(import.meta.dirname, "src/devtools/index.ts"),
        testing: resolve(import.meta.dirname, "src/testing/index.ts"),
      },
      formats: ["es", "cjs"],
      fileName: (format, entryName) => {
        const ext = format === "es" ? "js" : "cjs";
        return `${entryName}.${ext}`;
      },
    },
    rollupOptions: {
      // react-markdown/remark-gfm stay external (they are runtime deps, not
      // bundled). Bundling them pulls their CJS interop and a top-level
      // document.createElement into the react chunk, and rolldown then hosts a
      // shared helper there that the core chunks import, dragging react into the
      // framework-agnostic `index` entry (breaks node import). Keep them external.
      external: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "vue",
        "react-markdown",
        "remark-gfm",
      ],
      output: {
        globals: {
          react: "React",
          "react-dom": "ReactDOM",
        },
      },
    },
    sourcemap: false,
    minify: "esbuild",
  },
});
