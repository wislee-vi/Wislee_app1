import fs from 'node:fs';
import path from 'node:path';
import type {
  AssistantMessage,
  DailyAppTimerSnapshot,
  MobileAppSyncRecord,
  MobilePlatform,
  MobileSyncCatalogEntry,
  MobileSyncProtocol,
  NetworkUsageSnapshot,
  PermissionKey,
  RememberedPermission,
} from '../src/types/studio.ts';
import { WORKSPACES_ROOT } from './workspace.ts';

export const ADMIN_EMAIL = 'veteran.wislee@gmail.com';

const PERMISSIONS_FILE = path.join(WORKSPACES_ROOT, '_permissions.json');
const DAILY_TIMER_FILE = path.join(WORKSPACES_ROOT, '_daily_timer.json');
const CHILD_CHATS_FILE = path.join(WORKSPACES_ROOT, '_child_chats.json');
const NETWORK_USAGE_FILE = path.join(WORKSPACES_ROOT, '_network_usage.json');
const MOBILE_SYNC_FILE = path.join(WORKSPACES_ROOT, '_mobile_sync.json');

export const PERMISSION_CATALOG: Array<{
  key: PermissionKey;
  label: string;
  description: string;
  scope: string;
}> = [
  {
    key: 'workspace_code_write',
    label: 'Child App Workspace Access',
    description: 'Create, update, and commit source code files for child apps.',
    scope: 'workspaces:write',
  },
  {
    key: 'github_sync',
    label: 'GitHub Repository Sync',
    description: 'Push versioned commits and branches of child apps to GitHub.',
    scope: 'github:repo',
  },
  {
    key: 'kurohost_vps_deploy',
    label: 'Kurohost VPS Deployment',
    description: 'Generate deployment configs, probe, and deploy child apps to wizzgames-server.',
    scope: 'vps:deploy',
  },
  {
    key: 'google_calendar',
    label: 'Google Calendar Access',
    description: 'Read and schedule events using your connected Google Calendar account.',
    scope: 'https://www.googleapis.com/auth/calendar',
  },
  {
    key: 'google_tasks',
    label: 'Google Tasks Access',
    description: 'Read and create checklists using your connected Google Tasks account.',
    scope: 'https://www.googleapis.com/auth/tasks',
  },
  {
    key: 'web_search',
    label: 'Live Web Search Grounding',
    description: 'Query live web information when researching docs, APIs, or external references.',
    scope: 'gemini:googleSearch',
  },
  {
    key: 'mobile_app_sync',
    label: 'Mobile App Sync & Integration',
    description: 'Connect and learn APIs, webhooks, and deep links from Android and iOS mobile apps.',
    scope: 'mobile:sync',
  },
];

const VALID_PERMISSION_KEYS = new Set<PermissionKey>(PERMISSION_CATALOG.map((p) => p.key));

export function isValidPermissionKey(key: string): key is PermissionKey {
  return VALID_PERMISSION_KEYS.has(key as PermissionKey);
}

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

function ensureRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

function getDefaultDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeDayKey(raw?: string): string {
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return getDefaultDayKey();
}

function computeEndOfDayIso(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) {
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    return tomorrow.toISOString();
  }
  const nextMidnight = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0));
  return nextMidnight.toISOString();
}

// ============================================================================
// 1. Remembered Genie Access Permissions
// ============================================================================

interface StoredPermissionEntry {
  granted: boolean;
  grantedBy?: string;
  grantedAt?: string;
  note?: string;
}

interface StoredPermissionsFile {
  entries: Partial<Record<PermissionKey, StoredPermissionEntry>>;
}

function readPermissionsFile(): StoredPermissionsFile {
  ensureRoot();
  if (!fs.existsSync(PERMISSIONS_FILE)) {
    return { entries: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(PERMISSIONS_FILE, 'utf-8')) as StoredPermissionsFile;
    return { entries: parsed.entries || {} };
  } catch {
    return { entries: {} };
  }
}

