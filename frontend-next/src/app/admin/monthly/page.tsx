'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import api from '../../../api/client';
import { dateStr, money } from '../../../lib/format';
import { IconSearch } from '../../../components/icons';

function Amt({ v }: { v: any }) {
  const n = Number(v) || 0;
  return <span className={n === 0 ? 'mr-zero' : ''}>{money(n)}</span>;
}

function MonthlyPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('');

  async function load() {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (company) params.set('company', company);
    const r = await api.get(`/reports/monthly.php?${params}`);
    setRows(r.rows);
    setCompanies(r.companies);
  }

  useEffect(() => { load(); }, [company]);

  const totals = useMemo(() => {
    const t = { deposit: 0, payable: 0, cashout: 0, giftcard: 0, balance: 0 };
    for (const r of rows) {
      t.deposit += Number(r.total_deposit) || 0;
      t.payable += Number(r.total_payable) || 0;
      t.cashout += Number(r.total_cashout) || 0;
      t.giftcard += Number(r.total_giftcard) || 0;
      t.balance += Number(r.total_balance) || 0;
    }
    return t;
  }, [rows]);

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Sales Reports</h1>
            <p>
              {rows.length} medrep{rows.length === 1 ? '' : 's'}
              {company ? ` from ${company}` : ' across all companies'}.
            </p>
          </div>
        </div>

        <form className="mr-bar" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <div className="mr-field" style={{ flex: '1 1 280px', maxWidth: 380 }}>
            <IconSearch />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name"
              aria-label="Search by name"
            />
          </div>
          <select className="mr-in" style={{ width: 210 }} value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Company">
            <option value="">All companies</option>
            {companies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className="mr-btn solid" type="submit"><IconSearch /> Search</button>
        </form>

        <div className="mr-panel mr-wrap">
          <table className="mr-table">
            <thead>
              <tr>
                <th>Medrep</th>
                <th className="r">Deposit</th>
                <th className="r">Payable</th>
                <th className="r">Cashout</th>
                <th className="r">Gift card</th>
                <th className="r">Balance</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="mr-empty">No results. Try a different name or company.</td></tr>}
              {rows.map((r) => {
                const bal = Number(r.total_balance) || 0;
                return (
                  <tr key={r.name}>
                    <td className="mr-person">
                      <Link className="n" href={`/admin/customers/${encodeURIComponent(r.name)}`}>{r.name}</Link>
                      <small>{r.company}</small>
                    </td>
                    <td className="r"><Amt v={r.total_deposit} /></td>
                    <td className="r"><Amt v={r.total_payable} /></td>
                    <td className="r"><Amt v={r.total_cashout} /></td>
                    <td className="r"><Amt v={r.total_giftcard} /></td>
                    <td className="r"><b className={bal < 0 ? 'mr-neg' : ''}>{money(bal)}</b></td>
                    <td className="mr-date-cell">{r.latest_transaction ? dateStr(r.latest_transaction) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 1 && (
              <tfoot>
                <tr>
                  <td>Total, {rows.length} medreps</td>
                  <td className="r">{money(totals.deposit)}</td>
                  <td className="r">{money(totals.payable)}</td>
                  <td className="r">{money(totals.cashout)}</td>
                  <td className="r">{money(totals.giftcard)}</td>
                  <td className="r">{money(totals.balance)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <MonthlyPage />
    </RequireAuth>
  );
}