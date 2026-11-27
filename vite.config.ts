import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

// Standard TanStack Start + React + Tailwind setup. The server build is a plain Node.js
// server (`node .output/server/index.mjs`), so the app can be hosted on any Node host or in Docker.
export default defineConfig(({ command }) => ({
  server: {
    host: true,
    port: 5173,
  },
  resolve: {
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      server: { entry: "server" },
      // Never let browser code import server-only modules (database, secrets, ...).
      importProtection: {
        behavior: "error",
        client: {
          files: ["**/server/**"],
          specifiers: ["server-only"],
        },
      },
    }),
    ...(command === "build"
      ? [
          nitro({
            preset: "node-server",
            // tesseract.js starts worker threads from files inside its own package folder, so it
            // must stay in node_modules next to the server bundle instead of being inlined.
            // Phase 18.2: pg is now loaded dynamically (createRequire inside db()), so it must
            // also stay external — otherwise the production server bundle would miss it.
            traceDeps: ["tesseract.js*", "tesseract.js-core*", "pg"],
          }),
        ]
      : []),
    viteReact(),
  ],
}));
