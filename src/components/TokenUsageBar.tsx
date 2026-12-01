import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock, RotateCcw, SlidersHorizontal, Zap } from 'lucide-react';
import type { ModelSelectionMode, QuotaMode, TokenUsageSnapshot } from '../types/studio';

interface TokenUsageBarProps {
  usage: TokenUsageSnapshot | null;
  modelChoice: ModelSelectionMode;
  onChangeModelChoice: (mode: ModelSelectionMode) => Promise<void>;
  onUpdateBudget: (opts: {
    dailyBudget?: number;
    rpmLimit?: number;
    quotaMode?: QuotaMode;
    preferredModel?: ModelSelectionMode;
    higherModelLimit?: number;
  }) => Promise<void>;
  onResetCounter: () => Promise<void>;
}

const BUDGET_PRESETS = [
  { label: '100K', value: 100_000 },
  { label: '250K', value: 250_000 },
  { label: '1M', value: 1_000_000 },
  { label: '5M', value: 5_000_000 },
];

const QUOTA_MODES: Array<{ id: QuotaMode; label: string; subtitle: string }> = [
  { id: 'monthly', label: 'Monthly', subtitle: 'Resets 1st of month (00:00 UTC)' },
  { id: 'daily', label: 'Daily', subtitle: 'Resets daily at 00:00 Pacific' },
  { id: 'session', label: 'Session', subtitle: 'Rolling 1-hour session window' },
];

