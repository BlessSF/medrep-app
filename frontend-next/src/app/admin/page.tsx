'use client';

import { useEffect, useState } from 'react';
import Layout from '../../components/Layout';
import RequireAuth from '../../components/RequireAuth';
import api from '../../api/client';
import { dateStr, money } from '../../lib/format';

const KINDS: { key: string; label: string; cls: string }[] = [
  { key: 'deposit', label: 'Deposit', cls: 'deposit' },
  { key: 'dinein', label: 'Dine in', cls: 'dinein' },
  { key: 'takeout', label: 'Takeout', cls: 'takeout' },
  { key: 'cashout', label: 'Cashout', cls: 'cashout' },
];

function DashboardPage() {
  const [data, setData] = useState<any | null>(null);

  useEffect(() => {
    api.get('/reports/dashboard.php').then(setData);
  }, []);

  if (!data) return <Layout><div className="empty-state">Loading…</div></Layout>;

  const negative = data.total_balance < 0;

  return (
    <Layout>
      <div className="mr">
        <div className="mr-head">
          <div>
            <h1>Dashboard</h1>
            <p>Where every medrep account stands right now.</p>
          </div>
        </div>

        <dl className="mr-panel mr-ledger">
          <div>
            <dt>Total deposits</dt>
            <dd>{money(data.total_deposit)}</dd>
          </div>
          <div data-op="−">
            <dt>Total payable</dt>
            <dd>{money(data.total_payable)}</dd>
          </div>
          <div data-op="=" className={'net' + (negative ? ' neg' : '')}>
            <dt>Net balance</dt>
            <dd>{money(data.total_balance)}</dd>
          </div>
        </dl>

        <dl className="mr-facts">
          <div><dt>cashed out</dt><dd>{money(data.total_cashout)}</dd></div>
          <div><dt>in gift cards</dt><dd>{money(data.total_giftcard_balance)}</dd></div>
          <div><dt>medreps on file</dt><dd>{data.medrep_count}</dd></div>
          <div><dt>companies</dt><dd>{data.company_count}</dd></div>
        </dl>

        <section className="mr-panel">
          <div className="mr-sect">
            <h2>Latest transactions</h2>
            <span>{data.latest_transactions.length} most recent</span>
          </div>
          <div className="mr-wrap">
            <table className="mr-table">
              <thead>
                <tr><th>Medrep</th><th>Entry</th><th>Remarks</th><th>Recorded</th></tr>
              </thead>
              <tbody>
                {data.latest_transactions.length === 0 && (
                  <tr><td colSpan={4} className="mr-empty">No transactions yet.</td></tr>
                )}
                {data.latest_transactions.map((r: any) => {
                  const entries = KINDS.filter((k) => Number(r[k.key]) > 0);
                  return (
                    <tr key={r.id}>
                      <td className="mr-who"><b>{r.name}</b><small>{r.company}</small></td>
                      <td>
                        {entries.length === 0 ? (
                          <span className="mr-muted">No amount</span>
                        ) : (
                          <div className="mr-entries">
                            {entries.map((k) => (
                              <div key={k.key} className={`mr-entry ${k.cls}`}>
                                <i /><span>{k.label}</span><b>{money(r[k.key])}</b>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="mr-remark">{r.remarks}</td>
                      <td className="mr-date-cell">{dateStr(r.created_at)}</td>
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
      <DashboardPage />
    </RequireAuth>
  );
}