export interface Config {
  version: string;
  upstream: string;
  providers: ConfigProviders;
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

export interface ProviderConfig {
  configured: boolean;
  url: string | null;
}

export interface ConfigProviders {
  prowlarr: ProviderConfig;
  qbittorrent: ProviderConfig;
  soulseek: ProviderConfig;
  jellyfin: ProviderConfig;
  annasArchive: ProviderConfig;
  libgen: ProviderConfig;
  library: ProviderConfig;
}

export interface ProwlarrCategory {
  id: number;
  name: string;
}

export interface ProwlarrRelease {
  id?: number | null;
  guid?: string | null;
  title?: string | null;
  indexer?: string | null;
  indexerId?: number | null;
  size?: number | null;
  seeders?: number | null;
  leechers?: number | null;
  publishDate?: string | null;
  categories?: ProwlarrCategory[] | null;
  protocol?: string | null;
  downloadUrl?: string | null;
  magnetUrl?: string | null;
  infoUrl?: string | null;
  infoHash?: string | null;
  age?: number | null;
}

export interface QbitTransfer {
  connection_status?: string;
  dl_info_speed?: number;
  up_info_speed?: number;
  dl_info_data?: number;
  up_info_data?: number;
  dl_rate_limit?: number;
  up_rate_limit?: number;
}

export interface QbitTorrent {
  hash: string;
  name: string;
  size: number;
  progress: number;
  dlspeed: number;
  upspeed: number;
  state: string;
  eta?: number;
  num_seeds?: number;
  num_leechs?: number;
  ratio?: number;
  category?: string;
  save_path?: string;
  added_on?: number;
  completion_on?: number;
  total_size?: number;
  amount_left?: number;
  uploaded?: number;
  downloaded?: number;
}

export interface TorrentsData {
  version: string;
  transfer: QbitTransfer;
  torrents: QbitTorrent[];
}

export interface SlskdFile {
  filename: string;
  size: number;
  extension?: string | null;
  bitRate?: number | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  length?: number | null;
  isVariableBitRate?: boolean | null;
  isLocked?: boolean;
}

export interface SlskdResponse {
  username: string;
  fileCount?: number;
  files?: SlskdFile[];
  lockedFileCount?: number;
  lockedFiles?: SlskdFile[];
  hasFreeUploadSlot?: boolean;
  queueLength?: number;
  uploadSpeed?: number;
  token?: number;
}

export interface SlskdSearch {
  id: string;
  searchText?: string;
  state?: string | number;
  isComplete?: boolean;
  fileCount?: number;
  responseCount?: number;
  responses?: SlskdResponse[];
}

export interface SlskdServerState {
  state?: string | number;
  username?: string | null;
  address?: string | null;
  isConnected?: boolean;
  isLoggedIn?: boolean;
  isTransitioning?: boolean;
}

export interface SlskdTransfer {
  id: string;
  username: string;
  filename: string;
  size: number;
  state: string | number;
  bytesTransferred?: number;
  averageSpeed?: number;
  percentComplete?: number;
  placeInQueue?: number | null;
  exception?: string | null;
  removed?: boolean;
}

export interface SlskdDirectory {
  directory: string;
  fileCount?: number;
  files: SlskdTransfer[];
}

export interface SlskdTransferUser {
  username: string;
  directories?: SlskdDirectory[];
}

export interface SoulseekStatus {
  server: SlskdServerState;
  transfers: SlskdTransferUser[];
}

export type MediaFilter = "all" | "video" | "audio" | "books" | "games" | "other";
export type SearchSource = "bitmagnet" | "prowlarr" | "books" | "jellyfin";

export interface JellyfinStatus {
  ServerName?: string;
  Version?: string;
  [key: string]: unknown;
}

export interface JellyfinItem {
  id: string;
  name: string;
  type: string;
  overview?: string | null;
  productionYear?: number | null;
  runTimeTicks?: number | null;
  genres?: string[];
  artists?: string[];
  seriesName?: string | null;
  seasonNumber?: number | null;
  indexNumber?: number | null;
  album?: string | null;
}

export interface BookResult {
  id: string;
  source: string;
  md5: string;
  title: string;
  author?: string | null;
  publisher?: string | null;
  year?: string | null;
  language?: string | null;
  format?: string | null;
  size?: string | null;
  url?: string | null;
}

export interface BookSearchError {
  source: string;
  message: string;
}

export interface BookSearchResponse {
  items: BookResult[];
  errors: BookSearchError[];
}

export interface LibraryBook {
  id: string;
  title: string;
  author?: string | null;
  format: string;
  filename: string;
  size: number;
  addedAt: number;
  source?: string | null;
  md5?: string | null;
  language?: string | null;
  year?: string | null;
}

export interface BookDownloadInput {
  source: string;
  md5: string;
  title?: string;
  author?: string;
  format?: string;
  year?: string;
  language?: string;
}

export interface BookDownloadResult {
  book: LibraryBook;
  duplicate: boolean;
}

export interface AppearanceSettings {
  theme: string;
  colors: Record<string, string>;
  fonts: Record<string, string>;
}

export interface AppearancePatch {
  theme?: string;
  colors?: Record<string, string>;
  fonts?: Record<string, string>;
}

export interface SettingsView {
  bitmagnetUrl: string;
  prowlarrUrl: string;
  prowlarrApiKeySet: boolean;
  qbittorrentUrl: string;
  qbittorrentUsername: string;
  qbittorrentPasswordSet: boolean;
  slskdUrl: string;
  slskdApiKeySet: boolean;
  jellyfinUrl: string;
  jellyfinApiKeySet: boolean;
  jellyfinUserId: string;
  jellyfinUserName: string;
  annasArchiveUrl: string;
  annasArchiveApiKeySet: boolean;
  annasArchiveCookieSet: boolean;
  libgenUrl: string;
  libgenSearchPath: string;
  booksDir: string;
  bookSourcePriority: string;
  appearance: AppearanceSettings;
  storedOverrides: boolean;
}

export interface SettingsPatch {
  bitmagnetUrl?: string;
  prowlarrUrl?: string;
  prowlarrApiKey?: string;
  qbittorrentUrl?: string;
  qbittorrentUsername?: string;
  qbittorrentPassword?: string;
  slskdUrl?: string;
  slskdApiKey?: string;
  jellyfinUrl?: string;
  jellyfinApiKey?: string;
  jellyfinUserId?: string;
  jellyfinUserName?: string;
  annasArchiveUrl?: string;
  annasArchiveApiKey?: string;
  annasArchiveCookie?: string;
  libgenUrl?: string;
  libgenSearchPath?: string;
  booksDir?: string;
  bookSourcePriority?: string;
  appearance?: AppearancePatch;
  clearSecrets?: string[];
}
