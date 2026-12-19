import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  IndianRupee,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

const formatInr = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val || 0);

export function DashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/dashboard/summary')
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load dashboard metrics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const kpis = summary?.kpis || {
    totalInvoices: 0,
    directCount: 0,
    verifiedPoCount: 0,
    discrepancyInvoices: 0,
    totalSpend: 0,
    totalGst: 0,
  };

  return (
    <AppLayout
      title="Executive Purchase & Verification Dashboard"
      subtitle={`Isolated financial overview for ${user?.company?.name || 'your company'}`}
    >
      {error && <div className="notice-box notice-error">{error}</div>}

      {loading ? (
        <div className="dash-card">Loading company purchase metrics...</div>
      ) : (
        <>
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Total Invoices</span>
                <span className="kpi-icon kpi-blue"><FileText size={16} /></span>
              </div>
              <div className="kpi-value">{kpis.totalInvoices}</div>
              <div className="kpi-sub">All recorded &amp; verified bills</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Direct Upload Records</span>
                <span className="kpi-icon kpi-teal"><UploadCloud size={16} /></span>
              </div>
              <div className="kpi-value">{kpis.directCount}</div>
              <div className="kpi-sub">Logged directly without PO</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">PO-Verified Bills</span>
                <span className="kpi-icon kpi-blue"><ShieldCheck size={16} /></span>
              </div>
              <div className="kpi-value">{kpis.verifiedPoCount}</div>
              <div className="kpi-sub">{kpis.discrepancyInvoices} open discrepancy bill(s)</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">Total Purchase Spend</span>
                <span className="kpi-icon kpi-teal"><IndianRupee size={16} /></span>
              </div>
              <div className="kpi-value">{formatInr(kpis.totalSpend)}</div>
              <div className="kpi-sub">Includes {formatInr(kpis.totalGst)} GST</div>
            </div>
          </section>

          <section className="dash-two-col">
            <div className="dash-card">
              <div className="dash-card-header">
                <h2 className="dash-card-title">Recent Supplier Invoices</h2>
                <span className="dash-badge">Company-Scoped</span>
              </div>

              {summary?.recentInvoices?.length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Supplier</th>
                        <th>Workflow</th>
                        <th>Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.recentInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="font-strong">{inv.invoiceNumber}</td>
                          <td>{inv.supplier?.name || 'Direct Supplier'}</td>
                          <td>
                            <span className={`pill ${inv.workflowType === 'DIRECT' ? 'pill-teal' : 'pill-blue'}`}>
                              {inv.workflowType === 'DIRECT' ? 'Direct Record' : 'PO Verified'}
                            </span>
                          </td>
                          <td className="font-strong">{formatInr(inv.totalAmount)}</td>
                          <td>
                            <span className={`pill ${inv.status === 'DISCREPANCY' ? 'pill-warn' : 'pill-ok'}`}>
                              {inv.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty-note">No invoices recorded yet for this company.</p>
              )}
            </div>

            <div className="dash-card">
              <div className="dash-card-header">
                <h2 className="dash-card-title">Open Discrepancy Alerts</h2>
                <span className="dash-badge">AI Check</span>
              </div>

              {summary?.openDiscrepancies?.length ? (
                <div className="alert-stack">
                  {summary.openDiscrepancies.map((d) => (
                    <div key={d.id} className="alert-item">
                      <div className="alert-top">
                        <span className="alert-type">
                          <AlertTriangle size={14} /> {d.type}
                        </span>
                        <span className="alert-impact">+{formatInr(d.financialImpact)}</span>
                      </div>
                      <div className="alert-item-name">
                        {d.invoice?.invoiceNumber} &bull; {d.itemName}
                      </div>
                      <div className="alert-note">{d.note}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-clean">
                  <CheckCircle2 size={20} />
                  <span>Zero open discrepancies for your workspace.</span>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </AppLayout>
  );
}