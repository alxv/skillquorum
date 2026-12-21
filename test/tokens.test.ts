import { describe, expect, it } from "vitest";
import { estimateTokens } from "../src/tokens.js";

describe("estimateTokens", () => {
  it("returns 0 for empty input", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("is deterministic for identical input", () => {
    const text = "Optimize slow PostgreSQL queries with composite indexes.";
    expect(estimateTokens(text)).toBe(estimateTokens(text));
  });

  it("scales with text length", () => {
    const short = estimateTokens("hello world");
    const long = estimateTokens("hello world ".repeat(50));
    expect(long).toBeGreaterThan(short);
  });

  it("charges multiple tokens for long runs", () => {
    expect(estimateTokens("supercalifragilisticexpialidocious")).toBeGreaterThan(1);
  });
});
