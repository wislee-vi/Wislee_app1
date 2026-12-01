import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WifiOff, RotateCcw, RefreshCw, CheckCircle2, X } from 'lucide-react';
import {
  isCacheEnabledClient,
  loadSessionCacheSnapshot,
  saveSessionCacheSnapshot,
  type SessionCacheSnapshot,
} from '../services/sessionCache';

interface DisconnectionRecoveryBarProps {
  onCaptureSnapshot: () => Partial<SessionCacheSnapshot>;
  onRestoreSnapshot: (snapshot: SessionCacheSnapshot) => void;
}

const COUNTDOWN_SECONDS = 60;

export const DisconnectionRecoveryBar: React.FC<DisconnectionRecoveryBarProps> = ({
  onCaptureSnapshot,
  onRestoreSnapshot,
}) => {
  const [isOffline, setIsOffline] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const [reconnecting, setReconnecting] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<SessionCacheSnapshot | null>(null);
  const [restoredNotice, setRestoredNotice] = useState(false);

  const offlineRef = useRef(false);
  const captureRef = useRef(onCaptureSnapshot);
  captureRef.current = onCaptureSnapshot;

  const logAuditConnectionEvent = useCallback(async (action: string, details: string) => {
    try {
      await fetch('/api/audit/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'connection',
          severity: 'success',
          action,
          detail: details,
        }),
      });
    } catch {
      // Ignore if still offline
    }
  }, []);

  const enterOfflineState = useCallback(() => {
    if (offlineRef.current) return;
    offlineRef.current = true;
    setIsOffline(true);
    setSecondsLeft(COUNTDOWN_SECONDS);
    if (isCacheEnabledClient()) {
      saveSessionCacheSnapshot({
        ...captureRef.current(),
        wasDisconnected: true,
      });
    }
  }, []);

  const handleRecovered = useCallback(() => {
    if (!offlineRef.current) return;
    offlineRef.current = false;
    setIsOffline(false);
    setReconnecting(false);
    setSecondsLeft(COUNTDOWN_SECONDS);
    const snap = loadSessionCacheSnapshot();
    if (snap) {
      setPendingRestore(snap);
    }
    void logAuditConnectionEvent(
      'connection.restored',
      'Client reconnected to Bob the Genie after disconnection; recovery snapshot ready.'
    );
  }, [logAuditConnectionEvent]);

  const probeServer = useCallback(async () => {
    if (!navigator.onLine) {
      enterOfflineState();
      return false;
    }
    setReconnecting(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('/api/wislee/ping', {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (res.ok) {
        handleRecovered();
        setReconnecting(false);
        return true;
      }
      enterOfflineState();
      setReconnecting(false);
      return false;
    } catch {
      window.clearTimeout(timer);
      enterOfflineState();
      setReconnecting(false);
      return false;
    }
  }, [enterOfflineState, handleRecovered]);

  // Check on mount if previous session ended in a disconnected state
  useEffect(() => {
    const snap = loadSessionCacheSnapshot();
    if (snap && snap.wasDisconnected) {
      setPendingRestore(snap);
    }
  }, []);

  // Listen to browser online/offline/visibility events + periodic 15s heartbeat
  useEffect(() => {
    const onOffline = () => enterOfflineState();
    const onOnline = () => {
      void probeServer();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void probeServer();
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (!offlineRef.current) {
        void probeServer();
      }
    }, 15000);

    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(interval);
    };
  }, [enterOfflineState, probeServer]);

  // 1-minute countdown timer while disconnected
  useEffect(() => {
    if (!isOffline) return;
    const tick = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void probeServer();
          return COUNTDOWN_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isOffline, probeServer]);

  const handleRestoreClick = () => {
    if (!pendingRestore) return;
    onRestoreSnapshot(pendingRestore);
    saveSessionCacheSnapshot({ ...pendingRestore, wasDisconnected: false });
    setPendingRestore(null);
    setRestoredNotice(true);
    void logAuditConnectionEvent(
      'session.resumed',
      `Restored cached workspace state from ${pendingRestore.savedAt}.`
    );
    window.setTimeout(() => setRestoredNotice(false), 3500);
  };

  const handleDismissRestore = () => {
    if (pendingRestore) {
      saveSessionCacheSnapshot({ ...pendingRestore, wasDisconnected: false });
    }
    setPendingRestore(null);
  };

  const formatCountdown = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  if (!isOffline && !pendingRestore && !restoredNotice) {
    return null;
  }

  return (
    <div className="shrink-0 z-40">
      {isOffline && (
        <div className="bg-amber-600 dark:bg-amber-700 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-amber-700 dark:border-amber-600">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span className="font-semibold">Connection lost — work cached locally.</span>
            <span className="hidden sm:inline text-amber-100">
              Auto-reconnect &amp; resume countdown:
            </span>
            <span className="font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-black/25 text-white">
              {formatCountdown(secondsLeft)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void probeServer()}
              disabled={reconnecting}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white font-medium transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
              <span>{reconnecting ? 'Reconnecting...' : 'Retry Now'}</span>
            </button>
          </div>
        </div>
      )}

      {!isOffline && pendingRestore && (
        <div className="bg-teal-700 dark:bg-teal-900/90 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-teal-800 dark:border-teal-700">
          <div className="flex items-center gap-2.5 min-w-0">
            <RotateCcw className="w-4 h-4 shrink-0 text-teal-200" />
            <span className="font-medium truncate">
              Connection restored. Cached session from{' '}
              <span className="font-mono tabular-nums">
                {new Date(pendingRestore.savedAt).toLocaleTimeString()}
              </span>{' '}
              is ready to resume where you left off.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRestoreClick}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white text-teal-900 font-semibold hover:bg-teal-50 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore &amp; Resume</span>
            </button>
            <button
              type="button"
              onClick={handleDismissRestore}
              className="p-1 rounded hover:bg-white/15 text-teal-100"
              aria-label="Dismiss restore prompt"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isOffline && !pendingRestore && restoredNotice && (
        <div className="bg-emerald-700 text-white px-4 py-1.5 flex items-center justify-center gap-2 text-xs">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Workspace restored right where you left off.</span>
        </div>
      )}
    </div>
  );
};
