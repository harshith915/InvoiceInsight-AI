import React, { useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  FileText,
  FileUp,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest } from '../api/client.js';

const formatInr = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(val || 0);

const formatKb = (bytes) => `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`;

export function InvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [aiUsage, setAiUsage] = useState({ runs: 0, totalTokens: 0, totalCostInr: 0, avgLatencyMs: 0 });
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [workflowFilter, setWorkflowFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [file, setFile] = useState(null);
  const [form, setForm] = useState({
    workflowType: 'DIRECT',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    category: 'Raw Materials',
    supplierId: '',
    purchaseOrderId: '',
    taxableAmount: '',
    gstRate: '18',
    notes: '',
  });

  async function loadInvoices(targetPage = page, targetWorkflow = workflowFilter, targetSearch = search) {
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '8',
        workflowType: targetWorkflow,
      });
      if (targetSearch.trim()) params.set('search', targetSearch.trim());

      const [res, usageRes] = await Promise.all([
        apiRequest(`/api/invoices?${params.toString()}`),
        apiRequest('/api/invoices/ai-usage'),
      ]);
      setInvoices(res.invoices || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
      if (usageRes) setAiUsage(usageRes);
    } catch (err) {
      setError(err.message || 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    Promise.all([apiRequest('/api/suppliers'), apiRequest('/api/purchase-orders')])
      .then(([supRes, poRes]) => {
        setSuppliers(supRes.suppliers || []);
        setPurchaseOrders(poRes.purchaseOrders || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadInvoices(page, workflowFilter, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, workflowFilter]);

  const taxPreview = useMemo(() => {
    const base = Number(form.taxableAmount) || 0;
    const rate = Number(form.gstRate) || 0;
    const tax = (base * rate) / 100;
    return { base, tax, total: base + tax };
  }, [form.taxableAmount, form.gstRate]);

  async function handleUpload(e) {
    e.preventDefault();
    setNotice('');
    setError('');

    if (!file) {
      setError('Please choose a PDF, JPG, PNG, TXT, or CSV invoice file first.');
      return;
    }

    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('document', file);
      fd.append('workflowType', form.workflowType);
      if (form.invoiceNumber.trim()) fd.append('invoiceNumber', form.invoiceNumber.trim());
      fd.append('invoiceDate', form.invoiceDate);
      fd.append('category', form.category.trim() || 'General Purchases');
      if (form.supplierId) fd.append('supplierId', form.supplierId);
      if (form.workflowType === 'VERIFIED_PO' && form.purchaseOrderId) {
        fd.append('purchaseOrderId', form.purchaseOrderId);
      }
      if (form.taxableAmount !== '') fd.append('taxableAmount', String(Number(form.taxableAmount) || 0));
      fd.append('gstRate', String(Number(form.gstRate) || 0));
      if (form.notes.trim()) fd.append('notes', form.notes.trim());

      const res = await apiRequest('/api/invoices/upload', {
        method: 'POST',
        body: fd,
      });

      const t = res.telemetry;
      setNotice(
        `Extracted "${res.invoice.invoiceNumber}" (${res.invoice._count?.items || 1} item(s), Total ${formatInr(res.invoice.totalAmount)}) via ${t?.provider?.toUpperCase()} in ${t?.latencyMs || 0}ms.`
      );
      setFile(null);
      setForm((prev) => ({
        ...prev,
        invoiceNumber: '',
        taxableAmount: '',
        notes: '',
      }));
      const inputEl = document.getElementById('invoiceFileInput');
      if (inputEl) inputEl.value = '';
      setPage(1);
      await loadInvoices(1, workflowFilter, search);
    } catch (err) {
      setError(err.message || 'Upload failed. Please verify inputs.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(inv) {
    setNotice('');
    setError('');
    try {
      await apiRequest(`/api/invoices/${inv.id}`, { method: 'DELETE' });
      setNotice(`Removed invoice "${inv.invoiceNumber}".`);
      await loadInvoices(page, workflowFilter, search);
    } catch (err) {
      setError(err.message || 'Could not remove invoice.');
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    loadInvoices(1, workflowFilter, search);
  }

  return (
    <AppLayout
      title="Invoices, AI Extraction & Upload"
      subtitle="Upload bills directly into purchase records or extract & link them to Purchase Orders"
    >
      {error && <div className="notice-box notice-error">{error}</div>}
      {notice && <div className="notice-box notice-success">{notice}</div>}

      <div className="po-summary-strip" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
          <Cpu size={15} /> AI Extraction Telemetry:
        </span>
        <span>Extractions Run: <strong>{aiUsage.runs}</strong></span>
        <span>Tokens Used: <strong>{aiUsage.totalTokens.toLocaleString('en-IN')}</strong></span>
        <span>Avg Latency: <strong>{aiUsage.avgLatencyMs} ms</strong></span>
        <span>Est. AI Cost: <strong>₹{aiUsage.totalCostInr}</strong></span>
      </div>

      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <FileUp size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Upload Supplier Invoice (AI Auto-Extraction Enabled)
          </h2>
          <div className="workflow-tabs">
            <button
              type="button"
              className={`tab-btn btn-sm ${form.workflowType === 'DIRECT' ? 'active' : ''}`}
              onClick={() => setForm((p) => ({ ...p, workflowType: 'DIRECT' }))}
            >
              <UploadCloud size={14} style={{ marginRight: 5, verticalAlign: 'text-bottom' }} />
              Direct Upload (No PO)
            </button>
            <button
              type="button"
              className={`tab-btn btn-sm ${form.workflowType === 'VERIFIED_PO' ? 'active' : ''}`}
              onClick={() => setForm((p) => ({ ...p, workflowType: 'VERIFIED_PO' }))}
            >
              <ShieldCheck size={14} style={{ marginRight: 5, verticalAlign: 'text-bottom' }} />
              PO-Linked Verification
            </button>
          </div>
        </div>

        <form onSubmit={handleUpload}>
          <label htmlFor="invoiceFileInput" className="upload-dropzone">
            <UploadCloud size={22} />
            <div className="upload-drop-text">
              {file ? (
                <>
                  <strong>{file.name}</strong> ({formatKb(file.size)}) — click to change file
                </>
              ) : (
                <>
                  <strong>Choose invoice document</strong> (PDF, JPG, PNG, WEBP, TXT, CSV, or JSON — max 10 MB)
                </>
              )}
            </div>
            <input
              id="invoiceFileInput"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.json"
              style={{ display: 'none' }}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>

          <div className="form-row-3">
            <div className="field">
              <label className="field-label" htmlFor="invNo">Invoice Number (Optional — AI reads if blank)</label>
              <input
                id="invNo"
                className="input"
                placeholder="Auto-extracted or e.g. INV-2026-410"
                value={form.invoiceNumber}
                onChange={(e) => setForm((p) => ({ ...p, invoiceNumber: e.target.value }))}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="invDate">Invoice Date</label>
              <input
                id="invDate"
                type="date"
                className="input"
                value={form.invoiceDate}
                onChange={(e) => setForm((p) => ({ ...p, invoiceDate: e.target.value }))}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="invCat">Category</label>
              <input
                id="invCat"
                className="input"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-row-3">
            <div className="field">
              <label className="field-label" htmlFor="invSupplier">Supplier (Optional for Direct)</label>
              <select
                id="invSupplier"
                className="input"
                value={form.supplierId}
                onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))}
              >
                <option value="">-- Unassigned / Auto-Read --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="invTaxable">Taxable Subtotal Rs (Optional if AI reads)</label>
              <input
                id="invTaxable"
                type="number"
                min="0"
                step="0.01"
                className="input"
                placeholder="Auto-extracted or enter amount"
                value={form.taxableAmount}
                onChange={(e) => setForm((p) => ({ ...p, taxableAmount: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="invGst">GST Rate (%)</label>
              <select
                id="invGst"
                className="input"
                value={form.gstRate}
                onChange={(e) => setForm((p) => ({ ...p, gstRate: e.target.value }))}
              >
                <option value="0">0% (Exempt / Fresh Raw Goods)</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
                <option value="28">28% GST</option>
              </select>
            </div>
          </div>

          {form.workflowType === 'VERIFIED_PO' && (
            <div className="form-row-2">
              <div className="field">
                <label className="field-label" htmlFor="invPo">Link Purchase Order</label>
                <select
                  id="invPo"
                  className="input"
                  value={form.purchaseOrderId}
                  onChange={(e) => setForm((p) => ({ ...p, purchaseOrderId: e.target.value }))}
                >
                  <option value="">-- Select Open Purchase Order --</option>
                  {purchaseOrders.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} ({po.supplier?.name} — {formatInr(po.totalAmount)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="invNotes">Verification Note (Optional)</label>
                <input
                  id="invNotes"
                  className="input"
                  placeholder="Any delivery or rate note..."
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
            </div>
          )}

          {form.taxableAmount !== '' && (
            <div className="po-summary-strip">
              <span>Manual Hint Subtotal: <strong>{formatInr(taxPreview.base)}</strong></span>
              <span>GST ({form.gstRate}%): <strong>{formatInr(taxPreview.tax)}</strong></span>
              <span>Estimated Total: <strong>{formatInr(taxPreview.total)}</strong></span>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading
              ? 'Extracting Structured Data & Saving...'
              : form.workflowType === 'DIRECT'
                ? 'Upload & Extract Direct Invoice'
                : 'Upload & Extract for Verification'}
          </button>
        </form>
      </section>

      <section className="dash-card">
        <div className="dash-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <h2 className="dash-card-title">
            <FileText size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Invoice Ledger ({pagination.total})
          </h2>

          <div className="filter-bar">
            <div className="workflow-tabs">
              {['ALL', 'DIRECT', 'VERIFIED_PO'].map((wf) => (
                <button
                  key={wf}
                  type="button"
                  className={`tab-btn btn-sm ${workflowFilter === wf ? 'active' : ''}`}
                  onClick={() => {
                    setPage(1);
                    setWorkflowFilter(wf);
                  }}
                >
                  {wf === 'ALL' ? 'All Bills' : wf === 'DIRECT' ? 'Direct Records' : 'PO Verification'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSearchSubmit} className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                className="input search-input"
                placeholder="Search invoice or file..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </form>
          </div>
        </div>

        {loading ? (
          <p className="empty-note">Loading company invoices...</p>
        ) : invoices.length ? (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Invoice &amp; AI Mode</th>
                    <th>Supplier / Items</th>
                    <th>Workflow</th>
                    <th>Total (Taxable + GST)</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <div className="font-strong">{inv.invoiceNumber}</div>
                        <div className="sub-meta">
                          {inv.originalFileName} &bull; {inv.extractionMode}
                        </div>
                      </td>
                      <td>
                        <div>{inv.supplier?.name || 'Direct Vendor'}</div>
                        <div className="sub-meta">
                          {inv._count?.items || 0} line item(s)
                          {inv.purchaseOrder?.poNumber ? ` • PO: ${inv.purchaseOrder.poNumber}` : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`pill ${inv.workflowType === 'DIRECT' ? 'pill-teal' : 'pill-blue'}`}>
                          {inv.workflowType === 'DIRECT' ? 'Direct Record' : 'PO Linked'}
                        </span>
                      </td>
                      <td>
                        <div className="font-strong">{formatInr(inv.totalAmount)}</div>
                        <div className="sub-meta">
                          Taxable {formatInr(inv.taxableAmount)} + GST {formatInr((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0))}
                        </div>
                      </td>
                      <td>
                        <span className={`pill ${inv.status === 'DISCREPANCY' ? 'pill-warn' : 'pill-ok'}`}>
                          {inv.status}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm btn-icon-danger"
                          onClick={() => handleDelete(inv)}
                          title="Delete uploaded invoice"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-row">
              <span className="sub-meta">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <p className="empty-note">No invoices match this filter yet. Upload your first bill above!</p>
        )}
      </section>
    </AppLayout>
  );
}