import React from 'react';
import { clearPersistedSceneAsync } from '../engine/projectStore';

interface StudioErrorBoundaryProps {
  children: React.ReactNode;
}

interface StudioErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  recoveryCount: number;
}

export class StudioErrorBoundary extends React.Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  constructor(props: StudioErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      recoveryCount: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<StudioErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering or state error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Keep lightweight console diagnostic without crashing the runtime
    console.error('[ToonSe Recovery Guard]', error, info.componentStack);
  }

  handleRetry = (): void => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      recoveryCount: prev.recoveryCount + 1,
    }));
  };

  handleSafeReset = async (): Promise<void> => {
    await clearPersistedSceneAsync();
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      recoveryCount: prev.recoveryCount + 1,
    }));
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="h-[100dvh] w-screen bg-[#18191e] text-[#eef0f5] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-[#22242c] border border-white/10 p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400 font-bold text-sm">
                !
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight text-white">
                  ToonSe Stability Guard
                </h1>
                <p className="text-[11px] text-zinc-400">
                  The workspace paused cleanly to protect your scene from a fault.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-black/35 border border-white/5 px-3 py-2 text-[11px] font-mono text-zinc-300 break-words max-h-28 overflow-auto">
              {this.state.errorMessage}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="flex-1 h-9 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-medium transition-colors"
              >
                Resume Studio
              </button>
              <button
                type="button"
                onClick={() => void this.handleSafeReset()}
                className="h-9 px-3.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 text-xs font-medium transition-colors"
              >
                Clean Scene
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <React.Fragment key={this.state.recoveryCount}>
        {this.props.children}
      </React.Fragment>
    );
  }
}
