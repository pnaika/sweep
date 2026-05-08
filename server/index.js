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

// ─── Gmail OAuth ────────────────────────────────────────────────────────────

const SWEEP_CONFIG_PATH = path.join(os.homedir(), '.sweep', 'config.json');
const GMAIL_REDIRECT_URI = `http://localhost:${PORT}/api/gmail/callback`;
const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
].join(' ');

let gmailCreds = { clientId: '', clientSecret: '' };
let gmailTokens = null; // { access_token, refresh_token, expiry }
let gmailUser = null;   // { email, name, picture }

async function loadSweepConfig() {
  try {
    const raw = await fsp.readFile(SWEEP_CONFIG_PATH, 'utf8');
    const cfg = JSON.parse(raw);
    if (cfg.gmail?.credentials) gmailCreds = cfg.gmail.credentials;
    if (cfg.gmail?.tokens)      gmailTokens = cfg.gmail.tokens;
    if (cfg.gmail?.user)        gmailUser = cfg.gmail.user;
  } catch { /* first run */ }
}

async function saveSweepConfig() {
  await fsp.mkdir(path.dirname(SWEEP_CONFIG_PATH), { recursive: true });
  let existing = {};
  try { existing = JSON.parse(await fsp.readFile(SWEEP_CONFIG_PATH, 'utf8')); } catch {}
  existing.gmail = { credentials: gmailCreds, tokens: gmailTokens, user: gmailUser };
  await fsp.writeFile(SWEEP_CONFIG_PATH, JSON.stringify(existing, null, 2));
}

await loadSweepConfig();

// Save Google OAuth credentials (Client ID + Secret)
app.post('/api/gmail/setup', async (req, res) => {
  const { clientId, clientSecret } = req.body;
  if (!clientId || !clientSecret) return res.status(400).json({ error: 'clientId and clientSecret required' });
  gmailCreds = { clientId, clientSecret };
  await saveSweepConfig();
  res.json({ ok: true });
});

app.get('/api/gmail/status', (_req, res) => {
  res.json({
    configured: !!(gmailCreds.clientId && gmailCreds.clientSecret),
    connected: !!gmailTokens,
    user: gmailUser,
  });
});

