import { useState, useCallback, useMemo } from 'react';
import { api } from '../../lib/api.js';
import { SenderCard } from './SenderCard.js';
import { SmartFilter, matchesFilter } from './SmartFilter.js';
import { ArchivePanel } from './ArchivePanel.js';
import type { GmailThread, GmailUser, SenderGroup } from '../../types/index.js';

function groupBySender(threads: GmailThread[]): SenderGroup[] {
  const map: Record<string, SenderGroup> = {};
  for (const t of threads) {
    // No from + no subject → group by snippet prefix so different senders stay separate
    const key = t.from
      ? t.from
      : t.subject
        ? `\x00${t.subject}`
        : `\x00\x00${t.snippet.slice(0, 40)}`;
    if (!map[key]) map[key] = { from: t.from, subject: t.subject, threads: [] };
    map[key].threads.push(t);
  }
  return Object.values(map).sort((a, b) => b.threads.length - a.threads.length);
}

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 8 }, (_, i) => CURRENT_YEAR - i);
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_ABBR  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const GMAIL_CATEGORIES = [
  { id: 'promotions', label: 'Promotions' },
  { id: 'social',     label: 'Social'     },
  { id: 'updates',    label: 'Updates'    },
  { id: 'purchases',  label: 'Purchases'  },
] as const;
type GmailCategory = typeof GMAIL_CATEGORIES[number]['id'];

interface ActiveFilter { year: number; month?: number; day?: number }

function filterLabel(f: ActiveFilter): string {
  if (f.month && f.day) return `${MONTH_ABBR[f.month - 1]} ${f.day}, ${f.year}`;
  if (f.month) return `${MONTH_ABBR[f.month - 1]} ${f.year}`;
  return String(f.year);
}

interface ScannerViewProps {
  user: GmailUser | null;
  onDisconnect: () => void;
}

