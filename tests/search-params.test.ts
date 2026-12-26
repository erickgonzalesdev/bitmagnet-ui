import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSearch, searchUrl, toSearch } from "../src/lib/api.ts";

test("empty search uses defaults", () => {
  assert.deepEqual(parseSearch(""), {
    q: "",
    page: 1,
    type: "",
    sort: "published_at",
    desc: true,
    open: [],
    filters: {},
  });
  assert.equal(searchUrl(parseSearch("")), "/");
});

test("query defaults to relevance, unless there is no query", () => {
  const withQuery = parseSearch("?q=dune");
  assert.equal(withQuery.sort, "relevance");
  assert.equal(parseSearch("?q=dune&sort=relevance").sort, "relevance");
  assert.equal(parseSearch("?sort=relevance").sort, "published_at");
});

test("facets round-trip, including null and numeric values", () => {
  const search =
    "?q=dune&type=movie&page=2&sort=size&dir=asc&o=torrentSource,releaseYear&f.torrentSource=1337x&f.torrentSource=tpb&f.releaseYear=2021&f.videoResolution=null";
  const parsed = parseSearch(search);
  assert.equal(parsed.page, 2);
  assert.equal(parsed.sort, "size");
  assert.equal(parsed.desc, false);
  assert.deepEqual(parsed.filters.torrentSource, ["1337x", "tpb"]);
  assert.deepEqual(parsed.filters.releaseYear, [2021]);
  assert.deepEqual(parsed.filters.videoResolution, [null]);
  assert.ok(parsed.open.includes("torrentSource"));
  assert.ok(parsed.open.includes("videoResolution"));

  const roundTripped = parseSearch("?" + toSearch(parsed));
  assert.deepEqual(roundTripped.filters, parsed.filters);
  assert.equal(roundTripped.q, "dune");
  assert.equal(roundTripped.type, "movie");
});

test("contextual facets are dropped when the content type changes", () => {
  const movie = parseSearch("?type=movie&f.genre=Drama&f.torrentTag=1080p");
  assert.deepEqual(movie.filters.genre, ["Drama"]);
  assert.deepEqual(movie.filters.torrentTag, ["1080p"]);

  const music = parseSearch("?type=music&f.genre=Drama&f.torrentTag=1080p");
  assert.equal(music.filters.genre, undefined);
  assert.deepEqual(music.filters.torrentTag, ["1080p"]);
});

test("unknown content types and invalid sort values fall back safely", () => {
  const parsed = parseSearch("?type=bogus&sort=bogus&page=0");
  assert.equal(parsed.type, "");
  assert.equal(parsed.sort, "published_at");
  assert.equal(parsed.page, 1);
});
