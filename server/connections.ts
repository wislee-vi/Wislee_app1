import net from 'node:net';
import type {
  ChatGptVerificationResult,
  ConnectionCheckItem,
  ConnectionsStatusSnapshot,
} from '../src/types/studio.ts';
import { verifyChatGptIntegration } from './chatgpt.ts';
import { verifyDhanConnection } from './dhan.ts';
import { getDnsServerStatus, resolveDnsQuery, restartDnsServer } from './dnsServer.ts';
import { getVpsResourceMetrics } from './kurohost.ts';
import { getSyncedMobileApps, resyncMobileApp } from './wisleeStore.ts';
import { listProjects } from './workspace.ts';

let cachedSnapshot: ConnectionsStatusSnapshot | null = null;

async function probeHttpsUrl(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = 5500
): Promise<{ ok: boolean; status: number | null; latencyMs: number; error?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Network probe failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeTcpHost(
  host: string,
  port: number,
  timeoutMs = 4000
): Promise<{ reachable: boolean; latencyMs: number; message: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (reachable: boolean, message: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs: Date.now() - started, message });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true, `TCP ${host}:${port} reachable`));
    socket.on('timeout', () => finish(false, `TCP ${host}:${port} timed out after ${timeoutMs}ms`));
    socket.on('error', (err) => finish(false, `TCP ${host}:${port} failed: ${err.message}`));
  });
}

