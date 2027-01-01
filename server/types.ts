export type ResolutionBucket = '4K' | '1080p' | 'other';

export interface AppConfig {
  port: number;
  jellyfin: {
    url: string;
    apiKey: string;
    libraryName: string;
  };
  tmdb: {
    apiKey: string;
    language: string;
  };
  storage: {
    driveMoviesDir: string;
    stagingDir: string;
    verifyCloudSync: boolean;
    driveApiToken: string;
  };
  inbox: {
    enabled: boolean;
    dir: string;
    autoIngest: boolean;
    pollIntervalSec: number;
  };
  downloader: {
    btAdapter: 'none' | 'qbittorrent' | 'aria2';
    btEndpoint: string;
    btUsername: string;
    btPassword: string;
  };
}

export interface SourceProviderConfig {
  id: string;
  name: string;
  type: 'builtin-blender' | 'http-json' | 'local-json';
  enabled: boolean;
  endpoint?: string;
  filePath?: string;
  headers?: Record<string, string>;
}

export interface SourcesFileConfig {
  providers: SourceProviderConfig[];
}

export interface MovieSummary {
  tmdbId: number | null;
  title: string;
  originalTitle: string;
  year: number | null;
  posterUrl: string;
  backdropUrl: string | null;
  overview: string;
  rating: number | null;
  source: 'tmdb' | 'demo';
}

export interface CandidateVersion {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  resolution: ResolutionBucket;
  resolutionLabel: string;
  audio: string;
  hasChineseSub: boolean;
  subtitleLabel: string;
  hdr: string | null;
  sizeBytes: number | null;
  sizeLabel: string;
  ingestType: 'http' | 'magnet' | 'torrent' | 'local' | 'demo-only';
  downloadUrl: string | null;
  subtitleUrl: string | null;
  fileExt: string;
  notes?: string;
}

export interface WishlistItem {
  id: number;
  tmdbId: number | null;
  title: string;
  originalTitle: string;
  year: number | null;
  posterUrl: string;
  overview: string;
  status: 'wanted' | 'ingesting' | 'in_library';
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryVersion {
  id: string;
  name: string;
  container: string;
  resolution: ResolutionBucket;
  resolutionLabel: string;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  path: string;
  hasChineseSub: boolean;
}

export interface LibraryMovie {
  jellyfinId: string;
  tmdbId: number | null;
  title: string;
  originalTitle: string;
  year: number | null;
  posterUrl: string;
  overview: string;
  rating: number | null;
  jellyfinWebUrl: string;
  versions: LibraryVersion[];
}

export type IngestStage =
  | 'queued'
  | 'downloading'
  | 'copying_to_drive'
  | 'verifying_sync'
  | 'scanning_jellyfin'
  | 'completed'
  | 'failed'
  | 'interrupted';

export interface IngestJob {
  id: string;
  movieTitle: string;
  originalTitle: string;
  year: number | null;
  tmdbId: number | null;
  posterUrl: string;
  versionLabel: string;
  resolution: ResolutionBucket;
  sourceType: 'http' | 'local' | 'magnet';
  sourceUrl: string;
  subtitleSource: string | null;
  hasChineseSub: boolean;
  fileExt: string;
  stage: IngestStage;
  progress: number;
  message: string;
  error: string | null;
  driveFolder: string | null;
  driveFilePath: string | null;
  tempFilePath: string | null;
  bytesTotal: number | null;
  bytesDone: number;
  jellyfinItemId: string | null;
  skippedDuplicate: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SystemHealth {
  jellyfin: {
    ok: boolean;
    url: string;
    authenticated: boolean;
    libraryName: string;
    message: string;
  };
  drive: {
    ok: boolean;
    path: string;
    message: string;
  };
  tmdb: {
    configured: boolean;
    mode: 'tmdb' | 'demo';
  };
  btDownloader: {
    adapter: 'none' | 'qbittorrent' | 'aria2';
    configured: boolean;
  };
  inbox: {
    enabled: boolean;
    autoIngest: boolean;
    dir: string;
    readyCount: number;
  };
}

export interface InboxEntry {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  mtimeMs: number;
  stable: boolean;
  parsedTitle: string;
  parsedYear: number | null;
  resolution: ResolutionBucket;
  versionLabel: string;
  matchedSubtitlePath: string | null;
  hasChineseSub: boolean;
  subtitleReason: string;
  status: 'stabilizing' | 'ready' | 'needs_subtitle' | 'ingesting' | 'ingested' | 'failed';
  jobId: string | null;
}
