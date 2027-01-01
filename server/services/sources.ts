import fs from 'node:fs';
import path from 'node:path';
import type { CandidateVersion, ResolutionBucket, SourceProviderConfig } from '../types.js';
import { PROJECT_ROOT } from '../config.js';

export interface SourceQuery {
  title: string;
  originalTitle?: string;
  year?: number | null;
  tmdbId?: number | null;
}

interface RawExternalCandidate {
  id?: string;
  title?: string;
  resolution?: string;
  resolutionLabel?: string;
  audio?: string;
  hasChineseSub?: boolean;
  subtitleLabel?: string;
  hdr?: string | null;
  sizeBytes?: number | null;
  sizeLabel?: string;
  ingestType?: string;
  downloadUrl?: string | null;
  subtitleUrl?: string | null;
  fileExt?: string;
  notes?: string;
}

export function normalizeResolution(raw?: string): ResolutionBucket {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('2160') || s.includes('4k') || s.includes('uhd')) return '4K';
  if (s.includes('1080') || s.includes('fhd')) return '1080p';
  return 'other';
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return 'Unknown size';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 ** 2);
  return `${mb.toFixed(0)} MB`;
}

export function parseExternalCandidates(
  rawList: RawExternalCandidate[],
  provider: SourceProviderConfig
): CandidateVersion[] {
  return rawList.map((item, idx) => {
    const resolution = normalizeResolution(item.resolution || item.resolutionLabel || item.title);
    const hasChineseSub = Boolean(item.hasChineseSub);
    const ingestType =
      item.ingestType === 'http' ||
      item.ingestType === 'magnet' ||
      item.ingestType === 'torrent' ||
      item.ingestType === 'local'
        ? item.ingestType
        : item.downloadUrl?.startsWith('magnet:')
          ? 'magnet'
          : item.downloadUrl?.startsWith('http')
            ? 'http'
            : 'demo-only';

    return {
      id: item.id || `${provider.id}-${idx}`,
      providerId: provider.id,
      providerName: provider.name,
      title: item.title || 'Untitled Release',
      resolution,
      resolutionLabel: item.resolutionLabel || (resolution === '4K' ? '4K (2160p)' : resolution === '1080p' ? '1080p' : 'Other'),
      audio: item.audio || 'Unknown Audio',
      hasChineseSub,
      subtitleLabel: item.subtitleLabel || (hasChineseSub ? 'Subtitles Included' : 'No Subtitles Listed'),
      hdr: item.hdr ?? null,
      sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : null,
      sizeLabel: item.sizeLabel || formatBytes(item.sizeBytes),
      ingestType,
      downloadUrl: item.downloadUrl ?? null,
      subtitleUrl: item.subtitleUrl ?? null,
      fileExt: item.fileExt || '.mkv',
      notes: item.notes
    };
  });
}

