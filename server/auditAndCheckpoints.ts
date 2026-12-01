import fs from 'node:fs';
import path from 'node:path';
import {
  commitProjectChanges,
  getGitStatus,
  listProjects,
  rollbackToCommit,
  WORKSPACES_ROOT,
} from './workspace.ts';

export type AuditCategory =
  | 'app'
  | 'chat'
  | 'tester'
  | 'dns'
  | 'checkpoint'
  | 'connection'
  | 'cache'
  | 'security'
  | 'system';

export type AuditSeverity = 'info' | 'success' | 'warn' | 'error';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  severity: AuditSeverity;
  action: string;
  actor: string;
  targetId?: string;
  targetName?: string;
  detail: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface CheckpointRecord {
  id: string;
  timestamp: string;
  trigger: 'auto' | 'manual';
  projectId: string;
  projectName: string;
  commitSha: string;
  shortSha: string;
  message: string;
  filesChanged: number;
}

export interface CheckpointSchedulerState {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  totalCheckpoints: number;
  lastResult: string;
}

export interface ServerCacheSummary {
  enabled: boolean;
  entries: number;
  hits: number;
  misses: number;
  hitRatePct: number;
  lastClearedAt: string | null;
}

const AUDIT_LOGS_FILE = path.join(WORKSPACES_ROOT, '_audit_logs.json');
const CHECKPOINTS_FILE = path.join(WORKSPACES_ROOT, '_checkpoints.json');
const CHECKPOINT_CONFIG_FILE = path.join(WORKSPACES_ROOT, '_checkpoint_config.json');

const MAX_AUDIT_LOGS = 250;
const MAX_CHECKPOINTS = 80;

interface StoredCheckpointConfig {
  enabled: boolean;
  intervalMinutes: number;
}

// In-memory TTL cache for fast state hydration & reduced redundant reads
interface CachedValue<T = unknown> {
  value: T;
  expiresAt: number;
}

const serverCache = new Map<string, CachedValue>();
let cacheEnabled = true;
let cacheHits = 0;
let cacheMisses = 0;
let cacheLastClearedAt: string | null = null;

// Checkpoint interval scheduler runtime state
let checkpointTimer: NodeJS.Timeout | null = null;
let lastCheckpointRunAt: string | null = null;
let nextCheckpointRunAt: string | null = null;
let lastCheckpointResult = 'Ready — waiting for next scheduled interval';

function ensureRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

// ============================================================================
// 1. Audit Logs (Persistent Append-Only Ring Buffer)
// ============================================================================

function readAuditLogs(): AuditLogEntry[] {
  ensureRoot();
  if (!fs.existsSync(AUDIT_LOGS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(AUDIT_LOGS_FILE, 'utf-8')) as { logs?: AuditLogEntry[] };
    return Array.isArray(parsed.logs) ? parsed.logs : [];
  } catch {
    return [];
  }
}

function writeAuditLogs(logs: AuditLogEntry[]): void {
  ensureRoot();
  fs.writeFileSync(AUDIT_LOGS_FILE, JSON.stringify({ logs: logs.slice(0, MAX_AUDIT_LOGS) }, null, 2), 'utf-8');
}

export function recordAuditLog(input: {
  category: AuditCategory;
  severity?: AuditSeverity;
  action: string;
  actor?: string;
  targetId?: string;
  targetName?: string;
  detail: string;
  metadata?: Record<string, string | number | boolean>;
}): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    category: input.category,
    severity: input.severity || 'info',
    action: input.action.slice(0, 120),
    actor: (input.actor || 'Bob the Genie').slice(0, 80),
    targetId: input.targetId?.slice(0, 80),
    targetName: input.targetName?.slice(0, 80),
    detail: input.detail.slice(0, 400),
    metadata: input.metadata,
  };
  const existing = readAuditLogs();
  existing.unshift(entry);
  writeAuditLogs(existing);
  return entry;
}

export function getAuditLogs(filter?: {
  category?: string;
  severity?: string;
  search?: string;
  limit?: number;
}): AuditLogEntry[] {
  let logs = readAuditLogs();
  if (filter?.category && filter.category !== 'all') {
    logs = logs.filter((l) => l.category === filter.category);
  }
  if (filter?.severity && filter.severity !== 'all') {
    logs = logs.filter((l) => l.severity === filter.severity);
  }
  if (filter?.search && filter.search.trim()) {
    const q = filter.search.trim().toLowerCase();
    logs = logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.detail.toLowerCase().includes(q) ||
        (l.targetName || '').toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q)
    );
  }
  const limit = Math.max(10, Math.min(250, Number(filter?.limit) || 120));
  return logs.slice(0, limit);
}

// ============================================================================
// 2. Server Cache Engine
// ============================================================================

