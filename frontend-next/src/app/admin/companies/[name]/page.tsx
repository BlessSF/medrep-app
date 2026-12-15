'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Layout from '../../../../components/Layout';
import RequireAuth from '../../../../components/RequireAuth';
import Monogram from '../../../../components/Monogram';
import { Modal, Banner } from '../../../../components/ui';
import api, { ApiError } from '../../../../api/client';
import { money, dateStr } from '../../../../lib/format';

interface Medrep {
  name: string;
  company: string;
  balance: number;
  total_deposit: number;
  total_payable: number;
  blocked: boolean;
  last_activity: string;
}

// balance < 0  -> the medrep owes the company ("Payable", red)
// balance >= 0 -> the company holds their money ("Receivable", green)
function position(b: number): { tone: 'in' | 'out' | 'even'; label: string } {
  if (Math.abs(b) < 0.005) return { tone: 'even', label: 'Settled' };
  return b < 0 ? { tone: 'out', label: 'Payable' } : { tone: 'in', label: 'Receivable' };
}

function CompanyProfilePage() {
  const params = useParams();
  const name = decodeURIComponent(String(params.name || ''));
  const [medreps, setMedreps] = useState<Medrep[] | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ text: string; kind: 'success' | 'error' } | null>(null);

  async function load() {
    const r = await api.get(`/employees/medreps.php?company=${encodeURIComponent(name)}`);
    setMedreps(r.medreps);
  }

  useEffect(() => { if (name) load(); }, [name]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    try {
      const r = await api.post('/employees/medreps.php', { medrep_name: newName, medrep_company: name });
      setMsg({ text: r.message, kind: 'success' });
      setNewName('');
      setShowAdd(false);
      load();
    } catch (err) {
      setMsg({ text: err instanceof ApiError ? err.message : 'Failed to add medrep.', kind: 'error' });
    }
  }

  const totals = useMemo(() => {
    if (!medreps) return null;
    const t = medreps.reduce(
      (acc, m) => ({
        deposit: acc.deposit + Number(m.total_deposit || 0),
        payable: acc.payable + Number(m.total_payable || 0),
        balance: acc.balance + Number(m.balance || 0),
      }),
      { deposit: 0, payable: 0, balance: 0 }
    );
    const sum = t.deposit + t.payable;
    return { ...t, depositShare: sum > 0 ? (t.deposit / sum) * 100 : 0, payableShare: sum > 0 ? (t.payable / sum) * 100 : 0 };
  }, [medreps]);

  const latest = useMemo(() => {
    const dates = (medreps || []).map((m) => m.last_activity).filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : '';
  }, [medreps]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (medreps || []).filter((m) => !needle || m.name.toLowerCase().includes(needle));
  }, [medreps, q]);

  if (!medreps || !totals) return <Layout><div className="empty-state">Loading…</div></Layout>;

  const net = position(totals.balance);

  return (
    <Layout>
      <div className="pf">
        <nav className="pf-crumb" aria-label="Breadcrumb">
          <Link href="/admin/companies">Companies</Link>
          <span aria-hidden="true">/</span>
          <b>{name}</b>
        </nav>

        <header className="pf-head">
          <Monogram name={name} size="lg" />
          <div className="pf-title">
            <h1>{name}</h1>
            <p>
              {medreps.length} medrep{medreps.length === 1 ? '' : 's'}
              {latest ? <> · last activity {dateStr(latest)}</> : null}
            </p>
          </div>
          <button className="pf-btn primary" onClick={() => setShowAdd(true)}>+ Add medrep</button>
        </header>

        <Banner message={msg?.text || ''} kind={msg?.kind || 'success'} />

        <section className="pf-card pf-ledger" aria-label="Company totals">
          <div className="pf-ledger-cell">
            <span className="pf-label">Total deposit</span>
            <span className="pf-fig">{money(totals.deposit)}</span>
          </div>
          <div className="pf-ledger-cell">
            <span className="pf-label">Total payable</span>
            <span className="pf-fig">{money(totals.payable)}</span>
          </div>
          <div className="pf-ledger-cell pf-ledger-net">
            <span className="pf-label">Net balance</span>
            <span className={`pf-fig pf-${net.tone}`}>{totals.balance < 0 ? '−' : ''}{money(Math.abs(totals.balance))}</span>
            <span className={`pf-tag ${net.tone}`}>{net.label}</span>
          </div>
          {totals.depositShare + totals.payableShare > 0 && (
            <>
            <progress
              className="pf-split"
              max={100}
              value={Math.round(totals.depositShare)}
              aria-label={`Deposit ${Math.round(totals.depositShare)} percent, payable ${Math.round(totals.payableShare)} percent`}
            />
            <div className="pf-split-key">
              <span><i className="in" /> Deposited · {Math.round(totals.depositShare)}%</span>
              <span><i className="out" /> Payable · {Math.round(totals.payableShare)}%</span>
            </div>
            </>
          )}
        </section>

        <section className="pf-card">
          <div className="pf-bar">
            <div>
              <h2>Medreps</h2>
              <small>{shown.length === medreps.length ? `${medreps.length} in ${name}` : `${shown.length} of ${medreps.length} shown`}</small>
            </div>
            {medreps.length > 6 && (
              <label className="pf-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medrep" aria-label="Search medrep" />
              </label>
            )}
          </div>

          <div className="pf-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>Medrep</th>
                  <th className="r">Deposit</th>
                  <th className="r">Payable</th>
                  <th className="r">Balance</th>
                  <th>Last activity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={6} className="pf-none">{medreps.length === 0 ? 'No medreps under this company yet.' : 'No medrep matches your search.'}</td></tr>}
                {shown.map((m) => {
                  const p = position(m.balance);
                  return (
                    <tr key={m.name} className={`pf-row ${p.tone}`}>
                      <td>
                        <Link className="pf-who" href={`/admin/customers/${encodeURIComponent(m.name)}`}>
                          <Monogram name={m.name} size="sm" />
                          <span>{m.name}</span>
                        </Link>
                      </td>
                      <td className="r pf-money">{Number(m.total_deposit) > 0 ? money(m.total_deposit) : <span className="pf-dash">—</span>}</td>
                      <td className="r pf-money">{Number(m.total_payable) > 0 ? money(m.total_payable) : <span className="pf-dash">—</span>}</td>
                      <td className="r">
                        <span className={`pf-bal ${p.tone}`}>{m.balance < 0 ? '−' : ''}{money(Math.abs(m.balance))}</span>
                        <span className={`pf-cap ${p.tone}`}>{p.label}</span>
                      </td>
                      <td className="pf-when">{m.last_activity ? dateStr(m.last_activity) : <span className="pf-dash">—</span>}</td>
                      <td><span className={`pf-state ${m.blocked ? 'off' : 'on'}`}>{m.blocked ? 'Blocked' : 'Active'}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {showAdd && (
        <Modal title={`Add medrep to ${name}`} onClose={() => setShowAdd(false)}>
          <form onSubmit={handleAdd}>
            <div className="field">
              <label>Medrep name</label>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} required autoFocus />
            </div>
            <div className="field">
              <label>Company</label>
              <input value={name} disabled />
            </div>
            <button className="btn" type="submit">Add medrep</button>
          </form>
        </Modal>
      )}
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <CompanyProfilePage />
    </RequireAuth>
  );
}