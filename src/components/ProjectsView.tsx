import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  GitCommitHorizontal,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AppAvatarBadge } from './AppAvatar';
import type { ExportDeployTarget, ProjectSummary } from '../types/studio';

interface ProjectsViewProps {
  projects: ProjectSummary[];
  activeProjectId: string;
  isAdmin?: boolean;
  getIdToken?: () => Promise<string | null>;
  onSelectProject: (id: string) => void;
  onCreateProject: (input: {
    name: string;
    description: string;
    template: string;
  }) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onToggleHideProject?: (id: string, hidden: boolean) => Promise<void>;
  onEditProjectIdentity?: (project: ProjectSummary) => void;
  onTestProjectInKidney?: (projectId: string) => void;
}

const TEMPLATES = [
  {
    id: 'saas-waitlist',
    title: 'Product Landing & Estimator',
    description: 'Marketing site with capacity slider, waitlist form, and Node static server.',
  },
  {
    id: 'api-monitor',
    title: 'Service Uptime Monitor',
    description: 'Operations dashboard with endpoint health checks and /health JSON endpoint.',
  },
  {
    id: 'blank-web',
    title: 'Minimal Full-Stack Starter',
    description: 'Clean HTML, Tailwind CSS, JS, Node server, and Kurohost deployment bundle.',
  },
];

