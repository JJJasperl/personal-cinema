# Source & Downloader Adapter Specification

Personal Cinema does not bundle or scrape unauthorized media websites. Instead, it exposes a clean, documented adapter schema so you can connect open-licensed catalogs or authorized feeds you control.

## 1. Configuration Files

- Public template: `sources.example.json`
- Private local config: `sources.local.json` (gitignored, editable in the Settings UI)

## 2. Provider Types

### `builtin-blender`
Built-in Blender Foundation Open Movies catalog (CC BY), providing real 4K and 1080p releases for zero-config end-to-end testing.

### `http-json`
Performs a `GET` request to your configured endpoint using URL placeholders:
- `{query}` — movie title (URL-encoded)
- `{originalTitle}` — original title (URL-encoded)
- `{year}` — release year
- `{tmdbId}` — TMDB movie ID

Expected JSON response (either an array or `{ "items": [...] }`):

```json
{
  "items": [
    {
      "id": "unique-release-id",
      "title": "Movie.Title.2025.2160p.HDR.Subtitled",
      "resolution": "4K",
      "resolutionLabel": "4K (2160p)",
      "audio": "English DDP 5.1",
      "hasChineseSub": true,
      "subtitleLabel": "Subtitles Included",
      "hdr": "HDR10",
      "sizeBytes": 16500000000,
      "ingestType": "http",
      "downloadUrl": "https://example.com/authorized/movie.mkv",
      "subtitleUrl": "https://example.com/authorized/movie.srt",
      "fileExt": ".mkv",
      "notes": "Optional notes"
    }
  ]
}
```

### `local-json`
Reads a local JSON file (e.g. `./my-catalog.local.json`) with the same `items` structure, plus optional `matchTitle` and `tmdbId` fields for filtering.

## 3. Optional BT Downloader Adapter

Configure under **Settings → BT Downloader Adapter** (stored in `config.local.json`):

- `btAdapter`: `"none"` | `"qbittorrent"` | `"aria2"`
- `btEndpoint`: e.g. `http://127.0.0.1:8080` (qBittorrent WebUI) or `http://127.0.0.1:6800/jsonrpc` (aria2)
