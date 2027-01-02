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

const isOAuthPopupWindow =
  typeof window !== 'undefined' &&
  window.name === 'mivo-google-auth';

const rootEl = document.getElementById('root');
if (rootEl && isOAuthPopupWindow) {
  rootEl.innerHTML =
    '<div style="min-height:100vh;display:grid;place-items:center;background:#fff;color:#111;font-family:Roboto,Arial,sans-serif;padding:24px;text-align:center;"><div><div style="width:28px;height:28px;border:3px solid #e9d5ff;border-top-color:#7c3aed;border-radius:50%;margin:0 auto 12px;animation:mivoSpin .8s linear infinite;"></div><div style="font-size:14px;font-weight:600;">Google लॉगिन पूरा हो रहा है…</div></div><style>@keyframes mivoSpin{to{transform:rotate(360deg)}}</style></div>';

  void import('./lib/supabase').then(async ({ supabase }) => {
    const searchParams = new URLSearchParams(window.location.search);
    const rawHash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(rawHash);
    const errText =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error') ||
      '';

    const broadcastAuth = (msg: Record<string, unknown>) => {
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('mivo-auth-channel');
          ch.postMessage(msg);
          ch.close();
        }
      } catch {}
      try {
        window.opener?.postMessage(msg, window.location.origin);
      } catch {}
    };

    const finishWithError = (message: string) => {
      broadcastAuth({ type: 'MIVO_OAUTH_ERROR', error: message });
      try {
        window.close();
      } catch {}
    };

    const finishWithSession = (access_token?: string, refresh_token?: string) => {
      broadcastAuth({
        type: 'MIVO_OAUTH_DONE',
        access_token: access_token || '',
        refresh_token: refresh_token || ''
      });
      try {
        window.close();
      } catch {}
    };

    if (errText) {
      finishWithError(errText);
      return;
    }
    if (!supabase) {
      finishWithError('Supabase configuration missing.');
      return;
    }

    let settled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (settled) return;
      if (session?.access_token && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED')) {
        settled = true;
        sub.subscription.unsubscribe();
        finishWithSession(session.access_token, session.refresh_token);
      }
    });

    try {
      const { data, error } = await supabase.auth.getSession();
      if (!settled && error) {
        settled = true;
        sub.subscription.unsubscribe();
        finishWithError(error.message);
        return;
      }
      if (!settled && data?.session?.access_token) {
        settled = true;
        sub.subscription.unsubscribe();
        finishWithSession(data.session.access_token, data.session.refresh_token);
        return;
      }
    } catch (e) {
      if (!settled) {
        settled = true;
        sub.subscription.unsubscribe();
        finishWithError(e instanceof Error ? e.message : 'Sign-in failed.');
        return;
      }
    }

    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      sub.subscription.unsubscribe();
      finishWithError('Sign-in did not complete. Please try again.');
    }, 8000);
  });
} else if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

const CURRENT_SW_CACHE = 'mivo-static-v92';

if ('serviceWorker' in navigator && import.meta.env.PROD && !isOAuthPopupWindow) {
  // Clean stale caches quietly in the background without ever forcing a page reload mid-session
  if ('caches' in window) {
    caches.keys().then(keys => {
      keys
        .filter(k => k.startsWith('mivo-') && k !== CURRENT_SW_CACHE)
        .forEach(k => { caches.delete(k).catch(() => {}); });
    }).catch(() => {});
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js?v=92', { updateViaCache: 'none' })
      .then(reg => {
        reg.update().catch(() => {});
      })
      .catch(err => {
        console.warn('Service worker registration skipped:', err);
      });
  });
}
