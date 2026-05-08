import { useState, useEffect } from 'react';
import { api } from '../../lib/api.js';

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS  = Array.from({ length: 8 }, (_, i) => CURRENT_YEAR - i);
const MONTH_NAMES   = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_ABBR    = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function autoLabel(fy: number | '', fm: number | '', ty: number | '', tm: number | ''): string {
  if (!fy) return '';
  if (fy === ty || !ty) {
    if (fm && tm && fm !== tm) return `Sweep · ${MONTH_ABBR[(fm as number)-1]}–${MONTH_ABBR[(tm as number)-1]} ${fy}`;
    if (fm) return `Sweep · ${MONTH_ABBR[(fm as number)-1]} ${fy}`;
    return `Sweep · ${fy}`;
  }
  return `Sweep · ${fy}–${ty}`;
}

interface ArchivePanelProps {
  category?: string;
  onClose: () => void;
  onDone: (moved: number, labelName: string) => void;
}

export function ArchivePanel({ category = 'promotions', onClose, onDone }: ArchivePanelProps) {
  const [fromYear,  setFromYear]  = useState<number | ''>(CURRENT_YEAR);
  const [fromMonth, setFromMonth] = useState<number | ''>('');
  const [toYear,    setToYear]    = useState<number | ''>(CURRENT_YEAR);
  const [toMonth,   setToMonth]   = useState<number | ''>('');
  const [labelName, setLabelName] = useState(`Sweep · ${CURRENT_YEAR}`);
  const [phase,     setPhase]     = useState<'idle' | 'running' | 'done'>('idle');
  const [moved,     setMoved]     = useState(0);
  const [error,     setError]     = useState<string | null>(null);
  const [autoEdit,  setAutoEdit]  = useState(true); // track if user has manually edited label

  useEffect(() => {
    if (autoEdit) setLabelName(autoLabel(fromYear, fromMonth, toYear, toMonth));
  }, [fromYear, fromMonth, toYear, toMonth, autoEdit]);

  const run = async () => {
    if (!fromYear || !toYear) return;
    setPhase('running');
    setError(null);
    try {
      const result = await api.gmail.archive({
        fromYear: fromYear as number, fromMonth: fromMonth || undefined,
        toYear:   toYear   as number, toMonth:   toMonth   || undefined,
        labelName, category,
      });
      setMoved(result.moved);
      setPhase('done');
      onDone(result.moved, result.labelName);
    } catch (e) {
      setError((e as Error).message);
      setPhase('idle');
    }
  };

  return (
    <div className="gmail-modal-overlay" onClick={onClose}>
      <div className="gmail-archive-panel" onClick={e => e.stopPropagation()}>
        <div className="gmail-archive-header">
          <h3 className="gmail-archive-title">Label <em>&amp;</em> Archive</h3>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        {phase === 'done' ? (
          <div className="gmail-archive-done">
            <div className="gmail-archive-done-num">{moved.toLocaleString()}</div>
            <div className="gmail-archive-done-label">emails labelled <strong>"{labelName}"</strong></div>
            <p style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 12, lineHeight: 1.6 }}>
              The label is now in your Gmail sidebar. Emails stay in your inbox — use Smart Filter to review and bulk-delete them.
            </p>
            <div className="confirm-actions" style={{ marginTop: 20 }}>
              <button className="btn btn-ghost" onClick={onClose}>Close</button>
            </div>
          </div>
        ) : (
          <>
            <p className="gmail-archive-desc">
              Fetch all promo emails in a date range and apply a Gmail label. Emails stay in your inbox — the label helps you review and delete them later.
            </p>

            <div className="gmail-archive-row">
              <span className="gmail-archive-field-label">From</span>
              <div className="gmail-archive-date-group">
                <select className="gmail-date-select" value={fromYear} onChange={e => setFromYear(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Year</option>
                  {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <select className="gmail-date-select" value={fromMonth} onChange={e => setFromMonth(e.target.value ? Number(e.target.value) : '')} disabled={!fromYear}>
                  <option value="">Any month</option>
                  {MONTH_NAMES.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                </select>
              </div>
            </div>

            <div className="gmail-archive-row">
              <span className="gmail-archive-field-label">To</span>
              <div className="gmail-archive-date-group">
                <select className="gmail-date-select" value={toYear} onChange={e => setToYear(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Year</option>
                  {YEAR_OPTIONS.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <select className="gmail-date-select" value={toMonth} onChange={e => setToMonth(e.target.value ? Number(e.target.value) : '')} disabled={!toYear}>
                  <option value="">Any month</option>
                  {MONTH_NAMES.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                </select>
              </div>
            </div>

            <div className="gmail-archive-row">
              <span className="gmail-archive-field-label">Label</span>
              <input
                className="gmail-archive-label-input"
                value={labelName}
                onChange={e => { setLabelName(e.target.value); setAutoEdit(false); }}
                placeholder="Label name"
              />
            </div>

            {error && <div className="error-banner" style={{ marginTop: 12 }}>{error}</div>}

            <div className="confirm-actions" style={{ marginTop: 20 }}>
              <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary" onClick={run} disabled={!fromYear || !toYear || !labelName || phase === 'running'}>
                {phase === 'running'
                  ? <><span className="spinner" style={{ borderTopColor: '#1a1408' }} /> Archiving…</>
                  : 'Archive emails'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
