import { describe, expect, it } from "vitest";
import { facetRelevant, parseSearch, searchUrl, toSearch } from "../src/search";

describe("search url state", () => {
  it("defaults to published_at and parses filters", () => {
    const state = parseSearch("?q=matrix&type=movie&f.videoResolution=V1080P&f.releaseYear=1999&o=language&page=3");
    expect(state.q).toBe("matrix");
    expect(state.type).toBe("movie");
    expect(state.sort).toBe("relevance");
    expect(state.page).toBe(3);
    expect(state.filters.videoResolution).toEqual(["V1080P"]);
    expect(state.filters.releaseYear).toEqual([1999]);
    expect(state.open).toEqual(["language", "videoResolution", "releaseYear"]);
  });

  it("round-trips to the same url", () => {
    const input = "?q=a&type=tv_show&page=2&sort=seeders&dir=asc&o=genre&f.genre=Action&f.genre=Drama";
    expect(toSearch(parseSearch(input))).toBe(input.slice(1));
  });

  it("drops facets irrelevant for the content type", () => {
    expect(facetRelevant("genre", "music")).toBe(false);
    const state = parseSearch("?type=music&f.genre=Action&o=genre");
    expect(state.filters.genre).toBeUndefined();
    expect(state.open).toEqual([]);
    expect(searchUrl(state)).toBe("/?type=music");
  });

  it("falls back from relevance when there is no query", () => {
    expect(parseSearch("?sort=relevance").sort).toBe("published_at");
    expect(parseSearch("").sort).toBe("published_at");
    expect(parseSearch("?q=x").sort).toBe("relevance");
  });
});
