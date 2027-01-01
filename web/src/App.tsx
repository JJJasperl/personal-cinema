import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { InboxPanel } from './components/InboxPanel';
import { JobsPanel } from './components/JobsPanel';
import { LibraryWall } from './components/LibraryWall';
import { MovieDetailModal } from './components/MovieDetailModal';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { TopBar, type NavTab } from './components/TopBar';
import { WishlistGrid } from './components/WishlistGrid';
import type { InboxEntry, IngestJob, LibraryMovie, MovieSummary, SystemHealth, WishlistItem } from './types';

const ACTIVE_STAGES = new Set(['queued', 'downloading', 'copying_to_drive', 'verifying_sync', 'scanning_jellyfin']);

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MovieSummary[]>([]);
  const [searchMode, setSearchMode] = useState<'tmdb' | 'demo'>('demo');
  const [searchNotice, setSearchNotice] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [libraryMovies, setLibraryMovies] = useState<LibraryMovie[]>([]);
  const [libraryError, setLibraryError] = useState<string | undefined>();
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [scanning, setScanning] = useState(false);

  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [refreshingPosters, setRefreshingPosters] = useState(false);
  const [inboxState, setInboxState] = useState<{
    dir: string;
    enabled: boolean;
    autoIngest: boolean;
    entries: InboxEntry[];
  }>({ dir: './Inbox', enabled: true, autoIngest: true, entries: [] });
  const [scanningInbox, setScanningInbox] = useState(false);
  const [jobs, setJobs] = useState<IngestJob[]>([]);
  const [selectedMovie, setSelectedMovie] = useState<MovieSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshCore = useCallback(async () => {
    const [h, lib, wl, jb, ib] = await Promise.allSettled([
      api.getHealth(),
      api.getLibrary(),
      api.getWishlist(),
      api.getJobs(),
      api.getInbox()
    ]);
    if (h.status === 'fulfilled') setHealth(h.value);
    if (lib.status === 'fulfilled') {
      setLibraryMovies(lib.value.movies);
      setLibraryError(lib.value.error);
    }
    if (wl.status === 'fulfilled') setWishlist(wl.value.items);
    if (jb.status === 'fulfilled') setJobs(jb.value.jobs);
    if (ib.status === 'fulfilled') setInboxState(ib.value);
    setLoadingLibrary(false);
  }, []);

  useEffect(() => {
    void refreshCore();
  }, [refreshCore]);

  const activeJobCount = useMemo(
    () => jobs.filter((j) => ACTIVE_STAGES.has(j.stage)).length,
    [jobs]
  );

  useEffect(() => {
    if (activeJobCount === 0) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.getJobs();
        setJobs(res.jobs);
        const stillRunning = res.jobs.some((j) => ACTIVE_STAGES.has(j.stage));
        if (!stillRunning) {
          void refreshCore();
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [activeJobCount, refreshCore]);

  async function handleSearch(q: string) {
    setSubmittedQuery(q.trim());
    setActiveTab('search');
    setSearching(true);
    try {
      const res = await api.searchMovies(q);
      setSearchResults(res.results);
      setSearchMode(res.mode);
      setSearchNotice(res.notice);
    } catch (err) {
      setSearchNotice(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function handleAddWishlist(movie: MovieSummary) {
    try {
      await api.addWishlist({
        tmdbId: movie.tmdbId,
        title: movie.title,
        originalTitle: movie.originalTitle,
        year: movie.year,
        posterUrl: movie.posterUrl,
        overview: movie.overview
      });
      const wl = await api.getWishlist();
      setWishlist(wl.items);
      showToast(`Added "${movie.title}" to wishlist`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add to wishlist');
    }
  }

  async function handleRemoveWishlist(id: number) {
    try {
      await api.removeWishlist(id);
      setWishlist((prev) => prev.filter((item) => item.id !== id));
      showToast('Removed from wishlist');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove item');
    }
  }

  async function handleScanLibrary() {
    setScanning(true);
    try {
      await api.scanLibrary();
      showToast('Jellyfin library scan requested');
      setTimeout(() => void refreshCore(), 2500);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  }

  async function handleRetryJob(id: string) {
    try {
      await api.retryJob(id);
      const res = await api.getJobs();
      setJobs(res.jobs);
      showToast('Re-queued ingest job');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Retry failed');
    }
  }

  async function handleRefreshPosters() {
    setRefreshingPosters(true);
    try {
      const res = await api.refreshWishlistPosters();
      setWishlist(res.items);
      showToast(`Refreshed ${res.updatedCount} wishlist poster(s) from TMDB`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to refresh posters');
    } finally {
      setRefreshingPosters(false);
    }
  }

  async function handleScanInbox() {
    setScanningInbox(true);
    try {
      const res = await api.scanInbox(true);
      setInboxState({ dir: res.dir, enabled: res.enabled, autoIngest: res.autoIngest, entries: res.entries });
      if (res.autoTriggered > 0) {
        showToast(`Scan complete — auto-queued ${res.autoTriggered} ingest job(s)`);
        void refreshCore();
      } else {
        showToast(`Scan complete — found ${res.entries.length} video file(s)`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Inbox scan failed');
    } finally {
      setScanningInbox(false);
    }
  }

  async function handleOpenInboxFolder() {
    try {
      const res = await api.openInboxFolder();
      showToast(res.message || `Opened Inbox folder: ${res.dir}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open folder');
    }
  }

  const matchedLibraryForSelected = useMemo(() => {
    if (!selectedMovie) return null;
    return (
      libraryMovies.find(
        (m) =>
          (selectedMovie.tmdbId && m.tmdbId === selectedMovie.tmdbId) ||
          m.title.toLowerCase() === selectedMovie.title.toLowerCase() ||
          m.originalTitle.toLowerCase() === selectedMovie.originalTitle.toLowerCase()
      ) ?? null
    );
  }, [selectedMovie, libraryMovies]);

  const selectedInWishlist = useMemo(() => {
    if (!selectedMovie) return false;
    return wishlist.some(
      (w) =>
        (selectedMovie.tmdbId && w.tmdbId === selectedMovie.tmdbId) ||
        (w.title.toLowerCase() === selectedMovie.title.toLowerCase() && w.year === selectedMovie.year)
    );
  }, [selectedMovie, wishlist]);

  return (
    <>
      <TopBar
        activeTab={activeTab}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        onSearchSubmit={handleSearch}
        onSelectTab={setActiveTab}
        activeJobCount={activeJobCount}
        inboxPendingCount={
          inboxState.entries.filter((e) => e.status === 'ready' || e.status === 'needs_subtitle').length
        }
        health={health}
      />

      <main className="main-shell">
        {activeTab === 'home' && (
          <>
            <LibraryWall
              movies={libraryMovies}
              loading={loadingLibrary}
              error={libraryError}
              scanning={scanning}
              onScan={handleScanLibrary}
              onAddVersion={(movie) => setSelectedMovie(movie)}
            />
            <WishlistGrid
              items={wishlist}
              libraryMovies={libraryMovies}
              tmdbConfigured={health?.tmdb.configured}
              refreshingPosters={refreshingPosters}
              onRefreshPosters={handleRefreshPosters}
              onInspect={(movie) => setSelectedMovie(movie)}
              onRemove={handleRemoveWishlist}
              compact
            />
          </>
        )}

        {activeTab === 'wishlist' && (
          <WishlistGrid
            items={wishlist}
            libraryMovies={libraryMovies}
            tmdbConfigured={health?.tmdb.configured}
            refreshingPosters={refreshingPosters}
            onRefreshPosters={handleRefreshPosters}
            onInspect={(movie) => setSelectedMovie(movie)}
            onRemove={handleRemoveWishlist}
          />
        )}

        {activeTab === 'inbox' && (
          <InboxPanel
            dir={inboxState.dir}
            enabled={inboxState.enabled}
            autoIngest={inboxState.autoIngest}
            entries={inboxState.entries}
            scanning={scanningInbox}
            onScan={handleScanInbox}
            onOpenFolder={handleOpenInboxFolder}
            onIngestStarted={(msg) => {
              showToast(msg);
              setActiveTab('jobs');
              void refreshCore();
            }}
          />
        )}

        {activeTab === 'search' && (
          <SearchView
            query={submittedQuery}
            results={searchResults}
            mode={searchMode}
            notice={searchNotice}
            loading={searching}
            wishlist={wishlist}
            onSelectMovie={(movie) => setSelectedMovie(movie)}
            onAddWishlist={handleAddWishlist}
          />
        )}

        {activeTab === 'jobs' && <JobsPanel jobs={jobs} onRetry={handleRetryJob} />}

        {activeTab === 'settings' && (
          <SettingsView
            health={health}
            onSaved={() => {
              void refreshCore();
              showToast('Local settings saved');
            }}
          />
        )}
      </main>

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          existingLibraryMovie={matchedLibraryForSelected}
          inWishlist={selectedInWishlist}
          onClose={() => setSelectedMovie(null)}
          onAddWishlist={handleAddWishlist}
          onIngestStarted={(msg) => {
            showToast(msg);
            setActiveTab('jobs');
            void refreshCore();
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
