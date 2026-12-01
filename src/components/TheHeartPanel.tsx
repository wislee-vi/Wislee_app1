import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Code2,
  EyeOff,
  FolderKanban,
  GitBranch,
  Github,
  Heart,
  KeyRound,
  Lock,
  Server,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { BuilderView } from './BuilderView';
import { DhanTradingView } from './DhanTradingView';
import { HeartRepoView } from './HeartRepoView';
import { KurohostView } from './KurohostView';
import { ProjectsView } from './ProjectsView';
import { VersionsView } from './VersionsView';
import type {
  AssistantMessage,
  AuthUserProfile,
  ModelLimitPrompt,
  ModelSelectionMode,
  PermissionKey,
  ProjectFileEntry,
  ProjectSummary,
  RememberedPermission,
  TokenUsageSnapshot,
  VpsResourceMetrics,
} from '../types/studio';

export type HeartSection = 'builder' | 'repo' | 'dhan' | 'versions' | 'kurohost' | 'projects';

interface TheHeartPanelProps {
  initialSection?: HeartSection;
  currentUser: AuthUserProfile;
  projects: ProjectSummary[];
  activeProject: ProjectSummary | null;
  files: ProjectFileEntry[];
  activeFilePath: string;
  fileContent: string;
  isDirty: boolean;
  isSaving: boolean;
  previewRevision: number;
  builderMessages: AssistantMessage[];
  modelChoice: ModelSelectionMode;
  vpsMetrics: VpsResourceMetrics | null;
  refreshingVpsMetrics: boolean;
  permissions: RememberedPermission[];
  getIdToken: () => Promise<string | null>;
  onSelectProjectId: (id: string) => void;
  onChangeModelChoice: (mode: ModelSelectionMode) => Promise<void>;
  onSelectFile: (path: string) => void;
  onChangeContent: (content: string) => void;
  onSaveFile: () => Promise<void>;
  onCreateFile: (path: string) => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onReloadPreview: () => void;
  onAppendBuilderMessage: (msg: AssistantMessage) => void;
  onUpdateBuilderMessage: (id: string, updater: (prev: AssistantMessage) => AssistantMessage) => void;
  onProjectUpdated: (project: ProjectSummary) => void;
  onCreateProject: (input: { name: string; description: string; template: string }) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onToggleHideProject?: (id: string, hidden: boolean) => Promise<void>;
  onEditProjectIdentity?: (project: ProjectSummary) => void;
  onTestProjectInKidney?: (projectId: string) => void;
  onRefreshVpsMetrics: () => Promise<void>;
  onReportVpsMetrics: (rawText: string) => Promise<void>;
  onGrantPermission: (key: PermissionKey, note?: string) => Promise<void>;
  onRevokePermission: (key: PermissionKey) => Promise<void>;
  onUsageUpdated?: (usage: TokenUsageSnapshot) => void;
  onModelLimitReached?: (prompt: ModelLimitPrompt) => void;
}

