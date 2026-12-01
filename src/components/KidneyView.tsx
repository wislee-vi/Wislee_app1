import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  History,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AppAvatarBadge } from './AppAvatar';
import type { KidneyUnifiedReport, ProjectSummary, TestCaseStatus } from '../types/studio';

interface KidneyViewProps {
  projects: ProjectSummary[];
  initialTargetId?: string;
  onTargetChange?: (targetId: string) => void;
}

const STRESS_PRESETS = [
  { id: 'light', label: 'Light (20 req · 4c)', concurrency: 4, totalRequests: 20 },
  { id: 'standard', label: 'Standard (40 req · 8c)', concurrency: 8, totalRequests: 40 },
  { id: 'heavy', label: 'Heavy (80 req · 12c)', concurrency: 12, totalRequests: 80 },
] as const;

function statusColor(status: TestCaseStatus): string {
  if (status === 'pass') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'warn') return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function statusBorder(status: TestCaseStatus): string {
  if (status === 'pass') return 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20';
  if (status === 'warn') return 'border-amber-300 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20';
  return 'border-rose-300 dark:border-rose-800/70 bg-rose-50/50 dark:bg-rose-950/20';
}

export const KidneyView: React.FC<KidneyViewProps> = ({
  projects,
  initialTargetId = 'parent',
  onTargetChange,
}) => {
  const [targetId, setTargetId] = useState<string>(initialTargetId || 'parent');
  const [presetId, setPresetId] = useState<'light' | 'standard' | 'heavy'>('standard');
  const [includeAiScenarios, setIncludeAiScenarios] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<KidneyUnifiedReport[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  useEffect(() => {
    if (initialTargetId) {
      setTargetId(initialTargetId);
    }
  }, [initialTargetId]);

  const loadRuns = useCallback(async () => {
    try {
      const res = await fetch('/api/kidney/runs');
      if (res.ok) {
        const data = (await res.json()) as { runs?: KidneyUnifiedReport[] };
        if (Array.isArray(data.runs)) {
          setRuns(data.runs);
          if (data.runs.length > 0) {
            setSelectedRunId((prev) => prev || data.runs![0].id);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const childApps = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden),
    [projects]
  );

  const activeReport = useMemo(
    () => runs.find((r) => r.id === selectedRunId) || runs[0] || null,
    [runs, selectedRunId]
  );

  const selectedProject = useMemo(
    () => (targetId === 'parent' ? null : projects.find((p) => p.id === targetId) || null),
    [targetId, projects]
  );

  const handleSelectTarget = (nextId: string) => {
    setTargetId(nextId);
    onTargetChange?.(nextId);
  };

  const handleRunUnified = async () => {
    setRunning(true);
    setError(null);
    const preset = STRESS_PRESETS.find((p) => p.id === presetId) || STRESS_PRESETS[1];
    try {
      const res = await fetch('/api/kidney/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetId,
          concurrency: preset.concurrency,
          totalRequests: preset.totalRequests,
          includeAiScenarios,
        }),
      });
      const data = (await res.json()) as {
        report?: KidneyUnifiedReport;
        runs?: KidneyUnifiedReport[];
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new Error(data.error || 'Tester could not complete the unified test run.');
      }
      if (Array.isArray(data.runs)) {
        setRuns(data.runs);
      } else {
        setRuns((prev) => [data.report!, ...prev]);
      }
      setSelectedRunId(data.report.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tester suite failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-6">
        {/* Header & Unified Control Strip */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-teal-600 dark:text-teal-400 text-xs font-semibold uppercase tracking-wider">
                <Activity className="w-4 h-4" />
                <span>Tester — Unified 3-Tester Quality Engine</span>
              </div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
                Integrated + Stress + Scenario &amp; Rough Data Working as One
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
                Select Bob the Genie (The Heart) or any child app from the dropdown below. All three testers always execute together as one coordinated pass using zero-token deterministic checks by default so your Gemini token budget stays protected.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono tabular-nums px-3 py-2 rounded-lg border border-teal-200 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 shrink-0">
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>{includeAiScenarios ? 'Flash Lite Compact AI' : '0 Tokens · Deterministic'}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr_auto] gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 items-end">
            {/* App Dropdown */}
            <div className="space-y-1">
              <label
                htmlFor="kidney-app-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
              >
                Target Application to Test
              </label>
              <div className="flex items-center gap-2.5">
                {selectedProject ? (
                  <AppAvatarBadge
                    name={selectedProject.name}
                    id={selectedProject.id}
                    avatar={selectedProject.skill.avatar}
                    size="sm"
                  />
                ) : (
                  <AppAvatarBadge name="Bob the Genie" id="parent-heart" size="sm" />
                )}
                <select
                  id="kidney-app-select"
                  value={targetId}
                  onChange={(e) => handleSelectTarget(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="parent">Bob the Genie (The Heart / Parent Tool)</option>
                  {childApps.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name} — {app.versionInfo?.progressPercent ?? 100}% ({app.versionInfo?.latestVersion || 'v1.0'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Stress Preset + Optional AI Toggle */}
            <div className="space-y-1">
              <label
                htmlFor="kidney-stress-preset"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
              >
                Stress Burst Profile
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="kidney-stress-preset"
                  value={presetId}
                  onChange={(e) => setPresetId(e.target.value as 'light' | 'standard' | 'heavy')}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  {STRESS_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={includeAiScenarios}
                    onChange={(e) => setIncludeAiScenarios(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>+ AI Edge</span>
                </label>
              </div>
            </div>

            {/* Single Unified Run Button */}
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunUnified()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {running ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span>
                {running ? 'Running All 3 Testers...' : 'Run Tester Suite (All 3 Together)'}
              </span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
        </section>

        {/* Active Unified Report */}
        {activeReport ? (
          <div className="space-y-5">
            {/* Summary KPI Strip */}
            <div className={`p-4 rounded-xl border ${statusBorder(activeReport.overallStatus)} grid grid-cols-2 sm:grid-cols-5 gap-4`}>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Tested App</div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                  {activeReport.targetName}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Overall Health</div>
                <div className={`text-sm font-mono font-bold uppercase mt-0.5 ${statusColor(activeReport.overallStatus)}`}>
                  {activeReport.overallStatus}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Checks Passed</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeReport.summary.passed} / {activeReport.summary.totalChecks}
                  {activeReport.summary.failed > 0 && (
                    <span className="text-rose-600 dark:text-rose-400 ml-1.5">
                      ({activeReport.summary.failed} fail)
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Duration</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeReport.durationMs} ms
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Tokens Consumed</div>
                <div className="text-sm font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300 mt-0.5">
                  {activeReport.tokensConsumed.toLocaleString()} tokens
                </div>
              </div>
            </div>

            {/* Stage 1: Integrated Tester */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <CheckCircle2 className="w-4 h-4 text-blue-500" />
                  <span>Tester 1 · Integrated End-to-End Verification</span>
                </div>
                <span className={`text-xs font-mono tabular-nums font-semibold ${statusColor(activeReport.integrated.summary.overallStatus)}`}>
                  {activeReport.integrated.summary.passed}/{activeReport.integrated.summary.total} passed · {activeReport.integrated.durationMs}ms
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400 uppercase font-mono">
                    <tr>
                      <th className="px-4 py-2">Check</th>
                      <th className="px-4 py-2">Endpoint</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Latency</th>
                      <th className="px-4 py-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(activeReport.integrated.integratedChecks || []).map((chk) => (
                      <tr key={chk.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {chk.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {chk.endpoint}
                        </td>
                        <td className={`px-4 py-2.5 font-mono font-semibold uppercase ${statusColor(chk.status)}`}>
                          {chk.status}
                          {chk.httpStatus ? ` (${chk.httpStatus})` : ''}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                          {chk.latencyMs}ms
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                          {chk.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Stage 2: Stress Tester */}
            {activeReport.stress.stressMetrics && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <Gauge className="w-4 h-4 text-amber-500" />
                    <span>Tester 2 · Concurrency &amp; Stress Load Metrics</span>
                  </div>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {activeReport.stress.stressMetrics.endpoint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                  {[
                    { label: 'Success Rate', value: `${activeReport.stress.stressMetrics.successRatePct}%` },
                    { label: 'Throughput', value: `${activeReport.stress.stressMetrics.requestsPerSec} req/s` },
                    { label: 'p50 Latency', value: `${activeReport.stress.stressMetrics.p50LatencyMs} ms` },
                    { label: 'p95 Latency', value: `${activeReport.stress.stressMetrics.p95LatencyMs} ms` },
                    { label: 'p99 Latency', value: `${activeReport.stress.stressMetrics.p99LatencyMs} ms` },
                    { label: 'Memory Delta', value: `${activeReport.stress.stressMetrics.memoryDeltaMb} MB` },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60"
                    >
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                      <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Stage 3: Scenario & Rough Data Tester */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <ShieldAlert className="w-4 h-4 text-purple-500" />
                  <span>Tester 3 · Scenario, Edge-Case &amp; Rough Data Fuzzing</span>
                </div>
                <span className={`text-xs font-mono tabular-nums font-semibold ${statusColor(activeReport.scenario.summary.overallStatus)}`}>
                  {activeReport.scenario.summary.passed}/{activeReport.scenario.summary.total} passed · {activeReport.scenario.durationMs}ms
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400 uppercase font-mono">
                    <tr>
                      <th className="px-4 py-2">Scenario</th>
                      <th className="px-4 py-2">Category</th>
                      <th className="px-4 py-2">Rough Input</th>
                      <th className="px-4 py-2">Outcome</th>
                      <th className="px-4 py-2">Actual Behavior</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(activeReport.scenario.scenarioCases || []).map((sc) => (
                      <tr key={sc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                          {sc.title}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                          {sc.category.replace('_', ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 max-w-[220px] truncate">
                          {sc.roughInput}
                        </td>
                        <td className={`px-4 py-2.5 font-mono font-semibold uppercase ${statusColor(sc.status)}`}>
                          {sc.status}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                          {sc.actualBehavior}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : (
          <div className="p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#0F172A]/60 text-center space-y-2.5">
            <Cpu className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Ready to Test Your Apps
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Choose Bob the Genie (The Heart) or any child app above and run Tester. All three testers run in concert while keeping token usage at zero.
            </p>
          </div>
        )}

        {/* Recent Tester Run History */}
        {runs.length > 0 && (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <History className="w-4 h-4 text-slate-400" />
                <span>Recent Tester Runs ({runs.length})</span>
              </div>
              <button
                type="button"
                onClick={() => void loadRuns()}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {runs.slice(0, 9).map((run) => {
                const selected = activeReport?.id === run.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedRunId(run.id)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {run.targetName}
                      </span>
                      <span className={`text-[11px] font-mono uppercase font-bold ${statusColor(run.overallStatus)}`}>
                        {run.overallStatus}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                      <span>
                        {run.summary.passed}/{run.summary.totalChecks} passed · {run.tokensConsumed} tok
                      </span>
                      <span>{new Date(run.completedAt).toLocaleTimeString()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
