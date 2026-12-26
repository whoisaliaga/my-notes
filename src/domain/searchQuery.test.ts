import { describe, expect, it } from "vitest";
import { hasSearchTokens, parseSearchQuery } from "./searchQuery";

describe("parseSearchQuery", () => {
  it("keeps plain text trimmed with collapsed spaces and no filters", () => {
    expect(parseSearchQuery("  kernel   scheduler ")).toEqual({ text: "kernel scheduler", tags: [] });
    expect(parseSearchQuery("")).toEqual({ text: "", tags: [] });
  });

  it("collects every tag: token, normalized and deduped case-insensitively", () => {
    expect(parseSearchQuery("tag:linux tag:Bash tag:LINUX")).toEqual({ text: "", tags: ["linux", "Bash"] });
  });

  it("supports quoted multi-word tags", () => {
    expect(parseSearchQuery('tag:"operating systems" tag:"  spaced   out  "')).toEqual({
      text: "",
      tags: ["operating systems", "spaced out"],
    });
  });

  it("parses notebook: by raw value (id or title fragment), quoted or not", () => {
    expect(parseSearchQuery("notebook:Linux")).toEqual({ text: "", tags: [], notebook: "Linux" });
    expect(parseSearchQuery('notebook:"Other book"')).toEqual({ text: "", tags: [], notebook: "Other book" });
  });

  it("mixes tokens with free text", () => {
    expect(parseSearchQuery("tag:linux kernel notebook:Sys  scheduling")).toEqual({
      text: "kernel scheduling",
      tags: ["linux"],
      notebook: "Sys",
    });
  });

  it("ignores empty tag and notebook values but still strips the token", () => {
    expect(parseSearchQuery("tag: tag:\"\" notebook: kernel")).toEqual({ text: "kernel", tags: [] });
  });

  it("does not treat words that merely end in tag/notebook as tokens", () => {
    expect(parseSearchQuery("hashtag:foo")).toEqual({ text: "hashtag:foo", tags: [] });
  });

  it("detects token presence, including incomplete tokens", () => {
    expect(hasSearchTokens("tag:linux")).toBe(true);
    expect(hasSearchTokens("kernel notebook:")).toBe(true);
    expect(hasSearchTokens("kernel")).toBe(false);
  });
});
