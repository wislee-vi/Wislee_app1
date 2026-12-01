import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  RotateCcw,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import type {
  GitStatusInfo,
  GithubVerifyResult,
  ProjectSummary,
} from '../types/studio';

interface VersionsViewProps {
  project: ProjectSummary;
  onProjectUpdated: (project: ProjectSummary) => void;
  onWorkspaceChanged: () => Promise<void>;
}

export const VersionsView: React.FC<VersionsViewProps> = ({
  project,
  onProjectUpdated,
  onWorkspaceChanged,
}) => {
  const [gitStatus, setGitStatus] = useState<GitStatusInfo | null>(null);
  const [loadingGit, setLoadingGit] = useState(true);
  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string>('');
  const [commitMessage, setCommitMessage] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // GitHub config state
  const [ghOwner, setGhOwner] = useState(project.github.owner);
  const [ghRepo, setGhRepo] = useState(project.github.repo);
  const [ghBranch, setGhBranch] = useState(project.github.branch || 'main');
  const [ghToken, setGhToken] = useState('');
  const [verifyResult, setVerifyResult] = useState<GithubVerifyResult | null>(null);

  useEffect(() => {
    setGhOwner(project.github.owner);
    setGhRepo(project.github.repo);
    setGhBranch(project.github.branch || 'main');
    setGhToken('');
    setVerifyResult(null);
  }, [project.id, project.github.owner, project.github.repo, project.github.branch]);

  const loadGit = async () => {
    setLoadingGit(true);
    try {
      const [statusRes, diffRes] = await Promise.all([
        fetch(`/api/projects/${project.id}/git/status`),
        fetch(`/api/projects/${project.id}/git/diff`),
      ]);
      if (statusRes.ok) {
        const data = (await statusRes.json()) as GitStatusInfo;
        setGitStatus(data);
      }
      if (diffRes.ok) {
        const d = (await diffRes.json()) as { diff: string };
        setDiffText(d.diff);
        setSelectedSha(null);
      }
    } finally {
      setLoadingGit(false);
    }
  };

  useEffect(() => {
    void loadGit();
  }, [project.id]);

  const inspectCommitDiff = async (sha: string | null) => {
    setSelectedSha(sha);
    const url = sha
      ? `/api/projects/${project.id}/git/diff?sha=${encodeURIComponent(sha)}`
      : `/api/projects/${project.id}/git/diff`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as { diff: string };
      setDiffText(data.diff);
    }
  };

  const handleCommit = async (autoGenerate = false) => {
    setBusyAction(autoGenerate ? 'auto-commit' : 'commit');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/git/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: commitMessage, autoGenerate }),
      });
      const data = (await res.json()) as {
        committed?: boolean;
        shortSha?: string;
        message?: string;
        status?: GitStatusInfo;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Commit failed');
      if (data.status) setGitStatus(data.status);
      setCommitMessage('');
      setFeedback({
        type: 'ok',
        text: data.committed
          ? `Committed ${data.shortSha}: ${data.message}`
          : 'Working tree is already clean.',
      });
      await inspectCommitDiff(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Commit failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchBranch = async (branch: string, create = false) => {
    if (!branch.trim()) return;
    setBusyAction('branch');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/git/branch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch: branch.trim(), create }),
      });
      const data = (await res.json()) as GitStatusInfo & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Branch switch failed');
      setGitStatus(data);
      setNewBranchName('');
      await onWorkspaceChanged();
      setFeedback({ type: 'ok', text: `Switched to branch ${data.branch}` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Branch error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRollback = async (sha: string) => {
    setBusyAction(`rollback-${sha}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/git/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha }),
      });
      const data = (await res.json()) as GitStatusInfo & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Rollback failed');
      setGitStatus(data);
      await onWorkspaceChanged();
      await inspectCommitDiff(null);
      setFeedback({ type: 'ok', text: `Restored workspace files from commit ${sha.slice(0, 7)}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Rollback failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveGithubConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('gh-save');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/github/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: ghOwner,
          repo: ghRepo,
          branch: ghBranch,
          token: ghToken || undefined,
        }),
      });
      const data = (await res.json()) as { project?: ProjectSummary; error?: string };
      if (!res.ok || !data.project) throw new Error(data.error || 'Failed to save GitHub settings');
      onProjectUpdated(data.project);
      setGhToken('');
      setFeedback({ type: 'ok', text: 'Saved GitHub repository settings.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyGithub = async () => {
    setBusyAction('gh-verify');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/github/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: ghOwner,
          repo: ghRepo,
          token: ghToken || undefined,
        }),
      });
      const data = (await res.json()) as GithubVerifyResult;
      setVerifyResult(data);
      if (!data.ok) {
        setFeedback({ type: 'err', text: data.error || 'Repository verification failed' });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed' });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePushGithub = async () => {
    setBusyAction('gh-push');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/github/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch: ghBranch || gitStatus?.branch || 'main' }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        output?: string;
        project?: ProjectSummary;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'GitHub push failed');
      if (data.project) onProjectUpdated(data.project);
      await loadGit();
      setFeedback({ type: 'ok', text: data.output || 'Pushed commits to GitHub.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Push failed' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Git Versions & GitHub Sync
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Commit local workspace snapshots, switch branches, inspect diffs, and push releases to GitHub.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadGit()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingGit ? 'animate-spin' : ''}`} />
            <span>Refresh Git State</span>
          </button>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-6">
          {/* Left Column: Commit + Branch + GitHub Remote */}
          <div className="space-y-6">
            {/* Local Git Commit & Branch Card */}
            <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workspace Snapshot
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {gitStatus?.branch || 'main'} · {gitStatus?.changes.length || 0} pending
                </span>
              </div>

              {gitStatus && gitStatus.changes.length > 0 ? (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {gitStatus.changes.map((c) => (
                    <div key={c.path} className="px-3 py-1.5 flex items-center justify-between text-xs font-mono">
                      <span className="text-slate-700 dark:text-slate-300 truncate">{c.path}</span>
                      <span className="text-amber-600 dark:text-amber-400 shrink-0 ml-2">{c.status}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  Working tree is clean. Edit files in Builder to stage new changes.
                </div>
              )}

              <div className="space-y-2.5">
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  placeholder="Describe this version snapshot..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleCommit(false)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
                  >
                    <GitCommitHorizontal className="w-3.5 h-3.5" />
                    <span>Commit Version</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleCommit(true)}
                    title="Auto-generate commit message with Gemini 3.1 Flash Lite"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                    <span>AI Message</span>
                  </button>
                </div>
              </div>

              {/* Branch Controls */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5" />
                    Switch or Create Branch
                  </span>
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label="Active Git branch"
                    value={gitStatus?.branch || 'main'}
                    onChange={(e) => void handleSwitchBranch(e.target.value, false)}
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                  >
                    {(gitStatus?.branches || ['main']).map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder="feature/v2"
                    className="w-32 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={!newBranchName.trim() || busyAction !== null}
                    onClick={() => void handleSwitchBranch(newBranchName, true)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    Create
                  </button>
                </div>
              </div>
            </section>

            {/* GitHub Repository Sync Card */}
            <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  GitHub Repository Target
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {project.github.lastSyncedAt
                    ? `Last pushed ${new Date(project.github.lastSyncedAt).toLocaleString()} · ${project.github.lastRemoteSha?.slice(0, 7) || ''}`
                    : 'Connect a GitHub repository to push versioned snapshots.'}
                </p>
              </div>

              <form onSubmit={(e) => void handleSaveGithubConfig(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Owner / Org</label>
                    <input
                      type="text"
                      value={ghOwner}
                      onChange={(e) => setGhOwner(e.target.value)}
                      placeholder="veteran-wislee"
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Repository</label>
                    <input
                      type="text"
                      value={ghRepo}
                      onChange={(e) => setGhRepo(e.target.value)}
                      placeholder={project.id}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Target Branch</label>
                    <input
                      type="text"
                      value={ghBranch}
                      onChange={(e) => setGhBranch(e.target.value)}
                      placeholder="main"
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                      GitHub PAT {project.github.hasToken ? '(Saved)' : '(Optional for push)'}
                    </label>
                    <input
                      type="password"
                      value={ghToken}
                      onChange={(e) => setGhToken(e.target.value)}
                      placeholder={project.github.hasToken ? '••••••••••••' : 'ghp_...'}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Save Config
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || !ghOwner || !ghRepo}
                    onClick={() => void handleVerifyGithub()}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    Verify Repo
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || !project.github.owner || !project.github.repo}
                    onClick={() => void handlePushGithub()}
                    className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white disabled:opacity-40 whitespace-nowrap"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>{busyAction === 'gh-push' ? 'Pushing...' : 'Push to GitHub'}</span>
                  </button>
                </div>
              </form>

              {verifyResult && verifyResult.ok && (
                <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Verified {verifyResult.fullName} · {verifyResult.private ? 'Private' : 'Public'} · Branch{' '}
                      {verifyResult.defaultBranch}
                    </span>
                  </div>
                  {verifyResult.htmlUrl && (
                    <a
                      href={verifyResult.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 dark:text-blue-400 hover:underline shrink-0 ml-2"
                    >
                      Open
                    </a>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Commit History + Diff Inspector */}
          <div className="space-y-6 min-w-0">
            <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Commit History
                </h2>
                <button
                  type="button"
                  onClick={() => void inspectCommitDiff(null)}
                  className={`text-xs font-medium ${
                    selectedSha === null
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  View Working Diff
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {gitStatus && gitStatus.commits.length > 0 ? (
                  gitStatus.commits.map((commit) => {
                    const selected = selectedSha === commit.sha;
                    return (
                      <div
                        key={commit.sha}
                        onClick={() => void inspectCommitDiff(commit.sha)}
                        className={`px-5 py-2.5 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-blue-50/70 dark:bg-blue-950/25'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {commit.message}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 font-mono tabular-nums">
                            <span>{commit.shortSha}</span>
                            <span aria-hidden="true">·</span>
                            <span>{commit.author}</span>
                            <span aria-hidden="true">·</span>
                            <span>{new Date(commit.date).toLocaleString()}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleRollback(commit.sha);
                          }}
                          disabled={busyAction !== null}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <div className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                    No commits recorded yet.
                  </div>
                )}
              </div>
            </section>

            {/* Diff Inspector */}
            <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedSha ? `Commit Diff · ${selectedSha.slice(0, 7)}` : 'Uncommitted Working Diff'}
                </h2>
              </div>
              <pre className="p-4 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto max-h-80 leading-relaxed whitespace-pre-wrap">
                {diffText || 'No diff available.'}
              </pre>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
