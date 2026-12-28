import React, { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { LiveLogoSplash } from './Components/common/LiveLogo.jsx';
import { WelcomeAuthPage } from './pages/WelcomeAuthPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { ProcurementPage } from './pages/ProcurementPage.jsx';
import { InvoicesPage } from './pages/InvoicesPage.jsx';
import { ReportsPage } from './pages/ReportsPage.jsx';
import { AuditTrailPage } from './pages/AuditTrailPage.jsx';
import { AssistantPage } from './pages/AssistantPage.jsx';
const INTRO_KEY = 'invoiceinsight_intro_seen';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', fontFamily: 'Inter, sans-serif' }}>
        Restoring Admin Workspace...
      </div>
    );
  }
  return user ? children : <Navigate to="/" replace />;
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/dashboard" replace /> : children;
}

export default function App() {
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem(INTRO_KEY));

  function handleFinishSplash() {
    sessionStorage.setItem(INTRO_KEY, '1');
    setShowSplash(false);
  }

  return (
    <AuthProvider>
      <BrowserRouter>
        {showSplash && <LiveLogoSplash onFinish={handleFinishSplash} />}
        <Routes>
          <Route
            path="/"
            element={
              <PublicOnlyRoute>
                <WelcomeAuthPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/procurement"
            element={
              <ProtectedRoute>
                <ProcurementPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/invoices"
            element={
              <ProtectedRoute>
                <InvoicesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <ReportsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit"
            element={
              <ProtectedRoute>
                <AuditTrailPage />
              </ProtectedRoute>
            }
          />
                    <Route
            path="/assistant"
            element={
              <ProtectedRoute>
                <AssistantPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}