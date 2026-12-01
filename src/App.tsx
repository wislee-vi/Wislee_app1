import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Github,
  Heart,
  Link2,
  Loader2,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { AccountPlansNotice } from './components/AccountPlansNotice';
import { AdminApprovalsModal } from './components/AdminApprovalsModal';
import { AppIdentityModal } from './components/AppAvatar';
import { AuditCheckpointsView } from './components/AuditCheckpointsView';
import { ConnectionsModal } from './components/ConnectionsModal';
import { DailyClockTimer } from './components/DailyClockTimer';
import { DisconnectionRecoveryBar } from './components/DisconnectionRecoveryBar';
import { DnsServerView } from './components/DnsServerView';
import { GenieHubView } from './components/GenieHubView';
import { GoogleSignInGate } from './components/GoogleSignInGate';
import { KidneyView } from './components/KidneyView';
import { LinkAppsModal } from './components/LinkAppsModal';
import { NetworkMonitorBar } from './components/NetworkMonitorBar';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ProjectsView } from './components/ProjectsView';
import { ScheduleView } from './components/ScheduleView';
import { ScreenshotModal } from './components/ScreenshotModal';
import { TheHeartPanel, type HeartSection } from './components/TheHeartPanel';
import { TokenUsageBar } from './components/TokenUsageBar';
import { VpsMetricsBar } from './components/VpsMetricsBar';
import { useFirebase } from './contexts/FirebaseContext';
import {
  ADMIN_EMAIL,
  ensureUserAccessRecord,
  isAdminEmail,
  setUserApprovalStatus,
  subscribeAllAccessRequests,
  subscribeMyAccessStatus,
  updateMyAccessNote,
} from './services/accessControl';
import {
  saveSessionCacheSnapshot,
  type SessionCacheSnapshot,
} from './services/sessionCache';
import { detectSubscriptionsFromGmail } from './services/subscriptionDetector';
import type {
  AccountPlansSnapshot,
  AssistantMessage,
  AuthUserProfile,
  ChatGptVerificationResult,
  ChatInputAttachment,
  ConnectionCheckItem,
  ConnectionsStatusSnapshot,
  DailyAppTimerSnapshot,
  GenieMode,
  MobileAppSyncRecord,
  MobilePlatform,
  MobileSyncCatalogEntry,
  ModelLimitPrompt,
  ModelSelectionMode,
  PermissionKey,
  ProjectFileEntry,
  ProjectSummary,
  QuotaMode,
  RememberedPermission,
  SkillLaunchAction,
  TokenUsageSnapshot,
  UserAccessRecord,
  UserApprovalStatus,
  VpsResourceMetrics,
} from './types/studio';

type WorkspaceTab = 'genie' | 'projects' | 'dns' | 'audit' | 'schedule' | 'kidney' | 'heart';

function getLocalDayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  const {
    user,
    accessToken,
    authReady,
    signingIn,
    authError,
    signInWithGoogle,
    signOutUser,
    getIdToken,
  } = useFirebase();

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return true;
  });

  // Admin Approval Gate state
  const [accessRecord, setAccessRecord] = useState<UserAccessRecord | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [allAccessRequests, setAllAccessRequests] = useState<UserAccessRecord[]>([]);
  const [approvalsModalOpen, setApprovalsModalOpen] = useState(false);

  // Navigation & Workspace state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('genie');
  const [heartInitialSection, setHeartInitialSection] = useState<HeartSection>('builder');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Builder / File editor state
  const [files, setFiles] = useState<ProjectFileEntry[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');
  const [savedContent, setSavedContent] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [previewRevision, setPreviewRevision] = useState(1);

  // Chat & Genie state
  const [chatByProject, setChatByProject] = useState<Record<string, AssistantMessage[]>>({});
  const [activeChildChatId, setActiveChildChatId] = useState<string | null>(null);
  const [genieMessages, setGenieMessages] = useState<AssistantMessage[]>([]);
  const [genieMode, setGenieMode] = useState<GenieMode>('build');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [kidneyTargetId, setKidneyTargetId] = useState<string>('parent');
  const [identityEditingProject, setIdentityEditingProject] = useState<ProjectSummary | null>(null);
  const [activeStage, setActiveStage] = useState<SkillLaunchAction | null>(null);
  const [screenshotModalOpen, setScreenshotModalOpen] = useState(false);
  const [pendingChatScreenshot, setPendingChatScreenshot] = useState<ChatInputAttachment | null>(null);
  const chatSaveTimerRef = useRef<number | null>(null);

  // Token usage, model routing & VPS telemetry
  const [tokenUsage, setTokenUsage] = useState<TokenUsageSnapshot | null>(null);
  const [modelChoice, setModelChoice] = useState<ModelSelectionMode>('auto');
  const [modelLimitPrompt, setModelLimitPrompt] = useState<ModelLimitPrompt | null>(null);
  const [dismissedQuotaPrompt, setDismissedQuotaPrompt] = useState(false);
  const [vpsMetrics, setVpsMetrics] = useState<VpsResourceMetrics | null>(null);
  const [refreshingVpsMetrics, setRefreshingVpsMetrics] = useState(false);

  // Permissions & Daily Timer
  const [permissions, setPermissions] = useState<RememberedPermission[]>([]);
  const [dayKey, setDayKey] = useState<string>(() => getLocalDayKey());
  const [dailyTimer, setDailyTimer] = useState<DailyAppTimerSnapshot | null>(null);
  const [liveUsedSeconds, setLiveUsedSeconds] = useState(0);

  // Gmail AI Subscription Plans + Live ChatGPT API Verification
  const [accountPlans, setAccountPlans] = useState<AccountPlansSnapshot | null>(null);
  const [checkingPlans, setCheckingPlans] = useState(false);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [chatgptStatus, setChatgptStatus] = useState<ChatGptVerificationResult | null>(null);
  const [verifyingChatGpt, setVerifyingChatGpt] = useState(false);

  // Connected / Linked External & Mobile Apps + Live Connections Monitor
  const [linkedApps, setLinkedApps] = useState<MobileAppSyncRecord[]>([]);
  const [appCatalog, setAppCatalog] = useState<MobileSyncCatalogEntry[]>([]);
  const [linkAppsModalOpen, setLinkAppsModalOpen] = useState(false);
  const [connectionsSnapshot, setConnectionsSnapshot] = useState<ConnectionsStatusSnapshot | null>(null);
  const [verifyingConnections, setVerifyingConnections] = useState(false);
  const [restartingConnections, setRestartingConnections] = useState(false);
  const [connectionsModalOpen, setConnectionsModalOpen] = useState(false);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Determine admin & approval state
  const userIsAdmin = isAdminEmail(user?.email);
  const isApproved = Boolean(
    user && (userIsAdmin || accessRecord?.status === 'approved')
  );

  const currentUserProfile: AuthUserProfile = useMemo(
    () => ({
      uid: user?.uid || 'guest',
      email: user?.email || '',
      displayName: user?.displayName || user?.email?.split('@')[0] || 'User',
      photoURL: user?.photoURL || undefined,
      isAdmin: userIsAdmin,
      approvalStatus: userIsAdmin
        ? 'approved'
        : accessRecord?.status || 'pending',
    }),
    [user, userIsAdmin, accessRecord]
  );

  // Visible child apps (strictly exclude system-hidden Pulse API Monitor & LaunchPad Waitlist AND user-hidden apps)
  const visibleProjects = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden && !p.skill.userHidden),
    [projects]
  );

  const activeProject = useMemo(() => {
    const exact = projects.find((p) => p.id === activeProjectId);
    if (exact && (!exact.skill.isSystemHidden || activeTab === 'heart')) {
      return exact;
    }
    return visibleProjects[0] || projects[0] || null;
  }, [projects, visibleProjects, activeProjectId, activeTab]);

  const isDirty = fileContent !== savedContent;

  // --- Firestore Admin Approval Subscriptions ---
  useEffect(() => {
    if (!user) {
      setAccessRecord(null);
      setAllAccessRequests([]);
      setCheckingAccess(false);
      return;
    }

    let cancelled = false;
    setCheckingAccess(true);

    void ensureUserAccessRecord(user)
      .then((rec) => {
        if (!cancelled) {
          setAccessRecord(rec);
          setCheckingAccess(false);
        }
      })
      .catch((err) => {
        console.error('Failed to ensure user access record:', err);
        if (!cancelled) setCheckingAccess(false);
      });

    const unsubSelf = subscribeMyAccessStatus(user, (rec) => {
      if (!cancelled && rec) {
        setAccessRecord(rec);
        setCheckingAccess(false);
      }
    });

    let unsubAll: (() => void) | null = null;
    if (isAdminEmail(user.email) && user.emailVerified) {
      unsubAll = subscribeAllAccessRequests((rows) => {
        if (!cancelled) setAllAccessRequests(rows);
      });
    }

    return () => {
      cancelled = true;
      unsubSelf();
      if (unsubAll) unsubAll();
    };
  }, [user]);

  const pendingApprovalsCount = useMemo(
    () => allAccessRequests.filter((r) => r.status === 'pending').length,
    [allAccessRequests]
  );

  // --- Data Fetchers ---
  const fetchProjects = useCallback(async (preferredId?: string) => {
    setLoadingProjects(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/projects');
      const data = (await res.json()) as { projects?: ProjectSummary[]; error?: string };
      if (!res.ok || !data.projects) {
        throw new Error(data.error || 'Failed to load workspaces');
      }
      setProjects(data.projects);
      const firstVisible = data.projects.find((p) => !p.skill.isSystemHidden && !p.skill.userHidden);
      setActiveProjectId((prev) => {
        if (preferredId && data.projects?.some((p) => p.id === preferredId)) return preferredId;
        if (prev && data.projects?.some((p) => p.id === prev)) return prev;
        return firstVisible?.id || data.projects?.[0]?.id || '';
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach studio server');
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const fetchUsage = useCallback(async () => {
    try {
      const res = await fetch('/api/usage');
      if (res.ok) {
        const data = (await res.json()) as { usage?: TokenUsageSnapshot };
        if (data.usage) {
          setTokenUsage(data.usage);
          if (data.usage.preferredModel) {
            setModelChoice(data.usage.preferredModel);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchPermissions = useCallback(async () => {
    try {
      const res = await fetch('/api/wislee/permissions');
      if (res.ok) {
        const data = (await res.json()) as { permissions?: RememberedPermission[] };
        if (Array.isArray(data.permissions)) {
          setPermissions(data.permissions);
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchLinkedApps = useCallback(async () => {
    try {
      const res = await fetch('/api/wislee/mobile-sync');
      if (res.ok) {
        const data = (await res.json()) as {
          apps?: MobileAppSyncRecord[];
          catalog?: MobileSyncCatalogEntry[];
        };
        if (Array.isArray(data.apps)) setLinkedApps(data.apps);
        if (Array.isArray(data.catalog)) setAppCatalog(data.catalog);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const verifyChatGpt = useCallback(async (forceRefresh = false) => {
    setVerifyingChatGpt(true);
    try {
      const res = await fetch('/api/integrations/chatgpt/verify', {
        method: forceRefresh ? 'POST' : 'GET',
      });
      if (res.ok) {
        const data = (await res.json()) as { chatgpt?: ChatGptVerificationResult };
        if (data.chatgpt) setChatgptStatus(data.chatgpt);
      }
    } catch {
      // Non-fatal
    } finally {
      setVerifyingChatGpt(false);
    }
  }, []);

  const fetchVpsMetrics = useCallback(async (projectId?: string, forceRefresh = false) => {
    setRefreshingVpsMetrics(true);
    try {
      const res = forceRefresh
        ? await fetch('/api/kurohost/metrics/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ projectId }),
          })
        : await fetch(
            projectId
              ? `/api/kurohost/metrics?projectId=${encodeURIComponent(projectId)}`
              : '/api/kurohost/metrics'
          );
      if (res.ok) {
        const data = (await res.json()) as { metrics?: VpsResourceMetrics };
        if (data.metrics) setVpsMetrics(data.metrics);
      }
    } catch {
      // Non-fatal
    } finally {
      setRefreshingVpsMetrics(false);
    }
  }, []);

  const fetchConnectionsStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/connections/status');
      if (res.ok) {
        const data = (await res.json()) as { connections?: ConnectionsStatusSnapshot };
        if (data.connections) {
          setConnectionsSnapshot(data.connections);
          if (data.connections.chatgpt) setChatgptStatus(data.connections.chatgpt);
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const handleVerifyConnections = useCallback(async (serviceId?: string) => {
    setVerifyingConnections(true);
    try {
      const res = await fetch('/api/connections/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serviceId ? { serviceId } : {}),
      });
      if (res.ok) {
        const data = (await res.json()) as { connections?: ConnectionsStatusSnapshot };
        if (data.connections) {
          setConnectionsSnapshot(data.connections);
          if (data.connections.chatgpt) setChatgptStatus(data.connections.chatgpt);
        }
      }
      await fetchLinkedApps();
    } finally {
      setVerifyingConnections(false);
    }
  }, [fetchLinkedApps]);

  const handleRestartConnections = useCallback(async (serviceId?: string) => {
    setRestartingConnections(true);
    try {
      const res = await fetch('/api/connections/restart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serviceId ? { serviceId } : {}),
      });
      if (res.ok) {
        const data = (await res.json()) as { connections?: ConnectionsStatusSnapshot };
        if (data.connections) {
          setConnectionsSnapshot(data.connections);
          if (data.connections.chatgpt) setChatgptStatus(data.connections.chatgpt);
        }
      }
      await Promise.all([
        fetchUsage(),
        fetchLinkedApps(),
        fetchVpsMetrics(activeProjectId || undefined, true),
      ]);
    } finally {
      setRestartingConnections(false);
    }
  }, [activeProjectId, fetchLinkedApps, fetchUsage, fetchVpsMetrics]);

  // --- Gmail AI Subscription Plan Scan ---
  const runPlanScan = useCallback(async (token: string, email?: string | null) => {
    setCheckingPlans(true);
    setPlansError(null);
    try {
      const snapshot = await detectSubscriptionsFromGmail(token, email);
      setAccountPlans(snapshot);
    } catch (err) {
      setPlansError(
        err instanceof Error ? err.message : 'Unable to scan Gmail subscription receipts'
      );
    } finally {
      setCheckingPlans(false);
    }
  }, []);

  useEffect(() => {
    if (isApproved && accessToken) {
      void runPlanScan(accessToken, user?.email);
    }
  }, [isApproved, accessToken, user?.email, runPlanScan]);

  const handleRescanPlans = useCallback(async () => {
    if (!accessToken) {
      await signInWithGoogle();
      return;
    }
    await runPlanScan(accessToken, user?.email);
  }, [accessToken, user?.email, signInWithGoogle, runPlanScan]);

  // --- Initial Boot Data Loads (once approved) ---
  useEffect(() => {
    if (!isApproved) return;
    void fetchProjects();
    void fetchUsage();
    void fetchPermissions();
    void fetchLinkedApps();
    void fetchConnectionsStatus();
  }, [isApproved, fetchProjects, fetchUsage, fetchPermissions, fetchLinkedApps, fetchConnectionsStatus]);

  // VPS metrics polling
  useEffect(() => {
    if (!isApproved) return;
    void fetchVpsMetrics(activeProjectId || undefined, false);
    const interval = window.setInterval(() => {
      void fetchVpsMetrics(activeProjectId || undefined, false);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [isApproved, activeProjectId, fetchVpsMetrics]);

  // Daily Usage Hours Timer (1s local tick + 30s server heartbeat)
  useEffect(() => {
    if (!isApproved) return;
    let active = true;
    const loadTimer = async (targetDay: string) => {
      try {
        const res = await fetch(`/api/wislee/timer?dayKey=${encodeURIComponent(targetDay)}`);
        if (res.ok && active) {
          const data = (await res.json()) as { timer?: DailyAppTimerSnapshot };
          if (data.timer) {
            setDailyTimer(data.timer);
            setLiveUsedSeconds(data.timer.usedSecondsToday);
          }
        }
      } catch {
        // Non-fatal
      }
    };
    void loadTimer(dayKey);

    const tickId = window.setInterval(() => {
      const nextDay = getLocalDayKey();
      if (nextDay !== dayKey) {
        setDayKey(nextDay);
        setLiveUsedSeconds(0);
        void loadTimer(nextDay);
        return;
      }
      if (document.visibilityState === 'visible') {
        setLiveUsedSeconds((s) => s + 1);
      }
    }, 1000);

    const hbId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetch('/api/wislee/timer/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deltaSeconds: 30, dayKey: getLocalDayKey() }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { timer?: DailyAppTimerSnapshot } | null) => {
          if (data?.timer && active) setDailyTimer(data.timer);
        })
        .catch(() => {});
    }, 30_000);

    return () => {
      active = false;
      window.clearInterval(tickId);
      window.clearInterval(hbId);
    };
  }, [isApproved, dayKey]);

  // Global keyboard shortcuts: Ctrl/Cmd+Shift+S for Screenshot, Esc to close Screenshot modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setScreenshotModalOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleResetTimer = useCallback(async () => {
    const res = await fetch('/api/wislee/timer/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dayKey }),
    });
    if (res.ok) {
      const data = (await res.json()) as { timer?: DailyAppTimerSnapshot };
      if (data.timer) {
        setDailyTimer(data.timer);
        setLiveUsedSeconds(data.timer.usedSecondsToday);
      }
    }
  }, [dayKey]);

  // --- Workspace Files & Editor ---
  const loadFileContent = useCallback(async (projectId: string, filePath: string) => {
    if (!projectId || !filePath) return;
    const res = await fetch(
      `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(filePath)}`
    );
    if (res.ok) {
      const data = (await res.json()) as { content: string };
      setActiveFilePath(filePath);
      setFileContent(data.content);
      setSavedContent(data.content);
    }
  }, []);

  const refreshWorkspaceFiles = useCallback(
    async (projectIdOverride?: string) => {
      const targetId = projectIdOverride || activeProjectId;
      if (!targetId) return;
      const res = await fetch(`/api/projects/${encodeURIComponent(targetId)}/files`);
      if (!res.ok) return;
      const data = (await res.json()) as { files: ProjectFileEntry[] };
      setFiles(data.files);

      setActiveFilePath((currentPath) => {
        const stillExists = data.files.some((f) => f.path === currentPath);
        const nextPath = stillExists
          ? currentPath
          : data.files.find((f) => f.path === 'index.html')?.path || data.files[0]?.path || '';
        if (nextPath) {
          void loadFileContent(targetId, nextPath);
        } else {
          setFileContent('');
          setSavedContent('');
        }
        return nextPath;
      });
    },
    [activeProjectId, loadFileContent]
  );

  useEffect(() => {
    if (isApproved && activeProjectId) {
      void refreshWorkspaceFiles(activeProjectId);
    }
  }, [isApproved, activeProjectId, refreshWorkspaceFiles]);

  const handleSaveFile = async () => {
    if (!activeProject || !activeFilePath) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/file`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: activeFilePath, content: fileContent }),
      });
      if (res.ok) {
        setSavedContent(fileContent);
        setPreviewRevision((r) => r + 1);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateFile = async (newPath: string) => {
    if (!activeProject) return;
    const res = await fetch(`/api/projects/${activeProject.id}/file`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: newPath, content: '' }),
    });
    if (res.ok) {
      await refreshWorkspaceFiles(activeProject.id);
      await loadFileContent(activeProject.id, newPath);
    }
  };

  const handleDeleteFile = async (targetPath: string) => {
    if (!activeProject) return;
    const res = await fetch(
      `/api/projects/${activeProject.id}/file?path=${encodeURIComponent(targetPath)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      await refreshWorkspaceFiles(activeProject.id);
      setPreviewRevision((r) => r + 1);
    }
  };

  // --- Project CRUD, Hide & Delete ---
  const handleProjectUpdated = useCallback((updated: ProjectSummary) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const handleToggleHideProject = useCallback(
    async (projectId: string, hidden: boolean) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/skill`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userHidden: hidden }),
      });
      if (res.ok) {
        const data = (await res.json()) as { project?: ProjectSummary };
        if (data.project) {
          handleProjectUpdated(data.project);
        }
        if (hidden && activeStage?.projectId === projectId) {
          setActiveStage(null);
        }
      }
    },
    [activeStage, handleProjectUpdated]
  );

  const handleCreateProject = async (input: {
    name: string;
    description: string;
    template: string;
  }) => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as { project?: ProjectSummary; error?: string };
    if (!res.ok || !data.project) {
      throw new Error(data.error || 'Failed to create project');
    }
    setProjects((prev) => [data.project!, ...prev]);
    setActiveProjectId(data.project.id);
    setPreviewRevision((r) => r + 1);
    if (userIsAdmin) {
      setHeartInitialSection('builder');
      setActiveTab('heart');
    }
  };

  const handleDeleteProject = async (id: string) => {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const remaining = projects.filter((p) => p.id !== id);
      setProjects(remaining);
      setChatByProject((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (activeStage?.projectId === id) {
        setActiveStage(null);
      }
      if (activeChildChatId === id) {
        setActiveChildChatId(null);
        setGenieMessages([]);
      }
      if (activeProjectId === id) {
        const nextVisible = remaining.find((p) => !p.skill.isSystemHidden && !p.skill.userHidden);
        setActiveProjectId(nextVisible?.id || remaining[0]?.id || '');
      }
    }
  };

  // --- Remembered Per-Child Chat ---
  const persistChildChat = useCallback((projectId: string, messages: AssistantMessage[]) => {
    if (chatSaveTimerRef.current) {
      window.clearTimeout(chatSaveTimerRef.current);
    }
    chatSaveTimerRef.current = window.setTimeout(() => {
      void fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
      }).catch(() => {});
    }, 450);
  }, []);

  const handleSelectChildChat = useCallback(async (projectId: string | null) => {
    setActiveChildChatId(projectId);
    if (!projectId) {
      setGenieMessages([]);
      return;
    }
    setActiveProjectId(projectId);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`);
      if (res.ok) {
        const data = (await res.json()) as { messages?: AssistantMessage[] };
        setGenieMessages(Array.isArray(data.messages) ? data.messages : []);
      } else {
        setGenieMessages([]);
      }
    } catch {
      setGenieMessages([]);
    }
  }, []);

  const handleBindChildChat = useCallback((project: ProjectSummary, created: boolean) => {
    setActiveChildChatId(project.id);
    setActiveProjectId(project.id);
    if (created) {
      setProjects((prev) =>
        prev.some((p) => p.id === project.id)
          ? prev.map((p) => (p.id === project.id ? project : p))
          : [project, ...prev]
      );
    } else {
      setProjects((prev) => prev.map((p) => (p.id === project.id ? project : p)));
    }
  }, []);

  const appendGenieMessage = useCallback(
    (msg: AssistantMessage) => {
      setGenieMessages((prev) => {
        const next = [...prev, msg];
        if (activeChildChatId) {
          persistChildChat(activeChildChatId, next);
        }
        return next;
      });
    },
    [activeChildChatId, persistChildChat]
  );

  const updateGenieMessage = useCallback(
    (id: string, updater: (prev: AssistantMessage) => AssistantMessage) => {
      setGenieMessages((prev) => {
        const next = prev.map((m) => (m.id === id ? updater(m) : m));
        const targetChildId =
          activeChildChatId || next.find((m) => m.id === id)?.childProjectId || null;
        if (targetChildId) {
          persistChildChat(targetChildId, next);
        }
        return next;
      });
    },
    [activeChildChatId, persistChildChat]
  );

  const appendBuilderMessage = useCallback(
    (msg: AssistantMessage) => {
      if (!activeProjectId) return;
      setChatByProject((prev) => ({
        ...prev,
        [activeProjectId]: [...(prev[activeProjectId] || []), msg],
      }));
    },
    [activeProjectId]
  );

  const updateBuilderMessage = useCallback(
    (id: string, updater: (prev: AssistantMessage) => AssistantMessage) => {
      if (!activeProjectId) return;
      setChatByProject((prev) => ({
        ...prev,
        [activeProjectId]: (prev[activeProjectId] || []).map((m) => (m.id === id ? updater(m) : m)),
      }));
    },
    [activeProjectId]
  );

  // --- Remembered Permissions ---
  const handleGrantPermission = useCallback(
    async (key: PermissionKey, note?: string) => {
      const res = await fetch('/api/wislee/permissions/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, grantedBy: user?.email || ADMIN_EMAIL, note }),
      });
      if (res.ok) {
        const data = (await res.json()) as { permissions?: RememberedPermission[] };
        if (Array.isArray(data.permissions)) setPermissions(data.permissions);
      }
    },
    [user?.email]
  );

  const handleRevokePermission = useCallback(async (key: PermissionKey) => {
    const res = await fetch('/api/wislee/permissions/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    if (res.ok) {
      const data = (await res.json()) as { permissions?: RememberedPermission[] };
      if (Array.isArray(data.permissions)) setPermissions(data.permissions);
    }
  }, []);

  // --- VPS, Budget & Model Routing ---
  const handleReportVpsMetrics = useCallback(
    async (rawText: string) => {
      const res = await fetch('/api/kurohost/metrics/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText,
          projectId: activeProject?.id,
          hostAlias: activeProject?.kurohost.hostAlias,
          host: activeProject?.kurohost.host,
        }),
      });
      const data = (await res.json()) as { metrics?: VpsResourceMetrics; error?: string };
      if (!res.ok || !data.metrics) {
        throw new Error(data.error || 'Failed to save VPS resource metrics');
      }
      setVpsMetrics(data.metrics);
    },
    [activeProject]
  );

  const handleUpdateBudget = useCallback(
    async (opts: {
      dailyBudget?: number;
      rpmLimit?: number;
      quotaMode?: QuotaMode;
      preferredModel?: ModelSelectionMode;
      higherModelLimit?: number;
    }) => {
      const res = await fetch('/api/usage/budget', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      });
      if (res.ok) {
        const data = (await res.json()) as { usage?: TokenUsageSnapshot };
        if (data.usage) {
          setTokenUsage(data.usage);
          if (data.usage.preferredModel) {
            setModelChoice(data.usage.preferredModel);
          }
          if (!data.usage.higherModelMaxed) {
            setDismissedQuotaPrompt(false);
          }
        }
      }
    },
    []
  );

  const handleChangeModelChoice = useCallback(
    async (nextMode: ModelSelectionMode) => {
      setModelChoice(nextMode);
      if (nextMode !== 'gemini-4-hydrogen') {
        setModelLimitPrompt(null);
      }
      await handleUpdateBudget({ preferredModel: nextMode });
    },
    [handleUpdateBudget]
  );

  const handleResetUsage = useCallback(async () => {
    const res = await fetch('/api/usage/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { usage?: TokenUsageSnapshot };
      if (data.usage) setTokenUsage(data.usage);
      setModelLimitPrompt(null);
      setDismissedQuotaPrompt(false);
    }
  }, []);

  const handleUsageStreamUpdate = useCallback((snapshot: TokenUsageSnapshot) => {
    setTokenUsage(snapshot);
    if (!snapshot.higherModelMaxed) {
      setDismissedQuotaPrompt(false);
    }
  }, []);

  // --- Link / Resync / Unlink External Apps ---
  const handleConnectCatalogApp = useCallback(
    async (catalogId: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await fetch('/api/wislee/mobile-sync/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        apps?: MobileAppSyncRecord[];
      };
      if (Array.isArray(data.apps)) {
        setLinkedApps(data.apps);
      } else if (res.ok) {
        await fetchLinkedApps();
      }
      return { ok: Boolean(res.ok && data.ok !== false), error: data.error };
    },
    [fetchLinkedApps]
  );

  const handleConnectCustomApp = useCallback(
    async (input: {
      appName: string;
      platform: MobilePlatform;
      packageOrScheme: string;
      endpointUrl?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await fetch('/api/wislee/mobile-sync/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, allowExternalSync: true }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        apps?: MobileAppSyncRecord[];
      };
      if (Array.isArray(data.apps)) {
        setLinkedApps(data.apps);
      } else if (res.ok) {
        await fetchLinkedApps();
      }
      return { ok: Boolean(res.ok && data.ok !== false), error: data.error };
    },
    [fetchLinkedApps]
  );

  const handleResyncLinkedApp = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/wislee/mobile-sync/${encodeURIComponent(id)}/resync`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = (await res.json()) as { apps?: MobileAppSyncRecord[] };
        if (Array.isArray(data.apps)) setLinkedApps(data.apps);
        else await fetchLinkedApps();
      }
    },
    [fetchLinkedApps]
  );

  const handleRemoveLinkedApp = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/wislee/mobile-sync/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = (await res.json()) as { apps?: MobileAppSyncRecord[] };
        if (Array.isArray(data.apps)) setLinkedApps(data.apps);
        else await fetchLinkedApps();
      }
    },
    [fetchLinkedApps]
  );

  const handleLinkAppByUrl = useCallback(
    async (input: {
      url: string;
      name?: string;
      description?: string;
      addToConnectedBar: boolean;
      createChildApp: boolean;
    }): Promise<{ ok: boolean; error?: string; message?: string }> => {
      const res = await fetch('/api/apps/link-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        message?: string;
        apps?: MobileAppSyncRecord[];
      };
      if (Array.isArray(data.apps)) {
        setLinkedApps(data.apps);
      } else if (res.ok) {
        await fetchLinkedApps();
      }
      if (res.ok && input.createChildApp) {
        await fetchProjects();
      }
      return {
        ok: Boolean(res.ok && data.ok !== false),
        error: data.error,
        message: data.message,
      };
    },
    [fetchLinkedApps, fetchProjects]
  );

  // Auto-save non-sensitive recovery cache snapshot whenever workspace context shifts
  useEffect(() => {
    if (!isApproved) return;
    saveSessionCacheSnapshot({
      activeTab,
      genieMode,
      activeProjectId: activeProjectId || null,
      activeChildChatId,
      activeFilePath: activeFilePath || null,
      draftCode: isDirty ? fileContent : '',
      draftPrompt,
      kidneyTargetId,
    });
  }, [
    isApproved,
    activeTab,
    genieMode,
    activeProjectId,
    activeChildChatId,
    activeFilePath,
    isDirty,
    fileContent,
    draftPrompt,
    kidneyTargetId,
  ]);

  const handleCaptureRecoverySnapshot = useCallback(
    (): Partial<SessionCacheSnapshot> => ({
      activeTab,
      genieMode,
      activeProjectId: activeProjectId || null,
      activeChildChatId,
      activeFilePath: activeFilePath || null,
      draftCode: isDirty ? fileContent : '',
      draftPrompt,
      kidneyTargetId,
    }),
    [
      activeTab,
      genieMode,
      activeProjectId,
      activeChildChatId,
      activeFilePath,
      isDirty,
      fileContent,
      draftPrompt,
      kidneyTargetId,
    ]
  );

  const handleRestoreRecoverySnapshot = useCallback(
    (snap: SessionCacheSnapshot) => {
      const validTabs: WorkspaceTab[] = [
        'genie',
        'projects',
        'dns',
        'audit',
        'schedule',
        'kidney',
        'heart',
      ];
      if (validTabs.includes(snap.activeTab as WorkspaceTab)) {
        setActiveTab(snap.activeTab as WorkspaceTab);
      }
      setGenieMode(snap.genieMode === 'chat' ? 'chat' : 'build');
      if (snap.activeProjectId) setActiveProjectId(snap.activeProjectId);
      if (snap.activeChildChatId) void handleSelectChildChat(snap.activeChildChatId);
      if (snap.draftPrompt) setDraftPrompt(snap.draftPrompt);
      if (snap.draftCode) setFileContent(snap.draftCode);
      if (snap.kidneyTargetId) setKidneyTargetId(snap.kidneyTargetId);
    },
    [handleSelectChildChat]
  );

  // --- Connected Apps Running Bar Items ---
  const connectedAppsTickerItems = useMemo(() => {
    const chatgptState = chatgptStatus?.connected
      ? `Connected (${chatgptStatus.latencyMs ?? 0}ms)`
      : accountPlans?.chatgpt?.status === 'active'
        ? `${accountPlans.chatgpt.shortLabel} Plan`
        : chatgptStatus?.configured
          ? 'Check Key'
          : 'Plan Linked';

    const chatgptHealthy = Boolean(
      chatgptStatus?.connected || accountPlans?.chatgpt?.status === 'active'
    );

    const workspaceConnected = Boolean(accessToken);
    const dhanService = (connectionsSnapshot?.services || []).find((s) => s.id === 'dhan');

    const baseItems: Array<{ id: string; label: string; state: string; healthy: boolean }> = [
      {
        id: 'dhan',
        label: 'Dhan Trading',
        state: dhanService?.stateLabel || 'Setup in Heart',
        healthy: dhanService?.state === 'connected',
      },
      {
        id: 'chatgpt',
        label: 'ChatGPT',
        state: chatgptState,
        healthy: chatgptHealthy,
      },
      {
        id: 'gmail',
        label: 'Gmail',
        state: workspaceConnected ? 'Connected' : 'Ready',
        healthy: workspaceConnected,
      },
      {
        id: 'google-calendar',
        label: 'Google Calendar',
        state: workspaceConnected ? 'Connected' : 'Ready',
        healthy: workspaceConnected,
      },
      {
        id: 'google-tasks',
        label: 'Google Tasks',
        state: workspaceConnected ? 'Connected' : 'Ready',
        healthy: workspaceConnected,
      },
    ];

    const linkedItems = linkedApps.map((app) => ({
      id: `linked-${app.id}`,
      label: app.appName,
      state: app.status === 'synced' ? 'Connected' : 'Needs Sync',
      healthy: app.status === 'synced',
    }));

    return [...baseItems, ...linkedItems];
  }, [chatgptStatus, accountPlans, accessToken, linkedApps, connectionsSnapshot]);

  const coreServicesTickerItems = useMemo(() => {
    const coreFromServer = (connectionsSnapshot?.services || []).filter((s) => s.group === 'core');
    if (coreFromServer.length > 0) {
      return coreFromServer;
    }
    const now = new Date().toISOString();
    const fallback: ConnectionCheckItem[] = [
      { id: 'gemini', label: 'Gemini', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
      { id: 'google-ai-studio', label: 'Google AI Studio', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
      { id: 'antigravity', label: 'Antigravity', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
      { id: 'github', label: 'GitHub', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
      { id: 'vps', label: 'VPS', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
      { id: 'bob-dns', label: 'Genie DNS', group: 'core', state: 'connected', stateLabel: 'Checking...', message: '', checkedAt: now },
    ];
    return fallback;
  }, [connectionsSnapshot]);

  // --- Admin Approval Gate Guard ---
  if (!authReady || !user || !isApproved) {
    return (
      <GoogleSignInGate
        loadingAuth={!authReady}
        signingIn={signingIn}
        authError={authError}
        userEmail={user?.email || null}
        userDisplayName={user?.displayName || null}
        accessRecord={accessRecord}
        checkingAccess={checkingAccess}
        adminEmail={ADMIN_EMAIL}
        onSignIn={signInWithGoogle}
        onSignOut={signOutUser}
        onSaveNote={user ? (note) => updateMyAccessNote(user, note) : undefined}
      />
    );
  }

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    isHeart?: boolean;
    isKidney?: boolean;
  }> = [
    { id: 'genie', label: 'Genie Hub' },
    { id: 'projects', label: 'Child Apps' },
    { id: 'dns', label: 'DNS Server' },
    { id: 'audit', label: 'Audit & Cache' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'kidney', label: 'Tester', isKidney: true },
    ...(userIsAdmin ? [{ id: 'heart' as const, label: 'The Heart', isHeart: true }] : []),
  ];

  const handleOpenHeartSection = (sec: HeartSection) => {
    setHeartInitialSection(sec);
    setActiveTab('heart');
  };

  const handleOpenKidneyForApp = (targetId: string) => {
    setKidneyTargetId(targetId);
    setActiveTab('kidney');
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Bar Contract: Single-line, 3 clean zones */}
      <header className="h-14 px-4 sm:px-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-3 xl:gap-5 shrink-0 safe-top">
        {/* Zone 1: Brand wordmark + Gemini/ChatGPT subscription & verification notice */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <a
            href="#genie"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('genie');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Bob the Genie
          </a>
          <AccountPlansNotice
            userEmail={user.email || null}
            hasToken={Boolean(accessToken)}
            plans={accountPlans}
            loading={checkingPlans}
            error={plansError}
            chatgptStatus={chatgptStatus}
            verifyingChatGpt={verifyingChatGpt}
            onVerifyChatGpt={() => verifyChatGpt(true)}
            onSignIn={signInWithGoogle}
            onRescan={handleRescanPlans}
            onSignOut={signOutUser}
          />
        </div>

        {/* Zone 2: Clean single-line navigation links (The Kidney, The Heart, and Screenshot next to Heart) */}
        <nav className="flex items-center gap-3.5 xl:gap-5 h-full overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? item.isHeart
                      ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                      : item.isKidney
                        ? 'border-teal-500 text-teal-600 dark:text-teal-400'
                        : 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.isKidney && <Activity className="w-3.5 h-3.5" />}
                {item.isHeart && <Heart className="w-3.5 h-3.5 fill-current" />}
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setScreenshotModalOpen(true)}
            title="Capture Screenshot & Enable Camera/Permissions (Ctrl+Shift+S)"
            className={`h-full inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              screenshotModalOpen
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Screenshot</span>
          </button>
        </nav>

        {/* Zone 3: Save to GitHub, Admin Approvals, VPS resource utilization, token quota & theme */}
        <div className="flex items-center gap-2 shrink-0">
          {userIsAdmin && (
            <>
              <button
                type="button"
                onClick={() => handleOpenHeartSection('repo')}
                title="Save Bob the Genie (main + child subbranches) as a new GitHub repository"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <Github className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden lg:inline">Save to GitHub</span>
              </button>
              <button
                type="button"
                onClick={() => setApprovalsModalOpen(true)}
                title="Review new user access approvals"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-blue-500 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="hidden md:inline">Approvals</span>
                {pendingApprovalsCount > 0 && (
                  <span className="px-1.5 py-0.25 rounded-md bg-amber-500 text-white text-[10px] font-mono font-bold tabular-nums">
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>
            </>
          )}
          <VpsMetricsBar
            metrics={vpsMetrics}
            refreshing={refreshingVpsMetrics}
            onRefresh={() => fetchVpsMetrics(activeProject?.id, true)}
            onOpenVpsTab={() => handleOpenHeartSection('kurohost')}
          />
          <TokenUsageBar
            usage={tokenUsage}
            modelChoice={modelChoice}
            onChangeModelChoice={handleChangeModelChoice}
            onUpdateBudget={handleUpdateBudget}
            onResetCounter={handleResetUsage}
          />
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* Disconnection 1-Minute Countdown & Restore/Resume Bar */}
      <DisconnectionRecoveryBar
        onCaptureSnapshot={handleCaptureRecoverySnapshot}
        onRestoreSnapshot={handleRestoreRecoverySnapshot}
      />

      {/* Workspace Context Sub-Toolbar */}
      <div className="px-4 sm:px-5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex items-center justify-between gap-3 shrink-0 text-xs overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:inline">
            Active Child
          </span>
          {visibleProjects.length > 0 ? (
            <select
              aria-label="Active child app workspace"
              value={
                visibleProjects.some((p) => p.id === activeProject?.id)
                  ? activeProject!.id
                  : visibleProjects[0].id
              }
              onChange={(e) => {
                setActiveProjectId(e.target.value);
                setPreviewRevision((r) => r + 1);
              }}
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium text-slate-900 dark:text-slate-100 max-w-[200px] truncate"
            >
              {visibleProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.versionInfo?.progressPercent ?? 100}% · {p.versionInfo?.latestVersion || 'v1.0'})
                </option>
              ))}
            </select>
          ) : (
            <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
              No visible child apps yet
            </span>
          )}

          {vpsMetrics && (
            <button
              type="button"
              onClick={() => userIsAdmin && handleOpenHeartSection('kurohost')}
              className="2xl:hidden inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
            >
              <span aria-hidden="true">·</span>
              <span>RAM {vpsMetrics.memory.usedPercent}%</span>
              <span aria-hidden="true">·</span>
              <span>SSD {vpsMetrics.storage.usedPercent}%</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <DailyClockTimer
            timer={dailyTimer}
            liveUsedSeconds={liveUsedSeconds}
            onResetTimer={handleResetTimer}
          />
          <NetworkMonitorBar dayKey={dayKey} />
          <PWAInstallButton />
        </div>
      </div>

      {/* Proactive / Reactive Higher-Model Max Utilization Step-Down Prompt */}
      {(() => {
        const effectivePrompt: ModelLimitPrompt | null =
          modelLimitPrompt ||
          (!dismissedQuotaPrompt && tokenUsage?.higherModelMaxed && modelChoice === 'gemini-4-hydrogen'
            ? {
                exhaustedModel: 'gemini-4-hydrogen',
                suggestedModel: 'gemini-3.1-flash-lite',
                utilizationPct: tokenUsage.higherModelPct,
                reason: `Gemini 4 Hydrogen has reached maximum utilization (${tokenUsage.higherModelPct}% of its allocated quota). Switch to the immediate lower model (Gemini 3.1 Flash Lite) or enable Auto Mode to conserve tokens.`,
                source: 'quota',
              }
            : null);

        if (!effectivePrompt) return null;

        return (
          <div
            role="status"
            className="px-5 py-2 border-b border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs"
          >
            <div className="flex items-center gap-2.5 min-w-0 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="leading-snug">{effectivePrompt.reason}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleChangeModelChoice(effectivePrompt.suggestedModel)}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap"
              >
                Switch to Gemini 3.1 Flash Lite
              </button>
              <button
                type="button"
                onClick={() => void handleChangeModelChoice('auto')}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 whitespace-nowrap"
              >
                Enable Auto Mode
              </button>
              <button
                type="button"
                aria-label="Dismiss model utilization prompt"
                onClick={() => {
                  setModelLimitPrompt(null);
                  setDismissedQuotaPrompt(true);
                }}
                className="p-1 text-amber-700 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Main Workspace Area */}
      {loadingProjects && projects.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
          Loading Bob the Genie &amp; Child Apps...
        </div>
      ) : loadError && projects.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-red-600 dark:text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchProjects()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {activeTab === 'genie' && (
            <GenieHubView
              projects={projects}
              messages={genieMessages}
              activeChildChatId={activeChildChatId}
              activeStage={activeStage}
              modelChoice={modelChoice}
              genieMode={genieMode}
              draftPrompt={draftPrompt}
              permissions={permissions}
              currentUser={currentUserProfile}
              onChangeGenieMode={setGenieMode}
              onDraftPromptChange={setDraftPrompt}
              onChangeModelChoice={handleChangeModelChoice}
              onSelectChildChat={handleSelectChildChat}
              onBindChildChat={handleBindChildChat}
              onSetActiveStage={setActiveStage}
              onAppendMessage={appendGenieMessage}
              onUpdateMessage={updateGenieMessage}
              onGrantPermission={handleGrantPermission}
              onProjectUpdated={handleProjectUpdated}
              onProjectsReload={() => fetchProjects()}
              onToggleHideProject={handleToggleHideProject}
              onDeleteProject={handleDeleteProject}
              onEditProjectIdentity={(p) => setIdentityEditingProject(p)}
              onTestProjectInKidney={handleOpenKidneyForApp}
              onOpenLinkApps={() => setLinkAppsModalOpen(true)}
              onUsageUpdated={handleUsageStreamUpdate}
              onModelLimitReached={(p) => setModelLimitPrompt(p)}
              externalAttachment={pendingChatScreenshot}
              onConsumeExternalAttachment={() => setPendingChatScreenshot(null)}
            />
          )}

          {activeTab === 'projects' && (
            <ProjectsView
              projects={projects}
              activeProjectId={activeProject?.id || ''}
              isAdmin={userIsAdmin}
              getIdToken={getIdToken}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                setPreviewRevision((r) => r + 1);
                if (userIsAdmin) {
                  handleOpenHeartSection('builder');
                } else {
                  setActiveTab('genie');
                }
              }}
              onCreateProject={handleCreateProject}
              onDeleteProject={handleDeleteProject}
              onToggleHideProject={handleToggleHideProject}
              onEditProjectIdentity={(p) => setIdentityEditingProject(p)}
              onTestProjectInKidney={handleOpenKidneyForApp}
            />
          )}

          {activeTab === 'dns' && <DnsServerView />}

          {activeTab === 'audit' && (
            <AuditCheckpointsView
              actorEmail={user.email || ADMIN_EMAIL}
              onRestoredCheckpoint={async () => {
                await fetchProjects();
                await refreshWorkspaceFiles();
                setPreviewRevision((r) => r + 1);
              }}
            />
          )}

          {activeTab === 'schedule' && activeProject && (
            <ScheduleView project={activeProject} />
          )}

          {activeTab === 'kidney' && (
            <KidneyView
              projects={projects}
              initialTargetId={kidneyTargetId}
              onTargetChange={setKidneyTargetId}
            />
          )}

          {activeTab === 'heart' && (
            <TheHeartPanel
              initialSection={heartInitialSection}
              currentUser={currentUserProfile}
              projects={projects}
              activeProject={activeProject}
              files={files}
              activeFilePath={activeFilePath}
              fileContent={fileContent}
              isDirty={isDirty}
              isSaving={isSaving}
              previewRevision={previewRevision}
              builderMessages={activeProject ? chatByProject[activeProject.id] || [] : []}
              modelChoice={modelChoice}
              vpsMetrics={vpsMetrics}
              refreshingVpsMetrics={refreshingVpsMetrics}
              permissions={permissions}
              getIdToken={getIdToken}
              onSelectProjectId={(id) => {
                setActiveProjectId(id);
                setPreviewRevision((r) => r + 1);
              }}
              onChangeModelChoice={handleChangeModelChoice}
              onSelectFile={(path) => activeProject && void loadFileContent(activeProject.id, path)}
              onChangeContent={setFileContent}
              onSaveFile={handleSaveFile}
              onCreateFile={handleCreateFile}
              onDeleteFile={handleDeleteFile}
              onRefreshWorkspace={() =>
                activeProject ? refreshWorkspaceFiles(activeProject.id) : Promise.resolve()
              }
              onReloadPreview={() => setPreviewRevision((r) => r + 1)}
              onAppendBuilderMessage={appendBuilderMessage}
              onUpdateBuilderMessage={updateBuilderMessage}
              onProjectUpdated={handleProjectUpdated}
              onCreateProject={handleCreateProject}
              onDeleteProject={handleDeleteProject}
              onToggleHideProject={handleToggleHideProject}
              onEditProjectIdentity={(p) => setIdentityEditingProject(p)}
              onTestProjectInKidney={handleOpenKidneyForApp}
              onRefreshVpsMetrics={() => fetchVpsMetrics(activeProject?.id, true)}
              onReportVpsMetrics={handleReportVpsMetrics}
              onGrantPermission={handleGrantPermission}
              onRevokePermission={handleRevokePermission}
              onUsageUpdated={handleUsageStreamUpdate}
              onModelLimitReached={(p) => setModelLimitPrompt(p)}
            />
          )}
        </>
      )}

      {/* Upper Bottom Running Bar: Connected & Linked Apps (ChatGPT + Workspace + Linked Apps) + Link App Button */}
      <div
        aria-label="Connected and linked applications"
        className="h-8 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0C1324] flex items-center shrink-0 select-none"
      >
        <div className="flex-1 min-w-0 overflow-hidden">
          <div className="apps-marquee-track text-xs font-mono">
            {[0, 1].map((halfIdx) => (
              <div
                key={halfIdx}
                aria-hidden={halfIdx === 1}
                className="flex items-center whitespace-nowrap shrink-0"
              >
                {[0, 1].map((repIdx) => (
                  <div key={repIdx} className="flex items-center gap-7 px-6 shrink-0">
                    {connectedAppsTickerItems.map((item) => (
                      <span
                        key={`${halfIdx}-${repIdx}-${item.id}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {item.label}
                        </span>
                        <span className="text-slate-400 dark:text-slate-600">-</span>
                        <span
                          className={
                            item.healthy
                              ? 'text-blue-600 dark:text-blue-400 font-medium'
                              : 'text-amber-600 dark:text-amber-400 font-medium'
                          }
                        >
                          {item.state}
                        </span>
                        <span aria-hidden="true" className="ml-5 text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLinkAppsModalOpen(true)}
          className="h-full px-3 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:bg-blue-50 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" />
          <span>Link App</span>
        </button>
      </div>

      {/* Lower Bottom Running Bar: Core Infrastructure Status + Verify & Restart Controls */}
      <footer
        aria-label="Service connection status"
        className="h-8 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center shrink-0 select-none safe-bottom"
      >
        <button
          type="button"
          onClick={() => setConnectionsModalOpen(true)}
          title="Open Connection Verification & Restart Center"
          className="flex-1 min-w-0 h-full overflow-hidden flex items-center text-left cursor-pointer focus:outline-none"
        >
          <div className="status-marquee-track text-xs font-mono">
            {[0, 1].map((halfIdx) => (
              <div
                key={halfIdx}
                aria-hidden={halfIdx === 1}
                className="flex items-center whitespace-nowrap shrink-0"
              >
                {[0, 1].map((repIdx) => (
                  <div key={repIdx} className="flex items-center gap-8 px-6 shrink-0">
                    {coreServicesTickerItems.map((item) => (
                      <span
                        key={`${halfIdx}-${repIdx}-${item.id}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                        <span className="text-slate-400 dark:text-slate-600">-</span>
                        <span
                          className={`font-medium ${
                            item.state === 'connected'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.state === 'degraded' || item.state === 'unconfigured'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {item.stateLabel}
                        </span>
                        <span aria-hidden="true" className="ml-6 text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </button>

        <div className="h-full flex items-center border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shrink-0">
          <button
            type="button"
            disabled={verifyingConnections || restartingConnections}
            onClick={() => void handleVerifyConnections()}
            title="Verify Gemini, Google AI Studio, Antigravity, GitHub, VPS, ChatGPT, and linked apps"
            className="h-full px-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap transition-colors cursor-pointer"
          >
            {verifyingConnections ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : (
              <RefreshCw className="w-3 h-3 shrink-0" />
            )}
            <span>{verifyingConnections ? 'Verifying...' : 'Verify'}</span>
          </button>
          <span className="h-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
          <button
            type="button"
            disabled={verifyingConnections || restartingConnections}
            onClick={() => void handleRestartConnections()}
            title="Restart and re-verify all connections"
            className="h-full px-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap transition-colors cursor-pointer"
          >
            {restartingConnections ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : (
              <RotateCcw className="w-3 h-3 shrink-0" />
            )}
            <span>{restartingConnections ? 'Restarting...' : 'Restart'}</span>
          </button>
        </div>
      </footer>

      {/* Modals & Offline Banner */}
      {userIsAdmin && (
        <AdminApprovalsModal
          open={approvalsModalOpen}
          adminEmail={ADMIN_EMAIL}
          requests={allAccessRequests}
          onClose={() => setApprovalsModalOpen(false)}
          onUpdateStatus={(uid, status: UserApprovalStatus, role) =>
            setUserApprovalStatus(uid, status, user.email || ADMIN_EMAIL, role)
          }
        />
      )}

      <ConnectionsModal
        open={connectionsModalOpen}
        snapshot={connectionsSnapshot}
        workspaceConnected={Boolean(accessToken)}
        verifying={verifyingConnections}
        restarting={restartingConnections}
        onClose={() => setConnectionsModalOpen(false)}
        onVerify={handleVerifyConnections}
        onRestart={handleRestartConnections}
        onOpenLinkApps={() => setLinkAppsModalOpen(true)}
      />

      <LinkAppsModal
        open={linkAppsModalOpen}
        linkedApps={linkedApps}
        catalog={appCatalog}
        onClose={() => setLinkAppsModalOpen(false)}
        onRefresh={fetchLinkedApps}
        onConnectCatalogApp={handleConnectCatalogApp}
        onConnectCustomApp={handleConnectCustomApp}
        onLinkAppByUrl={handleLinkAppByUrl}
        onResyncApp={handleResyncLinkedApp}
        onRemoveApp={handleRemoveLinkedApp}
      />

      {identityEditingProject && (
        <AppIdentityModal
          project={identityEditingProject}
          onClose={() => setIdentityEditingProject(null)}
          onSaved={(updated) => {
            handleProjectUpdated(updated);
            setIdentityEditingProject(null);
          }}
        />
      )}

      <ScreenshotModal
        open={screenshotModalOpen}
        activeTab={activeTab}
        activeProject={activeProject}
        projectsCount={visibleProjects.length}
        tokenUsage={tokenUsage}
        permissions={permissions}
        onClose={() => setScreenshotModalOpen(false)}
        onAttachToChat={(att) => {
          setPendingChatScreenshot(att);
          setActiveTab('genie');
        }}
        onPermissionsUpdated={(updated) => setPermissions(updated)}
      />

      <OfflineIndicator />
    </div>
  );
}
