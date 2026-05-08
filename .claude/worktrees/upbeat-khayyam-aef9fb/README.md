# DupeScan

A fast, local-first duplicate file scanner with side-by-side preview and safe (Trash-based) deletion. Runs entirely on your machine — nothing leaves your computer.

![DupeScan screenshot](https://raw.githubusercontent.com/prashanthnaika/dupescan/main/docs/screenshot.png)

## Features

- **Content-based detection** — files are compared by MD5 hash, so renamed or moved copies are still caught
- **Two-phase scan** — groups by file size first, then only hashes same-size files (much faster on large folders)
- **Side-by-side preview** — images, PDFs, text files, video, and audio shown inline
- **Smart keeper suggestions** — the file closest to the root with the cleanest name is suggested to keep
- **Folder exclusions** — protect whole directories (e.g. `node_modules`, `.git`) before or after scanning
- **Safe deletion** — files go to Trash, recoverable until you empty it
- **Reveal in Finder** — jump to any file directly from the UI
- **Live progress** — files found, hash candidates, and hashes computed update in real time

## Requirements

- **Node.js 18+** — [download here](https://nodejs.org) or use [nvm](https://github.com/nvm-sh/nvm)
- **macOS** — the Trash integration and Finder reveal features are macOS-only (the scan itself works cross-platform)

## Quick start

```bash
# 1. Clone
git clone https://github.com/pnaika/dupescan.git
cd dupescan

# 2. Install all dependencies (root + server + client)
npm run install:all
```

### Run as a desktop app (Electron)

```bash
npm run electron:dev
```

This starts the Express server, Vite dev server, and Electron window all at once.

### Build a distributable

```bash
npm run electron:build
```

Outputs a `.dmg` (macOS), `.exe` installer (Windows), or `.AppImage` (Linux) into `release/`.

### Run in the browser instead

**Terminal 1 — backend API:**
```bash
npm run dev:server
```

**Terminal 2 — frontend:**
```bash
npm run dev:client
```

Then open **http://localhost:5173** in your browser.

> The frontend (Vite, port 5173) proxies all `/api/*` requests to the backend (Express, port 5174).

## Usage

1. **Pick a folder** — type a path (e.g. `~/Downloads`) or click a quick-pick suggestion, then click **Scan**
2. **Exclude patterns** — toggle presets (`node_modules`, `.git`, etc.) or add custom folder names/patterns before scanning
3. **Review results** — duplicate sets are sorted by wasted space (largest first). For each set:
   - The suggested keeper is highlighted in green
   - All other copies are pre-selected for deletion
   - Click a checkbox to override any selection
   - Click **Compare** to view two files side-by-side
   - Click **↗** to reveal a file in Finder
4. **Protect folders** — click any folder in the tree to mark it as protected; files inside will be excluded from deletion
5. **Trash selected** — click **Trash** to confirm and move all selected files to Trash
6. **Reclaim space** — empty Trash from Finder when you're certain

## Project structure

```
dupescan/
├── electron/
│   ├── main.js           Electron main process (spawns server, creates window)
│   └── preload.js        Context bridge (platform info)
├── server/
│   ├── index.js          Express API server (scan, delete, preview, reveal)
│   └── package.json
├── client/
│   ├── src/
│   │   ├── api.js                Centralized fetch wrapper
│   │   ├── util.js               Shared utilities (formatBytes, suggestKeeper, …)
│   │   ├── hooks/
│   │   │   ├── useScan.js        Scan state, polling, selection logic
│   │   │   └── useToast.js       Toast notifications
│   │   ├── components/
│   │   │   ├── PickerView.jsx    Folder picker + exclusion config
│   │   │   ├── ScanningView.jsx  Live scan progress
│   │   │   ├── ResultsView.jsx   Results summary + actions
│   │   │   ├── DuplicateSet.jsx  Individual duplicate group
│   │   │   ├── FolderTree.jsx    Folder exclusion tree
│   │   │   ├── PreviewModal.jsx  Side-by-side file preview
│   │   │   └── ui/               Reusable primitives (Button, Checkbox, Toast, …)
│   │   ├── App.jsx               Thin orchestration layer
│   │   └── styles.css            Design tokens + all component styles
│   └── package.json
└── package.json          Root scripts + electron-builder config
```

## API reference

The Express server exposes these endpoints (all on `http://localhost:5174`):

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Returns `{ ok: true, home: "/Users/..." }` |
| `POST` | `/api/scan` | Start a scan; returns `{ scanId }` |
| `GET` | `/api/scan/:id` | Poll scan progress / results |
| `POST` | `/api/delete` | Move files to Trash |
| `GET` | `/api/preview` | Stream a file for preview |
| `GET` | `/api/preview-meta` | File size, dates, extension |
| `POST` | `/api/reveal` | Open file in Finder (`open -R`) |
| `POST` | `/api/pick-folder` | Open native macOS folder picker |

## Tech stack

| Layer | Tech |
|-------|------|
| Frontend | React 18, Vite 5, vanilla CSS (design tokens) |
| Backend | Express, Node.js streams |
| Hashing | `crypto.createHash('md5')` with concurrent workers |
| Safe delete | [`trash`](https://github.com/sindresorhus/trash) (macOS Trash, not `rm`) |
| Fonts | Fraunces (display), Inter (body), JetBrains Mono (paths/code) |

## Notes

- Hidden files and folders (names starting with `.`) are skipped by the walker
- Symlinks are skipped to avoid infinite loops
- Empty (0-byte) files are ignored
- HEIC/HEIF images won't preview in most browsers, but their MD5 hash is still verified
- Scan results are kept in memory on the server; restart the server to clear them

## License

MIT
