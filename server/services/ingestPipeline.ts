import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CinemaDatabase } from '../db.js';
import { loadConfig, resolveStagingDir } from '../config.js';
import type { AppConfig, IngestJob, LibraryMovie, ResolutionBucket } from '../types.js';
import { copyFileAtomic, downloadHttpFile, submitBtDownload } from './downloaders.js';
import { checkDriveMount, verifyDriveFileSynced } from './driveVerify.js';
import { findMovieInJellyfin, triggerJellyfinScan } from './jellyfin.js';

export interface StartIngestInput {
  movieTitle: string;
  originalTitle?: string;
  year: number | null;
  tmdbId: number | null;
  posterUrl?: string;
  versionLabel: string;
  resolution: ResolutionBucket;
  sourceType: 'http' | 'local' | 'magnet';
  sourceUrl: string;
  subtitleSource?: string | null;
  hasChineseSub: boolean;
  fileExt?: string;
}

export interface PipelineDeps {
  getConfig: () => AppConfig;
  triggerScan: (cfg: AppConfig) => Promise<void>;
  findInJellyfin: (
    cfg: AppConfig,
    q: { title: string; originalTitle: string; year: number | null; targetFilePath: string | null }
  ) => Promise<LibraryMovie | null>;
  verifySync: (
    cfg: AppConfig,
    filePath: string,
    expectedSize: number
  ) => Promise<{ verified: boolean; cloudChecked: boolean; detail: string }>;
  pollIntervalMs?: number;
  pollMaxAttempts?: number;
}

export function sanitizeFileName(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
}

export function resolveMovieFolderName(
  driveMoviesDir: string,
  title: string,
  originalTitle: string,
  year: number | null
): string {
  const suffix = year ? ` (${year})` : '';
  const candidates = [originalTitle, title]
    .map((n) => sanitizeFileName(n))
    .filter(Boolean)
    .map((n) => `${n}${suffix}`);

  if (fs.existsSync(driveMoviesDir)) {
    const existing = fs.readdirSync(driveMoviesDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const candidate of candidates) {
      const hit = existing.find((d) => d.name.toLowerCase() === candidate.toLowerCase());
      if (hit) return hit.name;
    }
  }

  return candidates[0] || `Movie${suffix}`;
}

export function buildVersionFileName(folderName: string, versionLabel: string, ext: string): string {
  const cleanExt = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  const cleanVersion = sanitizeFileName(versionLabel || 'Original');
  return `${folderName} - ${cleanVersion}${cleanExt}`;
}

