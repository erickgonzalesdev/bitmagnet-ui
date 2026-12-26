import type { MediaFilter, SearchSource } from "./types";

export const SEARCH_SOURCES: { value: SearchSource; label: string }[] = [
  { value: "bitmagnet", label: "Bitmagnet" },
  { value: "prowlarr", label: "Prowlarr" },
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
  const source: SearchSource = params.get("source") === "prowlarr" ? "prowlarr" : "bitmagnet";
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
