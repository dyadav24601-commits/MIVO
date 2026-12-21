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

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.warn('Service worker registration skipped:', err);
    });
  });
}
