import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  FileText,
  Filter,
  IndianRupee,
  Layers,
  TrendingUp,
} from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest, buildApiUrl } from '../api/client.js';

const formatInr = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(val || 0);

export function ReportsPage() {
  const [workflow, setWorkflow] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [month, setMonth] = useState('ALL');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    const params = new URLSearchParams({ workflow, status, month });
    apiRequest(`/api/reports/analytics?${params.toString()}`)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load analytics report.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [workflow, status, month]);

  async function handleDownload(type) {
    setDownloading(type);
    setError('');
    setNotice('');
    try {
      const token = localStorage.getItem('invoiceinsight_token');
      const params = new URLSearchParams({ workflow, status, month });
      const endpoint = type === 'excel' ? '/api/reports/export/excel' : '/api/reports/export/pdf';
      const ext = type === 'excel' ? 'xlsx' : 'pdf';

            const response = await fetch(buildApiUrl(`${endpoint}?${params.toString()}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `InvoiceInsight_Report_${new Date().toISOString().slice(0, 10)}.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setNotice(`Downloaded ${ext.toUpperCase()} report cleanly.`);
    } catch (err) {
      setError(err.message || 'Failed to download report.');
    } finally {
      setDownloading('');
    }
  }

  const totals = report?.totals || { invoiceCount: 0, taxableAmount: 0, gstAmount: 0, totalAmount: 0 };
  const monthlyGst = report?.monthlyGst || [];
  const suppliers = report?.supplierAnalytics || [];
  const categories = report?.categoryBreakdown || [];
  const ledger = report?.ledger || [];

  return (
    <AppLayout
      title="Purchase Intelligence & GST Reports"
      subtitle="Live SQL JOIN & GROUP BY analytics with Excel (.xlsx) and PDF report downloads"
    >
      {error && <div className="notice-box notice-error">{error}</div>}
      {notice && <div className="notice-box notice-success">{notice}</div>}

      <section className="dash-card">
        <div className="dash-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <h2 className="dash-card-title">
            <Filter size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Report Filters &amp; Export
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={Boolean(downloading)}
              onClick={() => handleDownload('excel')}
            >
              <FileSpreadsheet size={15} />
              {downloading === 'excel' ? 'Preparing Excel...' : 'Export Excel (.xlsx)'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ width: 'auto', marginTop: 0 }}
              disabled={Boolean(downloading)}
              onClick={() => handleDownload('pdf')}
            >
              <FileText size={15} />
              {downloading === 'pdf' ? 'Preparing PDF...' : 'Export PDF Report'}
            </button>
          </div>
        </div>

        <div className="form-row-3">
          <div className="field">
            <label className="field-label" htmlFor="repWorkflow">Workflow Mode</label>
            <select
              id="repWorkflow"
              className="input"
              value={workflow}
              onChange={(e) => setWorkflow(e.target.value)}
            >
              <option value="ALL">All Workflows (Direct + PO)</option>
              <option value="DIRECT">Direct Record Only</option>
              <option value="VERIFIED_PO">PO Verified Only</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="repStatus">Verification Status</label>
            <select
              id="repStatus"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="RECORDED">RECORDED</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="DISCREPANCY">DISCREPANCY</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="repMonth">Month (YYYY-MM)</label>
            <select
              id="repMonth"
              className="input"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              <option value="ALL">All Months</option>
              {monthlyGst.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.monthKey} ({m.invoiceCount} bills)
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Filtered Invoices</span>
            <span className="kpi-icon kpi-blue"><FileText size={16} /></span>
          </div>
          <div className="kpi-value">{totals.invoiceCount}</div>
          <div className="kpi-sub">Matching selected report filters</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Taxable Purchase Value</span>
            <span className="kpi-icon kpi-teal"><Layers size={16} /></span>
          </div>
          <div className="kpi-value">{formatInr(totals.taxableAmount)}</div>
          <div className="kpi-sub">Pre-tax goods &amp; services value</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Total GST Credit</span>
            <span className="kpi-icon kpi-blue"><TrendingUp size={16} /></span>
          </div>
          <div className="kpi-value">{formatInr(totals.gstAmount)}</div>
          <div className="kpi-sub">CGST + SGST + IGST combined</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Grand Spend</span>
            <span className="kpi-icon kpi-teal"><IndianRupee size={16} /></span>
          </div>
          <div className="kpi-value">{formatInr(totals.totalAmount)}</div>
          <div className="kpi-sub">Total invoice payable amount</div>
        </div>
      </section>

      {loading ? (
        <div className="dash-card">Running SQL analytics queries...</div>
      ) : (
        <>
          <div className="dash-two-col">
            <section className="dash-card">
              <div className="dash-card-header">
                <h2 className="dash-card-title">
                  <BarChart3 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                  Monthly GST Summary
                </h2>
                <span className="dash-badge">SQL GROUP BY</span>
              </div>
              {monthlyGst.length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Bills</th>
                        <th>Taxable</th>
                        <th>CGST + SGST + IGST</th>
                        <th>Total Spend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyGst.map((m) => (
                        <tr key={m.monthKey}>
                          <td className="font-strong nowrap">{m.monthKey}</td>
                          <td>{m.invoiceCount}</td>
                          <td className="nowrap">{formatInr(m.taxableAmount)}</td>
                          <td className="nowrap">{formatInr(m.cgst + m.sgst + m.igst)}</td>
                          <td className="font-strong nowrap">{formatInr(m.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty-note">No monthly records yet.</p>
              )}
            </section>

            <section className="dash-card">
              <div className="dash-card-header">
                <h2 className="dash-card-title">Supplier-Wise Spend &amp; Alerts</h2>
                <span className="dash-badge">SQL LEFT JOIN</span>
              </div>
              {suppliers.length ? (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Supplier</th>
                        <th>Bills</th>
                        <th>Total Spend</th>
                        <th>Open Alert Rs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {suppliers.map((s) => (
                        <tr key={s.supplierId}>
                          <td>
                            <div className="font-strong">{s.supplierName}</div>
                            <div className="sub-meta">{s.city} &bull; {s.gstin}</div>
                          </td>
                          <td>{s.invoiceCount}</td>
                          <td className="font-strong nowrap">{formatInr(s.totalSpend)}</td>
                          <td className="nowrap">
                            <span className={`pill ${s.openDiscrepancyValue > 0 ? 'pill-warn' : 'pill-ok'}`}>
                              {formatInr(s.openDiscrepancyValue)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty-note">No suppliers registered yet.</p>
              )}
            </section>
          </div>

          <section className="dash-card">
            <div className="dash-card-header">
              <h2 className="dash-card-title">Category &amp; Workflow Spend Breakdown</h2>
              <span className="dash-badge">{categories.length} Group(s)</span>
            </div>
            {categories.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Workflow</th>
                      <th>Invoices</th>
                      <th>Total GST</th>
                      <th>Total Spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c, idx) => (
                      <tr key={`${c.category}-${c.workflowType}-${idx}`}>
                        <td className="font-strong">{c.category}</td>
                        <td>
                          <span className={`pill ${c.workflowType === 'DIRECT' ? 'pill-teal' : 'pill-blue'}`}>
                            {c.workflowType}
                          </span>
                        </td>
                        <td>{c.invoiceCount}</td>
                        <td className="nowrap">{formatInr(c.gstTotal)}</td>
                        <td className="font-strong nowrap">{formatInr(c.totalSpend)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty-note">No category records yet.</p>
            )}
          </section>

          <section className="dash-card">
            <div className="dash-card-header">
              <h2 className="dash-card-title">Joined Purchase &amp; GST Ledger ({ledger.length})</h2>
              <span className="dash-badge">INNER + LEFT JOIN</span>
            </div>
            {ledger.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Date</th>
                      <th>Supplier &amp; PO</th>
                      <th>Workflow</th>
                      <th>Status</th>
                      <th>Taxable</th>
                      <th>GST</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => (
                      <tr key={row.id}>
                        <td className="font-strong nowrap">{row.invoiceNumber}</td>
                        <td className="nowrap">{row.invoiceDate}</td>
                        <td>
                          <div className="font-strong">{row.supplierName}</div>
                          <div className="sub-meta">PO: {row.poNumber} &bull; {row.category}</div>
                        </td>
                        <td>
                          <span className={`pill ${row.workflowType === 'DIRECT' ? 'pill-teal' : 'pill-blue'}`}>
                            {row.workflowType === 'DIRECT' ? 'Direct' : 'PO Verified'}
                          </span>
                        </td>
                        <td>
                          <span className={`pill ${row.status === 'DISCREPANCY' ? 'pill-warn' : 'pill-ok'}`}>
                            {row.status}
                          </span>
                        </td>
                        <td className="nowrap">{formatInr(row.taxableAmount)}</td>
                        <td className="nowrap">{formatInr(row.cgst + row.sgst + row.igst)}</td>
                        <td className="font-strong nowrap">{formatInr(row.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty-note">No invoices match your active filters.</p>
            )}
          </section>
        </>
      )}
    </AppLayout>
  );
}