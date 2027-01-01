import fs from 'node:fs';
import path from 'node:path';
import type { CinemaDatabase } from '../db.js';
import { loadConfig, resolveInboxDir } from '../config.js';
import type { AppConfig, InboxEntry, ResolutionBucket } from '../types.js';
import type { IngestPipeline } from './ingestPipeline.js';
import { searchMovies } from './tmdb.js';

const VIDEO_EXTS = new Set(['.mkv', '.mp4', '.mov', '.m4v', '.avi', '.ts', '.m2ts']);
const SUBTITLE_EXTS = new Set(['.srt', '.ass', '.ssa', '.vtt']);
const TEMP_SUFFIXES = ['.part', '.!qb', '.crdownload', '.tmp', '.partial', '.bc!', '.aria2', '.downloading'];

const SUB_TAG_PATTERNS = [
  /subtitled|multisub|dualsub|hardsub|softsub|中文字幕|中字|中英|双语|简繁/i,
  /(?:^|[\s._\-[\]()])(chs|cht|zh|zho|chi|cmn|cn|zh-cn|zh-tw|chinese|engsub|sub)(?:$|[\s._\-[\]()])/i
];

export interface ParsedMovieFilename {
  title: string;
  year: number | null;
  resolution: ResolutionBucket;
  versionLabel: string;
  hasChineseSubTag: boolean;
}

export function parseMovieFilename(fileName: string, parentDirName?: string): ParsedMovieFilename {
  const stem = path.basename(fileName, path.extname(fileName));
  const combined = parentDirName ? `${stem} ${parentDirName}` : stem;

  const is4k = /2160p|4k|uhd/i.test(combined);
  const is1080 = !is4k && /1080p|1080i|fhd/i.test(combined);
  const resolution: ResolutionBucket = is4k ? '4K' : is1080 ? '1080p' : 'other';

  const hdrTags: string[] = [];
  if (/(?:^|[\s._\-[\]()])(dv|dovi|dolby[\s._-]*vision)(?:$|[\s._\-[\]()])/i.test(combined)) hdrTags.push('DV');
  if (/hdr10\+?|hdr/i.test(combined)) hdrTags.push('HDR');

  const versionLabel =
    resolution === 'other'
      ? hdrTags.length > 0
        ? hdrTags.join(' ')
        : 'Original'
      : hdrTags.length > 0
        ? `${resolution} ${hdrTags.join(' ')}`
        : resolution;

  const hasChineseSubTag = SUB_TAG_PATTERNS.some((re) => re.test(combined));

  const yearMatches = Array.from(stem.matchAll(/(?:^|[\s._\-[\]()])((?:19[2-9]\d)|(?:20[0-3]\d))(?:$|[\s._\-[\]()])/g));
  const fallbackYearMatches =
    yearMatches.length > 0 || !parentDirName
      ? yearMatches
      : Array.from(parentDirName.matchAll(/(?:^|[\s._\-[\]()])((?:19[2-9]\d)|(?:20[0-3]\d))(?:$|[\s._\-[\]()])/g));
  const pickedYearMatch = fallbackYearMatches.length > 0 ? fallbackYearMatches[fallbackYearMatches.length - 1] : null;
  const year = pickedYearMatch ? Number(pickedYearMatch[1]) : null;

  let rawTitle = stem;
  if (yearMatches.length > 0) {
    const idx = yearMatches[0].index ?? -1;
    if (idx > 0) {
      rawTitle = stem.slice(0, idx);
    }
  } else {
    rawTitle = stem.replace(
      /(?:[\s._\-]+)(2160p|1080p|720p|4k|uhd|web-?dl|webrip|bluray|blu-?ray|remux|hdr10\+?|hdr|dv|x265|x264|hevc|h\.?265|h\.?264|aac|ddp|atmos|subtitled|multisub|dualsub).*$/i,
      ''
    );
  }

  const cleaned = cleanTitleText(rawTitle);
  let title = cleaned;
  if ((!title || /^(movie|video|film|main|index)$/i.test(title)) && parentDirName) {
    const parentClean = cleanTitleText(
      parentDirName.replace(/\(\s*(?:19|20)\d{2}\s*\).*$/, '').replace(/(?:19|20)\d{2}.*$/, '')
    );
    if (parentClean) title = parentClean;
  }
  if (!title) title = cleanTitleText(stem) || stem;

  return { title, year, resolution, versionLabel, hasChineseSubTag };
}

