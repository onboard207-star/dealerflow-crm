import { describe, expect, it, vi } from "vitest";
import { markOutboxDelivered, markOutboxRetryable, replayDeadLetter } from "./transaction-outbox";
import type { SqlExecutor } from "@/lib/server/data";

const db = (rows: Array<Record<string, unknown>> = []) => ({ query: vi.fn(async () => ({ rows })) });

describe("transaction outbox safeguards", () => {
  it("persists delivery attempts in the same state-transition statement", async () => {
    const executor = db([{ event_id: "evt_test01" }]);
    await markOutboxDelivered(executor as unknown as SqlExecutor, "evt_test01", "worker-a", 3, "att_test01");
    expect((executor.query.mock.calls as unknown as Array<[string]>)[0]?.[0]).toContain("transaction_outbox_delivery_attempts");
    expect((executor.query.mock.calls as unknown as Array<[string]>)[0]?.[0]).toContain("lease_token=$3");
  });
  it("requires replay capability", async () => {
    await expect(replayDeadLetter(db() as unknown as SqlExecutor, "evt_test01", { organizationId: "org_test01", userId: "usr_test01", capabilities: [] })).rejects.toThrow("capability");
  });
  it("records unknown outcomes without converting them to retryable", async () => {
    const executor = db([{ event_id: "evt_test01", state: "unknown" }]);
    await markOutboxRetryable(executor as unknown as SqlExecutor, "evt_test01", "worker-a", 3, "connection-lost", 3, "att_test02", "unknown");
    expect((executor.query.mock.calls as unknown as Array<[string]>)[0]?.[0]).toContain("$6='unknown'");
  });
});
