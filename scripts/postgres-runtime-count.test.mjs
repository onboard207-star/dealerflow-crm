import { describe, expect, it } from "vitest";
import { assertExactOneCount } from "./postgres-runtime-count.mjs";

describe("Batch 09B PostgreSQL count normalization", () => {
  it.each([[1], ["1"]])("accepts an exact one count: %s", (value) => {
    expect(assertExactOneCount(value, "fixture count")).toBe(1);
  });

  it.each([[0], [2], [null], [undefined], ["1.0"], ["not-a-count"], [-1]])("rejects non-exact or malformed counts: %s", (value) => {
    expect(() => assertExactOneCount(value, "fixture count")).toThrow();
  });
});
