import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveUpload,
  Heart,
  Link2,
  Magnet,
  X
} from 'lucide-react';
import { api } from '../api';
import type { CandidateVersion, LibraryMovie, MovieSummary, ResolutionBucket } from '../types';

interface MovieDetailModalProps {
  movie: MovieSummary;
  existingLibraryMovie: LibraryMovie | null;
  inWishlist: boolean;
  onClose: () => void;
  onAddWishlist: (movie: MovieSummary) => void;
  onIngestStarted: (message: string) => void;
}

export function MovieDetailModal({
  movie,
  existingLibraryMovie,
  inWishlist,
  onClose,
  onAddWishlist,
  onIngestStarted
}: MovieDetailModalProps) {
  const [activePane, setActivePane] = useState<'versions' | 'manual'>('versions');
  const [filter, setFilter] = useState<'all' | '4K' | '1080p'>('all');
  const [versions, setVersions] = useState<CandidateVersion[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [manualMode, setManualMode] = useState<'local' | 'http' | 'magnet'>('local');
  const [sourceUrl, setSourceUrl] = useState('');
  const [subtitleSource, setSubtitleSource] = useState('');
  const [resolution, setResolution] = useState<ResolutionBucket>('4K');
  const [versionLabel, setVersionLabel] = useState('4K');
  const [hasChineseSub, setHasChineseSub] = useState(true);
  const [manualBusy, setManualBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingVersions(true);
    setErrorMsg(null);
    api
      .searchSources({
        title: movie.title,
        originalTitle: movie.originalTitle,
        year: movie.year,
        tmdbId: movie.tmdbId
      })
      .then((res) => {
        if (cancelled) return;
        setVersions(res.versions);
        setWarnings(res.warnings);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [movie.title, movie.originalTitle, movie.year, movie.tmdbId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filteredVersions = useMemo(() => {
    if (filter === 'all') return versions;
    return versions.filter((v) => v.resolution === filter);
  }, [versions, filter]);

  const count4k = versions.filter((v) => v.resolution === '4K').length;
  const count1080 = versions.filter((v) => v.resolution === '1080p').length;

  async function handleOneClickIngest(v: CandidateVersion) {
    setErrorMsg(null);
    if (!v.hasChineseSub) {
      setErrorMsg('This release does not list required subtitles and cannot be one-click ingested.');
      return;
    }
    if (v.ingestType === 'demo-only' || !v.downloadUrl) {
      setActivePane('manual');
      setErrorMsg('This is a format preview item. Configure an authorized source provider in Settings or use Local / Direct Import below.');
      return;
    }
    setSubmittingId(v.id);
    try {
      const sourceType =
        v.ingestType === 'magnet' || v.ingestType === 'torrent'
          ? 'magnet'
          : v.ingestType === 'local'
            ? 'local'
            : 'http';
      await api.createJob({
        movieTitle: movie.title,
        originalTitle: movie.originalTitle,
        year: movie.year,
        tmdbId: movie.tmdbId,
        posterUrl: movie.posterUrl,
        versionLabel: v.hdr ? `${v.resolution} ${v.hdr.split('/')[0].trim()}` : v.resolution,
        resolution: v.resolution,
        sourceType,
        sourceUrl: v.downloadUrl,
        subtitleSource: v.subtitleUrl,
        hasChineseSub: v.hasChineseSub,
        fileExt: v.fileExt
      });
      onIngestStarted(`Started ingesting "${movie.title}" (${v.resolution})`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingId(null);
    }
  }

  async function handlePickLocal(kind: 'video' | 'subtitle') {
    setErrorMsg(null);
    try {
      const res = await api.pickLocalFile(kind);
      if (res.path) {
        if (kind === 'video') {
          setSourceUrl(res.path);
          if (/2160|4k/i.test(res.path)) {
            setResolution('4K');
            setVersionLabel('4K');
          } else if (/1080/i.test(res.path)) {
            setResolution('1080p');
            setVersionLabel('1080p');
          }
        } else {
          setSubtitleSource(res.path);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSubtitleFileDrop(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const uploaded = await api.uploadSubtitle(file);
      setSubtitleSource(uploaded.path);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!hasChineseSub) {
      setErrorMsg('Subtitles must be present (embedded, burned-in, or external .srt) before ingesting.');
      return;
    }
    if (!sourceUrl.trim()) {
      setErrorMsg(manualMode === 'local' ? 'Select or enter a local movie file path.' : 'Enter a valid download URL.');
      return;
    }
    setManualBusy(true);
    try {
      await api.createJob({
        movieTitle: movie.title,
        originalTitle: movie.originalTitle,
        year: movie.year,
        tmdbId: movie.tmdbId,
        posterUrl: movie.posterUrl,
        versionLabel: versionLabel.trim() || resolution,
        resolution,
        sourceType: manualMode,
        sourceUrl: sourceUrl.trim(),
        subtitleSource: subtitleSource.trim() || null,
        hasChineseSub
      });
      onIngestStarted(`Queued "${movie.title}" (${versionLabel.trim() || resolution}) for ingest`);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setManualBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={movie.title}>
      <div className="theater-sheet" onClick={(e) => e.stopPropagation()}>
        <aside className="sheet-left">
          <img className="sheet-poster" src={movie.posterUrl} alt={movie.title} />
          <div>
            <h2 className="sheet-title">{movie.title}</h2>
            <div className="sheet-orig tabular">
              {movie.originalTitle} {movie.year ? `(${movie.year})` : ''}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {existingLibraryMovie && (
              <a
                className="primary-btn"
                href={existingLibraryMovie.jellyfinWebUrl}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={14} />
                Open in Jellyfin
              </a>
            )}
            <button
              type="button"
              className="ghost-btn"
              onClick={() => onAddWishlist(movie)}
              disabled={inWishlist}
              style={{ justifyContent: 'center' }}
            >
              <Heart size={14} />
              {inWishlist ? 'In Wishlist' : 'Add to Wishlist'}
            </button>
          </div>

          {existingLibraryMovie && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'rgba(76, 195, 138, 0.08)',
                border: '1px solid rgba(76, 195, 138, 0.25)',
                fontSize: 12
              }}
            >
              <strong style={{ color: 'var(--status-live)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={13} />
                {existingLibraryMovie.versions.length} version(s) in library
              </strong>
              <div style={{ marginTop: 6, color: 'var(--ink-secondary)' }}>
                {existingLibraryMovie.versions.map((v) => (
                  <div key={v.id} className="tabular">
                    {v.resolutionLabel} {v.hasChineseSub ? '· Subtitled' : ''}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 6, color: 'var(--ink-muted)' }}>
                New versions coexist side by side in Jellyfin without overwriting existing files.
              </div>
            </div>
          )}

          <p className="sheet-overview">{movie.overview}</p>
        </aside>

        <div className="sheet-right">
          <div className="sheet-topbar">
            <div className="tab-strip" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activePane === 'versions'}
                className={`tab-pill ${activePane === 'versions' ? 'active' : ''}`}
                onClick={() => setActivePane('versions')}
              >
                Candidate Versions ({versions.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activePane === 'manual'}
                className={`tab-pill ${activePane === 'manual' ? 'active' : ''}`}
                onClick={() => setActivePane('manual')}
              >
                Local / Direct Import
              </button>
            </div>
            <button type="button" className="close-btn" onClick={onClose} aria-label="Close modal">
              <X size={16} />
            </button>
          </div>

          <div className="sheet-body">
            {errorMsg && <div className="notice-bar error">{errorMsg}</div>}
            {warnings.map((w, idx) => (
              <div key={idx} className="notice-bar warn">
                {w}
              </div>
            ))}

            {activePane === 'versions' ? (
              <>
                <div className="filter-row">
                  <div className="filter-group" role="group" aria-label="Resolution filter">
                    <button
                      type="button"
                      className={`filter-chip ${filter === 'all' ? 'active' : ''}`}
                      onClick={() => setFilter('all')}
                    >
                      All ({versions.length})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${filter === '4K' ? 'active' : ''}`}
                      onClick={() => setFilter('4K')}
                    >
                      4K ({count4k})
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${filter === '1080p' ? 'active' : ''}`}
                      onClick={() => setFilter('1080p')}
                    >
                      1080p ({count1080})
                    </button>
                  </div>
                  <span className="section-meta">Only subtitled releases allow one-click ingest</span>
                </div>

                {loadingVersions ? (
                  <div className="empty-state">Querying enabled source providers…</div>
                ) : filteredVersions.length === 0 ? (
                  <div className="empty-state">
                    <strong>No versions match this filter</strong>
                    <p>Switch to "All" or use "Local / Direct Import" to add a file you own.</p>
                  </div>
                ) : (
                  <div className="version-list">
                    {filteredVersions.map((v) => {
                      const isDemo = v.ingestType === 'demo-only' || !v.downloadUrl;
                      const disabled = !v.hasChineseSub || submittingId === v.id;
                      return (
                        <div key={v.id} className="version-row">
                          <div>
                            <div className="version-name">{v.title}</div>
                            <div className="version-tags">
                              <span
                                className={`badge ${
                                  v.resolution === '4K'
                                    ? 'badge-4k'
                                    : v.resolution === '1080p'
                                      ? 'badge-1080'
                                      : 'badge-dark'
                                }`}
                              >
                                {v.resolutionLabel}
                              </span>
                              {v.hdr && <span className="badge badge-hdr">{v.hdr}</span>}
                              <span className={`badge ${v.hasChineseSub ? 'badge-live' : 'badge-warn'}`}>
                                {v.subtitleLabel}
                              </span>
                              <span className="badge badge-dark">{v.audio}</span>
                              <span className="badge badge-dark">{v.providerName}</span>
                            </div>
                            {v.notes && <div className="version-note">{v.notes}</div>}
                          </div>

                          <div className="version-cta">
                            <span className="version-size tabular">{v.sizeLabel}</span>
                            <button
                              type="button"
                              className={isDemo ? 'ghost-btn' : 'primary-btn'}
                              disabled={disabled}
                              onClick={() => handleOneClickIngest(v)}
                            >
                              <Download size={13} />
                              {!v.hasChineseSub
                                ? 'Missing Subtitles'
                                : isDemo
                                  ? 'Preview · Use Import'
                                  : submittingId === v.id
                                    ? 'Submitting…'
                                    : 'One-Click Ingest'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <form className="form-stack" onSubmit={handleManualSubmit}>
                <div className="filter-group">
                  <button
                    type="button"
                    className={`filter-chip ${manualMode === 'local' ? 'active' : ''}`}
                    onClick={() => setManualMode('local')}
                  >
                    <HardDriveUpload size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                    Local File (Zero-Copy Pick)
                  </button>
                  <button
                    type="button"
                    className={`filter-chip ${manualMode === 'http' ? 'active' : ''}`}
                    onClick={() => setManualMode('http')}
                  >
                    <Link2 size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                    Authorized Direct URL
                  </button>
                  <button
                    type="button"
                    className={`filter-chip ${manualMode === 'magnet' ? 'active' : ''}`}
                    onClick={() => setManualMode('magnet')}
                  >
                    <Magnet size={12} style={{ marginRight: 4, verticalAlign: -2 }} />
                    Magnet (BT Adapter)
                  </button>
                </div>

                <div className="field">
                  <label>
                    {manualMode === 'local'
                      ? 'Local Video File Path'
                      : manualMode === 'http'
                        ? 'Direct HTTP/HTTPS URL'
                        : 'Magnet URI (magnet:?xt=...)'}
                  </label>
                  <div className="input-with-btn">
                    <input
                      className="text-input"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder={
                        manualMode === 'local'
                          ? 'e.g. D:\\Movies\\Zootopia.2.2025.2160p.mkv'
                          : manualMode === 'http'
                            ? 'https://...'
                            : 'magnet:?xt=urn:btih:...'
                      }
                    />
                    {manualMode === 'local' && (
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => handlePickLocal('video')}
                        style={{ flexShrink: 0 }}
                      >
                        <FolderOpen size={14} />
                        Browse
                      </button>
                    )}
                  </div>
                  {manualMode === 'local' && (
                    <span className="field-help">
                      Atomically copies straight from disk into Google Drive without ever deleting your original file.
                    </span>
                  )}
                </div>

                {manualMode !== 'magnet' && (
                  <div className="field">
                    <label>External Subtitle (Optional if embedded or burned-in)</label>
                    <div className="input-with-btn">
                      <input
                        className="text-input"
                        value={subtitleSource}
                        onChange={(e) => setSubtitleSource(e.target.value)}
                        placeholder="Local .srt path or subtitle URL"
                      />
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => handlePickLocal('subtitle')}
                        style={{ flexShrink: 0 }}
                      >
                        <FolderOpen size={14} />
                        Browse .srt
                      </button>
                      <label className="ghost-btn" style={{ flexShrink: 0, cursor: 'pointer' }}>
                        Upload .srt
                        <input
                          type="file"
                          accept=".srt,.ass,.ssa,.vtt"
                          style={{ display: 'none' }}
                          onChange={(e) => handleSubtitleFileDrop(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div className="field-row">
                  <div className="field">
                    <label>Resolution Tier</label>
                    <select
                      className="select-input"
                      value={resolution}
                      onChange={(e) => {
                        const next = e.target.value as ResolutionBucket;
                        setResolution(next);
                        if (!versionLabel || versionLabel === '4K' || versionLabel === '1080p') {
                          setVersionLabel(next);
                        }
                      }}
                    >
                      <option value="4K">4K (2160p)</option>
                      <option value="1080p">1080p</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Version Tag (for Jellyfin Multi-Version Naming)</label>
                    <input
                      className="text-input"
                      value={versionLabel}
                      onChange={(e) => setVersionLabel(e.target.value)}
                      placeholder="e.g. 4K, 4K HDR, 1080p"
                    />
                  </div>
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={hasChineseSub}
                    onChange={(e) => setHasChineseSub(e.target.checked)}
                  />
                  <span>Confirm this release includes required subtitles (embedded, hardcoded, or external .srt)</span>
                </label>

                <div>
                  <button type="submit" className="primary-btn" disabled={manualBusy || !hasChineseSub}>
                    <HardDriveUpload size={14} />
                    {manualBusy ? 'Submitting…' : 'Ingest to Google Drive'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
