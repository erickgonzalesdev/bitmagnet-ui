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

import {
  booksSearchUrl,
  jellyfinSearchUrl,
  parseBookSearch,
  parseDiscover,
  prowlarrSearchUrl,
  PROWLARR_CATEGORIES,
} from "../src/discover";

describe("discover url state", () => {
  it("parses source, query and media filters", () => {
    expect(parseDiscover("?source=prowlarr&q=matrix&media=video")).toEqual({
      source: "prowlarr",
      q: "matrix",
      media: "video",
    });
    expect(parseDiscover("?q=test&media=bogus")).toEqual({
      source: "bitmagnet",
      q: "test",
      media: "all",
    });
  });

  it("builds prowlarr search urls", () => {
    expect(prowlarrSearchUrl({ q: "matrix", media: "video" })).toBe(
      "/?source=prowlarr&q=matrix&media=video",
    );
    expect(prowlarrSearchUrl({ q: "", media: "all" })).toBe("/?source=prowlarr");
    expect(parseDiscover("?source=books&q=dune")).toEqual({ source: "books", q: "dune", media: "all" });
    expect(parseDiscover("?source=jellyfin&q=matrix")).toEqual({
      source: "jellyfin",
      q: "matrix",
      media: "all",
    });
    expect(parseBookSearch("?format=EPUB&language=English&q=dune")).toEqual({
      q: "dune",
      format: "epub",
      language: "English",
    });
    expect(parseBookSearch("?format=exe&language=Klingon")).toEqual({
      q: "",
      format: "",
      language: "",
    });
    expect(booksSearchUrl({ q: "dune", format: "epub", language: "English" })).toBe(
      "/?source=books&q=dune&format=epub&language=English",
    );
    expect(booksSearchUrl({ q: "", format: "", language: "" })).toBe("/?source=books");
    expect(jellyfinSearchUrl("matrix")).toBe("/?source=jellyfin&q=matrix");
    expect(jellyfinSearchUrl("  ")).toBe("/?source=jellyfin");
  });

  it("maps media filters to prowlarr categories", () => {
    expect(PROWLARR_CATEGORIES.all).toEqual([]);
    expect(PROWLARR_CATEGORIES.video).toEqual([2000, 5000]);
    expect(PROWLARR_CATEGORIES.audio).toEqual([3000]);
    expect(PROWLARR_CATEGORIES.books).toEqual([7000]);
    expect(PROWLARR_CATEGORIES.games).toEqual([1000, 4000]);
  });
});