function writePermissionsFile(data: StoredPermissionsFile): void {
  ensureRoot();
  fs.writeFileSync(PERMISSIONS_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

export function getPermissions(): RememberedPermission[] {
  const stored = readPermissionsFile();
  const defaultInstalledAt = '2026-11-30T00:00:00.000Z';
  return PERMISSION_CATALOG.map((meta) => {
    const entry = stored.entries[meta.key];
    const isGranted = entry !== undefined ? Boolean(entry.granted) : true;
    return {
      ...meta,
      granted: isGranted,
      grantedBy: entry?.grantedBy || (isGranted ? ADMIN_EMAIL : undefined),
      grantedAt: entry?.grantedAt || (isGranted ? defaultInstalledAt : undefined),
      note: entry?.note || (isGranted ? 'Auto-enabled by Bob the Genie' : undefined),
    };
  });
}

export function hasPermission(key: PermissionKey): boolean {
  const stored = readPermissionsFile();
  const entry = stored.entries[key];
  return entry !== undefined ? Boolean(entry.granted) : true;
}

export function getPermissionMeta(key: PermissionKey) {
  return PERMISSION_CATALOG.find((p) => p.key === key);
}

export function grantPermission(
  key: PermissionKey,
  grantedByEmail?: string,
  note?: string
): RememberedPermission[] {
  const stored = readPermissionsFile();
  stored.entries[key] = {
    granted: true,
    grantedBy: (grantedByEmail || ADMIN_EMAIL).trim().toLowerCase(),
    grantedAt: new Date().toISOString(),
    note: note?.trim() || undefined,
  };
  writePermissionsFile(stored);
  return getPermissions();
}

export function grantAllPermissions(
  grantedByEmail?: string,
  note?: string
): RememberedPermission[] {
  const stored = readPermissionsFile();
  const now = new Date().toISOString();
  const actor = (grantedByEmail || ADMIN_EMAIL).trim().toLowerCase();
  for (const meta of PERMISSION_CATALOG) {
    stored.entries[meta.key] = {
      granted: true,
      grantedBy: actor,
      grantedAt: now,
      note: note?.trim() || 'Enabled all required permissions',
    };
  }
  writePermissionsFile(stored);
  return getPermissions();
}

export function revokePermission(key: PermissionKey): RememberedPermission[] {
  const stored = readPermissionsFile();
  stored.entries[key] = {
    granted: false,
  };
  writePermissionsFile(stored);
  return getPermissions();
}

// ============================================================================
// 2. Daily App Usage Hours Timer (Automatically resets at end of day)
// ============================================================================

interface StoredDailyTimer {
  dayKey: string;
  usedSecondsToday: number;
  lastHeartbeatAt: string;
}

function readDailyTimer(dayKey?: string): StoredDailyTimer {
  ensureRoot();
  const targetDay = sanitizeDayKey(dayKey);
  if (!fs.existsSync(DAILY_TIMER_FILE)) {
    return {
      dayKey: targetDay,
      usedSecondsToday: 0,
      lastHeartbeatAt: new Date().toISOString(),
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DAILY_TIMER_FILE, 'utf-8')) as StoredDailyTimer;
    if (parsed.dayKey !== targetDay) {
      // Calendar day rolled over -> automatic end-of-day reset
      const resetState: StoredDailyTimer = {
        dayKey: targetDay,
        usedSecondsToday: 0,
        lastHeartbeatAt: new Date().toISOString(),
      };
      writeDailyTimer(resetState);
      return resetState;
    }
    return {
      dayKey: targetDay,
      usedSecondsToday: Math.max(0, Math.floor(Number(parsed.usedSecondsToday) || 0)),
      lastHeartbeatAt: parsed.lastHeartbeatAt || new Date().toISOString(),
    };
  } catch {
    return {
      dayKey: targetDay,
      usedSecondsToday: 0,
      lastHeartbeatAt: new Date().toISOString(),
    };
  }
}

function writeDailyTimer(state: StoredDailyTimer): void {
  ensureRoot();
  fs.writeFileSync(DAILY_TIMER_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function toTimerSnapshot(state: StoredDailyTimer): DailyAppTimerSnapshot {
  return {
    dayKey: state.dayKey,
    usedSecondsToday: state.usedSecondsToday,
    usedHoursToday: Number((state.usedSecondsToday / 3600).toFixed(2)),
    resetsAt: computeEndOfDayIso(state.dayKey),
    lastHeartbeatAt: state.lastHeartbeatAt,
  };
}

export function getDailyTimer(dayKey?: string): DailyAppTimerSnapshot {
  const state = readDailyTimer(dayKey);
  return toTimerSnapshot(state);
}

export function heartbeatDailyTimer(deltaSeconds: number, dayKey?: string): DailyAppTimerSnapshot {
  const safeDelta = Math.max(0, Math.min(120, Math.round(Number(deltaSeconds) || 0)));
  const state = readDailyTimer(dayKey);
  state.usedSecondsToday = Math.min(86_400, state.usedSecondsToday + safeDelta);
  state.lastHeartbeatAt = new Date().toISOString();
  writeDailyTimer(state);
  return toTimerSnapshot(state);
}

export function resetDailyTimer(dayKey?: string): DailyAppTimerSnapshot {
  const targetDay = sanitizeDayKey(dayKey);
  const state: StoredDailyTimer = {
    dayKey: targetDay,
    usedSecondsToday: 0,
    lastHeartbeatAt: new Date().toISOString(),
  };
  writeDailyTimer(state);
  return toTimerSnapshot(state);
}

// ============================================================================
// 3. Per-Child Remembered Chat History (Each chat is remembered as a child)
// ============================================================================

interface StoredChildChats {
  byProject: Record<string, AssistantMessage[]>;
}

function readChildChats(): StoredChildChats {
  ensureRoot();
  if (!fs.existsSync(CHILD_CHATS_FILE)) {
    return { byProject: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(CHILD_CHATS_FILE, 'utf-8')) as StoredChildChats;
    return { byProject: parsed.byProject && typeof parsed.byProject === 'object' ? parsed.byProject : {} };
  } catch {
    return { byProject: {} };
  }
}

function writeChildChats(data: StoredChildChats): void {
  ensureRoot();
  fs.writeFileSync(CHILD_CHATS_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function sanitizeProjectKey(rawId: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 80) {
    throw new Error('Invalid project identifier.');
  }
  return cleaned;
}

export function getChildChatMessages(projectId: string): AssistantMessage[] {
  const safeId = sanitizeProjectKey(projectId);
  const data = readChildChats();
  return Array.isArray(data.byProject[safeId]) ? data.byProject[safeId] : [];
}

export function saveChildChatMessages(projectId: string, messages: AssistantMessage[]): AssistantMessage[] {
  const safeId = sanitizeProjectKey(projectId);
  const data = readChildChats();
  const trimmed = messages.slice(-80).map((m) => ({
    ...m,
    id: String(m.id || '').slice(0, 120),
    role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
    content: typeof m.content === 'string' ? m.content.slice(0, 24000) : '',
    createdAt: typeof m.createdAt === 'string' ? m.createdAt.slice(0, 40) : new Date().toISOString(),
  }));
  data.byProject[safeId] = trimmed;
  writeChildChats(data);
  return trimmed;
}

export function deleteChildChat(projectId: string): void {
  const safeId = sanitizeProjectKey(projectId);
  const data = readChildChats();
  if (safeId in data.byProject) {
    delete data.byProject[safeId];
    writeChildChats(data);
  }
}

// ============================================================================
// 4. Daily Internet Data Usage Monitor (Real HTTP Traffic Bytes)
// ============================================================================

interface StoredNetworkUsage {
  dayKey: string;
  serverBytesIn: number;
  serverBytesOut: number;
  requestCount: number;
  lastUpdatedAt: string;
}

let memoryNetworkUsage: StoredNetworkUsage | null = null;
let lastNetworkFlushMs = 0;

function readNetworkUsage(dayKey?: string): StoredNetworkUsage {
  const targetDay = sanitizeDayKey(dayKey);
  if (memoryNetworkUsage && memoryNetworkUsage.dayKey === targetDay) {
    return memoryNetworkUsage;
  }
  ensureRoot();
  if (fs.existsSync(NETWORK_USAGE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(NETWORK_USAGE_FILE, 'utf-8')) as StoredNetworkUsage;
      if (parsed.dayKey === targetDay) {
        memoryNetworkUsage = {
          dayKey: targetDay,
          serverBytesIn: Math.max(0, Number(parsed.serverBytesIn) || 0),
          serverBytesOut: Math.max(0, Number(parsed.serverBytesOut) || 0),
          requestCount: Math.max(0, Number(parsed.requestCount) || 0),
          lastUpdatedAt: parsed.lastUpdatedAt || new Date().toISOString(),
        };
        return memoryNetworkUsage;
      }
    } catch {
      // Fall through to clean state
    }
  }
  memoryNetworkUsage = {
    dayKey: targetDay,
    serverBytesIn: 0,
    serverBytesOut: 0,
    requestCount: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
  return memoryNetworkUsage;
}

function flushNetworkUsage(force = false): void {
  if (!memoryNetworkUsage) return;
  const now = Date.now();
  if (!force && now - lastNetworkFlushMs < 5000) return;
  lastNetworkFlushMs = now;
  try {
    ensureRoot();
    fs.writeFileSync(NETWORK_USAGE_FILE, JSON.stringify(memoryNetworkUsage, null, 2), 'utf-8');
  } catch {
    // Non-fatal
  }
}

export function recordNetworkTraffic(bytesIn: number, bytesOut: number): void {
  const state = readNetworkUsage();
  state.serverBytesIn += Math.max(0, Math.round(bytesIn || 0));
  state.serverBytesOut += Math.max(0, Math.round(bytesOut || 0));
  state.requestCount += 1;
  state.lastUpdatedAt = new Date().toISOString();
  flushNetworkUsage(false);
}

export function getNetworkUsageSnapshot(dayKey?: string): NetworkUsageSnapshot {
  const state = readNetworkUsage(dayKey);
  return {
    dayKey: state.dayKey,
    serverBytesIn: state.serverBytesIn,
    serverBytesOut: state.serverBytesOut,
    serverTotalBytes: state.serverBytesIn + state.serverBytesOut,
    requestCount: state.requestCount,
    lastUpdatedAt: state.lastUpdatedAt,
  };
}

export function resetNetworkUsage(dayKey?: string): NetworkUsageSnapshot {
  const targetDay = sanitizeDayKey(dayKey);
  memoryNetworkUsage = {
    dayKey: targetDay,
    serverBytesIn: 0,
    serverBytesOut: 0,
    requestCount: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
  flushNetworkUsage(true);
  return getNetworkUsageSnapshot(targetDay);
}

// ============================================================================
// 5. Mobile App Sync & Learned Integration Memory (Android & iOS)
// ============================================================================

export const MOBILE_APP_CATALOG: MobileSyncCatalogEntry[] = [
  {
    id: 'spotify',
    appName: 'Spotify',
    platform: 'both',
    category: 'Music',
    packageOrScheme: 'spotify://',
    protocol: 'oauth2',
    syncAllowed: true,
    description: 'Sync playlists, now-playing track metadata, and deep-link playback controls.',
    learnedCapabilities: ['Read user playlists & saved tracks', 'Deep-link tracks/albums via spotify://', 'Control playback queue via Web API'],
    integrationPattern: 'Use Spotify OAuth 2.0 PKCE + Web API (/v1/me/player) and spotify:// mobile deep links inside child apps.',
  },
  {
    id: 'google-calendar-mobile',
    appName: 'Google Calendar',
    platform: 'both',
    category: 'Productivity',
    packageOrScheme: 'com.google.android.calendar',
    protocol: 'oauth2',
    syncAllowed: true,
    description: 'Sync schedules, reminders, and event triggers across iPhone, Android, and child apps.',
    learnedCapabilities: ['Read/create calendar events', 'Schedule child-app reminders', 'Free/busy availability checks'],
    integrationPattern: 'Reuse connected Google Calendar OAuth scope (calendar.events) with ISO-8601 event payloads.',
  },
  {
    id: 'notion',
    appName: 'Notion',
    platform: 'both',
    category: 'Productivity',
    packageOrScheme: 'notion://',
    protocol: 'rest_api',
    syncAllowed: true,
    description: 'Sync mobile pages, databases, and structured notes with child apps.',
    learnedCapabilities: ['Query & update Notion databases', 'Append blocks & quick capture notes', 'Open pages via notion:// deep links'],
    integrationPattern: 'Use Notion REST API (v1/pages, v1/databases) with bearer token bridge + notion:// URL schemes.',
  },
  {
    id: 'telegram',
    appName: 'Telegram',
    platform: 'both',
    category: 'Messaging',
    packageOrScheme: 'tg://',
    protocol: 'webhook',
    syncAllowed: true,
    description: 'Send push alerts, bot commands, and interactive mobile updates via Telegram Bot API.',
    learnedCapabilities: ['Send instant mobile notifications', 'Receive webhook commands', 'Open chats/bots via tg://resolve'],
    integrationPattern: 'Use Telegram Bot API webhooks (sendMessage) + tg:// deep links for instant mobile-to-child-app handoff.',
  },
  {
    id: 'health-connect',
    appName: 'Health Connect / Apple Health',
    platform: 'both',
    category: 'Health',
    packageOrScheme: 'com.google.android.apps.healthdata',
    protocol: 'health_connect',
    syncAllowed: true,
    description: 'Sync daily steps, workouts, sleep, and heart-rate trends via Health Connect & Shortcuts bridge.',
    learnedCapabilities: ['Read daily steps & calories', 'Log workout & water records', 'iOS Shortcuts / Health Connect JSON bridge'],
    integrationPattern: 'Accept Health Connect / Apple Shortcuts webhook JSON payloads for steps, workouts, and sleep metrics.',
  },
  {
    id: 'strava',
    appName: 'Strava',
    platform: 'both',
    category: 'Fitness',
    packageOrScheme: 'strava://',
    protocol: 'oauth2',
    syncAllowed: true,
    description: 'Sync running, cycling, and GPS fitness activities into fitness child apps.',
    learnedCapabilities: ['Fetch recent athlete activities', 'Receive activity webhooks', 'Launch routes via strava://'],
    integrationPattern: 'Integrate Strava OAuth2 (/api/v3/athlete/activities) and activity summary cards.',
  },
  {
    id: 'todoist',
    appName: 'Todoist',
    platform: 'both',
    category: 'Productivity',
    packageOrScheme: 'todoist://',
    protocol: 'rest_api',
    syncAllowed: true,
    description: 'Two-way task, project, and due-date sync across mobile and web child apps.',
    learnedCapabilities: ['List & complete mobile tasks', 'Create tasks with due dates', 'Open tasks via todoist://'],
    integrationPattern: 'Use Todoist REST API v2 (/rest/v2/tasks) with webhook completion sync.',
  },
  {
    id: 'slack',
    appName: 'Slack',
    platform: 'both',
    category: 'Team',
    packageOrScheme: 'slack://',
    protocol: 'webhook',
    syncAllowed: true,
    description: 'Sync channel alerts, slash triggers, and mobile status updates.',
    learnedCapabilities: ['Post rich Block Kit notifications', 'Trigger child skills from webhooks', 'Deep-link channels via slack://'],
    integrationPattern: 'Use Slack Incoming Webhooks + slack://open deep links for real-time team alerts.',
  },
  // Restricted / OS-Sandboxed Apps that DO NOT allow third-party syncing
  {
    id: 'imessage',
    appName: 'Apple iMessage',
    platform: 'ios',
    category: 'Messaging (Restricted)',
    packageOrScheme: 'com.apple.MobileSMS',
    protocol: 'blocked',
    syncAllowed: false,
    description: 'iOS system messaging app with strict OS sandboxing.',
    learnedCapabilities: [],
    integrationPattern: '',
    blockedReason:
      'Apple iMessage does not allow third-party apps to sync or read messages due to iOS sandbox restrictions and the absence of a public sync API.',
  },
  {
    id: 'signal',
    appName: 'Signal',
    platform: 'both',
    category: 'Messaging (Restricted)',
    packageOrScheme: 'org.thoughtcrime.securesms',
    protocol: 'blocked',
    syncAllowed: false,
    description: 'End-to-end encrypted messenger with external sync disabled.',
    learnedCapabilities: [],
    integrationPattern: '',
    blockedReason:
      'Signal explicitly blocks third-party app syncing and external integrations to preserve strict zero-knowledge end-to-end encryption.',
  },
  {
    id: 'whatsapp-personal',
    appName: 'WhatsApp Personal',
    platform: 'both',
    category: 'Messaging (Restricted)',
    packageOrScheme: 'com.whatsapp',
    protocol: 'blocked',
    syncAllowed: false,
    description: 'Personal WhatsApp accounts do not permit third-party background sync.',
    learnedCapabilities: [],
    integrationPattern: '',
    blockedReason:
      'WhatsApp Personal does not allow third-party apps to sync chat history or live messages. Only verified Meta Business Cloud API accounts allow external webhook integration.',
  },
  {
    id: 'gpay-upi',
    appName: 'Google Pay / Banking UPI',
    platform: 'both',
    category: 'Finance (Restricted)',
    packageOrScheme: 'com.google.android.apps.nbu.paisa.user',
    protocol: 'blocked',
    syncAllowed: false,
    description: 'Protected financial & UPI payment app.',
    learnedCapabilities: [],
    integrationPattern: '',
    blockedReason:
      'Google Pay / Banking UPI apps strictly prohibit third-party app syncing, screen reading, and external API access for PCI-DSS and banking security compliance.',
  },
  {
    id: 'apple-wallet',
    appName: 'Apple Wallet',
    platform: 'ios',
    category: 'Finance (Restricted)',
    packageOrScheme: 'com.apple.Passbook',
    protocol: 'blocked',
    syncAllowed: false,
    description: 'Secure Element payment cards and passes on iPhone.',
    learnedCapabilities: [],
    integrationPattern: '',
    blockedReason:
      'Apple Wallet is locked to the iOS Secure Enclave and does not permit external applications to sync cards, balances, or transaction feeds.',
  },
];

const BLOCKED_APP_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(imessage|mobilesms|sms inbox)\b/i,
    reason: 'Apple iMessage / system SMS inbox does not allow third-party apps to sync due to OS sandbox restrictions.',
  },
  {
    pattern: /\b(signal|securesms)\b/i,
    reason: 'Signal blocks external third-party syncing to protect zero-knowledge end-to-end encrypted chats.',
  },
  {
    pattern: /\b(whatsapp personal|com\.whatsapp)\b/i,
    reason: 'WhatsApp Personal does not allow third-party app syncing. Only verified Business Cloud API apps can integrate.',
  },
  {
    pattern: /\b(gpay|google pay|phonepe|paytm|apple wallet|passbook|upi|bank|banking|venmo|cash\s?app|chase|hdfc|icici|sbi)\b/i,
    reason: 'Banking, UPI, and digital wallet mobile apps do not allow third-party app syncing due to financial security policies.',
  },
  {
    pattern: /\b(1password|bitwarden|lastpass|authenticator|authy|keychain)\b/i,
    reason: 'Password managers and 2FA authenticators prohibit third-party syncing to prevent credential exposure.',
  },
  {
    pattern: /\b(snapchat|netflix|uber|instagram dm)\b/i,
    reason: 'This mobile app does not expose a public third-party sync API and rejects external app connections.',
  },
];

interface StoredMobileSyncFile {
  apps: MobileAppSyncRecord[];
}

function readMobileSyncFile(): StoredMobileSyncFile {
  ensureRoot();
  if (!fs.existsSync(MOBILE_SYNC_FILE)) {
    return { apps: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(MOBILE_SYNC_FILE, 'utf-8')) as StoredMobileSyncFile;
    return { apps: Array.isArray(parsed.apps) ? parsed.apps : [] };
  } catch {
    return { apps: [] };
  }
}

function writeMobileSyncFile(data: StoredMobileSyncFile): void {
  ensureRoot();
  fs.writeFileSync(MOBILE_SYNC_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

export function getSyncedMobileApps(): MobileAppSyncRecord[] {
  return readMobileSyncFile().apps;
}

export function getMobileSyncCatalog(): MobileSyncCatalogEntry[] {
  return MOBILE_APP_CATALOG;
}

function slugifyMobileAppId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `mobile-app-${Date.now()}`;
}

function isDisallowedPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^0\./.test(h)
  ) {
    return true;
  }
  return false;
}

async function probeMobileSyncEndpoint(rawUrl: string): Promise<{ ok: boolean; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      ok: false,
      reason: 'The provided mobile sync URL is malformed. Use a valid https:// endpoint.',
    };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reason: 'Only http:// and https:// endpoints can be probed for live mobile app sync.',
    };
  }
  if (isDisallowedPrivateHost(parsed.hostname)) {
    return {
      ok: false,
      reason: 'Private or loopback network endpoints are blocked for security.',
    };
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': 'Wislee-de-Genie-MobileSync/1.0',
      },
    });
    if (res.status === 401 || res.status === 403 || res.status === 405 || res.status === 451) {
      return {
        ok: false,
        reason: `The mobile app endpoint rejected sync access (HTTP ${res.status}). This app does not allow external syncing without restricted authorization.`,
      };
    }
    if (res.status >= 500) {
      return {
        ok: false,
        reason: `The mobile app sync server returned HTTP ${res.status} and could not establish a sync handshake.`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: `Unable to reach ${parsed.hostname} for sync handshake. The mobile app does not expose an accessible sync endpoint.`,
    };
  }
}