function cleanTitleText(raw: string): string {
  return raw
    .replace(/[._]+/g, ' ')
    .replace(/[\[(（【]\s*[\])）】]/g, ' ')
    .replace(/^\s*[-–—]+\s*|\s*[-–—]+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTempDownload(name: string): boolean {
  const lower = name.toLowerCase();
  return TEMP_SUFFIXES.some((sfx) => lower.endsWith(sfx));
}

function findMatchingSubtitle(videoPath: string, siblingSubtitles: string[]): string | null {
  if (siblingSubtitles.length === 0) return null;
  const videoStem = path.basename(videoPath, path.extname(videoPath)).toLowerCase();

  const exact = siblingSubtitles.find((sub) => {
    const subStem = path.basename(sub, path.extname(sub)).toLowerCase();
    return subStem === videoStem || subStem.startsWith(`${videoStem}.`) || subStem.startsWith(`${videoStem} `);
  });
  if (exact) return exact;

  const tagged = siblingSubtitles.find((sub) => SUB_TAG_PATTERNS.some((re) => re.test(path.basename(sub))));
  if (tagged) return tagged;
  if (siblingSubtitles.length === 1) return siblingSubtitles[0];

  return null;
}

interface StabilityRecord {
  size: number;
  mtimeMs: number;
  firstSeenAt: number;
}

export class InboxWatcher {
  private readonly db: CinemaDatabase;
  private readonly pipeline: IngestPipeline;
  private readonly getConfig: () => AppConfig;
  private readonly minStableMs: number;
  private readonly stability = new Map<string, StabilityRecord>();
  private timer: NodeJS.Timeout | null = null;
  private scanning = false;

  constructor(
    db: CinemaDatabase,
    pipeline: IngestPipeline,
    opts?: { getConfig?: () => AppConfig; minStableMs?: number }
  ) {
    this.db = db;
    this.pipeline = pipeline;
    this.getConfig = opts?.getConfig ?? loadConfig;
    this.minStableMs = opts?.minStableMs ?? 5000;
  }

  start(): void {
    this.stop();
    const cfg = this.getConfig();
    const inboxDir = resolveInboxDir(cfg);
    fs.mkdirSync(inboxDir, { recursive: true });

    const intervalMs = Math.max(5, cfg.inbox.pollIntervalSec || 15) * 1000;
    this.timer = setInterval(() => {
      void this.scan(true);
    }, intervalMs);
    void this.scan(false);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async scan(allowAutoIngest = false): Promise<{ dir: string; entries: InboxEntry[]; autoTriggered: number }> {
    const cfg = this.getConfig();
    const inboxDir = resolveInboxDir(cfg);
    fs.mkdirSync(inboxDir, { recursive: true });

    if (this.scanning) {
      return { dir: inboxDir, entries: [], autoTriggered: 0 };
    }
    this.scanning = true;

    try {
      const files = this.collectFiles(inboxDir, 2);
      const jobs = this.db.listJobs();
      const now = Date.now();
      const seenPaths = new Set<string>();
      const entries: InboxEntry[] = [];
      let autoTriggered = 0;

      const subsByFolder = new Map<string, string[]>();
      for (const f of files) {
        const ext = path.extname(f).toLowerCase();
        if (SUBTITLE_EXTS.has(ext) && !isTempDownload(f)) {
          const dir = path.dirname(f);
          const list = subsByFolder.get(dir) ?? [];
          list.push(f);
          subsByFolder.set(dir, list);
        }
      }

      for (const filePath of files) {
        const fileName = path.basename(filePath);
        if (isTempDownload(fileName)) continue;
        const ext = path.extname(fileName).toLowerCase();
        if (!VIDEO_EXTS.has(ext)) continue;

        let stat: fs.Stats;
        try {
          stat = fs.statSync(filePath);
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.size === 0) continue;

        seenPaths.add(filePath);
        const prev = this.stability.get(filePath);
        if (!prev || prev.size !== stat.size || prev.mtimeMs !== stat.mtimeMs) {
          this.stability.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, firstSeenAt: now });
        }
        const rec = this.stability.get(filePath)!;
        const stable = now - rec.firstSeenAt >= this.minStableMs;

        const parentDir = path.dirname(filePath);
        const inSubfolder = path.resolve(parentDir) !== path.resolve(inboxDir);
        const parsed = parseMovieFilename(fileName, inSubfolder ? path.basename(parentDir) : undefined);

        const folderSubs = subsByFolder.get(parentDir) ?? [];
        const matchedSubtitlePath = inSubfolder
          ? findMatchingSubtitle(filePath, folderSubs)
          : folderSubs.find((sub) => {
              const vStem = path.basename(fileName, ext).toLowerCase();
              const sStem = path.basename(sub, path.extname(sub)).toLowerCase();
              return sStem === vStem || sStem.startsWith(`${vStem}.`) || sStem.startsWith(`${vStem} `);
            }) ?? null;

        const hasChineseSub = Boolean(matchedSubtitlePath) || parsed.hasChineseSubTag;
        const subtitleReason = matchedSubtitlePath
          ? `Matched subtitle: ${path.basename(matchedSubtitlePath)}`
          : parsed.hasChineseSubTag
            ? 'Subtitle tag detected in filename'
            : 'No external subtitle or subtitle tag found';

        const existingJob = jobs.find(
          (j) =>
            j.sourceType === 'local' &&
            (j.sourceUrl.toLowerCase() === filePath.toLowerCase() ||
              (j.bytesTotal === stat.size && path.basename(j.sourceUrl).toLowerCase() === fileName.toLowerCase()))
        );

        let status: InboxEntry['status'];
        if (existingJob) {
          if (existingJob.stage === 'completed') status = 'ingested';
          else if (existingJob.stage === 'failed' || existingJob.stage === 'interrupted') status = 'failed';
          else status = 'ingesting';
        } else if (!stable) {
          status = 'stabilizing';
        } else if (!hasChineseSub) {
          status = 'needs_subtitle';
        } else {
          status = 'ready';
        }

        if (allowAutoIngest && cfg.inbox.enabled && cfg.inbox.autoIngest && status === 'ready') {
          const enriched = await this.enrichWithTmdb(parsed.title, parsed.year, cfg);
          const created = this.pipeline.enqueue({
            movieTitle: enriched.title,
            originalTitle: enriched.originalTitle,
            year: enriched.year,
            tmdbId: enriched.tmdbId,
            posterUrl: enriched.posterUrl,
            versionLabel: parsed.versionLabel,
            resolution: parsed.resolution,
            sourceType: 'local',
            sourceUrl: filePath,
            subtitleSource: matchedSubtitlePath,
            hasChineseSub: true,
            fileExt: ext
          });
          autoTriggered += 1;
          entries.push({
            filePath,
            fileName,
            sizeBytes: stat.size,
            mtimeMs: stat.mtimeMs,
            stable,
            parsedTitle: enriched.title,
            parsedYear: enriched.year,
            resolution: parsed.resolution,
            versionLabel: parsed.versionLabel,
            matchedSubtitlePath,
            hasChineseSub,
            subtitleReason,
            status: 'ingesting',
            jobId: created.id
          });
          continue;
        }

        entries.push({
          filePath,
          fileName,
          sizeBytes: stat.size,
          mtimeMs: stat.mtimeMs,
          stable,
          parsedTitle: parsed.title,
          parsedYear: parsed.year,
          resolution: parsed.resolution,
          versionLabel: parsed.versionLabel,
          matchedSubtitlePath,
          hasChineseSub,
          subtitleReason,
          status,
          jobId: existingJob?.id ?? null
        });
      }

      for (const key of this.stability.keys()) {
        if (!seenPaths.has(key)) this.stability.delete(key);
      }

      entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
      return { dir: inboxDir, entries, autoTriggered };
    } finally {
      this.scanning = false;
    }
  }

  private async enrichWithTmdb(
    title: string,
    year: number | null,
    cfg: AppConfig
  ): Promise<{ title: string; originalTitle: string; year: number | null; tmdbId: number | null; posterUrl: string }> {
    if (!cfg.tmdb.apiKey.trim()) {
      return { title, originalTitle: title, year, tmdbId: null, posterUrl: '' };
    }
    try {
      const { results } = await searchMovies(title, cfg);
      const hit = (year ? results.find((m) => m.year === year) : null) ?? results[0];
      if (hit && hit.source === 'tmdb') {
        return {
          title: hit.title,
          originalTitle: hit.originalTitle,
          year: hit.year ?? year,
          tmdbId: hit.tmdbId,
          posterUrl: hit.posterUrl
        };
      }
    } catch {
      // Fallback to filename-parsed metadata
    }
    return { title, originalTitle: title, year, tmdbId: null, posterUrl: '' };
  }

  private collectFiles(dir: string, maxDepth: number): string[] {
    const out: string[] = [];
    const walk = (current: string, depth: number) => {
      let dirents: fs.Dirent[];
      try {
        dirents = fs.readdirSync(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of dirents) {
        const full = path.join(current, d.name);
        if (d.isFile()) {
          out.push(full);
        } else if (d.isDirectory() && depth < maxDepth) {
          walk(full, depth + 1);
        }
      }
    };
    walk(dir, 0);
    return out;
  }
}
