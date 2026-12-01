import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Database,
  Download,
  GitCommitHorizontal,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  clearSessionCacheSnapshot,
  getSessionCacheStats,
  setCacheEnabledClient,
} from '../services/sessionCache';
import type {
  AuditLogEntry,
  CheckpointRecord,
  CheckpointSchedulerState,
  ServerCacheSummary,
} from '../types/studio';

interface AuditCheckpointsViewProps {
  actorEmail: string;
  onRestoredCheckpoint?: () => Promise<void>;
}

const INTERVAL_OPTIONS = [1, 2, 5, 10, 15, 30];

export const AuditCheckpointsView: React.FC<AuditCheckpointsViewProps> = ({
  actorEmail,
  onRestoredCheckpoint,
}) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [cache, setCache] = useState<ServerCacheSummary | null>(null);
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [scheduler, setScheduler] = useState<CheckpointSchedulerState | null>(null);
  const [clientCache, setClientCache] = useState(() => getSessionCacheStats());

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (search.trim()) qs.set('search', search.trim());
      qs.set('limit', '120');
      const res = await fetch(`/api/audit/logs?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          logs?: AuditLogEntry[];
          cache?: ServerCacheSummary;
          checkpoints?: CheckpointRecord[];
          scheduler?: CheckpointSchedulerState;
        };
        if (Array.isArray(data.logs)) setLogs(data.logs);
        if (data.cache) setCache(data.cache);
        if (Array.isArray(data.checkpoints)) setCheckpoints(data.checkpoints);
        if (data.scheduler) setScheduler(data.scheduler);
      }
      setClientCache(getSessionCacheStats());
    } catch {
      // Non-fatal
    }
  }, [categoryFilter, search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleServerCache = async (enabled: boolean) => {
    setBusy('cache-toggle');
    try {
      const res = await fetch('/api/cache/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (res.ok) {
        const data = await res.json();
        setCache(data.cache);
      }
      setCacheEnabledClient(enabled);
      setClientCache(getSessionCacheStats());
      setNotice(`Cache ${enabled ? 'enabled' : 'disabled'} for server and disconnection recovery.`);
    } finally {
      setBusy(null);
    }
  };

  const handleClearCaches = async () => {
    setBusy('cache-clear');
    try {
      const res = await fetch('/api/cache/clear', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setCache(data.cache);
      }
      clearSessionCacheSnapshot();
      setClientCache(getSessionCacheStats());
      setNotice('Cleared both server response cache and local recovery snapshot.');
      await loadAll();
    } finally {
      setBusy(null);
    }
  };

  const handleUpdateCheckpointConfig = async (opts: {
    enabled?: boolean;
    intervalMinutes?: number;
  }) => {
    setBusy('chk-cfg');
    try {
      const res = await fetch('/api/checkpoints/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...opts, actor: actorEmail }),
      });
      if (res.ok) {
        const data = await res.json();
        setScheduler(data.scheduler);
        setNotice('Checkpoint scheduler updated.');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleCommitNow = async () => {
    setBusy('chk-now');
    try {
      const res = await fetch('/api/checkpoints/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: actorEmail }),
      });
      const data = await res.json();
      if (res.ok) {
        if (Array.isArray(data.checkpoints)) setCheckpoints(data.checkpoints);
        if (data.scheduler) setScheduler(data.scheduler);
        setNotice(data.message || 'Checkpoint sweep complete.');
        await loadAll();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreCheckpoint = async (id: string) => {
    setBusy(`restore-${id}`);
    try {
      const res = await fetch(`/api/checkpoints/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: actorEmail }),
      });
      const data = await res.json();
      if (res.ok) {
        if (Array.isArray(data.checkpoints)) setCheckpoints(data.checkpoints);
        setNotice(data.message || 'Restored project to checkpoint.');
        await onRestoredCheckpoint?.();
        await loadAll();
      }
    } finally {
      setBusy(null);
    }
  };

  const handleExportLogsJson = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bob-de-genie-audit-logs-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-6">
        {notice && (
          <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {/* Top Grid: Cache Control + Auto-Checkpoint Commits */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Cache & Disconnection Recovery Card */}
          <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Cache &amp; Disconnection Recovery
                </h2>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cache?.enabled ?? clientCache.enabled)}
                  disabled={busy === 'cache-toggle'}
                  onChange={(e) => void handleToggleServerCache(e.target.checked)}
                />
                <span>Cache Enabled</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">Hit Rate</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                  {cache?.hitRatePct ?? 0}%
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">Server Entries</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                  {cache?.entries ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500">Resume Cache</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                  {clientCache.hasSnapshot ? `${Math.max(1, Math.round(clientCache.bytes / 1024))} KB` : 'Empty'}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>1-minute disconnect countdown auto-saves draft &amp; workspace state.</span>
              <button
                type="button"
                disabled={busy === 'cache-clear'}
                onClick={() => void handleClearCaches()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Cache</span>
              </button>
            </div>
          </section>

          {/* Auto-Checkpoint Commits Card */}
          <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitCommitHorizontal className="w-4 h-4 text-emerald-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Regular-Interval Commit Checkpoints
                </h2>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(scheduler?.enabled)}
                  disabled={busy === 'chk-cfg'}
                  onChange={(e) =>
                    void handleUpdateCheckpointConfig({ enabled: e.target.checked })
                  }
                />
                <span>Auto-Commit</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Interval:</span>
              {INTERVAL_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  disabled={busy === 'chk-cfg'}
                  onClick={() => void handleUpdateCheckpointConfig({ intervalMinutes: mins })}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono ${
                    scheduler?.intervalMinutes === mins
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mins}m
                </button>
              ))}
              <button
                type="button"
                disabled={busy === 'chk-now'}
                onClick={() => void handleCommitNow()}
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{busy === 'chk-now' ? 'Committing...' : 'Commit Now'}</span>
              </button>
            </div>

            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>Total checkpoints: {scheduler?.totalCheckpoints ?? checkpoints.length}</span>
              <span>
                Next auto-run:{' '}
                {scheduler?.nextRunAt
                  ? new Date(scheduler.nextRunAt).toLocaleTimeString()
                  : 'Paused'}
              </span>
            </div>
          </section>
        </div>

        {/* Saved Checkpoints List */}
        {checkpoints.length > 0 && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
              Recent Commit Checkpoints ({checkpoints.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto">
              {checkpoints.slice(0, 15).map((cp) => (
                <div key={cp.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">
                      {cp.projectName}{' '}
                      <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                        {cp.shortSha}
                      </span>{' '}
                      <span className="text-[10px] font-mono uppercase text-slate-400">
                        [{cp.trigger}]
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{cp.message}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {new Date(cp.timestamp).toLocaleTimeString()}
                    </span>
                    <button
                      type="button"
                      disabled={busy === `restore-${cp.id}`}
                      onClick={() => void handleRestoreCheckpoint(cp.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Audit Logs Table */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Audit Logs ({logs.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Categories</option>
                <option value="app">App</option>
                <option value="chat">Chat</option>
                <option value="tester">Tester</option>
                <option value="dns">DNS</option>
                <option value="checkpoint">Checkpoint</option>
                <option value="connection">Connection</option>
                <option value="cache">Cache</option>
                <option value="security">Security</option>
                <option value="system">System</option>
              </select>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter logs..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                title="Refresh audit logs"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleExportLogsJson}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono uppercase text-slate-500 sticky top-0">
                <tr>
                  <th className="px-4 py-2">Time</th>
                  <th className="px-4 py-2">Category</th>
                  <th className="px-4 py-2">Action</th>
                  <th className="px-4 py-2">Actor</th>
                  <th className="px-4 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                    <td className="px-4 py-2 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] uppercase text-slate-600 dark:text-slate-300">
                      {entry.category}
                    </td>
                    <td
                      className={`px-4 py-2 font-mono text-[11px] font-semibold ${
                        entry.severity === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
                          : entry.severity === 'warn'
                            ? 'text-amber-600 dark:text-amber-400'
                            : entry.severity === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {entry.action}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {entry.actor}
                    </td>
                    <td className="px-4 py-2 text-slate-700 dark:text-slate-300">
                      {entry.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
