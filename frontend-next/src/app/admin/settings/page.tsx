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
  { id: 'postgres', name: 'Supabase / PostgreSQL', blurb: 'Paste into the Supabase SQL editor, or run it with psql.', ext: 'supabase' },
  { id: 'mysql', name: 'MySQL / MariaDB', blurb: 'Import with phpMyAdmin on Hostinger or XAMPP, or the mysql command.', ext: 'mysql' },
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
      <style>{CSS}</style>
      <div className="st">
        <header className="st-head">
          <h1>Settings</h1>
          <p>Backups and reminders for the whole system.</p>
        </header>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <section className="st-section" aria-labelledby="st-backup-h">
          <div className="st-section-head">
            <h2 id="st-backup-h">Database backup</h2>
            <p>A full copy of every table for all branches: customers, transactions, vouchers, users and the audit log.</p>
          </div>

          {loadError && (
            <div className="st-card st-error">
              <p>{loadError}</p>
              <button className="st-btn" onClick={load}>Try again</button>
            </div>
          )}
          {!loadError && !status && <div className="st-card st-muted">Loading…</div>}

          {status && (
            <>
              {/* ---------- when was the last one ---------- */}
              <div className={'st-status ' + tone}>
                <span className="st-status-ico" aria-hidden="true">
                  {tone === 'warn' ? <AlertIcon /> : tone === 'off' ? <BellOffIcon /> : <ShieldCheckIcon />}
                </span>
                <div className="st-status-text">
                  <b>{title}</b>
                  <span>{sub}</span>
                </div>
                <label className="st-interval">
                  <span><BellIcon /> Remind me</span>
                  <select value={status.interval_days} disabled={savingInterval} onChange={(e) => changeInterval(Number(e.target.value))}>
                    {INTERVALS.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
                  </select>
                </label>
              </div>

              <div className="st-grid">
                {/* ---------- download ---------- */}
                <div className="st-card">
                  <h3>Download a copy</h3>
                  <div className="st-formats" role="radiogroup" aria-label="Backup format">
                    {FORMATS.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={format === f.id}
                        className={'st-fmt' + (format === f.id ? ' on' : '')} onClick={() => setFormat(f.id)}>
                        <span className="st-fmt-ico"><DatabaseIcon /></span>
                        <span className="st-fmt-text"><b>{f.name}</b><small>{f.blurb}</small></span>
                        <span className="st-radio" aria-hidden="true" />
                      </button>
                    ))}
                  </div>

                  <ul className="st-checks">
                    <li><CheckIcon />Table structure, every row, keys and auto-numbering</li>
                    {format === 'postgres' ? (
                      <>
                        <li><CheckIcon />One transaction: if anything fails, nothing is imported</li>
                        <li><CheckIcon />Tables are locked with Row Level Security until you add policies</li>
                      </>
                    ) : (
                      <>
                        <li><CheckIcon />Views and triggers, restored over any older copy of the tables</li>
                        <li><CheckIcon />Dates keep the same values on any server time zone</li>
                      </>
                    )}
                  </ul>

                  <button className="st-btn primary" onClick={download} disabled={busy}>
                    <DownloadIcon />{busy ? 'Preparing your backup…' : `Download ${fmt.name} backup`}
                  </button>
                  <p className="st-fine">Contains customer names, balances and password hashes. Keep the file private.</p>
                </div>

                {/* ---------- what is inside ---------- */}
                <div className="st-card">
                  <div className="st-inside-head">
                    <h3>What's inside</h3>
                    <span>{status.tables.length} tables · {status.total_rows.toLocaleString()} rows · {bytesLabel(status.total_bytes)}</span>
                  </div>
                  <table className="st-table">
                    <thead><tr><th>Table</th><th className="num">Rows</th><th className="num">Size</th></tr></thead>
                    <tbody>
                      {status.tables.map((t) => (
                        <tr key={t.name}><td>{t.name}</td><td className="num">{t.rows.toLocaleString()}</td><td className="num">{bytesLabel(t.bytes)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="st-fine">After restoring, the row counts should match this list.</p>
                </div>
              </div>

              {/* ---------- history ---------- */}
              <div className="st-card">
                <h3>Recent backups</h3>
                {status.history.length === 0 ? (
                  <p className="st-muted">Nothing downloaded yet.</p>
                ) : (
                  <ul className="st-history">
                    {status.history.map((h) => (
                      <li key={h.id}>
                        <span className="when">{dateStr(h.created_at)}</span>
                        <span className="who">{h.username}</span>
                        <span className="what">{formatName(h.format)}</span>
                        <span className="size">{Number(h.tables_count)} tables · {Number(h.rows_count).toLocaleString()} rows · {bytesLabel(h.bytes)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* ---------- restore help ---------- */}
              <details className="st-how">
                <summary>How to restore a backup</summary>
                <div className="st-how-grid">
                  <div>
                    <h4>Supabase</h4>
                    <ol>
                      <li>Create a new Supabase project (an empty database).</li>
                      <li>Open <b>SQL Editor</b> and paste the whole <code>-supabase.sql</code> file, then press <b>Run</b>.</li>
                      <li>Big file? Use <code>psql "your-connection-string" -f file.sql</code> instead.</li>
                      <li>Open <b>Table Editor</b> and compare the row counts with the list above.</li>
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
              </details>
            </>
          )}
        </section>
      </div>
    </Layout>
  );
}

/* ---------------- icons ---------------- */
const ico = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const DatabaseIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" {...ico}><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></svg>;
const DownloadIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" {...ico}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>;
const CheckIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" {...ico}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const ShieldCheckIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.9 7.5 9.5 4.4-1.6 7.5-5.1 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.4 2.4 4-4.4" /></svg>;
const AlertIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" /><path d="M12 10v4.5M12 17.4v.01" /></svg>;
const BellIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" {...ico}><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20.5a2 2 0 0 0 4 0" /></svg>;
const BellOffIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" {...ico}><path d="M6 16V11c0-1 .2-1.900.6-2.700M9 4.800A6 6 0 0 1 18 11v4M4 4l16 16M4.500 18H8M10 20.500a2 2 0 0 0 4 0" /></svg>;

/* ---------------- styles ---------------- */
const CSS = `
.st { --a:var(--brand-primary,#1b4332); --ink:#241c15; --mute:#7a6c5f; --line:#e8e0d5; --bg:#faf7f2; --card:#fff;
  --green:#2e7d4f; --green-soft:#e7f4ec; --warn:#8a5a06; --warn-soft:#fcf3dc; --warn-line:#efd9a0; --red:#b42318;
  max-width:1100px; color:var(--ink); }
.st *, .st *::before, .st *::after { box-sizing:border-box; }
.st h1, .st h2, .st h3, .st h4, .st p { margin:0; }
.st-head h1 { font-size:26px; font-weight:750; letter-spacing:-.02em; }
.st-head p { margin-top:4px; font-size:14px; color:var(--mute); }
.st-head { margin-bottom:22px; }

.st-section-head { margin-bottom:14px; }
.st-section-head h2 { font-size:18px; font-weight:700; letter-spacing:-.01em; }
.st-section-head p { margin-top:3px; font-size:13.5px; color:var(--mute); max-width:640px; line-height:1.5; }

/* status */
.st-status { display:flex; align-items:center; gap:14px; flex-wrap:wrap; padding:16px 18px; margin-bottom:16px; border-radius:12px; border:1px solid var(--line); background:var(--card); }
.st-status-ico { flex:none; width:44px; height:44px; border-radius:12px; display:grid; place-items:center; background:var(--green-soft); color:var(--green); }
.st-status.warn { background:var(--warn-soft); border-color:var(--warn-line); }
.st-status.warn .st-status-ico { background:#f6e3ac; color:var(--warn); }
.st-status.off .st-status-ico { background:#f1ebe2; color:var(--mute); }
.st-status-text { flex:1; min-width:240px; display:flex; flex-direction:column; gap:3px; }
.st-status-text b { font-size:16px; font-weight:700; letter-spacing:-.01em; }
.st-status.warn .st-status-text b { color:var(--warn); }
.st-status-text span { font-size:13px; color:var(--mute); }
.st-interval { display:flex; flex-direction:column; gap:4px; font-size:11.5px; font-weight:650; letter-spacing:.05em; text-transform:uppercase; color:var(--mute); }
.st-interval span { display:inline-flex; align-items:center; gap:5px; }
.st-interval select { font:inherit; font-size:13.5px; font-weight:550; letter-spacing:0; text-transform:none; color:var(--ink); height:36px; padding:0 30px 0 10px; border:1px solid var(--line); border-radius:9px; background:#fff; cursor:pointer; }
.st-interval select:focus-visible, .st-btn:focus-visible, .st-fmt:focus-visible { outline:2px solid var(--a); outline-offset:2px; }

/* cards */
.st-grid { display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr); gap:16px; margin-bottom:16px; align-items:start; }
.st-card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; margin-bottom:0; }
.st-section > .st-card { margin-bottom:16px; }
.st-card h3 { font-size:15px; font-weight:700; margin-bottom:12px; }
.st-muted { color:var(--mute); font-size:13.5px; }
.st-error { border-color:#eec6c2; background:#fdf3f2; color:var(--red); display:flex; align-items:center; gap:14px; justify-content:space-between; }

/* format picker */
.st-formats { display:flex; flex-direction:column; gap:8px; margin-bottom:14px; }
.st-fmt { display:flex; align-items:center; gap:12px; width:100%; text-align:left; font:inherit; color:inherit; cursor:pointer; padding:12px 14px; background:#fff; border:1px solid var(--line); border-radius:10px; transition:border-color .15s, background .15s; }
.st-fmt:hover { border-color:color-mix(in srgb,var(--a) 40%,#fff); }
.st-fmt.on { border-color:var(--a); background:color-mix(in srgb,var(--a) 6%,#fff); box-shadow:0 0 0 1px var(--a) inset; }
.st-fmt-ico { flex:none; width:38px; height:38px; border-radius:10px; display:grid; place-items:center; background:#f1ebe2; color:var(--mute); }
.st-fmt.on .st-fmt-ico { background:var(--a); color:#fff; }
.st-fmt-text { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.st-fmt-text b { font-size:14px; font-weight:680; }
.st-fmt-text small { font-size:12.5px; color:var(--mute); line-height:1.4; }
.st-radio { flex:none; width:18px; height:18px; border-radius:50%; border:1.5px solid #cfc4b6; position:relative; }
.st-fmt.on .st-radio { border-color:var(--a); }
.st-fmt.on .st-radio::after { content:''; position:absolute; inset:3px; border-radius:50%; background:var(--a); }

.st-checks { list-style:none; margin:0 0 16px; padding:0; display:flex; flex-direction:column; gap:7px; }
.st-checks li { display:flex; align-items:flex-start; gap:8px; font-size:13px; color:#4b4036; line-height:1.4; }
.st-checks svg { flex:none; margin-top:1px; color:var(--green); }

.st-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; font:inherit; font-size:13.5px; font-weight:650; padding:10px 16px; border-radius:10px; cursor:pointer; background:#fff; color:var(--ink); border:1px solid var(--line); }
.st-btn:hover:not(:disabled) { border-color:var(--a); color:var(--a); }
.st-btn.primary { width:100%; background:var(--a); color:#fff; border-color:var(--a); padding:12px 16px; font-size:14px; }
.st-btn.primary:hover:not(:disabled) { filter:brightness(.92); color:#fff; }
.st-btn:disabled { opacity:.65; cursor:default; }
.st-fine { margin-top:10px; font-size:12px; color:var(--mute); line-height:1.45; }

/* inside */
.st-inside-head { display:flex; justify-content:space-between; align-items:baseline; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
.st-inside-head h3 { margin:0; }
.st-inside-head span { font-size:12.5px; color:var(--mute); font-variant-numeric:tabular-nums; }
.st-table { width:100%; border-collapse:collapse; font-size:13px; }
.st-table th { text-align:left; font-size:11px; font-weight:700; letter-spacing:.07em; text-transform:uppercase; color:var(--mute); padding:6px 0; border-bottom:1px solid var(--line); }
.st-table td { padding:7px 0; border-bottom:1px solid #f3ede4; font-family:var(--mono,ui-monospace,monospace); font-size:12.5px; }
.st-table tr:last-child td { border-bottom:0; }
.st-table .num { text-align:right; font-variant-numeric:tabular-nums; }

/* history */
.st-history { list-style:none; margin:0; padding:0; }
.st-history li { display:grid; grid-template-columns:minmax(150px,1.2fr) minmax(70px,.6fr) minmax(70px,.6fr) minmax(0,2fr); gap:12px; padding:9px 0; border-top:1px solid #f3ede4; font-size:13px; align-items:center; }
.st-history li:first-child { border-top:0; padding-top:2px; }
.st-history .who { font-weight:600; }
.st-history .what { color:var(--a); font-weight:600; }
.st-history .size { color:var(--mute); font-variant-numeric:tabular-nums; text-align:right; }

/* how to */
.st-how { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:0 18px; }
.st-how summary { cursor:pointer; padding:14px 0; font-size:14px; font-weight:650; list-style:none; display:flex; justify-content:space-between; align-items:center; }
.st-how summary::-webkit-details-marker { display:none; }
.st-how summary::after { content:'+'; font-size:18px; color:var(--mute); }
.st-how[open] summary::after { content:'–'; }
.st-how-grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; padding:2px 0 18px; }
.st-how h4 { font-size:13px; margin-bottom:8px; }
.st-how ol { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:7px; font-size:13px; line-height:1.5; color:#4b4036; }
.st-how code { font-family:var(--mono,ui-monospace,monospace); font-size:12px; background:#f4eee5; padding:1px 5px; border-radius:4px; word-break:break-all; }

@media (max-width:860px) {
  .st-grid, .st-how-grid { grid-template-columns:1fr; }
  .st-history li { display:flex; flex-wrap:wrap; gap:2px 12px; }
  .st-history .when, .st-history .size { flex-basis:100%; }
  .st-history .size { text-align:left; }
}
`;

export default function Page() {
  return (
    <RequireAuth role="admin">
      <SettingsPage />
    </RequireAuth>
  );
}