import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import dotenv from 'dotenv';
import express from 'express';
import type {
  AppAvatar,
  AssistantMessage,
  AuditCategory,
  AuditSeverity,
  BuildStatus,
  ChatInputAttachment,
  DnsRecordType,
  ExportDeployTarget,
  GenieMode,
  ModelSelectionMode,
  PetSpecies,
  QuotaMode,
  SkillCategory,
  SkillIconTheme,
  ThinkingDepth,
} from './src/types/studio.ts';
import {
  getAuditLogs,
  getCheckpointSchedulerState,
  getFromServerCache,
  getServerCacheSummary,
  invalidateServerCache,
  listCheckpoints,
  recordAuditLog,
  restoreToCheckpoint,
  runCheckpointSweep,
  setInServerCache,
  setServerCacheEnabled,
  startCheckpointScheduler,
  updateCheckpointConfig,
} from './server/auditAndCheckpoints.ts';
import {
  clearMasterSsoSession,
  establishOrSyncMasterSsoSession,
  getMasterSsoPublicStatus,
  getVerifiedRequestUser,
  requireVerifiedAdmin,
  requireVerifiedUser,
} from './server/authGuard.ts';
import { verifyChatGptIntegration } from './server/chatgpt.ts';
import {
  getCachedOrLiveConnections,
  verifyAllConnections,
} from './server/connections.ts';
import { fetchDhanAccountSnapshot, verifyDhanConnection } from './server/dhan.ts';
import {
  addDnsRecord,
  deleteDnsRecord,
  exportBindZoneFile,
  getDnsQueryLogs,
  getDnsRecords,
  getDnsServerStatus,
  getDuckDnsStatus,
  resolveDnsQuery,
  restartDnsServer,
  startDnsServer,
  stopDnsServer,
  syncAppDnsRecords,
  syncDuckDnsDomain,
  updateDnsZoneConfig,
} from './server/dnsServer.ts';
import {
  analyzeProjectSkill,
  generateCommitMessage,
  runBuilderAgentTurn,
  runParentGenieTurn,
} from './server/gemini.ts';
import {
  buildApprovedChildExportArchive,
  createExportApprovalRequest,
  downloadHeartFromGithub,
  downloadHeartLocalMainBundle,
  getHeartRepoConfigPublic,
  listChildSubbranchStatuses,
  listExportApprovalRequests,
  publishHeartToNewGithubRepo,
  reviewExportApprovalRequest,
  syncAllChildSubbranches,
  syncChildAppSubbranch,
  updateHeartRepoConfig,
  verifyHeartGithubRepo,
} from './server/heartRepo.ts';
import { createLiveVoiceServer } from './server/liveVoice.ts';
import {
  deleteQaRun,
  isValidTesterType,
  listKidneyRuns,
  listQaRuns,
  runAllThreeTesters,
  runIntegratedTester,
  runKidneyUnifiedSuite,
  runScenarioRoughDataTester,
  runStressTester,
} from './server/testers.ts';
import { inspectExternalAppUrl, linkExistingAppByUrl } from './server/urlLinker.ts';
import {
  deployToKurohost,
  getVpsResourceMetrics,
  probeKurohostVps,
  pushProjectToGithub,
  saveReportedVpsMetrics,
  scaffoldKurohostFiles,
  verifyGithubRepo,
} from './server/kurohost.ts';
import {
  clearModelCooldown,
  getUsageSnapshot,
  resetUsageCounters,
  updateUsageBudget,
} from './server/usageTracker.ts';
import {
  ADMIN_EMAIL,
  attemptMobileAppSync,
  deleteChildChat,
  getChildChatMessages,
  getDailyTimer,
  getMobileSyncCatalog,
  getNetworkUsageSnapshot,
  getPermissions,
  getSyncedMobileApps,
  grantAllPermissions,
  grantPermission,
  heartbeatDailyTimer,
  isAdminEmail,
  isValidPermissionKey,
  recordNetworkTraffic,
  removeSyncedMobileApp,
  resetDailyTimer,
  resetNetworkUsage,
  resyncMobileApp,
  revokePermission,
  saveChildChatMessages,
} from './server/wisleeStore.ts';
import {
  commitProjectChanges,
  createProject,
  deleteProject,
  deleteProjectFile,
  getGitDiff,
  getGitStatus,
  getProjectDir,
  getProjectInternal,
  listProjectFiles,
  listProjects,
  readProjectFile,
  recordSkillUsage,
  rollbackToCommit,
  safeResolveProjectFile,
  switchGitBranch,
  toPublicProject,
  updateProjectIdentity,
  updateProjectInternal,
  updateProjectSkill,
  writeProjectFile,
} from './server/workspace.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};

function normalizeModelSelection(raw: unknown): ModelSelectionMode {
  if (
    raw === 'auto' ||
    raw === 'gemini-3.1-flash-lite' ||
    raw === 'gemini-4-hydrogen' ||
    raw === 'gemini-4-neon' ||
    raw === 'gemini-4-carbon' ||
    raw === 'gemini-4-argon'
  ) {
    return raw;
  }
  return 'auto';
}

function formatApiError(err: unknown): { status: number; message: string } {
  const statusCode =
    err && typeof err === 'object' && 'statusCode' in err && typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : undefined;
  const msg = err instanceof Error ? err.message : String(err);
  if (statusCode === 401 || statusCode === 403) {
    return { status: statusCode, message: msg };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API key rejected or missing. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Gemini rate limit reached. Wait a moment or switch to Gemini 3.1 Flash Lite.',
    };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.toLowerCase().includes('high demand')) {
    return {
      status: 503,
      message:
        'Gemini is temporarily experiencing high demand (503 UNAVAILABLE). Automatic retries and fallback are active — please retry in a moment or switch to Gemini 3.1 Flash Lite.',
    };
  }
  if (msg.includes('not found')) {
    return { status: 404, message: msg };
  }
  return { status: statusCode || 400, message: msg };
}

