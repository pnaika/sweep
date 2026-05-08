import express from 'express';
import cors from 'cors';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn } from 'child_process';

const app = express();
const PORT = process.env.PORT || 5174;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// --- Helpers ---

function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

async function* walk(dir, { skipHidden = true } = {}) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }
  for (const entry of entries) {
    if (skipHidden && entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      yield* walk(full, { skipHidden });
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

// --- In-memory progress tracking ---
const scans = new Map();

function newScanId() {
  return crypto.randomBytes(8).toString('hex');
}

// --- Routes ---

app.get('/api/health', (req, res) => {
  res.json({ ok: true, home: os.homedir() });
});

// Validate that a folder exists and is readable
app.post('/api/validate-folder', async (req, res) => {
  const folder = expandHome(req.body.folder);
  if (!folder) return res.status(400).json({ error: 'Folder is required' });
  try {
    const stat = await fsp.stat(folder);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'Path is not a directory' });
    }
    await fsp.access(folder, fs.constants.R_OK);
    res.json({ ok: true, resolved: folder });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Start a scan — returns immediately with a scanId. Client polls /api/scan/:id.
app.post('/api/scan', async (req, res) => {
  const folder = expandHome(req.body.folder);
  const skipPatterns = req.body.skipPatterns || [];
  if (!folder) return res.status(400).json({ error: 'Folder is required' });

  try {
    const stat = await fsp.stat(folder);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'Not a directory' });
    }
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const id = newScanId();
  const state = {
    id,
    folder,
    status: 'scanning',
    phase: 'enumerating',
    filesFound: 0,
    filesHashed: 0,
    candidates: 0,
    duplicateSets: [],
    error: null,
    startedAt: Date.now(),
  };
  scans.set(id, state);

  // Run the scan in the background
  runScan(state, skipPatterns).catch((err) => {
    state.status = 'error';
    state.error = err.message;
  });

  res.json({ scanId: id });
});

async function runScan(state, skipPatterns) {
  const sizeMap = new Map(); // size -> [{ path, size }]

  // Phase 1: enumerate files and group by size
  for await (const file of walk(state.folder)) {
    if (skipPatterns.some((p) => file.includes(p))) continue;
    try {
      const s = await fsp.stat(file);
      if (s.size === 0) continue; // skip empty files
      state.filesFound++;
      const arr = sizeMap.get(s.size) || [];
      arr.push({ path: file, size: s.size });
      sizeMap.set(s.size, arr);
    } catch {
      // ignore
    }
  }

  // Phase 2: hash only files where size collides
  state.phase = 'hashing';
  const candidates = [];
  for (const arr of sizeMap.values()) {
    if (arr.length > 1) candidates.push(...arr);
  }
  state.candidates = candidates.length;

  const hashMap = new Map(); // hash -> [{ path, size }]
  // Hash with limited concurrency
  const CONCURRENCY = 4;
  let idx = 0;
  async function worker() {
    while (idx < candidates.length) {
      const i = idx++;
      const f = candidates[i];
      try {
        const h = await hashFile(f.path);
        const arr = hashMap.get(h) || [];
        arr.push(f);
        hashMap.set(h, arr);
      } catch {
        // ignore unreadable files
      }
      state.filesHashed++;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // Phase 3: build duplicate sets
  const sets = [];
  for (const [hash, files] of hashMap.entries()) {
    if (files.length > 1) {
      sets.push({
        hash,
        size: files[0].size,
        files: files.map((f) => ({
          path: f.path,
          name: path.basename(f.path),
          dir: path.dirname(f.path),
        })),
      });
    }
  }
  // Sort by wasted space (size * (count-1)) descending
  sets.sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1));

  state.duplicateSets = sets;
  state.status = 'complete';
  state.finishedAt = Date.now();
}

app.get('/api/scan/:id', (req, res) => {
  const state = scans.get(req.params.id);
  if (!state) return res.status(404).json({ error: 'Scan not found' });
  // For "scanning" responses, omit the duplicateSets array (it's empty anyway)
  if (state.status === 'scanning') {
    const { duplicateSets, ...rest } = state;
    return res.json(rest);
  }
  res.json(state);
});

// Preview file metadata
app.get('/api/preview-meta', async (req, res) => {
  const filePath = req.query.path;
  if (!filePath) return res.status(400).json({ error: 'path required' });
  try {
    const stat = await fsp.stat(filePath);
    res.json({
      path: filePath,
      name: path.basename(filePath),
      size: stat.size,
      modified: stat.mtime,
      created: stat.birthtime,
      ext: path.extname(filePath).toLowerCase(),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Stream the actual file content (for previewing images, PDFs, text)
app.get('/api/preview', (req, res) => {
  const filePath = req.query.path;
  if (!filePath) return res.status(400).json({ error: 'path required' });
  fs.stat(filePath, (err, stat) => {
    if (err) return res.status(404).json({ error: 'File not found' });
    if (!stat.isFile()) return res.status(400).json({ error: 'Not a file' });
    const ext = path.extname(filePath).toLowerCase();
    const contentTypes = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.bmp': 'image/bmp',
      '.heic': 'image/heic',
      '.heif': 'image/heif',
      '.pdf': 'application/pdf',
      '.txt': 'text/plain; charset=utf-8',
      '.md': 'text/plain; charset=utf-8',
      '.json': 'application/json',
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
    };
    res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(filePath).pipe(res);
  });
});

// Open native macOS folder picker (Finder "Choose Folder" dialog)
app.post('/api/pick-folder', (req, res) => {
  if (process.platform !== 'darwin') {
    return res.status(400).json({ error: 'Folder picker is macOS only' });
  }
  const script = 'POSIX path of (choose folder with prompt "Select a folder to scan")';
  const proc = spawn('osascript', ['-e', script]);
  let stdout = '';
  let stderr = '';
  proc.stdout.on('data', (d) => (stdout += d));
  proc.stderr.on('data', (d) => (stderr += d));
  proc.on('close', (code) => {
    if (code !== 0) {
      // Most common reason: user clicked Cancel
      return res.json({ cancelled: true });
    }
    const folder = stdout.trim().replace(/\/$/, '');
    res.json({ folder });
  });
});

// Reveal in Finder (macOS only)
app.post('/api/reveal', (req, res) => {
  const filePath = req.body.path;
  if (!filePath) return res.status(400).json({ error: 'path required' });
  if (process.platform !== 'darwin') {
    return res.status(400).json({ error: 'Reveal in Finder is macOS only' });
  }
  spawn('open', ['-R', filePath]);
  res.json({ ok: true });
});

// Move files to Trash — SAFE delete (recoverable from Finder)
app.post('/api/delete', async (req, res) => {
  const paths = req.body.paths;
  if (!Array.isArray(paths) || paths.length === 0) {
    return res.status(400).json({ error: 'paths array required' });
  }

  // Dynamic import because `trash` is ESM-only and depends on platform
  const { default: trash } = await import('trash');

  const results = [];
  for (const p of paths) {
    try {
      await trash(p);
      results.push({ path: p, ok: true });
    } catch (err) {
      results.push({ path: p, ok: false, error: err.message });
    }
  }
  res.json({ results });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  DupeScan server running at http://127.0.0.1:${PORT}`);
  console.log(`  Open the client at http://localhost:5173\n`);
});
