import React, { useEffect, useState } from 'react';
import {
  Database,
  FileText,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import { AppLayout } from '../Components/common/AppLayout.jsx';
import { apiRequest } from '../api/client.js';

const SAMPLE_QUESTIONS = [
  'Why was INV-BP-901 flagged?',
  'What is the contracted PO rate for SS304 Steel Rod?',
  'Explain CGST and SGST vs IGST rules in InvoiceInsight AI.',
  'Which supplier has rate discrepancies?',
];

export function AssistantPage() {
  const [indexedChunks, setIndexedChunks] = useState(0);
  const [indexing, setIndexing] = useState(false);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/rag/status')
      .then((res) => {
        if (active && typeof res?.indexedChunks === 'number') {
          setIndexedChunks(res.indexedChunks);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleReindex() {
    setIndexing(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/api/rag/index', { method: 'POST' });
      setIndexedChunks(res.indexedCount || 0);
      setNotice(`Synced ${res.indexedCount || 0} vector chunks (${res.embeddingMode}).`);
    } catch (err) {
      setError(err.message || 'Could not rebuild knowledge vectors.');
    } finally {
      setIndexing(false);
    }
  }

  async function submitQuestion(qText) {
    const trimmed = qText.trim();
    if (trimmed.length < 3) {
      setError('Enter at least 3 characters to ask a question.');
      return;
    }
    setAsking(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/api/rag/ask', {
        method: 'POST',
        body: JSON.stringify({ question: trimmed }),
      });
      setResult(res);
      const statusRes = await apiRequest('/api/rag/status').catch(() => null);
      if (statusRes && typeof statusRes.indexedChunks === 'number') {
        setIndexedChunks(statusRes.indexedChunks);
      }
    } catch (err) {
      setError(err.message || 'Failed to get RAG answer.');
    } finally {
      setAsking(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitQuestion(question);
  }

  return (
    <AppLayout
      title="AI Procurement Knowledge Assistant (RAG)"
      subtitle="Ask questions grounded in your company Suppliers, Purchase Orders, Invoices, and Discrepancies"
    >
      {error && <div className="notice-box notice-error">{error}</div>}
      {notice && <div className="notice-box notice-success">{notice}</div>}

      <div className="po-summary-strip" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Database size={15} />
          Indexed Company Vectors (<code>KnowledgeChunk</code>): <strong>{indexedChunks}</strong>
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={indexing}
          onClick={handleReindex}
        >
          <RefreshCw size={14} />
          {indexing ? 'Syncing Vectors...' : 'Sync / Re-Index Workspace'}
        </button>
      </div>

      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <Sparkles size={17} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Ask Your Procurement &amp; Invoice Data
          </h2>
          <span className="dash-badge">Vector Cosine Search + Grounded AI</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {SAMPLE_QUESTIONS.map((sample) => (
            <button
              key={sample}
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={asking}
              onClick={() => {
                setQuestion(sample);
                submitQuestion(sample);
              }}
            >
              {sample}
            </button>
          ))}
        </div>

        <form onSubmit={handleFormSubmit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: '1 1 320px' }}
            placeholder="Ask about an invoice, supplier rate, discrepancy, or GST rule..."
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            style={{ width: 'auto', marginTop: 0 }}
            disabled={asking}
          >
            <Send size={14} />
            {asking ? 'Retrieving & Thinking...' : 'Ask Assistant'}
          </button>
        </form>
      </section>

      {result && (
        <div className="dash-two-col">
          <section className="dash-card">
            <div className="dash-card-header">
              <h2 className="dash-card-title">Grounded AI Answer</h2>
              <span className="dash-badge">
                {result.telemetry?.provider?.toUpperCase()} &bull; {result.telemetry?.latencyMs || 0}ms
              </span>
            </div>
            <p style={{ margin: 0, lineHeight: 1.6, fontSize: 14.5, color: 'var(--light-primary-text)' }}>
              {result.answer}
            </p>
            <div className="sub-meta" style={{ marginTop: 12 }}>
              Embeddings: {result.telemetry?.embeddingMode} &bull; Est. Cost: ₹{result.telemetry?.estimatedCostInr ?? 0}
            </div>
          </section>

          <section className="dash-card">
            <div className="dash-card-header">
              <h2 className="dash-card-title">
                <FileText size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                Retrieved Source Chunks ({result.sources?.length || 0})
              </h2>
              <span className="dash-badge">Top Vector Matches</span>
            </div>

            <div className="trace-list">
              {(result.sources || []).map((src) => (
                <div key={src.id} className="trace-step">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <strong>{src.title}</strong>
                    <span className="pill pill-blue">
                      {src.sourceType} &bull; {Math.round((src.score || 0) * 100)}% match
                    </span>
                  </div>
                  <div className="sub-meta" style={{ color: 'var(--light-secondary-text)', fontSize: 12.5 }}>
                    {src.snippet}...
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </AppLayout>
  );
}