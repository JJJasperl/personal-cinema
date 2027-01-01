# Personal Cinema

A lightweight, self-hosted web curation & ingest deck for your home 4K/1080p movie library. **Personal Cinema** handles movie discovery, wishlist management, release selection, watched-folder auto-ingest, and Google Drive organization — while **Jellyfin** handles metadata scraping and Direct Play on your living-room TV.

> **Privacy-first by design:** All API keys, local paths, custom source feeds, SQLite state, and media folders live exclusively in `.gitignore`-isolated local files (`config.local.json`, `sources.local.json`, `data/`, `Inbox/`).

---

## Screenshots

### Home Poster Wall (In Library + Wishlist)
![Home Poster Wall](docs/screenshots/home-poster-wall.png)

### Two-Step Search & Release Version Picker
![Version Picker](docs/screenshots/version-picker.png)

### Watched Inbox Auto-Ingest
![Watched Inbox](docs/screenshots/inbox-watcher.png)

---

## Features

- **Live Jellyfin Poster Wall** — Syncs directly with your Jellyfin library (including Jellyfin 12+ `MediaBrowser Token` auth), displaying `4K` / `1080p` badges, multi-version counts, and one-click links to open titles in Jellyfin. Read-only for file deletion to protect large media files.
- **Local Wishlist (SQLite)** — Manage your watch queue right in the web UI using Node's built-in `node:sqlite` (zero native C++ build dependencies). One-click TMDB poster refresh upgrades wishlist items to high-res official artwork.
- **Two-Step Movie Search & Release Filtering** — Powered by **TMDB API** (with a built-in demo catalog when no key is configured):
  1. Disambiguate movies by poster and release year (e.g. *Zootopia* 2016 vs. *Zootopia 2* 2025).
  2. Filter candidate releases by **`All / 4K / 1080p`** with resolution, HDR, audio, subtitle, size, and source badges.
- **Subtitle Policy Gate** — Releases missing required subtitle metadata automatically disable one-click ingest in both the UI and backend API.
- **Watched Inbox Auto-Ingest (`Inbox/`)** — Drop finished movies and `.srt` subtitles into the local `Inbox/` folder. Personal Cinema ignores in-progress downloads (`.!qB`, `.part`, `.crdownload`, `.tmp`), waits for file stability, parses title/year/4K/HDR/subtitles, enriches via TMDB, atomically copies to Google Drive, and triggers Jellyfin scan — without ever deleting your original files.
- **Multi-Version Coexistence & Deduplication** — Follows Jellyfin multi-version naming (`Title (Year) - 1080p.ext`, `Title (Year) - 4K.ext`) in a shared folder and automatically skips identical byte-size duplicates.
- **Crash & Reboot Safe** — Ingest jobs persist in SQLite (`queued → downloading → copying_to_drive → verifying_sync → scanning_jellyfin → completed`). Any job interrupted by shutdown resumes cleanly as **Interrupted** with one-click **Retry**.
- **Pluggable Source & Downloader Interfaces** — Ships with open-licensed Blender Open Movies (CC BY) plus standard `http-json` / `local-json` provider adapters and optional `qBittorrent` / `aria2` WebUI hooks.

---

## Requirements

- **Node.js >= 22.5** (uses built-in `node:sqlite`)
- **Jellyfin Server** (local portable install, Docker, or NAS)
- **Google Drive for Desktop** (or any mounted local / cloud library directory)

---

## Quick Start

### 1. Install & Build

```bash
npm install
npm --prefix web install
npm run build
```

### 2. Run

- **Command line:**
  ```bash
  npm start
  ```
- **Windows one-click launcher:** double-click `Cinema.cmd` (starts a local portable Jellyfin if present in `jellyfin/`, launches Personal Cinema on `http://127.0.0.1:8098`, and opens your browser).

### 3. Configure in Settings

Open **`http://127.0.0.1:8098`** and click **Settings** in the top navigation bar (saved locally to gitignored `config.local.json` and `sources.local.json`):

1. **Jellyfin Server** — Enter your Jellyfin URL (e.g. `http://127.0.0.1:8096`), target library name (e.g. `Drive 4K`), and an API key created under *Jellyfin Dashboard → Advanced → API Keys*.
2. **Google Drive Movies Directory** — Point to your mounted Drive movies path (e.g. `G:\My Drive\Personal Cinema\Movies`).
3. **TMDB API Key (Optional)** — Paste a free TMDB v3 API Key or v4 Read Access Token and click **Test Connection** to unlock full catalog search and official posters.
4. **Watched Inbox & Custom Sources (Optional)** — Toggle automatic Inbox ingest or attach authorized JSON/HTTP source feeds.

---

## TV Playback (Jellyfin for Android TV)

1. Keep your Jellyfin host and TV on the same home LAN (no public port forwarding required).
2. Install **Jellyfin for Android TV** on your TV, connect to `http://<your-lan-ip>:8096`, and pair via **Quick Connect**.
3. Any 4K/1080p film marked **Completed** in Personal Cinema is immediately available for Direct Play on your TV.

---

## Development & Testing

```bash
# Run backend unit tests (subtitle gate, multi-version naming, deduplication,
# temp cleanup, restart recovery, custom JSON provider, Inbox watcher)
npm test

# Type-check server and frontend
npm run typecheck

# Run dev servers
npm run dev:server
npm run dev:web
```

---

## Documentation

- [System Architecture & Ingest State Machine](docs/ARCHITECTURE.md)
- [Pluggable Source & BT Downloader Adapter Spec](docs/SOURCE_ADAPTER.md)

## License

[MIT](LICENSE)
