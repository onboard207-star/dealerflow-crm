import { describe, expect, it } from "vitest";
import { redact } from "./postgres-runtime-report.mjs";

describe("PostgreSQL runtime diagnostic redaction", () => {
  it("removes serialized client credentials while preserving useful failure context", () => {
    const sentinel = "SYNTHETIC_PG_PASSWORD_SENTINEL";
    const diagnostic = [
      "Error: synthetic connection interruption before COMMIT",
      "    at batch09c-transport-runtime.test.ts:108:22",
      `client: Client { connectionParameters: { user: 'dealerflow_app', password: '${sentinel}', host: '127.0.0.1' } }`,
      `DATABASE_URL=postgresql://dealerflow_app:${sentinel}@127.0.0.1:5432/dealerflow_test`,
    ].join("\\n");
    const sanitized = redact(diagnostic);
    expect(sanitized).toContain("Error: synthetic connection interruption before COMMIT");
    expect(sanitized).toContain("batch09c-transport-runtime.test.ts:108:22");
    expect(sanitized).not.toContain(sentinel);
    expect(sanitized).not.toContain("client: Client");
    expect(sanitized).not.toContain("connectionParameters");
  });

  it("redacts JSON client objects and sensitive connection properties", () => {
    const sentinel = "SYNTHETIC_JSON_PASSWORD_SENTINEL";
    const sanitized = redact(JSON.stringify({
      name: "Error",
      message: "transport failed",
      client: { connectionParameters: { password: sentinel, host: "127.0.0.1" } },
      stack: "Error: transport failed\\n at transport:1:1",
    }));
    expect(sanitized).toContain("transport failed");
    expect(sanitized).toContain("transport:1:1");
    expect(sanitized).not.toContain(sentinel);
    expect(sanitized).not.toContain("connectionParameters");
  });
});