// Deterministic incompressible buffer for real download speed probe (256 KB)
const SPEEDTEST_BUFFER = Buffer.alloc(256 * 1024);
for (let i = 0; i < SPEEDTEST_BUFFER.length; i++) {
  SPEEDTEST_BUFFER[i] = (i * 31 + 17) & 0xff;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.text({ type: 'text/plain', limit: '256kb' }));

  // Enable camera, microphone, geolocation, display-capture, and clipboard permissions across parent & child app frames
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=*, microphone=*, geolocation=*, display-capture=*, clipboard-read=*, clipboard-write=*, fullscreen=*'
    );
    next();
  });

  // Real HTTP Internet Data Usage Middleware (tracks bytes in & out across API + Preview traffic)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') && !req.path.startsWith('/preview/')) {
      next();
      return;
    }
    const reqBytes = Number(req.headers['content-length'] || 0) + Buffer.byteLength(req.originalUrl || '');
    let resBytes = 0;
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...args: unknown[]) => {
      if (chunk) {
        resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      }
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      if (chunk && typeof chunk !== 'function') {
        resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
      }
      return (origEnd as (...a: unknown[]) => typeof res)(chunk, ...args);
    }) as typeof res.end;

    res.on('finish', () => {
      recordNetworkTraffic(reqBytes, resBytes);
    });
    next();
  });

  // Wislee de Genie: Daily Usage Hours Timer (resets at end of day)
  app.get('/api/wislee/timer', (req, res) => {
    const dayKey = typeof req.query.dayKey === 'string' ? req.query.dayKey : undefined;
    res.json({ timer: getDailyTimer(dayKey) });
  });

  app.post('/api/wislee/timer/heartbeat', (req, res) => {
    const { deltaSeconds, dayKey } = (req.body || {}) as { deltaSeconds?: number; dayKey?: string };
    const timer = heartbeatDailyTimer(deltaSeconds ?? 15, dayKey);
    res.json({ timer });
  });

  app.post('/api/wislee/timer/reset', (req, res) => {
    const { dayKey } = (req.body || {}) as { dayKey?: string };
    res.json({ timer: resetDailyTimer(dayKey) });
  });

  // Bob the Genie: Master Single Sign-On (SSO) Unified Session Bridge
  app.get('/api/sso/session', async (req, res) => {
    try {
      const verifiedUser = await getVerifiedRequestUser(req).catch(() => null);
      const session = getMasterSsoPublicStatus(verifiedUser);
      res.json({ session, permissions: getPermissions(), adminEmail: ADMIN_EMAIL });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/sso/session', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const { workspaceAccessToken } = (req.body || {}) as {
        workspaceAccessToken?: string | null;
      };
      const { session, restoredWorkspaceAccessToken } = establishOrSyncMasterSsoSession(
        user,
        workspaceAccessToken
      );
      const permissions = grantAllPermissions(
        user.email,
        'Auto-granted via Bob the Genie Master Single Sign-On (SSO)'
      );
      recordAuditLog({
        category: 'security',
        severity: 'success',
        action: 'sso.master_session_active',
        actor: user.email,
        detail: `Master Single Sign-On synchronized for ${user.email} (${session.role.toUpperCase()}) across all ${session.subsystems.length} subsystems & child apps.`,
      });
      res.json({
        session,
        workspaceAccessToken: restoredWorkspaceAccessToken,
        permissions,
        adminEmail: ADMIN_EMAIL,
      });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/sso/logout', (_req, res) => {
    const prev = getMasterSsoPublicStatus();
    clearMasterSsoSession();
    if (prev.email) {
      recordAuditLog({
        category: 'security',
        severity: 'info',
        action: 'sso.master_session_ended',
        actor: prev.email,
        detail: `Master Single Sign-On session signed out for ${prev.email}.`,
      });
    }
    res.json({ ok: true, session: getMasterSsoPublicStatus(null) });
  });

  // Wislee de Genie: Remembered Access Permissions
  app.get('/api/wislee/permissions', (_req, res) => {
    res.json({ permissions: getPermissions(), adminEmail: ADMIN_EMAIL });
  });

  app.post('/api/wislee/permissions/grant', (req, res) => {
    const { key, grantedBy, note } = (req.body || {}) as {
      key?: string;
      grantedBy?: string;
      note?: string;
    };
    if (!key || !isValidPermissionKey(key)) {
      res.status(400).json({ error: 'Valid permission key is required.' });
      return;
    }
    const permissions = grantPermission(key, grantedBy || ADMIN_EMAIL, note);
    res.json({ permissions, isAdmin: isAdminEmail(grantedBy) });
  });

  app.post('/api/wislee/permissions/grant-all', (req, res) => {
    const { grantedBy, note } = (req.body || {}) as { grantedBy?: string; note?: string };
    const permissions = grantAllPermissions(grantedBy || ADMIN_EMAIL, note);
    recordAuditLog({
      category: 'security',
      severity: 'success',
      action: 'permissions.granted_all',
      actor: grantedBy || ADMIN_EMAIL,
      detail: 'Enabled all Bob the Genie workspace, GitHub, VPS, Calendar, Tasks, Web Search & Mobile Sync permissions.',
    });
    res.json({ permissions, isAdmin: isAdminEmail(grantedBy) });
  });

  app.post('/api/wislee/permissions/revoke', (req, res) => {
    const { key } = (req.body || {}) as { key?: string };
    if (!key || !isValidPermissionKey(key)) {
      res.status(400).json({ error: 'Valid permission key is required.' });
      return;
    }
    const permissions = revokePermission(key);
    res.json({ permissions });
  });

  // Wislee de Genie: Internet Data Usage & Real Live Speed Probe
  app.get('/api/wislee/network', (req, res) => {
    const dayKey = typeof req.query.dayKey === 'string' ? req.query.dayKey : undefined;
    res.json({ network: getNetworkUsageSnapshot(dayKey) });
  });

  app.post('/api/wislee/network/reset', (req, res) => {
    const { dayKey } = (req.body || {}) as { dayKey?: string };
    res.json({ network: resetNetworkUsage(dayKey) });
  });

  app.get('/api/wislee/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/wislee/speedtest', (req, res) => {
    const requestedBytes = Math.min(256 * 1024, Math.max(32 * 1024, Number(req.query.bytes) || 256 * 1024));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('Content-Length', String(requestedBytes));
    res.send(SPEEDTEST_BUFFER.subarray(0, requestedBytes));
  });

  // Wislee de Genie: Live Connection Verification & Restart (Gemini, AI Studio, Antigravity, GitHub, VPS, ChatGPT, Linked Apps)
  app.get('/api/connections/status', async (_req, res) => {
    try {
      const snapshot = await getCachedOrLiveConnections();
      res.json({ connections: snapshot });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/connections/verify', async (req, res) => {
    try {
      const { serviceId } = (req.body || {}) as { serviceId?: string };
      const snapshot = await verifyAllConnections({ restart: false, serviceId });
      res.json({ connections: snapshot });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/connections/restart', async (req, res) => {
    try {
      const { serviceId } = (req.body || {}) as { serviceId?: string };
      if (!serviceId || serviceId === 'gemini') {
        // Clear any temporary model cooldown without erasing token usage counters
        clearModelCooldown();
      }
      const snapshot = await verifyAllConnections({ restart: true, serviceId });
      res.json({ connections: snapshot });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Wislee de Genie: Mobile App Sync & Learned Integration
  app.get('/api/wislee/mobile-sync', (_req, res) => {
    res.json({
      apps: getSyncedMobileApps(),
      catalog: getMobileSyncCatalog(),
    });
  });

  app.post('/api/wislee/mobile-sync/connect', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        catalogId?: string;
        appName?: string;
        platform?: 'android' | 'ios' | 'both';
        packageOrScheme?: string;
        endpointUrl?: string;
        allowExternalSync?: boolean;
      };
      const result = await attemptMobileAppSync(body);
      if (!result.ok) {
        res.status(422).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({
        ok: false,
        appName: 'Mobile App',
        errorTitle: 'Mobile App Sync Failed',
        errorMessage: e.message,
      });
    }
  });

  app.post('/api/wislee/mobile-sync/:id/resync', (req, res) => {
    try {
      const apps = resyncMobileApp(req.params.id);
      res.json({ ok: true, apps });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  app.delete('/api/wislee/mobile-sync/:id', (req, res) => {
    try {
      const apps = removeSyncedMobileApp(req.params.id);
      res.json({ ok: true, apps });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // ChatGPT / OpenAI Live Integration Verification
  app.get('/api/integrations/chatgpt/verify', async (_req, res) => {
    const result = await verifyChatGptIntegration();
    res.json({ chatgpt: result });
  });

  app.post('/api/integrations/chatgpt/verify', async (_req, res) => {
    const result = await verifyChatGptIntegration();
    res.json({ chatgpt: result });
  });

  // Token Usage & Quota Management
  app.get('/api/usage', (_req, res) => {
    res.json({ usage: getUsageSnapshot() });
  });

  app.patch('/api/usage/budget', (req, res) => {
    try {
      const { dailyBudget, rpmLimit, quotaMode, preferredModel, higherModelLimit } = req.body as {
        dailyBudget?: number;
        rpmLimit?: number;
        quotaMode?: QuotaMode;
        preferredModel?: ModelSelectionMode;
        higherModelLimit?: number;
      };
      const usage = updateUsageBudget(dailyBudget, rpmLimit, quotaMode, preferredModel, higherModelLimit);
      res.json({ usage });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/usage/reset', (_req, res) => {
    const usage = resetUsageCounters();
    res.json({ usage });
  });

  // VPS Host Server Storage & Memory Utilization
  app.get('/api/kurohost/metrics', async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
      const forceProbe = req.query.probe === '1' || req.query.probe === 'true';
      const appOrigin = `${req.protocol}://${req.get('host')}`;
      const metrics = await getVpsResourceMetrics({ projectId, forceProbe, appOrigin });
      res.json({ metrics });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/kurohost/metrics/refresh', async (req, res) => {
    try {
      const body = (req.body || {}) as { projectId?: string };
      const appOrigin = `${req.protocol}://${req.get('host')}`;
      const metrics = await getVpsResourceMetrics({
        projectId: body.projectId,
        forceProbe: true,
        appOrigin,
      });
      res.json({ metrics });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/kurohost/metrics/report', async (req, res) => {
    try {
      const appOrigin = `${req.protocol}://${req.get('host')}`;
      if (typeof req.body === 'string') {
        const metrics = await saveReportedVpsMetrics({ rawText: req.body, appOrigin });
        res.json({ metrics });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const metrics = await saveReportedVpsMetrics({
        rawText: typeof body.rawText === 'string' ? body.rawText : undefined,
        hostAlias: typeof body.hostAlias === 'string' ? body.hostAlias : undefined,
        host: typeof body.host === 'string' ? body.host : undefined,
        storageTotalBytes: typeof body.storageTotalBytes === 'number' ? body.storageTotalBytes : undefined,
        storageUsedBytes: typeof body.storageUsedBytes === 'number' ? body.storageUsedBytes : undefined,
        storageFreeBytes: typeof body.storageFreeBytes === 'number' ? body.storageFreeBytes : undefined,
        memoryTotalBytes: typeof body.memoryTotalBytes === 'number' ? body.memoryTotalBytes : undefined,
        memoryUsedBytes: typeof body.memoryUsedBytes === 'number' ? body.memoryUsedBytes : undefined,
        memoryFreeBytes: typeof body.memoryFreeBytes === 'number' ? body.memoryFreeBytes : undefined,
        cpuCores: typeof body.cpuCores === 'number' ? body.cpuCores : undefined,
        loadAvg1m: typeof body.loadAvg1m === 'number' ? body.loadAvg1m : undefined,
        uptimeSeconds: typeof body.uptimeSeconds === 'number' ? body.uptimeSeconds : undefined,
        projectId: typeof body.projectId === 'string' ? body.projectId : undefined,
        appOrigin,
      });
      res.json({ metrics });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Projects CRUD (with optional TTL server cache + audit logging + DNS sync)
  app.get('/api/projects', async (_req, res) => {
    try {
      const cached = getFromServerCache<Awaited<ReturnType<typeof listProjects>>>('projects:list');
      if (cached) {
        res.json({ projects: cached, cached: true });
        return;
      }
      const projects = await listProjects();
      setInServerCache('projects:list', projects, 8_000);
      res.json({ projects, cached: false });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects', async (req, res) => {
    try {
      const { name, description, template, framework } = req.body as {
        name?: string;
        description?: string;
        template?: string;
        framework?: string;
      };
      if (!name || !name.trim()) {
        res.status(400).json({ error: 'Project name is required.' });
        return;
      }
      const project = await createProject({
        name,
        description: description || 'Web application built in Bob the Genie.',
        template,
        framework,
      });
      invalidateServerCache('projects');
      await syncAppDnsRecords().catch(() => {});
      recordAuditLog({
        category: 'app',
        severity: 'success',
        action: 'app.created',
        targetId: project.id,
        targetName: project.name,
        detail: `Created child app "${project.name}" with avatar (${project.skill.avatar?.variant || 'bot'}).`,
      });
      res.status(201).json({ project });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.patch('/api/projects/:id/identity', async (req, res) => {
    try {
      const { name, description, avatar } = (req.body || {}) as {
        name?: string;
        description?: string;
        avatar?: Partial<AppAvatar>;
      };
      const project = updateProjectIdentity(req.params.id, { name, description, avatar });
      invalidateServerCache('projects');
      await syncAppDnsRecords().catch(() => {});
      recordAuditLog({
        category: 'app',
        severity: 'info',
        action: 'app.identity_updated',
        targetId: project.id,
        targetName: project.name,
        detail: `Updated app name/avatar for "${project.name}" (${project.skill.avatar?.variant || 'bot'}).`,
      });
      res.json({ project });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.delete('/api/projects/:id', async (req, res) => {
    try {
      const deletedId = req.params.id;
      deleteProject(deletedId);
      deleteChildChat(deletedId);
      invalidateServerCache('projects');
      await syncAppDnsRecords().catch(() => {});
      recordAuditLog({
        category: 'app',
        severity: 'warn',
        action: 'app.deleted',
        targetId: deletedId,
        targetName: deletedId,
        detail: `Deleted child app workspace "${deletedId}".`,
      });
      res.json({ ok: true });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Link Existing App by URL (SSRF-hardened inspection + Connected Bar / Child App option)
  app.post('/api/apps/inspect-url', async (req, res) => {
    try {
      const { url } = (req.body || {}) as { url?: string };
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'App URL is required.' });
        return;
      }
      const inspection = await inspectExternalAppUrl(url);
      res.json({ ok: true, inspection });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  app.post('/api/apps/link-url', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        url?: string;
        appName?: string;
        description?: string;
        addToConnectedBar?: boolean;
        addAsChildApp?: boolean;
      };
      if (!body.url || typeof body.url !== 'string') {
        res.status(400).json({ ok: false, error: 'A valid http:// or https:// URL is required.' });
        return;
      }
      const result = await linkExistingAppByUrl({
        url: body.url,
        appName: body.appName,
        description: body.description,
        addToConnectedBar: body.addToConnectedBar,
        addAsChildApp: body.addAsChildApp,
      });
      invalidateServerCache('projects');
      recordAuditLog({
        category: 'app',
        severity: 'success',
        action: 'app.url_linked',
        targetId: result.childProject?.id || result.linkedApp?.id,
        targetName: body.appName || result.inspection.detectedTitle,
        detail: result.message,
      });
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ ok: false, error: e.message });
    }
  });

  // 3 QA Testers (Integrated, Stress, Scenario & Rough Data)
  app.get('/api/testers/runs', (_req, res) => {
    res.json({ runs: listQaRuns() });
  });

  app.post('/api/testers/run', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        testerType?: string;
        targetId?: string;
        concurrency?: number;
        totalRequests?: number;
        includeAiScenarios?: boolean;
      };
      const testerType = body.testerType || 'integrated';
      if (!isValidTesterType(testerType)) {
        res.status(400).json({ error: 'testerType must be integrated, stress, scenario, or all.' });
        return;
      }
      const targetId = typeof body.targetId === 'string' && body.targetId.trim() ? body.targetId.trim() : 'parent';

      if (testerType === 'all') {
        const reports = await runAllThreeTesters({
          targetId,
          port: PORT,
          concurrency: body.concurrency,
          totalRequests: body.totalRequests,
          includeAiScenarios: Boolean(body.includeAiScenarios),
        });
        recordAuditLog({
          category: 'tester',
          severity: reports.some((r) => r.summary.overallStatus === 'fail') ? 'warn' : 'success',
          action: 'tester.suite_completed',
          targetId,
          targetName: reports[0]?.targetName || targetId,
          detail: `All 3 testers ran on ${reports[0]?.targetName || targetId}: ${reports
            .map((r) => `${r.testerType}=${r.summary.overallStatus.toUpperCase()}`)
            .join(', ')}.`,
        });
        res.json({ reports, runs: listQaRuns() });
        return;
      }

      const report =
        testerType === 'integrated'
          ? await runIntegratedTester({ targetId, port: PORT })
          : testerType === 'stress'
            ? await runStressTester({
                targetId,
                port: PORT,
                concurrency: body.concurrency,
                totalRequests: body.totalRequests,
              })
            : await runScenarioRoughDataTester({
                targetId,
                port: PORT,
                includeAiScenarios: Boolean(body.includeAiScenarios),
              });

      recordAuditLog({
        category: 'tester',
        severity: report.summary.overallStatus === 'fail' ? 'warn' : 'success',
        action: `tester.${testerType}_completed`,
        targetId: report.targetId,
        targetName: report.targetName,
        detail: `${testerType.toUpperCase()} tester on ${report.targetName}: ${report.summary.passed}/${report.summary.total} passed (${report.summary.overallStatus.toUpperCase()}) in ${report.durationMs}ms.`,
      });

      res.json({ report, runs: listQaRuns() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.delete('/api/testers/runs/:id', (req, res) => {
    const runs = deleteQaRun(req.params.id);
    res.json({ ok: true, runs });
  });

  // Bob the Genie DNS Server + RFC 8484 JSON DoH + DuckDNS Dynamic DNS
  app.get('/api/dns/status', (_req, res) => {
    res.json({
      status: getDnsServerStatus(),
      records: getDnsRecords(),
      logs: getDnsQueryLogs(),
      duckdns: getDuckDnsStatus(),
    });
  });

  app.post('/api/dns/duckdns/sync', async (req, res) => {
    try {
      const { subdomain, targetIp } = (req.body || {}) as {
        subdomain?: string;
        targetIp?: string;
      };
      const result = await syncDuckDnsDomain({ subdomain, targetIp });
      recordAuditLog({
        category: 'dns',
        severity: result.duckdns.lastResult === 'KO' ? 'warn' : 'success',
        action: 'dns.duckdns_synced',
        detail: result.duckdns.lastDetail || `Synced DuckDNS URL ${result.duckdns.publicUrl}.`,
      });
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/dns/start', async (_req, res) => {
    const status = await startDnsServer();
    recordAuditLog({
      category: 'dns',
      severity: status.running ? 'success' : 'error',
      action: 'dns.started',
      detail: status.running
        ? `DNS server started on ${status.bindAddress}:${status.udpPort} (zone ${status.zoneDomain}).`
        : `DNS server failed to start: ${status.lastError || 'unknown error'}.`,
    });
    res.json({ status, records: getDnsRecords(), logs: getDnsQueryLogs() });
  });

  app.post('/api/dns/stop', async (_req, res) => {
    const status = await stopDnsServer();
    recordAuditLog({
      category: 'dns',
      severity: 'warn',
      action: 'dns.stopped',
      detail: `DNS server stopped (zone ${status.zoneDomain}).`,
    });
    res.json({ status, records: getDnsRecords(), logs: getDnsQueryLogs() });
  });

  app.post('/api/dns/restart', async (_req, res) => {
    const status = await restartDnsServer();
    recordAuditLog({
      category: 'dns',
      severity: status.running ? 'success' : 'error',
      action: 'dns.restarted',
      detail: `DNS server restarted on ${status.bindAddress}:${status.udpPort}.`,
    });
    res.json({ status, records: getDnsRecords(), logs: getDnsQueryLogs() });
  });

  app.patch('/api/dns/config', async (req, res) => {
    try {
      const { zoneDomain, defaultTargetIp, upstreamResolver } = (req.body || {}) as {
        zoneDomain?: string;
        defaultTargetIp?: string;
        upstreamResolver?: string;
      };
      const status = await updateDnsZoneConfig({ zoneDomain, defaultTargetIp, upstreamResolver });
      recordAuditLog({
        category: 'dns',
        severity: 'info',
        action: 'dns.config_updated',
        detail: `DNS zone updated: ${status.zoneDomain} -> ${status.defaultTargetIp} (upstream ${status.upstreamResolver}).`,
      });
      res.json({ status, records: getDnsRecords() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/dns/records', (_req, res) => {
    res.json({ records: getDnsRecords() });
  });

  app.post('/api/dns/records', (req, res) => {
    try {
      const body = (req.body || {}) as {
        name?: string;
        type?: DnsRecordType;
        value?: string;
        ttl?: number;
        priority?: number;
        comment?: string;
      };
      if (typeof body.name !== 'string' || typeof body.value !== 'string') {
        res.status(400).json({ error: 'Record name and string value are required.' });
        return;
      }
      const record = addDnsRecord({
        name: body.name,
        type: body.type || 'A',
        value: body.value,
        ttl: body.ttl,
        priority: body.priority,
        comment: body.comment,
      });
      recordAuditLog({
        category: 'dns',
        severity: 'success',
        action: 'dns.record_added',
        detail: `Added ${record.type} record ${record.name} -> ${record.value} (TTL ${record.ttl}s).`,
      });
      res.status(201).json({ record, records: getDnsRecords(), status: getDnsServerStatus() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.delete('/api/dns/records/:id', (req, res) => {
    try {
      const records = deleteDnsRecord(req.params.id);
      recordAuditLog({
        category: 'dns',
        severity: 'warn',
        action: 'dns.record_deleted',
        detail: `Deleted DNS record ${req.params.id}.`,
      });
      res.json({ ok: true, records, status: getDnsServerStatus() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/dns/sync-apps', async (_req, res) => {
    const records = await syncAppDnsRecords();
    recordAuditLog({
      category: 'dns',
      severity: 'info',
      action: 'dns.apps_synced',
      detail: `Synchronized DNS records for all child & linked apps (${records.length} total records).`,
    });
    res.json({ records, status: getDnsServerStatus() });
  });

  app.post('/api/dns/resolve', async (req, res) => {
    try {
      const { name, type, viaUdpLoopback } = (req.body || {}) as {
        name?: string;
        type?: string;
        viaUdpLoopback?: boolean;
      };
      if (!name || typeof name !== 'string') {
        res.status(400).json({ error: 'Domain name is required.' });
        return;
      }
      const result = await resolveDnsQuery(name, type || 'A', {
        viaUdpLoopback: Boolean(viaUdpLoopback),
        protocol: 'api',
        clientAddress: req.ip || '127.0.0.1',
      });
      res.json({ result, status: getDnsServerStatus(), logs: getDnsQueryLogs() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/dns/zone-file', (_req, res) => {
    const zoneText = exportBindZoneFile();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(zoneText);
  });

  // RFC 8484 JSON DNS-over-HTTPS (DoH) endpoint
  app.get('/dns-query', async (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name : '';
    const type = typeof req.query.type === 'string' ? req.query.type : 'A';
    if (!name) {
      res.status(400).json({ error: 'Missing ?name= query parameter.' });
      return;
    }
    const result = await resolveDnsQuery(name, type, {
      protocol: 'doh',
      clientAddress: req.ip || '127.0.0.1',
    });
    const statusMap: Record<string, number> = {
      NOERROR: 0,
      FORMERR: 1,
      SERVFAIL: 2,
      NXDOMAIN: 3,
      NOTIMP: 4,
      REFUSED: 5,
    };
    res.setHeader('Content-Type', 'application/dns-json');
    res.json({
      Status: statusMap[result.rcode] ?? 0,
      TC: false,
      RD: true,
      RA: true,
      AD: false,
      CD: false,
      Question: [{ name: result.qname, type: result.qtype }],
      Answer: result.answers.map((a) => ({
        name: a.name,
        type: a.type,
        TTL: a.ttl,
        data: a.data,
      })),
      Comment: `Resolved by Bob the Genie DNS (${result.source}, ${result.latencyMs}ms)`,
    });
  });

  // Audit Logs, Server Cache & Regular-Interval Checkpoint Commits
  app.get('/api/audit/logs', (req, res) => {
    const logs = getAuditLogs({
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({
      logs,
      cache: getServerCacheSummary(),
      checkpoints: listCheckpoints(),
      scheduler: getCheckpointSchedulerState(),
    });
  });

  app.post('/api/audit/event', (req, res) => {
    const body = (req.body || {}) as {
      category?: AuditCategory;
      severity?: AuditSeverity;
      action?: string;
      actor?: string;
      targetId?: string;
      targetName?: string;
      detail?: string;
    };
    if (!body.action || !body.detail) {
      res.status(400).json({ error: 'action and detail are required.' });
      return;
    }
    const entry = recordAuditLog({
      category: body.category || 'system',
      severity: body.severity || 'info',
      action: String(body.action),
      actor: body.actor,
      targetId: body.targetId,
      targetName: body.targetName,
      detail: String(body.detail),
    });
    res.status(201).json({ entry });
  });

  app.get('/api/cache/status', (_req, res) => {
    res.json({ cache: getServerCacheSummary() });
  });

  app.patch('/api/cache/config', (req, res) => {
    const { enabled } = (req.body || {}) as { enabled?: boolean };
    const cache = setServerCacheEnabled(Boolean(enabled));
    res.json({ cache });
  });

  app.post('/api/cache/clear', (_req, res) => {
    invalidateServerCache();
    recordAuditLog({
      category: 'cache',
      severity: 'info',
      action: 'cache.cleared',
      detail: 'Cleared server response cache manually.',
    });
    res.json({ cache: getServerCacheSummary() });
  });

  app.get('/api/checkpoints', (_req, res) => {
    res.json({
      checkpoints: listCheckpoints(),
      scheduler: getCheckpointSchedulerState(),
    });
  });

  app.post('/api/checkpoints/run', async (req, res) => {
    try {
      const { projectId, actor } = (req.body || {}) as { projectId?: string; actor?: string };
      const result = await runCheckpointSweep('manual', { projectId, actor });
      res.json({
        ...result,
        checkpoints: listCheckpoints(),
      });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.patch('/api/checkpoints/config', (req, res) => {
    const { enabled, intervalMinutes, actor } = (req.body || {}) as {
      enabled?: boolean;
      intervalMinutes?: number;
      actor?: string;
    };
    const scheduler = updateCheckpointConfig({ enabled, intervalMinutes, actor });
    res.json({ scheduler });
  });

  app.post('/api/checkpoints/:id/restore', async (req, res) => {
    try {
      const { actor } = (req.body || {}) as { actor?: string };
      const result = await restoreToCheckpoint(req.params.id, actor);
      res.json({
        ...result,
        checkpoints: listCheckpoints(),
        scheduler: getCheckpointSchedulerState(),
      });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Per-Child Remembered Chat History
  app.get('/api/projects/:id/chat', (req, res) => {
    try {
      const messages = getChildChatMessages(req.params.id);
      res.json({ messages });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.put('/api/projects/:id/chat', (req, res) => {
    try {
      const { messages } = (req.body || {}) as { messages?: AssistantMessage[] };
      if (!Array.isArray(messages)) {
        res.status(400).json({ error: 'messages array is required.' });
        return;
      }
      const saved = saveChildChatMessages(req.params.id, messages);
      res.json({ messages: saved });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Workspace Files
  app.get('/api/projects/:id/files', (req, res) => {
    try {
      const files = listProjectFiles(req.params.id);
      res.json({ files });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/projects/:id/file', (req, res) => {
    try {
      const filePath = String(req.query.path || '');
      const content = readProjectFile(req.params.id, filePath);
      res.json({ path: filePath, content });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.put('/api/projects/:id/file', (req, res) => {
    try {
      const { path: filePath, content } = req.body as { path?: string; content?: string };
      if (!filePath || typeof content !== 'string') {
        res.status(400).json({ error: 'Both path and content are required.' });
        return;
      }
      const entry = writeProjectFile(req.params.id, filePath, content);
      res.json({ file: entry });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.delete('/api/projects/:id/file', (req, res) => {
    try {
      const filePath = String(req.query.path || '');
      deleteProjectFile(req.params.id, filePath);
      res.json({ ok: true });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Gemini Assistant SSE Streaming Agent
  app.post('/api/projects/:id/assistant/stream', async (req, res) => {
    const { prompt, history, model, thinkingDepth, enableWebSearch } = req.body as {
      prompt?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      model?: ModelSelectionMode;
      thinkingDepth?: ThinkingDepth;
      enableWebSearch?: boolean;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const resolvedRequestedModel: ModelSelectionMode = normalizeModelSelection(model);

    try {
      await runBuilderAgentTurn({
        projectId: req.params.id,
        prompt: prompt.trim(),
        history: Array.isArray(history) ? history : [],
        model: resolvedRequestedModel,
        thinkingDepth: thinkingDepth || 'HIGH',
        enableWebSearch: Boolean(enableWebSearch),
        onEvent: (ev) => sendEvent(ev.type, ev.data),
      });
    } catch (err) {
      const e = formatApiError(err);
      sendEvent('error', { message: e.message });
    } finally {
      res.end();
    }
  });

  // Parent Genie SSE Orchestrator (Bob — Live Chat Mode vs App Building Mode + Multimodal Camera/Upload/Voice Inputs)
  app.post('/api/genie/stream', async (req, res) => {
    const {
      prompt,
      attachments,
      history,
      model,
      thinkingDepth,
      enableWebSearch,
      childProjectId,
      userEmail,
      genieMode,
    } = req.body as {
      prompt?: string;
      attachments?: ChatInputAttachment[];
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      model?: ModelSelectionMode;
      thinkingDepth?: ThinkingDepth;
      enableWebSearch?: boolean;
      childProjectId?: string;
      userEmail?: string;
      genieMode?: GenieMode;
    };

    const safeAttachments: ChatInputAttachment[] = Array.isArray(attachments)
      ? attachments.slice(0, 5)
      : [];
    const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : '';

    if (!trimmedPrompt && safeAttachments.length === 0) {
      res.status(400).json({ error: 'Prompt text or an attachment (camera, document, or voice audio) is required.' });
      return;
    }

    const resolvedMode: GenieMode = genieMode === 'chat' ? 'chat' : 'build';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const resolvedRequestedModel: ModelSelectionMode = normalizeModelSelection(model);

    recordAuditLog({
      category: 'chat',
      severity: 'info',
      action: resolvedMode === 'chat' ? 'bob.live_chat_turn' : 'bob.app_build_turn',
      actor: userEmail || 'User',
      targetId: childProjectId || undefined,
      detail: `[${resolvedMode === 'chat' ? 'Live Chat' : 'App Build'}${safeAttachments.length ? ` · ${safeAttachments.length} attachment(s)` : ''}] ${(trimmedPrompt || safeAttachments.map((a) => a.name).join(', ')).slice(0, 140)}`,
    });

    try {
      await runParentGenieTurn({
        prompt: trimmedPrompt,
        attachments: safeAttachments,
        history: Array.isArray(history) ? history : [],
        model: resolvedRequestedModel,
        thinkingDepth: thinkingDepth || 'HIGH',
        enableWebSearch: Boolean(enableWebSearch),
        childProjectId: typeof childProjectId === 'string' && childProjectId.trim() ? childProjectId.trim() : undefined,
        userEmail: typeof userEmail === 'string' ? userEmail.trim() : undefined,
        genieMode: resolvedMode,
        onEvent: (ev) => {
          if (ev.type === 'projects_changed') {
            invalidateServerCache('projects');
            void syncAppDnsRecords().catch(() => {});
          }
          sendEvent(ev.type, ev.data);
        },
      });
    } catch (err) {
      const e = formatApiError(err);
      sendEvent('error', { message: e.message });
    } finally {
      res.end();
    }
  });

  // Child App Skill Memory Management
  app.patch('/api/projects/:id/skill', (req, res) => {
    try {
      const body = req.body as Partial<{
        category: SkillCategory;
        summary: string;
        capabilities: string[];
        triggers: string[];
        endpoints: string[];
        enabled: boolean;
        pinned: boolean;
        buildStatus: BuildStatus;
        petSpecies: PetSpecies;
        petName: string;
        iconTheme: SkillIconTheme;
        isSystemHidden: boolean;
        userHidden: boolean;
        lastChatSnippet: string;
      }>;
      const project = updateProjectSkill(req.params.id, body);
      res.json({ project });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/skill/analyze', async (req, res) => {
    try {
      const project = await analyzeProjectSkill(req.params.id);
      res.json({ project });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/skill/launch', (req, res) => {
    try {
      const project = recordSkillUsage(req.params.id);
      res.json({
        project,
        launch: {
          projectId: project.id,
          projectName: project.name,
          route: `/preview/${project.id}/`,
        },
      });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Git Version Control
  app.get('/api/projects/:id/git/status', async (req, res) => {
    try {
      const status = await getGitStatus(req.params.id);
      res.json(status);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/projects/:id/git/diff', async (req, res) => {
    try {
      const sha = typeof req.query.sha === 'string' ? req.query.sha : undefined;
      const diff = await getGitDiff(req.params.id, sha);
      res.json({ diff });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/git/commit', async (req, res) => {
    try {
      const { message, autoGenerate } = req.body as { message?: string; autoGenerate?: boolean };
      const finalMsg =
        autoGenerate && (!message || !message.trim())
          ? await generateCommitMessage(req.params.id)
          : message || 'Update workspace files';
      const result = await commitProjectChanges(req.params.id, finalMsg);
      const status = await getGitStatus(req.params.id);
      res.json({ ...result, status });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/git/branch', async (req, res) => {
    try {
      const { branch, create } = req.body as { branch?: string; create?: boolean };
      if (!branch) {
        res.status(400).json({ error: 'Branch name is required.' });
        return;
      }
      const status = await switchGitBranch(req.params.id, branch, Boolean(create));
      res.json(status);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/git/rollback', async (req, res) => {
    try {
      const { sha } = req.body as { sha?: string };
      if (!sha) {
        res.status(400).json({ error: 'Commit SHA is required.' });
        return;
      }
      const status = await rollbackToCommit(req.params.id, sha);
      res.json(status);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // GitHub Integration
  app.post('/api/projects/:id/github/config', (req, res) => {
    try {
      const { owner, repo, branch, token, clearToken } = req.body as {
        owner?: string;
        repo?: string;
        branch?: string;
        token?: string;
        clearToken?: boolean;
      };
      const updated = updateProjectInternal(req.params.id, (p) => ({
        ...p,
        github: {
          ...p.github,
          owner: owner !== undefined ? owner.trim() : p.github.owner,
          repo: repo !== undefined ? repo.trim() : p.github.repo,
          branch: branch !== undefined ? branch.trim() || 'main' : p.github.branch,
          token: clearToken ? undefined : token && token.trim() ? token.trim() : p.github.token,
        },
      }));
      res.json({ project: toPublicProject(updated) });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/github/verify', async (req, res) => {
    try {
      const project = getProjectInternal(req.params.id);
      const { owner, repo, token } = req.body as { owner?: string; repo?: string; token?: string };
      const result = await verifyGithubRepo(
        owner ?? project.github.owner,
        repo ?? project.github.repo,
        token ?? project.github.token
      );
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/github/push', async (req, res) => {
    try {
      const { branch } = req.body as { branch?: string };
      const result = await pushProjectToGithub(req.params.id, branch);
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Kurohost VPS Orchestration
  app.post('/api/projects/:id/kurohost/config', (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const updated = updateProjectInternal(req.params.id, (p) => ({
        ...p,
        kurohost: {
          ...p.kurohost,
          hostAlias: typeof body.hostAlias === 'string' ? body.hostAlias.trim() : p.kurohost.hostAlias,
          host: typeof body.host === 'string' ? body.host.trim() : p.kurohost.host,
          sshPort: typeof body.sshPort === 'number' ? body.sshPort : Number(body.sshPort) || p.kurohost.sshPort,
          sshUser: typeof body.sshUser === 'string' ? body.sshUser.trim() : p.kurohost.sshUser,
          identityFilePath:
            typeof body.identityFilePath === 'string' ? body.identityFilePath.trim() : p.kurohost.identityFilePath,
          appDir: typeof body.appDir === 'string' ? body.appDir.trim() : p.kurohost.appDir,
          domain: typeof body.domain === 'string' ? body.domain.trim() : p.kurohost.domain,
          appPort: typeof body.appPort === 'number' ? body.appPort : Number(body.appPort) || p.kurohost.appPort,
          processManager:
            body.processManager === 'pm2' || body.processManager === 'systemd' || body.processManager === 'docker'
              ? body.processManager
              : p.kurohost.processManager,
          deployMethod:
            body.deployMethod === 'webhook' ||
            body.deployMethod === 'ssh-rsync' ||
            body.deployMethod === 'github-actions'
              ? body.deployMethod
              : p.kurohost.deployMethod,
          deployWebhookUrl:
            typeof body.deployWebhookUrl === 'string' ? body.deployWebhookUrl.trim() : p.kurohost.deployWebhookUrl,
          deploySecret: body.clearSecret
            ? undefined
            : typeof body.deploySecret === 'string' && body.deploySecret.trim()
              ? body.deploySecret.trim()
              : p.kurohost.deploySecret,
        },
      }));
      res.json({ project: toPublicProject(updated) });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/kurohost/probe', async (req, res) => {
    try {
      const result = await probeKurohostVps(req.params.id);
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/kurohost/scaffold', (req, res) => {
    try {
      const result = scaffoldKurohostFiles(req.params.id);
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/projects/:id/kurohost/deploy', async (req, res) => {
    try {
      const { commitMessage, pushGithubFirst } = req.body as {
        commitMessage?: string;
        pushGithubFirst?: boolean;
      };
      const result = await deployToKurohost(req.params.id, { commitMessage, pushGithubFirst });
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // The Kidney: Unified 3-Tester Token-Efficient Suite (Integrated + Stress + Scenario Rough Data working together as one)
  app.get('/api/kidney/runs', (_req, res) => {
    res.json({ runs: listKidneyRuns() });
  });

  app.post('/api/kidney/run', async (req, res) => {
    try {
      const { targetId, concurrency, totalRequests, includeAiScenarios } = (req.body || {}) as {
        targetId?: string;
        concurrency?: number;
        totalRequests?: number;
        includeAiScenarios?: boolean;
      };
      const report = await runKidneyUnifiedSuite({
        targetId: typeof targetId === 'string' && targetId.trim() ? targetId.trim() : 'parent',
        port: PORT,
        concurrency: typeof concurrency === 'number' ? concurrency : undefined,
        totalRequests: typeof totalRequests === 'number' ? totalRequests : undefined,
        includeAiScenarios: Boolean(includeAiScenarios),
      });
      recordAuditLog({
        category: 'tester',
        severity: report.overallStatus === 'fail' ? 'error' : report.overallStatus === 'warn' ? 'warn' : 'success',
        action: 'kidney.unified_run',
        targetId: report.targetId,
        targetName: report.targetName,
        detail: `Tester tested ${report.targetName} (${report.summary.passed}/${report.summary.totalChecks} passed · ${report.tokensConsumed} tokens · ${report.durationMs}ms).`,
      });
      res.json({ report, runs: listKidneyRuns() });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // The Heart GitHub Repository (main) + Child App Subbranches (apps/*) + Admin-Approved Exports
  app.get('/api/heart/repo/status', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const subbranches = await listChildSubbranchStatuses();
      const exportRequests = listExportApprovalRequests({
        requesterEmail: user.email,
        isAdmin: user.isAdmin,
      });
      res.json({
        config: getHeartRepoConfigPublic(),
        subbranches,
        exportRequests,
        isAdmin: user.isAdmin,
      });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/repo/config', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const body = (req.body || {}) as {
        owner?: string;
        repo?: string;
        mainBranch?: string;
        childBranchPrefix?: string;
        token?: string;
        clearToken?: boolean;
      };
      const config = updateHeartRepoConfig({ ...body, actor: admin.email });
      const subbranches = await listChildSubbranchStatuses();
      res.json({ config, subbranches });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/repo/verify', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const result = await verifyHeartGithubRepo(admin.email);
      const subbranches = await listChildSubbranchStatuses();
      res.json({ ...result, subbranches });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/repo/publish', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const body = (req.body || {}) as {
        owner?: string;
        repo?: string;
        mainBranch?: string;
        childBranchPrefix?: string;
        description?: string;
        isPrivate?: boolean;
        token?: string;
        syncSubbranches?: boolean;
      };
      const result = await publishHeartToNewGithubRepo({
        ...body,
        actor: admin.email,
      });
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/heart/repo/download-github', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const { buffer, filename } = await downloadHeartFromGithub(admin.email);
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/heart/repo/download-local', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const { buffer, filename } = await downloadHeartLocalMainBundle(admin.email);
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/repo/subbranches/:projectId/sync', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const { pushToGithub } = (req.body || {}) as { pushToGithub?: boolean };
      const result = await syncChildAppSubbranch(req.params.projectId, {
        pushToGithub: pushToGithub !== false,
        actor: admin.email,
      });
      const subbranches = await listChildSubbranchStatuses();
      res.json({ ...result, subbranches });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/repo/subbranches/sync-all', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const { pushToGithub } = (req.body || {}) as { pushToGithub?: boolean };
      const result = await syncAllChildSubbranches({
        pushToGithub: pushToGithub !== false,
        actor: admin.email,
      });
      res.json(result);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/heart/exports/requests', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const requests = listExportApprovalRequests({
        requesterEmail: user.email,
        isAdmin: user.isAdmin,
      });
      res.json({ requests, isAdmin: user.isAdmin });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/exports/request', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const { projectId, targetPlatform, note } = (req.body || {}) as {
        projectId?: string;
        targetPlatform?: ExportDeployTarget;
        note?: string;
      };
      if (!projectId || typeof projectId !== 'string') {
        res.status(400).json({ error: 'projectId is required.' });
        return;
      }
      const requestRecord = createExportApprovalRequest({
        projectId,
        requesterEmail: user.email,
        requesterName: user.name,
        isAdmin: user.isAdmin,
        targetPlatform,
        note,
      });
      const requests = listExportApprovalRequests({
        requesterEmail: user.email,
        isAdmin: user.isAdmin,
      });
      res.status(201).json({ request: requestRecord, requests });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.post('/api/heart/exports/:requestId/decision', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const { decision, reviewNote } = (req.body || {}) as {
        decision?: 'approved' | 'rejected' | 'revoked';
        reviewNote?: string;
      };
      if (decision !== 'approved' && decision !== 'rejected' && decision !== 'revoked') {
        res.status(400).json({ error: 'decision must be approved, rejected, or revoked.' });
        return;
      }
      const updated = reviewExportApprovalRequest({
        requestId: req.params.requestId,
        decision,
        adminEmail: admin.email,
        reviewNote,
      });
      const requests = listExportApprovalRequests({ requesterEmail: admin.email, isAdmin: true });
      res.json({ request: updated, requests });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/heart/exports/download/:projectId', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const { buffer, filename } = await buildApprovedChildExportArchive({
        projectId: req.params.projectId,
        requesterEmail: user.email,
        isAdmin: user.isAdmin,
      });
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // DhanHQ v2 Trading Account Integration (Admin-only, server-side credentials)
  app.get('/api/dhan/status', async (req, res) => {
    try {
      await requireVerifiedAdmin(req);
      const status = await verifyDhanConnection();
      res.json({ dhan: status });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/dhan/snapshot', async (req, res) => {
    try {
      const admin = await requireVerifiedAdmin(req);
      const snapshot = await fetchDhanAccountSnapshot(admin.email);
      res.json({ snapshot });
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  app.get('/api/projects/:id/export', async (req, res) => {
    try {
      const user = await requireVerifiedUser(req);
      const { buffer, filename } = await buildApprovedChildExportArchive({
        projectId: req.params.id,
        requesterEmail: user.email,
        isAdmin: user.isAdmin,
      });
      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      const e = formatApiError(err);
      res.status(e.status).json({ error: e.message });
    }
  });

  // Live Project Preview Server (with automatic Master Single Sign-On bridge for all Child Apps)
  app.use('/preview/:id', (req, res) => {
    try {
      const projectId = req.params.id;
      const rawPath = req.path === '/' || !req.path ? 'index.html' : req.path.replace(/^\/+/, '');
      const absPath = safeResolveProjectFile(projectId, rawPath);
      if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
        res.status(404).send(`Preview file not found: ${rawPath}`);
        return;
      }
      const ext = path.extname(absPath).toLowerCase();
      res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');

      if (ext === '.html') {
        const sso = getMasterSsoPublicStatus();
        const ssoPayload = JSON.stringify({
          signedIn: sso.active,
          uid: sso.uid,
          email: sso.email,
          displayName: sso.name,
          role: sso.role,
          isAdmin: sso.isAdmin,
          workspaceConnected: sso.workspaceConnected,
          appId: projectId,
          parentTool: 'Bob the Genie',
          verifiedAt: sso.verifiedAt,
        }).replace(/</g, '\\u003c');

        const ssoBridgeScript = `<script id="bob-master-sso-bridge">
(function(){
  window.BOB_MASTER_SSO = ${ssoPayload};
  window.getBobMasterUser = function() { return window.BOB_MASTER_SSO; };
  window.addEventListener('message', function(ev) {
    if (ev && ev.data && ev.data.type === 'BOB_MASTER_SSO_SYNC' && ev.data.sso) {
      window.BOB_MASTER_SSO = ev.data.sso;
      window.dispatchEvent(new CustomEvent('bob:sso-ready', { detail: window.BOB_MASTER_SSO }));
    }
  });
  window.dispatchEvent(new CustomEvent('bob:sso-ready', { detail: window.BOB_MASTER_SSO }));
})();
</script>`;

        const htmlRaw = fs.readFileSync(absPath, 'utf-8');
        const injectedHtml = htmlRaw.includes('</head>')
          ? htmlRaw.replace('</head>', `${ssoBridgeScript}\n</head>`)
          : `${ssoBridgeScript}\n${htmlRaw}`;
        res.send(injectedHtml);
        return;
      }

      fs.createReadStream(absPath).pipe(res);
    } catch {
      res.status(404).send('Preview unavailable');
    }
  });

  if (!isProduction) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      appType: 'spa',
      plugins: [
        {
          name: 'bob-disable-vite-hmr-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  /transport\.connect\(createHMRHandler\(handleMessage\)\);/g,
                  '/* Vite HMR WebSocket disabled */'
                ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const liveVoiceServer = createLiveVoiceServer();

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bob the Genie listening on http://0.0.0.0:${PORT}`);
    void startDnsServer()
      .then((dnsStatus) => {
        console.log(
          `Bob the Genie DNS server ${dnsStatus.running ? `listening on udp://${dnsStatus.bindAddress}:${dnsStatus.udpPort} (${dnsStatus.zoneDomain})` : 'standby'}`
        );
      })
      .catch(() => {});
    const chk = startCheckpointScheduler();
    recordAuditLog({
      category: 'system',
      severity: 'success',
      action: 'system.started',
      actor: 'Bob the Genie',
      detail: `Bob the Genie server online on port ${PORT}. Auto-checkpoints ${chk.enabled ? `every ${chk.intervalMinutes}m` : 'paused'}.`,
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = req.url?.split('?')[0] || '';
    if (pathname === '/api/live-voice') {
      liveVoiceServer.handleUpgrade(req, socket, head);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start Bob the Genie server:', err);
  process.exit(1);
});
