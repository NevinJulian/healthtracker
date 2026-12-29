import React from 'react';
import RecoveryScreen, { formatErrorDetail } from './RecoveryScreen';

interface State {
  detail: string | null;
}

export default class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { detail: null };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { detail: formatErrorDetail(error) || 'Unknown error while rendering the app' };
  }

  componentDidCatch(error: unknown) {
    console.error('[App] render failed:', error);
  }

  private retry = () => {
    this.setState({ detail: null });
  };

  render() {
    if (this.state.detail !== null) {
      return (
        <RecoveryScreen
          title="Something went wrong"
          detail={this.state.detail}
          onRetry={this.retry}
        />
      );
    }
    return this.props.children;
  }
}