function queryBlenderCatalog(q: SourceQuery, provider: SourceProviderConfig): CandidateVersion[] {
  const hay = `${q.title} ${q.originalTitle ?? ''}`.toLowerCase();
  const isTearsOfSteel = q.tmdbId === 133701 || hay.includes('tears of steel');

  if (isTearsOfSteel) {
    return [
      {
        id: 'blender-tos-4k-mov',
        providerId: provider.id,
        providerName: provider.name,
        title: 'Tears.of.Steel.2012.4K.3840x1714.MOV.Original.Subtitled (Blender CC BY)',
        resolution: '4K',
        resolutionLabel: '4K (3840×1714)',
        audio: 'English AAC 2.0',
        hasChineseSub: true,
        subtitleLabel: 'Subtitles (SRT)',
        hdr: null,
        sizeBytes: 6737592810,
        sizeLabel: '6.27 GiB (6.74 GB)',
        ingestType: 'http',
        downloadUrl: 'https://mirrors.dotsrc.org/blender/demo/movies/ToS/tearsofsteel_4k.mov',
        subtitleUrl: 'https://mirrors.dotsrc.org/blender/demo/movies/ToS/subtitles/TOS-CH.srt',
        fileExt: '.mov',
        notes: 'Official Blender Foundation 4K master (CC BY), ideal for verifying 4K Direct Play on TV.'
      },
      {
        id: 'blender-tos-1080p-mov',
        providerId: provider.id,
        providerName: provider.name,
        title: 'Tears.of.Steel.2012.1080p.MOV.Original.Subtitled (Blender CC BY)',
        resolution: '1080p',
        resolutionLabel: '1080p (1920×800)',
        audio: 'English AAC 2.0',
        hasChineseSub: true,
        subtitleLabel: 'Subtitles (SRT)',
        hdr: null,
        sizeBytes: 750000000,
        sizeLabel: '~715 MB',
        ingestType: 'http',
        downloadUrl: 'https://mirrors.dotsrc.org/blender/demo/movies/ToS/tears_of_steel_1080p.mov',
        subtitleUrl: 'https://mirrors.dotsrc.org/blender/demo/movies/ToS/subtitles/TOS-CH.srt',
        fileExt: '.mov',
        notes: 'Smaller 1080p open-licensed release for fast testing and multi-version coexistence checks.'
      },
      {
        id: 'blender-tos-4k-nosub-demo',
        providerId: provider.id,
        providerName: provider.name,
        title: 'Tears.of.Steel.2012.4K.NoSub.Raw (Subtitle Gate Demo)',
        resolution: '4K',
        resolutionLabel: '4K (3840×1714)',
        audio: 'English AAC 2.0',
        hasChineseSub: false,
        subtitleLabel: 'No Subtitles Listed',
        hdr: null,
        sizeBytes: 6737592810,
        sizeLabel: '6.74 GB',
        ingestType: 'http',
        downloadUrl: 'https://mirrors.dotsrc.org/blender/demo/movies/ToS/tearsofsteel_4k.mov',
        subtitleUrl: null,
        fileExt: '.mov',
        notes: 'Demonstrates the subtitle policy gate: releases without required subtitle tags cannot be one-click ingested.'
      }
    ];
  }

  return [];
}

function queryShowcasePreview(q: SourceQuery): CandidateVersion[] {
  const hay = `${q.title} ${q.originalTitle ?? ''}`.toLowerCase();
  const isZootopia2 = q.tmdbId === 1084242 || hay.includes('zootopia 2');
  const isZootopia1 = q.tmdbId === 269149 || (hay.includes('zootopia') && !isZootopia2);

  if (isZootopia2) {
    return [
      {
        id: 'preview-zootopia2-4k-hdr',
        providerId: 'ux-preview',
        providerName: 'Format Preview (No External Source Configured)',
        title: 'Zootopia.2.2025.2160p.WEB-DL.DDP5.1.Atmos.DV.HDR.DualSub [Preview]',
        resolution: '4K',
        resolutionLabel: '4K (2160p)',
        audio: 'English DDP 5.1 Atmos',
        hasChineseSub: true,
        subtitleLabel: 'Bilingual Subtitles',
        hdr: 'Dolby Vision / HDR10',
        sizeBytes: 18500000000,
        sizeLabel: '17.23 GB',
        ingestType: 'demo-only',
        downloadUrl: null,
        subtitleUrl: null,
        fileExt: '.mkv',
        notes: 'UI preview entry. Configure an authorized JSON/HTTP source provider in Settings or switch to Local / Direct Import.'
      },
      {
        id: 'preview-zootopia2-1080p',
        providerId: 'ux-preview',
        providerName: 'Format Preview (No External Source Configured)',
        title: 'Zootopia.2.2025.1080p.WEB-DL.DDP5.1.Subtitled [Preview]',
        resolution: '1080p',
        resolutionLabel: '1080p',
        audio: 'English DDP 5.1',
        hasChineseSub: true,
        subtitleLabel: 'Subtitles Included',
        hdr: null,
        sizeBytes: 4800000000,
        sizeLabel: '4.47 GB',
        ingestType: 'demo-only',
        downloadUrl: null,
        subtitleUrl: null,
        fileExt: '.mkv',
        notes: 'UI preview entry for 1080p filtering.'
      },
      {
        id: 'preview-zootopia2-4k-nosub',
        providerId: 'ux-preview',
        providerName: 'Format Preview (No External Source Configured)',
        title: 'Zootopia.2.2025.2160p.HDR.ENG-Only [No Subtitles Example]',
        resolution: '4K',
        resolutionLabel: '4K (2160p)',
        audio: 'English Original',
        hasChineseSub: false,
        subtitleLabel: 'No Subtitles Listed',
        hdr: 'HDR10',
        sizeBytes: 22000000000,
        sizeLabel: '20.49 GB',
        ingestType: 'demo-only',
        downloadUrl: null,
        subtitleUrl: null,
        fileExt: '.mkv',
        notes: 'Subtitle tag missing — one-click ingest is automatically disabled.'
      }
    ];
  }

  if (isZootopia1) {
    return [
      {
        id: 'preview-zootopia1-4k',
        providerId: 'ux-preview',
        providerName: 'Format Preview (No External Source Configured)',
        title: 'Zootopia.2016.2160p.UHD.BluRay.HDR.TrueHD.Atmos.DualSub [Preview]',
        resolution: '4K',
        resolutionLabel: '4K (2160p)',
        audio: 'English Atmos',
        hasChineseSub: true,
        subtitleLabel: 'Bilingual Subtitles',
        hdr: 'HDR10',
        sizeBytes: 42000000000,
        sizeLabel: '39.12 GB',
        ingestType: 'demo-only',
        downloadUrl: null,
        subtitleUrl: null,
        fileExt: '.mkv',
        notes: 'UI preview entry distinguishing the 2016 original from the 2025 sequel.'
      }
    ];
  }

  return [];
}

