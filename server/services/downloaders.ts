import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../types.js';

export type ProgressCallback = (done: number, total: number | null) => void;

export async function downloadHttpFile(
  url: string,
  destPath: string,
  onProgress?: ProgressCallback
): Promise<{ sizeBytes: number }> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partialPath = `${destPath}.partial`;
  if (fs.existsSync(partialPath)) {
    fs.unlinkSync(partialPath);
  }

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }

  const contentLength = res.headers.get('content-length');
  const total = contentLength ? Number(contentLength) : null;
  let done = 0;

  const out = fs.createWriteStream(partialPath);
  try {
    for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
      const buf = Buffer.from(chunk);
      if (!out.write(buf)) {
        await new Promise<void>((resolve) => out.once('drain', resolve));
      }
      done += buf.length;
      onProgress?.(done, total);
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on('error', reject);
    });
  } catch (err) {
    out.destroy();
    if (fs.existsSync(partialPath)) fs.unlinkSync(partialPath);
    throw err;
  }

  if (total && done !== total) {
    fs.unlinkSync(partialPath);
    throw new Error(`Incomplete download: expected ${total} bytes, got ${done} bytes`);
  }

  fs.renameSync(partialPath, destPath);
  return { sizeBytes: done };
}

export async function copyFileAtomic(
  srcPath: string,
  destPath: string,
  onProgress?: ProgressCallback
): Promise<{ sizeBytes: number }> {
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Local file not found: ${srcPath}`);
  }
  const stat = fs.statSync(srcPath);
  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${srcPath}`);
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partialPath = `${destPath}.partial`;
  if (fs.existsSync(partialPath)) {
    fs.unlinkSync(partialPath);
  }

  let done = 0;
  const total = stat.size;
  const readStream = fs.createReadStream(srcPath, { highWaterMark: 4 * 1024 * 1024 });
  const writeStream = fs.createWriteStream(partialPath, { highWaterMark: 4 * 1024 * 1024 });

  try {
    await new Promise<void>((resolve, reject) => {
      readStream.on('data', (chunk: string | Buffer) => {
        done += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        onProgress?.(done, total);
      });
      readStream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      readStream.pipe(writeStream);
    });
  } catch (err) {
    readStream.destroy();
    writeStream.destroy();
    if (fs.existsSync(partialPath)) fs.unlinkSync(partialPath);
    throw err;
  }

  const copiedStat = fs.statSync(partialPath);
  if (copiedStat.size !== stat.size) {
    fs.unlinkSync(partialPath);
    throw new Error(`Drive copy verification failed: expected ${stat.size} bytes, got ${copiedStat.size} bytes`);
  }

  if (fs.existsSync(destPath)) {
    fs.unlinkSync(destPath);
  }
  fs.renameSync(partialPath, destPath);
  return { sizeBytes: copiedStat.size };
}

/**
 * Optional BitTorrent downloader adapter interface (qBittorrent WebUI / aria2 RPC).
 */
export async function submitBtDownload(
  cfg: AppConfig,
  magnetOrTorrentUrl: string,
  saveDir: string
): Promise<{ accepted: boolean; detail: string }> {
  const { btAdapter, btEndpoint, btUsername, btPassword } = cfg.downloader;
  if (btAdapter === 'none') {
    throw new Error('No BT downloader configured. Enable qBittorrent or aria2 WebUI in Settings to submit magnet links.');
  }

  const endpoint = btEndpoint.replace(/\/+$/, '');
  if (btAdapter === 'qbittorrent') {
    const cookieHeader = await loginQbittorrent(endpoint, btUsername, btPassword);
    const form = new URLSearchParams({ urls: magnetOrTorrentUrl, savepath: saveDir });
    const res = await fetch(`${endpoint}/api/v2/torrents/add`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(cookieHeader ? { Cookie: cookieHeader } : {})
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`qBittorrent rejected request (HTTP ${res.status})`);
    return { accepted: true, detail: 'Submitted to local qBittorrent queue' };
  }

  if (btAdapter === 'aria2') {
    const rpcParams: unknown[] = [];
    if (btPassword) rpcParams.push(`token:${btPassword}`);
    rpcParams.push([magnetOrTorrentUrl], { dir: saveDir });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'personal-cinema', method: 'aria2.addUri', params: rpcParams }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`aria2 RPC rejected request (HTTP ${res.status})`);
    return { accepted: true, detail: 'Submitted to local aria2 queue' };
  }

  throw new Error(`Unsupported BT adapter: ${btAdapter}`);
}

async function loginQbittorrent(endpoint: string, username: string, password: string): Promise<string | null> {
  if (!username && !password) return null;
  const res = await fetch(`${endpoint}/api/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }).toString(),
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`qBittorrent login failed (HTTP ${res.status})`);
  return res.headers.get('set-cookie');
}
