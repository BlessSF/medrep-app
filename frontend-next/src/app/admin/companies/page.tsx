'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import { Banner } from '../../../components/ui';
import api, { ApiError } from '../../../api/client';
import { IconEdit, IconTrash, IconDownload, IconPlus, IconSearch, IconTick, IconX, IconSheet, IconFileText } from '../../../components/icons';
import { dateStr } from '../../../lib/format';

function CompaniesPage() {
  const [companies, setCompanies] = useState<any[]>([]);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);

  async function load() {
    const r = await api.get('/companies/index.php');
    setCompanies(r.companies);
  }
  useEffect(() => { load(); }, []);

  async function addCompany(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post('/companies/index.php', { action: 'add', name: newName });
      setMsg({ text: r.message, kind: 'success' });
      setNewName('');
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to add company.', kind: 'error' });
    }
  }

  async function saveRename(id: number) {
    try {
      const r = await api.post('/companies/index.php', { action: 'rename', id, name: renameValue });
      setMsg({ text: r.message, kind: 'success' });
      setRenaming(null);
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to rename.', kind: 'error' });
    }
  }

  async function del(id: number, name: string) {
    if (!confirm(`Delete company "${name}"? Existing customer records are left as-is.`)) return;
    await api.post('/companies/index.php', { action: 'delete', id });
    load();
  }

  const filtered = companies.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Companies</h1>
            <p>{companies.length} on file. Click a name to see its medreps.</p>
          </div>
          <div className="mr-head-actions">
            <a className="mr-btn" href={api.rawUrl('/export.php')}><IconFileText /> Export all as CSV</a>
            <a className="mr-btn" href={api.rawUrl('/export.php?format=xlsx')}><IconSheet /> Export by company as Excel</a>
          </div>
        </div>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <div className="mr-bar">
          <form className="mr-add" onSubmit={addCompany}>
            <div className="mr-field plain">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New company name" aria-label="New company name" required />
            </div>
            <button className="mr-btn solid" type="submit"><IconPlus /> Add company</button>
          </form>
          <div className="mr-field search">
            <IconSearch />
            <input placeholder="Search companies" aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>

        <div className="mr-panel mr-wrap">
          <table className="mr-table">
            <thead>
              <tr><th>Company</th><th>Records</th><th>Added</th><th className="r">Actions</th></tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={4} className="mr-empty">{q ? 'No company matches that search.' : 'No companies yet. Add the first one above.'}</td></tr>
              )}
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td>
                    {renaming === c.id ? (
                      <form className="mr-rename" onSubmit={(e) => { e.preventDefault(); saveRename(c.id); }}>
                        <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus aria-label="Company name" />
                        <button type="submit" className="mr-ib ok" title="Save name" aria-label="Save name"><IconTick /></button>
                        <button type="button" className="mr-ib" title="Cancel" aria-label="Cancel" onClick={() => setRenaming(null)}><IconX /></button>
                      </form>
                    ) : (
                      <span className="mr-co">
                        <Link href={`/admin/companies/${encodeURIComponent(c.name)}`}>{c.name}</Link>
                        <button className="mr-ib" title="Rename" aria-label={`Rename ${c.name}`} onClick={() => { setRenaming(c.id); setRenameValue(c.name); }}>
                          <IconEdit />
                        </button>
                      </span>
                    )}
                  </td>
                  <td className="mr-count">{c.record_count}</td>
                  <td className="mr-muted">{dateStr(c.created_at)}</td>
                  <td>
                    <div className="mr-row-actions">
                      <a className="mr-ib" title="Download CSV" aria-label={`Download ${c.name}`} href={api.rawUrl(`/export.php?company=${encodeURIComponent(c.name)}`)}>
                        <IconDownload />
                      </a>
                      <button className="mr-ib danger" title="Delete company" aria-label={`Delete ${c.name}`} onClick={() => del(c.id, c.name)}>
                        <IconTrash />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <CompaniesPage />
    </RequireAuth>
  );
}