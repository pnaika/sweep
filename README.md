# Sweep

A local-first digital cleaner for Mac — duplicate files and Gmail inbox, all from one app. Runs entirely on your machine; nothing leaves your computer except the Gmail API calls you explicitly trigger.

## Features

### File Scanner
- **Content-based detection** — compares files by MD5 hash, so renamed or moved copies are still caught
- **Two-phase scan** — groups by size first, then hashes only same-size files (fast even on large folders)
- **Side-by-side preview** — images, PDFs, text, video, and audio shown inline
- **Smart keeper suggestions** — the file closest to the root with the cleanest name is suggested to keep
- **Folder exclusions** — protect directories (e.g. `node_modules`, `.git`) before or after scanning
- **Safe deletion** — files go to Trash, recoverable until you empty it
- **Reveal in Finder** — jump to any file directly from the UI

### Gmail Cleaner
- **Category selector** — browse Promotions, Social, Updates, or Purchases tabs
- **Cascading date filter** — drill down by Year → Month → Day
- **Sender grouping** — threads grouped by sender with avatars, email counts, and latest date
- **Smart filter** — keyword presets (Newsletters, Shopping, Jobs, etc.) plus AI-powered filtering via Claude
- **Label & Archive** — select a date range, auto-generate a Gmail label, and move matching threads in bulk
- **Bulk trash** — select individual senders or trash an entire filtered set at once

---

## Requirements