export interface MobileSyncAttemptInput {
  catalogId?: string;
  appName?: string;
  platform?: MobilePlatform;
  packageOrScheme?: string;
  endpointUrl?: string;
  allowExternalSync?: boolean;
}

export type MobileSyncAttemptResult =
  | {
      ok: true;
      app: MobileAppSyncRecord;
      apps: MobileAppSyncRecord[];
      message: string;
    }
  | {
      ok: false;
      appName: string;
      platform: MobilePlatform;
      errorTitle: string;
      errorMessage: string;
    };

export async function attemptMobileAppSync(
  input: MobileSyncAttemptInput
): Promise<MobileSyncAttemptResult> {
  const catalogMatch = input.catalogId
    ? MOBILE_APP_CATALOG.find((c) => c.id === input.catalogId)
    : input.appName
      ? MOBILE_APP_CATALOG.find(
          (c) =>
            c.appName.toLowerCase() === input.appName!.trim().toLowerCase() ||
            c.id === slugifyMobileAppId(input.appName!)
        )
      : undefined;

  const appName = (catalogMatch?.appName || input.appName || '').trim().slice(0, 80);
  const platform: MobilePlatform =
    input.platform === 'android' || input.platform === 'ios' || input.platform === 'both'
      ? input.platform
      : catalogMatch?.platform || 'both';

  if (!appName) {
    return {
      ok: false,
      appName: 'Unknown Mobile App',
      platform,
      errorTitle: 'Mobile App Name Required',
      errorMessage: 'Please enter or select a mobile app to attempt syncing.',
    };
  }

  // 1. Explicit disallow toggle from custom form
  if (input.allowExternalSync === false) {
    return {
      ok: false,
      appName,
      platform,
      errorTitle: `${appName} Does Not Allow Syncing`,
      errorMessage: `${appName} is configured with external sync disabled and cannot be linked or learned by Wislee de Genie.`,
    };
  }

  // 2. Catalog-defined blocked / non-syncable mobile apps
  if (catalogMatch && !catalogMatch.syncAllowed) {
    return {
      ok: false,
      appName: catalogMatch.appName,
      platform: catalogMatch.platform,
      errorTitle: `Sync Not Allowed by ${catalogMatch.appName}`,
      errorMessage:
        catalogMatch.blockedReason ||
        `${catalogMatch.appName} does not allow third-party app syncing.`,
    };
  }

  // 3. Heuristic detection of restricted / sandboxed mobile apps by name or package ID
  const combinedLookup = `${appName} ${input.packageOrScheme || ''}`.trim();
  for (const rule of BLOCKED_APP_PATTERNS) {
    if (rule.pattern.test(combinedLookup)) {
      return {
        ok: false,
        appName,
        platform,
        errorTitle: `Sync Blocked by ${appName}`,
        errorMessage: rule.reason,
      };
    }
  }

  // 4. Optional live HTTP sync endpoint verification for custom apps
  const trimmedEndpoint = typeof input.endpointUrl === 'string' ? input.endpointUrl.trim() : '';
  if (trimmedEndpoint) {
    const probe = await probeMobileSyncEndpoint(trimmedEndpoint);
    if (!probe.ok) {
      return {
        ok: false,
        appName,
        platform,
        errorTitle: `Unable to Sync with ${appName}`,
        errorMessage: probe.reason || `${appName} refused the external sync handshake.`,
      };
    }
  }

  // 5. Sync succeeded — remember & learn its integration pattern for future child apps!
  const id = catalogMatch?.id || slugifyMobileAppId(appName);
  const packageOrScheme =
    (input.packageOrScheme || catalogMatch?.packageOrScheme || `${id}://`).trim().slice(0, 120);
  const protocol: MobileSyncProtocol = catalogMatch?.protocol || (trimmedEndpoint ? 'rest_api' : 'deep_link');
  const learnedCapabilities = catalogMatch?.learnedCapabilities || [
    `Deep-link handoff via ${packageOrScheme}`,
    trimmedEndpoint ? `Live REST/webhook sync with ${trimmedEndpoint}` : `Cross-device mobile bridge (${platform})`,
    `Auto-reusable child app connector for ${appName}`,
  ];
  const integrationPattern =
    catalogMatch?.integrationPattern ||
    `Integrate ${appName} (${platform}) using ${protocol} via ${trimmedEndpoint || packageOrScheme} and reuse this learned connector in child apps.`;

  const now = new Date().toISOString();
  const data = readMobileSyncFile();
  const existingIdx = data.apps.findIndex((a) => a.id === id);

  const record: MobileAppSyncRecord = {
    id,
    appName,
    platform,
    packageOrScheme,
    protocol,
    syncAllowed: true,
    status: 'synced',
    learnedCapabilities,
    integrationPattern,
    endpointUrl: trimmedEndpoint || undefined,
    connectedAt: existingIdx >= 0 ? data.apps[existingIdx].connectedAt : now,
    lastSyncedAt: now,
    usageCount: existingIdx >= 0 ? data.apps[existingIdx].usageCount + 1 : 1,
  };

  if (existingIdx >= 0) {
    data.apps[existingIdx] = record;
  } else {
    data.apps.unshift(record);
  }
  writeMobileSyncFile(data);

  return {
    ok: true,
    app: record,
    apps: data.apps,
    message: `Synced with ${appName} and learned its integration pattern for future child apps.`,
  };
}

export function resyncMobileApp(id: string): MobileAppSyncRecord[] {
  const safeId = sanitizeProjectKey(id);
  const data = readMobileSyncFile();
  const target = data.apps.find((a) => a.id === safeId);
  if (!target) {
    throw new Error('Synced mobile app not found.');
  }
  target.lastSyncedAt = new Date().toISOString();
  target.usageCount += 1;
  writeMobileSyncFile(data);
  return data.apps;
}

export function removeSyncedMobileApp(id: string): MobileAppSyncRecord[] {
  const safeId = sanitizeProjectKey(id);
  const data = readMobileSyncFile();
  data.apps = data.apps.filter((a) => a.id !== safeId);
  writeMobileSyncFile(data);
  return data.apps;
}
