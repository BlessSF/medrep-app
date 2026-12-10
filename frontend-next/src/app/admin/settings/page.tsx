'use client';

import { useEffect, useState } from 'react';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import { Banner } from '../../../components/ui';
import { clearBackupReminderCache } from '../../../components/BackupReminder';
import api, { ApiError } from '../../../api/client';
import { PH_TZ, dateStr, parseServerDate } from '../../../lib/format';

type Format = 'postgres' | 'mysql';
type Entry = { id: string; created_at: string; username: string; branch: string; format: string; bytes: string; tables_count: string; rows_count: string };
type TableInfo = { name: string; rows: number; bytes: number };
type Status = {
  db_name: string;
  interval_days: number;
  last: Entry | null;
  seconds_since: number | null;
  due: boolean;
  tables: TableInfo[];
  total_rows: number;
  total_bytes: number;
  history: Entry[];
};

const INTERVALS = [
  { value: 7, label: 'Every week' },
  { value: 14, label: 'Every 2 weeks' },
  { value: 30, label: 'Every month' },
  { value: 0, label: 'Never' },
];

const FORMATS: { id: Format; name: string; blurb: string; ext: string }[] = [
  { id: 'postgres', name: 'Supabase', blurb: 'For the Supabase SQL editor, or psql. Written in PostgreSQL.', ext: 'supabase' },
  { id: 'mysql', name: 'MySQL', blurb: 'For phpMyAdmin on Hostinger or XAMPP, or the mysql command.', ext: 'mysql' },
];

const formatName = (f: string) => (f === 'postgres' ? 'Supabase' : 'MySQL');

function bytesLabel(n: number | string): string {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function agoLabel(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

function longDay(d: Date): string {
  return d.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: PH_TZ });
}

function SettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState('');
  const [format, setFormat] = useState<Format>('postgres');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [savingInterval, setSavingInterval] = useState(false);
  const [showTables, setShowTables] = useState(false);

  const flash = (text: string, kind: 'success' | 'error' = 'success') => {
    setMsg({ text, kind });
    setTimeout(() => setMsg(null), 6000);
  };
  const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

  async function load() {
    try {
      const r = await api.get('/backup/index.php');
      setStatus(r);
      setLoadError('');
    } catch (e) {
      setLoadError(errText(e, 'Could not load the backup details.'));
    }
  }
  useEffect(() => { load(); }, []);

  async function changeInterval(days: number) {
    setSavingInterval(true);
    try {
      const r = await api.post('/backup/index.php', { interval_days: days });
      setStatus(r);
      clearBackupReminderCache();
      flash(days === 0 ? 'Backup reminders are off.' : `You'll be reminded ${INTERVALS.find((i) => i.value === days)?.label.toLowerCase()}.`);
    } catch (e) {
      flash(errText(e, 'Could not save the reminder setting.'), 'error');
    } finally {
      setSavingInterval(false);
    }
  }

  async function download() {
    if (busy || !status) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(api.rawUrl(`/backup/index.php?download=1&format=${format}`), { credentials: 'include' });
      const type = res.headers.get('content-type') || '';
      if (!res.ok || type.includes('json')) {
        let reason = `The server answered ${res.status}.`;
        try { const j = await res.json(); reason = j.error || j.message || reason; } catch { /* keep default */ }
        throw new Error(reason);
      }
      const blob = await res.blob();
      // The file always ends with this marker. If it is missing the download was cut short.
      const tail = await blob.slice(Math.max(0, blob.size - 200)).text();
      if (!tail.includes('End of backup')) throw new Error('The download was cut off, so the file is incomplete. Please try again.');

      const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: PH_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replace(/-/g, '');
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: PH_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).replace(':', '');
      const ext = FORMATS.find((f) => f.id === format)?.ext || format;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `medrep-${status.db_name || 'database'}-${stamp}-${time}-${ext}.sql`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);

      clearBackupReminderCache();
      await load();
      flash(`Backup downloaded (${bytesLabel(blob.size)}). It has ${status.tables.length} tables and ${status.total_rows.toLocaleString()} rows.`);
    } catch (e) {
      flash(e instanceof Error ? e.message : 'The backup could not be downloaded.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // ---------- status panel wording ----------
  let tone: 'ok' | 'warn' | 'off' = 'ok';
  let title = '';
  let sub = '';
  if (status) {
    const last = status.last;
    const next = last && status.interval_days > 0 ? parseServerDate(last.created_at) : null;
    if (next) next.setDate(next.getDate() + status.interval_days);
    if (!last) {
      tone = status.interval_days > 0 ? 'warn' : 'off';
      title = 'No backup yet';
      sub = 'Download your first copy below. It takes a few seconds.';
    } else {
      const ago = agoLabel(status.seconds_since ?? 0);
      tone = status.due ? 'warn' : status.interval_days === 0 ? 'off' : 'ok';
      title = status.due ? `Backup overdue · last one was ${ago}` : `Backed up ${ago}`;
      sub = `${dateStr(last.created_at)} · by ${last.username} · ${formatName(last.format)}`
        + (status.interval_days === 0 ? ' · reminders are off' : next && !status.due ? ` · next reminder ${longDay(next)}` : '');
    }
  }

  const fmt = FORMATS.find((f) => f.id === format)!;

  return (
    <Layout>
      <div className="st">
        <header className="st-head">
          <h1>Settings</h1>
          <p>Backups and reminders for the whole system.</p>
        </header>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <h2 className="st-h2" id="st-backup-h">Database backup</h2>

        {loadError && (
          <div className="st-panel st-error">
            <p>{loadError}</p>
            <button className="st-btn" onClick={load}>Try again</button>
          </div>
        )}
        {!loadError && !status && <div className="st-panel st-muted st-pad">Loading…</div>}

        {status && (
          <section className="st-panel" aria-labelledby="st-backup-h">
            {/* ---------- status ---------- */}
            <div className={'st-status ' + tone}>
              <span className="st-status-ico" aria-hidden="true">
                {tone === 'warn' ? <AlertIcon /> : tone === 'off' ? <BellOffIcon /> : <ShieldCheckIcon />}
              </span>
              <div>
                <b>{title}</b>
                <span>{sub}</span>
              </div>
            </div>

            {/* ---------- download ---------- */}
            <div className="st-row">
              <div className="st-label">
                <h3>Download a backup</h3>
                <p>A complete copy of every table, for all branches: customers, transactions, vouchers, users and the audit log.</p>
              </div>
              <div className="st-control">
                <div className="st-seg" role="radiogroup" aria-label="Backup format">
                  {FORMATS.map((f) => (
                    <button key={f.id} type="button" role="radio" aria-checked={format === f.id}
                      className={format === f.id ? 'on' : ''} onClick={() => setFormat(f.id)}>
                      {f.name}
                    </button>
                  ))}
                </div>
                <p className="st-hint">{fmt.blurb}</p>
                <button className="st-btn primary" onClick={download} disabled={busy}>
                  <DownloadIcon />{busy ? 'Preparing your backup…' : 'Download backup (.sql)'}
                </button>
                <ul className="st-checks">
                  {format === 'postgres' ? (
                    <>
                      <li><CheckIcon />One transaction: if anything fails, nothing is imported</li>
                      <li><CheckIcon />Locked with Row Level Security until you add policies</li>
                    </>
                  ) : (
                    <>
                      <li><CheckIcon />Includes views and triggers</li>
                      <li><CheckIcon />Dates restore to the same values on any server</li>
                    </>
                  )}
                  <li><CheckIcon />Keys and auto-numbering carry over</li>
                </ul>
                <p className="st-fine">Contains customer names, balances and password hashes. Keep the file private.</p>
              </div>
            </div>

            {/* ---------- reminder ---------- */}
            <div className="st-row">
              <div className="st-label">
                <h3>Backup reminder</h3>
                <p>Shows a bar at the top of every admin page when a backup is due.</p>
              </div>
              <div className="st-control">
                <select className="st-select" aria-label="Remind me" value={status.interval_days} disabled={savingInterval}
                  onChange={(e) => changeInterval(Number(e.target.value))}>
                  {INTERVALS.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
                </select>
              </div>
            </div>

            {/* ---------- what is inside ---------- */}
            <div className="st-row">
              <div className="st-label">
                <h3>What's included</h3>
                <p>{status.tables.length} tables · {status.total_rows.toLocaleString()} rows · {bytesLabel(status.total_bytes)}. After restoring, the row counts should match.</p>
              </div>
              <div className="st-control">
                <button type="button" className="st-btn" aria-expanded={showTables} onClick={() => setShowTables((v) => !v)}>
                  {showTables ? 'Hide tables' : 'View tables'}
                </button>
              </div>
              {showTables && (
                <div className="st-full">
                  <table className="st-table">
                    <thead><tr><th>Table</th><th className="num">Rows</th><th className="num">Size</th></tr></thead>
                    <tbody>
                      {status.tables.map((t) => (
                        <tr key={t.name}><td>{t.name}</td><td className="num">{t.rows.toLocaleString()}</td><td className="num">{bytesLabel(t.bytes)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* ---------- history ---------- */}
            <div className="st-row">
              <div className="st-label">
                <h3>Recent backups</h3>
                <p>The last few downloads and who made them.</p>
              </div>
              <div className="st-control st-wide">
                {status.history.length === 0 ? (
                  <p className="st-muted">Nothing downloaded yet.</p>
                ) : (
                  <ol className="st-history">
                    {status.history.map((h) => (
                      <li key={h.id}>
                        <span className="dot" aria-hidden="true" />
                        <div>
                          <b>{dateStr(h.created_at)}</b>
                          <span>{h.username} · {formatName(h.format)} · {Number(h.tables_count)} tables · {Number(h.rows_count).toLocaleString()} rows · {bytesLabel(h.bytes)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>

            {/* ---------- restore ---------- */}
            <div className="st-row last">
              <div className="st-label">
                <h3>Restoring a backup</h3>
                <p>Put a downloaded file into a new database.</p>
              </div>
              <div className="st-control st-wide">
                <div className="st-how-grid">
                  <div>
                    <h4>Supabase</h4>
                    <ol>
                      <li>Create a new Supabase project (an empty database).</li>
                      <li>Open <b>SQL Editor</b>, paste the whole <code>-supabase.sql</code> file and press <b>Run</b>.</li>
                      <li>Big file? Use <code>psql "your-connection-string" -f file.sql</code>.</li>
                      <li>Open <b>Table Editor</b> and compare the row counts.</li>
                    </ol>
                  </div>
                  <div>
                    <h4>MySQL / MariaDB</h4>
                    <ol>
                      <li>Open phpMyAdmin and select an empty database.</li>
                      <li>Choose <b>Import</b>, pick the <code>-mysql.sql</code> file and press <b>Go</b>.</li>
                      <li>Or on a command line: <code>mysql -u user -p database &lt; file.sql</code></li>
                    </ol>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </Layout>
  );
}

/* ---------------- icons ---------------- */
const ico = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const DownloadIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" {...ico}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>;
const CheckIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" {...ico}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const ShieldCheckIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.9 7.5 9.5 4.4-1.6 7.5-5.1 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.4 2.4 4-4.4" /></svg>;
const AlertIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" /><path d="M12 10v4.5M12 17.4v.01" /></svg>;
const BellOffIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M6 16V11c0-1 .2-1.9.6-2.7M9 4.8A6 6 0 0 1 18 11v4M4 4l16 16M4.5 18H8M10 20.5a2 2 0 0 0 4 0" /></svg>;

export default function Page() {
  return (
    <RequireAuth role="admin">
      <SettingsPage />
    </RequireAuth>
  );
}