export function getFromServerCache<T>(key: string): T | null {
  if (!cacheEnabled) {
    cacheMisses++;
    return null;
  }
  const hit = serverCache.get(key);
  if (!hit || hit.expiresAt <= Date.now()) {
    if (hit) serverCache.delete(key);
    cacheMisses++;
    return null;
  }
  cacheHits++;
  return hit.value as T;
}

export function setInServerCache<T>(key: string, value: T, ttlMs = 15_000): void {
  if (!cacheEnabled) return;
  serverCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (serverCache.size > 200) {
    const oldest = serverCache.keys().next().value;
    if (oldest) serverCache.delete(oldest);
  }
}

export function invalidateServerCache(prefix?: string): void {
  if (!prefix) {
    serverCache.clear();
    cacheLastClearedAt = new Date().toISOString();
    return;
  }
  for (const key of serverCache.keys()) {
    if (key.startsWith(prefix)) {
      serverCache.delete(key);
    }
  }
}

export function setServerCacheEnabled(enabled: boolean): ServerCacheSummary {
  cacheEnabled = enabled;
  if (!enabled) {
    serverCache.clear();
  }
  recordAuditLog({
    category: 'cache',
    severity: 'info',
    action: enabled ? 'cache.enabled' : 'cache.disabled',
    detail: enabled
      ? 'Workspace & API response caching enabled.'
      : 'Workspace & API response caching paused and cleared.',
  });
  return getServerCacheSummary();
}

export function getServerCacheSummary(): ServerCacheSummary {
  const total = cacheHits + cacheMisses;
  return {
    enabled: cacheEnabled,
    entries: serverCache.size,
    hits: cacheHits,
    misses: cacheMisses,
    hitRatePct: total > 0 ? Number(((cacheHits / total) * 100).toFixed(1)) : 100,
    lastClearedAt: cacheLastClearedAt,
  };
}

// ============================================================================
// 3. Regular Interval Auto-Checkpoint Committer
// ============================================================================

function readCheckpointConfig(): StoredCheckpointConfig {
  ensureRoot();
  if (!fs.existsSync(CHECKPOINT_CONFIG_FILE)) {
    const initial: StoredCheckpointConfig = { enabled: true, intervalMinutes: 5 };
    fs.writeFileSync(CHECKPOINT_CONFIG_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(CHECKPOINT_CONFIG_FILE, 'utf-8')) as Partial<StoredCheckpointConfig>;
    return {
      enabled: parsed.enabled !== false,
      intervalMinutes: Math.max(1, Math.min(60, Math.round(Number(parsed.intervalMinutes) || 5))),
    };
  } catch {
    return { enabled: true, intervalMinutes: 5 };
  }
}

