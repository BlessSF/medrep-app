'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import RequireAuth from '../../../components/RequireAuth';
import { IconSearch, IconX, IconEye } from '../../../components/icons';
import api from '../../../api/client';
import { money, MONTH_NAMES } from '../../../lib/format';

function ReceivablesPage() {
  const now = new Date();
  const [type, setType] = useState<'receivable' | 'payable'>('receivable');
  const [scope, setScope] = useState<'alltime' | 'filtered' | 'date'>('alltime');
  const [month, setMonth] = useState(0); // 0 = All Months
  const [year, setYear] = useState(0);   // 0 = All Years
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [cutoffDate, setCutoffDate] = useState(now.toISOString().slice(0, 10));
  const [search, setSearch] = useState('');
  const [data, setData] = useState<any | null>(null);

  const useRange = rangeFrom !== '' && rangeTo !== '';

  useEffect(() => {
    const params = new URLSearchParams({ type, scope });
    if (scope === 'filtered') {
      if (useRange) {
        params.set('range_from', rangeFrom);
        params.set('range_to', rangeTo);
      } else {
        if (month) params.set('month', String(month));
        if (year) params.set('year', String(year));
      }
    }
    if (scope === 'date') params.set('date', cutoffDate);
    api.get(`/reports/receivables.php?${params}`).then(setData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, scope, month, year, rangeFrom, rangeTo, cutoffDate]);

  const scopeLabel = useMemo(() => {
    if (scope === 'alltime') return 'All Time';
    if (scope === 'date') return `As of ${cutoffDate}`;
    if (useRange) return `${rangeFrom} – ${rangeTo}`;
    return 'Selected Period';
  }, [scope, cutoffDate, useRange, rangeFrom, rangeTo]);

  // Client-side search across medrep name and company name, same
  // convention as the Monthly report's name/company search.
  const filteredByCompany = useMemo(() => {
    if (!data) return {};
    const q = search.trim().toLowerCase();
    if (!q) return data.by_company;
    const out: Record<string, any> = {};
    for (const [company, group] of Object.entries<any>(data.by_company)) {
      const companyMatches = company.toLowerCase().includes(q);
      const rows = companyMatches ? group.rows : group.rows.filter((r: any) => r.name.toLowerCase().includes(q));
      if (rows.length > 0) out[company] = { ...group, rows };
    }
    return out;
  }, [data, search]);

  const companyEntries = Object.entries(filteredByCompany);

  const isRec = type === 'receivable';
  const grand = data ? Math.abs(data.grand_total) : 0;

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Receivables &amp; Payables</h1>
            <p>Balances by company, per medrep.</p>
          </div>
        </div>

        <div className="mr-modes" role="tablist" aria-label="Balance type">
          <button type="button" role="tab" aria-selected={isRec} className={`mr-mode receivable ${isRec ? 'on' : ''}`} onClick={() => setType('receivable')}>Receivables</button>
          <button type="button" role="tab" aria-selected={!isRec} className={`mr-mode payable ${!isRec ? 'on' : ''}`} onClick={() => setType('payable')}>Payables</button>
        </div>

        <div className="mr-scope">
          <div className="mr-seg" role="group" aria-label="Scope">
            <button type="button" className={scope === 'alltime' ? 'on' : ''} onClick={() => setScope('alltime')}>All time</button>
            <button type="button" className={scope === 'filtered' ? 'on' : ''} onClick={() => setScope('filtered')}>Selected period</button>
            <button type="button" className={scope === 'date' ? 'on' : ''} onClick={() => setScope('date')}>As of date</button>
          </div>
        </div>

        {scope === 'filtered' && (
          <div className="mr-range">
            <label>Month
              <select className="mr-sel" value={month} disabled={useRange} onChange={(e) => setMonth(Number(e.target.value))}>
                <option value={0}>All months</option>
                {MONTH_NAMES.slice(1).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            <label>Year
              <select className="mr-sel" value={year} disabled={useRange} onChange={(e) => setYear(Number(e.target.value))}>
                <option value={0}>All years</option>
                {Array.from({ length: now.getFullYear() - 2022 + 1 }, (_, i) => 2022 + i).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>
            <label>Or from
              <input className="mr-date" type="date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} />
            </label>
            <label>To (any year)
              <input className="mr-date" type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
            </label>
            {useRange && (
              <button type="button" className="mr-btn" onClick={() => { setRangeFrom(''); setRangeTo(''); }}>
                <IconX /> Clear range
              </button>
            )}
          </div>
        )}

        {scope === 'date' && (
          <div className="mr-range">
            <label>Balance as of
              <input className="mr-date" type="date" value={cutoffDate} onChange={(e) => setCutoffDate(e.target.value)} />
            </label>
          </div>
        )}

        {data && (
          <>
            <div className={`mr-total ${type}`}>
              <div>
                <p>Total {isRec ? 'receivable' : 'payable'}, {scopeLabel.toLowerCase()}</p>
                <strong>{money(grand)}</strong>
                <p style={{ marginTop: 8 }}>
                  {data.total_medreps} medrep{data.total_medreps === 1 ? '' : 's'} in {Object.keys(data.by_company).length} compan{Object.keys(data.by_company).length === 1 ? 'y' : 'ies'}
                </p>
              </div>
              {companyEntries.length > 0 || search ? (
                <div className="mr-field">
                  <IconSearch />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search medrep or company" aria-label="Search medrep or company" />
                </div>
              ) : null}
            </div>

            {companyEntries.length === 0 && (
              <div className="mr-panel mr-empty">
                {search ? 'No medreps or companies match your search.' : 'Nothing to show for this filter.'}
              </div>
            )}

            {companyEntries.map(([company, group]: [string, any]) => {
              const share = grand > 0 ? Math.min(100, (Math.abs(group.subtotal) / grand) * 100) : 0;
              return (
                <section className={`mr-panel mr-co-block ${type}`} key={company}>
                  <div className="mr-co-head">
                    <h2>{company}</h2>
                    <small>{group.rows.length} medrep{group.rows.length === 1 ? '' : 's'}</small>
                    <span className="amt">{money(Math.abs(group.subtotal))}</span>
                  </div>
                  <div className="mr-share" title={`${share.toFixed(0)}% of the total`}><i style={{ width: `${share}%` }} /></div>
                  <table className="mr-table">
                    <thead><tr><th>Medrep</th><th className="r">Balance</th><th className="r" style={{ width: 1 }}><span style={{ position: 'absolute', left: -9999 }}>Profile</span></th></tr></thead>
                    <tbody>
                      {group.rows.map((r: any) => (
                        <tr key={r.name}>
                          <td><Link className="mr-name" href={`/admin/customers/${encodeURIComponent(r.name)}`}>{r.name}</Link></td>
                          <td className={`r mr-amt ${type}`}>{money(Math.abs(r.balance))}</td>
                          <td className="r">
                            <Link className="mr-ib" title="View profile" aria-label={`View profile of ${r.name}`} href={`/admin/customers/${encodeURIComponent(r.name)}`}>
                              <IconEye />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </>
        )}
      </div>
    </Layout>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <ReceivablesPage />
    </RequireAuth>
  );
}