async function checkGeminiConnection(): Promise<ConnectionCheckItem> {
  const checkedAt = new Date().toISOString();
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      id: 'gemini',
      label: 'Gemini',
      group: 'core',
      state: 'unconfigured',
      stateLabel: 'Missing Key',
      message: 'GEMINI_API_KEY is not set in server environment secrets.',
      checkedAt,
    };
  }

  const probe = await probeHttpsUrl(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(apiKey)}`,
    { 'User-Agent': 'aistudio-build' },
    5500
  );

  if (probe.ok) {
    return {
      id: 'gemini',
      label: 'Gemini',
      group: 'core',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs: probe.latencyMs,
      message: `Gemini API verified (${probe.latencyMs}ms).`,
      checkedAt,
    };
  }
  if (probe.status === 503 || probe.status === 429) {
    return {
      id: 'gemini',
      label: 'Gemini',
      group: 'core',
      state: 'degraded',
      stateLabel: probe.status === 503 ? 'High Demand (503)' : 'Rate Limited (429)',
      latencyMs: probe.latencyMs,
      message: `Gemini responded HTTP ${probe.status}. Auto-retry & Flash Lite fallback active.`,
      checkedAt,
    };
  }
  return {
    id: 'gemini',
    label: 'Gemini',
    group: 'core',
    state: 'offline',
    stateLabel: probe.status ? `HTTP ${probe.status}` : 'Offline',
    latencyMs: probe.latencyMs,
    message: probe.error || `Gemini API returned HTTP ${probe.status}.`,
    checkedAt,
  };
}

async function checkGoogleAiStudioConnection(geminiCheck: ConnectionCheckItem): Promise<ConnectionCheckItem> {
  const checkedAt = new Date().toISOString();
  const probe = await probeHttpsUrl('https://aistudio.google.com', undefined, 4500);
  const studioReachable = probe.status !== null && probe.status < 500;
  if (studioReachable && geminiCheck.state === 'connected') {
    return {
      id: 'google-ai-studio',
      label: 'Google AI Studio',
      group: 'core',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs: probe.latencyMs,
      message: `Google AI Studio endpoint reachable (${probe.latencyMs}ms) with active Gemini binding.`,
      checkedAt,
    };
  }
  if (studioReachable) {
    return {
      id: 'google-ai-studio',
      label: 'Google AI Studio',
      group: 'core',
      state: 'degraded',
      stateLabel: 'Degraded',
      latencyMs: probe.latencyMs,
      message: `Studio reachable (${probe.latencyMs}ms), Gemini API currently ${geminiCheck.stateLabel}.`,
      checkedAt,
    };
  }
  return {
    id: 'google-ai-studio',
    label: 'Google AI Studio',
    group: 'core',
    state: 'offline',
    stateLabel: 'Offline',
    latencyMs: probe.latencyMs,
    message: probe.error || 'Unable to reach aistudio.google.com.',
    checkedAt,
  };
}

async function checkAntigravityConnection(): Promise<ConnectionCheckItem> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const projects = await listProjects();
    const latencyMs = Math.max(1, Date.now() - started);
    return {
      id: 'antigravity',
      label: 'Antigravity',
      group: 'core',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs,
      message: `Agent orchestration runtime healthy (${projects.length} workspaces indexed, ${latencyMs}ms).`,
      checkedAt,
    };
  } catch (err) {
    return {
      id: 'antigravity',
      label: 'Antigravity',
      group: 'core',
      state: 'offline',
      stateLabel: 'Error',
      latencyMs: Date.now() - started,
      message: err instanceof Error ? err.message : 'Agent runtime check failed.',
      checkedAt,
    };
  }
}

async function checkGithubConnection(): Promise<ConnectionCheckItem> {
  const checkedAt = new Date().toISOString();
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'wislee-de-genie',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const probe = await probeHttpsUrl(
    token ? 'https://api.github.com/rate_limit' : 'https://api.github.com/zen',
    headers,
    5000
  );
  if (probe.ok) {
    return {
      id: 'github',
      label: 'GitHub',
      group: 'core',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs: probe.latencyMs,
      message: token
        ? `GitHub API authenticated & reachable (${probe.latencyMs}ms).`
        : `GitHub API reachable (${probe.latencyMs}ms).`,
      checkedAt,
    };
  }
  return {
    id: 'github',
    label: 'GitHub',
    group: 'core',
    state: probe.status === 401 || probe.status === 403 ? 'degraded' : 'offline',
    stateLabel: probe.status ? `HTTP ${probe.status}` : 'Offline',
    latencyMs: probe.latencyMs,
    message: probe.error || `GitHub API returned HTTP ${probe.status}.`,
    checkedAt,
  };
}

async function checkVpsConnection(forceRefreshMetrics = false): Promise<ConnectionCheckItem> {
  const checkedAt = new Date().toISOString();
  const projects = await listProjects().catch(() => []);
  const firstWithHost = projects.find((p) => p.kurohost?.host?.trim());
  const host = firstWithHost?.kurohost.host?.trim() || '103.207.183.21';
  const port = firstWithHost?.kurohost.sshPort || 22;
  const alias = firstWithHost?.kurohost.hostAlias || 'wizzgames-server';

  if (forceRefreshMetrics) {
    await getVpsResourceMetrics({ projectId: firstWithHost?.id, forceProbe: true }).catch(() => null);
  }

  const probe = await probeTcpHost(host, port, 4000);
  if (probe.reachable) {
    return {
      id: 'vps',
      label: 'VPS',
      group: 'core',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs: probe.latencyMs,
      message: `${alias} (${host}:${port}) online (${probe.latencyMs}ms).`,
      checkedAt,
    };
  }
  return {
    id: 'vps',
    label: 'VPS',
    group: 'core',
    state: 'degraded',
    stateLabel: 'Unreachable',
    latencyMs: probe.latencyMs,
    message: `${alias}: ${probe.message}`,
    checkedAt,
  };
}

async function checkDnsConnection(restartFirst = false): Promise<ConnectionCheckItem> {
  const checkedAt = new Date().toISOString();
  try {
    const status = restartFirst ? await restartDnsServer() : getDnsServerStatus();
    if (!status.running) {
      return {
        id: 'bob-dns',
        label: 'Genie DNS',
        group: 'core',
        state: 'offline',
        stateLabel: 'Stopped',
        message: `DNS server stopped on port ${status.udpPort}. Click Restart to start.`,
        checkedAt,
      };
    }
    const probe = await resolveDnsQuery(status.zoneDomain, 'A', { viaUdpLoopback: true });
    const healthy = probe.rcode === 'NOERROR' && probe.answers.length > 0;
    return {
      id: 'bob-dns',
      label: 'Genie DNS',
      group: 'core',
      state: healthy ? 'connected' : 'degraded',
      stateLabel: healthy ? `UDP :${status.udpPort}` : probe.rcode,
      latencyMs: probe.latencyMs,
      message: healthy
        ? `Authoritative zone ${status.zoneDomain} resolved via UDP:${status.udpPort} in ${probe.latencyMs}ms (${status.recordCount} records).`
        : `UDP:${status.udpPort} running, loopback probe returned ${probe.rcode}.`,
      checkedAt,
    };
  } catch (err) {
    return {
      id: 'bob-dns',
      label: 'Genie DNS',
      group: 'core',
      state: 'offline',
      stateLabel: 'Error',
      message: err instanceof Error ? err.message : 'DNS probe failed.',
      checkedAt,
    };
  }
}

function toChatGptConnectionItem(result: ChatGptVerificationResult): ConnectionCheckItem {
  if (result.connected) {
    return {
      id: 'chatgpt',
      label: 'ChatGPT',
      group: 'app',
      state: 'connected',
      stateLabel: 'Connected',
      latencyMs: result.latencyMs,
      message: result.message,
      checkedAt: result.checkedAt,
    };
  }
  if (!result.configured) {
    return {
      id: 'chatgpt',
      label: 'ChatGPT',
      group: 'app',
      state: 'unconfigured',
      stateLabel: 'Key Not Set',
      message: result.message,
      checkedAt: result.checkedAt,
    };
  }
  return {
    id: 'chatgpt',
    label: 'ChatGPT',
    group: 'app',
    state: 'offline',
    stateLabel: result.statusCode ? `HTTP ${result.statusCode}` : 'Failed',
    latencyMs: result.latencyMs,
    message: result.message,
    checkedAt: result.checkedAt,
  };
}

async function checkDhanConnection(): Promise<ConnectionCheckItem> {
  const res = await verifyDhanConnection();
  return {
    id: 'dhan',
    label: 'Dhan Trading',
    group: 'app',
    state: res.connected ? 'connected' : res.configured ? 'offline' : 'unconfigured',
    stateLabel: res.connected ? 'Connected' : res.configured ? 'Token Check' : 'Not Linked',
    latencyMs: res.latencyMs,
    message: res.message,
    checkedAt: res.checkedAt,
  };
}

export async function verifyAllConnections(options?: {
  restart?: boolean;
  serviceId?: string;
}): Promise<ConnectionsStatusSnapshot> {
  const isRestart = Boolean(options?.restart);
  const targetId = options?.serviceId?.trim().toLowerCase();

  // If restarting or verifying a single service and we have a cached snapshot, update only that service
  if (targetId && cachedSnapshot) {
    let nextChatgpt = cachedSnapshot.chatgpt;
    const nextServices = [...cachedSnapshot.services];

    const replaceItem = (item: ConnectionCheckItem) => {
      const idx = nextServices.findIndex((s) => s.id === item.id);
      if (idx >= 0) nextServices[idx] = item;
      else nextServices.push(item);
    };

    if (targetId === 'gemini') {
      const g = await checkGeminiConnection();
      replaceItem(g);
    } else if (targetId === 'google-ai-studio') {
      const g = nextServices.find((s) => s.id === 'gemini') || (await checkGeminiConnection());
      replaceItem(await checkGoogleAiStudioConnection(g));
    } else if (targetId === 'antigravity') {
      replaceItem(await checkAntigravityConnection());
    } else if (targetId === 'github') {
      replaceItem(await checkGithubConnection());
    } else if (targetId === 'vps') {
      replaceItem(await checkVpsConnection(true));
    } else if (targetId === 'bob-dns') {
      replaceItem(await checkDnsConnection(isRestart));
    } else if (targetId === 'chatgpt') {
      nextChatgpt = await verifyChatGptIntegration();
      replaceItem(toChatGptConnectionItem(nextChatgpt));
    } else if (targetId === 'dhan') {
      replaceItem(await checkDhanConnection());
    } else if (targetId.startsWith('linked:')) {
      const appId = targetId.slice('linked:'.length);
      try {
        const updatedApps = resyncMobileApp(appId);
        const found = updatedApps.find((a) => a.id === appId);
        if (found) {
          replaceItem({
            id: `linked:${found.id}`,
            label: found.appName,
            group: 'app',
            state: found.status === 'synced' ? 'connected' : 'degraded',
            stateLabel: found.status === 'synced' ? 'Connected' : 'Needs Sync',
            message: `${found.appName} (${found.protocol.replace('_', ' ')}) resynced.`,
            checkedAt: new Date().toISOString(),
          });
        }
      } catch {
        // Ignore if linked app was removed
      }
    }

    const updated: ConnectionsStatusSnapshot = {
      checkedAt: new Date().toISOString(),
      restartedAt: isRestart ? new Date().toISOString() : cachedSnapshot.restartedAt,
      services: nextServices,
      chatgpt: nextChatgpt,
    };
    cachedSnapshot = updated;
    return updated;
  }

  // Full verification across all services in parallel
  const [gemini, antigravity, github, vps, bobDns, chatgpt, dhan] = await Promise.all([
    checkGeminiConnection(),
    checkAntigravityConnection(),
    checkGithubConnection(),
    checkVpsConnection(isRestart),
    checkDnsConnection(isRestart),
    verifyChatGptIntegration(),
    checkDhanConnection(),
  ]);
  const aiStudio = await checkGoogleAiStudioConnection(gemini);

  const syncedApps = getSyncedMobileApps();
  const linkedItems: ConnectionCheckItem[] = [];
  for (const app of syncedApps) {
    let current = app;
    if (isRestart) {
      try {
        const updatedApps = resyncMobileApp(app.id);
        const match = updatedApps.find((a) => a.id === app.id);
        if (match) current = match;
      } catch {
        // Keep current record
      }
    }
    linkedItems.push({
      id: `linked:${current.id}`,
      label: current.appName,
      group: 'app',
      state: current.status === 'synced' ? 'connected' : 'degraded',
      stateLabel: current.status === 'synced' ? 'Connected' : 'Needs Sync',
      message: `${current.appName} (${current.protocol.replace('_', ' ')}) synced at ${new Date(current.lastSyncedAt).toLocaleTimeString()}.`,
      checkedAt: new Date().toISOString(),
    });
  }

  const now = new Date().toISOString();
  const snapshot: ConnectionsStatusSnapshot = {
    checkedAt: now,
    restartedAt: isRestart ? now : cachedSnapshot?.restartedAt,
    services: [
      gemini,
      aiStudio,
      antigravity,
      github,
      vps,
      bobDns,
      toChatGptConnectionItem(chatgpt),
      dhan,
      ...linkedItems,
    ],
    chatgpt,
  };
  cachedSnapshot = snapshot;
  return snapshot;
}

export async function getCachedOrLiveConnections(): Promise<ConnectionsStatusSnapshot> {
  if (cachedSnapshot) {
    const ageMs = Date.now() - Date.parse(cachedSnapshot.checkedAt);
    if (!Number.isNaN(ageMs) && ageMs < 60_000) {
      return cachedSnapshot;
    }
  }
  return verifyAllConnections({ restart: false });
}
