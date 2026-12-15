'use client';

import { useEffect, useMemo, useState, Suspense, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import Monogram from '../../../components/Monogram';
import { Banner, Modal } from '../../../components/ui';
import api, { ApiError } from '../../../api/client';
import { money, dateStr } from '../../../lib/format';
import { IconEdit, IconBan, IconCheck, IconTrash, IconDownload } from '../../../components/icons';

interface Medrep {
  name: string;
  company: string;
  balance: number;
  total_deposit: number;
  total_payable: number;
  total_cashout?: number;
  giftcard_balance?: number;
  blocked: boolean;
  last_activity: string;
}

type Tone = 'in' | 'out' | 'even';
type Tab = 'all' | 'in' | 'out';

// balance < 0 -> owes the company ("Payable", red); > 0 -> "Receivable", green.
function tone(b: number): Tone {
  if (Math.abs(b) < 0.005) return 'even';
  return b < 0 ? 'out' : 'in';
}
const LABEL: Record<Tone, string> = { in: 'Receivable', out: 'Payable', even: 'Settled' };
const ARROW: Record<Tone, string> = { in: '▲', out: '▼', even: '•' };

function CustomersPage() {
  const searchParams = useSearchParams();
  const companyFilter = searchParams.get('company') || '';
  const [medreps, setMedreps] = useState<Medrep[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [sort, setSort] = useState<'name' | 'amount'>('name');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editTarget, setEditTarget] = useState<Medrep | null>(null);
  const [newForm, setNewForm] = useState({ medrep_name: '', medrep_company: '' });
  const [editForm, setEditForm] = useState({ edit_name: '', edit_company: '' });

  async function load() {
    const params = new URLSearchParams();
    if (companyFilter) params.set('company', companyFilter);
    const qs = params.toString();
    const r = await api.get(`/employees/medreps.php${qs ? `?${qs}` : ''}`);
    setMedreps(r.medreps);
  }

  async function loadCompanies() {
    const r = await api.get('/companies/index.php');
    setCompanies(r.companies.map((c: any) => c.name).sort());
  }

  useEffect(() => { loadCompanies(); }, []);
  useEffect(() => { load(); }, [companyFilter]);

  async function addMedrep(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post('/employees/medreps.php', newForm);
      setMsg({ text: r.message, kind: 'success' });
      setShowAdd(false);
      setNewForm({ medrep_name: '', medrep_company: '' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to add medrep.', kind: 'error' });
    }
  }

  async function toggleBlock(m: Medrep) {
    try {
      const r = await api.post(m.blocked ? '/employees/unblock.php' : '/employees/block.php', { name: m.name });
      setMsg({ text: r.message, kind: 'success' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Action failed.', kind: 'error' });
    }
  }

  async function deleteCustomer(m: Medrep) {
    if (!confirm(`Delete ALL records for "${m.name}"? This cannot be undone.`)) return;
    try {
      await api.post('/employees/delete_customer.php', { name: m.name });
      setMsg({ text: 'Customer deleted successfully.', kind: 'success' });
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Delete failed.', kind: 'error' });
    }
  }

  function openEdit(m: Medrep) {
    setEditTarget(m);
    setEditForm({ edit_name: m.name, edit_company: m.company });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await api.post('/employees/edit.php', { original_name: editTarget.name, ...editForm });
      setMsg({ text: 'Customer updated successfully.', kind: 'success' });
      setEditTarget(null);
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Update failed.', kind: 'error' });
    }
  }

  const stats = useMemo(() => {
    let inSum = 0, outSum = 0, inN = 0, outN = 0;
    for (const m of medreps) {
      const b = Number(m.balance) || 0;
      const t = tone(b);
      if (t === 'in') { inSum += b; inN++; }
      if (t === 'out') { outSum += Math.abs(b); outN++; }
    }
    return { inSum, outSum, inN, outN };
  }, [medreps]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = medreps.filter((m) => {
      if (tab !== 'all' && tone(Number(m.balance)) !== tab) return false;
      return !needle || m.name.toLowerCase().includes(needle) || (m.company || '').toLowerCase().includes(needle);
    });
    if (sort === 'amount') rows.sort((a, b) => Math.abs(Number(b.balance)) - Math.abs(Number(a.balance)));
    return rows;
  }, [medreps, q, tab, sort]);

  return (
    <Layout>
      <div className="pf">
        <header className="pf-head">
          <div className="pf-title">
            <h1>Customers</h1>
            <p>
              {medreps.length} medrep{medreps.length === 1 ? '' : 's'}
              {companyFilter && (
                <>
                  <span className="pf-co">{companyFilter}</span>
                  <Link href="/admin/customers" className="pf-clear">Clear filter ✕</Link>
                </>
              )}
            </p>
          </div>
          <button className="pf-btn primary" onClick={() => setShowAdd(true)}>+ Add medrep</button>
        </header>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <section className="pf-pos" aria-label="Receivable and payable totals">
          <button type="button" className={`pf-pos-card in${tab === 'in' ? ' on' : ''}`} onClick={() => setTab(tab === 'in' ? 'all' : 'in')} aria-pressed={tab === 'in'}>
            <span className="pf-pos-top"><i aria-hidden="true">▲</i> Receivable</span>
            <span className="pf-pos-amt">{money(stats.inSum)}</span>
            <span className="pf-pos-sub">{stats.inN} medrep{stats.inN === 1 ? '' : 's'} with a balance in their favour</span>
          </button>
          <button type="button" className={`pf-pos-card out${tab === 'out' ? ' on' : ''}`} onClick={() => setTab(tab === 'out' ? 'all' : 'out')} aria-pressed={tab === 'out'}>
            <span className="pf-pos-top"><i aria-hidden="true">▼</i> Payable</span>
            <span className="pf-pos-amt">{money(stats.outSum)}</span>
            <span className="pf-pos-sub">{stats.outN} medrep{stats.outN === 1 ? '' : 's'} who still owe</span>
          </button>
        </section>

        <section className="pf-card">
          <div className="pf-bar">
            <div className="pf-chips pf-chips-tight" role="tablist" aria-label="Filter by balance">
              <button type="button" role="tab" aria-selected={tab === 'all'} className={`pf-chip${tab === 'all' ? ' on' : ''}`} onClick={() => setTab('all')}>All <em>{medreps.length}</em></button>
              <button type="button" role="tab" aria-selected={tab === 'in'} className={`pf-chip in${tab === 'in' ? ' on' : ''}`} onClick={() => setTab('in')}>Receivable <em>{stats.inN}</em></button>
              <button type="button" role="tab" aria-selected={tab === 'out'} className={`pf-chip out${tab === 'out' ? ' on' : ''}`} onClick={() => setTab('out')}>Payable <em>{stats.outN}</em></button>
            </div>
            <div className="pf-tools">
              <label className="pf-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or company" aria-label="Search name or company" />
              </label>
              <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'amount')}>
                <option value="name">Sort: Name</option>
                <option value="amount">Sort: Biggest balance</option>
              </select>
            </div>
          </div>

          <div className="pf-table-wrap">
            <table className="pf-table pf-edge">
              <thead>
                <tr>
                  <th>Medrep</th>
                  <th className="r">Deposit</th>
                  <th className="r">Payable</th>
                  <th className="r">Cashout</th>
                  <th className="r">Gift Card</th>
                  <th className="r pf-balh">Balance</th>
                  <th className="c">Status</th>
                  <th>Last activity</th>
                  <th className="r">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={9} className="pf-none">No medreps found.</td></tr>}
                {shown.map((m) => {
                  const b = Number(m.balance) || 0;
                  const t = tone(b);
                  return (
                    <tr key={m.name} className={`pf-row ${t}`}>
                      <td>
                        <div className="pf-who2">
                          <Monogram name={m.name} size="sm" />
                          <div>
                            <Link className="pf-name" href={`/admin/customers/${encodeURIComponent(m.name)}`}>{m.name}</Link>
                            <Link className="pf-comp" href={`/admin/companies/${encodeURIComponent(m.company)}`}>{m.company}</Link>
                          </div>
                        </div>
                      </td>
                      <td className="r pf-money">{Number(m.total_deposit) > 0 ? money(m.total_deposit) : <span className="pf-dash">—</span>}</td>
                      <td className="r pf-money">{Number(m.total_payable) > 0 ? money(m.total_payable) : <span className="pf-dash">—</span>}</td>
                      <td className="r pf-money">{Number(m.total_cashout) > 0 ? money(m.total_cashout) : <span className="pf-dash">—</span>}</td>
                      <td className="r pf-money">{Number(m.giftcard_balance) > 0 ? money(m.giftcard_balance) : <span className="pf-dash">—</span>}</td>
                      <td className={`pf-balcell ${t}`}>
                        <b>{b < 0 ? '−' : ''}{money(Math.abs(b))}</b>
                        <span><i aria-hidden="true">{ARROW[t]}</i> {LABEL[t]}</span>
                      </td>
                      <td className="c">
                        <span
                          className={`pf-dot ${m.blocked ? 'off' : 'on'}`}
                          role="img"
                          title={m.blocked ? 'Blocked' : 'Active'}
                          aria-label={m.blocked ? 'Blocked' : 'Active'}
                        />
                      </td>
                      <td className="pf-when">{m.last_activity ? dateStr(m.last_activity) : <span className="pf-dash">—</span>}</td>
                      <td className="pf-acts">
                        <a
                          className="pf-ico"
                          title="Download transactions (CSV)"
                          aria-label={`Download transactions for ${m.name}`}
                          href={api.rawUrl(`/export.php?medrep=${encodeURIComponent(m.name)}`)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <IconDownload />
                        </a>
                        <button className="pf-ico" title="Edit" aria-label={`Edit ${m.name}`} onClick={() => openEdit(m)}><IconEdit /></button>
                        <button
                          className={`pf-ico${m.blocked ? '' : ' warn'}`}
                          title={m.blocked ? 'Unblock' : 'Block'}
                          aria-label={`${m.blocked ? 'Unblock' : 'Block'} ${m.name}`}
                          onClick={() => toggleBlock(m)}
                        >
                          {m.blocked ? <IconCheck /> : <IconBan />}
                        </button>
                        <button className="pf-ico danger" title="Delete" aria-label={`Delete ${m.name}`} onClick={() => deleteCustomer(m)}><IconTrash /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {showAdd && (
        <Modal title="Add medrep" onClose={() => setShowAdd(false)}>
          <form onSubmit={addMedrep}>
            <div className="field">
              <label>Name</label>
              <input value={newForm.medrep_name} onChange={(e) => setNewForm((f) => ({ ...f, medrep_name: e.target.value }))} required autoFocus />
            </div>
            <div className="field">
              <label>Company</label>
              <select
                value={newForm.medrep_company}
                onChange={(e) => setNewForm((f) => ({ ...f, medrep_company: e.target.value }))}
                required
              >
                <option value="" disabled>Select a company…</option>
                {companies.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <button className="btn" type="submit">Add</button>
          </form>
        </Modal>
      )}

      {editTarget && (
        <Modal title={`Edit "${editTarget.name}"`} onClose={() => setEditTarget(null)}>
          <form onSubmit={saveEdit}>
            <div className="field">
              <label>Name</label>
              <input value={editForm.edit_name} onChange={(e) => setEditForm((f) => ({ ...f, edit_name: e.target.value }))} required />
            </div>
            <div className="field">
              <label>Company</label>
              <select
                value={editForm.edit_company}
                onChange={(e) => setEditForm((f) => ({ ...f, edit_company: e.target.value }))}
                required
              >
                {!companies.includes(editForm.edit_company) && editForm.edit_company && (
                  <option value={editForm.edit_company}>{editForm.edit_company} (not in list)</option>
                )}
                {companies.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <button className="btn" type="submit">Save</button>
          </form>
        </Modal>
      )}
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <Suspense fallback={<Layout><div className="empty-state">Loading…</div></Layout>}>
        <CustomersPage />
      </Suspense>
    </RequireAuth>
  );
}