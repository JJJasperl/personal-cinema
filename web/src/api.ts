import type {
  AppConfig,
  CandidateVersion,
  InboxEntry,
  IngestJob,
  LibraryMovie,
  MovieSummary,
  ResolutionBucket,
  SourcesFileConfig,
  SystemHealth,
  WishlistItem
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (HTTP ${res.status})`);
  }
  return data as T;
}

export const api = {
  getHealth: () => request<SystemHealth>('/api/health'),
  getLibrary: () => request<{ movies: LibraryMovie[]; error?: string }>('/api/library'),
  scanLibrary: () => request<{ ok: boolean; message: string }>('/api/library/scan', { method: 'POST' }),
  searchMovies: (q: string) =>
    request<{ results: MovieSummary[]; mode: 'tmdb' | 'demo'; notice?: string }>(
      `/api/search?q=${encodeURIComponent(q)}`
    ),
  searchSources: (movie: { title: string; originalTitle?: string; year?: number | null; tmdbId?: number | null }) => {
    const qs = new URLSearchParams({
      title: movie.title,
      originalTitle: movie.originalTitle || movie.title,
      year: movie.year ? String(movie.year) : '',
      tmdbId: movie.tmdbId ? String(movie.tmdbId) : ''
    });
    return request<{ versions: CandidateVersion[]; warnings: string[] }>(`/api/sources/search?${qs.toString()}`);
  },
  getWishlist: () => request<{ items: WishlistItem[] }>('/api/wishlist'),
  addWishlist: (item: {
    tmdbId: number | null;
    title: string;
    originalTitle: string;
    year: number | null;
    posterUrl: string;
    overview: string;
    notes?: string;
  }) => request<{ item: WishlistItem }>('/api/wishlist', { method: 'POST', body: JSON.stringify(item) }),
  removeWishlist: (id: number) => request<{ ok: boolean }>(`/api/wishlist/${id}`, { method: 'DELETE' }),
  refreshWishlistPosters: () =>
    request<{ updatedCount: number; items: WishlistItem[] }>('/api/wishlist/refresh-posters', { method: 'POST' }),
  testTmdb: (apiKey?: string) =>
    request<{ ok: boolean; message: string }>('/api/tmdb/test', {
      method: 'POST',
      body: JSON.stringify(apiKey !== undefined ? { apiKey } : {})
    }),
  getInbox: () =>
    request<{ enabled: boolean; autoIngest: boolean; dir: string; entries: InboxEntry[] }>('/api/inbox'),
  scanInbox: (triggerAuto = true) =>
    request<{ enabled: boolean; autoIngest: boolean; dir: string; entries: InboxEntry[]; autoTriggered: number }>(
      '/api/inbox/scan',
      { method: 'POST', body: JSON.stringify({ triggerAuto }) }
    ),
  openInboxFolder: () => request<{ ok: boolean; dir: string; message?: string }>('/api/inbox/open', { method: 'POST' }),
  getJobs: () => request<{ jobs: IngestJob[] }>('/api/jobs'),
  createJob: (payload: {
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
  }) => request<{ job: IngestJob }>('/api/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  retryJob: (id: string) => request<{ job: IngestJob }>(`/api/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  pickLocalFile: (kind: 'video' | 'subtitle') =>
    request<{ path: string | null }>('/api/system/pick-file', {
      method: 'POST',
      body: JSON.stringify({ kind })
    }),
  uploadSubtitle: async (file: File): Promise<{ path: string; originalName: string }> => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/upload/subtitle', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Subtitle upload failed');
    return data as { path: string; originalName: string };
  },
  getSettings: () => request<{ config: AppConfig; sources: SourcesFileConfig }>('/api/settings'),
  saveSettings: (payload: { config: AppConfig; sources: SourcesFileConfig }) =>
    request<{ config: AppConfig; sources: SourcesFileConfig }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    })
};
