import type { AppConfig, LibraryMovie, LibraryVersion, ResolutionBucket } from '../types.js';

interface JellyfinUser {
  Id: string;
  Name: string;
}

interface JellyfinMediaStream {
  Type?: string;
  Width?: number;
  Height?: number;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
}

interface JellyfinMediaSource {
  Id?: string;
  Name?: string;
  Container?: string;
  Path?: string;
  Size?: number;
  MediaStreams?: JellyfinMediaStream[];
}

interface JellyfinItem {
  Id: string;
  Name: string;
  OriginalTitle?: string;
  ProductionYear?: number;
  Overview?: string;
  CommunityRating?: number;
  ProviderIds?: Record<string, string>;
  ImageTags?: Record<string, string>;
  Path?: string;
  MediaSources?: JellyfinMediaSource[];
}

function baseUrl(cfg: AppConfig): string {
  return cfg.jellyfin.url.replace(/\/+$/, '');
}

function authHeaders(cfg: AppConfig): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json'
  };
  const token = cfg.jellyfin.apiKey.trim();
  if (token) {
    headers.Authorization = `MediaBrowser Token="${token}"`;
  }
  return headers;
}

function detectResolution(width?: number, height?: number, name?: string): { bucket: ResolutionBucket; label: string } {
  if (width && height) {
    if (width >= 3000 || height >= 1600) {
      return { bucket: '4K', label: `4K (${width}×${height})` };
    }
    if (width >= 1800 || height >= 780) {
      return { bucket: '1080p', label: `1080p (${width}×${height})` };
    }
    return { bucket: 'other', label: `${width}×${height}` };
  }
  const lower = (name ?? '').toLowerCase();
  if (lower.includes('4k') || lower.includes('2160')) return { bucket: '4K', label: '4K' };
  if (lower.includes('1080')) return { bucket: '1080p', label: '1080p' };
  return { bucket: 'other', label: 'SD / Unknown' };
}

function hasSubtitleStream(streams?: JellyfinMediaStream[]): boolean {
  if (!Array.isArray(streams)) return false;
  return streams.some((s) => s.Type === 'Subtitle');
}

function extractVersions(item: JellyfinItem): LibraryVersion[] {
  const sources = item.MediaSources ?? [];
  if (sources.length === 0) {
    const res = detectResolution(undefined, undefined, item.Name);
    return [
      {
        id: item.Id,
        name: item.Name,
        container: '',
        resolution: res.bucket,
        resolutionLabel: res.label,
        width: null,
        height: null,
        sizeBytes: null,
        path: item.Path ?? '',
        hasChineseSub: false
      }
    ];
  }
  return sources.map((src, idx) => {
    const video = (src.MediaStreams ?? []).find((s) => s.Type === 'Video');
    const res = detectResolution(video?.Width, video?.Height, src.Name);
    return {
      id: src.Id ?? `${item.Id}-${idx}`,
      name: src.Name ?? item.Name,
      container: src.Container ?? '',
      resolution: res.bucket,
      resolutionLabel: res.label,
      width: video?.Width ?? null,
      height: video?.Height ?? null,
      sizeBytes: typeof src.Size === 'number' ? src.Size : null,
      path: src.Path ?? item.Path ?? '',
      hasChineseSub: hasSubtitleStream(src.MediaStreams)
    };
  });
}

export async function checkJellyfinHealth(cfg: AppConfig): Promise<{
  ok: boolean;
  authenticated: boolean;
  message: string;
}> {
  const url = baseUrl(cfg);
  try {
    const healthRes = await fetch(`${url}/health`, { signal: AbortSignal.timeout(4000) });
    if (!healthRes.ok) {
      return { ok: false, authenticated: false, message: `Jellyfin error (HTTP ${healthRes.status})` };
    }
    const text = (await healthRes.text()).trim();
    if (text !== 'Healthy') {
      return { ok: false, authenticated: false, message: `Jellyfin status: ${text}` };
    }
    if (!cfg.jellyfin.apiKey.trim()) {
      return { ok: true, authenticated: false, message: 'Jellyfin online, API key not configured yet' };
    }
    const infoRes = await fetch(`${url}/System/Info`, {
      headers: authHeaders(cfg),
      signal: AbortSignal.timeout(4000)
    });
    if (!infoRes.ok) {
      return { ok: true, authenticated: false, message: `Jellyfin API key rejected (HTTP ${infoRes.status})` };
    }
    return { ok: true, authenticated: true, message: 'Jellyfin online & authenticated' };
  } catch (err) {
    return {
      ok: false,
      authenticated: false,
      message: `Cannot reach Jellyfin (${err instanceof Error ? err.message : 'offline'})`
    };
  }
}