export const TheHeartPanel: React.FC<TheHeartPanelProps> = ({
  initialSection = 'builder',
  currentUser,
  projects,
  activeProject,
  files,
  activeFilePath,
  fileContent,
  isDirty,
  isSaving,
  previewRevision,
  builderMessages,
  modelChoice,
  vpsMetrics,
  refreshingVpsMetrics,
  permissions,
  getIdToken,
  onSelectProjectId,
  onChangeModelChoice,
  onSelectFile,
  onChangeContent,
  onSaveFile,
  onCreateFile,
  onDeleteFile,
  onRefreshWorkspace,
  onReloadPreview,
  onAppendBuilderMessage,
  onUpdateBuilderMessage,
  onProjectUpdated,
  onCreateProject,
  onDeleteProject,
  onToggleHideProject,
  onEditProjectIdentity,
  onTestProjectInKidney,
  onRefreshVpsMetrics,
  onReportVpsMetrics,
  onGrantPermission,
  onRevokePermission,
  onUsageUpdated,
  onModelLimitReached,
}) => {
  const [section, setSection] = useState<HeartSection>(initialSection);
  const [showMemoryStrip, setShowMemoryStrip] = useState(false);
  const [pendingExportCount, setPendingExportCount] = useState(0);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const hiddenSystemSkills = useMemo(
    () => projects.filter((p) => p.skill.isSystemHidden),
    [projects]
  );
  const grantedCount = useMemo(
    () => permissions.filter((p) => p.granted).length,
    [permissions]
  );

  const heartTabs: Array<{
    id: HeartSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'builder', label: 'Builder', icon: Code2 },
    { id: 'repo', label: 'Heart Repo & Exports', icon: Github, badge: pendingExportCount },
    { id: 'dhan', label: 'Dhan Trading', icon: TrendingUp },
    { id: 'versions', label: 'Versions', icon: GitBranch },
    { id: 'kurohost', label: 'Kurohost VPS', icon: Server },
    { id: 'projects', label: 'Child Apps', icon: FolderKanban },
  ];

  if (!currentUser.isAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 dark:bg-[#0B1120]">
        <div className="max-w-md w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            The Heart — Admin Access Only
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            The Heart controls Bob the Genie Builder, Heart GitHub Repo &amp; Export Approvals, Dhan Trading, Kurohost VPS, and self-learning child skill internals. Sign in with{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">veteran.wislee@gmail.com</span>{' '}
            for full admin control.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-50 dark:bg-[#0B1120]">
      <div className="px-3 sm:px-6 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold text-xs whitespace-nowrap shrink-0">
            <Heart className="w-4 h-4 fill-current" />
            <span>The Heart</span>
          </div>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1">
            {heartTabs.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <span className="px-1.5 py-0.25 rounded bg-amber-500 text-white text-[10px] font-mono font-bold">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs">
          {activeProject && (
            <select
              aria-label="Select active workspace inside The Heart"
              value={activeProject.id}
              onChange={(e) => onSelectProjectId(e.target.value)}
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-medium text-slate-900 dark:text-slate-100 max-w-[180px] truncate"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.skill.isSystemHidden ? ' (Internal)' : ''}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowMemoryStrip((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
              showMemoryStrip
                ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Self-Learning Memory</span>
          </button>
        </div>
      </div>

      {showMemoryStrip && (
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs shrink-0">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <EyeOff className="w-3.5 h-3.5 text-indigo-500" />
              <span>Hidden Internal Skills (Auto-Utilized by Bob)</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Hidden from the main app grid. Bob the Genie silently reuses these learned tools whenever uptime checks or VPS sizing are needed.
            </p>
            <div className="flex flex-wrap gap-2">
              {hiddenSystemSkills.map((skillProj) => (
                <button
                  key={skillProj.id}
                  type="button"
                  onClick={() => {
                    onSelectProjectId(skillProj.id);
                    setSection('builder');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] hover:border-blue-500 text-left"
                >
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {skillProj.name}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Auto-reused · {skillProj.skill.usageCount} runs
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                <KeyRound className="w-3.5 h-3.5 text-emerald-500" />
                <span>
                  Remembered Permissions ({grantedCount}/{permissions.length})
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{currentUser.email}</span>
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {permissions.map((perm) => (
                <div
                  key={perm.key}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-2"
                >
                  <span className="truncate text-slate-800 dark:text-slate-200">{perm.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      perm.granted
                        ? void onRevokePermission(perm.key)
                        : void onGrantPermission(perm.key)
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${
                      perm.granted
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-blue-600 text-white'
                    }`}
                  >
                    {perm.granted ? 'Allowed' : 'Allow'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {section === 'repo' ? (
        <HeartRepoView getIdToken={getIdToken} onPendingCountChange={setPendingExportCount} />
      ) : section === 'dhan' ? (
        <DhanTradingView getIdToken={getIdToken} />
      ) : activeProject ? (
        <>
          {section === 'builder' && (
            <BuilderView
              project={activeProject}
              files={files}
              activeFilePath={activeFilePath}
              fileContent={fileContent}
              isDirty={isDirty}
              isSaving={isSaving}
              previewRevision={previewRevision}
              messages={builderMessages}
              modelChoice={modelChoice}
              onChangeModelChoice={onChangeModelChoice}
              onSelectFile={onSelectFile}
              onChangeContent={onChangeContent}
              onSaveFile={onSaveFile}
              onCreateFile={onCreateFile}
              onDeleteFile={onDeleteFile}
              onRefreshWorkspace={onRefreshWorkspace}
              onReloadPreview={onReloadPreview}
              onAppendMessage={onAppendBuilderMessage}
              onUpdateMessage={onUpdateBuilderMessage}
              onProjectUpdated={onProjectUpdated}
              onUsageUpdated={onUsageUpdated}
              onModelLimitReached={onModelLimitReached}
            />
          )}

          {section === 'versions' && (
            <VersionsView
              project={activeProject}
              onProjectUpdated={onProjectUpdated}
              onWorkspaceChanged={async () => {
                await onRefreshWorkspace();
                onReloadPreview();
              }}
            />
          )}

          {section === 'kurohost' && (
            <KurohostView
              project={activeProject}
              vpsMetrics={vpsMetrics}
              refreshingVpsMetrics={refreshingVpsMetrics}
              onRefreshVpsMetrics={onRefreshVpsMetrics}
              onReportVpsMetrics={onReportVpsMetrics}
              onProjectUpdated={onProjectUpdated}
              onWorkspaceChanged={async () => {
                await onRefreshWorkspace();
                onReloadPreview();
              }}
              onOpenFileInBuilder={(filePath) => {
                setSection('builder');
                onSelectFile(filePath);
              }}
            />
          )}

          {section === 'projects' && (
            <ProjectsView
              projects={projects}
              activeProjectId={activeProject.id}
              isAdmin={currentUser.isAdmin}
              getIdToken={getIdToken}
              onSelectProject={(id) => {
                onSelectProjectId(id);
                setSection('builder');
                onReloadPreview();
              }}
              onCreateProject={onCreateProject}
              onDeleteProject={onDeleteProject}
              onToggleHideProject={onToggleHideProject}
              onEditProjectIdentity={onEditProjectIdentity}
              onTestProjectInKidney={onTestProjectInKidney}
            />
          )}
        </>
      ) : (
        <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
          Select or create a workspace to inspect inside The Heart.
        </div>
      )}
    </div>
  );
};