app.get('/api/gmail/auth-url', (_req, res) => {
  if (!gmailCreds.clientId) return res.status(400).json({ error: 'Gmail not configured' });
  const params = new URLSearchParams({
    client_id: gmailCreds.clientId,
    redirect_uri: GMAIL_REDIRECT_URI,
    response_type: 'code',
    scope: GMAIL_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
});

app.get('/api/gmail/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error || !code) {
    return res.send('<html><body style="font-family:sans-serif;padding:40px"><h2>Authorization failed.</h2><p>You can close this tab.</p></body></html>');
  }
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: gmailCreds.clientId,
        client_secret: gmailCreds.clientSecret,
        redirect_uri: GMAIL_REDIRECT_URI,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (tokens.error) throw new Error(tokens.error_description || tokens.error);

    gmailTokens = {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expiry: Date.now() + tokens.expires_in * 1000,
    };

    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${gmailTokens.access_token}` },
    });
    gmailUser = await userRes.json();
    await saveSweepConfig();

    res.send('<html><body style="font-family:sans-serif;padding:40px;background:#0e0f12;color:#e8e6df"><h2 style="color:#d4a648">Gmail connected!</h2><p>You can close this tab and return to Sweep.</p><script>setTimeout(()=>window.close(),1500)</script></body></html>');
  } catch (err) {
    res.send(`<html><body style="font-family:sans-serif;padding:40px"><h2>Error</h2><p>${err.message}</p><p>You can close this tab.</p></body></html>`);
  }
});

app.post('/api/gmail/disconnect', async (_req, res) => {
  gmailTokens = null;
  gmailUser = null;
  await saveSweepConfig();
  res.json({ ok: true });
});

async function getGmailToken() {
  if (!gmailTokens) throw new Error('Not connected to Gmail');
  if (Date.now() < gmailTokens.expiry - 60_000) return gmailTokens.access_token;

  // Refresh expired token
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: gmailTokens.refresh_token,
      client_id: gmailCreds.clientId,
      client_secret: gmailCreds.clientSecret,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error_description || data.error);
  gmailTokens.access_token = data.access_token;
  gmailTokens.expiry = Date.now() + data.expires_in * 1000;
  await saveSweepConfig();
  return gmailTokens.access_token;
}

app.get('/api/gmail/threads', async (req, res) => {
  try {
    const authToken = await getGmailToken();
    const VALID_CATS = new Set(['promotions','social','updates','purchases','forums']);
    const cat = VALID_CATS.has(req.query.category) ? req.query.category : 'promotions';
    const { pageToken, year } = req.query;

    const fetchOneMeta = async (id) => {
      const url = `https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Sender&metadataHeaders=Reply-To`;
      const r = await fetch(url, { headers: { Authorization: `Bearer ${authToken}` } });
      return r.json();
    };

    const fetchMetadata = async (threadIds) => {
      // Fetch in batches of 8; retry individual failures once after a short delay
      const BATCH = 8;
      const results = [];
      for (let i = 0; i < threadIds.length; i += BATCH) {
        const batch = threadIds.slice(i, i + BATCH);
        const fetched = await Promise.all(batch.map(id => fetchOneMeta(id)));
        const failed = batch.filter((id, idx) => fetched[idx].error || !fetched[idx].messages?.length);
        if (failed.length) {
          await new Promise(r => setTimeout(r, 300));
          const retried = await Promise.all(failed.map(id => fetchOneMeta(id)));
          failed.forEach((id, idx) => {
            const pos = batch.indexOf(id);
            fetched[pos] = retried[idx];
          });
        }
        results.push(...fetched);
        // Small pause between batches to avoid rate-limiting on large sets
        if (i + BATCH < threadIds.length) await new Promise(r => setTimeout(r, 50));
      }
      return results;
    };

    const normalize = (threads) => threads
      .filter(t => t.messages?.length > 0 && !t.error)   // skip failed/rate-limited fetches
      .map(t => {
        const msg = t.messages[0];
        const headers = msg?.payload?.headers || [];
        const h = (name) => headers.find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';
        const from    = h('From') || h('Sender') || h('Reply-To') || '';
        const subject = h('Subject') || '';
        const date    = msg?.internalDate ? new Date(Number(msg.internalDate)).toISOString() : null;
        return { id: t.id, from, subject, snippet: msg?.snippet || '', date };
      });

    if (year) {
      // Fetch ALL threads for the given period, paginating through all pages
      const y = parseInt(year);
      const m = req.query.month ? parseInt(req.query.month) : null;
      const d = req.query.day   ? parseInt(req.query.day)   : null;

      let after, before;
      if (m && d) {
        const end = new Date(y, m - 1, d + 1);
        after  = `${y}/${String(m).padStart(2,'0')}/${String(d).padStart(2,'0')}`;
        before = `${end.getFullYear()}/${String(end.getMonth()+1).padStart(2,'0')}/${String(end.getDate()).padStart(2,'0')}`;
      } else if (m) {
        const nextM = m === 12 ? 1 : m + 1;
        const nextY = m === 12 ? y + 1 : y;
        after  = `${y}/${String(m).padStart(2,'0')}/01`;
        before = `${nextY}/${String(nextM).padStart(2,'0')}/01`;
      } else {
        after  = `${y}/01/01`;
        before = `${y + 1}/01/01`;
      }
      const q = `category:${cat} after:${after} before:${before}`;
      console.log(`[gmail/threads] query: ${q}`);
      const allIds = [];
      let nextPt = null;
      do {
        const ptParam = nextPt ? `&pageToken=${nextPt}` : '';
        const listRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${encodeURIComponent(q)}&maxResults=500${ptParam}`,
          { headers: { Authorization: `Bearer ${authToken}` } }
        );
        const listData = await listRes.json();
        if (listData.error) throw new Error(listData.error.message);
        console.log(`[gmail/threads] page ids=${listData.threads?.length ?? 0} estimate=${listData.resultSizeEstimate} hasMore=${!!listData.nextPageToken}`);
        allIds.push(...(listData.threads || []).map(t => t.id));
        nextPt = listData.nextPageToken || null;
      } while (nextPt);

      const threads = await fetchMetadata(allIds);
      res.json({ threads: normalize(threads), nextPageToken: null, total: allIds.length });
    } else {
      // Paginated scan — 100 per page
      const ptParam = pageToken ? `&pageToken=${pageToken}` : '';
      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=category:${cat}&maxResults=100${ptParam}`,
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      const listData = await listRes.json();
      if (listData.error) throw new Error(listData.error.message);
      const threadIds = (listData.threads || []).map(t => t.id);
      const threads = await fetchMetadata(threadIds);
      res.json({ threads: normalize(threads), nextPageToken: listData.nextPageToken || null });
    }
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/gmail/trash', async (req, res) => {
  const { threadIds } = req.body;
  if (!Array.isArray(threadIds) || !threadIds.length) {
    return res.status(400).json({ error: 'threadIds array required' });
  }
  try {
    const token = await getGmailToken();
    const results = await Promise.all(
      threadIds.map(id =>
        fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}/trash`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).then(r => ({ id, ok: r.ok }))
      )
    );
    res.json({ results });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ─── Label & Archive ─────────────────────────────────────────────────────────

