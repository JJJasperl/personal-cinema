import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PROJECT_ROOT } from './config.js';
import type { IngestJob, IngestStage, WishlistItem } from './types.js';

export const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, 'data', 'personal-cinema.db');

export interface CinemaDatabase {
  db: DatabaseSync;
  close(): void;
  listWishlist(): WishlistItem[];
  addWishlist(item: {
    tmdbId: number | null;
    title: string;
    originalTitle: string;
    year: number | null;
    posterUrl: string;
    overview: string;
    notes?: string;
    status?: 'wanted' | 'ingesting' | 'in_library';
  }): WishlistItem;
  removeWishlist(id: number): boolean;
  updateWishlistStatusByTitleOrTmdb(
    tmdbId: number | null,
    title: string,
    status: 'wanted' | 'ingesting' | 'in_library'
  ): void;
  listJobs(): IngestJob[];
  getJob(id: string): IngestJob | null;
  createJob(job: IngestJob): IngestJob;
  updateJob(id: string, patch: Partial<IngestJob>): IngestJob | null;
  markActiveJobsInterrupted(): number;
}

const ACTIVE_STAGES: IngestStage[] = [
  'queued',
  'downloading',
  'copying_to_drive',
  'verifying_sync',
  'scanning_jellyfin'
];

interface WishlistRow {
  id: number;
  tmdb_id: number | null;
  title: string;
  original_title: string;
  year: number | null;
  poster_url: string;
  overview: string;
  status: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface JobRow {
  id: string;
  movie_title: string;
  original_title: string;
  year: number | null;
  tmdb_id: number | null;
  poster_url: string;
  version_label: string;
  resolution: string;
  source_type: string;
  source_url: string;
  subtitle_source: string | null;
  has_chinese_sub: number;
  file_ext: string;
  stage: string;
  progress: number;
  message: string;
  error: string | null;
  drive_folder: string | null;
  drive_file_path: string | null;
  temp_file_path: string | null;
  bytes_total: number | null;
  bytes_done: number;
  jellyfin_item_id: string | null;
  skipped_duplicate: number;
  created_at: string;
  updated_at: string;
}

function mapWishlist(row: WishlistRow): WishlistItem {
  return {
    id: row.id,
    tmdbId: row.tmdb_id,
    title: row.title,
    originalTitle: row.original_title,
    year: row.year,
    posterUrl: row.poster_url,
    overview: row.overview,
    status: row.status as WishlistItem['status'],
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapJob(row: JobRow): IngestJob {
  return {
    id: row.id,
    movieTitle: row.movie_title,
    originalTitle: row.original_title,
    year: row.year,
    tmdbId: row.tmdb_id,
    posterUrl: row.poster_url,
    versionLabel: row.version_label,
    resolution: row.resolution as IngestJob['resolution'],
    sourceType: row.source_type as IngestJob['sourceType'],
    sourceUrl: row.source_url,
    subtitleSource: row.subtitle_source,
    hasChineseSub: row.has_chinese_sub === 1,
    fileExt: row.file_ext,
    stage: row.stage as IngestStage,
    progress: row.progress,
    message: row.message,
    error: row.error,
    driveFolder: row.drive_folder,
    driveFilePath: row.drive_file_path,
    tempFilePath: row.temp_file_path,
    bytesTotal: row.bytes_total,
    bytesDone: row.bytes_done,
    jellyfinItemId: row.jellyfin_item_id,
    skippedDuplicate: row.skipped_duplicate === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function openCinemaDatabase(dbPath: string = DEFAULT_DB_PATH, seedInitial = true): CinemaDatabase {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wishlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tmdb_id INTEGER,
      title TEXT NOT NULL,
      original_title TEXT NOT NULL DEFAULT '',
      year INTEGER,
      poster_url TEXT NOT NULL DEFAULT '',
      overview TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'wanted',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ingest_jobs (
      id TEXT PRIMARY KEY,
      movie_title TEXT NOT NULL,
      original_title TEXT NOT NULL DEFAULT '',
      year INTEGER,
      tmdb_id INTEGER,
      poster_url TEXT NOT NULL DEFAULT '',
      version_label TEXT NOT NULL,
      resolution TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_url TEXT NOT NULL,
      subtitle_source TEXT,
      has_chinese_sub INTEGER NOT NULL DEFAULT 1,
      file_ext TEXT NOT NULL DEFAULT '.mkv',
      stage TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL DEFAULT '',
      error TEXT,
      drive_folder TEXT,
      drive_file_path TEXT,
      temp_file_path TEXT,
      bytes_total INTEGER,
      bytes_done INTEGER NOT NULL DEFAULT 0,
      jellyfin_item_id TEXT,
      skipped_duplicate INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const api: CinemaDatabase = {
    db,
    close() {
      db.close();
    },

    listWishlist() {
      const rows = db
        .prepare('SELECT * FROM wishlist ORDER BY created_at DESC, id DESC')
        .all() as unknown as WishlistRow[];
      return rows.map(mapWishlist);
    },

    addWishlist(item) {
      const now = new Date().toISOString();
      const existing = (
        item.tmdbId !== null
          ? db.prepare('SELECT * FROM wishlist WHERE tmdb_id = ? LIMIT 1').get(item.tmdbId)
          : db
              .prepare('SELECT * FROM wishlist WHERE lower(title) = lower(?) AND (year IS ? OR year = ?) LIMIT 1')
              .get(item.title, item.year, item.year)
      ) as unknown as WishlistRow | undefined;

      if (existing) {
        db.prepare(
          `UPDATE wishlist SET title = ?, original_title = ?, year = ?, poster_url = ?, overview = ?, notes = ?, updated_at = ? WHERE id = ?`
        ).run(
          item.title,
          item.originalTitle,
          item.year,
          item.posterUrl || existing.poster_url,
          item.overview || existing.overview,
          item.notes ?? existing.notes,
          now,
          existing.id
        );
        const updated = db.prepare('SELECT * FROM wishlist WHERE id = ?').get(existing.id) as unknown as WishlistRow;
        return mapWishlist(updated);
      }

      const info = db
        .prepare(
          `INSERT INTO wishlist (tmdb_id, title, original_title, year, poster_url, overview, status, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          item.tmdbId,
          item.title,
          item.originalTitle,
          item.year,
          item.posterUrl,
          item.overview,
          item.status ?? 'wanted',
          item.notes ?? '',
          now,
          now
        );
      const inserted = db
        .prepare('SELECT * FROM wishlist WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as unknown as WishlistRow;
      return mapWishlist(inserted);
    },

    removeWishlist(id) {
      const info = db.prepare('DELETE FROM wishlist WHERE id = ?').run(id);
      return Number(info.changes) > 0;
    },

    updateWishlistStatusByTitleOrTmdb(tmdbId, title, status) {
      const now = new Date().toISOString();
      if (tmdbId !== null) {
        db.prepare('UPDATE wishlist SET status = ?, updated_at = ? WHERE tmdb_id = ?').run(status, now, tmdbId);
      }
      db.prepare('UPDATE wishlist SET status = ?, updated_at = ? WHERE lower(title) = lower(?) OR lower(original_title) = lower(?)').run(
        status,
        now,
        title,
        title
      );
    },

    listJobs() {
      const rows = db
        .prepare('SELECT * FROM ingest_jobs ORDER BY created_at DESC')
        .all() as unknown as JobRow[];
      return rows.map(mapJob);
    },

    getJob(id) {
      const row = db.prepare('SELECT * FROM ingest_jobs WHERE id = ?').get(id) as unknown as JobRow | undefined;
      return row ? mapJob(row) : null;
    },

    createJob(job) {
      db.prepare(
        `INSERT INTO ingest_jobs (
          id, movie_title, original_title, year, tmdb_id, poster_url,
          version_label, resolution, source_type, source_url, subtitle_source,
          has_chinese_sub, file_ext, stage, progress, message, error,
          drive_folder, drive_file_path, temp_file_path, bytes_total, bytes_done,
          jellyfin_item_id, skipped_duplicate, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        job.id,
        job.movieTitle,
        job.originalTitle,
        job.year,
        job.tmdbId,
        job.posterUrl,
        job.versionLabel,
        job.resolution,
        job.sourceType,
        job.sourceUrl,
        job.subtitleSource,
        job.hasChineseSub ? 1 : 0,
        job.fileExt,
        job.stage,
        job.progress,
        job.message,
        job.error,
        job.driveFolder,
        job.driveFilePath,
        job.tempFilePath,
        job.bytesTotal,
        job.bytesDone,
        job.jellyfinItemId,
        job.skippedDuplicate ? 1 : 0,
        job.createdAt,
        job.updatedAt
      );
      return job;
    },

    updateJob(id, patch) {
      const existing = api.getJob(id);
      if (!existing) return null;
      const merged: IngestJob = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString()
      };
      db.prepare(
        `UPDATE ingest_jobs SET
          stage = ?, progress = ?, message = ?, error = ?,
          drive_folder = ?, drive_file_path = ?, temp_file_path = ?,
          bytes_total = ?, bytes_done = ?, jellyfin_item_id = ?,
          skipped_duplicate = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        merged.stage,
        merged.progress,
        merged.message,
        merged.error,
        merged.driveFolder,
        merged.driveFilePath,
        merged.tempFilePath,
        merged.bytesTotal,
        merged.bytesDone,
        merged.jellyfinItemId,
        merged.skippedDuplicate ? 1 : 0,
        merged.updatedAt,
        id
      );
      return merged;
    },

    markActiveJobsInterrupted() {
      const now = new Date().toISOString();
      const placeholders = ACTIVE_STAGES.map(() => '?').join(', ');
      const info = db
        .prepare(
          `UPDATE ingest_jobs
           SET stage = 'interrupted',
               message = 'Interrupted by shutdown or server restart. Click Retry to resume.',
               updated_at = ?
           WHERE stage IN (${placeholders})`
        )
        .run(now, ...ACTIVE_STAGES);
      return Number(info.changes);
    }
  };

  if (seedInitial) {
    const seeded = db.prepare("SELECT value FROM meta WHERE key = 'wishlist_seeded_v1'").get() as
      | { value: string }
      | undefined;
    if (!seeded) {
      const initialItems = [
        {
          tmdbId: 1084242,
          title: 'Zootopia 2',
          originalTitle: 'Zootopia 2',
          year: 2025,
          posterUrl: '/api/poster/fallback?title=Zootopia%202&year=2025&tone=amber',
          overview: 'Detectives Judy Hopps and Nick Wilde follow a twisting trail through new districts of Zootopia.',
          status: 'wanted' as const,
          notes: 'Looking for 4K / 1080p with subtitles'
        },
        {
          tmdbId: 45745,
          title: 'Sintel',
          originalTitle: 'Sintel',
          year: 2010,
          posterUrl: '/api/poster/fallback?title=Sintel&year=2010&tone=crimson',
          overview: 'A Blender Foundation open movie (CC BY) following a young woman on a quest to find a dragon she befriended.',
          status: 'wanted' as const,
          notes: 'Open-licensed demo film'
        },
        {
          tmdbId: 133701,
          title: 'Tears of Steel',
          originalTitle: 'Tears of Steel',
          year: 2012,
          posterUrl: '/api/poster/fallback?title=Tears%20of%20Steel&year=2012&tone=steel',
          overview: 'A Blender Foundation 4K open sci-fi short (CC BY) ideal for end-to-end 4K Direct Play testing.',
          status: 'wanted' as const,
          notes: 'Built-in 4K & 1080p CC BY test source'
        }
      ];
      for (const item of initialItems) {
        api.addWishlist(item);
      }
      db.prepare("INSERT INTO meta (key, value) VALUES ('wishlist_seeded_v1', '1')").run();
    }
  }

  return api;
}
