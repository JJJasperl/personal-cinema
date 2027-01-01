import type { AppConfig, MovieSummary } from '../types.js';

const DEMO_CATALOG: MovieSummary[] = [
  {
    tmdbId: 1084242,
    title: 'Zootopia 2',
    originalTitle: 'Zootopia 2',
    year: 2025,
    posterUrl: '/api/poster/fallback?title=Zootopia%202&year=2025&tone=amber',
    backdropUrl: null,
    overview: 'Detectives Judy Hopps and Nick Wilde investigate a mysterious reptile arriving in Zootopia and turning the metropolis upside down.',
    rating: 7.9,
    source: 'demo'
  },
  {
    tmdbId: 269149,
    title: 'Zootopia',
    originalTitle: 'Zootopia',
    year: 2016,
    posterUrl: '/api/poster/fallback?title=Zootopia&year=2016&tone=teal',
    backdropUrl: null,
    overview: 'Rookie bunny cop Judy Hopps teams up with cynical con-artist fox Nick Wilde to uncover a conspiracy across Zootopia.',
    rating: 8.0,
    source: 'demo'
  },
  {
    tmdbId: 133701,
    title: 'Tears of Steel',
    originalTitle: 'Tears of Steel',
    year: 2012,
    posterUrl: '/api/poster/fallback?title=Tears%20of%20Steel&year=2012&tone=steel',
    backdropUrl: null,
    overview: 'Blender Foundation 4K open sci-fi short (CC BY) set in futuristic Amsterdam. Includes built-in 4K and 1080p downloadable versions.',
    rating: 6.4,
    source: 'demo'
  },
  {
    tmdbId: 45745,
    title: 'Sintel',
    originalTitle: 'Sintel',
    year: 2010,
    posterUrl: '/api/poster/fallback?title=Sintel&year=2010&tone=crimson',
    backdropUrl: null,
    overview: 'Blender Foundation open fantasy short (CC BY) following a young woman searching for a lost baby dragon.',
    rating: 7.4,
    source: 'demo'
  },
  {
    tmdbId: 10378,
    title: 'Big Buck Bunny',
    originalTitle: 'Big Buck Bunny',
    year: 2008,
    posterUrl: '/api/poster/fallback?title=Big%20Buck%20Bunny&year=2008&tone=teal',
    backdropUrl: null,
    overview: 'Blender Foundation open 3D animated comedy short (CC BY), great for testing 1080p/4K playback.',
    rating: 6.5,
    source: 'demo'
  }
];

interface TmdbSearchResult {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  vote_average?: number;
}

function parseYear(releaseDate?: string): number | null {
  if (!releaseDate || releaseDate.length < 4) return null;
  const year = Number(releaseDate.slice(0, 4));
  return Number.isInteger(year) ? year : null;
}

function buildFallbackPoster(title: string, year: number | null): string {
  const params = new URLSearchParams({ title, year: year ? String(year) : '' });
  return `/api/poster/fallback?${params.toString()}`;
}

function buildTmdbRequest(apiKey: string, urlPath: string, params: Record<string, string>): { url: string; headers: Record<string, string> } {
  const qs = new URLSearchParams(params);
  const headers: Record<string, string> = { Accept: 'application/json' };
  const trimmed = apiKey.trim();
  if (trimmed.length > 60 && trimmed.includes('.')) {
    headers.Authorization = `Bearer ${trimmed}`;
  } else {
    qs.set('api_key', trimmed);
  }
  return {
    url: `https://api.themoviedb.org/3${urlPath}?${qs.toString()}`,
    headers
  };
}

export async function searchMovies(query: string, cfg: AppConfig): Promise<{ results: MovieSummary[]; mode: 'tmdb' | 'demo'; notice?: string }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: DEMO_CATALOG.slice(0, 4), mode: cfg.tmdb.apiKey ? 'tmdb' : 'demo' };
  }

  if (cfg.tmdb.apiKey.trim()) {
    try {
      const req = buildTmdbRequest(cfg.tmdb.apiKey, '/search/movie', {
        query: trimmed,
        language: cfg.tmdb.language || 'en-US',
        include_adult: 'false'
      });
      const res = await fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        throw new Error(`TMDB HTTP ${res.status}`);
      }
      const json = (await res.json()) as { results?: TmdbSearchResult[] };
      const mapped: MovieSummary[] = (json.results ?? []).slice(0, 16).map((item) => {
        const year = parseYear(item.release_date);
        const title = item.title || item.original_title || 'Untitled Movie';
        return {
          tmdbId: item.id,
          title,
          originalTitle: item.original_title || title,
          year,
          posterUrl: item.poster_path
            ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
            : buildFallbackPoster(title, year),
          backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : null,
          overview: item.overview || 'No overview available.',
          rating: typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null,
          source: 'tmdb'
        };
      });
      return { results: mapped, mode: 'tmdb' };
    } catch (err) {
      const fallback = searchDemoCatalog(trimmed);
      return {
        results: fallback,
        mode: 'demo',
        notice: `TMDB request failed (${err instanceof Error ? err.message : 'network error'}). Showing built-in demo catalog.`
      };
    }
  }

  return {
    results: searchDemoCatalog(trimmed),
    mode: 'demo',
    notice: 'No TMDB API key configured — using the built-in demo catalog. Add a free TMDB key in Settings for full movie search and official posters.'
  };
}

