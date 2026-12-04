'use client';

import { useEffect, useMemo, useState, Suspense, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import { Banner, Modal } from '../../../components/ui';
import api, { ApiError } from '../../../api/client';
import { money, dateStr } from '../../../lib/format';
import { IconEdit, IconBan, IconCheck, IconTrash, IconDownload, IconEye, IconPlus, IconSearch, IconX } from '../../../components/icons';

interface Medrep {
  name: string;
  company: string;
  balance: number;
  total_deposit: number;
  total_payable: number;
  blocked: boolean;
  last_activity: string;
}

function CustomersPage() {
  const searchParams = useSearchParams();
  const companyFilter = searchParams.get('company') || '';
  const [medreps, setMedreps] = useState<Medrep[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'receivable' | 'payable' | 'blocked'>('all');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editTarget, setEditTarget] = useState<Medrep | null>(null);
  const [newForm, setNewForm] = useState({ medrep_name: '', medrep_company: '' });
  const [editForm, setEditForm] = useState({ edit_name: '', edit_company: '' });

  async function load() {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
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

  useEffect(() => { load(); }, [companyFilter]);

  const counts = useMemo(() => ({
    all: medreps.length,
    receivable: medreps.filter((m) => m.balance >= 0).length,
    payable: medreps.filter((m) => m.balance < 0).length,
    blocked: medreps.filter((m) => m.blocked).length,
  }), [medreps]);

  const shown = medreps.filter((m) =>
    view === 'all' ? true : view === 'blocked' ? m.blocked : view === 'payable' ? m.balance < 0 : m.balance >= 0
  );

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Customers</h1>
            <p>{medreps.length} medrep{medreps.length === 1 ? '' : 's'} on file.</p>
          </div>
          <div className="mr-head-actions">
            <button className="mr-btn solid" onClick={() => setShowAdd(true)}><IconPlus /> Add medrep</button>
          </div>
        </div>
        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <div className="mr-bar">
          <div className="mr-field search" style={{ margin: 0, flex: '0 1 320px' }}>
            <IconSearch />
            <input
              placeholder="Search name or company"
              aria-label="Search name or company"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
            />
          </div>
          <div className="mr-seg" role="group" aria-label="Filter">
            <button type="button" className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>All<em>{counts.all}</em></button>
            <button type="button" className={view === 'receivable' ? 'on' : ''} onClick={() => setView('receivable')}>Receivable<em>{counts.receivable}</em></button>
            <button type="button" className={view === 'payable' ? 'on' : ''} onClick={() => setView('payable')}>Payable<em>{counts.payable}</em></button>
            <button type="button" className={view === 'blocked' ? 'on' : ''} onClick={() => setView('blocked')}>Blocked<em>{counts.blocked}</em></button>
          </div>
          {companyFilter && (
            <span className="mr-chip">
              {companyFilter}
              <Link href="/admin/customers" aria-label="Clear company filter" title="Clear company filter"><IconX size={13} /></Link>
            </span>
          )}
        </div>

        <div className="mr-panel mr-wrap">
          <table className="mr-table">
            <thead>
              <tr>
                <th>Medrep</th><th className="r">Deposit</th><th className="r">Payable</th>
                <th className="r">Balance</th><th>Last activity</th><th>Status</th><th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={7} className="mr-empty">No medreps found.</td></tr>}
              {shown.map((m) => {
                const isPayable = m.balance < 0;
                const profile = `/admin/customers/${encodeURIComponent(m.name)}`;
                return (
                  <tr key={m.name} className={m.blocked ? 'is-blocked' : ''}>
                    <td className="mr-person">
                      <Link className="n" href={profile}>{m.name}</Link>
                      <small><Link href={`/admin/companies/${encodeURIComponent(m.company)}`}>{m.company}</Link></small>
                    </td>
                    <td className="r">{money(m.total_deposit)}</td>
                    <td className="r">{money(m.total_payable)}</td>
                    <td className="r">
                      <span className={`mr-amt ${isPayable ? 'receivable' : 'payable'}`}>{money(Math.abs(m.balance))}</span>
                      <small className="mr-sub">{isPayable ? 'Payable' : 'Receivable'}</small>
                    </td>
                    <td className="mr-date-cell">{m.last_activity ? dateStr(m.last_activity) : '—'}</td>
                    <td><span className={`mr-status ${m.blocked ? 'blocked' : ''}`}><i />{m.blocked ? 'Blocked' : 'Active'}</span></td>
                    <td>
                      <div className="mr-row-actions">
                        <Link className="mr-ib" title="View profile" aria-label={`View profile of ${m.name}`} href={profile}><IconEye /></Link>
                        <a
                          className="mr-ib"
                          title="Download transactions (CSV)"
                          aria-label={`Download transactions of ${m.name}`}
                          href={api.rawUrl(`/export.php?medrep=${encodeURIComponent(m.name)}`)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <IconDownload />
                        </a>
                        <button className="mr-ib" title="Edit" aria-label={`Edit ${m.name}`} onClick={() => openEdit(m)}><IconEdit /></button>
                        <button
                          className={`mr-ib ${m.blocked ? 'ok' : 'warn'}`}
                          title={m.blocked ? 'Unblock' : 'Block'}
                          aria-label={`${m.blocked ? 'Unblock' : 'Block'} ${m.name}`}
                          onClick={() => toggleBlock(m)}
                        >
                          {m.blocked ? <IconCheck /> : <IconBan />}
                        </button>
                        <button className="mr-ib danger" title="Delete" aria-label={`Delete ${m.name}`} onClick={() => deleteCustomer(m)}><IconTrash /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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