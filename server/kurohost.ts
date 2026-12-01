import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  DeployRecord,
  GithubVerifyResult,
  KurohostProbeResult,
  ProjectSummary,
  VpsResourceMetrics,
} from '../src/types/studio.ts';
import {
  commitProjectChanges,
  generateKurohostConfigs,
  getProjectInternal,
  listProjects,
  runGit,
  toPublicProject,
  updateProjectInternal,
  writeProjectFile,
} from './workspace.ts';

const execFileAsync = promisify(execFile);
const WORKSPACES_ROOT = path.resolve(process.cwd(), '.workspaces');
const VPS_METRICS_FILE = path.join(WORKSPACES_ROOT, '_vps_metrics.json');

export async function verifyGithubRepo(
  owner: string,
  repo: string,
  token?: string
): Promise<GithubVerifyResult> {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  if (!cleanOwner || !cleanRepo) {
    return { ok: false, error: 'GitHub owner and repository name are required.' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Wislee-de-Genie',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: String(data.message || `GitHub API returned ${res.status}`),
      };
    }

    const defaultBranch = String(data.default_branch || 'main');
    let latestSha: string | undefined;
    try {
      const refRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/commits/${encodeURIComponent(defaultBranch)}`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      if (refRes.ok) {
        const refData = (await refRes.json()) as { sha?: string };
        latestSha = refData.sha;
      }
    } catch {
      // Branch might be empty on brand-new repo
    }

    return {
      ok: true,
      fullName: String(data.full_name || `${cleanOwner}/${cleanRepo}`),
      private: Boolean(data.private),
      defaultBranch,
      latestSha,
      htmlUrl: String(data.html_url || `https://github.com/${cleanOwner}/${cleanRepo}`),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error reaching GitHub API',
    };
  }
}

export async function pushProjectToGithub(
  projectId: string,
  branchOverride?: string
): Promise<{ ok: boolean; output: string; remoteSha?: string; project: ProjectSummary }> {
  const project = getProjectInternal(projectId);
  const { owner, repo, branch, token } = project.github;

  if (!owner || !repo) {
    throw new Error('Configure GitHub owner and repository name before pushing.');
  }
  if (!token) {
    throw new Error('A GitHub Personal Access Token (repo scope) is required to push commits.');
  }

  const targetBranch = branchOverride || branch || 'main';
  await commitProjectChanges(projectId, `Sync ${project.name} snapshot`);

  const remoteUrl = `https://x-access-token:${encodeURIComponent(token)}@github.com/${owner}/${repo}.git`;

  try {
    const output = await runGit(projectId, ['push', '-u', remoteUrl, `HEAD:refs/heads/${targetBranch}`]);
    const headSha = await runGit(projectId, ['rev-parse', 'HEAD']);
    const updated = updateProjectInternal(projectId, (p) => ({
      ...p,
      github: {
        ...p.github,
        branch: targetBranch,
        lastSyncedAt: new Date().toISOString(),
        lastRemoteSha: headSha,
      },
    }));
    return {
      ok: true,
      output: output || `Pushed ${headSha.slice(0, 7)} to ${owner}/${repo} (${targetBranch})`,
      remoteSha: headSha,
      project: toPublicProject(updated),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const sanitized = rawMsg.split(encodeURIComponent(token)).join('***').split(token).join('***');
    throw new Error(`GitHub push failed: ${sanitized}`);
  }
}

function checkTcpSocket(host: string, port: number, timeoutMs = 4000): Promise<{ ok: boolean; latencyMs: number | null; message: string }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (ok: boolean, message: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        ok,
        latencyMs: ok ? Date.now() - started : null,
        message,
      });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true, `TCP connection established to ${host}:${port}`));
    socket.on('timeout', () => finish(false, `TCP connection to ${host}:${port} timed out after ${timeoutMs}ms`));
    socket.on('error', (err) => finish(false, err.message));
    socket.connect(port, host);
  });
}

