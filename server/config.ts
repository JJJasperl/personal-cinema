import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig, SourcesFileConfig } from './types.js';

function resolveProjectRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 4; i++) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'config.example.json'))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return path.resolve(import.meta.dirname, '..');
}

export const PROJECT_ROOT = resolveProjectRoot();

const EXAMPLE_CONFIG_PATH = path.join(PROJECT_ROOT, 'config.example.json');
const LOCAL_CONFIG_PATH = path.join(PROJECT_ROOT, 'config.local.json');
const EXAMPLE_SOURCES_PATH = path.join(PROJECT_ROOT, 'sources.example.json');
const LOCAL_SOURCES_PATH = path.join(PROJECT_ROOT, 'sources.local.json');

const DEFAULT_CONFIG: AppConfig = {
  port: 8098,
  jellyfin: {
    url: 'http://127.0.0.1:8096',
    apiKey: '',
    libraryName: 'Drive 4K'
  },
  tmdb: {
    apiKey: '',
    language: 'en-US'
  },
  storage: {
    driveMoviesDir: 'G:\\My Drive\\Personal Cinema\\Movies',
    stagingDir: './tmp-ingest',
    verifyCloudSync: false,
    driveApiToken: ''
  },
  inbox: {
    enabled: true,
    dir: './Inbox',
    autoIngest: true,
    pollIntervalSec: 15
  },
  downloader: {
    btAdapter: 'none',
    btEndpoint: 'http://127.0.0.1:8080',
    btUsername: '',
    btPassword: ''
  }
};

function readJsonIfExists<T>(filePath: string): Partial<T> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw) as Partial<T>;
  } catch {
    return null;
  }
}

function mergeConfig(base: AppConfig, override: Partial<AppConfig> | null): AppConfig {
  if (!override) return structuredClone(base);
  return {
    port: override.port ?? base.port,
    jellyfin: { ...base.jellyfin, ...(override.jellyfin ?? {}) },
    tmdb: { ...base.tmdb, ...(override.tmdb ?? {}) },
    storage: { ...base.storage, ...(override.storage ?? {}) },
    inbox: { ...base.inbox, ...(override.inbox ?? {}) },
    downloader: { ...base.downloader, ...(override.downloader ?? {}) }
  };
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

export function loadConfig(): AppConfig {
  const example = readJsonIfExists<AppConfig>(EXAMPLE_CONFIG_PATH);
  const local = readJsonIfExists<AppConfig>(LOCAL_CONFIG_PATH);

  let cfg = mergeConfig(DEFAULT_CONFIG, example);
  cfg = mergeConfig(cfg, local);

  if (process.env.PERSONAL_CINEMA_PORT) {
    const parsed = Number(process.env.PERSONAL_CINEMA_PORT);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      cfg.port = parsed;
    }
  }
  if (process.env.JELLYFIN_URL) cfg.jellyfin.url = process.env.JELLYFIN_URL;
  if (process.env.JELLYFIN_API_KEY) cfg.jellyfin.apiKey = process.env.JELLYFIN_API_KEY;
  if (process.env.TMDB_API_KEY) cfg.tmdb.apiKey = process.env.TMDB_API_KEY;
  if (process.env.DRIVE_MOVIES_DIR) cfg.storage.driveMoviesDir = process.env.DRIVE_MOVIES_DIR;

  return cfg;
}

export function saveLocalConfig(patch: Partial<AppConfig>): AppConfig {
  const current = loadConfig();
  const next = mergeConfig(current, patch);
  atomicWriteJson(LOCAL_CONFIG_PATH, next);
  return next;
}

export function resolveStagingDir(cfg: AppConfig): string {
  return path.isAbsolute(cfg.storage.stagingDir)
    ? cfg.storage.stagingDir
    : path.resolve(PROJECT_ROOT, cfg.storage.stagingDir);
}

export function resolveInboxDir(cfg: AppConfig): string {
  return path.isAbsolute(cfg.inbox.dir)
    ? cfg.inbox.dir
    : path.resolve(PROJECT_ROOT, cfg.inbox.dir);
}

export function loadSourcesConfig(): SourcesFileConfig {
  const local = readJsonIfExists<SourcesFileConfig>(LOCAL_SOURCES_PATH);
  if (local && Array.isArray(local.providers)) {
    return { providers: local.providers };
  }
  const example = readJsonIfExists<SourcesFileConfig>(EXAMPLE_SOURCES_PATH);
  if (example && Array.isArray(example.providers)) {
    return { providers: example.providers };
  }
  return {
    providers: [
      {
        id: 'blender-open-movies',
        name: 'Blender Open Movies (CC BY)',
        type: 'builtin-blender',
        enabled: true
      }
    ]
  };
}

export function saveLocalSourcesConfig(cfg: SourcesFileConfig): SourcesFileConfig {
  atomicWriteJson(LOCAL_SOURCES_PATH, cfg);
  return cfg;
}
