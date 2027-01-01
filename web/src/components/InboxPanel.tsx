import { useState } from 'react';
import { CheckCircle2, FolderOpen, HardDriveUpload, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { InboxEntry } from '../types';

interface InboxPanelProps {
  dir: string;
  enabled: boolean;
  autoIngest: boolean;
  entries: InboxEntry[];
  scanning: boolean;
  onScan: () => void;
  onOpenFolder: () => void;
  onIngestStarted: (msg: string) => void;
}

const STATUS_BADGE: Record<InboxEntry['status'], { label: string; cls: string }> = {
  stabilizing: { label: 'Waiting to Settle', cls: 'badge-dark' },
  ready: { label: 'Ready', cls: 'badge-live' },
  needs_subtitle: { label: 'Needs Subtitles', cls: 'badge-warn' },
  ingesting: { label: 'Ingesting', cls: 'badge-4k' },
  ingested: { label: 'Ingested (Safe to Clear)', cls: 'badge-live' },
  failed: { label: 'Last Attempt Failed', cls: 'badge-warn' }
};

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function InboxPanel({
  dir,
  enabled,
  autoIngest,
  entries,
  scanning,
  onScan,
  onOpenFolder,
  onIngestStarted
}: InboxPanelProps) {
  const [submittingPath, setSubmittingPath] = useState<string | null>(null);
  const [extraSubMap, setExtraSubMap] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function pickSub(filePath: string) {
    setErrorMsg(null);
    try {
      const res = await api.pickLocalFile('subtitle');
      if (res.path) {
        setExtraSubMap((prev) => ({ ...prev, [filePath]: res.path! }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleManualIngest(entry: InboxEntry) {
    setErrorMsg(null);
    const chosenSub = extraSubMap[entry.filePath] || entry.matchedSubtitlePath;
    const confirmedHasSub = entry.hasChineseSub || Boolean(chosenSub);
    if (!confirmedHasSub) {
      setErrorMsg('No subtitles detected yet. Attach a matching .srt file before ingesting.');
      return;
    }
    setSubmittingPath(entry.filePath);
    try {
      await api.createJob({
        movieTitle: entry.parsedTitle,
        originalTitle: entry.parsedTitle,
        year: entry.parsedYear,
        tmdbId: null,
        versionLabel: entry.versionLabel,
        resolution: entry.resolution,
        sourceType: 'local',
        sourceUrl: entry.filePath,
        subtitleSource: chosenSub,
        hasChineseSub: true
      });
      onIngestStarted(`Started ingesting "${entry.parsedTitle}" from Inbox`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingPath(null);
    }
  }

  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">Watched Inbox</h2>
          <span className="section-meta">
            {enabled
              ? autoIngest
                ? 'Auto-ingest active: subtitled movies dropped here sync automatically'
                : 'Watcher active (manual confirmation mode)'
              : 'Inbox watcher paused'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="ghost-btn" onClick={onOpenFolder}>
            <FolderOpen size={14} />
            Open Inbox Folder
          </button>
          <button type="button" className="primary-btn" onClick={onScan} disabled={scanning}>
            <RefreshCw size={14} />
            {scanning ? 'Scanning…' : 'Scan Now'}
          </button>
        </div>
      </div>

      <div className="notice-bar">
        <span>
          Watched directory: <strong style={{ color: 'var(--ink-primary)' }}>{dir || './Inbox'}</strong>
          {' · '}Drop completed movie files and matching `.srt` subtitles here (or inside a movie subfolder). Original files are never deleted automatically.
        </span>
      </div>

      {errorMsg && <div className="notice-bar error">{errorMsg}</div>}

      {entries.length === 0 ? (
        <div className="empty-state">
          <strong>Watched Inbox is empty</strong>
          <p>
            Click "Open Inbox Folder" and drop finished movie files (with release year + subtitle tag or a matching `.srt`) to organize into Google Drive and scan into Jellyfin automatically.
          </p>
        </div>
      ) : (
        <div className="version-list">
          {entries.map((entry) => {
            const st = STATUS_BADGE[entry.status];
            const customSub = extraSubMap[entry.filePath];
            const effectiveSub = customSub || entry.matchedSubtitlePath;
            const canSubmit = entry.status === 'ready' || entry.status === 'needs_subtitle' || entry.status === 'failed';
            const readyWithSub = entry.hasChineseSub || Boolean(effectiveSub);

            return (
              <div key={entry.filePath} className="version-row">
                <div>
                  <div className="version-name">
                    {entry.parsedTitle} {entry.parsedYear ? `(${entry.parsedYear})` : ''}
                  </div>
                  <div className="version-tags">
                    <span
                      className={`badge ${
                        entry.resolution === '4K'
                          ? 'badge-4k'
                          : entry.resolution === '1080p'
                            ? 'badge-1080'
                            : 'badge-dark'
                      }`}
                    >
                      {entry.versionLabel}
                    </span>
                    <span className={`badge ${st.cls}`}>
                      {entry.status === 'ingested' && <CheckCircle2 size={11} />}
                      {st.label}
                    </span>
                    <span className={`badge ${readyWithSub ? 'badge-live' : 'badge-warn'}`}>
                      {customSub ? 'Subtitle attached manually' : entry.subtitleReason}
                    </span>
                  </div>
                  <div className="version-note" style={{ wordBreak: 'break-all' }}>
                    File: {entry.fileName}
                  </div>
                </div>

                <div className="version-cta">
                  <span className="version-size tabular">{formatBytes(entry.sizeBytes)}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {canSubmit && !readyWithSub && (
                      <button type="button" className="ghost-btn" onClick={() => pickSub(entry.filePath)}>
                        Attach .srt
                      </button>
                    )}
                    {canSubmit && (
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={!readyWithSub || submittingPath === entry.filePath}
                        onClick={() => handleManualIngest(entry)}
                      >
                        <HardDriveUpload size={13} />
                        {submittingPath === entry.filePath ? 'Queueing…' : 'Ingest Now'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
