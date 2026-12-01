import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowDownUp, Gauge, RefreshCw, RotateCcw, Wifi, WifiOff } from 'lucide-react';
import type { NetworkUsageSnapshot } from '../types/studio';
import { useOnlineStatus } from '../hooks/usePWAInstall';

interface NetworkMonitorBarProps {
  dayKey: string;
}

interface NetworkInformationLike {
  downlink?: number;
  effectiveType?: string;
  rtt?: number;
  type?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getBrowserConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export const NetworkMonitorBar: React.FC<NetworkMonitorBarProps> = ({ dayKey }) => {
  const isOnline = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [serverUsage, setServerUsage] = useState<NetworkUsageSnapshot | null>(null);
  const [clientBytes, setClientBytes] = useState(0);
  const [measuredMbps, setMeasuredMbps] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [connectionLabel, setConnectionLabel] = useState<string>('Online');
  const [testingSpeed, setTestingSpeed] = useState(false);
  const [lastTestedAt, setLastTestedAt] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const fetchServerUsage = useCallback(async () => {
    try {
      const res = await fetch(`/api/wislee/network?dayKey=${encodeURIComponent(dayKey)}`);
      if (res.ok) {
        const data = (await res.json()) as { network?: NetworkUsageSnapshot };
        if (data.network) setServerUsage(data.network);
      }
    } catch {
      // Non-fatal when offline
    }
  }, [dayKey]);

  const runLiveSpeedProbe = useCallback(async () => {
    if (!navigator.onLine) return;
    setTestingSpeed(true);
    try {
      // 1. Measure real round-trip latency
      const pingStart = performance.now();
      await fetch(`/api/wislee/ping?t=${Date.now()}`, { cache: 'no-store' });
      const rtt = Math.max(1, Math.round(performance.now() - pingStart));
      setLatencyMs(rtt);

      // 2. Measure real download throughput with 256 KB non-compressible buffer
      const probeBytes = 256 * 1024;
      const dlStart = performance.now();
      const res = await fetch(`/api/wislee/speedtest?bytes=${probeBytes}&t=${Date.now()}`, {
        cache: 'no-store',
      });
      const buf = await res.arrayBuffer();
      const elapsedSec = Math.max(0.004, (performance.now() - dlStart) / 1000);
      const mbps = Number(((buf.byteLength * 8) / elapsedSec / 1_000_000).toFixed(1));
      setMeasuredMbps(Math.min(2500, mbps));
      setLastTestedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      await fetchServerUsage();
    } catch {
      // Ignore probe error if offline
    } finally {
      setTestingSpeed(false);
    }
  }, [fetchServerUsage]);

  // Track real browser transferred bytes via Performance API
  useEffect(() => {
    const computeBrowserTransferBytes = () => {
      try {
        const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
        let total = 0;
        for (const e of navEntries) {
          total += e.transferSize || e.encodedBodySize || 0;
        }
        for (const e of entries) {
          total += e.transferSize || e.encodedBodySize || 0;
        }
        setClientBytes(total);
      } catch {
        // Performance timing unavailable
      }
    };

    computeBrowserTransferBytes();
    const interval = window.setInterval(() => {
      computeBrowserTransferBytes();
      void fetchServerUsage();
    }, 15_000);

    return () => window.clearInterval(interval);
  }, [fetchServerUsage]);

  // Sync browser Network Information API & run initial real speed probe
  useEffect(() => {
    const readConn = () => {
      const conn = getBrowserConnection();
      if (conn) {
        const typeText = (conn.effectiveType || conn.type || 'online').toUpperCase();
        setConnectionLabel(typeText);
        if (typeof conn.downlink === 'number' && conn.downlink > 0 && measuredMbps === null) {
          setMeasuredMbps(Number(conn.downlink.toFixed(1)));
        }
        if (typeof conn.rtt === 'number' && conn.rtt > 0 && latencyMs === null) {
          setLatencyMs(conn.rtt);
        }
      }
    };

    readConn();
    void fetchServerUsage();
    void runLiveSpeedProbe();

    const conn = getBrowserConnection();
    conn?.addEventListener?.('change', readConn);
    return () => {
      conn?.removeEventListener?.('change', readConn);
    };
  }, [fetchServerUsage, runLiveSpeedProbe]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleResetData = async () => {
    try {
      const res = await fetch('/api/wislee/network/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dayKey }),
      });
      if (res.ok) {
        const data = (await res.json()) as { network?: NetworkUsageSnapshot };
        if (data.network) setServerUsage(data.network);
      }
      if (typeof performance.clearResourceTimings === 'function') {
        performance.clearResourceTimings();
      }
      setClientBytes(0);
    } catch {
      // Non-fatal
    }
  };

  const totalDataBytes = Math.max(clientBytes, serverUsage?.serverTotalBytes || 0);
  const speedDisplay = !isOnline
    ? 'Offline'
    : measuredMbps !== null
      ? `${measuredMbps} Mbps`
      : 'Measuring...';

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Live Internet Speed & Data Used Today"
        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 text-xs transition-colors whitespace-nowrap"
      >
        {isOnline ? (
          <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        ) : (
          <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        )}
        <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-100">
          {speedDisplay}
        </span>
        <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 hidden sm:inline-block" aria-hidden="true" />
        <span className="hidden sm:inline-flex items-center gap-1 font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <ArrowDownUp className="w-3 h-3 text-slate-400" />
          <span>{formatBytes(totalDataBytes)}</span>
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xl p-4 z-50 space-y-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Gauge className="w-4 h-4 text-blue-500" />
              <span>Internet Speed & Data Used</span>
            </div>
            <span
              className={`font-mono text-[11px] font-medium ${
                isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {isOnline ? connectionLabel : 'OFFLINE'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Current Speed</div>
              <div className="text-base font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                {speedDisplay}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Ping {latencyMs !== null ? `${latencyMs} ms` : '—'}
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Data Used Today</div>
              <div className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {formatBytes(totalDataBytes)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {serverUsage?.requestCount ?? 0} API calls
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800/80 space-y-1.5 font-mono tabular-nums text-[11px]">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-blue-500" />
                <span>Received (Downlink)</span>
              </span>
              <span>{formatBytes(Math.max(clientBytes, serverUsage?.serverBytesOut || 0))}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
              <span>Sent (Uplink)</span>
              <span>{formatBytes(serverUsage?.serverBytesIn || 0)}</span>
            </div>
            {lastTestedAt && (
              <div className="flex items-center justify-between text-slate-400 dark:text-slate-500 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                <span>Last Speed Probe</span>
                <span>{lastTestedAt}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={testingSpeed || !isOnline}
              onClick={() => void runLiveSpeedProbe()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingSpeed ? 'animate-spin' : ''}`} />
              <span>{testingSpeed ? 'Testing...' : 'Test Speed'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleResetData()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white text-xs"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
