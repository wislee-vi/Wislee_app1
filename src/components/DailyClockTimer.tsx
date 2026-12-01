import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Clock, RotateCcw } from 'lucide-react';
import type { DailyAppTimerSnapshot } from '../types/studio';

interface DailyClockTimerProps {
  timer: DailyAppTimerSnapshot | null;
  liveUsedSeconds: number;
  onResetTimer: () => Promise<void>;
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function formatResetCountdown(now: Date): string {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export const DailyClockTimer: React.FC<DailyClockTimerProps> = ({
  timer,
  liveUsedSeconds,
  onResetTimer,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [open, setOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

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

  const dateLabel = now.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const timeLabel = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const hoursDecimal = (liveUsedSeconds / 3600).toFixed(2);

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Current Date, Time & Daily App Usage Timer (resets at midnight)"
        className="inline-flex items-center gap-2.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 text-xs transition-colors whitespace-nowrap"
      >
        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-mono tabular-nums">
          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:inline" />
          <span>{dateLabel}</span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span>{timeLabel}</span>
        </span>
        <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
        <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-mono tabular-nums font-medium">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{hoursDecimal}h</span>
        </span>
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xl p-4 z-50 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Daily App Usage Timer
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              {timer?.dayKey || now.toLocaleDateString('en-CA')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Used Today</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {formatDuration(liveUsedSeconds)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {hoursDecimal} hrs
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Resets at EOD</div>
              <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {formatResetCountdown(now)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Midnight 00:00</div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {now.toLocaleTimeString()}
            </span>
            <button
              type="button"
              disabled={resetting}
              onClick={async () => {
                setResetting(true);
                try {
                  await onResetTimer();
                } finally {
                  setResetting(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Today</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
