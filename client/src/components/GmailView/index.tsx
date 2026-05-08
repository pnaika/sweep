import { useState, useEffect } from 'react';
import './GmailView.css';
import { api } from '../../lib/api.js';
import { SetupScreen } from './SetupScreen.js';
import { ConnectScreen } from './ConnectScreen.js';
import { ScannerView } from './ScannerView.js';
import type { GmailStatus } from '../../types/index.js';

type Screen = 'setup' | 'connect' | 'scanner';

export function GmailView() {
  const [gmailStatus, setGmailStatus] = useState<GmailStatus | null>(null);
  const [screen, setScreen] = useState<Screen | null>(null);

  useEffect(() => {
    api.gmail.status()
      .then(s => {
        setGmailStatus(s);
        setScreen(!s.configured ? 'setup' : !s.connected ? 'connect' : 'scanner');
      })
      .catch(() => setScreen('setup'));
  }, []);

  const disconnect = async () => {
    await api.gmail.disconnect();
    setGmailStatus(s => s ? { ...s, connected: false, user: null } : s);
    setScreen('connect');
  };

  if (!screen) {
    return <div className="gmail-loading" style={{ marginTop: 60 }}><span className="spinner" /> Loading…</div>;
  }

  if (screen === 'setup') {
    return <SetupScreen onSaved={() => {
      api.gmail.status().then(s => { setGmailStatus(s); setScreen('connect'); });
    }} />;
  }

  if (screen === 'connect') {
    return (
      <ConnectScreen
        user={gmailStatus?.user ?? null}
        onConnect={s => { setGmailStatus(s); setScreen('scanner'); }}
        onReconfigure={() => setScreen('setup')}
      />
    );
  }

  return <ScannerView user={gmailStatus?.user ?? null} onDisconnect={disconnect} />;
}
