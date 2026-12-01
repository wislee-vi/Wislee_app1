import React, { useMemo, useState } from 'react';
import { Check, Clock, ShieldCheck, UserCheck, UserX, X } from 'lucide-react';
import type { UserAccessRecord, UserApprovalStatus } from '../types/studio';

interface AdminApprovalsModalProps {
  open: boolean;
  adminEmail: string;
  requests: UserAccessRecord[];
  onClose: () => void;
  onUpdateStatus: (
    uid: string,
    status: UserApprovalStatus,
    role?: 'admin' | 'user'
  ) => Promise<void>;
}

type FilterTab = 'pending' | 'approved' | 'rejected' | 'all';

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminApprovalsModal: React.FC<AdminApprovalsModalProps> = ({
  open,
  adminEmail,
  requests,
  onClose,
  onUpdateStatus,
}) => {
  const [filter, setFilter] = useState<FilterTab>('pending');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
      else rejected += 1;
    }
    return { pending, approved, rejected, all: requests.length };
  }, [requests]);

  const filtered = useMemo(() => {
    if (filter === 'all') return requests;
    return requests.filter((r) => r.status === filter);
  }, [requests, filter]);

  if (!open) return null;

  const handleAction = async (rec: UserAccessRecord, nextStatus: UserApprovalStatus) => {
    setBusyUid(rec.uid);
    setError(null);
    try {
      await onUpdateStatus(rec.uid, nextStatus, rec.role === 'admin' ? 'admin' : 'user');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user access status.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-approvals-title"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-approvals-title"
                className="text-sm font-semibold text-slate-900 dark:text-white truncate"
              >
                User Access Approvals
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                New users require approval from <span className="font-mono">{adminEmail}</span> before entering Bob the Genie.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close approvals modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {(
            [
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'approved', label: `Approved (${counts.approved})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
              { id: 'all', label: `All (${counts.all})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-5 mt-3 p-2.5 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Request List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {filtered.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Clock className="w-6 h-6 mx-auto text-slate-400" />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {filter === 'pending'
                  ? 'No pending access requests right now.'
                  : `No ${filter} users found.`}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                When a new Google user signs in, their approval request appears here in real time.
              </p>
            </div>
          ) : (
            filtered.map((rec) => {
              const isSelfAdmin = rec.email.toLowerCase() === adminEmail.toLowerCase();
              const isBusy = busyUid === rec.uid;
              return (
                <div
                  key={rec.uid}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {rec.displayName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {rec.email}
                      </span>
                      <span
                        className={`text-[10px] font-mono uppercase tracking-wide font-semibold ${
                          rec.status === 'approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rec.status === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isSelfAdmin ? 'Admin' : rec.status}
                      </span>
                    </div>
                    {rec.note && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        &ldquo;{rec.note}&rdquo;
                      </p>
                    )}
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                      Updated {formatShortDate(rec.updatedAt)}
                      {rec.reviewedBy ? ` · Reviewed by ${rec.reviewedBy}` : ''}
                    </div>
                  </div>

                  {!isSelfAdmin && (
                    <div className="flex items-center gap-2 shrink-0">
                      {rec.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(rec, 'approved')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                      )}
                      {rec.status === 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(rec, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 text-xs font-medium transition-colors"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      )}
                      {rec.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(rec, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      )}
                      {rec.status === 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAction(rec, 'pending')}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-xs"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Move to Pending</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
