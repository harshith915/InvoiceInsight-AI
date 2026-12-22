import React, { useEffect, useMemo, useState } from 'react';
import { Building2, ClipboardList, Plus, Search, Trash2 } from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest } from '../api/client.js';

const formatInr = (val) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(val || 0);

const EMPTY_ITEM = {
  itemName: '',
  hsnCode: '2106',
  unit: 'kg',
  orderedQty: 1,
  unitPrice: 0,
  gstRate: 18,
};

export function ProcurementPage() {
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [supForm, setSupForm] = useState({
    name: '',
    gstin: '',
    category: 'Raw Materials',
    contactEmail: '',
    paymentTerms: 'Net 30',
    city: 'Bengaluru',
  });
  const [savingSup, setSavingSup] = useState(false);

  const [poForm, setPoForm] = useState({
    supplierId: '',
    poNumber: '',
    orderDate: new Date().toISOString().slice(0, 10),
    notes: '',
    items: [{ ...EMPTY_ITEM }],
  });
  const [savingPo, setSavingPo] = useState(false);

  async function loadAll() {
    setError('');
    try {
      const [supRes, poRes] = await Promise.all([
        apiRequest('/api/suppliers'),
        apiRequest('/api/purchase-orders'),
      ]);
      const supList = supRes.suppliers || [];
      setSuppliers(supList);
      setPurchaseOrders(poRes.purchaseOrders || []);
      if (supList.length > 0 && !poForm.supplierId) {
        setPoForm((prev) => ({ ...prev, supplierId: supList[0].id }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load procurement data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const poPreview = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const item of poForm.items) {
      const qty = Number(item.orderedQty) || 0;
      const price = Number(item.unitPrice) || 0;
      const gst = Number(item.gstRate) || 0;
      const lineBase = qty * price;
      subtotal += lineBase;
      tax += (lineBase * gst) / 100;
    }
    return { subtotal, tax, total: subtotal + tax };
  }, [poForm.items]);

  async function handleCreateSupplier(e) {
    e.preventDefault();
    setNotice('');
    setError('');
    setSavingSup(true);
    try {
      const res = await apiRequest('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(supForm),
      });
      setSuppliers((prev) => [res.supplier, ...prev]);
      if (!poForm.supplierId) {
        setPoForm((prev) => ({ ...prev, supplierId: res.supplier.id }));
      }
      setSupForm({
        name: '',
        gstin: '',
        category: 'Raw Materials',
        contactEmail: '',
        paymentTerms: 'Net 30',
        city: 'Bengaluru',
      });
      setNotice(`Supplier "${res.supplier.name}" added to your workspace.`);
    } catch (err) {
      setError(err.message || 'Could not create supplier.');
    } finally {
      setSavingSup(false);
    }
  }

  function updatePoItem(idx, field, value) {
    setPoForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, [field]: value } : it)),
    }));
  }

  function addPoItem() {
    setPoForm((prev) => ({ ...prev, items: [...prev.items, { ...EMPTY_ITEM }] }));
  }

  function removePoItem(idx) {
    if (poForm.items.length <= 1) return;
    setPoForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== idx),
    }));
  }

  async function handleCreatePo(e) {
    e.preventDefault();
    setNotice('');
    setError('');
    setSavingPo(true);
    try {
      const res = await apiRequest('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify(poForm),
      });
      setPurchaseOrders((prev) => [res.purchaseOrder, ...prev]);
      setPoForm((prev) => ({
        ...prev,
        poNumber: '',
        notes: '',
        items: [{ ...EMPTY_ITEM }],
      }));
      setNotice(`Purchase Order "${res.purchaseOrder.poNumber}" created (${formatInr(res.purchaseOrder.totalAmount)}).`);
    } catch (err) {
      setError(err.message || 'Could not create Purchase Order.');
    } finally {
      setSavingPo(false);
    }
  }

  return (
    <AppLayout
      title="Suppliers & Purchase Orders"
      subtitle="Manage approved vendors and open Purchase Orders for AI invoice verification"
    >
      {error && <div className="notice-box notice-error">{error}</div>}
      {notice && <div className="notice-box notice-success">{notice}</div>}

      <section className="proc-grid">
        <div className="dash-card">
          <div className="dash-card-header">
            <h2 className="dash-card-title">
              <Building2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Add Supplier
            </h2>
            <span className="dash-badge">Vendor Master</span>
          </div>

          <form onSubmit={handleCreateSupplier}>
            <div className="form-row-2">
              <div className="field">
                <label className="field-label" htmlFor="supName">Supplier Name</label>
                <input
                  id="supName"
                  className="input"
                  required
                  placeholder="e.g. Metro Steel & Alloys"
                  value={supForm.name}
                  onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="supGstin">GSTIN / Tax ID</label>
                <input
                  id="supGstin"
                  className="input"
                  required
                  placeholder="29AAACA1234F1Z5"
                  value={supForm.gstin}
                  onChange={(e) => setSupForm((p) => ({ ...p, gstin: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label className="field-label" htmlFor="supCat">Category</label>
                <input
                  id="supCat"
                  className="input"
                  required
                  value={supForm.category}
                  onChange={(e) => setSupForm((p) => ({ ...p, category: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="supEmail">Contact Email</label>
                <input
                  id="supEmail"
                  type="email"
                  className="input"
                  required
                  placeholder="billing@supplier.in"
                  value={supForm.contactEmail}
                  onChange={(e) => setSupForm((p) => ({ ...p, contactEmail: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label className="field-label" htmlFor="supCity">City</label>
                <input
                  id="supCity"
                  className="input"
                  value={supForm.city}
                  onChange={(e) => setSupForm((p) => ({ ...p, city: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="supTerms">Payment Terms</label>
                <input
                  id="supTerms"
                  className="input"
                  value={supForm.paymentTerms}
                  onChange={(e) => setSupForm((p) => ({ ...p, paymentTerms: e.target.value }))}
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={savingSup}>
              {savingSup ? 'Saving Supplier...' : 'Save Supplier'}
            </button>
          </form>
        </div>

        <div className="dash-card">
          <div className="dash-card-header">
            <h2 className="dash-card-title">
              <ClipboardList size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Create Purchase Order
            </h2>
            <span className="dash-badge">PO + GST Calc</span>
          </div>

          <form onSubmit={handleCreatePo}>
            <div className="form-row-3">
              <div className="field">
                <label className="field-label" htmlFor="poSupplier">Supplier</label>
                <select
                  id="poSupplier"
                  className="input"
                  required
                  value={poForm.supplierId}
                  onChange={(e) => setPoForm((p) => ({ ...p, supplierId: e.target.value }))}
                >
                  {suppliers.length === 0 && <option value="">Add a supplier first</option>}
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="poNumber">PO Number</label>
                <input
                  id="poNumber"
                  className="input"
                  required
                  placeholder="PO-2026-205"
                  value={poForm.poNumber}
                  onChange={(e) => setPoForm((p) => ({ ...p, poNumber: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="poDate">Order Date</label>
                <input
                  id="poDate"
                  type="date"
                  className="input"
                  value={poForm.orderDate}
                  onChange={(e) => setPoForm((p) => ({ ...p, orderDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="po-items-head">
              <span className="field-label">Line Items</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={addPoItem}>
                <Plus size={14} /> Add Item
              </button>
            </div>

            <div className="po-item-labels">
              <span>Item Name</span>
              <span>Qty</span>
              <span>Rate (Rs)</span>
              <span>GST %</span>
              <span />
            </div>

            <div className="po-items-list">
              {poForm.items.map((item, idx) => (
                <div key={idx} className="po-item-row">
                  <input
                    className="input"
                    required
                    placeholder="Item name"
                    value={item.itemName}
                    onChange={(e) => updatePoItem(idx, 'itemName', e.target.value)}
                  />
                  <input
                    className="input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="Qty"
                    value={item.orderedQty}
                    onChange={(e) => updatePoItem(idx, 'orderedQty', e.target.value)}
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Rate (Rs)"
                    value={item.unitPrice}
                    onChange={(e) => updatePoItem(idx, 'unitPrice', e.target.value)}
                  />
                  <input
                    className="input"
                    type="number"
                    min="0"
                    max="28"
                    placeholder="GST %"
                    value={item.gstRate}
                    onChange={(e) => updatePoItem(idx, 'gstRate', e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => removePoItem(idx)}
                    disabled={poForm.items.length <= 1}
                    title="Remove line item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div className="po-summary-strip">
              <span>Subtotal: <strong>{formatInr(poPreview.subtotal)}</strong></span>
              <span>GST: <strong>{formatInr(poPreview.tax)}</strong></span>
              <span>PO Total: <strong>{formatInr(poPreview.total)}</strong></span>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={savingPo || suppliers.length === 0}
            >
              {savingPo ? 'Creating PO...' : 'Create Purchase Order'}
            </button>
          </form>
        </div>
      </section>

      <section className="dash-two-col">
        <div className="dash-card">
          <div className="dash-card-header">
            <h2 className="dash-card-title">Registered Suppliers ({filteredSuppliers.length})</h2>
            <div className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                className="input search-input"
                placeholder="Search supplier or city..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading ? (
            <p className="empty-note">Loading suppliers...</p>
          ) : filteredSuppliers.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th>City</th>
                    <th>POs / Bills</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSuppliers.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div className="font-strong">{s.name}</div>
                        <div className="sub-meta">{s.gstin}</div>
                      </td>
                      <td>{s.category}</td>
                      <td>{s.city}</td>
                      <td>
                        <span className="pill pill-blue">{s._count?.purchaseOrders || 0} PO</span>{' '}
                        <span className="pill pill-teal">{s._count?.invoices || 0} Bills</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-note">No matching suppliers found.</p>
          )}
        </div>

        <div className="dash-card">
          <div className="dash-card-header">
            <h2 className="dash-card-title">Purchase Orders ({purchaseOrders.length})</h2>
            <span className="dash-badge">Ready for Verification</span>
          </div>

          {loading ? (
            <p className="empty-note">Loading purchase orders...</p>
          ) : purchaseOrders.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>PO #</th>
                    <th>Supplier</th>
                    <th>Items</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td className="font-strong nowrap">{po.poNumber}</td>
                      <td>{po.supplier?.name}</td>
                      <td className="nowrap">{po.items?.length || 0} item(s)</td>
                      <td className="font-strong">{formatInr(po.totalAmount)}</td>
                      <td>
                        <span className={`pill ${po.status === 'DISCREPANCY' ? 'pill-warn' : 'pill-ok'}`}>
                          {po.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-note">No Purchase Orders created yet.</p>
          )}
        </div>
      </section>
    </AppLayout>
  );
}
