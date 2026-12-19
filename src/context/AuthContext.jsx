import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('invoiceinsight_token');
    if (!token) {
      setLoading(false);
      return;
    }

    let active = true;
    apiRequest('/api/auth/me')
      .then((res) => {
        if (active && res?.user) {
          setUser(res.user);
          localStorage.setItem('invoiceinsight_user', JSON.stringify(res.user));
        }
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem('invoiceinsight_token');
          localStorage.removeItem('invoiceinsight_user');
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function loginSuccess(token, userData) {
    localStorage.setItem('invoiceinsight_token', token);
    localStorage.setItem('invoiceinsight_user', JSON.stringify(userData));
    setUser(userData);
  }

  function logout() {
    localStorage.removeItem('invoiceinsight_token');
    localStorage.removeItem('invoiceinsight_user');
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, loginSuccess, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}