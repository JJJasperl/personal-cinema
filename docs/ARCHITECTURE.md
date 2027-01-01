# System Architecture

## 1. Component Overview

```text
[Web UI (React + Vite)]
        │  REST API (127.0.0.1:8098)
        ▼
[Personal Cinema Server (Node.js + TypeScript + node:sqlite)]
   ├── TMDB Client / Demo Catalog     → Step 1: Movie disambiguation, metadata & posters
   ├── Source Providers (Pluggable)   → Step 2: Candidate release lookup (JSON / HTTP / Built-in)
   ├── Watched Inbox Watcher          → Filename parser, stability check & automatic ingest
   ├── Ingest Pipeline (SQLite)       → Download, atomic Drive write, sync verify, Jellyfin scan
   └── Jellyfin Bridge (REST)         → Live poster wall, scan trigger, index confirmation
        │
        ▼
[Google Drive Movies Folder]  ◄──reads──  [Jellyfin Server]  ──Direct Play──►  [Living-Room TV]
```

## 2. Ingest State Machine

All jobs are persisted in `data/personal-cinema.db` (`ingest_jobs` table):

```text
queued
  └─► downloading        (HTTP direct download into tmp-ingest/; skipped for local files)
        └─► copying_to_drive   (Atomic .partial write + rename; skips identical-size duplicates)
              └─► verifying_sync     (Verifies Drive file bytes; optional Drive v3 API cloud check)
                    └─► scanning_jellyfin  (POST /Library/Refresh + polls until indexed)
                          └─► completed    (Cleans tmp-ingest/ only; never deletes user source files)
```

- **Shutdown Recovery**: On boot, `markActiveJobsInterrupted()` marks any in-flight jobs as `interrupted` so nothing auto-downloads unexpectedly on startup; users can resume any job with one click.
- **Delete Safety**: The web UI treats Jellyfin's library as read-only for deletion to prevent accidental removal of large 4K masters.

## 3. Jellyfin Multi-Version Organization

```text
<DriveMoviesDir>/
  └── Tears of Steel (2012)/
        ├── Tears of Steel (2012) - 4K.mov
        ├── Tears of Steel (2012) - 4K.zh.srt
        ├── Tears of Steel (2012) - 1080p.mov
        └── Tears of Steel (2012) - 1080p.zh.srt
```

When a folder for `OriginalTitle (Year)` or `Title (Year)` already exists in Drive, new quality versions are placed into that same directory so Jellyfin groups them as selectable versions of the same movie.