- **Node.js 18+** — [download here](https://nodejs.org) or use [nvm](https://github.com/nvm-sh/nvm)
- **macOS** — Trash integration and Finder reveal are macOS-only (the file scanner itself works cross-platform)
- **Google Cloud project** *(Gmail features only)* — see [Gmail setup](#gmail-setup) below
- **Anthropic API key** *(AI smart filter only, optional)* — [get one here](https://console.anthropic.com)

---

## Quick start

```bash
# 1. Clone
git clone https://github.com/pnaika/sweep.git
cd sweep

# 2. Install all dependencies (root + server + client)
npm run install:all
```

### Run in the browser

**Terminal 1 — backend API:**
```bash
npm run dev:server
```

**Terminal 2 — frontend:**
```bash
npm run dev:client
```

Open **http://localhost:5173**. The Vite frontend proxies all `/api/*` requests to the Express backend on port 5174.

### Run as a desktop app (Electron)

```bash
npm run electron:dev
```

Starts the Express server, Vite dev server, and Electron window in one command.

### Build a distributable

```bash
npm run electron:build
```

Outputs a `.dmg` (macOS), `.exe` (Windows), or `.AppImage` (Linux) into `release/`.

---

## Gmail setup

The Gmail cleaner uses Google's OAuth 2.0 flow. You need a Google Cloud project with the Gmail API enabled and an OAuth client ID. This is free and takes about 5 minutes.

### 1. Create a Google Cloud project

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Click **New Project**, give it a name (e.g. `sweep`), and create it

### 2. Enable the Gmail API

1. In your project, go to **APIs & Services → Library**
2. Search for **Gmail API** and click **Enable**

### 3. Create OAuth credentials

1. Go to **APIs & Services → Credentials**
2. Click **Create Credentials → OAuth client ID**
3. If prompted, configure the OAuth consent screen first:
   - Choose **External** (or **Internal** if you use Google Workspace)
   - Fill in the App name (`Sweep`) and your email
   - Under **Scopes**, add: `https://www.googleapis.com/auth/gmail.modify`
   - Add your Gmail address as a **Test user**
4. Back in Credentials, create an **OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URI: `http://localhost:5174/api/gmail/callback`
5. Copy the **Client ID** and **Client Secret**

### 4. Connect in the app

1. Open Sweep and click the **Gmail** tab
2. Paste your Client ID and Client Secret and click **Save**
3. Click **Connect Gmail** — a browser window opens for Google sign-in
4. Authorize the app and you're connected

Credentials are stored locally at `~/.sweep/config.json` — they never leave your machine.

### 5. AI smart filter (optional)

The smart filter can use Claude to classify senders by prompt (e.g. "delete all job alert emails"). To enable it, set your Anthropic API key before starting the server:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
npm run dev:server
```

Without the key, the smart filter still works using keyword presets.

---

## Using the app

### File scanner

1. **Pick a folder** — type a path (e.g. `~/Downloads`) or click a quick-pick, then click **Scan**
2. **Exclude patterns** — toggle presets (`node_modules`, `.git`, etc.) or add custom patterns
3. **Review results** — duplicate groups sorted by wasted space (largest first):
   - Suggested keeper is highlighted in green
   - All other copies are pre-selected for deletion
   - Click checkboxes to override any selection
   - Click **Compare** to preview two files side-by-side
   - Click **↗** to reveal a file in Finder
4. **Trash selected** — click **Trash** to move selected files to Trash (recoverable)

### Gmail cleaner

1. **Select a category** — choose Promotions, Social, Updates, or Purchases
2. **Filter by date** — pick a Year (and optionally Month or Day), then click **Search**
3. **Review senders** — scroll through grouped senders; click any card to select it
4. **Smart filter** — type a description or pick a preset to highlight matching senders; click **Select all N** to select them
5. **Delete** — click **Trash Selected** to move selected threads to Gmail Trash, or **Trash All** to trash the entire filtered set
6. **Label & Archive** — click **Label & Archive** to create a Gmail label and move matching threads into it for organized cleanup later

---

## Project structure

```
sweep/
├── electron/
│   ├── main.js           Electron main process (spawns server, creates window)
│   └── preload.js        Context bridge (platform info)
├── server/
│   ├── index.js          Express API server (scan, Gmail, delete, preview, reveal)
│   └── package.json
├── client/
│   ├── src/
│   │   ├── types/
│   │   │   └── index.ts              Shared TypeScript types
│   │   ├── lib/
│   │   │   ├── api.ts                Typed fetch wrapper for all API calls
│   │   │   └── util.ts               Shared utilities (formatBytes, suggestKeeper…)
│   │   ├── hooks/
│   │   │   ├── useScan.ts            File scan state, polling, selection logic
│   │   │   └── useToast.ts           Toast notifications
│   │   ├── components/
│   │   │   ├── GmailView/
│   │   │   │   ├── index.tsx         Tab orchestration (setup → connect → scanner)
│   │   │   │   ├── ScannerView.tsx   Main Gmail UI (filters, sender list, actions)
│   │   │   │   ├── SenderCard.tsx    Individual sender row with expand/copy
│   │   │   │   ├── SmartFilter.tsx   Keyword + AI filter panel
│   │   │   │   ├── ArchivePanel.tsx  Label & archive date-range modal
│   │   │   │   ├── SetupScreen.tsx   OAuth credential entry
│   │   │   │   ├── ConnectScreen.tsx Connect / disconnect Gmail account
│   │   │   │   └── GmailView.css
│   │   │   ├── PickerView/           Folder picker + exclusion config
│   │   │   ├── ScanningView/         Live scan progress
│   │   │   ├── ResultsView/          Results summary + actions
│   │   │   ├── DuplicateSet/         Individual duplicate group
│   │   │   ├── FolderTree/           Folder exclusion tree
│   │   │   ├── PreviewModal/         Side-by-side file preview
│   │   │   └── ui/                   Reusable primitives (Button, Checkbox, Toast…)
│   │   ├── App.tsx                   Top-level tab switcher
│   │   ├── main.tsx                  React entry point
│   │   └── styles.css                Design tokens + base styles
│   ├── tsconfig.json
│   └── package.json
└── package.json          Root scripts + electron-builder config
```

---

## API reference

All endpoints are on `http://localhost:5174`.

### File scanner

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Health check — returns `{ ok: true, home }` |
| `POST` | `/api/pick-folder` | Open native folder picker dialog |
| `POST` | `/api/scan` | Start a duplicate scan; returns `{ scanId }` |
| `GET` | `/api/scan/:id` | Poll scan progress and results |
| `POST` | `/api/delete` | Move files to Trash |
| `GET` | `/api/preview` | Stream a file for inline preview |
| `GET` | `/api/preview-meta` | File size, dates, MIME type |
| `POST` | `/api/reveal` | Reveal file in Finder (`open -R`) |

### Gmail

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/gmail/status` | Connection status + authenticated user |
| `POST` | `/api/gmail/setup` | Save Google OAuth client ID + secret |
| `GET` | `/api/gmail/auth-url` | Generate Google OAuth consent URL |
| `GET` | `/api/gmail/callback` | OAuth redirect handler (token exchange) |
| `POST` | `/api/gmail/disconnect` | Clear stored tokens |
| `GET` | `/api/gmail/threads` | List threads (`?year=&month=&day=&category=&pageToken=`) |
| `POST` | `/api/gmail/trash` | Move thread IDs to Gmail Trash |
| `POST` | `/api/gmail/archive` | Create label and move threads into it |
| `POST` | `/api/gmail/smart-filter` | Claude AI sender classification |

---

## Tech stack

| Layer | Tech |
|-------|------|
| Frontend | React 18, TypeScript, Vite 5, vanilla CSS (design tokens) |
| Backend | Node.js, Express |
| Hashing | `crypto.createHash('md5')` with concurrent workers |
| Safe delete | [`trash`](https://github.com/sindresorhus/trash) (macOS Trash, not `rm`) |
| Gmail | Google OAuth 2.0, Gmail REST API |
| AI filter | Anthropic Claude (claude-haiku-4-5), optional |
| Fonts | Fraunces (display), Inter (body), JetBrains Mono (mono) |

---

## Notes

- Hidden files and folders (names starting with `.`) are skipped by the scanner
- Symlinks are skipped to avoid infinite loops
- Empty (0-byte) files are ignored
- HEIC/HEIF images won't preview in most browsers, but their MD5 hash is still computed
- Gmail credentials are stored at `~/.sweep/config.json` on your machine — never transmitted anywhere
- Gmail's `category:social` / `category:promotions` etc. only includes emails Gmail auto-categorized; manually filtered emails or those that skipped the inbox may not appear

## License

MIT
