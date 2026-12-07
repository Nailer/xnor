import { Component, type ReactNode } from 'react';

/** A crash in one page shows a plain message and a way back, instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-xl px-6 py-20">
        <h1 className="display text-3xl">This page stopped working</h1>
        <p className="mt-3 text-slate">Nothing was sent and nothing is lost. The error was: {this.state.error.message}</p>
        <div className="mt-6 flex gap-2">
          <button type="button" className="btn btn-primary" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
          <a className="btn btn-quiet" href="#/">
            Go home
          </a>
        </div>
      </div>
    );
  }
}