export async function probeKurohostVps(projectId: string): Promise<{ probe: KurohostProbeResult; project: ProjectSummary }> {
  const project = getProjectInternal(projectId);
  const kh = project.kurohost;

  let tcpReachable = false;
  let tcpLatencyMs: number | null = null;
  let tcpMessage = 'No VPS host IP or hostname configured.';

  if (kh.host && kh.host.trim()) {
    const tcp = await checkTcpSocket(kh.host.trim(), kh.sshPort || 22);
    tcpReachable = tcp.ok;
    tcpLatencyMs = tcp.latencyMs;
    tcpMessage = tcp.message;
  }

  let httpStatus: number | null = null;
  let httpLatencyMs: number | null = null;
  let httpMessage = 'No domain or webhook URL configured for HTTP probe.';

  const targetUrl = kh.deployWebhookUrl?.trim() || (kh.domain?.trim() ? (kh.domain.startsWith('http') ? kh.domain : `https://${kh.domain}`) : '');
  if (targetUrl) {
    const started = Date.now();
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
      });
      httpStatus = res.status;
      httpLatencyMs = Date.now() - started;
      httpMessage = `HTTP ${res.status} ${res.statusText || ''}`.trim();
    } catch (err) {
      httpMessage = err instanceof Error ? err.message : 'HTTP probe failed';
    }
  }

  const checkedAt = new Date().toISOString();
  const isReachable = tcpReachable || (httpStatus !== null && httpStatus < 500);

  const updated = updateProjectInternal(projectId, (p) => ({
    ...p,
    kurohost: {
      ...p.kurohost,
      lastProbedAt: checkedAt,
      lastProbeStatus: isReachable ? 'reachable' : 'unreachable',
      lastProbeLatencyMs: tcpLatencyMs ?? httpLatencyMs ?? undefined,
      lastProbeMessage: tcpReachable ? tcpMessage : httpMessage,
    },
  }));

  return {
    probe: {
      tcpReachable,
      tcpLatencyMs,
      tcpMessage,
      httpStatus,
      httpLatencyMs,
      httpMessage,
      checkedAt,
    },
    project: toPublicProject(updated),
  };
}

export function scaffoldKurohostFiles(projectId: string): { writtenFiles: string[]; project: ProjectSummary } {
  const project = getProjectInternal(projectId);
  const configs = generateKurohostConfigs(project);
  const writtenFiles: string[] = [];
  for (const [relPath, content] of Object.entries(configs)) {
    writeProjectFile(projectId, relPath, content);
    writtenFiles.push(relPath);
  }
  const updated = getProjectInternal(projectId);
  return { writtenFiles, project: toPublicProject(updated) };
}

