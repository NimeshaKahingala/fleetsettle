// Vitest config for running api/tests/integration on the in-memory database.
// Start it with run.sh, which sets FS_REPO.
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = process.env.FS_REPO;
if (!REPO) throw new Error("FS_REPO is not set; start the tests with handoff/pglite/run.sh");
const NM = process.env.FS_NODE_MODULES ?? REPO + "/node_modules";
const { defineConfig } = await import(pathToFileURL(NM + "/vitest/dist/config.js").href);
const shim = fileURLToPath(new URL("./neon-shim.mjs", import.meta.url));
export default defineConfig({
  root: REPO + "/api",
  server: { fs: { strict: false } },
  resolve: { alias: { "@neondatabase/serverless": shim } },
  test: {
    // INC="tests/integration/a.test.ts,tests/integration/b.test.ts" runs only those files.
    include: (process.env.INC ?? "tests/integration/**/*.test.ts").split(","),
    dir: REPO + "/api",
    testTimeout: 60000,
    hookTimeout: 60000,
    server: { deps: { inline: [/drizzle-orm/] } },
    // Not real addresses: the shim ignores them. The suite only checks they are set and differ.
    env: { TEST_DATABASE_URL: "postgres://pglite/test", DATABASE_URL: "postgres://pglite/other" },
  },
});
