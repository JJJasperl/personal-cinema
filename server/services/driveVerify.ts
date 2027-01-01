import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../types.js';

export function checkDriveMount(driveMoviesDir: string): { ok: boolean; message: string } {
  if (!driveMoviesDir.trim()) {
    return { ok: false, message: 'Google Drive Movies directory is not configured' };
  }
  try {
    const stat = fs.statSync(driveMoviesDir);
    if (!stat.isDirectory()) {
      return { ok: false, message: `Configured path is not a directory: ${driveMoviesDir}` };
    }
    return { ok: true, message: 'Google Drive Movies directory is mounted' };
  } catch {
    return {
      ok: false,
      message: `Movies directory not found (ensure Google Drive for desktop is mounted): ${driveMoviesDir}`
    };
  }
}

export async function verifyDriveFileSynced(
  cfg: AppConfig,
  filePath: string,
  expectedSize: number
): Promise<{ verified: boolean; cloudChecked: boolean; detail: string }> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Target file missing from Drive directory: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (stat.size !== expectedSize) {
    throw new Error(`Drive file size mismatch: expected ${expectedSize} bytes, got ${stat.size} bytes`);
  }

  if (!cfg.storage.verifyCloudSync) {
    return {
      verified: true,
      cloudChecked: false,
      detail: 'Drive file verified locally (Google Drive desktop handles background cloud sync)'
    };
  }

  const token = cfg.storage.driveApiToken.trim();
  if (!token) {
    return {
      verified: true,
      cloudChecked: false,
      detail: 'Cloud verification enabled without a Drive API token; proceeding on local Drive readiness'
    };
  }

  const fileName = path.basename(filePath).replace(/'/g, "\\'");
  const q = encodeURIComponent(`name = '${fileName}' and trashed = false`);
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,size)&pageSize=10`;

  for (let attempt = 0; attempt < 18; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      throw new Error(`Google Drive API verification failed (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { files?: Array<{ id: string; name: string; size?: string }> };
    const hit = (data.files ?? []).find((f) => Number(f.size) === expectedSize);
    if (hit) {
      return { verified: true, cloudChecked: true, detail: `Cloud sync confirmed (${hit.id})` };
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  throw new Error('Timed out waiting for Google Drive cloud sync. Check Drive desktop status and retry.');
}
