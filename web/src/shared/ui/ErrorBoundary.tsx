import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  label?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || '未知渲染错误' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Captured cleanly to prevent full-app white screen
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--danger)]/35 bg-[var(--panel)] p-6 text-center shadow-[var(--shadow-sm)]">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <h2 className="m-0 text-[15px] font-semibold text-[var(--text)]">
              {this.props.label ? `${this.props.label}渲染异常` : '视图渲染异常'}
            </h2>
            <p className="m-0 font-mono text-[11.5px] text-[var(--muted)]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-1 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--border-strong)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试渲染
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