export async function deployToKurohost(
  projectId: string,
  options: { commitMessage?: string; pushGithubFirst?: boolean }
): Promise<{ record: DeployRecord; project: ProjectSummary; sshCommand: string }> {
  const started = Date.now();
  const project = getProjectInternal(projectId);
  const kh = project.kurohost;

  // Ensure Kurohost configs exist
  const configs = generateKurohostConfigs(project);
  for (const [relPath, content] of Object.entries(configs)) {
    const targetPath = path.join(project.id, relPath);
    void targetPath;
    writeProjectFile(projectId, relPath, content);
  }

  const commitRes = await commitProjectChanges(
    projectId,
    options.commitMessage || `Release ${project.name} for Kurohost VPS`
  );

  if (options.pushGithubFirst && project.github.owner && project.github.repo && project.github.token) {
    await pushProjectToGithub(projectId);
  }

  const targetHost = kh.domain || kh.host || 'kurohost-bundle';
  const sshHost = kh.host || '103.207.183.21';
  const sshUser = kh.sshUser || 'root';
  const sshPort = kh.sshPort || 22;
  const appDir = kh.appDir || `/var/www/${project.id}`;
  const keyFlag = kh.identityFilePath ? `-i "${kh.identityFilePath}" -o IdentitiesOnly=yes ` : '';
  const sshCommand = `scp ${keyFlag}-P ${sshPort} ${project.id}-release.tar.gz ${sshUser}@${sshHost}:/tmp/ && ssh ${keyFlag}-p ${sshPort} ${sshUser}@${sshHost} "mkdir -p ${appDir} && tar -xzf /tmp/${project.id}-release.tar.gz -C ${appDir} && cd ${appDir} && bash setup-kurohost.sh"`;

  let status: DeployRecord['status'] = 'bundled';
  let summary = `Prepared release commit ${commitRes.shortSha}. Download bundle or run rsync/SSH command to deploy to ${sshHost}.`;
  let httpStatus: number | undefined;

  if (kh.deployMethod === 'webhook' && kh.deployWebhookUrl && kh.deployWebhookUrl.trim()) {
    const payload = JSON.stringify({
      event: 'wislee.deploy',
      projectId: project.id,
      projectName: project.name,
      commitSha: commitRes.sha,
      commitMessage: commitRes.message,
      branch: project.github.branch || 'main',
      repository: project.github.owner && project.github.repo ? `${project.github.owner}/${project.github.repo}` : undefined,
      appDir,
      appPort: kh.appPort,
      processManager: kh.processManager,
      timestamp: new Date().toISOString(),
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'Wislee-de-Genie-Deployer/1.0',
    };
    if (kh.deploySecret) {
      const sig = crypto.createHmac('sha256', kh.deploySecret).update(payload).digest('hex');
      headers['X-Wislee-Signature'] = `sha256=${sig}`;
    }

    try {
      const res = await fetch(kh.deployWebhookUrl.trim(), {
        method: 'POST',
        headers,
        body: payload,
        signal: AbortSignal.timeout(12000),
      });
      httpStatus = res.status;
      const bodyText = await res.text().catch(() => '');
      if (res.ok) {
        status = 'success';
        summary = `Webhook accepted (${res.status}) for commit ${commitRes.shortSha}. ${bodyText.slice(0, 140)}`.trim();
      } else {
        status = 'failed';
        summary = `Webhook returned HTTP ${res.status}: ${bodyText.slice(0, 180) || res.statusText}`;
      }
    } catch (err) {
      status = 'failed';
      summary = `Webhook dispatch failed: ${err instanceof Error ? err.message : 'Network error'}`;
    }
  }

  const record: DeployRecord = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    commitSha: commitRes.shortSha,
    commitMessage: commitRes.message,
    targetHost,
    method: kh.deployMethod,
    status,
    durationMs: Date.now() - started,
    summary,
    httpStatus,
  };

  const updated = updateProjectInternal(projectId, (p) => ({
    ...p,
    deployments: [record, ...p.deployments].slice(0, 30),
  }));

  return {
    record,
    project: toPublicProject(updated),
    sshCommand,
  };
}

// ============================================================================
// VPS Host Server Storage & Memory Utilization Telemetry
// ============================================================================

interface StoredVpsReport {
  hostAlias: string;
  host: string;
  storageUsedBytes: number;
  storageTotalBytes: number;
  storageFreeBytes: number;
  mountPath: string;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  memoryFreeBytes: number;
  cpuCores: number;
  loadAvg1m: number;
  uptimeSeconds: number;
  reportedAt: string;
}

let cachedTcpProbe: {
  host: string;
  port: number;
  reachable: boolean;
  latencyMs: number | null;
  checkedAt: number;
} | null = null;

function getDirectorySizeBytes(dirPath: string, depth = 0): number {
  if (depth > 6 || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += getDirectorySizeBytes(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(fullPath).size;
        } catch {
          // Ignore transient unreadable file
        }
      }
    }
  } catch {
    // Ignore unreadable directory
  }
  return total;
}

