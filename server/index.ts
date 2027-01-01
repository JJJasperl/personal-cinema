import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import multer from 'multer';
import {
  loadConfig,
  loadSourcesConfig,
  PROJECT_ROOT,
  resolveInboxDir,
  resolveStagingDir,
  saveLocalConfig,
  saveLocalSourcesConfig
} from './config.js';
import { openCinemaDatabase } from './db.js';
import { checkDriveMount } from './services/driveVerify.js';
import { InboxWatcher } from './services/inboxWatcher.js';
import { IngestPipeline } from './services/ingestPipeline.js';
import {
  checkJellyfinHealth,
  fetchJellyfinPoster,
  listJellyfinMovies,
  triggerJellyfinScan
} from './services/jellyfin.js';
import { queryAllSources } from './services/sources.js';
import { fetchTmdbMovieDetail, renderFallbackPosterSvg, searchMovies, testTmdbConnection } from './services/tmdb.js';
import type { AppConfig, SourcesFileConfig, SystemHealth } from './types.js';

const execFileAsync = promisify(execFile);

const db = openCinemaDatabase();
const interruptedCount = db.markActiveJobsInterrupted();
if (interruptedCount > 0) {
  console.log(`[Personal Cinema] Marked ${interruptedCount} unfinished ingest job(s) as interrupted.`);
}

const pipeline = new IngestPipeline(db);
const inboxWatcher = new InboxWatcher(db, pipeline);
inboxWatcher.start();
const app = express();
app.use(express.json({ limit: '2mb' }));

const subtitleUpload = multer({
  limits: { fileSize: 15 * 1024 * 1024 },
  storage: multer.diskStorage({
    destination(_req, _file, cb) {
      const dir = path.join(resolveStagingDir(loadConfig()), 'subtitles');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname) || '.srt';
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    }
  })
});

app.get('/api/health', async (_req, res) => {
  const cfg = loadConfig();
  const [jf, drive, inboxScan] = await Promise.all([
    checkJellyfinHealth(cfg),
    Promise.resolve(checkDriveMount(cfg.storage.driveMoviesDir)),
    inboxWatcher.scan(false)
  ]);
  const payload: SystemHealth = {
    jellyfin: {
      ok: jf.ok,
      url: cfg.jellyfin.url,
      authenticated: jf.authenticated,
      libraryName: cfg.jellyfin.libraryName,
      message: jf.message
    },
    drive: {
      ok: drive.ok,
      path: cfg.storage.driveMoviesDir,
      message: drive.message
    },
    tmdb: {
      configured: Boolean(cfg.tmdb.apiKey.trim()),
      mode: cfg.tmdb.apiKey.trim() ? 'tmdb' : 'demo'
    },
    btDownloader: {
      adapter: cfg.downloader.btAdapter,
      configured: cfg.downloader.btAdapter !== 'none'
    },
    inbox: {
      enabled: cfg.inbox.enabled,
      autoIngest: cfg.inbox.autoIngest,
      dir: inboxScan.dir,
      readyCount: inboxScan.entries.filter((e) => e.status === 'ready' || e.status === 'needs_subtitle').length
    }
  };
  res.json(payload);
});

app.get('/api/poster/fallback', (req, res) => {
  const title = String(req.query.title || 'Personal Cinema');
  const year = String(req.query.year || '');
  const tone = String(req.query.tone || 'amber');
  const svg = renderFallbackPosterSvg(title, year, tone);
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

app.get('/api/jellyfin/image/:itemId', async (req, res) => {
  const cfg = loadConfig();
  const img = await fetchJellyfinPoster(cfg, req.params.itemId);
  if (!img) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', img.contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(img.buffer);
});

app.get('/api/library', async (_req, res) => {
  const cfg = loadConfig();
  const result = await listJellyfinMovies(cfg);
  res.json(result);
});

app.post('/api/library/scan', async (_req, res) => {
  try {
    await triggerJellyfinScan(loadConfig());
    res.json({ ok: true, message: 'Jellyfin library scan requested' });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '');
  const result = await searchMovies(q, loadConfig());
  res.json(result);
});

app.get('/api/sources/search', async (req, res) => {
  const title = String(req.query.title || '');
  const originalTitle = String(req.query.originalTitle || '');
  const year = req.query.year ? Number(req.query.year) : null;
  const tmdbId = req.query.tmdbId ? Number(req.query.tmdbId) : null;
  const sourcesCfg = loadSourcesConfig();
  const result = await queryAllSources(
    {
      title,
      originalTitle,
      year: year && Number.isInteger(year) ? year : null,
      tmdbId: tmdbId && Number.isInteger(tmdbId) ? tmdbId : null
    },
    sourcesCfg.providers
  );
  res.json(result);
});

app.get('/api/wishlist', async (_req, res) => {
  const items = db.listWishlist();
  res.json({ items });
});

app.post('/api/wishlist', (req, res) => {
  const body = req.body as Partial<{
    tmdbId: number | null;
    title: string;
    originalTitle: string;
    year: number | null;
    posterUrl: string;
    overview: string;
    notes: string;
  }>;
  if (!body.title?.trim()) {
    res.status(400).json({ error: 'Movie title cannot be empty' });
    return;
  }
  const item = db.addWishlist({
    tmdbId: typeof body.tmdbId === 'number' ? body.tmdbId : null,
    title: body.title.trim(),
    originalTitle: (body.originalTitle || body.title).trim(),
    year: typeof body.year === 'number' ? body.year : null,
    posterUrl: body.posterUrl || `/api/poster/fallback?title=${encodeURIComponent(body.title.trim())}&year=${body.year ?? ''}`,
    overview: body.overview || '',
    notes: body.notes || ''
  });
  res.status(201).json({ item });
});

app.delete('/api/wishlist/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid wishlist ID' });
    return;
  }
  const removed = db.removeWishlist(id);
  res.json({ ok: removed });
});

