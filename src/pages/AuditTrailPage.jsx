import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  Edit3,
  History,
  Pin,
  PlusCircle,
  Trash2,
  X,
} from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest } from '../api/client.js';

export function AuditTrailPage() {
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    action: 'COMPLIANCE_NOTE',
    entityType: 'WORKSPACE',
    entityId: '',
    summary: '',
    reviewNote: '',
    pinned: false,
  });

  const [editingId, setEditingId] = useState(null);
  const [editNote, setEditNote] = useState('');

  async function loadLogs(selectedAction = actionFilter) {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/api/audit-logs?action=${encodeURIComponent(selectedAction)}&limit=40`);
      setLogs(res.logs || []);
    } catch (err) {
      setError(err.message || 'Could not load MongoDB audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs(actionFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter]);

  async function handleCreateLog(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await apiRequest('/api/audit-logs', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setLogs((prev) => [res.log, ...prev]);
      setForm((prev) => ({ ...prev, entityId: '', summary: '', reviewNote: '', pinned: false }));
      setNotice('Created MongoDB audit entry cleanly.');
    } catch (err) {
      setError(err.message || 'Could not create audit entry.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePin(log) {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/audit-logs/${log._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned: !log.pinned }),
      });
      setLogs((prev) => prev.map((item) => (item._id === log._id ? res.log : item)));
      setNotice(res.log.pinned ? 'Pinned audit log to top.' : 'Unpinned audit log.');
    } catch (err) {
      setError(err.message || 'Could not update pin state.');
    }
  }

  async function handleSaveNote(logId) {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/api/audit-logs/${logId}`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewNote: editNote }),
      });
      setLogs((prev) => prev.map((item) => (item._id === logId ? res.log : item)));
      setEditingId(null);
      setEditNote('');
      setNotice('Updated MongoDB review note cleanly.');
    } catch (err) {
      setError(err.message || 'Could not update review note.');
    }
  }

  async function handleDeleteLog(log) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/audit-logs/${log._id}`, { method: 'DELETE' });
      setLogs((prev) => prev.filter((item) => item._id !== log._id));
      setNotice('Deleted audit entry from MongoDB.');
    } catch (err) {
      setError(err.message || 'Could not delete audit entry.');
    }
  }

  return (
    <AppLayout
      title="Audit Trail & Compliance Logs"
      subtitle="Polyglot Persistence: SQL handles accounting math while MongoDB stores flexible activity & compliance logs"
    >
      {error && <div className="notice-box notice-error">{error}</div>}
      {notice && <div className="notice-box notice-success">{notice}</div>}

      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <PlusCircle size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Log Compliance Note (MongoDB Create)
          </h2>
          <span className="dash-badge">
            <Database size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
            Mongoose Collection: audit_logs
          </span>
        </div>

        <form onSubmit={handleCreateLog}>
          <div className="form-row-3">
            <div className="field">
              <label className="field-label" htmlFor="auditAction">Action Type</label>
              <select
                id="auditAction"
                className="input"
                value={form.action}
                onChange={(e) => setForm((p) => ({ ...p, action: e.target.value }))}
              >
                <option value="COMPLIANCE_NOTE">COMPLIANCE_NOTE</option>
                <option value="INVOICE_UPLOADED">INVOICE_UPLOADED</option>
                <option value="DISCREPANCY_RESOLVED">DISCREPANCY_RESOLVED</option>
                <option value="INVOICE_STATUS_UPDATED">INVOICE_STATUS_UPDATED</option>
                <option value="REPORT_EXPORTED">REPORT_EXPORTED</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="auditEntityType">Entity Type</label>
              <select
                id="auditEntityType"
                className="input"
                value={form.entityType}
                onChange={(e) => setForm((p) => ({ ...p, entityType: e.target.value }))}
              >
                <option value="WORKSPACE">WORKSPACE</option>
                <option value="INVOICE">INVOICE</option>
                <option value="PURCHASE_ORDER">PURCHASE_ORDER</option>
                <option value="REPORT">REPORT</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="auditEntityId">Reference # (Optional)</label>
              <input
                id="auditEntityId"
                className="input"
                placeholder="e.g. INV-BP-901 or PO-2026-101"
                value={form.entityId}
                onChange={(e) => setForm((p) => ({ ...p, entityId: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-row-2">
            <div className="field">
              <label className="field-label" htmlFor="auditSummary">Audit Summary</label>
              <input
                id="auditSummary"
                className="input"
                required
                minLength={3}
                placeholder="e.g. Verified December GST input credit before filing"
                value={form.summary}
                onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="auditNote">Reviewer Note (Optional)</label>
              <input
                id="auditNote"
                className="input"
                placeholder="e.g. Approved by finance team after PO match"
                value={form.reviewNote}
                onChange={(e) => setForm((p) => ({ ...p, reviewNote: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.pinned}
                onChange={(e) => setForm((p) => ({ ...p, pinned: e.target.checked }))}
              />
              Pin important note to top of MongoDB Audit Trail
            </label>

            <button
              type="submit"
              className="btn btn-primary btn-sm"
              style={{ width: 'auto', marginTop: 0 }}
              disabled={saving}
            >
              {saving ? 'Saving to MongoDB...' : 'Save Audit Entry'}
            </button>
          </div>
        </form>
      </section>

      <section className="dash-card">
        <div className="dash-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <h2 className="dash-card-title">
            <History size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            MongoDB Activity Feed ({logs.length})
          </h2>

          <div className="workflow-tabs" style={{ flexWrap: 'wrap' }}>
            {['ALL', 'COMPLIANCE_NOTE', 'INVOICE_UPLOADED', 'DISCREPANCY_RESOLVED', 'REPORT_EXPORTED'].map((act) => (
              <button
                key={act}
                type="button"
                className={`tab-btn btn-sm ${actionFilter === act ? 'active' : ''}`}
                onClick={() => setActionFilter(act)}
              >
                {formatActionLabel(act)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="empty-note">Loading MongoDB audit logs...</p>
        ) : logs.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Action &amp; Actor</th>
                  <th>Summary &amp; Review Note</th>
                  <th>Metadata</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id}>
                    <td>
                      <span className={`pill ${log.pinned ? 'pill-blue' : 'pill-teal'}`}>
                        {formatActionLabel(log.action)}
                      </span>
                      <div className="sub-meta" style={{ marginTop: 4 }}>
                        {log.actorName} ({log.actorEmail})
                      </div>
                      <div className="sub-meta">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN') : ''}
                      </div>
                    </td>

                    <td>
                      <div className="font-strong">{log.summary}</div>
                      {editingId === log._id ? (
                        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                          <input
                            className="input"
                            style={{ padding: '5px 8px', fontSize: 12.5 }}
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            placeholder="Update review note..."
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ width: 'auto', marginTop: 0 }}
                            onClick={() => handleSaveNote(log._id)}
                            title="Save note"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setEditingId(null)}
                            title="Cancel"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <div className="sub-meta" style={{ marginTop: 4 }}>
                          {log.reviewNote ? `Note: ${log.reviewNote}` : 'No review note added yet.'}
                        </div>
                      )}
                    </td>

                    <td>
                      <div className="sub-meta">
                        {log.entityType} {log.entityId ? `• ${log.entityId}` : ''}
                      </div>
                      {log.metadata && Object.keys(log.metadata).length > 0 && (
                        <div className="sub-meta">
                          {Object.entries(log.metadata)
                            .slice(0, 3)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' | ')}
                        </div>
                      )}
                    </td>

                    <td className="nowrap">
                      <button
                        type="button"
                        className={`btn btn-sm ${log.pinned ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ width: 'auto', marginTop: 0, marginRight: 6 }}
                        onClick={() => handleTogglePin(log)}
                        title={log.pinned ? 'Unpin log' : 'Pin log'}
                      >
                        <Pin size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginRight: 6 }}
                        onClick={() => {
                          setEditingId(log._id);
                          setEditNote(log.reviewNote || '');
                        }}
                        title="Edit note"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-icon-danger"
                        onClick={() => handleDeleteLog(log)}
                        title="Delete log"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty-note">
            No MongoDB audit logs found yet. Create a compliance note above or upload/export an invoice!
          </p>
        )}
      </section>
    </AppLayout>
  );
}

// Hoisted helper declared below JSX component
function formatActionLabel(action) {
  if (action === 'ALL') return 'All Logs';
  return action.replace(/_/g, ' ');
}
