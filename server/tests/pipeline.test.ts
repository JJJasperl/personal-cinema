import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openCinemaDatabase } from '../db.js';
import { InboxWatcher, parseMovieFilename } from '../services/inboxWatcher.js';
import {
  buildVersionFileName,
  IngestPipeline,
  resolveMovieFolderName
} from '../services/ingestPipeline.js';
import { queryAllSources } from '../services/sources.js';
import type { AppConfig, LibraryMovie } from '../types.js';

function makeTempWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-cinema-test-'));
  const driveDir = path.join(root, 'drive-movies');
  const stagingDir = path.join(root, 'staging');
  const userDir = path.join(root, 'user-downloads');
  fs.mkdirSync(driveDir, { recursive: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  fs.mkdirSync(userDir, { recursive: true });
  return { root, driveDir, stagingDir, userDir };
}

function makeConfig(driveDir: string, stagingDir: string, inboxDir?: string): AppConfig {
  return {
    port: 8098,
    jellyfin: { url: 'http://127.0.0.1:8096', apiKey: 'test-key', libraryName: 'Drive 4K' },
    tmdb: { apiKey: '', language: 'en-US' },
    storage: { driveMoviesDir: driveDir, stagingDir, verifyCloudSync: false, driveApiToken: '' },
    inbox: {
      enabled: true,
      dir: inboxDir ?? path.join(path.dirname(stagingDir), 'inbox'),
      autoIngest: true,
      pollIntervalSec: 15
    },
    downloader: { btAdapter: 'none', btEndpoint: '', btUsername: '', btPassword: '' }
  };
}

test('seeds starter wishlist once and respects deletions', () => {
  const ws = makeTempWorkspace();
  const dbPath = path.join(ws.root, 'cinema.db');
  const db1 = openCinemaDatabase(dbPath, true);
  const items = db1.listWishlist();
  assert.equal(items.length, 3);
  assert.ok(items.some((i) => i.title === 'Zootopia 2'));
  assert.ok(items.some((i) => i.title === 'Tears of Steel'));

  for (const item of items) db1.removeWishlist(item.id);
  db1.close();

  const db2 = openCinemaDatabase(dbPath, true);
  assert.equal(db2.listWishlist().length, 0);
  db2.close();
  fs.rmSync(ws.root, { recursive: true, force: true });
});

test('subtitle gate rejects candidate without required subtitle tag', () => {
  const ws = makeTempWorkspace();
  const db = openCinemaDatabase(':memory:', false);
  const pipeline = new IngestPipeline(db, {
    getConfig: () => makeConfig(ws.driveDir, ws.stagingDir)
  });

  assert.throws(
    () =>
      pipeline.enqueue({
        movieTitle: 'Zootopia 2',
        originalTitle: 'Zootopia 2',
        year: 2025,
        tmdbId: 1084242,
        versionLabel: '4K',
        resolution: '4K',
        sourceType: 'local',
        sourceUrl: path.join(ws.userDir, 'fake.mkv'),
        hasChineseSub: false
      }),
    /required subtitles/
  );

  db.close();
  fs.rmSync(ws.root, { recursive: true, force: true });
});

test('local ingest preserves user original file, supports multi-version coexistence, and deduplicates repeat runs', async () => {
  const ws = makeTempWorkspace();
  const db = openCinemaDatabase(':memory:', false);
  const cfg = makeConfig(ws.driveDir, ws.stagingDir);

  const file1080 = path.join(ws.userDir, 'sample-1080p.mkv');
  const file4k = path.join(ws.userDir, 'sample-4k.mkv');
  const subFile = path.join(ws.userDir, 'sample.srt');
  fs.writeFileSync(file1080, 'video-1080p-bytes-12345');
  fs.writeFileSync(file4k, 'video-4k-larger-payload-bytes-1234567890');
  fs.writeFileSync(subFile, '1\n00:00:01,000 --> 00:00:03,000\nHello world\n');

  let scanCalls = 0;
  const pipeline = new IngestPipeline(db, {
    getConfig: () => cfg,
    triggerScan: async () => {
      scanCalls += 1;
    },
    findInJellyfin: async (_c, q): Promise<LibraryMovie | null> => {
      if (!q.targetFilePath || !fs.existsSync(q.targetFilePath)) return null;
      return {
        jellyfinId: 'jf-item-1',
        tmdbId: 133701,
        title: q.title,
        originalTitle: q.originalTitle,
        year: q.year,
        posterUrl: '',
        overview: '',
        rating: null,
        jellyfinWebUrl: 'http://127.0.0.1:8096/web/',
        versions: []
      };
    },
    pollIntervalMs: 10,
    pollMaxAttempts: 3
  });

  const job1 = pipeline.enqueue({
    movieTitle: 'Tears of Steel',
    originalTitle: 'Tears of Steel',
    year: 2012,
    tmdbId: 133701,
    versionLabel: '1080p',
    resolution: '1080p',
    sourceType: 'local',
    sourceUrl: file1080,
    subtitleSource: subFile,
    hasChineseSub: true
  });
  await waitForTerminal(db, job1.id);
  const done1 = db.getJob(job1.id)!;
  assert.equal(done1.stage, 'completed');
  assert.equal(done1.skippedDuplicate, false);
  assert.ok(fs.existsSync(file1080));
  assert.ok(fs.existsSync(subFile));

  const jobDup = pipeline.enqueue({
    movieTitle: 'Tears of Steel',
    originalTitle: 'Tears of Steel',
    year: 2012,
    tmdbId: 133701,
    versionLabel: '1080p-again',
    resolution: '1080p',
    sourceType: 'local',
    sourceUrl: file1080,
    hasChineseSub: true
  });
  await waitForTerminal(db, jobDup.id);
  assert.equal(db.getJob(jobDup.id)?.skippedDuplicate, true);

  const job4k = pipeline.enqueue({
    movieTitle: 'Tears of Steel',
    originalTitle: 'Tears of Steel',
    year: 2012,
    tmdbId: 133701,
    versionLabel: '4K',
    resolution: '4K',
    sourceType: 'local',
    sourceUrl: file4k,
    hasChineseSub: true
  });
  await waitForTerminal(db, job4k.id);
  const done4k = db.getJob(job4k.id)!;
  assert.equal(done4k.stage, 'completed');
  assert.equal(done4k.driveFolder, done1.driveFolder);

  const folderFiles = fs.readdirSync(done1.driveFolder!);
  assert.ok(folderFiles.includes(buildVersionFileName('Tears of Steel (2012)', '1080p', '.mkv')));
  assert.ok(folderFiles.includes(buildVersionFileName('Tears of Steel (2012)', '4K', '.mkv')));
  assert.equal(scanCalls, 3);

  db.close();
  fs.rmSync(ws.root, { recursive: true, force: true });
});

test('HTTP ingest downloads, writes to Drive, and cleans temporary staging file afterward', async () => {
  const ws = makeTempWorkspace();
  const db = openCinemaDatabase(':memory:', false);
  const cfg = makeConfig(ws.driveDir, ws.stagingDir);

  const videoBody = Buffer.from('mock-http-4k-video-stream-content-abcdef');
  const srtBody = Buffer.from('1\n00:00:00,500 --> 00:00:02,000\nTest subtitle\n', 'utf8');

  const srv = http.createServer((req, res) => {
    if (req.url === '/movie.mov') {
      res.writeHead(200, { 'Content-Length': String(videoBody.length) });
      res.end(videoBody);
      return;
    }
    if (req.url === '/sub.srt') {
      res.writeHead(200, { 'Content-Length': String(srtBody.length) });
      res.end(srtBody);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = (srv.address() as { port: number }).port;

  try {
    const pipeline = new IngestPipeline(db, {
      getConfig: () => cfg,
      triggerScan: async () => {},
      findInJellyfin: async (_c, q): Promise<LibraryMovie | null> =>
        q.targetFilePath && fs.existsSync(q.targetFilePath)
          ? {
              jellyfinId: 'jf-http-1',
              tmdbId: 133701,
              title: q.title,
              originalTitle: q.originalTitle,
              year: q.year,
              posterUrl: '',
              overview: '',
              rating: null,
              jellyfinWebUrl: 'http://127.0.0.1:8096/web/',
              versions: []
            }
          : null,
      pollIntervalMs: 10,
      pollMaxAttempts: 3
    });

    const job = pipeline.enqueue({
      movieTitle: 'Tears of Steel',
      originalTitle: 'Tears of Steel',
      year: 2012,
      tmdbId: 133701,
      versionLabel: '1080p HTTP',
      resolution: '1080p',
      sourceType: 'http',
      sourceUrl: `http://127.0.0.1:${port}/movie.mov`,
      subtitleSource: `http://127.0.0.1:${port}/sub.srt`,
      hasChineseSub: true,
      fileExt: '.mov'
    });

    await waitForTerminal(db, job.id);
    const done = db.getJob(job.id)!;
    assert.equal(done.stage, 'completed');
    assert.ok(done.driveFilePath && fs.existsSync(done.driveFilePath));
    assert.equal(fs.readdirSync(ws.stagingDir).length, 0);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    db.close();
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('marks active jobs as interrupted on restart and parses custom local-json source adapter', async () => {
  const ws = makeTempWorkspace();
  const dbPath = path.join(ws.root, 'restart.db');
  const db1 = openCinemaDatabase(dbPath, false);
  const now = new Date().toISOString();
  db1.createJob({
    id: 'job-in-flight',
    movieTitle: 'Test Film',
    originalTitle: 'Test Film',
    year: 2025,
    tmdbId: null,
    posterUrl: '',
    versionLabel: '4K',
    resolution: '4K',
    sourceType: 'local',
    sourceUrl: 'C:\\missing.mkv',
    subtitleSource: null,
    hasChineseSub: true,
    fileExt: '.mkv',
    stage: 'copying_to_drive',
    progress: 55,
    message: 'Copying',
    error: null,
    driveFolder: null,
    driveFilePath: null,
    tempFilePath: null,
    bytesTotal: null,
    bytesDone: 0,
    jellyfinItemId: null,
    skippedDuplicate: false,
    createdAt: now,
    updatedAt: now
  });
  db1.close();

  const db2 = openCinemaDatabase(dbPath, false);
  assert.equal(db2.markActiveJobsInterrupted(), 1);
  assert.equal(db2.getJob('job-in-flight')?.stage, 'interrupted');
  db2.close();

  const customJsonPath = path.join(ws.root, 'custom-sources.json');
  fs.writeFileSync(
    customJsonPath,
    JSON.stringify({
      items: [
        {
          id: 'custom-1',
          matchTitle: 'Zootopia 2',
          tmdbId: 1084242,
          title: 'Zootopia.2.2025.2160p.HDR.Subtitled',
          resolution: '4K',
          audio: 'English DDP 5.1',
          hasChineseSub: true,
          hdr: 'HDR10',
          sizeBytes: 15000000000,
          ingestType: 'http',
          downloadUrl: 'https://example.com/authorized-zootopia2.mkv'
        }
      ]
    })
  );

  const { versions, warnings } = await queryAllSources(
    { title: 'Zootopia 2', originalTitle: 'Zootopia 2', year: 2025, tmdbId: 1084242 },
    [{ id: 'my-feed', name: 'Authorized Feed', type: 'local-json', enabled: true, filePath: customJsonPath }]
  );
  assert.equal(warnings.length, 0);
  assert.equal(versions.length, 1);
  assert.equal(versions[0].resolution, '4K');

  fs.mkdirSync(path.join(ws.driveDir, 'Tears of Steel (2012)'), { recursive: true });
  assert.equal(resolveMovieFolderName(ws.driveDir, 'Tears of Steel', 'Tears of Steel', 2012), 'Tears of Steel (2012)');

  fs.rmSync(ws.root, { recursive: true, force: true });
});

test('parses movie filenames with year, resolution, HDR, and subtitle tags', () => {
  const a = parseMovieFilename('Zootopia.2.2025.2160p.WEB-DL.DDP5.1.DV.HDR.DualSub.mkv');
  assert.equal(a.title, 'Zootopia 2');
  assert.equal(a.year, 2025);
  assert.equal(a.resolution, '4K');
  assert.equal(a.versionLabel, '4K DV HDR');
  assert.equal(a.hasChineseSubTag, true);

  const b = parseMovieFilename('Sintel (2010) 1080p.mkv');
  assert.equal(b.title, 'Sintel');
  assert.equal(b.year, 2010);
  assert.equal(b.resolution, '1080p');
  assert.equal(b.hasChineseSubTag, false);

  const c = parseMovieFilename('movie.mkv', 'Tears of Steel (2012)');
  assert.equal(c.title, 'Tears of Steel');
  assert.equal(c.year, 2012);
});

test('InboxWatcher ignores partial downloads, gates missing subtitles, auto-ingests once, and preserves originals', async () => {
  const ws = makeTempWorkspace();
  const inboxDir = path.join(ws.root, 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  const db = openCinemaDatabase(':memory:', false);
  const cfg = makeConfig(ws.driveDir, ws.stagingDir, inboxDir);

  fs.writeFileSync(path.join(inboxDir, 'Downloading.2025.4K.mkv.!qB'), 'partial');
  fs.writeFileSync(path.join(inboxDir, 'NoSub.Film.2024.1080p.mkv'), 'video-no-sub');
  const subFolder = path.join(inboxDir, 'Tears of Steel (2012)');
  fs.mkdirSync(subFolder, { recursive: true });
  const inboxVideo = path.join(subFolder, 'Tears.of.Steel.2012.1080p.mov');
  const inboxSrt = path.join(subFolder, 'subtitles.srt');
  fs.writeFileSync(inboxVideo, 'inbox-video-payload-1080p');
  fs.writeFileSync(inboxSrt, '1\n00:00:01,000 --> 00:00:03,000\nSubtitles\n');

  const pipeline = new IngestPipeline(db, {
    getConfig: () => cfg,
    triggerScan: async () => {},
    findInJellyfin: async (_c, q): Promise<LibraryMovie | null> =>
      q.targetFilePath && fs.existsSync(q.targetFilePath)
        ? {
            jellyfinId: 'jf-inbox-1',
            tmdbId: null,
            title: q.title,
            originalTitle: q.originalTitle,
            year: q.year,
            posterUrl: '',
            overview: '',
            rating: null,
            jellyfinWebUrl: 'http://127.0.0.1:8096/web/',
            versions: []
          }
        : null,
    pollIntervalMs: 10,
    pollMaxAttempts: 3
  });

  const watcher = new InboxWatcher(db, pipeline, { getConfig: () => cfg, minStableMs: 0 });
  const firstScan = await watcher.scan(true);
  assert.equal(firstScan.entries.length, 2);
  assert.equal(firstScan.autoTriggered, 1);
  assert.equal(firstScan.entries.find((e) => e.fileName.includes('NoSub'))?.status, 'needs_subtitle');

  const triggered = firstScan.entries.find((e) => e.fileName.includes('Tears.of.Steel'));
  assert.ok(triggered?.jobId);
  await waitForTerminal(db, triggered!.jobId!);
  assert.equal(db.getJob(triggered!.jobId!)?.stage, 'completed');
  assert.ok(fs.existsSync(inboxVideo));

  const secondScan = await watcher.scan(true);
  assert.equal(secondScan.autoTriggered, 0);
  assert.equal(secondScan.entries.find((e) => e.fileName.includes('Tears.of.Steel'))?.status, 'ingested');

  db.close();
  fs.rmSync(ws.root, { recursive: true, force: true });
});

async function waitForTerminal(db: ReturnType<typeof openCinemaDatabase>, id: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const job = db.getJob(id);
    if (job && (job.stage === 'completed' || job.stage === 'failed' || job.stage === 'interrupted')) {
      return;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for job ${id}`);
}
