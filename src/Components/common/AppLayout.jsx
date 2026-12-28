import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { BarChart3, Building2, ClipboardList, FileText, History, LayoutDashboard, LogOut, ShieldCheck, Sparkles } from 'lucide-react';

import { LiveLogoMark } from './LiveLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

export function AppLayout({ title, subtitle, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/');
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="sidebar-brand">
          <LiveLogoMark dark={false} showTagline size="sm" />
        </div>

        <div className="sidebar-company-box">
          <div className="sidebar-company-label">
            <Building2 size={14} />
            <span>Active Workspace</span>
          </div>
          <div className="sidebar-company-name">{user?.company?.name || 'Company Workspace'}</div>
          <div className="sidebar-company-meta">
            {user?.company?.industry || 'Enterprise'} &bull; GSTIN: {user?.company?.gstin || 'N/A'}
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Workspace navigation">
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <LayoutDashboard size={17} />
            <span>Dashboard Overview</span>
          </NavLink>
          <NavLink
            to="/procurement"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <ClipboardList size={17} />
            <span>Suppliers &amp; POs</span>
          </NavLink>
          <NavLink
            to="/invoices"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <FileText size={17} />
            <span>Invoices &amp; Upload</span>
          </NavLink>
          <NavLink
            to="/reports"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <BarChart3 size={17} />
            <span>Reports &amp; GST</span>
          </NavLink>
          <NavLink
            to="/audit"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <History size={17} />
            <span>Audit Trail (Mongo)</span>
          </NavLink>
          <NavLink
            to="/assistant"
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
          >
            <Sparkles size={17} />
            <span>AI Knowledge Q&amp;A</span>
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-admin-card">
            <div className="sidebar-admin-badge">
              <ShieldCheck size={14} />
              <span>Company Admin</span>
            </div>
            <div className="sidebar-admin-name">{user?.name}</div>
            <div className="sidebar-admin-email">{user?.email}</div>
          </div>

          <button type="button" className="btn btn-dark sidebar-logout-btn" onClick={handleLogout}>
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <main className="app-main">
        <header className="app-topbar">
          <div>
            <h1 className="app-page-title">{title}</h1>
            {subtitle && <p className="app-page-subtitle">{subtitle}</p>}
          </div>
          <span className="workspace-pill">
            <span className="workspace-dot" style={{ background: 'var(--deep-teal)' }} />
            Admin Authenticated
          </span>
        </header>

        <div className="app-content">{children}</div>
      </main>
    </div>
  );
}