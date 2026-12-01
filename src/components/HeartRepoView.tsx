import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Github,
  Loader2,
  Lock,
  Globe,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ChildExportApprovalRequest,
  ChildSubbranchStatus,
  HeartRepoConfigPublic,
} from '../types/studio';

interface HeartRepoViewProps {
  getIdToken: () => Promise<string | null>;
  onPendingCountChange?: (count: number) => void;
}

export const HeartRepoView: React.FC<HeartRepoViewProps> = ({
  getIdToken,
  onPendingCountChange,
}) => {
  const [config, setConfig] = useState<HeartRepoConfigPublic | null>(null);
  const [subbranches, setSubbranches] = useState<ChildSubbranchStatus[]>([]);
  const [exportRequests, setExportRequests] = useState<ChildExportApprovalRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Form fields
  const [owner, setOwner] = useState('wislee-vi');
  const [repo, setRepo] = useState('Wislee_apps');
  const [mainBranch, setMainBranch] = useState('main');
  const [childBranchPrefix, setChildBranchPrefix] = useState('apps/');
  const [isPrivate, setIsPrivate] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const authHeaders = useCallback(
    async (extra?: Record<string, string>) => {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in with your verified Admin account to manage The Heart repo.');
      return {
        Authorization: `Bearer ${token}`,
        ...(extra || {}),
      };
    },
    [getIdToken]
  );

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/heart/repo/status', { headers });
      const data = (await res.json()) as {
        config?: HeartRepoConfigPublic;
        subbranches?: ChildSubbranchStatus[];
        exportRequests?: ChildExportApprovalRequest[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to load Heart repository status');
      if (data.config) {
        setConfig(data.config);
        setOwner(data.config.owner || '');
        setRepo(data.config.repo || '');
        setMainBranch(data.config.mainBranch || 'main');
        setChildBranchPrefix(data.config.childBranchPrefix || 'apps/');
      }
      if (Array.isArray(data.subbranches)) setSubbranches(data.subbranches);
      if (Array.isArray(data.exportRequests)) {
        setExportRequests(data.exportRequests);
        onPendingCountChange?.(
          data.exportRequests.filter((r) => r.status === 'pending').length
        );
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch Heart repository status.',
      });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onPendingCountChange]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save-config');
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/heart/repo/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          owner: owner.trim(),
          repo: repo.trim(),
          mainBranch: mainBranch.trim() || 'main',
          childBranchPrefix: childBranchPrefix.trim() || 'apps/',
        }),
      });
      const data = (await res.json()) as {
        config?: HeartRepoConfigPublic;
        subbranches?: ChildSubbranchStatus[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to save Heart repo configuration');
      if (data.config) setConfig(data.config);
      if (Array.isArray(data.subbranches)) setSubbranches(data.subbranches);
      setFeedback({ type: 'ok', text: 'Heart GitHub repository configuration saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyRepo = async () => {
    setBusyAction('verify');
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/heart/repo/verify', { method: 'POST', headers });
      const data = (await res.json()) as {
        ok?: boolean;
        config?: HeartRepoConfigPublic;
        subbranches?: ChildSubbranchStatus[];
        message?: string;
        error?: string;
      };
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || data.message || 'GitHub repository verification failed.');
      }
      if (data.config) setConfig(data.config);
      if (Array.isArray(data.subbranches)) setSubbranches(data.subbranches);
      setFeedback({
        type: 'ok',
        text: data.message || 'Verified Heart GitHub repository (main) and remote branches.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishNewRepo = async () => {
    setBusyAction('publish-new');
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/heart/repo/publish', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          owner: owner.trim() || undefined,
          repo: repo.trim() || 'bob-de-genie',
          mainBranch: mainBranch.trim() || 'main',
          childBranchPrefix: childBranchPrefix.trim() || 'apps/',
          isPrivate,
          syncSubbranches: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        repoUrl?: string;
        owner?: string;
        repo?: string;
        config?: HeartRepoConfigPublic;
        subbranches?: ChildSubbranchStatus[];
        message?: string;
        error?: string;
      };
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || data.message || 'Failed to create & push GitHub repository.');
      }
      if (data.config) {
        setConfig(data.config);
        setOwner(data.config.owner || data.owner || '');
        setRepo(data.config.repo || data.repo || 'bob-de-genie');
      }
      if (Array.isArray(data.subbranches)) {
        setSubbranches(data.subbranches);
      }
      setFeedback({
        type: 'ok',
        text:
          data.message ||
          `Saved Bob the Genie tool to GitHub: ${data.repoUrl || `https://github.com/${data.owner}/${data.repo}`}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to publish to GitHub.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyRepoLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback
    }
  };

  const triggerAuthenticatedDownload = async (url: string, fallbackFilename: string, actionKey: string) => {
    setBusyAction(actionKey);
    setFeedback(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(url, { headers });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Download failed (${res.status})`);
      }
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || fallbackFilename;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setFeedback({ type: 'ok', text: `Downloaded ${filename}` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Download failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncSubbranch = async (projectId: string) => {
    setBusyAction(`sync-${projectId}`);
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/heart/repo/subbranches/${encodeURIComponent(projectId)}/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ pushToGithub: Boolean(config?.owner && config?.repo && config?.hasToken) }),
      });
      const data = (await res.json()) as {
        message?: string;
        subbranches?: ChildSubbranchStatus[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Subbranch sync failed');
      if (Array.isArray(data.subbranches)) setSubbranches(data.subbranches);
      setFeedback({ type: 'ok', text: data.message || 'Subbranch synced.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Subbranch sync failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAll = async () => {
    setBusyAction('sync-all');
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/heart/repo/subbranches/sync-all', {
        method: 'POST',
        headers,
        body: JSON.stringify({ pushToGithub: Boolean(config?.owner && config?.repo && config?.hasToken) }),
      });
      const data = (await res.json()) as {
        syncedCount?: number;
        subbranches?: ChildSubbranchStatus[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to sync all subbranches');
      if (Array.isArray(data.subbranches)) setSubbranches(data.subbranches);
      setFeedback({
        type: 'ok',
        text: `Synced ${data.syncedCount ?? subbranches.length} child app subbranches.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync all failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportDecision = async (
    requestId: string,
    decision: 'approved' | 'rejected' | 'revoked'
  ) => {
    setBusyAction(`decision-${requestId}`);
    setFeedback(null);
    try {
      const headers = await authHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/heart/exports/${encodeURIComponent(requestId)}/decision`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ decision }),
      });
      const data = (await res.json()) as {
        requests?: ChildExportApprovalRequest[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Decision update failed');
      if (Array.isArray(data.requests)) {
        setExportRequests(data.requests);
        onPendingCountChange?.(data.requests.filter((r) => r.status === 'pending').length);
      }
      setFeedback({ type: 'ok', text: `Export request marked as ${decision}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update export approval.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
        Loading The Heart GitHub Repository &amp; Export Approvals...
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-6">
        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              feedback.type === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="p-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. Heart (main) GitHub Repo & Download Controls */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-rose-600 dark:text-rose-400 text-xs font-semibold uppercase tracking-wider">
                <Github className="w-4 h-4" />
                <span>The Heart (`main`) GitHub Repository</span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Download The Heart Source &amp; Maintain Child App Subbranches
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
                Bob the Genie lives on <code className="font-mono">main</code> while every child app is maintained on its own subbranch (<code className="font-mono">{childBranchPrefix}&lt;app-id&gt;</code>) and can be individually exported to deploy elsewhere under Admin approval.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={busyAction !== null || !config?.owner || !config?.repo}
                onClick={() =>
                  void triggerAuthenticatedDownload(
                    '/api/heart/repo/download-github',
                    `${config?.repo || 'bob-de-genie'}-${config?.mainBranch || 'main'}.tar.gz`,
                    'dl-github'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {busyAction === 'dl-github' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download Heart from GitHub (main)</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void triggerAuthenticatedDownload(
                    '/api/heart/repo/download-local',
                    'bob-de-genie-heart-main.tar.gz',
                    'dl-local'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold disabled:opacity-50"
              >
                {busyAction === 'dl-local' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download Live Local Heart (main)</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                GitHub Owner / Org
              </label>
              <input
                type="text"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="e.g. wislee-dev"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Repository Name
              </label>
              <input
                type="text"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="bob-de-genie"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Heart Main Branch
              </label>
              <input
                type="text"
                value={mainBranch}
                onChange={(e) => setMainBranch(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Child Subbranch Prefix
              </label>
              <input
                type="text"
                value={childBranchPrefix}
                onChange={(e) => setChildBranchPrefix(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Server Secret (<code className="font-mono">GITHUB_TOKEN</code>)
              </label>
              <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
                <span className={config?.hasToken ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {config?.hasToken ? 'Configured in Server' : 'Set in Settings → Secrets'}
                </span>
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => setIsPrivate((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-sans text-xs"
                  title="Repository visibility when creating a new GitHub repo"
                >
                  {isPrivate ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span>Private Repo</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Public Repo</span>
                    </>
                  )}
                </button>
                {config?.remoteHtmlUrl ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300">
                    <span>
                      Shareable GitHub Repo: <strong>{config.remoteHtmlUrl}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyRepoLink(config.remoteHtmlUrl!)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600/15 hover:bg-emerald-600/25 text-[10px] font-sans font-semibold"
                    >
                      {copiedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                    <a
                      href={config.remoteHtmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline text-[10px] font-sans font-semibold"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open</span>
                    </a>
                  </div>
                ) : (
                  <span>
                    Add <code className="font-mono">GITHUB_TOKEN</code> (with <code className="font-mono">repo</code> scope) in AI Studio{' '}
                    <strong>Settings → Secrets</strong>, then click <strong>Create &amp; Push New GitHub Repo</strong>.
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePublishNewRepo()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {busyAction === 'publish-new' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UploadCloud className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {busyAction === 'publish-new'
                      ? 'Creating & Pushing Tool...'
                      : 'Create & Push New GitHub Repo'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || !owner.trim() || !repo.trim()}
                  onClick={() => void handleVerifyRepo()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{busyAction === 'verify' ? 'Verifying...' : 'Verify GitHub Repo'}</span>
                </button>
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {busyAction === 'save-config' ? 'Saving...' : 'Save Repo Config'}
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* 2. Child App Subbranches (apps/*) */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Maintained Child App Subbranches ({subbranches.length})
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void loadStatus()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null || subbranches.length === 0}
                onClick={() => void handleSyncAll()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{busyAction === 'sync-all' ? 'Syncing All...' : 'Sync All Subbranches'}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Child App</th>
                  <th className="px-4 py-2.5">Subbranch</th>
                  <th className="px-4 py-2.5">Version &amp; Progress</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {subbranches.map((sb) => (
                  <tr key={sb.projectId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {sb.projectName}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                      {sb.subbranchName}
                      {sb.latestLocalSha ? ` · ${sb.latestLocalSha.slice(0, 7)}` : ''}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {sb.latestVersion} · {sb.progressPercent}%
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px]">
                      <span className={sb.localBranchExists ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                        {sb.localBranchExists ? 'Local Ready' : 'Not Branched'}
                      </span>
                      {' · '}
                      <span className={sb.remoteBranchExists ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}>
                        {sb.remoteBranchExists ? 'GitHub Synced' : 'Local Only'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleSyncSubbranch(sb.projectId)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium disabled:opacity-50"
                        >
                          {busyAction === `sync-${sb.projectId}` ? 'Syncing...' : 'Sync Branch'}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            void triggerAuthenticatedDownload(
                              `/api/heart/exports/download/${encodeURIComponent(sb.projectId)}`,
                              `${sb.projectId}-deploy-bundle.tar.gz`,
                              `export-${sb.projectId}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-blue-600 text-white font-medium hover:opacity-90 disabled:opacity-50"
                        >
                          <Download className="w-3 h-3" />
                          <span>Export Bundle</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 3. Admin Export Approval Queue */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Individual Child App Export Approvals ({exportRequests.length})
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Admin approval required before external deploy export
            </span>
          </div>

          {exportRequests.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No individual child app export requests yet. Non-admin users can request export approval from Child Apps; you can approve, reject, or revoke access here.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {exportRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {req.projectName}
                      </span>
                      <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                        {req.subbranchName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Target: {req.targetPlatform}
                      </span>
                      <span
                        className={`text-[11px] font-mono font-bold uppercase ${
                          req.status === 'approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : req.status === 'pending'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      Requested by <span className="font-mono">{req.requesterEmail}</span>
                      {req.note ? ` — "${req.note}"` : ''}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-400">
                      {new Date(req.createdAt).toLocaleString()} · Downloads: {req.downloadCount}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {req.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleExportDecision(req.id, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    )}
                    {req.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleExportDecision(req.id, 'rejected')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    )}
                    {req.status === 'approved' && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleExportDecision(req.id, 'revoked')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-semibold disabled:opacity-50"
                      >
                        <span>Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
