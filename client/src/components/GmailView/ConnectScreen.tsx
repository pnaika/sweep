import { useState, useEffect, useRef } from 'react';
import { api } from '../../lib/api.js';
import type { GmailStatus, GmailUser } from '../../types/index.js';

interface ConnectScreenProps {
  user: GmailUser | null;
  onConnect: (status: GmailStatus) => void;
  onReconfigure: () => void;
}

export function ConnectScreen({ user, onConnect, onReconfigure }: ConnectScreenProps) {
  const [connecting, setConnecting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startAuth = async () => {
    try {
      const { url } = await api.gmail.authUrl();
      window.open(url, '_blank', 'width=520,height=640,noopener');
      setConnecting(true);
      pollRef.current = setInterval(async () => {
        try {
          const status = await api.gmail.status();
          if (status.connected) { clearInterval(pollRef.current!); onConnect(status); }
        } catch { /* keep polling */ }
      }, 2000);
    } catch (e) {
      alert((e as Error).message);
    }
  };

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  return (
    <div className="picker" style={{ marginTop: 60 }}>
      <h1>{user ? 'Reconnect' : 'Connect'} <em>Gmail</em></h1>
      {user
        ? <p>Previously connected as <strong>{user.email}</strong>. Connect again to refresh access.</p>
        : <p>Sign in with Google to scan and bulk-delete promotional emails. Sweep only requests permission to read and trash emails.</p>
      }
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={startAuth} disabled={connecting}>
          {connecting
            ? <><span className="spinner" style={{ borderTopColor: '#1a1408' }} /> Waiting for authorization…</>
            : 'Connect Gmail'}
        </button>
        <button className="btn btn-ghost" onClick={onReconfigure}>Change credentials</button>
      </div>
      {connecting && (
        <p style={{ marginTop: 16, fontSize: 13, color: 'var(--text-dim)' }}>
          A browser window opened for Google sign-in. Return here once you've authorized.
        </p>
      )}
    </div>
  );
}
