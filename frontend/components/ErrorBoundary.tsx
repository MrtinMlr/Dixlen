"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

// Last-resort boundary wired in app/layout.tsx around the app shell:
// a render crash anywhere below it shows this recoverable screen
// instead of a blank page. The error itself is logged, never shown
// (messages can carry internals); "Try again" remounts the subtree,
// "Reload" is the heavier reset. Route-level errors still belong in
// Next's error.tsx files where a segment wants its own fallback.
type Props = { children: ReactNode };
type State = { hasError: boolean };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Dixlen render error:", error, info.componentStack);
  }

  private retry = () => this.setState({ hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main
        role="alert"
        className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 px-6 text-center"
      >
        <h1 className="dx-type-title text-vk-text dark:text-vk-dark-text">
          Something went wrong
        </h1>
        <p className="dx-type-secondary text-vk-text-alt dark:text-vk-dark-muted">
          This screen hit an unexpected error. Your account and messages are
          safe — try again, or reload the page.
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.retry}
            className="dx-btn dx-btn-primary"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="dx-btn dx-btn-secondary"
          >
            Reload page
          </button>
        </div>
      </main>
    );
  }
}