function readPersistedVpsReport(): StoredVpsReport | null {
  try {
    if (fs.existsSync(VPS_METRICS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VPS_METRICS_FILE, 'utf-8')) as Partial<StoredVpsReport>;
      if (
        typeof parsed.storageTotalBytes === 'number' &&
        parsed.storageTotalBytes > 0 &&
        typeof parsed.memoryTotalBytes === 'number' &&
        parsed.memoryTotalBytes > 0
      ) {
        return {
          hostAlias: parsed.hostAlias || 'wizzgames-server',
          host: parsed.host || '103.207.183.21',
          storageUsedBytes: Math.max(0, Number(parsed.storageUsedBytes) || 0),
          storageTotalBytes: Math.max(1, Number(parsed.storageTotalBytes) || 1),
          storageFreeBytes: Math.max(
            0,
            Number(parsed.storageFreeBytes) ||
              Math.max(0, Number(parsed.storageTotalBytes) - Number(parsed.storageUsedBytes || 0))
          ),
          mountPath: parsed.mountPath || '/',
          memoryUsedBytes: Math.max(0, Number(parsed.memoryUsedBytes) || 0),
          memoryTotalBytes: Math.max(1, Number(parsed.memoryTotalBytes) || 1),
          memoryFreeBytes: Math.max(
            0,
            Number(parsed.memoryFreeBytes) ||
              Math.max(0, Number(parsed.memoryTotalBytes) - Number(parsed.memoryUsedBytes || 0))
          ),
          cpuCores: Math.max(1, Number(parsed.cpuCores) || 1),
          loadAvg1m: Math.max(0, Number(parsed.loadAvg1m) || 0),
          uptimeSeconds: Math.max(0, Number(parsed.uptimeSeconds) || 0),
          reportedAt: parsed.reportedAt || new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore corrupted cache
  }
  return null;
}

function parseRawLinuxStats(rawText: string): {
  storageTotalBytes?: number;
  storageUsedBytes?: number;
  storageFreeBytes?: number;
  memoryTotalBytes?: number;
  memoryUsedBytes?: number;
  memoryFreeBytes?: number;
  cpuCores?: number;
  loadAvg1m?: number;
  uptimeSeconds?: number;
} {
  const result: {
    storageTotalBytes?: number;
    storageUsedBytes?: number;
    storageFreeBytes?: number;
    memoryTotalBytes?: number;
    memoryUsedBytes?: number;
    memoryFreeBytes?: number;
    cpuCores?: number;
    loadAvg1m?: number;
    uptimeSeconds?: number;
  } = {};

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Match `df -B1 /` output row: /dev/vda1 52710469632 14231203840 36123123712 29% /
    if (/^\S+\s+\d+\s+\d+\s+\d+\s+\d+%/.test(line)) {
      const parts = line.split(/\s+/);
      const total = Number(parts[1]);
      const used = Number(parts[2]);
      const avail = Number(parts[3]);
      if (Number.isFinite(total) && total > 0) {
        result.storageTotalBytes = total;
        result.storageUsedBytes = Number.isFinite(used) ? used : 0;
        result.storageFreeBytes = Number.isFinite(avail) ? avail : Math.max(0, total - (used || 0));
      }
    }
    // Match `free -b` Mem row: Mem: 4123456789 1987654321 1234567890 ...
    if (/^Mem:\s+\d+\s+\d+/i.test(line)) {
      const parts = line.split(/\s+/);
      const total = Number(parts[1]);
      const used = Number(parts[2]);
      const avail = Number(parts[6] || parts[3]);
      if (Number.isFinite(total) && total > 0) {
        result.memoryTotalBytes = total;
        result.memoryUsedBytes = Number.isFinite(used) ? used : 0;
        result.memoryFreeBytes = Number.isFinite(avail) ? avail : Math.max(0, total - (used || 0));
      }
    }
    // Match explicit key=value lines from sync helper
    const kvMatch = line.match(/^([A-Z0-9_]+)=(.+)$/);
    if (kvMatch) {
      const [, key, val] = kvMatch;
      const num = Number(val.trim());
      if (key === 'DISK_TOTAL' && Number.isFinite(num)) result.storageTotalBytes = num;
      if (key === 'DISK_USED' && Number.isFinite(num)) result.storageUsedBytes = num;
      if (key === 'DISK_FREE' && Number.isFinite(num)) result.storageFreeBytes = num;
      if (key === 'MEM_TOTAL' && Number.isFinite(num)) result.memoryTotalBytes = num;
      if (key === 'MEM_USED' && Number.isFinite(num)) result.memoryUsedBytes = num;
      if (key === 'MEM_FREE' && Number.isFinite(num)) result.memoryFreeBytes = num;
      if (key === 'CPU_CORES' && Number.isFinite(num)) result.cpuCores = num;
      if (key === 'LOAD_1M' && Number.isFinite(num)) result.loadAvg1m = num;
      if (key === 'UPTIME_SEC' && Number.isFinite(num)) result.uptimeSeconds = num;
    }
  }
  return result;
}

async function tryPullLiveVpsMetricsViaSsh(params: {
  host: string;
  sshUser: string;
  sshPort: number;
  identityFilePath: string;
}): Promise<ReturnType<typeof parseRawLinuxStats> | null> {
  const keyCandidates = [process.env.VPS_SSH_KEY_PATH, params.identityFilePath].filter(
    (p): p is string => Boolean(p && p.trim() && fs.existsSync(p.trim()))
  );
  if (keyCandidates.length === 0 || !params.host.trim()) {
    return null;
  }

  const keyPath = keyCandidates[0].trim();
  const remoteCmd =
    "df -B1 / | tail -n 1; free -b | grep -i '^Mem:'; echo CPU_CORES=$(nproc 2>/dev/null || echo 1); echo LOAD_1M=$(cut -d' ' -f1 /proc/loadavg 2>/dev/null || echo 0); echo UPTIME_SEC=$(cut -d'.' -f1 /proc/uptime 2>/dev/null || echo 0)";

  try {
    const { stdout } = await execFileAsync(
      'ssh',
      [
        '-i',
        keyPath,
        '-o',
        'IdentitiesOnly=yes',
        '-o',
        'BatchMode=yes',
        '-o',
        'StrictHostKeyChecking=accept-new',
        '-o',
        'ConnectTimeout=3',
        '-p',
        String(params.sshPort || 22),
        `${params.sshUser || 'root'}@${params.host.trim()}`,
        remoteCmd,
      ],
      { timeout: 5000 }
    );
    const parsed = parseRawLinuxStats(stdout);
    if (parsed.storageTotalBytes && parsed.memoryTotalBytes) {
      return parsed;
    }
  } catch {
    // SSH key unreachable or host refused non-interactive auth; fall back gracefully
  }
  return null;
}

function getRuntimeHostStats(): {
  storageUsedBytes: number;
  storageTotalBytes: number;
  storageFreeBytes: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  memoryFreeBytes: number;
  cpuCores: number;
  loadAvg1m: number;
  uptimeSeconds: number;
} {
  const memoryTotalBytes = os.totalmem();
  const memoryFreeBytes = os.freemem();
  const memoryUsedBytes = Math.max(0, memoryTotalBytes - memoryFreeBytes);

  let storageTotalBytes = 0;
  let storageFreeBytes = 0;
  let storageUsedBytes = 0;

  try {
    const stat = fs.statfsSync(process.cwd());
    const bsize = Number(stat.bsize) || 4096;
    storageTotalBytes = Number(stat.blocks) * bsize;
    storageFreeBytes = Number(stat.bavail) * bsize;
    storageUsedBytes = Math.max(0, storageTotalBytes - Number(stat.bfree) * bsize);
  } catch {
    // Fallback if statfs is unavailable
    storageTotalBytes = 50 * 1024 ** 3;
    storageUsedBytes = 12 * 1024 ** 3;
    storageFreeBytes = storageTotalBytes - storageUsedBytes;
  }

  return {
    storageUsedBytes,
    storageTotalBytes,
    storageFreeBytes,
    memoryUsedBytes,
    memoryTotalBytes,
    memoryFreeBytes,
    cpuCores: os.cpus().length || 1,
    loadAvg1m: Number((os.loadavg()[0] || 0).toFixed(2)),
    uptimeSeconds: Math.round(os.uptime()),
  };
}

function buildVpsSyncCommand(params: {
  host: string;
  sshUser: string;
  sshPort: number;
  identityFilePath: string;
  appOrigin?: string;
}): string {
  const keyFlag = params.identityFilePath
    ? `-i "${params.identityFilePath}" -o IdentitiesOnly=yes `
    : '';
  const origin = (params.appOrigin || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const remoteScript =
    "df -B1 / | tail -n 1; free -b | grep -i '^Mem:'; echo CPU_CORES=$(nproc); echo LOAD_1M=$(cut -d' ' -f1 /proc/loadavg); echo UPTIME_SEC=$(cut -d'.' -f1 /proc/uptime)";
  return `ssh ${keyFlag}-p ${params.sshPort} ${params.sshUser}@${params.host} "${remoteScript}" | curl -sS -X POST "${origin}/api/kurohost/metrics/report" -H "Content-Type: text/plain" --data-binary @-`;
}

export async function getVpsResourceMetrics(options?: {
  projectId?: string;
  forceProbe?: boolean;
  appOrigin?: string;
}): Promise<VpsResourceMetrics> {
  let hostAlias = 'wizzgames-server';
  let host = '103.207.183.21';
  let sshUser = 'root';
  let sshPort = 22;
  let identityFilePath = 'C:/Users/WELCOME/.ssh/SVC-02896-ssh-key.pem';

  try {
    if (options?.projectId) {
      const proj = getProjectInternal(options.projectId);
      hostAlias = proj.kurohost.hostAlias || hostAlias;
      host = proj.kurohost.host || host;
      sshUser = proj.kurohost.sshUser || sshUser;
      sshPort = proj.kurohost.sshPort || sshPort;
      identityFilePath = proj.kurohost.identityFilePath || identityFilePath;
    } else {
      const all = await listProjects();
      if (all[0]?.kurohost) {
        hostAlias = all[0].kurohost.hostAlias || hostAlias;
        host = all[0].kurohost.host || host;
        sshUser = all[0].kurohost.sshUser || sshUser;
        sshPort = all[0].kurohost.sshPort || sshPort;
        identityFilePath = all[0].kurohost.identityFilePath || identityFilePath;
      }
    }
  } catch {
    // Use default wizzgames-server profile
  }

  // TCP reachability probe (cached for 60s unless forced)
  const now = Date.now();
  let tcpReachable: boolean | null = cachedTcpProbe?.host === host ? cachedTcpProbe.reachable : null;
  let tcpLatencyMs: number | null = cachedTcpProbe?.host === host ? cachedTcpProbe.latencyMs : null;

  if (
    host &&
    (options?.forceProbe ||
      !cachedTcpProbe ||
      cachedTcpProbe.host !== host ||
      cachedTcpProbe.port !== sshPort ||
      now - cachedTcpProbe.checkedAt > 60_000)
  ) {
    const tcp = await checkTcpSocket(host, sshPort, 2500);
    tcpReachable = tcp.ok;
    tcpLatencyMs = tcp.latencyMs;
    cachedTcpProbe = {
      host,
      port: sshPort,
      reachable: tcp.ok,
      latencyMs: tcp.latencyMs,
      checkedAt: now,
    };
  }

  const workspaceBytes = getDirectorySizeBytes(WORKSPACES_ROOT);
  const syncCommand = buildVpsSyncCommand({
    host,
    sshUser,
    sshPort,
    identityFilePath,
    appOrigin: options?.appOrigin,
  });

  // 1. Try direct SSH live pull if private key is mounted locally
  const liveSsh = await tryPullLiveVpsMetricsViaSsh({
    host,
    sshUser,
    sshPort,
    identityFilePath,
  });

  if (liveSsh && liveSsh.storageTotalBytes && liveSsh.memoryTotalBytes) {
    const storageTotal = Math.max(1, liveSsh.storageTotalBytes);
    const storageUsed = Math.max(0, liveSsh.storageUsedBytes ?? 0);
    const storageFree = Math.max(0, liveSsh.storageFreeBytes ?? storageTotal - storageUsed);
    const memTotal = Math.max(1, liveSsh.memoryTotalBytes);
    const memUsed = Math.max(0, liveSsh.memoryUsedBytes ?? 0);
    const memFree = Math.max(0, liveSsh.memoryFreeBytes ?? memTotal - memUsed);

    return {
      hostAlias,
      host,
      sshUser,
      sshPort,
      source: 'vps-live',
      tcpReachable: true,
      tcpLatencyMs,
      storage: {
        usedBytes: storageUsed,
        totalBytes: storageTotal,
        freeBytes: storageFree,
        usedPercent: Math.min(100, Math.round((storageUsed / storageTotal) * 100)),
        mountPath: '/',
        workspaceBytes,
      },
      memory: {
        usedBytes: memUsed,
        totalBytes: memTotal,
        freeBytes: memFree,
        usedPercent: Math.min(100, Math.round((memUsed / memTotal) * 100)),
      },
      cpuCores: liveSsh.cpuCores || 1,
      loadAvg1m: liveSsh.loadAvg1m || 0,
      uptimeSeconds: liveSsh.uptimeSeconds || 0,
      updatedAt: new Date().toISOString(),
      syncCommand,
    };
  }

  // 2. Use persisted VPS report if the user synced from wizzgames-server
  const synced = readPersistedVpsReport();
  if (synced) {
    return {
      hostAlias: synced.hostAlias || hostAlias,
      host: synced.host || host,
      sshUser,
      sshPort,
      source: 'vps-synced',
      tcpReachable,
      tcpLatencyMs,
      storage: {
        usedBytes: synced.storageUsedBytes,
        totalBytes: synced.storageTotalBytes,
        freeBytes: synced.storageFreeBytes,
        usedPercent: Math.min(100, Math.round((synced.storageUsedBytes / synced.storageTotalBytes) * 100)),
        mountPath: synced.mountPath,
        workspaceBytes,
      },
      memory: {
        usedBytes: synced.memoryUsedBytes,
        totalBytes: synced.memoryTotalBytes,
        freeBytes: synced.memoryFreeBytes,
        usedPercent: Math.min(100, Math.round((synced.memoryUsedBytes / synced.memoryTotalBytes) * 100)),
      },
      cpuCores: synced.cpuCores,
      loadAvg1m: synced.loadAvg1m,
      uptimeSeconds: synced.uptimeSeconds,
      updatedAt: synced.reportedAt,
      syncCommand,
    };
  }

  // 3. Fall back to live server host runtime stats (real OS memory + filesystem stats)
  const runtime = getRuntimeHostStats();
  return {
    hostAlias,
    host,
    sshUser,
    sshPort,
    source: 'host-runtime',
    tcpReachable,
    tcpLatencyMs,
    storage: {
      usedBytes: runtime.storageUsedBytes,
      totalBytes: runtime.storageTotalBytes,
      freeBytes: runtime.storageFreeBytes,
      usedPercent: Math.min(100, Math.round((runtime.storageUsedBytes / Math.max(1, runtime.storageTotalBytes)) * 100)),
      mountPath: '/',
      workspaceBytes,
    },
    memory: {
      usedBytes: runtime.memoryUsedBytes,
      totalBytes: runtime.memoryTotalBytes,
      freeBytes: runtime.memoryFreeBytes,
      usedPercent: Math.min(100, Math.round((runtime.memoryUsedBytes / Math.max(1, runtime.memoryTotalBytes)) * 100)),
    },
    cpuCores: runtime.cpuCores,
    loadAvg1m: runtime.loadAvg1m,
    uptimeSeconds: runtime.uptimeSeconds,
    updatedAt: new Date().toISOString(),
    syncCommand,
  };
}

export async function saveReportedVpsMetrics(input: {
  rawText?: string;
  hostAlias?: string;
  host?: string;
  storageTotalBytes?: number;
  storageUsedBytes?: number;
  storageFreeBytes?: number;
  memoryTotalBytes?: number;
  memoryUsedBytes?: number;
  memoryFreeBytes?: number;
  cpuCores?: number;
  loadAvg1m?: number;
  uptimeSeconds?: number;
  projectId?: string;
  appOrigin?: string;
}): Promise<VpsResourceMetrics> {
  const parsed = input.rawText ? parseRawLinuxStats(input.rawText) : {};
  const storageTotalBytes = Number(input.storageTotalBytes ?? parsed.storageTotalBytes);
  const storageUsedBytes = Number(input.storageUsedBytes ?? parsed.storageUsedBytes);
  const memoryTotalBytes = Number(input.memoryTotalBytes ?? parsed.memoryTotalBytes);
  const memoryUsedBytes = Number(input.memoryUsedBytes ?? parsed.memoryUsedBytes);

  if (
    !Number.isFinite(storageTotalBytes) ||
    storageTotalBytes <= 0 ||
    !Number.isFinite(memoryTotalBytes) ||
    memoryTotalBytes <= 0
  ) {
    throw new Error(
      'Could not parse valid storage and memory totals. Paste the output of `df -B1 / && free -b` from your Kurohost VPS.'
    );
  }

  const report: StoredVpsReport = {
    hostAlias: input.hostAlias || 'wizzgames-server',
    host: input.host || '103.207.183.21',
    storageTotalBytes,
    storageUsedBytes: Number.isFinite(storageUsedBytes) ? Math.max(0, storageUsedBytes) : 0,
    storageFreeBytes:
      Number.isFinite(Number(input.storageFreeBytes ?? parsed.storageFreeBytes))
        ? Math.max(0, Number(input.storageFreeBytes ?? parsed.storageFreeBytes))
        : Math.max(0, storageTotalBytes - (storageUsedBytes || 0)),
    mountPath: '/',
    memoryTotalBytes,
    memoryUsedBytes: Number.isFinite(memoryUsedBytes) ? Math.max(0, memoryUsedBytes) : 0,
    memoryFreeBytes:
      Number.isFinite(Number(input.memoryFreeBytes ?? parsed.memoryFreeBytes))
        ? Math.max(0, Number(input.memoryFreeBytes ?? parsed.memoryFreeBytes))
        : Math.max(0, memoryTotalBytes - (memoryUsedBytes || 0)),
    cpuCores: Math.max(1, Number(input.cpuCores ?? parsed.cpuCores) || 1),
    loadAvg1m: Math.max(0, Number(input.loadAvg1m ?? parsed.loadAvg1m) || 0),
    uptimeSeconds: Math.max(0, Number(input.uptimeSeconds ?? parsed.uptimeSeconds) || 0),
    reportedAt: new Date().toISOString(),
  };

  fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  fs.writeFileSync(VPS_METRICS_FILE, JSON.stringify(report, null, 2), 'utf-8');

  return getVpsResourceMetrics({ projectId: input.projectId, appOrigin: input.appOrigin });
}

