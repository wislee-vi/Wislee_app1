import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, HardDrive, MemoryStick, RefreshCw, Server } from 'lucide-react';
import type { VpsResourceMetrics } from '../types/studio';

interface VpsMetricsBarProps {
  metrics: VpsResourceMetrics | null;
  refreshing?: boolean;
  onRefresh: () => Promise<void>;
  onOpenVpsTab: () => void;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx <= 1 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function barColorForPct(pct: number): string {
  if (pct >= 90) return 'bg-red-600';
  if (pct >= 75) return 'bg-amber-500';
  return 'bg-emerald-600 dark:bg-emerald-500';
}

function sourceLabel(source: VpsResourceMetrics['source']): string {
  if (source === 'vps-live') return 'VPS Live SSH';
  if (source === 'vps-synced') return 'VPS Synced';
  return 'Host Runtime';
}

export const VpsMetricsBar: React.FC<VpsMetricsBarProps> = ({
  metrics,
  refreshing = false,
  onRefresh,
  onOpenVpsTab,
}) => {
  const [open, setOpen] = useState(false);
  const [copiedSync, setCopiedSync] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const memPct = metrics?.memory.usedPercent ?? 0;
  const diskPct = metrics?.storage.usedPercent ?? 0;

  const handleCopySync = async () => {
    if (!metrics?.syncCommand) return;
    await navigator.clipboard.writeText(metrics.syncCommand);
    setCopiedSync(true);
    window.setTimeout(() => setCopiedSync(false), 1800);
  };

  return (
    <div ref={containerRef} className="relative hidden 2xl:flex items-center shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="VPS host server memory and storage utilization"
        className="flex items-center gap-2.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-900 hover:border-blue-500/60 transition-colors text-left whitespace-nowrap shrink-0"
      >
        <Server className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />

        {/* Memory mini bar */}
        <div className="flex flex-col gap-1 w-[62px]">
          <div className="flex items-center justify-between font-mono tabular-nums text-[10px] leading-none">
            <span className="text-slate-500 dark:text-slate-400">RAM</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">{memPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${barColorForPct(memPct)}`}
              style={{ width: `${Math.max(memPct, 3)}%` }}
            />
          </div>
        </div>

        <span className="text-slate-300 dark:text-slate-700 text-xs" aria-hidden="true">
          ·
        </span>

        {/* Storage mini bar */}
        <div className="flex flex-col gap-1 w-[62px]">
          <div className="flex items-center justify-between font-mono tabular-nums text-[10px] leading-none">
            <span className="text-slate-500 dark:text-slate-400">SSD</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">{diskPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${barColorForPct(diskPct)}`}
              style={{ width: `${Math.max(diskPct, 3)}%` }}
            />
          </div>
        </div>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-xl p-4 z-50 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {metrics?.hostAlias || 'wizzgames-server'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {metrics?.host || '103.207.183.21'} · {metrics ? sourceLabel(metrics.source) : 'Loading'}
              </div>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {/* Memory utilization */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                <MemoryStick className="w-3.5 h-3.5 text-slate-500" />
                Memory (RAM)
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {memPct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${barColorForPct(memPct)}`}
                style={{ width: `${Math.max(memPct, 2)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {metrics ? `${formatBytes(metrics.memory.usedBytes)} / ${formatBytes(metrics.memory.totalBytes)}` : '--'}
              </span>
              <span>{metrics ? `${formatBytes(metrics.memory.freeBytes)} free` : ''}</span>
            </div>
          </div>

          {/* Storage utilization */}
          <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                <HardDrive className="w-3.5 h-3.5 text-slate-500" />
                Storage ({metrics?.storage.mountPath || '/'})
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {diskPct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${barColorForPct(diskPct)}`}
                style={{ width: `${Math.max(diskPct, 2)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {metrics ? `${formatBytes(metrics.storage.usedBytes)} / ${formatBytes(metrics.storage.totalBytes)}` : '--'}
              </span>
              <span>{metrics ? `${formatBytes(metrics.storage.freeBytes)} free` : ''}</span>
            </div>
          </div>

          {/* System summary metadata */}
          <div className="space-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Studio workspaces</span>
              <span>{metrics ? formatBytes(metrics.storage.workspaceBytes) : '--'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">CPU / Load (1m)</span>
              <span>{metrics ? `${metrics.cpuCores} vCPU · ${metrics.loadAvg1m.toFixed(2)}` : '--'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">SSH TCP ({metrics?.sshPort || 22})</span>
              <span
                className={
                  metrics?.tcpReachable
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                {metrics?.tcpReachable
                  ? `Reachable · ${metrics.tcpLatencyMs ?? '--'} ms`
                  : metrics?.tcpReachable === false
                    ? 'Filtered / Local'
                    : 'Pending'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <button
              type="button"
              onClick={() => void handleCopySync()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copiedSync ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedSync ? 'Copied SSH Sync' : 'Copy VPS Sync Cmd'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenVpsTab();
              }}
              className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              VPS Details
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
