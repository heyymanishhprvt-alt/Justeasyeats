import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Easy Eats UI boundary caught error:', error.message);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="error-boundary-fallback"
          className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-white rounded-3xl border border-zinc-200 p-7 text-center space-y-4 shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-[#fff1f1] text-[#ff2b2b] mx-auto flex items-center justify-center text-2xl">
              🍽️
            </div>
            <h1 className="text-xl font-extrabold text-zinc-950">Something went wrong</h1>
            <p className="text-sm text-zinc-600">
              We hit a temporary issue while loading Easy Eats. Tap retry to continue.
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                data-testid="error-boundary-retry-btn"
                className="px-5 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] active:scale-95 text-white text-sm font-bold cursor-pointer transition-all"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 h-11 rounded-xl border border-zinc-200 hover:bg-zinc-50 active:scale-95 text-zinc-700 text-sm font-semibold cursor-pointer transition-all"
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
