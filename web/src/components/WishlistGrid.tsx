import { RefreshCw, Search, Trash2 } from 'lucide-react';
import type { LibraryMovie, MovieSummary, WishlistItem } from '../types';

interface WishlistGridProps {
  items: WishlistItem[];
  libraryMovies: LibraryMovie[];
  tmdbConfigured?: boolean;
  refreshingPosters?: boolean;
  onRefreshPosters?: () => void;
  onInspect: (movie: MovieSummary) => void;
  onRemove: (id: number) => void;
  compact?: boolean;
}

function isInLibrary(item: WishlistItem, libraryMovies: LibraryMovie[]): boolean {
  return libraryMovies.some((m) => {
    if (item.tmdbId && m.tmdbId && item.tmdbId === m.tmdbId) return true;
    const names = [m.title.toLowerCase(), m.originalTitle.toLowerCase()];
    return names.includes(item.title.toLowerCase()) || names.includes(item.originalTitle.toLowerCase());
  });
}

export function WishlistGrid({
  items,
  libraryMovies,
  tmdbConfigured,
  refreshingPosters,
  onRefreshPosters,
  onInspect,
  onRemove,
  compact
}: WishlistGridProps) {
  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">Wishlist</h2>
          <span className="section-meta tabular">
            {items.length} {items.length === 1 ? 'title' : 'titles'} · Persisted locally in SQLite
          </span>
        </div>
        {tmdbConfigured && onRefreshPosters && items.length > 0 && (
          <button type="button" className="ghost-btn" onClick={onRefreshPosters} disabled={refreshingPosters}>
            <RefreshCw size={14} />
            {refreshingPosters ? 'Refreshing Posters…' : 'Refresh TMDB Posters'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="empty-state">
          <strong>Your wishlist is empty</strong>
          <p>Search for any movie above to bookmark it here or import a version into your library.</p>
        </div>
      ) : (
        <div className="poster-grid">
          {items.map((item) => {
            const matchedLibrary = isInLibrary(item, libraryMovies);
            const effectiveStatus = matchedLibrary ? 'in_library' : item.status;
            const summary: MovieSummary = {
              tmdbId: item.tmdbId,
              title: item.title,
              originalTitle: item.originalTitle,
              year: item.year,
              posterUrl: item.posterUrl,
              backdropUrl: null,
              overview: item.overview,
              rating: null,
              source: 'demo'
            };

            return (
              <article key={item.id} className="poster-card">
                <div className="poster-frame" onClick={() => onInspect(summary)}>
                  <img src={item.posterUrl} alt={item.title} loading="lazy" />
                  <div className="poster-badges">
                    <span
                      className={`badge ${
                        effectiveStatus === 'in_library'
                          ? 'badge-live'
                          : effectiveStatus === 'ingesting'
                            ? 'badge-4k'
                            : 'badge-dark'
                      }`}
                    >
                      {effectiveStatus === 'in_library'
                        ? 'In Library'
                        : effectiveStatus === 'ingesting'
                          ? 'Ingesting'
                          : 'Wanted'}
                    </span>
                  </div>
                  <div className="poster-overlay" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="poster-action accent"
                      onClick={() => onInspect(summary)}
                    >
                      <Search size={12} />
                      Versions / Import
                    </button>
                    <button
                      type="button"
                      className="poster-action"
                      onClick={() => onRemove(item.id)}
                      title="Remove from wishlist"
                      style={{ flex: '0 0 auto' }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <div className="poster-info">
                  <div className="poster-title" title={item.title}>
                    {item.title}
                  </div>
                  <div className="poster-sub tabular">
                    <span>{item.year ?? 'Year TBD'}</span>
                    {!compact && item.notes && (
                      <span title={item.notes} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.notes}
                      </span>
                    )}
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