export function ScannerView({ user, onDisconnect }: ScannerViewProps) {
  const [phase, setPhase] = useState<'idle' | 'loading' | 'loaded' | 'deleting'>('idle');
  const [selectedCategory, setSelectedCategory] = useState<GmailCategory>('promotions');

  // All-mode state (paginated)
  const [allGroups, setAllGroups] = useState<SenderGroup[]>([]);
  const [allThreadIds, setAllThreadIds] = useState<string[]>([]);
  const [totalAllThreads, setTotalAllThreads] = useState(0);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);

  // Filter-mode state
  const [activeFilter, setActiveFilter] = useState<ActiveFilter | null>(null);
  const [filterGroups, setFilterGroups] = useState<SenderGroup[]>([]);
  const [filterThreadIds, setFilterThreadIds] = useState<string[]>([]);
  const [filterApiTotal, setFilterApiTotal] = useState<number | null>(null);
  const [loadingFilter, setLoadingFilter] = useState(false);

  // Date picker selections (pending, not yet applied)
  const [pickYear,  setPickYear]  = useState<number | ''>('');
  const [pickMonth, setPickMonth] = useState<number | ''>('');
  const [pickDay,   setPickDay]   = useState<number | ''>('');

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState(0);
  const [showConfirm,       setShowConfirm]       = useState(false);
  const [showFilterConfirm, setShowFilterConfirm] = useState(false);
  const [status, setStatus] = useState<{ msg: string; type: string } | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  // Smart filter
  const [sfQuery,   setSfQuery]   = useState('');
  const [sfPresets, setSfPresets] = useState<Set<string>>(new Set());
  const [sfAiLoad,  setSfAiLoad]  = useState(false);
  const [sfAiError, setSfAiError] = useState<string | null>(null);
  // highlighted group froms set by AI (null = use pattern matching)
  const [aiHighlighted, setAiHighlighted] = useState<Set<string> | null>(null);

  // Archive panel
  const [showArchive, setShowArchive] = useState(false);

  // Active view
  const senderGroups    = activeFilter ? filterGroups    : allGroups;
  const activeThreadIds = activeFilter ? filterThreadIds : allThreadIds;
  const totalThreads    = activeFilter
    ? (filterApiTotal ?? filterThreadIds.length)
    : totalAllThreads;

  const toast = (msg: string, type = 'info', duration = 3500) => {
    setStatus({ msg, type });
    setTimeout(() => setStatus(null), duration);
  };

  // Days available for selected year+month
  const daysInPickMonth = useMemo(() => {
    if (!pickYear || !pickMonth) return [];
    const count = new Date(pickYear as number, pickMonth as number, 0).getDate();
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [pickYear, pickMonth]);

  const fetchAll = useCallback(async (pageToken: string | null = null, category = selectedCategory) => {
    setPhase('loading');
    try {
      const data = await api.gmail.threads(pageToken, undefined, undefined, undefined, category);
      const groups = groupBySender(data.threads);
      setAllGroups(prev => {
        if (!pageToken) return groups;
        const merged = [...prev];
        for (const g of groups) {
          const ex = merged.find(e => e.from === g.from);
          if (ex) ex.threads.push(...g.threads);
          else merged.push(g);
        }
        return merged.sort((a, b) => b.threads.length - a.threads.length);
      });
      const ids = data.threads.map(t => t.id);
      setAllThreadIds(prev => pageToken ? [...prev, ...ids] : ids);
      setTotalAllThreads(prev => pageToken ? prev + data.threads.length : data.threads.length);
      setNextPageToken(data.nextPageToken);
      setPhase('loaded');
    } catch (err) {
      setPhase('loaded');
      toast((err as Error).message, 'error');
    }
  }, []);

  const changeCategory = useCallback((cat: GmailCategory) => {
    setSelectedCategory(cat);
    setAllGroups([]);
    setAllThreadIds([]);
    setTotalAllThreads(0);
    setNextPageToken(null);
    setActiveFilter(null);
    setFilterGroups([]);
    setFilterThreadIds([]);
    setSelected(new Set());
    setPickYear('');
    setPickMonth('');
    setPickDay('');
    setFilterApiTotal(null);
    fetchAll(null, cat);
  }, [fetchAll]);

  const applyFilter = async () => {
    if (!pickYear) return;
    const f: ActiveFilter = {
      year:  pickYear  as number,
      month: pickMonth ? pickMonth as number : undefined,
      day:   pickDay   ? pickDay   as number : undefined,
    };
    setActiveFilter(f);
    setLoadingFilter(true);
    setSelected(new Set());
    try {
      const data = await api.gmail.threads(null, f.year, f.month, f.day, selectedCategory);
      setFilterGroups(groupBySender(data.threads));
      setFilterThreadIds(data.threads.map(t => t.id));
      setFilterApiTotal(data.total ?? null);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoadingFilter(false);
    }
  };

  const clearFilter = () => {
    setActiveFilter(null);
    setPickYear('');
    setPickMonth('');
    setPickDay('');
    setSelected(new Set());
    setFilterApiTotal(null);
  };

  const allSelected = activeThreadIds.length > 0 && activeThreadIds.every(id => selected.has(id));

  const deleteBatch = async (ids: string[]) => {
    let done = 0;
    for (let i = 0; i < ids.length; i += 20) {
      await api.gmail.trash(ids.slice(i, i + 20));
      done = Math.min(i + 20, ids.length);
      setProgress(Math.round((done / ids.length) * 100));
    }
    return done;
  };

  const removeThreads = (deletedIds: Set<string>) => {
    const filter = (groups: SenderGroup[]) =>
      groups.map(g => ({ ...g, threads: g.threads.filter(t => !deletedIds.has(t.id)) }))
            .filter(g => g.threads.length > 0);
    setAllGroups(prev => filter(prev));
    setFilterGroups(prev => filter(prev));
    setAllThreadIds(prev => prev.filter(id => !deletedIds.has(id)));
    setFilterThreadIds(prev => prev.filter(id => !deletedIds.has(id)));
    setTotalAllThreads(prev => prev - deletedIds.size);
    setSelected(prev => { const n = new Set(prev); deletedIds.forEach(id => n.delete(id)); return n; });
  };

  const deleteSelected = async () => {
    setShowConfirm(false);
    setPhase('deleting');
    const ids = [...selected];
    try {
      const done = await deleteBatch(ids);
      removeThreads(new Set(ids));
      setProgress(0);
      setPhase('loaded');
      toast(`Moved ${done} email${done !== 1 ? 's' : ''} to Trash`, 'success');
    } catch (err) {
      setProgress(0);
      setPhase('loaded');
      toast((err as Error).message, 'error');
    }
  };

  const deleteFilter = async () => {
    if (!activeFilter) return;
    setShowFilterConfirm(false);
    setPhase('deleting');
    const ids = [...filterThreadIds];
    const label = filterLabel(activeFilter);
    try {
      const done = await deleteBatch(ids);
      removeThreads(new Set(ids));
      setProgress(0);
      setPhase('loaded');
      clearFilter();
      toast(`Moved ${done} email${done !== 1 ? 's' : ''} from ${label} to Trash`, 'success');
    } catch (err) {
      setProgress(0);
      setPhase('loaded');
      toast((err as Error).message, 'error');
    }
  };

  const toggleSender = (group: SenderGroup) => {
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
    setSelected(prev => {
      const next = new Set(prev);
      if (allSelected) activeThreadIds.forEach(id => next.delete(id));
      else activeThreadIds.forEach(id => next.add(id));
      return next;
    });
  };

  const isSenderSelected = (g: SenderGroup) => g.threads.every(t => selected.has(t.id));
  const isSenderPartial  = (g: SenderGroup) => g.threads.some(t => selected.has(t.id)) && !isSenderSelected(g);

  const copyEmail = (e: React.MouseEvent, email: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(email).then(() => {
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail(null), 2000);
    });
  };

  // Smart filter matching
  const sfActive = sfQuery.trim().length > 0 || sfPresets.size > 0 || aiHighlighted !== null;
  const matchedFroms = useMemo<Set<string>>(() => {
    if (aiHighlighted) return aiHighlighted;
    if (!sfQuery.trim() && sfPresets.size === 0) return new Set();
    return new Set(senderGroups.filter(g => matchesFilter(g, sfQuery, sfPresets)).map(g => g.from));
  }, [senderGroups, sfQuery, sfPresets, aiHighlighted]);

  const handleAiFilter = async (prompt: string) => {
    if (!prompt.trim()) return;
    setSfAiLoad(true);
    setSfAiError(null);
    setAiHighlighted(null);
    try {
      const senderList = senderGroups.slice(0, 400).map(g => ({
        from: g.from, subject: g.subject, count: g.threads.length,
      }));
      const { matchingIndices } = await api.gmail.smartFilter(senderList, prompt);
      const froms = new Set(matchingIndices.map(i => senderGroups[i - 1]?.from).filter(Boolean) as string[]);
      setAiHighlighted(froms);
    } catch (e) {
      setSfAiError((e as Error).message);
    } finally {
      setSfAiLoad(false);
    }
  };

  const handlePresetToggle = (preset: string) => {
    setAiHighlighted(null);
    setSfPresets(prev => {
      const n = new Set(prev);
      n.has(preset) ? n.delete(preset) : n.add(preset);
      return n;
    });
  };

  const handleSelectMatches = () => {
    const ids = senderGroups
      .filter(g => matchedFroms.has(g.from))
      .flatMap(g => g.threads.map(t => t.id));
    setSelected(prev => { const n = new Set(prev); ids.forEach(id => n.add(id)); return n; });
  };

  const clearSmartFilter = () => {
    setSfQuery('');
    setSfPresets(new Set());
    setAiHighlighted(null);
    setSfAiError(null);
  };

  const isLoaded = phase === 'loaded' || phase === 'deleting';

  return (
    <div className="gmail-view">
      <div className="gmail-header-row">
        <div>
          <h2 className="gmail-title">Promo<em>Clean</em></h2>
          <p className="gmail-subtitle">Signed in as <strong style={{ color: 'var(--text)' }}>{user?.email}</strong></p>
        </div>
        <button className="btn btn-ghost" onClick={onDisconnect}>Disconnect</button>
      </div>

      {/* Category picker — always visible */}
      <div className="gmail-category-picker">
        {GMAIL_CATEGORIES.map(cat => (
          <button
            key={cat.id}
            className={`gmail-category-pill${selectedCategory === cat.id ? ' active' : ''}`}
            onClick={() => {
              if (selectedCategory !== cat.id) changeCategory(cat.id);
            }}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {phase === 'idle' && (
        <button className="btn btn-primary" onClick={() => fetchAll()}>
          Scan {GMAIL_CATEGORIES.find(c => c.id === selectedCategory)?.label}
        </button>
      )}

      {phase === 'loading' && (
        <div className="gmail-loading"><span className="spinner" /> Scanning your inbox…</div>
      )}

      {isLoaded && (
        <>
          <div className="gmail-stats">
            {[
              { num: totalThreads, label: activeFilter ? `${filterLabel(activeFilter)} Emails` : `${GMAIL_CATEGORIES.find(c => c.id === selectedCategory)?.label ?? ''} Emails` },
              { num: senderGroups.length, label: 'Senders' },
              { num: selected.size, label: 'Selected', danger: selected.size > 0 },
            ].map(s => (
              <div key={s.label} className="gmail-stat">
                <div className={`gmail-stat-num${s.danger ? ' danger' : ''}`}>{s.num}</div>
                <div className="gmail-stat-label">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Date filter */}
          <div className="gmail-date-filter">
            <select
              className="gmail-date-select"
              value={pickYear}
              onChange={e => { setPickYear(e.target.value ? Number(e.target.value) : ''); setPickMonth(''); setPickDay(''); }}
            >
              <option value="">Year</option>
              {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
            </select>

            <select
              className="gmail-date-select"
              value={pickMonth}
              onChange={e => { setPickMonth(e.target.value ? Number(e.target.value) : ''); setPickDay(''); }}
              disabled={!pickYear}
            >
              <option value="">Month</option>
              {MONTH_NAMES.map((m, i) => <option key={i + 1} value={i + 1}>{m}</option>)}
            </select>

            <select
              className="gmail-date-select"
              value={pickDay}
              onChange={e => setPickDay(e.target.value ? Number(e.target.value) : '')}
              disabled={!pickMonth}
            >
              <option value="">Day</option>
              {daysInPickMonth.map(d => <option key={d} value={d}>{d}</option>)}
            </select>

            <button
              className="btn btn-primary"
              onClick={applyFilter}
              disabled={!pickYear || loadingFilter}
              style={{ padding: '7px 16px' }}
            >
              {loadingFilter ? <><span className="spinner" style={{ borderTopColor: '#1a1408' }} /> Loading…</> : 'Search'}
            </button>

            {activeFilter && (
              <button className="btn btn-ghost" onClick={clearFilter} style={{ padding: '7px 14px' }}>
                Clear
              </button>
            )}
          </div>

          {!loadingFilter && (
            <>
              {phase === 'deleting' && (
                <div className="gmail-progress-bar"><div className="gmail-progress-fill" style={{ width: `${progress}%` }} /></div>
              )}

              <div className="gmail-action-bar">
                <div className="gmail-action-info">
                  {activeFilter
                    ? <><strong>{filterThreadIds.length}</strong> email{filterThreadIds.length !== 1 ? 's' : ''} in <strong>{filterLabel(activeFilter)}</strong></>
                    : selected.size > 0
                      ? <><strong>{selected.size}</strong> thread{selected.size !== 1 ? 's' : ''} selected</>
                      : 'Select senders to delete their emails'}
                </div>
                {!activeFilter && (
                  <button className="btn btn-ghost" onClick={() => fetchAll()} disabled={phase === 'deleting'}>↺ Refresh</button>
                )}
                <button className="btn btn-ghost" onClick={() => setShowArchive(true)} disabled={phase === 'deleting'}>
                  Label &amp; Archive
                </button>
                {activeFilter && (
                  <button
                    className="btn btn-danger"
                    disabled={filterThreadIds.length === 0 || phase === 'deleting'}
                    onClick={() => setShowFilterConfirm(true)}
                  >
                    Trash all {filterLabel(activeFilter)}
                  </button>
                )}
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
                    {allSelected && <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" /></svg>}
                  </div>
                  <span>{allSelected ? 'Deselect all' : `Select all ${activeThreadIds.length} emails`}</span>
                </div>
              )}

              <SmartFilter
                groups={senderGroups}
                matchCount={matchedFroms.size}
                aiLoading={sfAiLoad}
                aiError={sfAiError}
                activePresets={sfPresets}
                query={sfQuery}
                onQueryChange={q => { setSfQuery(q); setAiHighlighted(null); }}
                onPresetToggle={handlePresetToggle}
                onSelectMatches={handleSelectMatches}
                onAiFilter={handleAiFilter}
                onClear={clearSmartFilter}
              />

              <p className="gmail-section-label">
                Senders ({senderGroups.length}{activeFilter ? ` · ${filterLabel(activeFilter)}` : ''})
              </p>

              <div className="gmail-sender-list">
                {senderGroups.map((group, i) => (
                  <SenderCard
                    key={group.from + i}
                    group={group}
                    selected={isSenderSelected(group)}
                    partial={isSenderPartial(group)}
                    highlighted={sfActive && matchedFroms.has(group.from)}
                    copiedEmail={copiedEmail}
                    onToggle={() => toggleSender(group)}
                    onCopy={copyEmail}
                  />
                ))}
                {senderGroups.length === 0 && (
                  <div className="empty" style={{ marginTop: 60 }}>
                    <h2>{activeFilter ? `No ${selectedCategory} emails in ${filterLabel(activeFilter)}` : `No ${selectedCategory} emails found`}</h2>
                    <p style={{ marginTop: 8, color: 'var(--text-faint)', fontSize: 14 }}>
                      {activeFilter ? 'Try a different date.' : 'Your inbox is clean.'}
                    </p>
                  </div>
                )}
              </div>

              {!activeFilter && nextPageToken && (
                <div style={{ textAlign: 'center', marginTop: 20 }}>
                  <button className="btn btn-ghost" onClick={() => fetchAll(nextPageToken)} disabled={phase === 'deleting'}>
                    Load more emails
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* Confirm: delete selected */}
      {showConfirm && (
        <div className="gmail-modal-overlay" onClick={() => setShowConfirm(false)}>
          <div className="confirm-dialog" onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, marginBottom: 12 }}>Delete {selected.size} email{selected.size !== 1 ? 's' : ''}?</h3>
            <p className="confirm-message">This will move <strong>{selected.size} thread{selected.size !== 1 ? 's' : ''}</strong> to Trash. You can recover them within 30 days.</p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" onClick={() => setShowConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={deleteSelected}>Yes, delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm: delete entire filtered period */}
      {showFilterConfirm && activeFilter && (
        <div className="gmail-modal-overlay" onClick={() => setShowFilterConfirm(false)}>
          <div className="confirm-dialog" onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 20, marginBottom: 12 }}>Delete all {filterLabel(activeFilter)} emails?</h3>
            <p className="confirm-message">This will move <strong>{filterThreadIds.length} thread{filterThreadIds.length !== 1 ? 's' : ''}</strong> from <strong>{filterLabel(activeFilter)}</strong> to Trash. You can recover them within 30 days.</p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" onClick={() => setShowFilterConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={deleteFilter}>Yes, delete all</button>
            </div>
          </div>
        </div>
      )}

      {showArchive && (
        <ArchivePanel
          category={selectedCategory}
          onClose={() => setShowArchive(false)}
          onDone={(moved, name) => {
            setShowArchive(false);
            toast(`Labelled ${moved.toLocaleString()} emails as "${name}"`, 'success', 5000);
          }}
        />
      )}

      {status && <div className={`toast toast--${status.type}`}>{status.msg}</div>}
    </div>
  );
}