app.post('/api/gmail/archive', async (req, res) => {
  try {
    const authToken = await getGmailToken();
    const VALID_CATS = new Set(['promotions','social','updates','purchases','forums']);
    const { fromYear, fromMonth, fromDay, toYear, toMonth, toDay, labelName, category } = req.body;
    const cat = VALID_CATS.has(category) ? category : 'promotions';
    if (!fromYear || !toYear || !labelName) {
      return res.status(400).json({ error: 'fromYear, toYear, labelName required' });
    }

    const pad = n => String(n).padStart(2, '0');
    const after = `${fromYear}/${pad(fromMonth || 1)}/${pad(fromDay || 1)}`;

    let before;
    if (toDay && toMonth) {
      const next = new Date(Number(toYear), Number(toMonth) - 1, Number(toDay) + 1);
      before = `${next.getFullYear()}/${pad(next.getMonth() + 1)}/${pad(next.getDate())}`;
    } else if (toMonth) {
      const nm = Number(toMonth) === 12 ? 1 : Number(toMonth) + 1;
      const ny = Number(toMonth) === 12 ? Number(toYear) + 1 : Number(toYear);
      before = `${ny}/${pad(nm)}/01`;
    } else {
      before = `${Number(toYear) + 1}/01/01`;
    }

    // Collect all thread IDs in range
    const q = `category:${cat} after:${after} before:${before}`;
    const allIds = [];
    let nextPt = null;
    do {
      const ptParam = nextPt ? `&pageToken=${nextPt}` : '';
      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/threads?q=${encodeURIComponent(q)}&maxResults=500${ptParam}`,
        { headers: { Authorization: `Bearer ${authToken}` } }
      );
      const listData = await listRes.json();
      if (listData.error) throw new Error(listData.error.message);
      allIds.push(...(listData.threads || []).map(t => t.id));
      nextPt = listData.nextPageToken || null;
    } while (nextPt);

    if (allIds.length === 0) return res.json({ moved: 0, labelId: null, labelName });

    // Find or create label
    const labelsRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/labels',
      { headers: { Authorization: `Bearer ${authToken}` } });
    const { labels = [] } = await labelsRes.json();
    let label = labels.find(l => l.name === labelName);

    if (!label) {
      const cr = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/labels', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: labelName, labelListVisibility: 'labelShow', messageListVisibility: 'show' }),
      });
      label = await cr.json();
      if (label.error) throw new Error(label.error.message);
    }

    // Apply label in batches of 1000
    for (let i = 0; i < allIds.length; i += 1000) {
      await fetch('https://gmail.googleapis.com/gmail/v1/users/me/threads/batchModify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: allIds.slice(i, i + 1000), addLabelIds: [label.id] }),
      });
    }

    res.json({ moved: allIds.length, labelId: label.id, labelName: label.name });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ─── AI Smart Filter ──────────────────────────────────────────────────────────

app.post('/api/gmail/smart-filter', async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(400).json({ error: 'ANTHROPIC_API_KEY not set on server' });

  try {
    const { senders, prompt } = req.body;
    if (!senders?.length || !prompt) return res.status(400).json({ error: 'senders and prompt required' });

    const list = senders.slice(0, 400).map((s, i) =>
      `${i + 1}. ${s.from || '(unknown)'} | ${s.subject || '(no subject)'} | ${s.count} emails`
    ).join('\n');

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 512,
        messages: [{
          role: 'user',
          content: `Identify promotional email senders matching: "${prompt}"\n\nReturn ONLY a JSON array of matching 1-based line numbers. Example: [1,4,7]\n\n${list}`,
        }],
      }),
    });

    const data = await r.json();
    if (data.error) throw new Error(data.error.message);
    const text = data.content?.[0]?.text || '[]';
    const match = text.match(/\[[\d,\s]*\]/);
    res.json({ matchingIndices: match ? JSON.parse(match[0]) : [] });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ─── Start ───────────────────────────────────────────────────────────────────

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Sweep server running at http://127.0.0.1:${PORT}`);
  console.log(`  Open the client at http://localhost:5173\n`);
});
