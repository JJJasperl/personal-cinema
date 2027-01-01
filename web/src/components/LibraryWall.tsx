import { ExternalLink, Layers, PlusCircle, RefreshCw } from 'lucide-react';
import type { LibraryMovie, MovieSummary } from '../types';

interface LibraryWallProps {
  movies: LibraryMovie[];
  loading: boolean;
  error?: string;
  scanning: boolean;
  onScan: () => void;
  onAddVersion: (movie: MovieSummary) => void;
}

export function LibraryWall({ movies, loading, error, scanning, onScan, onAddVersion }: LibraryWallProps) {
  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">In Library</h2>
          <span className="section-meta tabular">
            Synced from Jellyfin · {movies.length} {movies.length === 1 ? 'title' : 'titles'} ready for TV Direct Play
          </span>
        </div>
        <button type="button" className="ghost-btn" onClick={onScan} disabled={scanning}>
          <RefreshCw size={14} />
          {scanning ? 'Scanning…' : 'Scan Library'}
        </button>
      </div>

      {error && <div className="notice-bar warn">{error}</div>}

      {loading ? (
        <div className="empty-state">Loading library from Jellyfin…</div>
      ) : movies.length === 0 ? (
        <div className="empty-state">
          <strong>No movies found in Jellyfin yet</strong>
          <p>Search for a title above to ingest a release, or configure your Jellyfin URL and API key in Settings.</p>
        </div>
      ) : (
        <div className="poster-grid">
          {movies.map((movie) => {
            const has4k = movie.versions.some((v) => v.resolution === '4K');
            const has1080 = movie.versions.some((v) => v.resolution === '1080p');
            const multiCount = movie.versions.length;
            const summary: MovieSummary = {
              tmdbId: movie.tmdbId,
              title: movie.title,
              originalTitle: movie.originalTitle,
              year: movie.year,
              posterUrl: movie.posterUrl,
              backdropUrl: null,
              overview: movie.overview,
              rating: movie.rating,
              source: 'demo'
            };

            return (
              <article key={movie.jellyfinId} className="poster-card">
                <div className="poster-frame" onClick={() => onAddVersion(summary)}>
                  <img src={movie.posterUrl} alt={movie.title} loading="lazy" />
                  <div className="poster-badges">
                    <span className={`badge ${has4k ? 'badge-4k' : has1080 ? 'badge-1080' : 'badge-dark'}`}>
                      {has4k ? '4K' : has1080 ? '1080p' : 'Indexed'}
                    </span>
                    {multiCount > 1 && (
                      <span className="badge badge-dark tabular">
                        <Layers size={11} />
                        {multiCount} versions
                      </span>
                    )}
                  </div>
                  <div className="poster-overlay" onClick={(e) => e.stopPropagation()}>
                    <a
                      className="poster-action accent"
                      href={movie.jellyfinWebUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink size={12} />
                      Jellyfin
                    </a>
                    <button
                      type="button"
                      className="poster-action"
                      onClick={() => onAddVersion(summary)}
                      title="Add another quality version (e.g. 4K or 1080p)"
                    >
                      <PlusCircle size={12} />
                      Add Version
                    </button>
                  </div>
                </div>
                <div className="poster-info">
                  <div className="poster-title" title={movie.title}>
                    {movie.title}
                  </div>
                  <div className="poster-sub tabular">
                    <span>{movie.year ?? 'Unknown year'}</span>
                    <span>{movie.versions.some((v) => v.hasChineseSub) ? 'Subtitled' : 'Ready'}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
