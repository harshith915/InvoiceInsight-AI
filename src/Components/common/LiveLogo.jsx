import React, { useEffect, useState } from 'react';

export function MasterLogoSymbol({ size = 42, animated = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={animated ? 'ii-assembly-svg' : 'ii-static-svg'}
    >
      <defs>
        <linearGradient id="iiTileGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0B1930" />
          <stop offset="100%" stopColor="#16375C" />
        </linearGradient>
        <linearGradient id="iiSweepGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#65B8AB" stopOpacity="0" />
          <stop offset="50%" stopColor="#65B8AB" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#65B8AB" stopOpacity="0" />
        </linearGradient>
        <clipPath id="iiSymbolClip">
          <rect x="2" y="2" width="60" height="60" rx="14" />
        </clipPath>
      </defs>

      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill="url(#iiTileGrad)"
        stroke="#477BA8"
        strokeWidth="1.6"
        className="ii-emblem-tile"
      />

      <g className="ii-part-top">
        <path
          d="M16 10H45L54 19V28"
          stroke="#477BA8"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ii-frame-top"
        />
      </g>

      <g className="ii-part-bottom">
        <path
          d="M54 36V54H20L10 44V19L16 10"
          stroke="#175CA8"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ii-frame-bottom"
        />
      </g>

      <g className="ii-part-left">
        <path
          d="M16 18H29L33 22V46H16V18Z"
          fill="#FFFFFF"
          stroke="#175CA8"
          strokeWidth="2.3"
          strokeLinejoin="round"
          className="ii-inv-outline"
        />
        <path d="M20 28H26" stroke="#477BA8" strokeWidth="2" strokeLinecap="round" className="ii-inv-line-1" />
        <path d="M20 34H28" stroke="#477BA8" strokeWidth="2" strokeLinecap="round" className="ii-inv-line-2" />
        <path d="M20 40H24" stroke="#477BA8" strokeWidth="2" strokeLinecap="round" className="ii-inv-line-3" />
      </g>

      <g className="ii-part-fold">
        <path
          d="M29 18V22H33"
          stroke="#175CA8"
          strokeWidth="2.1"
          strokeLinejoin="round"
          className="ii-inv-fold"
        />
      </g>

      <g className="ii-part-right-1">
        <rect x="36" y="36" width="4" height="10" rx="1.2" fill="#167F78" className="ii-chart-bar-1" />
      </g>
      <g className="ii-part-right-2">
        <rect x="41.5" y="30" width="4" height="16" rx="1.2" fill="#167F78" className="ii-chart-bar-2" />
      </g>
      <g className="ii-part-right-3">
        <rect x="47" y="22" width="4" height="24" rx="1.2" fill="#65B8AB" className="ii-chart-bar-3" />
      </g>

      {animated && (
        <>
          <rect
            x="9"
            y="9"
            width="46"
            height="46"
            rx="9"
            stroke="#65B8AB"
            strokeWidth="1.6"
            className="ii-lock-ring"
          />
          <g clipPath="url(#iiSymbolClip)">
            <rect
              x="-30"
              y="-10"
              width="28"
              height="84"
              transform="rotate(25 32 32)"
              fill="url(#iiSweepGrad)"
              className="ii-final-sweep"
            />
          </g>
        </>
      )}
    </svg>
  );
}

export function LiveLogoMark({ dark = false, showTagline = true, size = 'md' }) {
  const isDarkSurface = !dark;
  const wordColor = isDarkSurface ? '#F4F7FA' : '#172D43';
  const accentColor = isDarkSurface ? '#65B8AB' : '#167F78';
  const tagColor = isDarkSurface ? '#C4D1DF' : '#617487';
  const iconSize = size === 'sm' ? 36 : 48;
  const fontSize = size === 'sm' ? 20 : 26;

  return (
    <div className="brand-lockup">
      <MasterLogoSymbol size={iconSize} animated={false} />
      <div>
        <div className="brand-name" style={{ color: wordColor, fontSize }}>
          InvoiceInsight <span style={{ color: accentColor }}>AI</span>
        </div>
        {showTagline && (
          <div className="brand-tagline" style={{ color: tagColor }}>
            Beyond Invoices. Into Insights.
          </div>
        )}
      </div>
    </div>
  );
}

export function LiveLogoSplash({ onFinish }) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const leaveDelay = prefersReduced ? 600 : 4150;
    const doneDelay = prefersReduced ? 900 : 4550;

    const tLeave = setTimeout(() => setLeaving(true), leaveDelay);
    const tDone = setTimeout(() => onFinish?.(), doneDelay);

    return () => {
      clearTimeout(tLeave);
      clearTimeout(tDone);
    };
  }, [onFinish]);

  function handleSkip() {
    setLeaving(true);
    setTimeout(() => onFinish?.(), 240);
  }

  return (
    <div className={`intro-overlay ${leaving ? 'is-leaving' : ''}`} role="dialog" aria-label="InvoiceInsight AI intro">
      <div className="intro-container">
        <div className="intro-mark-stage">
          <MasterLogoSymbol size={112} animated />
        </div>

        <h1 className="intro-wordmark">
          InvoiceInsight <span>AI</span>
        </h1>
        <p className="intro-tagline">Beyond Invoices. Into Insights.</p>
        <p className="intro-positioning">AI-Powered Invoice Verification &amp; Purchase Intelligence.</p>

        <div className="intro-progress-track">
          <div className="intro-progress-fill" />
        </div>

        <button type="button" className="btn btn-dark" onClick={handleSkip}>
          Skip Intro
        </button>
      </div>
    </div>
  );
}