const DEPLOY_TARGETS: Array<{ id: ExportDeployTarget; label: string }> = [
  { id: 'vercel-netlify', label: 'Vercel / Netlify' },
  { id: 'docker-cloudrun', label: 'Docker / Cloud Run' },
  { id: 'kurohost-vps', label: 'Kurohost VPS' },
  { id: 'standalone-node', label: 'Standalone Node.js' },
  { id: 'github-subbranch', label: 'GitHub Subbranch' },
];

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  activeProjectId,
  isAdmin = false,
  getIdToken,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onToggleHideProject,
  onEditProjectIdentity,
  onTestProjectInKidney,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState('saas-waitlist');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Non-admin export approval request modal
  const [requestExportProject, setRequestExportProject] = useState<ProjectSummary | null>(null);
  const [deployTarget, setDeployTarget] = useState<ExportDeployTarget>('vercel-netlify');
  const [exportNote, setExportNote] = useState('');

  const visibleProjects = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden && !p.skill.userHidden),
    [projects]
  );

  const userHiddenProjects = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden && Boolean(p.skill.userHidden)),
    [projects]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await onCreateProject({ name: name.trim(), description: description.trim(), template });
      setName('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleHideToggle = async (id: string, hidden: boolean) => {
    if (!onToggleHideProject) return;
    setBusyId(id);
    try {
      await onToggleHideProject(id, hidden);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirmed = async (id: string) => {
    setBusyId(id);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleExportClick = async (project: ProjectSummary) => {
    setExportNotice(null);
    if (!getIdToken) {
      setExportNotice({ type: 'error', text: 'Sign in with Google to export child apps.' });
      return;
    }
    setBusyId(`export-${project.id}`);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Verified Google session required for export.');
      const res = await fetch(`/api/heart/exports/download/${encodeURIComponent(project.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 403 && !isAdmin) {
        setRequestExportProject(project);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Export requires Admin approval.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.id}-deploy-bundle.tar.gz`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportNotice({
        type: 'ok',
        text: `Downloaded approved deployment bundle for ${project.name}.`,
      });
    } catch (err) {
      setExportNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitExportRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestExportProject || !getIdToken) return;
    setBusyId(`req-${requestExportProject.id}`);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication required.');
      const res = await fetch('/api/heart/exports/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          projectId: requestExportProject.id,
          targetPlatform: deployTarget,
          note: exportNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit export request.');
      setExportNotice({
        type: 'ok',
        text: `Export request for ${requestExportProject.name} sent to Admin for approval in The Heart.`,
      });
      setRequestExportProject(null);
      setExportNote('');
    } catch (err) {
      setExportNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit export request.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Bob the Genie Child Apps
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Every child app has its own Name, Avatar, Git subbranch, Tester QA profile, and Admin-approved individual deployment export.
            </p>
          </div>

          {userHiddenProjects.length > 0 && onToggleHideProject && (
            <button
              type="button"
              onClick={() => setShowHidden((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>
                {showHidden
                  ? `Hide Hidden (${userHiddenProjects.length})`
                  : `Hidden (${userHiddenProjects.length})`}
              </span>
            </button>
          )}
        </div>

        {exportNotice && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
              exportNotice.type === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{exportNotice.text}</span>
            <button type="button" onClick={() => setExportNotice(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showHidden && userHiddenProjects.length > 0 && onToggleHideProject && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Hidden Child Apps ({userHiddenProjects.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {userHiddenProjects.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AppAvatarBadge name={p.name} id={p.id} avatar={p.skill.avatar} size="xs" />
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {p.name}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleHideToggle(p.id, false)}
                    className="px-2.5 py-1 rounded-md bg-blue-600 text-white text-[11px] font-medium"
                  >
                    Show
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-6 items-start">
          <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FolderPlus className="w-4 h-4 text-blue-500" />
              Create New Child App
            </h2>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs text-slate-500 mb-1">App Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My New Child App"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this app do?"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 resize-none"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs text-slate-500">Starter Template</label>
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplate(tpl.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      template === tpl.id
                        ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-950/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{tpl.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{tpl.description}</div>
                  </button>
                ))}
              </div>
              {error && <div className="text-xs text-red-600">{error}</div>}
              <button
                type="submit"
                disabled={creating || !name.trim()}
                className="w-full py-2 px-4 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                {creating ? 'Creating Workspace & Avatar...' : 'Create Child App'}
              </button>
            </form>
          </section>

          {visibleProjects.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#0F172A]/60 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">No visible child apps yet</p>
              <p className="text-xs text-slate-500">
                Create one on the left or ask Bob the Genie in Genie Hub to build one.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleProjects.map((p) => {
                const isActive = p.id === activeProjectId;
                const progressPct = p.versionInfo?.progressPercent ?? 100;
                const versionCount = p.versionInfo?.versionCount ?? 1;
                const latestVersion = p.versionInfo?.latestVersion || 'v1.0';
                const isConfirming = confirmDeleteId === p.id;

                return (
                  <article
                    key={p.id}
                    className={`p-5 rounded-xl bg-white dark:bg-[#0F172A] border flex flex-col justify-between gap-4 ${
                      isActive ? 'border-blue-600' : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <AppAvatarBadge name={p.name} id={p.id} avatar={p.skill.avatar} size="md" />
                          <div className="min-w-0">
                            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {p.name}
                            </h3>
                            <div className="text-[11px] font-mono text-slate-400 truncate">
                              apps/{p.id}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onEditProjectIdentity && (
                            <button
                              type="button"
                              onClick={() => onEditProjectIdentity(p)}
                              title="Edit Name & Avatar"
                              className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onTestProjectInKidney && (
                            <button
                              type="button"
                              onClick={() => onTestProjectInKidney(p.id)}
                              title="Open in Tester"
                              className="p-1.5 rounded-md text-slate-400 hover:text-teal-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Activity className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {p.description}
                      </p>
                    </div>

                    {isConfirming && (
                      <div className="p-2.5 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-2 text-xs">
                        <span className="text-red-700 dark:text-red-300 font-medium">Delete {p.name}?</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteConfirmed(p.id)}
                            className="px-2.5 py-1 rounded bg-red-600 text-white text-[11px] font-semibold"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 rounded border border-slate-300 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === `export-${p.id}`}
                            onClick={() => void handleExportClick(p)}
                            title="Export standalone deploy bundle (Admin approval required)"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isAdmin ? 'Export' : 'Request Export'}</span>
                          </button>
                          {onToggleHideProject && (
                            <button
                              type="button"
                              onClick={() => void handleHideToggle(p.id, true)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500"
                              title={`Hide ${p.name}`}
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(isConfirming ? null : p.id)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600"
                            title={`Delete ${p.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectProject(p.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-600 text-white"
                        >
                          <span>{isActive ? 'Open' : 'Select'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 text-[11px] font-mono tabular-nums">
                        <div className="flex justify-between">
                          <span className={progressPct >= 100 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 font-semibold'}>
                            Progress: {progressPct}%
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <GitCommitHorizontal className="w-3.5 h-3.5" />
                            <span>{latestVersion} ({versionCount}v)</span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${progressPct >= 100 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                            style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Non-Admin Individual Export Approval Request Modal */}
      {requestExportProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="w-4 h-4 text-blue-500" />
                <span>Request Export Approval</span>
              </div>
              <button type="button" onClick={() => setRequestExportProject(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSubmitExportRequest} className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Individual export of <strong>{requestExportProject.name}</strong> to deploy elsewhere requires Admin approval from The Heart.
              </p>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Target Deployment Platform
                </label>
                <select
                  value={deployTarget}
                  onChange={(e) => setDeployTarget(e.target.value as ExportDeployTarget)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  {DEPLOY_TARGETS.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Note for Admin
                </label>
                <textarea
                  rows={2}
                  value={exportNote}
                  onChange={(e) => setExportNote(e.target.value)}
                  placeholder="Where will you deploy this child app?"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRequestExportProject(null)}
                  className="px-3 py-2 rounded-lg text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                >
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