app.post('/api/wishlist/refresh-posters', async (_req, res) => {
  const cfg = loadConfig();
  if (!cfg.tmdb.apiKey.trim()) {
    res.status(400).json({ error: 'Add a TMDB API key in Settings before refreshing official posters.' });
    return;
  }
  const items = db.listWishlist();
  let updatedCount = 0;
  for (const item of items) {
    let detail = item.tmdbId ? await fetchTmdbMovieDetail(item.tmdbId, cfg) : null;
    if (!detail) {
      const search = await searchMovies(item.title, cfg);
      detail = (item.year ? search.results.find((m) => m.year === item.year) : null) ?? search.results[0] ?? null;
    }
    if (detail && detail.source === 'tmdb') {
      db.addWishlist({
        tmdbId: detail.tmdbId,
        title: detail.title,
        originalTitle: detail.originalTitle,
        year: detail.year ?? item.year,
        posterUrl: detail.posterUrl,
        overview: detail.overview || item.overview,
        notes: item.notes
      });
      updatedCount += 1;
    }
  }
  res.json({ updatedCount, items: db.listWishlist() });
});

app.post('/api/tmdb/test', async (req, res) => {
  const cfg = loadConfig();
  const overrideKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined;
  const effectiveCfg =
    overrideKey !== undefined ? { ...cfg, tmdb: { ...cfg.tmdb, apiKey: overrideKey } } : cfg;
  const result = await testTmdbConnection(effectiveCfg);
  res.json(result);
});

function displayInboxDir(dir: string): string {
  const rel = path.relative(PROJECT_ROOT, dir);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return `./${rel.replace(/\\/g, '/')}`;
  }
  return dir;
}

app.get('/api/inbox', async (_req, res) => {
  const cfg = loadConfig();
  const scan = await inboxWatcher.scan(false);
  res.json({
    enabled: cfg.inbox.enabled,
    autoIngest: cfg.inbox.autoIngest,
    dir: displayInboxDir(scan.dir),
    entries: scan.entries
  });
});

app.post('/api/inbox/scan', async (req, res) => {
  const cfg = loadConfig();
  const allowAuto = req.body?.triggerAuto !== false;
  const scan = await inboxWatcher.scan(allowAuto);
  res.json({
    enabled: cfg.inbox.enabled,
    autoIngest: cfg.inbox.autoIngest,
    dir: displayInboxDir(scan.dir),
    entries: scan.entries,
    autoTriggered: scan.autoTriggered
  });
});

app.post('/api/inbox/open', async (_req, res) => {
  const dir = resolveInboxDir(loadConfig());
  fs.mkdirSync(dir, { recursive: true });
  if (process.platform !== 'win32') {
    res.json({ ok: true, dir, message: `Open folder manually: ${dir}` });
    return;
  }
  try {
    await execFileAsync('explorer.exe', [dir]);
  } catch {
    // explorer.exe often returns exit code 1 even after opening
  }
  res.json({ ok: true, dir });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs: db.listJobs() });
});

app.post('/api/jobs', (req, res) => {
  try {
    const job = pipeline.enqueue(req.body);
    res.status(201).json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/jobs/:id/retry', (req, res) => {
  try {
    const job = pipeline.retry(req.params.id);
    res.json({ job });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/upload/subtitle', subtitleUpload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No subtitle file received' });
    return;
  }
  res.json({ path: req.file.path, originalName: req.file.originalname });
});

app.post('/api/system/pick-file', async (req, res) => {
  if (process.platform !== 'win32') {
    res.status(400).json({ error: 'Native file dialog is only available on Windows. Paste the absolute file path directly.' });
    return;
  }
  const kind = req.body?.kind === 'subtitle' ? 'subtitle' : 'video';
  const filter =
    kind === 'subtitle'
      ? 'Subtitle Files (*.srt;*.ass;*.ssa;*.vtt)|*.srt;*.ass;*.ssa;*.vtt|All Files (*.*)|*.*'
      : 'Video Files (*.mkv;*.mp4;*.mov;*.m4v;*.avi;*.ts)|*.mkv;*.mp4;*.mov;*.m4v;*.avi;*.ts|All Files (*.*)|*.*';
  const title = kind === 'subtitle' ? 'Select Subtitle File' : 'Select Local Movie File';
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = '${title}'
$dlg.Filter = '${filter}'
$dlg.RestoreDirectory = $true
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$result = $dlg.ShowDialog($owner)
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $dlg.FileName
}
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { timeout: 120000 }
    );
    const picked = stdout.trim();
    res.json({ path: picked || null });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to open file dialog' });
  }
});

app.get('/api/settings', (_req, res) => {
  res.json({ config: loadConfig(), sources: loadSourcesConfig() });
});

app.put('/api/settings', (req, res) => {
  const body = req.body as { config?: Partial<AppConfig>; sources?: SourcesFileConfig };
  const nextConfig = body.config ? saveLocalConfig(body.config) : loadConfig();
  const nextSources = body.sources ? saveLocalSourcesConfig(body.sources) : loadSourcesConfig();
  inboxWatcher.start();
  res.json({ config: nextConfig, sources: nextSources });
});

const webDistDir = path.join(PROJECT_ROOT, 'web', 'dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

const cfg = loadConfig();
const host = '127.0.0.1';
const server = app.listen(cfg.port, host, () => {
  console.log(`[Personal Cinema] Web UI & API ready at http://${host}:${cfg.port}`);
});

function shutdown() {
  inboxWatcher.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
