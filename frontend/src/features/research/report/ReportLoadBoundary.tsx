import { Component, type ReactNode } from 'react';

/**
 * Catches a failed load of the lazy report chunk (offline, or a stale deploy hash), so the
 * workspace shows an error box instead of unmounting. React.lazy caches the rejection, and a
 * stale hash needs the new index.html anyway, so "Try again" reloads the page.
 */
export default class ReportLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="border border-error-container bg-error-container/30 p-4 text-error">
        <p className="font-medium font-label">Failed to load research run.</p>
        <p className="mt-1 text-sm font-body">The report could not be loaded. Reload the page to try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-3 px-4 py-2 bg-surface-container hover:bg-surface-container-highest text-on-surface text-xs font-bold font-label uppercase tracking-widest border border-outline-variant transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }
}