export function findDuplicateFileInFolder(folderPath: string, expectedSize: number, preferredPath: string): string | null {
  if (fs.existsSync(preferredPath)) {
    const stat = fs.statSync(preferredPath);
    if (stat.isFile() && stat.size === expectedSize) {
      return preferredPath;
    }
  }
  if (!fs.existsSync(folderPath)) return null;
  for (const entry of fs.readdirSync(folderPath, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (entry.name.endsWith('.srt') || entry.name.endsWith('.ass') || entry.name.endsWith('.partial')) continue;
    const full = path.join(folderPath, entry.name);
    const stat = fs.statSync(full);
    if (stat.size === expectedSize) {
      return full;
    }
  }
  return null;
}

export function isPathInside(childPath: string, parentDir: string): boolean {
  const rel = path.relative(path.resolve(parentDir), path.resolve(childPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export class IngestPipeline {
  private readonly db: CinemaDatabase;
  private readonly deps: PipelineDeps;
  private readonly running = new Set<string>();

  constructor(db: CinemaDatabase, deps?: Partial<PipelineDeps>) {
    this.db = db;
    this.deps = {
      getConfig: deps?.getConfig ?? loadConfig,
      triggerScan: deps?.triggerScan ?? triggerJellyfinScan,
      findInJellyfin: deps?.findInJellyfin ?? findMovieInJellyfin,
      verifySync: deps?.verifySync ?? verifyDriveFileSynced,
      pollIntervalMs: deps?.pollIntervalMs ?? 3000,
      pollMaxAttempts: deps?.pollMaxAttempts ?? 18
    };
  }

  enqueue(input: StartIngestInput): IngestJob {
    if (!input.hasChineseSub) {
      throw new Error('This release does not indicate required subtitles and cannot be one-click ingested.');
    }
    if (!input.movieTitle.trim()) {
      throw new Error('Movie title cannot be empty.');
    }
    if (!input.sourceUrl.trim()) {
      throw new Error('Provide a valid local file path or download URL.');
    }

    const inferredExt =
      input.fileExt ||
      path.extname(input.sourceUrl.split('?')[0]) ||
      '.mkv';

    const now = new Date().toISOString();
    const job: IngestJob = {
      id: crypto.randomUUID(),
      movieTitle: input.movieTitle.trim(),
      originalTitle: (input.originalTitle || input.movieTitle).trim(),
      year: input.year,
      tmdbId: input.tmdbId,
      posterUrl: input.posterUrl ?? '',
      versionLabel: input.versionLabel.trim() || input.resolution,
      resolution: input.resolution,
      sourceType: input.sourceType,
      sourceUrl: input.sourceUrl.trim(),
      subtitleSource: input.subtitleSource?.trim() || null,
      hasChineseSub: true,
      fileExt: inferredExt.startsWith('.') ? inferredExt : `.${inferredExt}`,
      stage: 'queued',
      progress: 0,
      message: 'Queued for ingest',
      error: null,
      driveFolder: null,
      driveFilePath: null,
      tempFilePath: null,
      bytesTotal: null,
      bytesDone: 0,
      jellyfinItemId: null,
      skippedDuplicate: false,
      createdAt: now,
      updatedAt: now
    };

    this.db.createJob(job);
    this.db.updateWishlistStatusByTitleOrTmdb(job.tmdbId, job.movieTitle, 'ingesting');
    void this.runJob(job.id);
    return job;
  }

  retry(jobId: string): IngestJob {
    const existing = this.db.getJob(jobId);
    if (!existing) {
      throw new Error('Ingest job not found.');
    }
    if (this.running.has(jobId)) {
      return existing;
    }
    const updated = this.db.updateJob(jobId, {
      stage: 'queued',
      progress: 0,
      message: 'Re-queued for retry',
      error: null
    })!;
    void this.runJob(jobId);
    return updated;
  }

  async runJob(jobId: string): Promise<IngestJob | null> {
    if (this.running.has(jobId)) return this.db.getJob(jobId);
    this.running.add(jobId);

    const cfg = this.deps.getConfig();
    const stagingDir = resolveStagingDir(cfg);
    let tempVideoPath: string | null = null;
    let tempSubPath: string | null = null;

    try {
      const job = this.db.getJob(jobId);
      if (!job) return null;

      const driveCheck = checkDriveMount(cfg.storage.driveMoviesDir);
      if (!driveCheck.ok) {
        throw new Error(driveCheck.message);
      }

      if (job.sourceType === 'magnet') {
        const res = await submitBtDownload(cfg, job.sourceUrl, stagingDir);
        return this.db.updateJob(jobId, {
          stage: 'downloading',
          progress: 10,
          message: res.detail
        });
      }

      let readyLocalVideoPath = job.sourceUrl;
      let readyLocalSubPath: string | null = job.subtitleSource;

      if (job.sourceType === 'http') {
        this.db.updateJob(jobId, {
          stage: 'downloading',
          progress: 5,
          message: 'Downloading media to local staging directory…'
        });

        fs.mkdirSync(stagingDir, { recursive: true });
        tempVideoPath = path.join(stagingDir, `${jobId}${job.fileExt}`);
        this.db.updateJob(jobId, { tempFilePath: tempVideoPath });

        let lastReport = 0;
        await downloadHttpFile(job.sourceUrl, tempVideoPath, (done, total) => {
          const now = Date.now();
          if (now - lastReport < 400 && done !== total) return;
          lastReport = now;
          const pct = total ? Math.min(45, Math.round((done / total) * 45)) : 20;
          this.db.updateJob(jobId, {
            progress: pct,
            bytesDone: done,
            bytesTotal: total,
            message: total
              ? `Downloading media (${Math.round((done / total) * 100)}%)`
              : `Downloading media (${Math.round(done / 1024 / 1024)} MB)`
          });
        });
        readyLocalVideoPath = tempVideoPath;

        if (job.subtitleSource && /^https?:\/\//i.test(job.subtitleSource)) {
          tempSubPath = path.join(stagingDir, `${jobId}.sub.srt`);
          await downloadHttpFile(job.subtitleSource, tempSubPath);
          readyLocalSubPath = tempSubPath;
        }
      } else if (!fs.existsSync(readyLocalVideoPath)) {
        throw new Error(`Local video file not found: ${readyLocalVideoPath}`);
      }

      const sourceStat = fs.statSync(readyLocalVideoPath);
      const folderName = resolveMovieFolderName(
        cfg.storage.driveMoviesDir,
        job.movieTitle,
        job.originalTitle,
        job.year
      );
      const driveFolder = path.join(cfg.storage.driveMoviesDir, folderName);
      const targetFileName = buildVersionFileName(folderName, job.versionLabel, job.fileExt);
      const targetFilePath = path.join(driveFolder, targetFileName);

      fs.mkdirSync(driveFolder, { recursive: true });

      const duplicatePath = findDuplicateFileInFolder(driveFolder, sourceStat.size, targetFilePath);
      let finalDriveFile = targetFilePath;
      let skippedDuplicate = false;

      if (duplicatePath) {
        finalDriveFile = duplicatePath;
        skippedDuplicate = true;
        this.db.updateJob(jobId, {
          stage: 'copying_to_drive',
          progress: 75,
          driveFolder,
          driveFilePath: finalDriveFile,
          bytesTotal: sourceStat.size,
          bytesDone: sourceStat.size,
          skippedDuplicate: true,
          message: `Identical file already exists (${path.basename(duplicatePath)}); skipped duplicate copy`
        });
      } else {
        this.db.updateJob(jobId, {
          stage: 'copying_to_drive',
          progress: 50,
          driveFolder,
          driveFilePath: targetFilePath,
          bytesTotal: sourceStat.size,
          bytesDone: 0,
          message: 'Atomically copying into Google Drive library folder…'
        });

        let lastCopyReport = 0;
        await copyFileAtomic(readyLocalVideoPath, targetFilePath, (done, total) => {
          const now = Date.now();
          if (now - lastCopyReport < 400 && done !== total) return;
          lastCopyReport = now;
          const pct = total ? 50 + Math.min(25, Math.round((done / total) * 25)) : 65;
          this.db.updateJob(jobId, {
            progress: pct,
            bytesDone: done,
            bytesTotal: total,
            message: total
              ? `Copying to Google Drive (${Math.round((done / total) * 100)}%)`
              : 'Copying to Google Drive…'
          });
        });
      }

      if (readyLocalSubPath && fs.existsSync(readyLocalSubPath)) {
        const subExt = path.extname(readyLocalSubPath) || '.srt';
        const videoStem = path.basename(finalDriveFile, path.extname(finalDriveFile));
        const targetSubPath = path.join(driveFolder, `${videoStem}.zh${subExt}`);
        const subStat = fs.statSync(readyLocalSubPath);
        if (!fs.existsSync(targetSubPath) || fs.statSync(targetSubPath).size !== subStat.size) {
          await copyFileAtomic(readyLocalSubPath, targetSubPath);
        }
      }

      this.db.updateJob(jobId, {
        stage: 'verifying_sync',
        progress: 80,
        message: cfg.storage.verifyCloudSync
          ? 'Verifying Google Drive cloud sync status…'
          : 'Verifying file integrity in Drive folder…'
      });
      const syncResult = await this.deps.verifySync(cfg, finalDriveFile, sourceStat.size);

      this.db.updateJob(jobId, {
        stage: 'scanning_jellyfin',
        progress: 90,
        message: `${syncResult.detail}; triggering Jellyfin library scan…`
      });
      await this.deps.triggerScan(cfg);

      let recognized: LibraryMovie | null = null;
      const maxAttempts = this.deps.pollMaxAttempts ?? 18;
      const pollMs = this.deps.pollIntervalMs ?? 3000;
      for (let i = 0; i < maxAttempts; i++) {
        recognized = await this.deps.findInJellyfin(cfg, {
          title: job.movieTitle,
          originalTitle: job.originalTitle,
          year: job.year,
          targetFilePath: finalDriveFile
        });
        if (recognized) break;
        await new Promise((r) => setTimeout(r, pollMs));
      }

      if (!recognized) {
        throw new Error('File written to Drive, but Jellyfin has not indexed the new version yet. Check library paths and click Retry.');
      }

      if (tempVideoPath && isPathInside(tempVideoPath, stagingDir) && fs.existsSync(tempVideoPath)) {
        fs.unlinkSync(tempVideoPath);
      }
      if (tempSubPath && isPathInside(tempSubPath, stagingDir) && fs.existsSync(tempSubPath)) {
        fs.unlinkSync(tempSubPath);
      }
      if (job.subtitleSource && isPathInside(job.subtitleSource, stagingDir) && fs.existsSync(job.subtitleSource)) {
        fs.unlinkSync(job.subtitleSource);
      }

      this.db.updateWishlistStatusByTitleOrTmdb(job.tmdbId, job.movieTitle, 'in_library');
      return this.db.updateJob(jobId, {
        stage: 'completed',
        progress: 100,
        jellyfinItemId: recognized.jellyfinId,
        tempFilePath: null,
        message: skippedDuplicate
          ? 'Identical version already in library; confirmed in Jellyfin'
          : 'Synced to Google Drive and indexed by Jellyfin'
      });
    } catch (err) {
      if (tempVideoPath && isPathInside(tempVideoPath, stagingDir) && fs.existsSync(tempVideoPath)) {
        try {
          fs.unlinkSync(tempVideoPath);
        } catch {
          // ignore cleanup error
        }
      }
      if (tempSubPath && isPathInside(tempSubPath, stagingDir) && fs.existsSync(tempSubPath)) {
        try {
          fs.unlinkSync(tempSubPath);
        } catch {
          // ignore cleanup error
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      return this.db.updateJob(jobId, {
        stage: 'failed',
        error: message,
        message: `Ingest failed: ${message}`
      });
    } finally {
      this.running.delete(jobId);
    }
  }
}