async function getPrimaryUserId(cfg: AppConfig): Promise<string> {
  const res = await fetch(`${baseUrl(cfg)}/Users`, {
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) throw new Error(`Failed to list Jellyfin users (HTTP ${res.status})`);
  const users = (await res.json()) as JellyfinUser[];
  if (!users.length) throw new Error('No Jellyfin users found');
  return users[0].Id;
}

async function getLibraryParentId(cfg: AppConfig, userId: string): Promise<string | null> {
  const targetName = cfg.jellyfin.libraryName.trim().toLowerCase();
  if (!targetName) return null;
  const res = await fetch(`${baseUrl(cfg)}/Users/${userId}/Views`, {
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { Items?: Array<{ Id: string; Name: string }> };
  const match = (data.Items ?? []).find((v) => v.Name.trim().toLowerCase() === targetName);
  return match?.Id ?? null;
}

export async function listJellyfinMovies(cfg: AppConfig): Promise<{ movies: LibraryMovie[]; error?: string }> {
  if (!cfg.jellyfin.apiKey.trim()) {
    return { movies: [], error: 'Jellyfin API key not configured. Add it in Settings to sync your poster wall.' };
  }
  try {
    const userId = await getPrimaryUserId(cfg);
    const parentId = await getLibraryParentId(cfg, userId);
    const params = new URLSearchParams({
      Recursive: 'true',
      IncludeItemTypes: 'Movie',
      Fields: 'MediaSources,Path,Overview,ProviderIds,OriginalTitle',
      SortBy: 'DateCreated,SortName',
      SortOrder: 'Descending'
    });
    if (parentId) params.set('ParentId', parentId);

    const res = await fetch(`${baseUrl(cfg)}/Users/${userId}/Items?${params.toString()}`, {
      headers: authHeaders(cfg),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      return { movies: [], error: `Failed to read Jellyfin library (HTTP ${res.status})` };
    }
    const data = (await res.json()) as { Items?: JellyfinItem[] };
    const rootUrl = baseUrl(cfg);
    const grouped = new Map<string, LibraryMovie>();

    for (const item of data.Items ?? []) {
      const tmdbIdRaw = item.ProviderIds?.Tmdb ? Number(item.ProviderIds.Tmdb) : null;
      const tmdbId = tmdbIdRaw && Number.isInteger(tmdbIdRaw) ? tmdbIdRaw : null;
      const versions = extractVersions(item);
      const hasPoster = Boolean(item.ImageTags?.Primary);
      const posterUrl = hasPoster
        ? `/api/jellyfin/image/${encodeURIComponent(item.Id)}`
        : `/api/poster/fallback?title=${encodeURIComponent(item.Name)}&year=${encodeURIComponent(item.ProductionYear ? String(item.ProductionYear) : '')}&tone=steel`;

      const groupKey = tmdbId
        ? `tmdb:${tmdbId}`
        : `title:${item.Name.trim().toLowerCase()}:${item.ProductionYear ?? ''}`;

      const existing = grouped.get(groupKey);
      if (existing) {
        const seenPaths = new Set(existing.versions.map((v) => v.path.toLowerCase()));
        for (const v of versions) {
          if (!v.path || !seenPaths.has(v.path.toLowerCase())) {
            existing.versions.push(v);
          }
        }
      } else {
        grouped.set(groupKey, {
          jellyfinId: item.Id,
          tmdbId,
          title: item.Name,
          originalTitle: item.OriginalTitle || item.Name,
          year: item.ProductionYear ?? null,
          posterUrl,
          overview: item.Overview ?? '',
          rating: typeof item.CommunityRating === 'number' ? Number(item.CommunityRating.toFixed(1)) : null,
          jellyfinWebUrl: `${rootUrl}/web/#!/details?id=${encodeURIComponent(item.Id)}`,
          versions
        });
      }
    }

    return { movies: Array.from(grouped.values()) };
  } catch (err) {
    return {
      movies: [],
      error: `Unable to read Jellyfin library: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function triggerJellyfinScan(cfg: AppConfig): Promise<void> {
  if (!cfg.jellyfin.apiKey.trim()) {
    throw new Error('Jellyfin API key not configured; cannot trigger library scan.');
  }
  const res = await fetch(`${baseUrl(cfg)}/Library/Refresh`, {
    method: 'POST',
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    throw new Error(`Failed to trigger Jellyfin scan (HTTP ${res.status})`);
  }
}

export async function findMovieInJellyfin(
  cfg: AppConfig,
  query: { title: string; originalTitle: string; year: number | null; targetFilePath: string | null }
): Promise<LibraryMovie | null> {
  const { movies } = await listJellyfinMovies(cfg);
  const targetNorm = query.targetFilePath?.toLowerCase() ?? '';
  const targetBase = targetNorm ? targetNorm.split(/[\\/]/).pop() ?? '' : '';

  if (targetBase) {
    for (const m of movies) {
      if (m.versions.some((v) => v.path.toLowerCase().endsWith(targetBase))) {
        return m;
      }
    }
  }

  const needles = [query.title, query.originalTitle]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  for (const m of movies) {
    const names = [m.title.toLowerCase(), m.originalTitle.toLowerCase()];
    const nameMatch = needles.some((n) => names.some((mn) => mn === n || mn.includes(n) || n.includes(mn)));
    const yearMatch = !query.year || !m.year || m.year === query.year;
    if (nameMatch && yearMatch && !targetBase) {
      return m;
    }
  }

  return null;
}

export async function fetchJellyfinPoster(cfg: AppConfig, itemId: string): Promise<{ contentType: string; buffer: Buffer } | null> {
  try {
    const res = await fetch(`${baseUrl(cfg)}/Items/${encodeURIComponent(itemId)}/Images/Primary?maxWidth=480&quality=88`, {
      headers: authHeaders(cfg),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    return {
      contentType: res.headers.get('content-type') || 'image/jpeg',
      buffer: Buffer.from(arrayBuf)
    };
  } catch {
    return null;
  }
}
