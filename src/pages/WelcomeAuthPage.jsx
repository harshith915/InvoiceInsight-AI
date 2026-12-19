import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { LiveLogoMark } from '../Components/common/LiveLogo.jsx';
import { apiRequest } from '../api/client.js';

export function WelcomeAuthPage() {
  const [mode, setMode] = useState('signin');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [apiReady, setApiReady] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest('/api/health')
      .then((res) => {
        if (active && res?.status === 'ok') setApiReady(true);
      })
      .catch(() => {
        if (active) setApiReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const [form, setForm] = useState({
    companyName: '',
    gstin: '',
    adminName: '',
    email: '',
    password: '',
  });

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  function handleBlur(name) {
    setTouched((prev) => ({ ...prev, [name]: true }));
  }

  function getErrors() {
    const errs = {};
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      errs.email = 'Enter a valid administrator email address.';
    }
    if (!form.password || form.password.length < 8) {
      errs.password = 'Password must be at least 8 characters.';
    }
    if (mode === 'create') {
      if (!form.companyName.trim()) {
        errs.companyName = 'Enter your registered company name.';
      }
      if (!form.adminName.trim()) {
        errs.adminName = 'Enter the administrator full name.';
      }
    }
    return errs;
  }

  const errors = getErrors();
  const showError = (field) => Boolean((touched[field] || submitted) && errors[field]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    setStatusMessage('');
    setErrorMessage('');
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const endpoint = mode === 'signin' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'signin'
          ? { email: form.email.trim(), password: form.password }
          : {
              companyName: form.companyName.trim(),
              adminName: form.adminName.trim(),
              email: form.email.trim(),
              password: form.password,
            };

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      localStorage.setItem('invoiceinsight_token', data.token);
      localStorage.setItem('invoiceinsight_user', JSON.stringify(data.user));
      setStatusMessage(
        `Welcome ${data.user.name}! Authenticated as ${data.user.role} for ${data.user.company?.name || 'your company'}.`
      );
    } catch (err) {
      setErrorMessage(err.message || 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="welcome-shell">
      <section className="welcome-hero">
        <div className="welcome-top-bar">
          <LiveLogoMark dark showTagline />
          <span
            className="workspace-pill"
            title={apiReady ? 'API Connected (localhost:5000)' : 'Connecting to API...'}
          >
            <span
              className="workspace-dot"
              style={{ background: apiReady ? 'var(--deep-teal)' : '#617487' }}
            />
            Protected Workspace
          </span>
        </div>

        <div className="welcome-hero-body">
          <div>
            <h1 className="welcome-headline">
              AI-Powered Invoice Verification &amp; <span>Purchase Intelligence</span>
            </h1>
            <p className="welcome-desc">
              Simplify invoice verification and purchase reporting with AI. Upload supplier invoices
              directly for purchase records and reports, or compare them against purchase orders
              whenever verification is needed.
            </p>

            <div className="feature-stack">
              <div className="feature-card">
                <div className="feature-icon">
                  <UploadCloud size={18} />
                </div>
                <div className="feature-title">Direct Invoice Upload</div>
                <div className="feature-desc">
                  Upload invoices directly to maintain purchase records and generate reports without mandatory verification.
                </div>
              </div>

              <div className="feature-card">
                <div className="feature-icon">
                  <ShieldCheck size={18} />
                </div>
                <div className="feature-title">AI-Powered Invoice Verification</div>
                <div className="feature-desc">
                  Compare supplier invoices against purchase orders and identify price, quantity, tax and total discrepancies.
                </div>
              </div>

              <div className="feature-card">
                <div className="feature-icon">
                  <FileSpreadsheet size={18} />
                </div>
                <div className="feature-title">Intelligent Reports &amp; Analytics</div>
                <div className="feature-desc">
                  Generate monthly, yearly, supplier-wise and GST reports in PDF and Excel formats.
                </div>
              </div>
            </div>
          </div>

          <div className="welcome-footer">InvoiceInsight AI &bull; Beyond Invoices. Into Insights.</div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-card-banner">
            <div className="auth-title-row">
              <span className="auth-title-icon">
                <ShieldCheck size={18} />
              </span>
              <h2 className="auth-card-title">
                {mode === 'signin' ? 'Administrator Sign In' : 'Create Company Workspace'}
              </h2>
            </div>
            <p className="auth-card-sub">
              {mode === 'signin'
                ? 'Access verified purchase records, supplier analytics, and tax summaries.'
                : 'Register your organization for isolated administrator billing control.'}
            </p>
          </div>

          <div className="auth-card-body">
            <div className="tab-switch">
              <button
                type="button"
                className={`tab-btn ${mode === 'signin' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signin');
                  setSubmitted(false);
                  setStatusMessage('');
                  setErrorMessage('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`tab-btn ${mode === 'create' ? 'active' : ''}`}
                onClick={() => {
                  setMode('create');
                  setSubmitted(false);
                  setStatusMessage('');
                  setErrorMessage('');
                }}
              >
                Create Company
              </button>
            </div>

            {errorMessage && <div className="notice-box notice-error">{errorMessage}</div>}
            {statusMessage && <div className="notice-box notice-success">{statusMessage}</div>}

            <form onSubmit={handleSubmit} noValidate>
              {mode === 'create' && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor="companyName">Company Name</label>
                    <input
                      id="companyName"
                      className={`input ${showError('companyName') ? 'has-error' : ''}`}
                      placeholder="e.g. Bharat Precision Components Pvt Ltd"
                      value={form.companyName}
                      onChange={(e) => updateField('companyName', e.target.value)}
                      onBlur={() => handleBlur('companyName')}
                    />
                    {showError('companyName') && <span className="field-error">{errors.companyName}</span>}
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="adminName">Administrator Full Name</label>
                    <input
                      id="adminName"
                      className={`input ${showError('adminName') ? 'has-error' : ''}`}
                      placeholder="Authorized administrator name"
                      value={form.adminName}
                      onChange={(e) => updateField('adminName', e.target.value)}
                      onBlur={() => handleBlur('adminName')}
                    />
                    {showError('adminName') && <span className="field-error">{errors.adminName}</span>}
                  </div>
                </>
              )}

              <div className="field">
                <label className="field-label" htmlFor="adminEmail">Admin Email</label>
                <input
                  id="adminEmail"
                  type="email"
                  className={`input ${showError('email') ? 'has-error' : ''}`}
                  placeholder="admin@company.in"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  onBlur={() => handleBlur('email')}
                />
                {showError('email') && <span className="field-error">{errors.email}</span>}
              </div>

              <div className="field">
                <label className="field-label" htmlFor="adminPassword">Password</label>
                <div className="input-wrap">
                  <input
                    id="adminPassword"
                    type={showPassword ? 'text' : 'password'}
                    className={`input ${showError('password') ? 'has-error' : ''}`}
                    style={{ paddingRight: 38 }}
                    placeholder="Minimum 8 characters"
                    value={form.password}
                    onChange={(e) => updateField('password', e.target.value)}
                    onBlur={() => handleBlur('password')}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {showError('password') && <span className="field-error">{errors.password}</span>}
              </div>

              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting
                  ? 'Verifying...'
                  : mode === 'signin'
                    ? 'Sign In to InvoiceInsight AI'
                    : 'Create Admin Workspace'}
                <ArrowRight size={16} className="btn-arrow" />
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}