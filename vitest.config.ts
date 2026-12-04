import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const HARNESS = "packages/harness/test/**/*.test.ts";

/** The harness tier once per look the extension can give a window (docs/verification.md). */
const harness = (look: "old" | "new") => ({
  extends: true as const,
  test: { name: `harness-${look}`, include: [HARNESS], env: { RIGLINE_HARNESS_LOOK: look } },
});

// In the projects, not above them: a project's `include` is added to the one it extends, not put in
// its place, so an `include` here would run every file in every project.
const node = {
  extends: true as const,
  test: {
    name: "node",
    include: [
      "packages/*/src/**/*.test.ts",
      "packages/*/test/**/*.test.ts",
      "plugins/*/src/**/*.test.ts",
      // The release scripts are plain ES modules with no build step, so their tests are too.
      "scripts/**/*.test.mjs",
    ],
    exclude: [...configDefaults.exclude, HARNESS],
  },
};

export default defineConfig({
  test: {
    environment: "node",
    // A harness worker is five-odd processes, and Chromium cannot exit while every core is busy:
    // docs/verification.md, *The suite leaves the machine room*.
    maxWorkers: Math.max(1, Math.min(6, availableParallelism() - 1)),
    projects: [node, harness("old"), harness("new")],
  },
  resolve: {
    // Tests read the workspace packages from source, so a test never runs against a stale dist/.
    // Builds and typechecks resolve through each package's exports as a consumer would.
    // Anchored, so the root's alias does not also rewrite `@rigline/plugin-api/ui`.
    alias: [
      {
        find: /^@rigline\/plugin-api\/internal$/,
        replacement: fileURLToPath(
          new URL("./packages/plugin-api/src/internal.ts", import.meta.url),
        ),
      },
      {
        find: /^@rigline\/plugin-api\/ui$/,
        replacement: fileURLToPath(
          new URL("./packages/plugin-api/src/ui/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@rigline\/plugin-api$/,
        replacement: fileURLToPath(new URL("./packages/plugin-api/src/index.ts", import.meta.url)),
      },
      {
        find: /^@rigline\/core$/,
        replacement: fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      },
    ],
  },
});
