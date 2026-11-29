import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface BoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('BreatheWise AI UI ErrorBoundary caught error:', error, info.componentStack);
  }

  handleResetAndReload = () => {
    try {
      window.localStorage.removeItem('bw_household_v1');
      window.localStorage.removeItem('bw_agent_history_v1');
      window.localStorage.removeItem('bw_alert_history_v1');
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[#050A18] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl bg-[#0B132B] border border-red-500/35 p-6 space-y-4 shadow-2xl">
            <h1 className="text-lg font-bold text-white">BreatheWise AI encountered a rendering error</h1>
            <p className="text-xs text-slate-300 leading-relaxed font-mono break-words">
              {this.state.error.message || 'Unexpected client initialization error.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400"
              >
                Retry Render
              </button>
              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:border-cyan-400/50"
              >
                Reset Cached State &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
