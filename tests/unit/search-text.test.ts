import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  likePattern,
  normalizeSearchQuery,
  snippet,
} from "@/lib/search/text";

describe("normalizeSearchQuery", () => {
  it("collapses whitespace and trims", () => {
    assert.equal(normalizeSearchQuery("  warehouse   picker  "), "warehouse picker");
  });

  it("caps the query at 80 characters", () => {
    assert.equal(normalizeSearchQuery("x".repeat(100)).length, 80);
  });
});

describe("snippet", () => {
  it("returns null for empty text", () => {
    assert.equal(snippet("   ", "picker"), null);
    assert.equal(snippet(null, "picker"), null);
  });

  it("ellipsizes a long miss", () => {
    const text = "a".repeat(160);
    const result = snippet(text, "picker");
    assert.equal(result?.startsWith("a"), true);
    assert.equal(result?.endsWith("…"), true);
    assert.ok((result?.length ?? 0) < text.length);
  });

  it("windows around the match", () => {
    const text = `${"word ".repeat(30)}Warehouse picker${" tail".repeat(30)}`;
    const result = snippet(text, "picker");
    assert.equal(result?.startsWith("…"), true);
    assert.equal(result?.endsWith("…"), true);
    assert.equal(result?.includes("picker"), true);
  });
});

describe("likePattern", () => {
  it("escapes LIKE wildcards", () => {
    assert.equal(likePattern("100%", "contains"), "%100\\%%");
    assert.equal(likePattern("a_b", "prefix"), "a\\_b%");
    assert.equal(likePattern("a\\b", "contains"), "%a\\\\b%");
  });
});
