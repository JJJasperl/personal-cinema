import { AlertTriangle, CheckCircle2, RotateCcw } from 'lucide-react';
import type { IngestJob, IngestStage } from '../types';

interface JobsPanelProps {
  jobs: IngestJob[];
  onRetry: (id: string) => void;
}

const STAGE_LABEL: Record<IngestStage, string> = {
  queued: 'Queued',
  downloading: 'Downloading',
  copying_to_drive: 'Copying to Drive',
  verifying_sync: 'Verifying Sync',
  scanning_jellyfin: 'Scanning Jellyfin',
  completed: 'Completed',
  failed: 'Failed',
  interrupted: 'Interrupted'
};

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function JobsPanel({ jobs, onRetry }: JobsPanelProps) {
  return (
    <section className="section-block">
      <div className="section-header">
        <div className="section-title-group">
          <h2 className="section-title">Ingest Jobs</h2>
          <span className="section-meta tabular">
            {jobs.length} {jobs.length === 1 ? 'record' : 'records'} · Persisted in local SQLite across restarts
          </span>
        </div>
      </div>

      {jobs.length === 0 ? (
        <div className="empty-state">
          <strong>No ingest jobs yet</strong>
          <p>Select a candidate release, drop a movie into Inbox, or import a local file to track progress here.</p>
        </div>
      ) : (
        <div className="job-list">
          {jobs.map((job) => {
            const isDone = job.stage === 'completed';
            const isErr = job.stage === 'failed' || job.stage === 'interrupted';
            return (
              <article key={job.id} className="job-card">
                <div className="job-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className="job-title">
                      {job.movieTitle} {job.year ? `(${job.year})` : ''}
                    </span>
                    <span className={`badge ${job.resolution === '4K' ? 'badge-4k' : 'badge-1080'}`}>
                      {job.versionLabel}
                    </span>
                    <span className={`badge ${isDone ? 'badge-live' : isErr ? 'badge-warn' : 'badge-dark'}`}>
                      {isDone && <CheckCircle2 size={11} />}
                      {isErr && <AlertTriangle size={11} />}
                      {STAGE_LABEL[job.stage]}
                    </span>
                    {job.skippedDuplicate && <span className="badge badge-dark">Deduplicated</span>}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="section-meta tabular">
                      {job.bytesTotal ? `${formatSize(job.bytesDone)} / ${formatSize(job.bytesTotal)}` : `${job.progress}%`}
                    </span>
                    {isErr && (
                      <button type="button" className="primary-btn" onClick={() => onRetry(job.id)}>
                        <RotateCcw size={13} />
                        Retry
                      </button>
                    )}
                  </div>
                </div>

                <div className="progress-track">
                  <div
                    className={`progress-fill ${isDone ? 'done' : isErr ? 'err' : ''}`}
                    style={{ width: `${Math.max(4, job.progress)}%` }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                  <span style={{ color: isErr ? 'var(--status-warn)' : 'var(--ink-secondary)' }}>
                    {job.message}
                  </span>
                  <span className="section-meta tabular" style={{ flexShrink: 0 }}>
                    {new Date(job.updatedAt).toLocaleString()}
                  </span>
                </div>

                {job.driveFilePath && (
                  <div className="field-help" style={{ wordBreak: 'break-all' }}>
                    Target: {job.driveFilePath}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
