'use client';

import React from 'react';

/**
 * Last-resort boundary: catches crashes in the root layout itself.
 * Must render its own <html>/<body> and avoid depending on providers.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0D0A08',
          color: '#FDFBF7',
          fontFamily: 'Georgia, serif',
          textAlign: 'center',
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 26, marginBottom: 12 }}>L’VENUS · لافينوس</h1>
          <p style={{ opacity: 0.8, lineHeight: 1.7, fontSize: 14 }}>
            حدث عطل مؤقت — جارٍ إبلاغ الفريق تلقائياً. A temporary issue occurred; our team was notified.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: 20,
              padding: '10px 28px',
              borderRadius: 999,
              border: '1px solid #B08D57',
              background: '#6B1D2F',
              color: '#FDFBF7',
              cursor: 'pointer',
            }}
          >
            إعادة المحاولة · Try again
          </button>
        </div>
      </body>
    </html>
  );
}
