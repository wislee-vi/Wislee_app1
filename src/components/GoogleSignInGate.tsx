import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { UserAccessRecord } from '../types/studio';

interface GoogleSignInGateProps {
  loadingAuth: boolean;
  signingIn: boolean;
  authError: string | null;
  userEmail: string | null;
  userDisplayName?: string | null;
  accessRecord: UserAccessRecord | null;
  checkingAccess: boolean;
  adminEmail: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveNote?: (note: string) => Promise<void>;
}

const GoogleGIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.65z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.1-6.7-4.93H1.3v3.09A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.3 14.32A7.22 7.22 0 0 1 4.92 12c0-.81.14-1.59.38-2.32V6.59H1.3A12 12 0 0 0 0 12c0 1.94.46 3.77 1.3 5.41l4-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.3 6.59l4 3.09c.94-2.83 3.58-4.93 6.7-4.93z"
    />
  </svg>
);

export const GoogleSignInGate: React.FC<GoogleSignInGateProps> = ({
  loadingAuth,
  signingIn,
  authError,
  userEmail,
  userDisplayName,
  accessRecord,
  checkingAccess,
  adminEmail,
  onSignIn,
  onSignOut,
  onSaveNote,
}) => {
  const [note, setNote] = useState(accessRecord?.note || '');
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveNote || !note.trim()) return;
    setSavingNote(true);
    setNoteSaved(false);
    setNoteError(null);
    try {
      await onSaveNote(note.trim());
      setNoteSaved(true);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Unable to send note to admin.');
    } finally {
      setSavingNote(false);
    }
  };

  // State 1: Signed in, checking approval record
  if (userEmail && checkingAccess && !accessRecord) {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 px-4 py-8 safe-top safe-bottom">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 shadow-lg text-center space-y-4">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400 mx-auto" />
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-slate-900 dark:text-white">
              Verifying Workspace Access
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {userEmail}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // State 2: Signed in, Pending Admin Approval
  if (userEmail && accessRecord?.status === 'pending') {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 px-4 py-8 safe-top safe-bottom">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 sm:p-8 shadow-lg space-y-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
              <Clock className="w-4 h-4" />
              <span>Pending Admin Approval</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Approval Required to Enter
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Your Google account (<span className="font-mono text-slate-800 dark:text-slate-200">{userEmail}</span>) has requested access to{' '}
              <strong>Bob the Genie</strong>. Once approved by{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">{adminEmail}</span>, this screen will unlock automatically in real time.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-amber-600 dark:text-amber-400" />
            <span>Listening for live admin approval for {userDisplayName || userEmail}...</span>
          </div>

          {onSaveNote && (
            <form onSubmit={(e) => void handleSubmitNote(e)} className="space-y-2.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Optional Note for Admin
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setNoteSaved(false);
                }}
                placeholder="Tell the admin who you are or why you need access..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 resize-none"
              />
              {noteError && (
                <div className="text-[11px] text-red-600 dark:text-red-400">{noteError}</div>
              )}
              {noteSaved && (
                <div className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Note sent to admin queue.</span>
                </div>
              )}
              <button
                type="submit"
                disabled={savingNote || !note.trim()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{savingNote ? 'Sending...' : 'Send Note to Admin'}</span>
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Bob the Genie
            </span>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out / Switch account</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // State 3: Signed in, Rejected / Revoked
  if (userEmail && accessRecord?.status === 'rejected') {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 px-4 py-8 safe-top safe-bottom">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 sm:p-8 shadow-lg space-y-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-red-600 dark:text-red-400 text-xs font-semibold">
              <ShieldAlert className="w-4 h-4" />
              <span>Access Not Approved</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Workspace Access Denied
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Access for <span className="font-mono text-slate-800 dark:text-slate-200">{userEmail}</span> is currently not approved. Contact{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">{adminEmail}</span> if you believe this is a mistake.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out and try another Google account</span>
          </button>
        </div>
      </div>
    );
  }

  // State 4: Signed Out -> Bob the Genie One Master Single Sign-On (SSO) Gate
  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 px-4 py-8 safe-top safe-bottom">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 sm:p-8 shadow-lg space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-blue-600 dark:text-blue-400">
              <Sparkles className="w-5 h-5" />
              <span className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                Bob the Genie
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>One Master SSO</span>
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Master Single Sign-On
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Sign in once to authenticate every workspace module, internal tool, and all Child Apps inside Bob the Genie simultaneously.
          </p>
        </div>

        {/* Unified Subsystem Grid unlocked by 1 Master Sign-In */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 p-3.5 space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Unlocked with 1 Master Sign-In
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-xs text-slate-700 dark:text-slate-300">
            {[
              'Genie Hub & Multimodal Chat',
              'All Child Apps & Live Previews',
              'The Heart & GitHub Repo Sync',
              'Tester (Unified 3-Tester Suite)',
              'DhanHQ v2 Trading Desk',
              'Genie DNS & DuckDNS Bridge',
              'Audit, Cache & Checkpoints',
              'Gmail, Calendar & Tasks OAuth',
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate text-[11px] font-medium">{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Master Admin & Access Governance
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              <span className="font-mono text-slate-800 dark:text-slate-200">{adminEmail}</span> is the Master Admin. Your single sign-in session bridges across all internal tabs and child apps without secondary login prompts.
            </p>
          </div>
        </div>

        {authError && (
          <div
            role="alert"
            className="p-3 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            {authError}
          </div>
        )}

        <button
          type="button"
          disabled={loadingAuth || signingIn}
          onClick={() => void onSignIn()}
          className="w-full min-h-[46px] flex items-center justify-center gap-3 px-4 py-3 rounded-md border border-[#DADCE0] bg-white hover:bg-[#F8FAFF] hover:border-[#D2E3FC] text-[#3C4043] disabled:opacity-60 text-sm font-semibold shadow-xs transition-colors cursor-pointer"
        >
          {loadingAuth || signingIn ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#4285F4] shrink-0" />
          ) : (
            <GoogleGIcon className="w-4 h-4 shrink-0" />
          )}
          <span>
            {loadingAuth
              ? 'Verifying Master SSO Session...'
              : signingIn
                ? 'Authenticating Master SSO...'
                : 'Master Sign-In with Google'}
          </span>
        </button>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Single Sign-On · PC · iPhone · Android</span>
          <span className="font-mono">wizzgames-server</span>
        </div>
      </div>
    </div>
  );
};
