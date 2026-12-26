export interface Config {
  version: string;
  upstream: string;
}

export type ContentType =
  | "movie"
  | "tv_show"
  | "music"
  | "ebook"
  | "comic"
  | "audiobook"
  | "game"
  | "software"
  | "xxx";

export type FacetValue = string | number | null;

export interface Agg {
  value: FacetValue;
  label: string;
  count: number;
  isEstimate: boolean;
}

export interface Aggregations {
  contentType?: Agg[];
  torrentSource?: Agg[];
  torrentTag?: Agg[];
  torrentFileType?: Agg[];
  language?: Agg[];
  genre?: Agg[];
  releaseYear?: Agg[];
  videoResolution?: Agg[];
  videoSource?: Agg[];
}

export interface TorrentContent {
  id: string;
  infoHash: string;
  contentType: ContentType | null;
  title: string;
  seeders: number | null;
  leechers: number | null;
  publishedAt: string;
  videoResolution: string | null;
  videoSource: string | null;
  videoCodec: string | null;
  releaseGroup: string | null;
  languages: { id: string; name: string }[] | null;
  content: {
    title: string;
    releaseYear: number | null;
    overview: string | null;
    voteAverage: number | null;
    metadataSource: { key: string; name: string };
    externalLinks: { url: string }[];
  } | null;
  torrent: {
    name: string;
    size: number;
    seeders: number | null;
    leechers: number | null;
    filesCount: number | null;
    singleFile: boolean | null;
    fileType: string | null;
    sources: { key: string; name: string }[];
    tagNames: string[];
    magnetUri: string;
  };
}

export interface TorrentFile {
  infoHash: string;
  index: number;
  path: string;
  extension: string | null;
  fileType: string | null;
  size: number;
}

export interface SearchResult {
  totalCount: number;
  totalCountIsEstimate: boolean;
  hasNextPage: boolean | null;
  items: TorrentContent[];
  aggregations: Aggregations;
}

export interface QueueJob {
  id: string;
  queue: string;
  status: "pending" | "retry" | "failed" | "processed";
  priority: number;
  retries: number;
  maxRetries: number;
  runAfter: string;
  ranAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface HealthCheck {
  key: string;
  status: "unknown" | "inactive" | "up" | "down";
  timestamp: string;
  error: string | null;
}

export interface StatusData {
  version: string;
  health: { status: string; checks: HealthCheck[] };
  workers: { listAll: { workers: { key: string; started: boolean }[] } };
}

export interface QueueJobsResult {
  totalCount: number;
  items: QueueJob[];
  aggregations: {
    queue?: { value: string; label: string; count: number }[];
    status?: { value: string; label: string; count: number }[];
  };
}
