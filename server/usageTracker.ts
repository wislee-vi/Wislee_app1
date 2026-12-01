import fs from 'node:fs';
import path from 'node:path';
import type {
  AssistantModelId,
  ModelSelectionMode,
  QuotaMode,
  TokenUsageSnapshot,
} from '../src/types/studio.ts';

const WORKSPACES_ROOT = path.resolve(process.cwd(), '.workspaces');
const USAGE_FILE = path.join(WORKSPACES_ROOT, '_usage.json');

export const HIGHER_MODEL_ID: AssistantModelId = 'gemini-4-hydrogen';
export const LOWER_MODEL_ID: AssistantModelId = 'gemini-3.1-flash-lite';

interface PersistedUsageState {
  dayKey: string;
  monthKey: string;
  quotaMode: QuotaMode;
  sessionResetAt: string;
  dailyBudget: number;
  higherModelLimit: number;
  preferredModel: ModelSelectionMode;
  higherModelCooldownUntil: string | null;
  rpmLimit: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  requestCount: number;
  recentRequestTimestamps: number[];
  lastUpdatedAt: string;
  byModel: Record<string, { tokens: number; requests: number }>;
}

const DEFAULT_DAILY_BUDGET = 250_000;
const DEFAULT_HIGHER_RATIO = 0.7;
const DEFAULT_RPM_LIMIT = 15;
const SESSION_WINDOW_MS = 60 * 60 * 1000; // 1 hour rolling session quota window

function defaultHigherLimitFor(budget: number): number {
  return Math.max(5_000, Math.round(budget * DEFAULT_HIGHER_RATIO));
}

function normalizePreferredModel(raw: unknown): ModelSelectionMode {
  if (
    raw === 'auto' ||
    raw === 'gemini-4-hydrogen' ||
    raw === 'gemini-3.1-flash-lite' ||
    raw === 'gemini-4-neon' ||
    raw === 'gemini-4-carbon' ||
    raw === 'gemini-4-argon'
  ) {
    return raw;
  }
  return 'auto';
}

function getPacificDayKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

function getMonthKey(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function getNextPacificMidnightIso(now = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  const second = Number(parts.find((p) => p.type === 'second')?.value || '0');

  const elapsedSecondsToday = (hour % 24) * 3600 + minute * 60 + second;
  const remainingSeconds = Math.max(1, 24 * 3600 - elapsedSecondsToday);
  return new Date(now.getTime() + remainingSeconds * 1000).toISOString();
}

function getNextMonthResetIso(now = new Date()): string {
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0));
  return nextMonth.toISOString();
}

function createFreshState(
  dailyBudget = DEFAULT_DAILY_BUDGET,
  rpmLimit = DEFAULT_RPM_LIMIT,
  quotaMode: QuotaMode = 'monthly',
  preferredModel: ModelSelectionMode = 'auto',
  higherModelLimit?: number
): PersistedUsageState {
  const now = new Date();
  return {
    dayKey: getPacificDayKey(now),
    monthKey: getMonthKey(now),
    quotaMode,
    sessionResetAt: new Date(now.getTime() + SESSION_WINDOW_MS).toISOString(),
    dailyBudget,
    higherModelLimit:
      typeof higherModelLimit === 'number' && higherModelLimit >= 5_000
        ? Math.min(higherModelLimit, dailyBudget)
        : defaultHigherLimitFor(dailyBudget),
    preferredModel,
    higherModelCooldownUntil: null,
    rpmLimit,
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    totalTokens: 0,
    requestCount: 0,
    recentRequestTimestamps: [],
    lastUpdatedAt: now.toISOString(),
    byModel: {},
  };
}

let state: PersistedUsageState = loadState();

