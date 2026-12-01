import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ConnectionCheckItem,
  ConnectionsStatusSnapshot,
} from '../types/studio';

interface ConnectionsModalProps {
  open: boolean;
  snapshot: ConnectionsStatusSnapshot | null;
  workspaceConnected: boolean;
  verifying: boolean;
  restarting: boolean;
  onClose: () => void;
  onVerify: (serviceId?: string) => Promise<void>;
  onRestart: (serviceId?: string) => Promise<void>;
  onOpenLinkApps: () => void;
}

function stateBadgeColor(state: ConnectionCheckItem['state']): string {
  if (state === 'connected') return 'text-emerald-600 dark:text-emerald-400';
  if (state === 'degraded' || state === 'unconfigured') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function StateIcon({ state }: { state: ConnectionCheckItem['state'] }) {
  if (state === 'connected') {
    return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  }
  if (state === 'degraded' || state === 'unconfigured') {
    return <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
  }
  return <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />;
}

export const ConnectionsModal: React.FC<ConnectionsModalProps> = ({
  open,
  snapshot,
  workspaceConnected,
  verifying,
  restarting,
  onClose,
  onVerify,
  onRestart,
  onOpenLinkApps,
}) => {
  const [busyServiceId, setBusyServiceId] = useState<string | null>(null);

  const coreServices = useMemo(
    () => (snapshot?.services || []).filter((s) => s.group === 'core'),
    [snapshot]
  );

  const appServices = useMemo(() => {
    const serverApps = (snapshot?.services || []).filter((s) => s.group === 'app');
    const now = snapshot?.checkedAt || new Date().toISOString();
    const workspaceItems: ConnectionCheckItem[] = [
      {
        id: 'workspace:gmail',
        label: 'Gmail (Master SSO)',
        group: 'app',
        state: workspaceConnected ? 'connected' : 'degraded',
        stateLabel: workspaceConnected ? 'Master SSO Active' : 'Scope Refresh Ready',
        message: workspaceConnected
          ? 'Master SSO read-only Gmail OAuth token active in memory for subscription scans.'
          : 'Master SSO identity verified. Click Master SSO in the header to refresh 1h Gmail OAuth scope.',
        checkedAt: now,
      },
      {
        id: 'workspace:calendar',
        label: 'Google Calendar & Tasks (Master SSO)',
        group: 'app',
        state: workspaceConnected ? 'connected' : 'degraded',
        stateLabel: workspaceConnected ? 'Master SSO Active' : 'Scope Refresh Ready',
        message: workspaceConnected
          ? 'Master SSO Google Calendar and Google Tasks OAuth scopes active in memory.'
          : 'Master SSO identity verified. Open Schedule tab to refresh 1h Calendar & Tasks OAuth scope.',
        checkedAt: now,
      },
    ];
    return [...serverApps, ...workspaceItems];
  }, [snapshot, workspaceConnected]);

  if (!open) return null;

  const handleSingleVerify = async (serviceId: string) => {
    setBusyServiceId(`verify:${serviceId}`);
    try {
      await onVerify(serviceId);
    } finally {
      setBusyServiceId(null);
    }
  };

  const handleSingleRestart = async (serviceId: string) => {
    setBusyServiceId(`restart:${serviceId}`);
    try {
      await onRestart(serviceId);
    } finally {
      setBusyServiceId(null);
    }
  };

  const renderRow = (item: ConnectionCheckItem) => {
    const isClientOnly = item.id.startsWith('workspace:');
    const isVerifyingOne = busyServiceId === `verify:${item.id}`;
    const isRestartingOne = busyServiceId === `restart:${item.id}`;

    return (
      <div
        key={item.id}
        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5">
            <StateIcon state={item.state} />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {item.label}
              </span>
              <span className={`text-[11px] font-mono font-semibold ${stateBadgeColor(item.state)}`}>
                {item.stateLabel}
              </span>
              {typeof item.latencyMs === 'number' && (
                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                  {item.latencyMs}ms
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {item.message}
            </p>
          </div>
        </div>

        {!isClientOnly && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={verifying || restarting || isVerifyingOne || isRestartingOne}
              onClick={() => void handleSingleVerify(item.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] hover:border-blue-500 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
            >
              {isVerifyingOne ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              <span>Verify</span>
            </button>
            <button
              type="button"
              disabled={verifying || restarting || isVerifyingOne || isRestartingOne}
              onClick={() => void handleSingleRestart(item.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] hover:border-amber-500 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50"
            >
              {isRestartingOne ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RotateCcw className="w-3 h-3" />
              )}
              <span>Restart</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connections-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="connections-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-white truncate"
              >
                Connection Verification & Restart Center
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Live health checks and connection restarts for Core Infrastructure, ChatGPT, and Linked Apps.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection monitor"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Global Action Toolbar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {snapshot?.checkedAt
              ? `Last verified ${new Date(snapshot.checkedAt).toLocaleTimeString()}`
              : 'Not verified yet'}
            {snapshot?.restartedAt
              ? ` · Last restart ${new Date(snapshot.restartedAt).toLocaleTimeString()}`
              : ''}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={verifying || restarting}
              onClick={() => void onVerify()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {verifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{verifying ? 'Verifying All...' : 'Verify All'}</span>
            </button>
            <button
              type="button"
              disabled={verifying || restarting}
              onClick={() => void onRestart()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {restarting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>{restarting ? 'Restarting All...' : 'Restart All'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Core Infrastructure (Gemini · AI Studio · Antigravity · GitHub · VPS)
            </h3>
            <div className="space-y-2">
              {coreServices.length > 0 ? (
                coreServices.map(renderRow)
              ) : (
                <div className="p-4 text-xs text-slate-500 text-center">
                  Running live verification probes...
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Connected Apps (ChatGPT · Google Workspace · Linked Apps)
              </h3>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLinkApps();
                }}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                + Link Another App
              </button>
            </div>
            <div className="space-y-2">{appServices.map(renderRow)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
