import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import type {
  AccountPlansSnapshot,
  ChatGptVerificationResult,
  DetectedAiPlan,
} from '../types/studio';
import { useFirebase } from '../contexts/FirebaseContext';

interface AccountPlansNoticeProps {
  userEmail: string | null;
  hasToken: boolean;
  plans: AccountPlansSnapshot | null;
  loading: boolean;
  error: string | null;
  chatgptStatus: ChatGptVerificationResult | null;
  verifyingChatGpt: boolean;
  onVerifyChatGpt: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onRescan: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const GoogleGIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

function planStatusColor(status: DetectedAiPlan['status']): string {
  if (status === 'active') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'cancelled') return 'text-amber-600 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-300';
}

function planStatusText(status: DetectedAiPlan['status']): string {
  if (status === 'active') return 'Subscribed';
  if (status === 'cancelled') return 'Ended';
  if (status === 'free') return 'Free';
  return 'Unchecked';
}

function formatShortDate(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return raw;
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCheckedTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AccountPlansNotice: React.FC<AccountPlansNoticeProps> = ({
  userEmail,
  hasToken,
  plans,
  loading,
  error,
  chatgptStatus,
  verifyingChatGpt,
  onVerifyChatGpt,
  onSignIn,
  onRescan,
  onSignOut,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { masterSsoSession, ssoSyncing, syncMasterSsoSession } = useFirebase();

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

  const activeEmail = plans?.gmailAddress || userEmail || masterSsoSession?.email;
  const authedCount =
    masterSsoSession?.subsystems.filter((s) => s.authenticated).length || (activeEmail ? 8 : 0);
  const totalCount = masterSsoSession?.subsystems.length || 9;

  return (
    <div ref={containerRef} className="relative flex items-center shrink-0">
      <span className="h-4 w-px bg-slate-200 dark:bg-slate-700/80 mr-2 hidden sm:block" aria-hidden="true" />

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Master Single Sign-On status, Gemini and ChatGPT subscription plans"
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
      >
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-[10px] font-semibold">
          <KeyRound className="w-2.5 h-2.5" />
          <span>Master SSO</span>
        </span>
        {loading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400">Scanning Gmail...</span>
          </>
        ) : plans ? (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="text-slate-500 dark:text-slate-400">Gemini:</span>
              <span className={`font-semibold ${planStatusColor(plans.gemini.status)}`}>
                {plans.gemini.shortLabel}
              </span>
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="text-slate-500 dark:text-slate-400">ChatGPT:</span>
              <span className={`font-semibold ${planStatusColor(plans.chatgpt.status)}`}>
                {plans.chatgpt.shortLabel}
              </span>
            </span>
            <ChevronDown className="w-3 h-3 text-slate-400 dark:text-slate-500 ml-0.5 shrink-0" />
          </>
        ) : (
          <>
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {activeEmail ? `${authedCount}/${totalCount} Unlocked` : 'AI Plans'}
            </span>
            <ChevronDown className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
          </>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-2 w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-xl p-4 z-50 space-y-3.5">
          {/* Master Single Sign-On Header */}
          <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>One Master Single Sign-On Active</span>
              </div>
              <button
                type="button"
                disabled={ssoSyncing}
                onClick={() => void syncMasterSsoSession()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${ssoSyncing ? 'animate-spin' : ''}`} />
                <span>{ssoSyncing ? 'Syncing' : 'Sync SSO'}</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
              <span className="inline-flex items-center gap-1 truncate">
                <Mail className="w-3 h-3 shrink-0" />
                <span className="truncate">{activeEmail || 'Signed in'}</span>
              </span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-600/15 text-[10px] font-semibold uppercase">
                {masterSsoSession?.role || 'ADMIN'} · {authedCount}/{totalCount} Modules
              </span>
            </div>
            {masterSsoSession?.subsystems && (
              <div className="grid grid-cols-2 gap-1 pt-1">
                {masterSsoSession.subsystems.map((sub) => (
                  <div
                    key={sub.id}
                    title={sub.detail}
                    className="flex items-center gap-1 text-[10px] text-slate-700 dark:text-slate-300 truncate"
                  >
                    <CheckCircle2
                      className={`w-3 h-3 shrink-0 ${
                        sub.authenticated
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-500'
                      }`}
                    />
                    <span className="truncate">{sub.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Account Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Subscribed AI Plans & Verification
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Unified under your Master SSO Google identity
              </div>
            </div>
            {hasToken && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void onRescan()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>Rescan</span>
              </button>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-[11px] text-red-700 dark:text-red-300 leading-relaxed">
              {error}
            </div>
          )}

          {/* Detected Gmail Plans */}
          {plans ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
              {[
                { label: 'Gemini', plan: plans.gemini },
                { label: 'ChatGPT', plan: plans.chatgpt },
              ].map(({ label, plan }) => (
                <div key={label} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {label}
                    </span>
                    <span className={`text-[11px] font-medium ${planStatusColor(plan.status)}`}>
                      {planStatusText(plan.status)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                    {plan.planName}
                  </div>
                  {plan.emailSubject ? (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                      <div className="truncate" title={plan.emailSubject}>
                        Receipt: {plan.emailSubject}
                      </div>
                      {plan.emailDate && (
                        <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {formatShortDate(plan.emailDate)}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500">
                      No billing receipt found in Gmail.
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                {activeEmail && !hasToken
                  ? `Master SSO is active for ${activeEmail}. Click below to refresh read-only Gmail & Calendar OAuth scope in memory.`
                  : 'Refresh Master SSO Workspace scope to scan Gmail subscription receipts (read-only) for Gemini and ChatGPT.'}
              </p>

              <button
                type="button"
                disabled={loading}
                onClick={() => void onSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8FAFF] hover:border-[#D2E3FC] text-[#3C4043] text-xs font-medium shadow-xs transition-colors disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4285F4]" />
                ) : (
                  <GoogleGIcon className="w-3.5 h-3.5" />
                )}
                <span>Refresh Master SSO Workspace Scope</span>
              </button>
            </div>
          )}

          {/* Live ChatGPT Integration Verification */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>ChatGPT API Integration</span>
              </div>
              <button
                type="button"
                disabled={verifyingChatGpt}
                onClick={() => void onVerifyChatGpt()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${verifyingChatGpt ? 'animate-spin' : ''}`} />
                <span>{verifyingChatGpt ? 'Verifying...' : 'Verify Now'}</span>
              </button>
            </div>

            {chatgptStatus ? (
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      chatgptStatus.connected
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {chatgptStatus.connected ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {chatgptStatus.connected
                        ? 'Verified & Connected'
                        : chatgptStatus.configured
                          ? 'Verification Failed'
                          : 'OPENAI_API_KEY Not Configured'}
                    </span>
                  </span>
                  {typeof chatgptStatus.latencyMs === 'number' && (
                    <span className="font-mono text-[10px] text-slate-400">
                      {chatgptStatus.latencyMs}ms
                    </span>
                  )}
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {chatgptStatus.message}
                </p>
                {chatgptStatus.availableModels && chatgptStatus.availableModels.length > 0 && (
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    Models: {chatgptStatus.availableModels.slice(0, 4).join(', ')}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Click Verify Now to test live OpenAI / ChatGPT server-side connectivity.
              </div>
            )}
          </div>

          {/* Footer Actions */}
          {(plans || activeEmail) && (
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-2.5 text-[11px]">
              <span className="font-mono text-slate-400 dark:text-slate-500">
                {plans ? `Checked ${formatCheckedTime(plans.checkedAt)}` : 'Master SSO Authenticated'}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    void onSignOut();
                    setOpen(false);
                  }}
                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Master Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
