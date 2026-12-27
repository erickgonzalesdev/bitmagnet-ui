import type { MediaFilter, SearchSource } from "./types";

export const SEARCH_SOURCES: { value: SearchSource; label: string }[] = [
  { value: "bitmagnet", label: "Bitmagnet" },
  { value: "prowlarr", label: "Prowlarr" },
  { value: "books", label: "Books" },
  { value: "jellyfin", label: "Jellyfin" },
];

export const MEDIA_FILTERS: { value: MediaFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
  { value: "books", label: "Books" },
  { value: "games", label: "Games" },
  { value: "other", label: "Other" },
];

export const PROWLARR_CATEGORIES: Record<MediaFilter, number[]> = {
  all: [],
  video: [2000, 5000],
  audio: [3000],
  books: [7000],
  games: [1000, 4000],
  other: [8000],
};

export interface DiscoverState {
  source: SearchSource;
  q: string;
  media: MediaFilter;
}

export function parseDiscover(search: string): DiscoverState {
  const params = new URLSearchParams(search);
  const rawSource = params.get("source");
  const source: SearchSource = SEARCH_SOURCES.some((item) => item.value === rawSource)
    ? (rawSource as SearchSource)
    : "bitmagnet";
  const rawMedia = params.get("media") ?? "";
  const media = MEDIA_FILTERS.some((item) => item.value === rawMedia) ? (rawMedia as MediaFilter) : "all";
  return { source, q: (params.get("q") ?? "").trim(), media };
}

export function prowlarrSearchUrl(state: { q: string; media: MediaFilter }): string {
  const params = new URLSearchParams();
  params.set("source", "prowlarr");
  if (state.q.trim()) params.set("q", state.q.trim());
  if (state.media !== "all") params.set("media", state.media);
  return `/?${params.toString()}`;
}

export const BOOK_FORMATS = ["", "epub", "pdf", "mobi", "azw3", "fb2", "djvu", "txt", "cbz", "cbr"];
export const BOOK_LANGUAGES = ["", "English", "Spanish", "French", "German", "Italian", "Portuguese", "Russian", "Chinese", "Japanese"];

export interface BookSearchState {
  q: string;
  format: string;
  language: string;
}

export function parseBookSearch(search: string): BookSearchState {
  const params = new URLSearchParams(search);
  const format = (params.get("format") ?? "").trim().toLowerCase();
  const language = (params.get("language") ?? "").trim();
  return {
    q: (params.get("q") ?? "").trim(),
    format: BOOK_FORMATS.includes(format) ? format : "",
    language: BOOK_LANGUAGES.includes(language) ? language : "",
  };
}

export function booksSearchUrl(state: BookSearchState): string {
  const params = new URLSearchParams();
  params.set("source", "books");
  if (state.q.trim()) params.set("q", state.q.trim());
  if (state.format) params.set("format", state.format);
  if (state.language) params.set("language", state.language);
  return `/?${params.toString()}`;
}

export function jellyfinSearchUrl(q: string): string {
  const params = new URLSearchParams();
  params.set("source", "jellyfin");
  if (q.trim()) params.set("q", q.trim());
  return `/?${params.toString()}`;
}
