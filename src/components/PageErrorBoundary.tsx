import React, { type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Copy, Home, RotateCw } from 'lucide-react';
import i18n from '../i18n';
import { captureError } from '../utils/errorReporter';

interface PageErrorBoundaryProps {
  resetKey: string;
  onGoHome: () => void;
  children: ReactNode;
}

interface PageErrorBoundaryState {
  error: Error | null;
  componentStack: string;
  copied: boolean;
}

export class PageErrorBoundary extends React.Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  state: PageErrorBoundaryState = {
    error: null,
    componentStack: '',
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<PageErrorBoundaryState> {
    return { error, copied: false };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const stack = errorInfo?.componentStack || '';
    this.setState({ componentStack: stack });
    console.error(`[PageErrorBoundary:${this.props.resetKey}] Render error:`, error, errorInfo);
    captureError(error, {
      source: 'page_error_boundary',
      phase: this.props.resetKey,
    });
  }

  componentDidUpdate(prevProps: PageErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null, componentStack: '', copied: false });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null, componentStack: '', copied: false });
  };

  private handleCopyDetails = () => {
    const { error, componentStack } = this.state;
    const text = [
      `Page: ${this.props.resetKey}`,
      `Error: ${error?.message || String(error)}`,
      error?.stack || '',
      componentStack,
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      void navigator.clipboard?.writeText(text);
      this.setState({ copied: true });
      window.setTimeout(() => {
        this.setState({ copied: false });
      }, 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  render() {
    const { error, componentStack, copied } = this.state;
    if (!error) {
      return this.props.children;
    }

    const isEn = (i18n.language || 'vi').toLowerCase().startsWith('en');
    const detail = [error.stack, componentStack].filter(Boolean).join('\n').trim();

    return (
      <main className="main-content" role="alert">
        <div
          style={{
            maxWidth: 640,
            margin: '48px auto',
            padding: 24,
            borderRadius: 16,
            border: '1px solid var(--border)',
            background: 'var(--bg-card)',
            boxShadow: 'var(--shadow-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={20} style={{ color: 'var(--warning, #f59e0b)', flexShrink: 0 }} />
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
              {isEn
                ? 'This page encountered an unexpected error'
                : 'Trang này vừa gặp sự cố hiển thị ngoài ý muốn'}
            </h2>
          </div>

          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            {isEn
              ? 'AMD+ isolated this error to keep the rest of the application running smoothly. You can retry this page or switch to another section.'
              : 'AMD+ đã tự động cách ly lỗi để các trang khác vẫn hoạt động bình thường. Bạn có thể thử tải lại trang này hoặc quay về Bảng điều khiển.'}
          </p>

          <div
            style={{
              borderRadius: 10,
              border: '1px solid var(--border-light)',
              background: 'var(--bg-secondary)',
              padding: '10px 12px',
              fontSize: 12,
              lineHeight: 1.5,
              color: 'var(--text-secondary)',
              maxHeight: 180,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              fontFamily: 'var(--font-mono, monospace)',
            }}
          >
            {error.message || String(error)}
            {detail ? `\n\n${detail.slice(0, 1200)}` : ''}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              title={isEn ? 'Reload this page component' : 'Thử tải lại trang này'}
              onClick={this.handleRetry}
            >
              <RotateCw size={14} />
              <span>{isEn ? 'Retry Page' : 'Thử tải lại trang'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={isEn ? 'Return to Dashboard' : 'Quay về Bảng điều khiển'}
              onClick={() => {
                this.setState({ error: null, componentStack: '', copied: false });
                this.props.onGoHome();
              }}
            >
              <Home size={14} />
              <span>{isEn ? 'Go to Dashboard' : 'Về Bảng điều khiển'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={isEn ? 'Copy diagnostic details' : 'Sao chép chi tiết lỗi để kiểm tra'}
              onClick={this.handleCopyDetails}
            >
              <Copy size={14} />
              <span>
                {copied
                  ? isEn
                    ? 'Copied!'
                    : 'Đã sao chép!'
                  : isEn
                    ? 'Copy Details'
                    : 'Sao chép chi tiết lỗi'}
              </span>
            </button>
          </div>
        </div>
      </main>
    );
  }
}
