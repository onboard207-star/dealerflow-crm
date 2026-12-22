import { fileURLToPath } from "node:url";

import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.mjs"],
    exclude: [
      ...configDefaults.exclude,
      "**/batch09b-provider-runtime.test.ts",
      "**/batch09c-transport-runtime.test.ts",
      "**/batch09c-outbox-runtime.test.ts",
      "**/customer-geography-audience-runtime.test.ts",
    ],
  },
});
