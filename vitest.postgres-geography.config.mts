import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["lib/server/database/customer-geography-audience-runtime.test.ts"],
    exclude: [],
    testTimeout: 30000,
  },
});