export async function testTmdbConnection(cfg: AppConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.tmdb.apiKey.trim()) {
    return { ok: false, message: 'No TMDB API key entered yet.' };
  }
  try {
    const req = buildTmdbRequest(cfg.tmdb.apiKey, '/configuration', {});
    const res = await fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      return { ok: false, message: `TMDB authentication failed (HTTP ${res.status}). Check your API key or v4 Read Access Token.` };
    }
    return { ok: true, message: 'TMDB API connected — full catalog search and official posters unlocked.' };
  } catch (err) {
    return { ok: false, message: `Unable to reach TMDB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function fetchTmdbMovieDetail(tmdbId: number, cfg: AppConfig): Promise<MovieSummary | null> {
  if (!cfg.tmdb.apiKey.trim()) return null;
  try {
    const req = buildTmdbRequest(cfg.tmdb.apiKey, `/movie/${tmdbId}`, {
      language: cfg.tmdb.language || 'en-US'
    });
    const res = await fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const item = (await res.json()) as TmdbSearchResult;
    const year = parseYear(item.release_date);
    const title = item.title || item.original_title || 'Untitled Movie';
    return {
      tmdbId: item.id,
      title,
      originalTitle: item.original_title || title,
      year,
      posterUrl: item.poster_path
        ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
        : buildFallbackPoster(title, year),
      backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : null,
      overview: item.overview || 'No overview available.',
      rating: typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null,
      source: 'tmdb'
    };
  } catch {
    return null;
  }
}

export function searchDemoCatalog(query: string): MovieSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return DEMO_CATALOG;
  const matched = DEMO_CATALOG.filter(
    (m) =>
      m.title.toLowerCase().includes(q) ||
      m.originalTitle.toLowerCase().includes(q) ||
      (m.year && String(m.year).includes(q))
  );
  if (matched.length > 0) return matched;
  return [
    {
      tmdbId: null,
      title: query.trim(),
      originalTitle: query.trim(),
      year: null,
      posterUrl: buildFallbackPoster(query.trim(), null),
      backdropUrl: null,
      overview: 'No TMDB API key configured. You can still add this title to your wishlist or import a local file / authorized URL directly.',
      rating: null,
      source: 'demo'
    }
  ];
}

export function renderFallbackPosterSvg(title: string, year: string, tone = 'amber'): string {
  const palettes: Record<string, { bg1: string; bg2: string; accent: string }> = {
    amber: { bg1: '#1E1A14', bg2: '#0D0E12', accent: '#E5A93C' },
    teal: { bg1: '#122026', bg2: '#0D0E12', accent: '#4CC38A' },
    crimson: { bg1: '#261419', bg2: '#0D0E12', accent: '#E06C75' },
    steel: { bg1: '#18202C', bg2: '#0D0E12', accent: '#7AA2F7' }
  };
  const palette = palettes[tone] ?? palettes.amber;
  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeTitle = escapeXml(title.slice(0, 22) || 'Personal Cinema');
  const safeYear = escapeXml(year.slice(0, 8));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="600" fill="url(#g)"/>
  <rect x="24" y="24" width="352" height="552" fill="none" stroke="${palette.accent}" stroke-opacity="0.28" stroke-width="1.5"/>
  <circle cx="200" cy="220" r="76" fill="none" stroke="${palette.accent}" stroke-opacity="0.35" stroke-width="2"/>
  <polygon points="186,192 232,220 186,248" fill="${palette.accent}" fill-opacity="0.8"/>
  <text x="200" y="370" text-anchor="middle" fill="#F2EFE9" font-family="'Inter','Segoe UI',sans-serif" font-size="28" font-weight="700">${safeTitle}</text>
  <text x="200" y="410" text-anchor="middle" fill="${palette.accent}" font-family="'Inter','Segoe UI',sans-serif" font-size="18" letter-spacing="3">${safeYear || 'PERSONAL CINEMA'}</text>
</svg>`;
}
