'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Layout from '../../../../components/Layout';
import RequireAuth from '../../../../components/RequireAuth';
import Monogram from '../../../../components/Monogram';
import PfEditCell from '../../../../components/PfEditCell';
import { Banner } from '../../../../components/ui';
import api, { ApiError } from '../../../../api/client';
import { money, dateStr, MONTH_NAMES } from '../../../../lib/format';
import { IconTrash, IconDownload } from '../../../../components/icons';

const TYPES: Array<{ value: string; label: string }> = [
  { value: 'dinein', label: 'Dine In' },
  { value: 'takeout', label: 'Takeout' },
  { value: 'deposit', label: 'Deposit' },
  { value: 'cashout', label: 'Cash Out' },
  { value: 'interest', label: 'Interest' },
  { value: 'giftcard', label: 'Gift Card' },
];

const signed = (n: number) => (n < 0 ? '−' : '') + money(Math.abs(n));

// balance < 0 -> owes the company ("Payable"); >= 0 -> "Receivable"
function position(b: number): { tone: 'in' | 'out' | 'even'; label: string } {
  if (Math.abs(b) < 0.005) return { tone: 'even', label: 'Settled' };
  return b < 0 ? { tone: 'out', label: 'Payable' } : { tone: 'in', label: 'Receivable' };
}

// "Dec 4, 2026, 05:55 PM" -> ["Dec 4, 2026", "05:55 PM"] (falls back to the whole string).
function splitWhen(v: string): [string, string] {
  const s = dateStr(v);
  const i = s.lastIndexOf(', ');
  return i > 0 ? [s.slice(0, i), s.slice(i + 2)] : [s, ''];
}

