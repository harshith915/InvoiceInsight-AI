import React, { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LiveLogoSplash } from './Components/common/LiveLogo.jsx';
import { WelcomeAuthPage } from './pages/WelcomeAuthPage.jsx';

const INTRO_KEY = 'invoiceinsight_intro_seen';

export default function App() {
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem(INTRO_KEY));

  function handleFinishSplash() {
    sessionStorage.setItem(INTRO_KEY, '1');
    setShowSplash(false);
  }

  return (
    <BrowserRouter>
      {showSplash && <LiveLogoSplash onFinish={handleFinishSplash} />}
      <Routes>
        <Route path="/" element={<WelcomeAuthPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}