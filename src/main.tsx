import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './style.css';

type ErrorBoundaryState = { hasError: boolean; message: string };

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error occurred.'
    };
  }

  componentDidCatch(error: Error) {
    console.error('MIVO runtime error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#0f0f0f',
            color: '#fff',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            fontFamily: 'Roboto, Arial, sans-serif'
          }}
        >
          <div
            style={{
              maxWidth: 460,
              width: '100%',
              background: '#171722',
              padding: 24,
              borderRadius: 14,
              border: '1px solid #39394b'
            }}
          >
            <h2 style={{ color: '#a78bfa', margin: '0 0 10px' }}>
              MIVO लोड नहीं हो पाया
            </h2>
            <p style={{ color: '#d4d4d8', fontSize: 14, lineHeight: 1.5, margin: '0 0 16px' }}>
              {this.state.message}
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: '#8b5cf6',
                color: '#fff',
                border: 0,
                borderRadius: 9,
                padding: '10px 18px',
                cursor: 'pointer',
                fontWeight: 600
              }}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

const CURRENT_SW_CACHE = 'mivo-static-v77';
const RELOAD_GUARD_KEY = 'mivo_sw_reloaded_v77';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // Immediately delete stale caches from older Service Worker versions
  if ('caches' in window) {
    caches.keys().then(keys => {
      keys
        .filter(k => k.startsWith('mivo-') && k !== CURRENT_SW_CACHE)
        .forEach(k => { caches.delete(k).catch(() => {}); });
    }).catch(() => {});
  }

  const reloadOnce = () => {
    try {
      if (sessionStorage.getItem(RELOAD_GUARD_KEY) === '1') return;
      sessionStorage.setItem(RELOAD_GUARD_KEY, '1');
    } catch {}
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data && event.data.type === 'MIVO_SW_UPDATED' && event.data.version === CURRENT_SW_CACHE) {
      reloadOnce();
    }
  });

  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    reloadOnce();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js?v=77', { updateViaCache: 'none' })
      .then(reg => {
        reg.update().catch(() => {});
      })
      .catch(err => {
        console.warn('Service worker registration skipped:', err);
      });
  });
}