function writeCheckpointConfig(cfg: StoredCheckpointConfig): void {
  ensureRoot();
  fs.writeFileSync(CHECKPOINT_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
}

function readCheckpoints(): CheckpointRecord[] {
  ensureRoot();
  if (!fs.existsSync(CHECKPOINTS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(CHECKPOINTS_FILE, 'utf-8')) as {
      checkpoints?: CheckpointRecord[];
    };
    return Array.isArray(parsed.checkpoints) ? parsed.checkpoints : [];
  } catch {
    return [];
  }
}

function saveCheckpoints(items: CheckpointRecord[]): void {
  ensureRoot();
  fs.writeFileSync(
    CHECKPOINTS_FILE,
    JSON.stringify({ checkpoints: items.slice(0, MAX_CHECKPOINTS) }, null, 2),
    'utf-8'
  );
}

export function listCheckpoints(): CheckpointRecord[] {
  return readCheckpoints();
}

export function getCheckpointSchedulerState(): CheckpointSchedulerState {
  const cfg = readCheckpointConfig();
  const checkpoints = readCheckpoints();
  return {
    enabled: cfg.enabled,
    intervalMinutes: cfg.intervalMinutes,
    lastRunAt: lastCheckpointRunAt,
    nextRunAt: cfg.enabled ? nextCheckpointRunAt : null,
    totalCheckpoints: checkpoints.length,
    lastResult: lastCheckpointResult,
  };
}

export async function runCheckpointSweep(
  trigger: 'auto' | 'manual',
  opts?: { projectId?: string; actor?: string }
): Promise<{
  created: CheckpointRecord[];
  scannedProjects: number;
  state: CheckpointSchedulerState;
}> {
  const startedAt = new Date().toISOString();
  lastCheckpointRunAt = startedAt;
  const projects = await listProjects().catch(() => []);
  const targets = opts?.projectId
    ? projects.filter((p) => p.id === opts.projectId)
    : projects.filter((p) => !p.skill.isSystemHidden);

  const created: CheckpointRecord[] = [];
  const existing = readCheckpoints();

  for (const proj of targets) {
    try {
      const status = await getGitStatus(proj.id);
      if (status.changes.length === 0) continue;

      const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const message =
        trigger === 'auto'
          ? `checkpoint(auto): ${stamp} UTC — ${status.changes.length} file(s) saved`
          : `checkpoint(manual): ${stamp} UTC — ${status.changes.length} file(s) saved`;

      const committed = await commitProjectChanges(proj.id, message);
      if (committed.committed) {
        const record: CheckpointRecord = {
          id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          trigger,
          projectId: proj.id,
          projectName: proj.name,
          commitSha: committed.sha,
          shortSha: committed.shortSha,
          message,
          filesChanged: status.changes.length,
        };
        created.push(record);
        existing.unshift(record);

        recordAuditLog({
          category: 'checkpoint',
          severity: 'success',
          action: trigger === 'auto' ? 'checkpoint.auto_committed' : 'checkpoint.manual_committed',
          actor: opts?.actor || (trigger === 'auto' ? 'Checkpoint Scheduler' : 'User'),
          targetId: proj.id,
          targetName: proj.name,
          detail: `${message} (${committed.shortSha})`,
          metadata: { filesChanged: status.changes.length, shortSha: committed.shortSha },
        });
      }
    } catch (err) {
      recordAuditLog({
        category: 'checkpoint',
        severity: 'warn',
        action: 'checkpoint.skipped',
        targetId: proj.id,
        targetName: proj.name,
        detail: err instanceof Error ? err.message : 'Unable to commit checkpoint',
      });
    }
  }

  if (created.length > 0) {
    saveCheckpoints(existing);
    invalidateServerCache('projects');
  }

  lastCheckpointResult =
    created.length > 0
      ? `Committed ${created.length} checkpoint(s) across ${targets.length} app(s).`
      : `Scanned ${targets.length} app(s) — all workspaces clean, no uncommitted changes.`;

  if (trigger === 'manual' && created.length === 0) {
    recordAuditLog({
      category: 'checkpoint',
      severity: 'info',
      action: 'checkpoint.sweep_clean',
      actor: opts?.actor || 'User',
      detail: lastCheckpointResult,
    });
  }

  scheduleNextCheckpointTimer();
  return {
    created,
    scannedProjects: targets.length,
    state: getCheckpointSchedulerState(),
  };
}

export async function restoreToCheckpoint(
  checkpointId: string,
  actor?: string
): Promise<{ ok: boolean; checkpoint: CheckpointRecord }> {
  const checkpoints = readCheckpoints();
  const target = checkpoints.find((c) => c.id === checkpointId);
  if (!target) {
    throw new Error('Checkpoint record not found.');
  }
  await rollbackToCommit(target.projectId, target.commitSha);
  invalidateServerCache('projects');
  recordAuditLog({
    category: 'checkpoint',
    severity: 'success',
    action: 'checkpoint.restored',
    actor: actor || 'User',
    targetId: target.projectId,
    targetName: target.projectName,
    detail: `Restored "${target.projectName}" to checkpoint ${target.shortSha} (${target.message}).`,
  });
  return { ok: true, checkpoint: target };
}

function scheduleNextCheckpointTimer(): void {
  if (checkpointTimer) {
    clearTimeout(checkpointTimer);
    checkpointTimer = null;
  }
  const cfg = readCheckpointConfig();
  if (!cfg.enabled) {
    nextCheckpointRunAt = null;
    return;
  }
  const delayMs = cfg.intervalMinutes * 60 * 1000;
  nextCheckpointRunAt = new Date(Date.now() + delayMs).toISOString();
  checkpointTimer = setTimeout(() => {
    void runCheckpointSweep('auto').catch(() => {});
  }, delayMs);
  checkpointTimer.unref?.();
}

export function startCheckpointScheduler(): CheckpointSchedulerState {
  scheduleNextCheckpointTimer();
  return getCheckpointSchedulerState();
}

export function updateCheckpointConfig(input: {
  enabled?: boolean;
  intervalMinutes?: number;
  actor?: string;
}): CheckpointSchedulerState {
  const cfg = readCheckpointConfig();
  if (typeof input.enabled === 'boolean') {
    cfg.enabled = input.enabled;
  }
  if (typeof input.intervalMinutes === 'number' && !Number.isNaN(input.intervalMinutes)) {
    cfg.intervalMinutes = Math.max(1, Math.min(60, Math.round(input.intervalMinutes)));
  }
  writeCheckpointConfig(cfg);
  scheduleNextCheckpointTimer();
  recordAuditLog({
    category: 'checkpoint',
    severity: 'info',
    action: 'checkpoint.config_updated',
    actor: input.actor || 'User',
    detail: `Auto-checkpoints ${cfg.enabled ? 'enabled' : 'paused'} (every ${cfg.intervalMinutes} min).`,
  });
  return getCheckpointSchedulerState();
}
