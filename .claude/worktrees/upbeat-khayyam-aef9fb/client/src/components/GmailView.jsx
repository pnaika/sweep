import { useState, useCallback } from 'react';

const GMAIL_MCP_URL = 'https://gmailmcp.googleapis.com/mcp/v1';

function parseSender(from) {
  if (!from) return { name: '', email: '' };
  const match = from.match(/^"?([^"<]*?)"?\s*<([^>]+)>/);
  if (match) return { name: match[1].trim(), email: match[2].trim().toLowerCase() };
  const isEmail = from.includes('@');
  return { name: isEmail ? '' : from, email: isEmail ? from.trim().toLowerCase() : '' };
}

function groupBySender(threads) {
  const map = {};
  for (const t of threads) {
    const msg = t.messages?.[0];
    if (!msg) continue;
    const from = msg.from || msg.sender;
    if (!from || from.trim() === '') continue;
    if (!map[from]) map[from] = { from, threads: [], subject: msg.subject || '(no subject)' };
    map[from].threads.push(t);
  }
  return Object.values(map).sort((a, b) => b.threads.length - a.threads.length);
}

function mergeGroups(prev, newGroups) {
  const merged = [...prev];
  for (const g of newGroups) {
    const existing = merged.find(e => e.from === g.from);
    if (existing) existing.threads.push(...g.threads);
    else merged.push(g);
  }
  return merged.sort((a, b) => b.threads.length - a.threads.length);
}

function initials(from) {
  const { name, email } = parseSender(from);
  const source = name || email || '?';
  return source.split(/[\s@._-]+/).map(w => w[0]).join('').toUpperCase().slice(0, 2) || '?';
}

function generateMockData() {
  const senders = [
    { from: 'Medium Daily Digest <newsletters@medium.com>', subject: 'Your daily digest is ready', count: 24 },
    { from: 'Amazon Deals <deals@amazon.com>', subject: "Today's deals just for you", count: 18 },
    { from: 'LinkedIn <noreply@linkedin.com>', subject: 'You have 3 new connection suggestions', count: 15 },
    { from: 'Product Hunt <hello@producthunt.com>', subject: 'Product Hunt Daily — Top 5 products', count: 12 },
    { from: 'X (Twitter) <updates@twitter.com>', subject: "See what's happening on X", count: 9 },
    { from: 'Spotify <promotions@spotify.com>', subject: 'Upgrade to Premium — 3 months free', count: 7 },
    { from: 'Duolingo <noreply@duolingo.com>', subject: "Don't break your streak!", count: 6 },
    { from: 'Substack <weekly@substack.com>', subject: 'Weekly roundup from your subscriptions', count: 5 },
  ];
  const groups = senders.map(s => ({
    from: s.from,
    subject: s.subject,
    threads: Array.from({ length: s.count }, (_, i) => ({ id: `mock-${s.from}-${i}` })),
  }));
  return { groups, ids: groups.flatMap(g => g.threads.map(t => t.id)) };
}

