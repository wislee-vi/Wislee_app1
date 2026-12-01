import type { GenieMode } from '../types/studio';

const CACHE_STORAGE_KEY = 'bob_genie_session_cache_v1';
const CACHE_ENABLED_KEY = 'bob_genie_cache_enabled_v1';

export interface SessionCacheSnapshot {
  activeTab: string;
  genieMode: GenieMode;
  activeProjectId: string | null;
  activeChildChatId: string | null;
  activeFilePath: string | null;
  draftCode: string;
  draftPrompt: string;
  kidneyTargetId: string;
  savedAt: string;
  wasDisconnected: boolean;
}

export function isCacheEnabledClient(): boolean {
  try {
    const raw = window.localStorage.getItem(CACHE_ENABLED_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function setCacheEnabledClient(enabled: boolean): void {
  try {
    window.localStorage.setItem(CACHE_ENABLED_KEY, enabled ? 'true' : 'false');
    if (!enabled) {
      window.localStorage.removeItem(CACHE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function saveSessionCacheSnapshot(
  partial: Partial<SessionCacheSnapshot>
): SessionCacheSnapshot | null {
  if (!isCacheEnabledClient()) return null;
  try {
    const existing = loadSessionCacheSnapshot();
    const merged: SessionCacheSnapshot = {
      activeTab: partial.activeTab ?? existing?.activeTab ?? 'genie',
      genieMode: partial.genieMode ?? existing?.genieMode ?? 'build',
      activeProjectId:
        partial.activeProjectId !== undefined
          ? partial.activeProjectId
          : existing?.activeProjectId ?? null,
      activeChildChatId:
        partial.activeChildChatId !== undefined
          ? partial.activeChildChatId
          : existing?.activeChildChatId ?? null,
      activeFilePath:
        partial.activeFilePath !== undefined
          ? partial.activeFilePath
          : existing?.activeFilePath ?? null,
      draftCode: partial.draftCode ?? existing?.draftCode ?? '',
      draftPrompt: partial.draftPrompt ?? existing?.draftPrompt ?? '',
      kidneyTargetId: partial.kidneyTargetId ?? existing?.kidneyTargetId ?? 'heart',
      savedAt: new Date().toISOString(),
      wasDisconnected:
        partial.wasDisconnected !== undefined
          ? partial.wasDisconnected
          : existing?.wasDisconnected ?? false,
    };
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return null;
  }
}

export function loadSessionCacheSnapshot(): SessionCacheSnapshot | null {
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionCacheSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      activeTab: typeof parsed.activeTab === 'string' ? parsed.activeTab : 'genie',
      genieMode: parsed.genieMode === 'chat' ? 'chat' : 'build',
      activeProjectId: typeof parsed.activeProjectId === 'string' ? parsed.activeProjectId : null,
      activeChildChatId:
        typeof parsed.activeChildChatId === 'string' ? parsed.activeChildChatId : null,
      activeFilePath: typeof parsed.activeFilePath === 'string' ? parsed.activeFilePath : null,
      draftCode: typeof parsed.draftCode === 'string' ? parsed.draftCode : '',
      draftPrompt: typeof parsed.draftPrompt === 'string' ? parsed.draftPrompt : '',
      kidneyTargetId: typeof parsed.kidneyTargetId === 'string' ? parsed.kidneyTargetId : 'heart',
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      wasDisconnected: Boolean(parsed.wasDisconnected),
    };
  } catch {
    return null;
  }
}

export function clearSessionCacheSnapshot(): void {
  try {
    window.localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function getSessionCacheStats(): {
  enabled: boolean;
  hasSnapshot: boolean;
  bytes: number;
  savedAt: string | null;
} {
  const enabled = isCacheEnabledClient();
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) {
      return { enabled, hasSnapshot: false, bytes: 0, savedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<SessionCacheSnapshot>;
    return {
      enabled,
      hasSnapshot: true,
      bytes: new Blob([raw]).size,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null,
    };
  } catch {
    return { enabled, hasSnapshot: false, bytes: 0, savedAt: null };
  }
}