async function queryHttpJsonProvider(q: SourceQuery, provider: SourceProviderConfig): Promise<CandidateVersion[]> {
  if (!provider.endpoint) return [];
  const url = provider.endpoint
    .replaceAll('{query}', encodeURIComponent(q.title))
    .replaceAll('{originalTitle}', encodeURIComponent(q.originalTitle || q.title))
    .replaceAll('{year}', encodeURIComponent(q.year ? String(q.year) : ''))
    .replaceAll('{tmdbId}', encodeURIComponent(q.tmdbId ? String(q.tmdbId) : ''));

  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...(provider.headers ?? {}) },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { items?: RawExternalCandidate[] } | RawExternalCandidate[];
  const list = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
  return parseExternalCandidates(list, provider);
}

function queryLocalJsonProvider(q: SourceQuery, provider: SourceProviderConfig): CandidateVersion[] {
  if (!provider.filePath) return [];
  const resolved = path.isAbsolute(provider.filePath)
    ? provider.filePath
    : path.resolve(PROJECT_ROOT, provider.filePath);
  if (!fs.existsSync(resolved)) return [];
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8').replace(/^\uFEFF/, '')) as {
    items?: Array<RawExternalCandidate & { matchTitle?: string; tmdbId?: number }>;
  };
  const needle = `${q.title} ${q.originalTitle ?? ''}`.toLowerCase();
  const matched = (parsed.items ?? []).filter((item) => {
    if (q.tmdbId && item.tmdbId && item.tmdbId === q.tmdbId) return true;
    const target = `${item.matchTitle ?? ''} ${item.title ?? ''}`.toLowerCase();
    return Boolean(q.title) && (target.includes(q.title.toLowerCase()) || (q.originalTitle && target.includes(q.originalTitle.toLowerCase())) || needle.includes((item.matchTitle ?? '___').toLowerCase()));
  });
  return parseExternalCandidates(matched, provider);
}

export async function queryAllSources(
  q: SourceQuery,
  providers: SourceProviderConfig[]
): Promise<{ versions: CandidateVersion[]; warnings: string[] }> {
  const versions: CandidateVersion[] = [];
  const warnings: string[] = [];

  for (const provider of providers) {
    if (!provider.enabled) continue;
    try {
      if (provider.type === 'builtin-blender') {
        versions.push(...queryBlenderCatalog(q, provider));
      } else if (provider.type === 'http-json') {
        versions.push(...(await queryHttpJsonProvider(q, provider)));
      } else if (provider.type === 'local-json') {
        versions.push(...queryLocalJsonProvider(q, provider));
      }
    } catch (err) {
      warnings.push(`Provider "${provider.name}" failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (versions.length === 0) {
    versions.push(...queryShowcasePreview(q));
  }

  return { versions, warnings };
}