export function GmailView() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('sweep_anthropic_key') || '');
  const [keyInput, setKeyInput] = useState('');
  const [showKeySetup, setShowKeySetup] = useState(!localStorage.getItem('sweep_anthropic_key'));

  const [phase, setPhase] = useState('idle');
  const [senderGroups, setSenderGroups] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState(0);
  const [totalThreads, setTotalThreads] = useState(0);
  const [pageToken, setPageToken] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [allThreadIds, setAllThreadIds] = useState([]);
  const [copiedEmail, setCopiedEmail] = useState(null);
  const [isMock, setIsMock] = useState(false);

  const toast = (msg, type = 'info', duration = 3000) => {
    setStatus({ msg, type });
    setTimeout(() => setStatus(null), duration);
  };

  const saveApiKey = () => {
    const key = keyInput.trim();
    if (!key) return;
    localStorage.setItem('sweep_anthropic_key', key);
    setApiKey(key);
    setShowKeySetup(false);
  };

  const fetchPromotions = useCallback(async (token = null) => {
    setPhase('loading');
    try {
      const query = token
        ? `Search Gmail promotions. Call search_threads with query="category:promotions", pageSize=50, pageToken="${token}".`
        : `Search Gmail promotions. Call search_threads with query="category:promotions", pageSize=50.`;

      let messages = [{ role: 'user', content: query }];
      let threads = [];
      let nextToken = null;
      let iterations = 0;

      while (iterations < 5) {
        iterations++;
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-6',
            max_tokens: 4000,
            system: `You are a Gmail assistant. Use the Gmail MCP search_threads tool to find emails.
After getting results, respond ONLY with valid JSON (no markdown):
{"threads":[{"id":"...","subject":"...","sender":"...","snippet":"..."}],"nextPageToken":"...or null"}`,
            messages,
            mcp_servers: [{ type: 'url', url: GMAIL_MCP_URL, name: 'gmail' }],
          }),
        });

        const data = await response.json();
        const content = data.content || [];
        messages.push({ role: 'assistant', content });

        if (data.stop_reason === 'end_turn') {
          for (const block of content) {
            if (block.type === 'text') {
              try {
                const parsed = JSON.parse(block.text.replace(/```json|```/g, '').trim());
                if (parsed.threads) { threads = parsed.threads; nextToken = parsed.nextPageToken || null; }
              } catch {}
            }
          }
          break;
        }

        if (data.stop_reason === 'tool_use') {
          const toolResults = content
            .filter(b => b.type === 'tool_use')
            .map(b => ({ type: 'tool_result', tool_use_id: b.id, content: 'Tool executed via MCP server.' }));
          if (toolResults.length > 0) messages.push({ role: 'user', content: toolResults });
          else break;
        } else break;
      }

      threads = threads.map(t => ({ ...t, from: t.from || t.sender || '', sender: t.sender || t.from || '' }));
      if (!threads.length) throw new Error('No threads returned');

      const groups = groupBySender(threads.map(t => ({
        id: t.id,
        messages: [{ from: t.from || t.sender, sender: t.sender, subject: t.subject }],
      })));

      setSenderGroups(prev => token ? mergeGroups(prev, groups) : groups);
      setAllThreadIds(prev => token ? [...prev, ...threads.map(t => t.id)] : threads.map(t => t.id));
      setTotalThreads(prev => token ? prev + threads.length : threads.length);
      setPageToken(nextToken);
      setHasMore(!!nextToken);
      setIsMock(false);
      setPhase('loaded');
    } catch {
      const mock = generateMockData();
      setSenderGroups(mock.groups);
      setAllThreadIds(mock.ids);
      setTotalThreads(mock.ids.length);
      setIsMock(true);
      setPhase('loaded');
      toast('Preview mode — connect Gmail MCP to manage real emails', 'info', 5000);
    }
  }, [apiKey]);

  const deleteSelected = async () => {
    setShowConfirm(false);
    setPhase('deleting');
    const ids = [...selected];
    let deleted = 0;
    try {
      const batches = [];
      for (let i = 0; i < ids.length; i += 10) batches.push(ids.slice(i, i + 10));

      for (const batch of batches) {
        await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: 'claude-sonnet-4-6',
            max_tokens: 1000,
            system: 'Use Gmail tools to trash threads. Respond ONLY with JSON: {deleted: number, failed: number}',
            messages: [{ role: 'user', content: `Trash these Gmail thread IDs: ${batch.join(', ')}.` }],
            mcp_servers: [{ type: 'url', url: GMAIL_MCP_URL, name: 'gmail' }],
          }),
        });
        deleted += batch.length;
        setProgress(Math.round((deleted / ids.length) * 100));
      }

      setSenderGroups(prev =>
        prev
          .map(g => ({ ...g, threads: g.threads.filter(t => !selected.has(t.id)) }))
          .filter(g => g.threads.length > 0)
      );
      setTotalThreads(prev => prev - deleted);
      setSelected(new Set());
      setPhase('loaded');
      setProgress(0);
      toast(`Moved ${deleted} email${deleted !== 1 ? 's' : ''} to Trash`, 'success', 4000);
    } catch {
      setPhase('loaded');
      setProgress(0);
      toast('Error deleting emails. Try again.', 'error');
    }
  };

  const toggleSender = (group) => {
    const ids = group.threads.map(t => t.id);
    setSelected(prev => {
      const next = new Set(prev);
      const allSel = ids.every(id => next.has(id));
      if (allSel) ids.forEach(id => next.delete(id));
      else ids.forEach(id => next.add(id));
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(selected.size === allThreadIds.length ? new Set() : new Set(allThreadIds));
  };

  const isSenderSelected = (group) => group.threads.every(t => selected.has(t.id));
  const isSenderPartial = (group) => group.threads.some(t => selected.has(t.id)) && !isSenderSelected(group);
  const allSelected = allThreadIds.length > 0 && selected.size === allThreadIds.length;

  const copyEmail = (e, email) => {
    e.stopPropagation();
    navigator.clipboard.writeText(email).then(() => {
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail(null), 2000);
    });
  };

  if (showKeySetup) {
    return (
      <div className="picker" style={{ marginTop: 60 }}>
        <h1>Connect <em>Gmail</em></h1>
        <p>Enter your Anthropic API key to scan and clean promotional emails. Your key is stored locally and never sent anywhere except the Anthropic API.</p>
        <div className="picker-form">
          <input
            className="picker-input"
            type="password"
            placeholder="sk-ant-..."
            value={keyInput}
            onChange={e => setKeyInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && saveApiKey()}
            autoFocus
          />
          <button className="picker-btn" onClick={saveApiKey} disabled={!keyInput.trim()}>
            Save Key
          </button>
        </div>
        {apiKey && (
          <div style={{ marginTop: 16 }}>
            <button className="btn btn-ghost" onClick={() => setShowKeySetup(false)}>← Back</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="gmail-view">
      <div className="gmail-header-row">
        <div>
          <h2 className="gmail-title">Promo<em>Clean</em></h2>
          <p className="gmail-subtitle">Scan, select, and bulk-delete promotional emails by sender.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {isMock && <span className="gmail-mock-badge">Preview mode</span>}
          <button className="btn btn-ghost" onClick={() => setShowKeySetup(true)}>API Key</button>
        </div>
      </div>

      {phase === 'idle' && (
        <button className="btn btn-primary" onClick={() => fetchPromotions()}>
          Scan Promotions
        </button>
      )}

      {phase === 'loading' && (
        <div className="gmail-loading">
          <span className="spinner" /> Scanning your inbox for promotions…
        </div>
      )}

      {(phase === 'loaded' || phase === 'deleting') && (
        <>
          <div className="gmail-stats">
            <div className="gmail-stat">
              <div className="gmail-stat-num">{totalThreads}</div>
              <div className="gmail-stat-label">Promo Emails</div>
            </div>
            <div className="gmail-stat">
              <div className="gmail-stat-num">{senderGroups.length}</div>
              <div className="gmail-stat-label">Senders</div>
            </div>
            <div className="gmail-stat">
              <div className={`gmail-stat-num ${selected.size > 0 ? 'danger' : ''}`}>{selected.size}</div>
              <div className="gmail-stat-label">Selected</div>
            </div>
          </div>

          {phase === 'deleting' && (
            <div className="gmail-progress-bar">
              <div className="gmail-progress-fill" style={{ width: `${progress}%` }} />
            </div>
          )}

          <div className="gmail-action-bar">
            <div className="gmail-action-info">
              {selected.size > 0
                ? <><strong>{selected.size}</strong> thread{selected.size !== 1 ? 's' : ''} selected</>
                : 'Select senders to delete their emails'}
            </div>
            <button className="btn btn-ghost" onClick={() => fetchPromotions()} disabled={phase === 'deleting'}>
              ↺ Refresh
            </button>
            <button
              className="btn btn-danger"
              disabled={selected.size === 0 || phase === 'deleting'}
              onClick={() => setShowConfirm(true)}
            >
              {phase === 'deleting'
                ? <><span className="spinner" style={{ borderTopColor: '#fff' }} /> Deleting…</>
                : `Trash${selected.size > 0 ? ` ${selected.size}` : ''} selected`}
            </button>
          </div>

          {senderGroups.length > 0 && (
            <div className="gmail-select-all" onClick={toggleAll}>
              <div className={`gmail-check ${allSelected ? 'checked' : ''}`}>
                {allSelected && <Checkmark />}
              </div>
              <span>{allSelected ? 'Deselect all' : `Select all ${totalThreads} emails`}</span>
            </div>
          )}

          <p className="gmail-section-label">Senders ({senderGroups.length})</p>

          <div className="gmail-sender-list">
            {senderGroups.map((group, i) => {
              const sel = isSenderSelected(group);
              const partial = isSenderPartial(group);
              const { name, email } = parseSender(group.from);
              const isCopied = copiedEmail === email;
              return (
                <div
                  key={group.from + i}
                  className={`gmail-sender-card ${sel ? 'selected' : ''}`}
                  onClick={() => toggleSender(group)}
                >
                  <div className={`gmail-check ${sel ? 'checked' : ''}`}>
                    {sel && <Checkmark />}
                    {partial && !sel && <div className="gmail-check-dash" />}
                  </div>
                  <div className="gmail-avatar">{initials(group.from)}</div>
                  <div className="gmail-sender-info">
                    <div className="gmail-sender-name">{name || email || group.from}</div>
                    <div className="gmail-sender-sub">{name && email ? email : group.subject}</div>
                  </div>
                  {email && (
                    <button
                      className={`gmail-copy-btn ${isCopied ? 'copied' : ''}`}
                      onClick={(e) => copyEmail(e, email)}
                    >
                      {isCopied ? '✓ Copied' : 'Copy'}
                    </button>
                  )}
                  <div className="gmail-thread-count">{group.threads.length}</div>
                </div>
              );
            })}

            {senderGroups.length === 0 && (
              <div className="empty" style={{ marginTop: 60 }}>
                <h2>No promotions found</h2>
                <p style={{ marginTop: 8, color: 'var(--text-faint)', fontSize: 14 }}>Your inbox is clean.</p>
              </div>
            )}
          </div>

          {hasMore && (
            <div style={{ textAlign: 'center', marginTop: 20 }}>
              <button className="btn btn-ghost" onClick={() => fetchPromotions(pageToken)} disabled={phase === 'deleting'}>
                Load more emails
              </button>
            </div>
          )}
        </>
      )}

      {showConfirm && (
        <div className="gmail-modal-overlay" onClick={() => setShowConfirm(false)}>
          <div className="confirm-dialog" onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, marginBottom: 12 }}>
              Delete {selected.size} email{selected.size !== 1 ? 's' : ''}?
            </h3>
            <p className="confirm-message">
              This will move <strong>{selected.size} thread{selected.size !== 1 ? 's' : ''}</strong> to Trash.
              You can recover them within 30 days.
            </p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" onClick={() => setShowConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={deleteSelected}>Yes, delete</button>
            </div>
          </div>
        </div>
      )}

      {status && (
        <div className={`toast toast--${status.type}`}>{status.msg}</div>
      )}
    </div>
  );
}

function Checkmark() {
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
      <path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
