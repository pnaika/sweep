import { useState } from 'react';
import { api } from '../../lib/api.js';

interface SetupScreenProps { onSaved: () => void; }

export function SetupScreen({ onSaved }: SetupScreenProps) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!clientId.trim() || !clientSecret.trim()) return;
    setSaving(true);
    setErr('');
    try {
      await api.gmail.setup(clientId.trim(), clientSecret.trim());
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="picker" style={{ marginTop: 60 }}>
      <h1>Connect <em>Gmail</em></h1>
      <p>
        You'll need a Google Cloud OAuth 2.0 Client ID and Secret.{' '}
        <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
          Create credentials →
        </a>
        <br /><br />
        Set the app type to <strong>Web application</strong>, add{' '}
        <code style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)', fontSize: 13 }}>
          http://localhost:5174/api/gmail/callback
        </code>{' '}
        as a redirect URI, and enable the <strong>Gmail API</strong>.
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 }}>
        <div className="picker-form">
          <input className="picker-input" placeholder="Client ID" value={clientId} onChange={e => setClientId(e.target.value)} autoFocus />
        </div>
        <div className="picker-form">
          <input
            className="picker-input"
            type="password"
            placeholder="Client Secret"
            value={clientSecret}
            onChange={e => setClientSecret(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && save()}
          />
          <button className="picker-btn" onClick={save} disabled={!clientId.trim() || !clientSecret.trim() || saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {err && <div className="error-banner" style={{ marginTop: 16 }}>{err}</div>}
    </div>
  );
}
