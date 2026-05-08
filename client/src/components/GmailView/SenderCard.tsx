import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { SenderGroup } from '../../types/index.js';

function parseSender(from: string): { name: string; email: string } {
  if (!from) return { name: '', email: '' };
  const match = from.match(/^"?([^"<]*?)"?\s*<([^>]+)>/);
  if (match) return { name: match[1].trim(), email: match[2].trim().toLowerCase() };
  const isEmail = from.includes('@');
  return { name: isEmail ? '' : from, email: isEmail ? from.trim().toLowerCase() : '' };
}

export function initials(from: string): string {
  const { name, email } = parseSender(from);
  const src = name || email || '?';
  return src.split(/[\s@._-]+/).map(w => w[0]).join('').toUpperCase().slice(0, 2) || '?';
}

function latestDate(group: SenderGroup): string | null {
  const dates = group.threads.map(t => t.date).filter(Boolean) as string[];
  if (!dates.length) return null;
  const d = new Date(dates.reduce((a, b) => (a > b ? a : b)));
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function Checkmark() {
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
      <path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

interface SenderCardProps {
  group: SenderGroup;
  selected: boolean;
  partial: boolean;
  highlighted?: boolean;
  copiedEmail: string | null;
  onToggle: () => void;
  onCopy: (e: MouseEvent, email: string) => void;
}

export function SenderCard({ group, selected, partial, highlighted, copiedEmail, onToggle, onCopy }: SenderCardProps) {
  const [expanded, setExpanded] = useState(false);
  const { name, email } = parseSender(group.from);
  const isCopied = email ? copiedEmail === email : false;
  const date = latestDate(group);

  const isUnknown = !group.from;
  const displayName = name || email || group.subject || '(unknown sender)';
  const displaySub  = isUnknown
    ? (group.threads[0]?.snippet?.slice(0, 90) || '(no preview)')
    : name && email ? email : group.subject || '(no subject)';
  const avatarSrc = group.from || group.subject || group.threads[0]?.snippet || '?';

  const toggleExpand = (e: MouseEvent) => {
    e.stopPropagation();
    setExpanded(v => !v);
  };

  return (
    <div className={`gmail-sender-card-wrap${selected ? ' selected' : ''}${highlighted ? ' highlighted' : ''}`}>
      <div className="gmail-sender-card" onClick={onToggle}>
        <div className={`gmail-check ${selected ? 'checked' : ''}`}>
          {selected && <Checkmark />}
          {partial && !selected && <div className="gmail-check-dash" />}
        </div>
        <div className="gmail-avatar">{initials(avatarSrc)}</div>
        <div className="gmail-sender-info">
          <div className="gmail-sender-name">{displayName}</div>
          <div className="gmail-sender-sub">{displaySub}</div>
        </div>
        {date && <div className="gmail-thread-date">{date}</div>}
        {!isUnknown && email && (
          <button className={`gmail-copy-btn ${isCopied ? 'copied' : ''}`} onClick={e => onCopy(e, email)}>
            {isCopied ? '✓ Copied' : 'Copy'}
          </button>
        )}
        {isUnknown && group.threads.length > 1 && (
          <button className="gmail-copy-btn" onClick={toggleExpand}>
            {expanded ? 'Hide' : 'Examples'}
          </button>
        )}
        <div className="gmail-thread-count">{group.threads.length}</div>
      </div>

      {/* Expandable snippet examples for unknown senders */}
      {isUnknown && expanded && (
        <div className="gmail-examples">
          {group.threads.slice(0, 5).map(t => (
            <div key={t.id} className="gmail-example-row">
              <span className="gmail-example-snippet">{t.snippet || '(empty)'}</span>
              {t.date && (
                <span className="gmail-example-date">
                  {new Date(t.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              )}
            </div>
          ))}
          {group.threads.length > 5 && (
            <div className="gmail-example-row" style={{ color: 'var(--text-faint)' }}>
              …and {group.threads.length - 5} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}
