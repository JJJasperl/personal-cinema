import { Heart, Search, Star } from 'lucide-react';
import type { MovieSummary, WishlistItem } from '../types';

interface SearchViewProps {
  query: string;
  results: MovieSummary[];
  mode: 'tmdb' | 'demo';
  notice?: string;
  loading: boolean;
  wishlist: WishlistItem[];
  onSelectMovie: (movie: MovieSummary) => void;
  onAddWishlist: (movie: MovieSummary) => void;
}

export function SearchView({
  query,
  results,
  mode,
  notice,
  loading,
  wishlist,
  onSelectMovie,
  onAddWishlist
}: SearchViewProps) {
  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">Search Results: {query || 'Featured'}</h2>
          <span className="section-meta tabular">
            Step 1: Confirm the movie by poster and year, then inspect candidate releases or import a local file (Source: {mode === 'tmdb' ? 'TMDB' : 'Demo Catalog'})
          </span>
        </div>
      </div>

      {notice && <div className="notice-bar warn">{notice}</div>}

      {loading ? (
        <div className="empty-state">Searching movie metadata…</div>
      ) : results.length === 0 ? (
        <div className="empty-state">
          <strong>No matching titles found</strong>
          <p>Try another query, or add a free TMDB API key in Settings to unlock full movie search.</p>
        </div>
      ) : (
        <div className="poster-grid">
          {results.map((movie, index) => {
            const saved = wishlist.some(
              (w) =>
                (movie.tmdbId && w.tmdbId === movie.tmdbId) ||
                (w.title.toLowerCase() === movie.title.toLowerCase() && w.year === movie.year)
            );
            return (
              <article key={`${movie.tmdbId ?? movie.title}-${index}`} className="poster-card">
                <div className="poster-frame" onClick={() => onSelectMovie(movie)}>
                  <img src={movie.posterUrl} alt={movie.title} loading="lazy" />
                  <div className="poster-badges">
                    <span className="badge badge-dark tabular">{movie.year ?? 'TBD'}</span>
                    {movie.rating !== null && (
                      <span className="badge badge-dark tabular">
                        <Star size={11} />
                        {movie.rating}
                      </span>
                    )}
                  </div>
                  <div className="poster-overlay" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="poster-action accent"
                      onClick={() => onSelectMovie(movie)}
                    >
                      <Search size={12} />
                      Versions / Import
                    </button>
                    <button
                      type="button"
                      className="poster-action"
                      onClick={() => onAddWishlist(movie)}
                      disabled={saved}
                      style={{ flex: '0 0 auto' }}
                      title={saved ? 'Already in wishlist' : 'Add to wishlist'}
                    >
                      <Heart size={12} />
                    </button>
                  </div>
                </div>
                <div className="poster-info">
                  <div className="poster-title" title={movie.title}>
                    {movie.title}
                  </div>
                  <div className="poster-sub">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {movie.originalTitle}
                    </span>
                    <span className="tabular">{movie.year ?? ''}</span>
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