function CustomerProfilePage() {
  const params = useParams();
  const name = decodeURIComponent(String(params.name || ''));
  const [data, setData] = useState<any | null>(null);
  // '' means "All years" / "All months".
  const [year, setYear] = useState<number | ''>(new Date().getFullYear());
  const [month, setMonth] = useState<number | ''>('');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [quickAdd, setQuickAdd] = useState({ type: 'dinein', amount: '', payment_method: 'na', card: '', remarks: '' });
  const [bankChoice, setBankChoice] = useState<'maya' | 'metrobank' | 'others'>('maya');

  async function load() {
    const r = await api.get(`/employees/profile.php?name=${encodeURIComponent(name)}${year !== '' ? `&year=${year}` : ''}${month !== '' ? `&month=${month}` : ''}`);
    setData(r);
  }

  useEffect(() => { if (name) load(); }, [name, year, month]);

  // Running total: same per-row delta formula the backend uses for the
  // overall balance (compute_balance in api_helpers.php), applied
  // cumulatively oldest-first, then mapped back onto the newest-first rows.
  // Must stay above any early return (Rules of Hooks).
  const runningTotals = useMemo(() => {
    const rows = [...(data?.records || [])].reverse();
    let running = 0;
    const byId = new Map<number, number>();
    for (const r of rows) {
      const method = (r.payment_method || '').toString().trim().toLowerCase();
      const isCard = method === 'card';
      const payable = isCard ? 0 : (Number(r.dinein) || 0) + (Number(r.takeout) || 0) + (Number(r.giftcard) || 0);
      const cashoutPart = isCard ? 0 : (Number(r.cashout) || 0) + (Number(r.interest) || 0);
      const delta = (Number(r.deposit) || 0) + (Number(r.receiver_amount) || 0) - payable - cashoutPart - (Number(r.sender_amount) || 0);
      running += delta;
      byId.set(r.id, running);
    }
    return byId;
  }, [data?.records]);

  async function addQuick(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post('/employees/transaction/add.php', {
        name, company: data?.employee?.company, ...quickAdd, amount: parseFloat(quickAdd.amount || '0'),
      });
      setMsg({ text: r.message, kind: 'success' });
      setQuickAdd({ type: 'dinein', amount: '', payment_method: 'na', card: '', remarks: '' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to add.', kind: 'error' });
    }
  }

  async function updateField(id: number, field: string, value: string) {
    await api.post('/employees/transaction/update.php', { id, field, value });
    load();
  }

  async function deleteRow(id: number) {
    if (!confirm('Delete this transaction row?')) return;
    await api.post('/employees/transaction/delete.php', { id });
    load();
  }

  // Download links honour the year/month filter applied to the table.
  function exportUrl(format: 'csv' | 'xlsx' | 'pdf') {
    const params = new URLSearchParams({ medrep: name, format });
    if (year !== '') params.set('year', String(year));
    if (month !== '') params.set('month', String(month));
    return api.rawUrl(`/export.php?${params.toString()}`);
  }

  if (!data) return <Layout><div className="empty-state">Loading…</div></Layout>;

  const t = data.totals;
  const bal = position(Number(t.balance));
  const yearlySummary: Array<{ year: number; net: number }> = data.yearly_summary || [];

  const currentYear = new Date().getFullYear();
  const historyYears = yearlySummary.map((y) => y.year);
  const minYear = historyYears.length ? Math.min(...historyYears, currentYear) : currentYear - 5;
  const yearOptions: number[] = [];
  for (let y = currentYear; y >= minYear; y--) yearOptions.push(y);

  const num = (v: any) => (Number(v) > 0 ? Number(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : null);
  const isBlocked = !!data.blocked;
  const company: string = data.employee.company || '';

  return (
    <Layout
      sidebarStatus={
        <span className={`sidebar-status-dot ${data.blocked ? 'blocked' : 'active'}`} title={data.blocked ? 'Blocked' : 'Active'} />
      }
    >
      <div className="pf">
        <nav className="pf-crumb" aria-label="Breadcrumb">
          <Link href="/admin/customers">Customers</Link>
          <span aria-hidden="true">/</span>
          <b>{data.employee.name}</b>
        </nav>

        <header className="pf-head">
          <Monogram name={data.employee.name} size="lg" />
          <div className="pf-title">
            <h1>{data.employee.name}</h1>
            <p>
              {company ? <Link className="pf-co" href={`/admin/companies/${encodeURIComponent(company)}`}>{company}</Link> : 'No company'}
              <span className={`pf-state ${isBlocked ? 'off' : 'on'}`}>{isBlocked ? 'Blocked' : 'Active'}</span>
            </p>
          </div>
        </header>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <section className="pf-hero" aria-label="Balance summary">
          <div className={`pf-card pf-balance ${bal.tone}`}>
            <span className="pf-label">Current balance</span>
            <span className="pf-big">{signed(Number(t.balance))}</span>
            <span className={`pf-tag ${bal.tone}`}>{bal.label}</span>
            {yearlySummary.length > 0 && (
              <ul className="pf-years" aria-label="Yearly summary">
                {yearlySummary.map((y) => {
                  const p = position(Number(y.net));
                  return (
                    <li key={y.year} className={p.tone}>
                      <b>{y.year}</b>
                      <span>{p.label} {money(Math.abs(y.net))}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="pf-minis">
            <div className="pf-card pf-mini"><span className="pf-label">Total deposit</span><span className="pf-fig">{money(t.total_deposit)}</span></div>
            <div className="pf-card pf-mini"><span className="pf-label">Total payable</span><span className="pf-fig">{money(t.total_payable)}</span></div>
            <div className="pf-card pf-mini"><span className="pf-label">Cashed out</span><span className="pf-fig">{money(t.total_cashout)}</span></div>
            <div className="pf-card pf-mini"><span className="pf-label">Gift card balance</span><span className="pf-fig">{money(t.giftcard_balance)}</span></div>
          </div>
        </section>

        <section className="pf-card pf-add">
          <div className="pf-bar">
            <h2>Quick add</h2>
            <small>Records a new transaction for {data.employee.name}</small>
          </div>
          <form onSubmit={addQuick}>
            <div className="pf-chips" role="radiogroup" aria-label="Transaction type">
              {TYPES.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={quickAdd.type === o.value}
                  className={`pf-chip${quickAdd.type === o.value ? ' on' : ''}`}
                  onClick={() => setQuickAdd((f) => ({ ...f, type: o.value }))}
                >
                  {o.label}
                </button>
              ))}
            </div>

            <div className="pf-add-row">
              <label className="pf-field pf-field-amount">
                <span>Amount</span>
                <div className="pf-amount">
                  <b>₱</b>
                  <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={quickAdd.amount} onChange={(e) => setQuickAdd((f) => ({ ...f, amount: e.target.value }))} required />
                </div>
              </label>

              <label className="pf-field">
                <span>Payment method</span>
                <select
                  value={quickAdd.payment_method}
                  onChange={(e) => {
                    const pm = e.target.value;
                    setQuickAdd((f) => ({
                      ...f,
                      payment_method: pm,
                      card: pm === 'card' ? (bankChoice === 'others' ? '' : (bankChoice === 'maya' ? 'Maya' : 'Metro Bank')) : '',
                    }));
                  }}
                >
                  <option value="na">N/A</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card/Swipe</option>
                  <option value="paid">Paid</option>
                  <option value="giftcard">Gift Card</option>
                </select>
              </label>

              {quickAdd.payment_method === 'card' && (
                <label className="pf-field">
                  <span>Bank</span>
                  <select
                    value={bankChoice}
                    onChange={(e) => {
                      const choice = e.target.value as 'maya' | 'metrobank' | 'others';
                      setBankChoice(choice);
                      setQuickAdd((f) => ({ ...f, card: choice === 'maya' ? 'Maya' : choice === 'metrobank' ? 'Metro Bank' : '' }));
                    }}
                  >
                    <option value="maya">Maya</option>
                    <option value="metrobank">Metro Bank</option>
                    <option value="others">Others</option>
                  </select>
                </label>
              )}

              {quickAdd.payment_method === 'card' && bankChoice === 'others' && (
                <label className="pf-field">
                  <span>Card / bank name</span>
                  <input value={quickAdd.card} onChange={(e) => setQuickAdd((f) => ({ ...f, card: e.target.value }))} placeholder="Specify card/bank name" required />
                </label>
              )}

              <label className="pf-field pf-field-grow">
                <span>Remarks <em>optional</em></span>
                <input value={quickAdd.remarks} onChange={(e) => setQuickAdd((f) => ({ ...f, remarks: e.target.value }))} placeholder="e.g. balance last transaction" />
              </label>

              <button className="pf-btn primary pf-add-btn" type="submit">Add transaction</button>
            </div>
          </form>
        </section>

        <section className="pf-card">
          <div className="pf-bar">
            <div>
              <h2>Transaction history</h2>
              <small>
                {data.records.length} entr{data.records.length === 1 ? 'y' : 'ies'} · {month === '' ? 'all months' : MONTH_NAMES[Number(month)]}, {year === '' ? 'all years' : year}
              </small>
            </div>
            <div className="pf-tools">
              <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">All months</option>
                {MONTH_NAMES.slice(1).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">All years</option>
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <span className="pf-sep" aria-hidden="true" />
              <a className="pf-btn" href={exportUrl('csv')} target="_blank" rel="noopener noreferrer"><IconDownload size={14} /> CSV</a>
              <a className="pf-btn" href={exportUrl('xlsx')} target="_blank" rel="noopener noreferrer"><IconDownload size={14} /> Excel</a>
              <a className="pf-btn" href={exportUrl('pdf')} target="_blank" rel="noopener noreferrer"><IconDownload size={14} /> PDF</a>
            </div>
          </div>

          <div className="pf-table-wrap">
            <table className="pf-table pf-wide">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="r">Dine In</th><th className="r">Takeout</th><th className="r">Deposit</th>
                  <th className="r">Cashout</th><th className="r">Interest</th><th className="r">Gift Card</th>
                  <th>Transfer</th><th>Method</th>
                  <th className="r">Running total</th>
                  <th>Remarks</th>
                  <th className="pf-act-h"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {data.records.length === 0 && <tr><td colSpan={12} className="pf-none">No transactions in this period.</td></tr>}
                {data.records.map((r: any) => {
                  const running = runningTotals.get(r.id) ?? 0;
                  const p = position(running);
                  const [d, tm] = splitWhen(r.created_at);
                  const transferName = r.sender_amount > 0 ? r.receiver_name : (r.receiver_amount > 0 ? r.sender_name : '');
                  const transferAmount = r.sender_amount > 0 ? r.sender_amount : (r.receiver_amount > 0 ? r.receiver_amount : 0);
                  const rowBlocked = r.block && String(r.block).toLowerCase() === 'block';
                  const method = (r.payment_method || '').toString().trim();
                  const hasMethod = method !== '' && method.toLowerCase() !== 'na';
                  const amountCell = (field: string, extra = '') => (
                    <td className={`r pf-money${extra}`}>
                      <PfEditCell
                        value={r[field] > 0 ? String(r[field]) : ''}
                        display={num(r[field]) ?? <span className="pf-dash">—</span>}
                        onSave={(v: string) => updateField(r.id, field, v)}
                      />
                    </td>
                  );
                  return (
                    <tr key={r.id} className={`pf-row ${p.tone}`}>
                      <td className="pf-when-cell">
                        <PfEditCell
                          value={r.created_at}
                          title="Click to edit (server time)"
                          display={<><span className="pf-d">{d}</span>{tm && <span className="pf-t">{tm}</span>}</>}
                          onSave={(v: string) => updateField(r.id, 'created_at', v)}
                        />
                        <span className="pf-by">
                          {r.cashier || '—'}
                          {rowBlocked && <em className="pf-state off">Blocked</em>}
                        </span>
                      </td>
                      {amountCell('dinein')}
                      {amountCell('takeout')}
                      {amountCell('deposit', ' pf-credit')}
                      {amountCell('cashout')}
                      {amountCell('interest')}
                      {amountCell('giftcard')}
                      <td>
                        {transferAmount > 0
                          ? <><span className="pf-sub-name">{transferName || '—'}</span><span className="pf-sub-amt">{money(transferAmount)}</span></>
                          : <span className="pf-dash">—</span>}
                      </td>
                      <td>
                        {hasMethod
                          ? <><span className="pf-method">{method}</span>{r.card && <span className="pf-sub-name">{r.card}</span>}</>
                          : <span className="pf-dash">—</span>}
                      </td>
                      <td className="r">
                        <span className={`pf-bal ${p.tone}`}>{signed(running)}</span>
                        <span className={`pf-cap ${p.tone}`}>{p.label}</span>
                      </td>
                      <td className="pf-remarks-cell">
                        <PfEditCell
                          value={r.remarks || ''}
                          display={r.remarks ? <span className="pf-remarks">{r.remarks}</span> : <span className="pf-dash">Add note</span>}
                          onSave={(v: string) => updateField(r.id, 'remarks', v)}
                        />
                      </td>
                      <td className="pf-act">
                        <button className="pf-del" title="Delete transaction" aria-label="Delete transaction" onClick={() => deleteRow(r.id)}><IconTrash size={15} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <CustomerProfilePage />
    </RequireAuth>
  );
}