const MODEL_MODES: Array<{ id: ModelSelectionMode; label: string; short: string; hint: string }> = [
  {
    id: 'auto',
    label: 'Auto',
    short: 'Auto',
    hint: 'Routes lightweight or high-usage turns to Gemini 3.1 Flash Lite; uses Gemini 4 Hydrogen for complex builds.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: '4 Hydrogen',
    short: 'Hydrogen',
    hint: 'Balanced flagship model. Prompts to step down to Flash Lite when maximum quota is utilized.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Flash Lite',
    short: 'Lite',
    hint: 'Eco model for fast responses and maximum token conservation.',
  },
  {
    id: 'gemini-4-neon',
    label: '4 Neon',
    short: 'Neon',
    hint: 'Gemini 4 Neon — fast multimodal & creative UI reasoning model.',
  },
  {
    id: 'gemini-4-carbon',
    label: '4 Carbon',
    short: 'Carbon',
    hint: 'Gemini 4 Carbon — deep architecture, coding, and analytical reasoning model.',
  },
  {
    id: 'gemini-4-argon',
    label: '4 Argon',
    short: 'Argon',
    hint: 'Gemini 4 Argon — high-precision synthesis and complex systems model.',
  },
];

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function formatCountdown(ms: number, mode: QuotaMode): string {
  if (ms <= 0) return mode === 'session' ? '00m 00s' : '00h 00m 00s';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mode === 'session' && hours === 0) {
    return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export const TokenUsageBar: React.FC<TokenUsageBarProps> = ({
  usage,
  modelChoice,
  onChangeModelChoice,
  onUpdateBudget,
  onResetCounter,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [customBudget, setCustomBudget] = useState('');
  const [saving, setSaving] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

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

  const totalTokens = usage?.totalTokens ?? 0;
  const budget = usage?.dailyBudget ?? 250_000;
  const quotaMode: QuotaMode = usage?.quotaMode ?? 'monthly';
  const pct = Math.min(100, Math.round((totalTokens / Math.max(1, budget)) * 100));

  const higherPct = usage?.higherModelPct ?? 0;
  const higherTokens = usage?.higherModelTokens ?? 0;
  const higherLimit = usage?.higherModelLimit ?? Math.round(budget * 0.7);
  const higherMaxed = Boolean(usage?.higherModelMaxed);

  const remainingMs = useMemo(() => {
    const targetIso = usage?.resetAt || usage?.dailyResetAt;
    if (!targetIso) return 0;
    return Math.max(0, new Date(targetIso).getTime() - nowMs);
  }, [usage?.resetAt, usage?.dailyResetAt, nowMs]);

  const rpmRemainingSec = useMemo(() => {
    if (!usage?.rpmWindowResetAt) return 0;
    return Math.max(0, Math.ceil((new Date(usage.rpmWindowResetAt).getTime() - nowMs) / 1000));
  }, [usage?.rpmWindowResetAt, nowMs]);

  const barColor =
    pct >= 90 ? 'bg-red-600' : pct >= 75 ? 'bg-amber-500' : 'bg-blue-600 dark:bg-blue-500';
  const higherBarColor =
    higherPct >= 95 ? 'bg-red-600' : higherPct >= 75 ? 'bg-amber-500' : 'bg-blue-600 dark:bg-blue-500';

  const activeModeMeta = QUOTA_MODES.find((m) => m.id === quotaMode) || QUOTA_MODES[0];
  const activeModelMeta = MODEL_MODES.find((m) => m.id === modelChoice) || MODEL_MODES[0];

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customBudget.replace(/[,_\s]/g, ''));
    if (!Number.isFinite(parsed) || parsed < 10_000) return;
    setSaving(true);
    try {
      await onUpdateBudget({ dailyBudget: parsed });
      setCustomBudget('');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectMode = async (mode: QuotaMode) => {
    setSaving(true);
    try {
      await onUpdateBudget({ quotaMode: mode });
    } finally {
      setSaving(false);
    }
  };

  const handleSelectModel = async (mode: ModelSelectionMode) => {
    setSaving(true);
    try {
      await onChangeModelChoice(mode);
    } finally {
      setSaving(false);
    }
  };

  const handleSelectPreset = async (value: number) => {
    setSaving(true);
    try {
      await onUpdateBudget({ dailyBudget: value });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={containerRef} className="relative flex items-center shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Gemini token usage, model routing mode, and quota reset timer"
        className={`flex items-center gap-2.5 px-2.5 py-1 rounded-lg border bg-slate-50/80 dark:bg-slate-900 transition-colors text-left whitespace-nowrap shrink-0 ${
          higherMaxed && modelChoice === 'gemini-4-hydrogen'
            ? 'border-amber-500 dark:border-amber-500/80'
            : 'border-slate-200 dark:border-slate-700/80 hover:border-blue-500/60'
        }`}
      >
        <div className="flex items-center gap-2">
          {higherMaxed && modelChoice === 'gemini-4-hydrogen' ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          ) : (
            <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          )}
          <div className="flex flex-col gap-1 min-w-[132px]">
            <div className="flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] leading-none">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatCompactTokens(totalTokens)}
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  {' '}
                  / {formatCompactTokens(budget)}
                </span>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {pct}% · {activeModelMeta.short}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${barColor}`}
                style={{ width: `${Math.max(pct, totalTokens > 0 ? 3 : 0)}%` }}
              />
            </div>
          </div>
        </div>

        <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
          |
        </span>

        <div className="hidden sm:flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>Reset {formatCountdown(remainingMs, quotaMode)}</span>
        </div>

        <SlidersHorizontal className="w-3 h-3 text-slate-400 shrink-0 hidden md:inline" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[356px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-xl p-4 z-50 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Gemini Token Quota &amp; Routing
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeModeMeta.subtitle}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onResetCounter()}
              title="Reset token counter and timer"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          {/* Model Routing Mode Selector: Auto / 4 Hydrogen / Flash Lite / 4 Neon / 4 Carbon / 4 Argon */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-700 dark:text-slate-300">Model Selection Mode</span>
              <span className="text-slate-500 dark:text-slate-400">
                {modelChoice === 'auto' ? 'Smart Routing' : activeModelMeta.label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
              {MODEL_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSelectModel(m.id)}
                  className={`py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    modelChoice === m.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              {activeModelMeta.hint}
            </p>
          </div>

          {/* Higher Model Utilization Gauge + Step-Down Prompt */}
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="text-slate-600 dark:text-slate-300">Higher Model Cap</span>
              <span className={higherMaxed ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-700 dark:text-slate-200'}>
                {formatCompactTokens(higherTokens)} / {formatCompactTokens(higherLimit)} ({higherPct}%)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${higherBarColor}`}
                style={{ width: `${Math.max(higherPct, higherTokens > 0 ? 3 : 0)}%` }}
              />
            </div>
            {higherMaxed && modelChoice !== 'gemini-3.1-flash-lite' && (
              <div className="pt-1 flex items-center justify-between gap-2">
                <span className="text-[11px] text-amber-700 dark:text-amber-300">
                  Max utilized — step down recommended
                </span>
                <button
                  type="button"
                  onClick={() => void handleSelectModel('gemini-3.1-flash-lite')}
                  className="px-2 py-1 text-[11px] font-medium rounded bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap shrink-0"
                >
                  Use Flash Lite
                </button>
              </div>
            )}
          </div>

          {/* Quota Cycle Selector: Monthly / Daily / Session */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
            {QUOTA_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                disabled={saving}
                onClick={() => void handleSelectMode(mode.id)}
                className={`py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  quotaMode === mode.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Token Breakdown */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Input</div>
              <div className="text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCompactTokens(usage?.inputTokens ?? 0)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Output</div>
              <div className="text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCompactTokens(usage?.outputTokens ?? 0)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Thinking</div>
              <div className="text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCompactTokens(usage?.thinkingTokens ?? 0)}
              </div>
            </div>
          </div>

          <div className="space-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Remaining quota</span>
              <span>{Math.max(0, budget - totalTokens).toLocaleString()} tokens</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">API requests</span>
              <span>
                {usage?.requestCount ?? 0}
                {rpmRemainingSec > 0 && usage ? ` (${usage.windowRequests}/${usage.rpmLimit} RPM)` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Next reset</span>
              <span>{formatCountdown(remainingMs, quotaMode)}</span>
            </div>
          </div>

          {usage && Object.keys(usage.byModel).length > 0 && (
            <div className="space-y-1 border-t border-slate-200 dark:border-slate-800 pt-2.5">
              <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">By Model</div>
              {Object.entries(usage.byModel).map(([modelName, stats]) => (
                <div
                  key={modelName}
                  className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400"
                >
                  <span className="truncate max-w-[165px]">{modelName}</span>
                  <span>
                    {formatCompactTokens(stats.tokens)} · {stats.requests} req
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
            <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
              {activeModeMeta.label} Token Limit
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {BUDGET_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSelectPreset(preset.value)}
                  className={`py-1 text-[11px] font-mono rounded-md border transition-colors ${
                    budget === preset.value
                      ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <form onSubmit={(e) => void handleSaveCustom(e)} className="flex gap-1.5">
              <input
                type="number"
                min={10000}
                step={10000}
                value={customBudget}
                onChange={(e) => setCustomBudget(e.target.value)}
                placeholder="Custom token limit..."
                className="flex-1 min-w-0 px-2.5 py-1 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={saving || !customBudget.trim()}
                className="px-3 py-1 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                Save
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
