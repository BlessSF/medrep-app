'use client';

// Slim reminder bar shown to admins when a database backup is due.
// Put <BackupReminder /> at the top of <main> in Layout.tsx.
//
// It asks the server once per 30 minutes (cached in sessionStorage so moving
// between pages does not add requests), and "Later" hides it until tomorrow.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../api/client';
import { PH_TZ } from '../lib/format';

const CACHE_KEY = 'medrep_backup_status';
const SNOOZE_KEY = 'medrep_backup_snooze';
const CACHE_MS = 30 * 60 * 1000;

type Cached = { at: number; due: boolean; seconds_since: number | null };

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: PH_TZ });

/** Call after a backup so the bar disappears straight away. */
export function clearBackupReminderCache() {
  try {
    sessionStorage.removeItem(CACHE_KEY);
    window.dispatchEvent(new Event('medrep_backup_changed'));
  } catch { /* ignore */ }
}

export default function BackupReminder() {
  const { role } = useAuth();
  const pathname = usePathname();
  const [state, setState] = useState<Cached | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (role !== 'admin') return;
    let cancelled = false;

    async function load() {
      try {
        if (localStorage.getItem(SNOOZE_KEY) === today()) { if (!cancelled) setHidden(true); return; }
        let cached: Cached | null = null;
        try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null'); } catch { /* ignore */ }
        if (!cached || Date.now() - cached.at > CACHE_MS) {
          const r = await api.get('/backup/index.php');
          cached = { at: Date.now(), due: !!r.due, seconds_since: r.seconds_since };
          try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(cached)); } catch { /* ignore */ }
        }
        if (!cancelled) { setState(cached); setHidden(!cached.due); }
      } catch {
        // A reminder is never worth an error message.
        if (!cancelled) setHidden(true);
      }
    }
    load();
    const onChange = () => load();
    window.addEventListener('medrep_backup_changed', onChange);
    return () => { cancelled = true; window.removeEventListener('medrep_backup_changed', onChange); };
  }, [role]);

  if (role !== 'admin' || hidden || !state || pathname.startsWith('/admin/settings')) return null;

  const days = state.seconds_since === null ? null : Math.floor(state.seconds_since / 86400);
  const text = days === null
    ? "The database hasn't been backed up yet."
    : `It's been ${days} ${days === 1 ? 'day' : 'days'} since the last database backup.`;

  return (
    <div className="bk-remind" role="status">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
      </svg>
      <span>{text}</span>
      <Link href="/admin/settings">Back up now</Link>
      <button type="button" onClick={() => { try { localStorage.setItem(SNOOZE_KEY, today()); } catch { /* ignore */ } setHidden(true); }}>
        Remind me tomorrow
      </button>
    </div>
  );
}