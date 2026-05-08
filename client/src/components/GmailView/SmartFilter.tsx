import { useState } from 'react';
import { api } from '../../lib/api.js';
import type { SenderGroup } from '../../types/index.js';

const PRESETS: Record<string, string[]> = {
  Newsletters: ['newsletter', 'unsubscribe', 'digest', 'weekly', 'monthly', 'roundup', 'update'],
  Shopping:    ['order', 'ship', 'deliver', 'discount', 'sale', 'deal', 'coupon', '% off', 'promo', 'offer', 'buy'],
  Jobs:        ['job', 'career', 'recruit', 'hiring', 'position', 'linkedin', 'opportunity', 'role', 'apply'],
  Social:      ['twitter', 'facebook', 'instagram', 'tiktok', 'notification', 'liked', 'follow', 'youtube'],
  Finance:     ['statement', 'transaction', 'payment', 'bill', 'invoice', 'bank', 'account', 'credit'],
  Travel:      ['flight', 'hotel', 'booking', 'reservation', 'airbnb', 'airline', 'trip', 'stay'],
};

export function matchesFilter(group: SenderGroup, query: string, activePresets: Set<string>): boolean {
  const haystack = [
    group.from, group.subject,
    group.threads[0]?.snippet,
  ].filter(Boolean).join(' ').toLowerCase();

  for (const preset of activePresets) {
    if (PRESETS[preset]?.some(kw => haystack.includes(kw))) return true;
  }

  const terms = query.toLowerCase().split(/[\s,]+/).filter(t => t.length > 1);
  return terms.length > 0 && terms.some(t => haystack.includes(t));
}

interface SmartFilterProps {
  groups: SenderGroup[];
  matchCount: number;
  aiLoading: boolean;
  aiError: string | null;
  activePresets: Set<string>;
  query: string;
  onQueryChange: (q: string) => void;
  onPresetToggle: (preset: string) => void;
  onSelectMatches: () => void;
  onAiFilter: (prompt: string) => void;
  onClear: () => void;
}

export function SmartFilter({
  groups, matchCount, aiLoading, aiError,
  activePresets, query,
  onQueryChange, onPresetToggle, onSelectMatches, onAiFilter, onClear,
}: SmartFilterProps) {
  const hasFilter = query.trim().length > 0 || activePresets.size > 0;

  return (
    <div className="gmail-smart-filter">
      <div className="gmail-smart-filter-header">
        <span className="gmail-section-label" style={{ margin: 0 }}>Smart Filter</span>
        {hasFilter && (
          <button className="gmail-sf-clear" onClick={onClear}>Clear filter</button>
        )}
      </div>

      <div className="gmail-sf-input-row">
        <input
          className="gmail-sf-input"
          placeholder='e.g. "clothing brands", "job alerts", "banking"'
          value={query}
          onChange={e => onQueryChange(e.target.value)}
        />
        <button
          className="btn btn-ghost gmail-sf-ai-btn"
          onClick={() => onAiFilter(query)}
          disabled={!query.trim() || aiLoading}
          title="Use AI to match senders"
          style={{ padding: '7px 14px' }}
        >
          {aiLoading ? <><span className="spinner" /> AI…</> : '✦ Ask AI'}
        </button>
      </div>

      <div className="gmail-sf-presets">
        {Object.keys(PRESETS).map(p => (
          <button
            key={p}
            className={`gmail-sf-preset${activePresets.has(p) ? ' active' : ''}`}
            onClick={() => onPresetToggle(p)}
          >
            {p}
          </button>
        ))}
      </div>

      {aiError && <div className="gmail-sf-error">{aiError}</div>}

      {hasFilter && (
        <div className="gmail-sf-result">
          <span>
            <strong style={{ color: matchCount > 0 ? 'var(--accent)' : 'var(--text-dim)' }}>{matchCount}</strong>
            {' '}of {groups.length} senders match
          </span>
          {matchCount > 0 && (
            <button className="gmail-sf-select-btn" onClick={onSelectMatches}>
              Select all {matchCount}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