function loadState(): PersistedUsageState {
  try {
    if (fs.existsSync(USAGE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf-8')) as Partial<PersistedUsageState>;
      const now = new Date();
      const currentDay = getPacificDayKey(now);
      const currentMonth = getMonthKey(now);
      const mode: QuotaMode =
        raw.quotaMode === 'session' || raw.quotaMode === 'daily' || raw.quotaMode === 'monthly'
          ? raw.quotaMode
          : 'monthly';
      const budget =
        typeof raw.dailyBudget === 'number' && raw.dailyBudget >= 10_000
          ? raw.dailyBudget
          : DEFAULT_DAILY_BUDGET;
      const higherLimit =
        typeof raw.higherModelLimit === 'number' && raw.higherModelLimit >= 5_000
          ? Math.min(raw.higherModelLimit, budget)
          : defaultHigherLimitFor(budget);
      const preferredModel = normalizePreferredModel(raw.preferredModel);
      const rpmLimit =
        typeof raw.rpmLimit === 'number' && raw.rpmLimit >= 1 ? raw.rpmLimit : DEFAULT_RPM_LIMIT;

      const sessionResetAt =
        typeof raw.sessionResetAt === 'string' && new Date(raw.sessionResetAt).getTime() > now.getTime()
          ? raw.sessionResetAt
          : new Date(now.getTime() + SESSION_WINDOW_MS).toISOString();

      const cooldownUntil =
        typeof raw.higherModelCooldownUntil === 'string' &&
        new Date(raw.higherModelCooldownUntil).getTime() > now.getTime()
          ? raw.higherModelCooldownUntil
          : null;

      const stillValid =
        (mode === 'daily' && raw.dayKey === currentDay) ||
        (mode === 'monthly' && (raw.monthKey || currentMonth) === currentMonth) ||
        (mode === 'session' &&
          typeof raw.sessionResetAt === 'string' &&
          new Date(raw.sessionResetAt).getTime() > now.getTime());

      if (stillValid) {
        return {
          dayKey: currentDay,
          monthKey: currentMonth,
          quotaMode: mode,
          sessionResetAt,
          dailyBudget: budget,
          higherModelLimit: higherLimit,
          preferredModel,
          higherModelCooldownUntil: cooldownUntil,
          rpmLimit,
          inputTokens: Number(raw.inputTokens) || 0,
          outputTokens: Number(raw.outputTokens) || 0,
          thinkingTokens: Number(raw.thinkingTokens) || 0,
          totalTokens: Number(raw.totalTokens) || 0,
          requestCount: Number(raw.requestCount) || 0,
          recentRequestTimestamps: Array.isArray(raw.recentRequestTimestamps)
            ? raw.recentRequestTimestamps.filter((t) => typeof t === 'number')
            : [],
          lastUpdatedAt: typeof raw.lastUpdatedAt === 'string' ? raw.lastUpdatedAt : now.toISOString(),
          byModel: raw.byModel && typeof raw.byModel === 'object' ? raw.byModel : {},
        };
      }
      return createFreshState(budget, rpmLimit, mode, preferredModel, higherLimit);
    }
  } catch {
    // Fall back to fresh state if file is unreadable
  }
  return createFreshState();
}

function persistState(): void {
  try {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
    fs.writeFileSync(USAGE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Ignore disk persistence errors
  }
}

function rolloverIfNeeded(): void {
  const now = new Date();
  const today = getPacificDayKey(now);
  const thisMonth = getMonthKey(now);

  if (state.quotaMode === 'daily' && state.dayKey !== today) {
    state = createFreshState(
      state.dailyBudget,
      state.rpmLimit,
      'daily',
      state.preferredModel,
      state.higherModelLimit
    );
    persistState();
  } else if (state.quotaMode === 'monthly' && state.monthKey !== thisMonth) {
    state = createFreshState(
      state.dailyBudget,
      state.rpmLimit,
      'monthly',
      state.preferredModel,
      state.higherModelLimit
    );
    persistState();
  } else if (state.quotaMode === 'session' && new Date(state.sessionResetAt).getTime() <= now.getTime()) {
    state = createFreshState(
      state.dailyBudget,
      state.rpmLimit,
      'session',
      state.preferredModel,
      state.higherModelLimit
    );
    persistState();
  }

  if (
    state.higherModelCooldownUntil &&
    new Date(state.higherModelCooldownUntil).getTime() <= now.getTime()
  ) {
    state.higherModelCooldownUntil = null;
    persistState();
  }

  const cutoff = Date.now() - 60_000;
  state.recentRequestTimestamps = state.recentRequestTimestamps.filter((ts) => ts > cutoff);
}

export function recordTokenUsage(params: {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  thinkingTokens?: number;
  totalTokens?: number;
  incrementRequest?: boolean;
}): TokenUsageSnapshot {
  rolloverIfNeeded();

  const input = Math.max(0, Math.round(params.inputTokens || 0));
  const output = Math.max(0, Math.round(params.outputTokens || 0));
  const thinking = Math.max(0, Math.round(params.thinkingTokens || 0));
  const total = Math.max(input + output + thinking, Math.round(params.totalTokens || 0));

  state.inputTokens += input;
  state.outputTokens += output;
  state.thinkingTokens += thinking;
  state.totalTokens += total;

  if (params.incrementRequest !== false) {
    state.requestCount += 1;
    state.recentRequestTimestamps.push(Date.now());
  }

  const prevModel = state.byModel[params.model] || { tokens: 0, requests: 0 };
  state.byModel[params.model] = {
    tokens: prevModel.tokens + total,
    requests: prevModel.requests + (params.incrementRequest !== false ? 1 : 0),
  };

  state.lastUpdatedAt = new Date().toISOString();
  persistState();
  return getUsageSnapshot();
}

export function markModelExhausted(
  model: AssistantModelId,
  cooldownMs = 5 * 60 * 1000
): TokenUsageSnapshot {
  rolloverIfNeeded();
  if (model === HIGHER_MODEL_ID) {
    state.higherModelCooldownUntil = new Date(Date.now() + cooldownMs).toISOString();
    state.lastUpdatedAt = new Date().toISOString();
    persistState();
  }
  return getUsageSnapshot();
}

export function updateUsageBudget(
  dailyBudget?: number,
  rpmLimit?: number,
  quotaMode?: QuotaMode,
  preferredModel?: ModelSelectionMode,
  higherModelLimit?: number
): TokenUsageSnapshot {
  rolloverIfNeeded();
  if (
    typeof dailyBudget === 'number' &&
    Number.isFinite(dailyBudget) &&
    dailyBudget >= 10_000 &&
    dailyBudget <= 50_000_000
  ) {
    const prevBudget = state.dailyBudget;
    state.dailyBudget = Math.round(dailyBudget);
    // Keep higher-model allocation proportional when budget changes unless explicitly supplied
    if (typeof higherModelLimit !== 'number') {
      const ratio = prevBudget > 0 ? state.higherModelLimit / prevBudget : DEFAULT_HIGHER_RATIO;
      const clampedRatio = Math.min(0.95, Math.max(0.25, ratio));
      state.higherModelLimit = Math.max(5_000, Math.round(state.dailyBudget * clampedRatio));
    }
  }
  if (
    typeof higherModelLimit === 'number' &&
    Number.isFinite(higherModelLimit) &&
    higherModelLimit >= 5_000
  ) {
    state.higherModelLimit = Math.min(Math.round(higherModelLimit), state.dailyBudget);
  }
  if (typeof rpmLimit === 'number' && Number.isFinite(rpmLimit) && rpmLimit >= 1 && rpmLimit <= 1000) {
    state.rpmLimit = Math.round(rpmLimit);
  }
  if (quotaMode === 'session' || quotaMode === 'daily' || quotaMode === 'monthly') {
    state.quotaMode = quotaMode;
    if (quotaMode === 'session') {
      state.sessionResetAt = new Date(Date.now() + SESSION_WINDOW_MS).toISOString();
    }
  }
  if (preferredModel === 'auto' || preferredModel === 'gemini-4-hydrogen' || preferredModel === 'gemini-3.1-flash-lite') {
    state.preferredModel = preferredModel;
  }
  state.lastUpdatedAt = new Date().toISOString();
  persistState();
  return getUsageSnapshot();
}

export function resetUsageCounters(): TokenUsageSnapshot {
  state = createFreshState(
    state.dailyBudget,
    state.rpmLimit,
    state.quotaMode,
    state.preferredModel,
    state.higherModelLimit
  );
  persistState();
  return getUsageSnapshot();
}

export function getUsageSnapshot(): TokenUsageSnapshot {
  rolloverIfNeeded();
  const now = new Date();
  const oldestInWindow = state.recentRequestTimestamps[0];
  const dailyResetAt = getNextPacificMidnightIso(now);
  const resetAt =
    state.quotaMode === 'monthly'
      ? getNextMonthResetIso(now)
      : state.quotaMode === 'session'
        ? state.sessionResetAt
        : dailyResetAt;

  const higherModelTokens = state.byModel[HIGHER_MODEL_ID]?.tokens ?? 0;
  const higherModelLimit = Math.max(5_000, Math.min(state.higherModelLimit, state.dailyBudget));
  const higherModelPct = Math.min(100, Math.round((higherModelTokens / higherModelLimit) * 100));
  const cooldownActive =
    Boolean(state.higherModelCooldownUntil) &&
    new Date(state.higherModelCooldownUntil!).getTime() > now.getTime();
  const higherModelMaxed =
    cooldownActive || higherModelPct >= 95 || state.totalTokens >= state.dailyBudget;

  return {
    dayKey: state.dayKey,
    quotaMode: state.quotaMode,
    dailyBudget: state.dailyBudget,
    inputTokens: state.inputTokens,
    outputTokens: state.outputTokens,
    thinkingTokens: state.thinkingTokens,
    totalTokens: state.totalTokens,
    requestCount: state.requestCount,
    windowRequests: state.recentRequestTimestamps.length,
    rpmLimit: state.rpmLimit,
    rpmWindowResetAt: oldestInWindow ? new Date(oldestInWindow + 60_000).toISOString() : null,
    dailyResetAt,
    resetAt,
    lastUpdatedAt: state.lastUpdatedAt,
    byModel: { ...state.byModel },
    higherModelId: HIGHER_MODEL_ID,
    lowerModelId: LOWER_MODEL_ID,
    higherModelLimit,
    higherModelTokens,
    higherModelPct,
    higherModelMaxed,
    higherModelCooldownUntil: cooldownActive ? state.higherModelCooldownUntil : null,
    recommendedLowerModel: higherModelMaxed ? LOWER_MODEL_ID : null,
    preferredModel: state.preferredModel,
  };
}

export function clearModelCooldown(): TokenUsageSnapshot {
  state.higherModelCooldownUntil = null;
  state.lastUpdatedAt = new Date().toISOString();
  persistState();
  return getUsageSnapshot();
}

