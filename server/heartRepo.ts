import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ChildExportApprovalRequest,
  ChildSubbranchStatus,
  ExportApprovalStatus,
  ExportDeployTarget,
  HeartRepoConfigPublic,
} from '../src/types/studio.ts';
import { recordAuditLog } from './auditAndCheckpoints.ts';
import {
  WORKSPACES_ROOT,
  commitProjectChanges,
  getProjectDir,
  getProjectInternal,
  listProjects,
  runGit,
} from './workspace.ts';

const execFileAsync = promisify(execFile);

const HEART_REPO_FILE = path.join(WORKSPACES_ROOT, '_heart_repo.json');
const EXPORT_APPROVALS_FILE = path.join(WORKSPACES_ROOT, '_export_approvals.json');

interface HeartRepoConfigInternal {
  owner: string;
  repo: string;
  mainBranch: string;
  childBranchPrefix: string;
  token?: string;
  lastVerifiedAt?: string;
  lastSyncedAt?: string;
  lastRemoteSha?: string;
  remoteHtmlUrl?: string;
  remoteBranches?: string[];
  subbranchSyncedAt: Record<string, string>;
}

interface ExportApprovalsStore {
  requests: ChildExportApprovalRequest[];
}

const VALID_OWNER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;
const VALID_REPO_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const VALID_BRANCH_RE = /^[a-zA-Z0-9._/-]{1,120}$/;

function ensureRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

function readHeartRepoInternal(): HeartRepoConfigInternal {
  ensureRoot();
  const fallback: HeartRepoConfigInternal = {
    owner: 'wislee-vi',
    repo: 'Wislee_apps',
    mainBranch: 'main',
    childBranchPrefix: 'apps/',
    subbranchSyncedAt: {},
  };
  if (!fs.existsSync(HEART_REPO_FILE)) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(HEART_REPO_FILE, 'utf-8')) as Partial<HeartRepoConfigInternal>;
    return {
      owner: typeof parsed.owner === 'string' && parsed.owner ? parsed.owner : 'wislee-vi',
      repo: typeof parsed.repo === 'string' && parsed.repo ? parsed.repo : 'Wislee_apps',
      mainBranch: typeof parsed.mainBranch === 'string' && parsed.mainBranch ? parsed.mainBranch : 'main',
      childBranchPrefix:
        typeof parsed.childBranchPrefix === 'string' && parsed.childBranchPrefix
          ? parsed.childBranchPrefix
          : 'apps/',
      token: typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : undefined,
      lastVerifiedAt: parsed.lastVerifiedAt,
      lastSyncedAt: parsed.lastSyncedAt,
      lastRemoteSha: parsed.lastRemoteSha,
      remoteHtmlUrl: parsed.remoteHtmlUrl,
      remoteBranches: Array.isArray(parsed.remoteBranches) ? parsed.remoteBranches : [],
      subbranchSyncedAt: parsed.subbranchSyncedAt && typeof parsed.subbranchSyncedAt === 'object'
        ? parsed.subbranchSyncedAt
        : {},
    };
  } catch {
    return fallback;
  }
}

function writeHeartRepoInternal(cfg: HeartRepoConfigInternal): void {
  ensureRoot();
  fs.writeFileSync(HEART_REPO_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
}

function readExportApprovals(): ExportApprovalsStore {
  ensureRoot();
  if (!fs.existsSync(EXPORT_APPROVALS_FILE)) {
    return { requests: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(EXPORT_APPROVALS_FILE, 'utf-8')) as ExportApprovalsStore;
    return { requests: Array.isArray(parsed.requests) ? parsed.requests : [] };
  } catch {
    return { requests: [] };
  }
}

function writeExportApprovals(store: ExportApprovalsStore): void {
  ensureRoot();
  fs.writeFileSync(
    EXPORT_APPROVALS_FILE,
    JSON.stringify({ requests: store.requests.slice(0, 200) }, null, 2),
    'utf-8'
  );
}

function resolveGithubToken(cfg: HeartRepoConfigInternal): string | undefined {
  return cfg.token || process.env.GITHUB_TOKEN?.trim() || undefined;
}

function sanitizeOwner(owner: string): string {
  const clean = owner.trim();
  if (clean && !VALID_OWNER_RE.test(clean)) {
    throw new Error('Invalid GitHub owner/organization name.');
  }
  return clean;
}

function sanitizeRepo(repo: string): string {
  const clean = repo.trim();
  if (clean && !VALID_REPO_RE.test(clean)) {
    throw new Error('Invalid GitHub repository name.');
  }
  return clean;
}

function sanitizeBranch(branch: string, fallback = 'main'): string {
  const clean = branch.trim().replace(/^\/+|\/+$/g, '');
  if (!clean) return fallback;
  if (!VALID_BRANCH_RE.test(clean) || clean.includes('..') || clean.startsWith('-')) {
    throw new Error('Invalid Git branch name.');
  }
  return clean;
}

function sanitizePrefix(prefix: string): string {
  const clean = prefix.trim().replace(/^\/+/, '');
  if (!clean) return 'apps/';
  const withSlash = clean.endsWith('/') ? clean : `${clean}/`;
  if (!VALID_BRANCH_RE.test(withSlash) || withSlash.includes('..') || withSlash.startsWith('-')) {
    throw new Error('Invalid child subbranch prefix.');
  }
  return withSlash;
}

export function getChildSubbranchName(projectId: string, prefixOverride?: string): string {
  const cfg = readHeartRepoInternal();
  const prefix = prefixOverride || cfg.childBranchPrefix || 'apps/';
  const cleanId = projectId.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  return `${prefix}${cleanId}`;
}

export function getHeartRepoConfigPublic(): HeartRepoConfigPublic {
  const cfg = readHeartRepoInternal();
  return {
    owner: cfg.owner,
    repo: cfg.repo,
    mainBranch: cfg.mainBranch || 'main',
    childBranchPrefix: cfg.childBranchPrefix || 'apps/',
    hasToken: Boolean(resolveGithubToken(cfg)),
    lastVerifiedAt: cfg.lastVerifiedAt,
    lastSyncedAt: cfg.lastSyncedAt,
    lastRemoteSha: cfg.lastRemoteSha,
    remoteHtmlUrl: cfg.remoteHtmlUrl,
    remoteBranches: cfg.remoteBranches || [],
  };
}

export function updateHeartRepoConfig(input: {
  owner?: string;
  repo?: string;
  mainBranch?: string;
  childBranchPrefix?: string;
  token?: string;
  clearToken?: boolean;
  actor?: string;
}): HeartRepoConfigPublic {
  const current = readHeartRepoInternal();
  const next: HeartRepoConfigInternal = {
    ...current,
    owner: input.owner !== undefined ? sanitizeOwner(input.owner) : current.owner,
    repo: input.repo !== undefined ? sanitizeRepo(input.repo) || 'bob-de-genie' : current.repo,
    mainBranch:
      input.mainBranch !== undefined
        ? sanitizeBranch(input.mainBranch, 'main')
        : current.mainBranch,
    childBranchPrefix:
      input.childBranchPrefix !== undefined
        ? sanitizePrefix(input.childBranchPrefix)
        : current.childBranchPrefix,
    token: input.clearToken
      ? undefined
      : input.token && input.token.trim()
        ? input.token.trim()
        : current.token,
  };
  writeHeartRepoInternal(next);
  recordAuditLog({
    category: 'security',
    severity: 'info',
    action: 'heart_repo.config_updated',
    actor: input.actor || 'Admin',
    detail: `Updated Heart GitHub repository config: ${next.owner || '(unset)'}/${next.repo} (${next.mainBranch}, prefix ${next.childBranchPrefix}).`,
  });
  return getHeartRepoConfigPublic();
}

export async function verifyHeartGithubRepo(actor?: string): Promise<{
  ok: boolean;
  config: HeartRepoConfigPublic;
  branches: string[];
  message: string;
}> {
  const cfg = readHeartRepoInternal();
  if (!cfg.owner || !cfg.repo) {
    throw new Error('Configure Heart GitHub owner and repository name first.');
  }
  const token = resolveGithubToken(cfg);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Bob-de-Genie-Heart',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const repoRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`,
    { headers, signal: AbortSignal.timeout(9000) }
  );
  const repoJson = (await repoRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (!repoRes.ok) {
    throw new Error(String(repoJson.message || `GitHub API returned HTTP ${repoRes.status}`));
  }

  const branchesRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/branches?per_page=100`,
    { headers, signal: AbortSignal.timeout(9000) }
  );
  let branches: string[] = [];
  if (branchesRes.ok) {
    const bJson = (await branchesRes.json()) as Array<{ name?: string }>;
    if (Array.isArray(bJson)) {
      branches = bJson.map((b) => String(b.name || '')).filter(Boolean);
    }
  }

  let latestSha = cfg.lastRemoteSha;
  try {
    const commitRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/commits/${encodeURIComponent(cfg.mainBranch)}`,
      { headers, signal: AbortSignal.timeout(7000) }
    );
    if (commitRes.ok) {
      const cJson = (await commitRes.json()) as { sha?: string };
      if (cJson.sha) latestSha = cJson.sha;
    }
  } catch {
    // Empty repo or custom branch
  }

  cfg.lastVerifiedAt = new Date().toISOString();
  cfg.lastRemoteSha = latestSha;
  cfg.remoteHtmlUrl = String(repoJson.html_url || `https://github.com/${cfg.owner}/${cfg.repo}`);
  cfg.remoteBranches = branches;
  writeHeartRepoInternal(cfg);

  recordAuditLog({
    category: 'connection',
    severity: 'success',
    action: 'heart_repo.verified',
    actor: actor || 'Admin',
    detail: `Verified Heart GitHub repo ${cfg.owner}/${cfg.repo} (${branches.length} branches discovered).`,
  });

  return {
    ok: true,
    config: getHeartRepoConfigPublic(),
    branches,
    message: `Connected to ${cfg.owner}/${cfg.repo} · ${branches.length} remote branches.`,
  };
}

/**
 * Downloads The Heart directly from the configured GitHub repository (`main` branch tarball).
 * Strictly allowlisted to api.github.com with sanitized owner/repo/branch parameters.
 */
export async function downloadHeartFromGithub(actor?: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const cfg = readHeartRepoInternal();
  if (!cfg.owner || !cfg.repo) {
    throw new Error('Configure Heart GitHub owner and repository name before downloading from GitHub.');
  }
  const token = resolveGithubToken(cfg);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Bob-de-Genie-Heart',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const branch = sanitizeBranch(cfg.mainBranch, 'main');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/tarball/${encodeURIComponent(branch)}`;
  const res = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `GitHub tarball download failed (HTTP ${res.status}): ${errText.slice(0, 180) || 'Check repo name, branch, and PAT permissions.'}`
    );
  }

  const arrBuf = await res.arrayBuffer();
  const buffer = Buffer.from(arrBuf);
  const safeRepo = cfg.repo.replace(/[^a-zA-Z0-9._-]/g, '-');
  const safeBranch = branch.replace(/[^a-zA-Z0-9._-]/g, '-');
  const filename = `${safeRepo}-${safeBranch}-github-heart.tar.gz`;

  recordAuditLog({
    category: 'security',
    severity: 'info',
    action: 'heart_repo.downloaded_from_github',
    actor: actor || 'Admin',
    detail: `Downloaded Heart (${cfg.owner}/${cfg.repo}@${branch}) from GitHub (${(buffer.length / 1024).toFixed(1)} KB).`,
  });

  return { buffer, filename };
}

/**
 * Packages the live local Bob the Genie ("The Heart") main source codebase as a clean .tar.gz,
 * strictly excluding secrets (.env), runtime workspaces (.workspaces), node_modules, dist, and .git.
 */
export async function downloadHeartLocalMainBundle(actor?: string): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const rootDir = process.cwd();
  const { stdout } = await execFileAsync(
    'tar',
    [
      '-czf',
      '-',
      '--exclude=.git',
      '--exclude=node_modules',
      '--exclude=dist',
      '--exclude=.workspaces',
      '--exclude=.env',
      '--exclude=.env.local',
      '--exclude=.env.*.local',
      '.',
    ],
    { cwd: rootDir, encoding: 'buffer', maxBuffer: 80 * 1024 * 1024 }
  );

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `bob-de-genie-heart-main-${stamp}.tar.gz`;

  recordAuditLog({
    category: 'security',
    severity: 'info',
    action: 'heart_repo.downloaded_local_main',
    actor: actor || 'Admin',
    detail: `Downloaded local Heart (main) source bundle (${(stdout.length / 1024).toFixed(1)} KB, secrets excluded).`,
  });

  return { buffer: stdout, filename };
}

export async function listChildSubbranchStatuses(): Promise<ChildSubbranchStatus[]> {
  const cfg = readHeartRepoInternal();
  const remoteSet = new Set(cfg.remoteBranches || []);
  const allProjects = await listProjects();
  const projects = allProjects.filter((p) => !p.skill.isSystemHidden);

  const results: ChildSubbranchStatus[] = [];
  for (const p of projects) {
    const subbranchName = getChildSubbranchName(p.id, cfg.childBranchPrefix);
    let localBranchExists = false;
    let latestLocalSha: string | undefined;
    try {
      const branchesRaw = await runGit(p.id, ['branch', '--format=%(refname:short)']);
      const branches = branchesRaw.split('\n').map((s) => s.trim()).filter(Boolean);
      localBranchExists = branches.includes(subbranchName);
      const sha = await runGit(p.id, ['rev-parse', '--short', localBranchExists ? subbranchName : 'HEAD']);
      latestLocalSha = sha.trim() || undefined;
    } catch {
      // Workspace git not initialized yet
    }

    results.push({
      projectId: p.id,
      projectName: p.name,
      subbranchName,
      localBranchExists,
      remoteBranchExists: remoteSet.has(subbranchName),
      latestLocalSha,
      lastSyncedAt: cfg.subbranchSyncedAt[p.id],
      progressPercent: p.versionInfo?.progressPercent ?? (p.skill.buildStatus === 'built' ? 100 : 30),
      latestVersion: p.versionInfo?.latestVersion || 'v1.0',
    });
  }
  return results;
}

/**
 * Maintains an isolated Git subbranch (`apps/<child-id>`) for a child app,
 * and pushes it to the Heart GitHub repository when configured.
 */
export async function syncChildAppSubbranch(
  projectId: string,
  opts?: { pushToGithub?: boolean; actor?: string }
): Promise<{
  ok: boolean;
  subbranchName: string;
  pushedRemote: boolean;
  sha: string;
  message: string;
}> {
  const cfg = readHeartRepoInternal();
  const project = getProjectInternal(projectId);
  const subbranchName = sanitizeBranch(getChildSubbranchName(project.id, cfg.childBranchPrefix), `apps/${project.id}`);

  // 1. Commit any uncommitted changes in the child workspace
  await commitProjectChanges(project.id, `Subbranch snapshot for ${project.name} (${subbranchName})`);
  const headSha = (await runGit(project.id, ['rev-parse', 'HEAD'])).trim();

  // 2. Maintain/update the local subbranch pointer `apps/<id>` to HEAD without disrupting active branch
  await runGit(project.id, ['branch', '-f', subbranchName, 'HEAD']);

  let pushedRemote = false;
  let remoteNote = 'Local subbranch updated.';

  if (opts?.pushToGithub !== false && cfg.owner && cfg.repo) {
    const token = resolveGithubToken(cfg);
    if (!token) {
      remoteNote = 'Local subbranch updated (configure a GitHub PAT in Heart Repo to push to remote).';
    } else {
      const remoteUrl = `https://x-access-token:${encodeURIComponent(token)}@github.com/${cfg.owner}/${cfg.repo}.git`;
      try {
        await runGit(project.id, ['push', '-f', remoteUrl, `refs/heads/${subbranchName}:refs/heads/${subbranchName}`]);
        pushedRemote = true;
        const remoteSet = new Set(cfg.remoteBranches || []);
        remoteSet.add(subbranchName);
        cfg.remoteBranches = Array.from(remoteSet);
        cfg.lastSyncedAt = new Date().toISOString();
        remoteNote = `Synced & pushed to ${cfg.owner}/${cfg.repo} branch ${subbranchName}.`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Remote push failed';
        // Scrub any accidental token substring before bubbling error
        const safeMsg = msg.replace(new RegExp(encodeURIComponent(token), 'g'), '***').replaceAll(token, '***');
        throw new Error(`Local subbranch ${subbranchName} saved, but GitHub push failed: ${safeMsg}`);
      }
    }
  }

  cfg.subbranchSyncedAt[project.id] = new Date().toISOString();
  writeHeartRepoInternal(cfg);

  recordAuditLog({
    category: 'app',
    severity: 'success',
    action: 'heart_repo.subbranch_synced',
    actor: opts?.actor || 'Admin',
    targetId: project.id,
    targetName: project.name,
    detail: `${remoteNote} (${headSha.slice(0, 7)})`,
  });

  return {
    ok: true,
    subbranchName,
    pushedRemote,
    sha: headSha.slice(0, 7),
    message: remoteNote,
  };
}

export async function syncAllChildSubbranches(opts?: {
  pushToGithub?: boolean;
  actor?: string;
}): Promise<{
  syncedCount: number;
  pushedCount: number;
  errors: Array<{ projectId: string; error: string }>;
  subbranches: ChildSubbranchStatus[];
}> {
  const allProjects = await listProjects();
  const projects = allProjects.filter((p) => !p.skill.isSystemHidden);
  let syncedCount = 0;
  let pushedCount = 0;
  const errors: Array<{ projectId: string; error: string }> = [];

  for (const p of projects) {
    try {
      const res = await syncChildAppSubbranch(p.id, opts);
      syncedCount++;
      if (res.pushedRemote) pushedCount++;
    } catch (err) {
      errors.push({
        projectId: p.id,
        error: err instanceof Error ? err.message : 'Subbranch sync failed',
      });
    }
  }

  return {
    syncedCount,
    pushedCount,
    errors,
    subbranches: await listChildSubbranchStatuses(),
  };
}

// ============================================================================
// Admin-Approved Individual Child App Export Workflow
// ============================================================================

const VALID_TARGETS: ExportDeployTarget[] = [
  'vercel-netlify',
  'docker-cloudrun',
  'kurohost-vps',
  'standalone-node',
  'github-subbranch',
];

export function listExportApprovalRequests(filter?: {
  requesterEmail?: string;
  isAdmin?: boolean;
}): ChildExportApprovalRequest[] {
  const store = readExportApprovals();
  if (filter?.isAdmin) {
    return store.requests;
  }
  const email = (filter?.requesterEmail || '').trim().toLowerCase();
  return store.requests.filter((r) => r.requesterEmail.toLowerCase() === email);
}

export function createExportApprovalRequest(input: {
  projectId: string;
  requesterEmail: string;
  requesterName: string;
  isAdmin: boolean;
  targetPlatform?: ExportDeployTarget;
  note?: string;
}): ChildExportApprovalRequest {
  const project = getProjectInternal(input.projectId);
  const subbranchName = getChildSubbranchName(project.id);
  const targetPlatform: ExportDeployTarget =
    input.targetPlatform && VALID_TARGETS.includes(input.targetPlatform)
      ? input.targetPlatform
      : 'standalone-node';
  const now = new Date().toISOString();
  const status: ExportApprovalStatus = input.isAdmin ? 'approved' : 'pending';

  const record: ChildExportApprovalRequest = {
    id: `exp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    projectId: project.id,
    projectName: project.name,
    subbranchName,
    requesterEmail: input.requesterEmail.trim().toLowerCase(),
    requesterName: input.requesterName.trim().slice(0, 120) || 'User',
    targetPlatform,
    note: (input.note || '').trim().slice(0, 320),
    status,
    reviewedBy: input.isAdmin ? input.requesterEmail.trim().toLowerCase() : undefined,
    reviewNote: input.isAdmin ? 'Auto-approved by Admin' : undefined,
    createdAt: now,
    updatedAt: now,
    downloadCount: 0,
  };

  const store = readExportApprovals();
  store.requests.unshift(record);
  writeExportApprovals(store);

  recordAuditLog({
    category: 'security',
    severity: input.isAdmin ? 'success' : 'info',
    action: input.isAdmin ? 'export.admin_auto_approved' : 'export.requested',
    actor: record.requesterEmail,
    targetId: project.id,
    targetName: project.name,
    detail: `Export requested for ${project.name} (${subbranchName}) -> ${targetPlatform}. Status: ${status}.`,
  });

  return record;
}

export function reviewExportApprovalRequest(input: {
  requestId: string;
  decision: 'approved' | 'rejected' | 'revoked';
  adminEmail: string;
  reviewNote?: string;
}): ChildExportApprovalRequest {
  const store = readExportApprovals();
  const idx = store.requests.findIndex((r) => r.id === input.requestId);
  if (idx === -1) {
    throw new Error('Export approval request not found.');
  }
  const current = store.requests[idx];
  const updated: ChildExportApprovalRequest = {
    ...current,
    status: input.decision,
    reviewedBy: input.adminEmail.trim().toLowerCase(),
    reviewNote: (input.reviewNote || '').trim().slice(0, 260) || undefined,
    updatedAt: new Date().toISOString(),
  };
  store.requests[idx] = updated;
  writeExportApprovals(store);

  recordAuditLog({
    category: 'security',
    severity: input.decision === 'approved' ? 'success' : 'warn',
    action: `export.${input.decision}`,
    actor: input.adminEmail,
    targetId: updated.projectId,
    targetName: updated.projectName,
    detail: `Admin ${input.decision} individual export of ${updated.projectName} for ${updated.requesterEmail}.`,
  });

  return updated;
}

export function findApprovedExportForUser(
  projectId: string,
  userEmail: string,
  isAdmin: boolean
): { allowed: boolean; approval?: ChildExportApprovalRequest } {
  const store = readExportApprovals();
  const normalizedEmail = userEmail.trim().toLowerCase();
  const matching = store.requests.find(
    (r) =>
      r.projectId === projectId &&
      r.requesterEmail.toLowerCase() === normalizedEmail &&
      r.status === 'approved'
  );
  if (matching) {
    return { allowed: true, approval: matching };
  }
  if (isAdmin) {
    return { allowed: true };
  }
  return { allowed: false };
}

/**
 * Builds an individually deployable `.tar.gz` archive of a child app (with a deployment guide
 * and Admin Approval Manifest), strictly gated behind Admin approval.
 */
export async function buildApprovedChildExportArchive(input: {
  projectId: string;
  requesterEmail: string;
  isAdmin: boolean;
}): Promise<{ buffer: Buffer; filename: string; subbranchName: string }> {
  const check = findApprovedExportForUser(input.projectId, input.requesterEmail, input.isAdmin);
  if (!check.allowed) {
    const err = new Error(
      'Individual child app export requires Admin approval. Submit an export request and wait for Admin sign-off in The Heart.'
    );
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const project = getProjectInternal(input.projectId);
  const projectDir = getProjectDir(project.id);
  const subbranchName = getChildSubbranchName(project.id);
  const cfg = readHeartRepoInternal();

  // Stage a clean temporary export copy with DEPLOY_ELSEWHERE.md + export-manifest.json
  const tmpRoot = path.join(WORKSPACES_ROOT, `_tmp_export_${project.id}_${Date.now()}`);
  fs.mkdirSync(tmpRoot, { recursive: true });

  try {
    // Copy workspace files (excluding .git and node_modules)
    const copyRecursive = (src: string, dst: string) => {
      for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const srcPath = path.join(src, entry.name);
        const dstPath = path.join(dst, entry.name);
        if (entry.isDirectory()) {
          fs.mkdirSync(dstPath, { recursive: true });
          copyRecursive(srcPath, dstPath);
        } else if (entry.isFile()) {
          fs.copyFileSync(srcPath, dstPath);
        }
      }
    };
    copyRecursive(projectDir, tmpRoot);

    const manifest = {
      exportedBy: 'Bob the Genie — The Heart',
      appId: project.id,
      appName: project.name,
      subbranch: subbranchName,
      heartRepository: cfg.owner && cfg.repo ? `${cfg.owner}/${cfg.repo}` : null,
      requesterEmail: input.requesterEmail,
      approvedBy: check.approval?.reviewedBy || (input.isAdmin ? input.requesterEmail : 'admin'),
      approvalId: check.approval?.id || 'admin-direct',
      targetPlatform: check.approval?.targetPlatform || 'standalone-node',
      exportedAt: new Date().toISOString(),
    };

    fs.writeFileSync(
      path.join(tmpRoot, 'export-manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf-8'
    );

    const deployGuide = `# ${project.name} — Standalone Deployment Bundle

Exported from **Bob the Genie (The Heart)** under Admin Approval.

- **Child App ID**: \`${project.id}\`
- **Maintained Subbranch**: \`${subbranchName}\`
- **Approved By**: \`${manifest.approvedBy}\`
- **Exported At**: \`${manifest.exportedAt}\`

## Quick Deploy Elsewhere

### 1. Standalone Node.js / VPS
\`\`\`bash
npm install
npm start
\`\`\`

### 2. Static Host (Vercel / Netlify / Cloudflare Pages)
Deploy the extracted directory directly (entry file: \`${project.entryFile || 'index.html'}\`).

### 3. Docker
If a \`Dockerfile\` is included in this bundle:
\`\`\`bash
docker build -t ${project.id} .
docker run -p 3000:3000 ${project.id}
\`\`\`
`;
    fs.writeFileSync(path.join(tmpRoot, 'DEPLOY_ELSEWHERE.md'), deployGuide, 'utf-8');

    const { stdout } = await execFileAsync('tar', ['-czf', '-', '.'], {
      cwd: tmpRoot,
      encoding: 'buffer',
      maxBuffer: 50 * 1024 * 1024,
    });

    // Increment download counter if tied to an approval record
    if (check.approval) {
      const store = readExportApprovals();
      const idx = store.requests.findIndex((r) => r.id === check.approval!.id);
      if (idx !== -1) {
        store.requests[idx] = {
          ...store.requests[idx],
          downloadCount: (store.requests[idx].downloadCount || 0) + 1,
          lastDownloadedAt: new Date().toISOString(),
        };
        writeExportApprovals(store);
      }
    }

    recordAuditLog({
      category: 'security',
      severity: 'success',
      action: 'export.downloaded',
      actor: input.requesterEmail,
      targetId: project.id,
      targetName: project.name,
      detail: `Downloaded admin-approved deployment bundle for ${project.name} (${subbranchName}, ${(stdout.length / 1024).toFixed(1)} KB).`,
    });

    return {
      buffer: stdout,
      filename: `${project.id}-${subbranchName.replace(/[^a-zA-Z0-9._-]/g, '-')}-deploy-bundle.tar.gz`,
      subbranchName,
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

export interface PublishHeartGithubInput {
  owner?: string;
  repo?: string;
  mainBranch?: string;
  childBranchPrefix?: string;
  description?: string;
  isPrivate?: boolean;
  token?: string;
  syncSubbranches?: boolean;
  actor?: string;
}

/**
 * Creates a new GitHub repository (if it doesn't already exist) under the authenticated
 * GitHub user or organization, commits the entire live Bob the Genie ("The Heart") source
 * tree on `main` (excluding secrets and node_modules), pushes `main`, and syncs all
 * child app subbranches (`apps/<child-id>`) to the repository.
 */
export async function publishHeartToNewGithubRepo(input: PublishHeartGithubInput): Promise<{
  ok: boolean;
  createdNew: boolean;
  repoUrl: string;
  owner: string;
  repo: string;
  mainBranch: string;
  commitSha: string;
  subbranchesPushed: number;
  config: HeartRepoConfigPublic;
  subbranches: ChildSubbranchStatus[];
  message: string;
}> {
  const cfg = readHeartRepoInternal();
  if (input.token && input.token.trim()) {
    cfg.token = input.token.trim();
  }
  if (input.repo && input.repo.trim()) {
    cfg.repo = sanitizeRepo(input.repo);
  } else if (!cfg.repo) {
    cfg.repo = 'bob-de-genie';
  }
  if (input.mainBranch && input.mainBranch.trim()) {
    cfg.mainBranch = sanitizeBranch(input.mainBranch, 'main');
  }
  if (input.childBranchPrefix && input.childBranchPrefix.trim()) {
    cfg.childBranchPrefix = sanitizePrefix(input.childBranchPrefix);
  }
  if (input.owner !== undefined && input.owner.trim()) {
    cfg.owner = sanitizeOwner(input.owner);
  }
  writeHeartRepoInternal(cfg);

  const token = resolveGithubToken(cfg);
  if (!token) {
    throw new Error(
      'GitHub Personal Access Token is required to create and push a new GitHub repository. Paste a GitHub PAT with "repo" scope.'
    );
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'Bob-de-Genie-Heart',
    'Content-Type': 'application/json',
  };

  // 1. Identify authenticated GitHub user
  const userRes = await fetch('https://api.github.com/user', {
    headers,
    signal: AbortSignal.timeout(9000),
  });
  const userJson = (await userRes.json().catch(() => ({}))) as { login?: string; message?: string };
  if (!userRes.ok || !userJson.login) {
    throw new Error(
      `GitHub token authentication failed (HTTP ${userRes.status}): ${userJson.message || 'Check that your Personal Access Token is valid and has repo scope.'}`
    );
  }

  const authLogin = userJson.login;
  let owner = cfg.owner ? sanitizeOwner(cfg.owner) : authLogin;
  let repo = sanitizeRepo(cfg.repo || 'Wislee_apps') || 'Wislee_apps';
  const mainBranch = sanitizeBranch(cfg.mainBranch || 'main', 'main');
  cfg.owner = owner;
  cfg.repo = repo;
  cfg.mainBranch = mainBranch;
  writeHeartRepoInternal(cfg);

  // 2. Check if repository exists; if 404, create it (or fall back to authorized repo on fine-grained PAT)
  let createdNew = false;
  let htmlUrl = `https://github.com/${owner}/${repo}`;
  const checkRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers, signal: AbortSignal.timeout(9000) }
  );

  if (checkRes.status === 404) {
    const createEndpoint =
      owner.toLowerCase() === authLogin.toLowerCase()
        ? 'https://api.github.com/user/repos'
        : `https://api.github.com/orgs/${encodeURIComponent(owner)}/repos`;

    const createRes = await fetch(createEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: repo,
        description:
          input.description?.trim() ||
          'Bob the Genie — Parent Genie & Child App Builder (The Heart main tool, Tester unified 3-tester suite, DhanHQ trading, DNS server & child app subbranches)',
        private: Boolean(input.isPrivate),
        auto_init: false,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const createJson = (await createRes.json().catch(() => ({}))) as {
      html_url?: string;
      message?: string;
      errors?: Array<{ message?: string }>;
    };
    if (createRes.ok) {
      createdNew = true;
      if (createJson.html_url) {
        htmlUrl = createJson.html_url;
      }
    } else {
      // Fine-grained PATs may be scoped to an existing repository rather than account-wide repo creation
      const listRes = await fetch('https://api.github.com/user/repos?per_page=20&sort=updated', {
        headers,
        signal: AbortSignal.timeout(9000),
      });
      const listJson = (await listRes.json().catch(() => [])) as Array<{
        name?: string;
        html_url?: string;
        owner?: { login?: string };
        permissions?: { push?: boolean; admin?: boolean };
      }>;
      const writable = Array.isArray(listJson)
        ? listJson.find((r) => r.name && r.owner?.login && (r.permissions?.push || r.permissions?.admin))
        : undefined;
      if (writable && writable.owner?.login && writable.name) {
        owner = sanitizeOwner(writable.owner.login);
        repo = sanitizeRepo(writable.name);
        htmlUrl = writable.html_url || `https://github.com/${owner}/${repo}`;
        cfg.owner = owner;
        cfg.repo = repo;
        writeHeartRepoInternal(cfg);
      } else {
        const detail =
          createJson.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
          createJson.message ||
          `HTTP ${createRes.status}`;
        throw new Error(`Failed to create GitHub repository ${owner}/${repo}: ${detail}`);
      }
    }
  } else if (checkRes.ok) {
    const repoJson = (await checkRes.json().catch(() => ({}))) as { html_url?: string };
    if (repoJson.html_url) {
      htmlUrl = repoJson.html_url;
    }
  } else {
    const errJson = (await checkRes.json().catch(() => ({}))) as { message?: string };
    throw new Error(
      `Unable to verify GitHub repository ${owner}/${repo} (HTTP ${checkRes.status}): ${errJson.message || 'Check repository permissions.'}`
    );
  }

  // 3. Stage clean Bob the Genie (The Heart) source tree into temporary Git repo and push `main`
  ensureRoot();
  const tmpGitDir = path.join(WORKSPACES_ROOT, `_heart_git_push_${Date.now()}`);
  fs.mkdirSync(tmpGitDir, { recursive: true });

  let headSha = '';
  try {
    const { stdout: tarBuffer } = await execFileAsync(
      'tar',
      [
        '--exclude=.git',
        '--exclude=node_modules',
        '--exclude=dist',
        '--exclude=.workspaces',
        '--exclude=.env',
        '--exclude=.env.local',
        '--exclude=.env.*.local',
        '-cf',
        '-',
        '.',
      ],
      { cwd: process.cwd(), encoding: 'buffer', maxBuffer: 80 * 1024 * 1024 }
    );

    const archiveFile = path.join(WORKSPACES_ROOT, `_heart_stage_${Date.now()}.tar`);
    fs.writeFileSync(archiveFile, tarBuffer);
    try {
      await execFileAsync('tar', ['--no-same-owner', '-xf', archiveFile, '-C', tmpGitDir]);
    } finally {
      fs.rmSync(archiveFile, { force: true });
    }

    const readmePath = path.join(tmpGitDir, 'README.md');
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(
        readmePath,
        `# Bob the Genie (The Heart)\n\nParent Genie & Child App Builder featuring:\n- **Multimodal Genie Hub**: Camera, Document/Data Upload, Voice Recording, Live Chat Mode & App Building Mode\n- **Model Selector**: Auto, Hydrogen, Flash Lite, Neon, Carbon & Argon\n- **Tester**: Unified 3-Tester Suite (Integrated + Stress + Scenario & Rough Data)\n- **The Heart GitHub Repository**: \`${mainBranch}\` parent tool + \`${cfg.childBranchPrefix}*\` child app subbranches & Admin-approved standalone exports\n- **Dhan Trading (DhanHQ v2)**: Server-side portfolio, holdings, positions & fund limits integration\n- **Bob the Genie DNS Server**: Authoritative \`bob.genie\` UDP & DNS-over-HTTPS resolver\n- **Resilience & Governance**: Audit Logs, Session Cache, 1-Minute Disconnection Countdown with Restore & Resume, and Auto-Checkpoints\n\n## Quick Start\n\`\`\`bash\ncp .env.example .env\nnpm install\nnpm run dev\n\`\`\`\n`,
        'utf-8'
      );
    }

    await execFileAsync('git', ['init'], { cwd: tmpGitDir });
    await execFileAsync('git', ['config', 'user.name', 'Bob the Genie'], { cwd: tmpGitDir });
    await execFileAsync('git', ['config', 'user.email', input.actor || 'veteran.wislee@gmail.com'], {
      cwd: tmpGitDir,
    });
    await execFileAsync('git', ['checkout', '-B', mainBranch], { cwd: tmpGitDir });
    await execFileAsync('git', ['add', '-A'], { cwd: tmpGitDir });
    await execFileAsync(
      'git',
      ['commit', '-m', `Publish Bob the Genie (The Heart) main tool`],
      { cwd: tmpGitDir }
    );
    const { stdout: shaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: tmpGitDir });
    headSha = shaOut.trim();

    const remoteUrl = `https://x-access-token:${encodeURIComponent(token)}@github.com/${owner}/${repo}.git`;
    try {
      await execFileAsync(
        'git',
        ['push', '-f', remoteUrl, `refs/heads/${mainBranch}:refs/heads/${mainBranch}`],
        { cwd: tmpGitDir, timeout: 45000 }
      );
    } catch (pushErr) {
      const msg = pushErr instanceof Error ? pushErr.message : 'Git push failed';
      const safeMsg = msg
        .replace(new RegExp(encodeURIComponent(token), 'g'), '***')
        .replaceAll(token, '***');
      throw new Error(`Created/verified ${owner}/${repo}, but pushing ${mainBranch} failed: ${safeMsg}`);
    }
  } finally {
    fs.rmSync(tmpGitDir, { recursive: true, force: true });
  }

  cfg.remoteHtmlUrl = htmlUrl;
  cfg.lastRemoteSha = headSha;
  cfg.lastSyncedAt = new Date().toISOString();
  cfg.lastVerifiedAt = new Date().toISOString();
  writeHeartRepoInternal(cfg);

  // 4. Sync and push all child app subbranches (`apps/*`)
  let subbranchesPushed = 0;
  let subbranches: ChildSubbranchStatus[] = [];
  if (input.syncSubbranches !== false) {
    const subRes = await syncAllChildSubbranches({
      pushToGithub: true,
      actor: input.actor || 'Admin',
    });
    subbranchesPushed = subRes.pushedCount;
    subbranches = subRes.subbranches;
  } else {
    subbranches = await listChildSubbranchStatuses();
  }

  // 5. Refresh remote branch list from GitHub API
  try {
    await verifyHeartGithubRepo(input.actor || 'Admin');
  } catch {
    // Non-fatal if GitHub branch indexing lags by a second
  }

  recordAuditLog({
    category: 'app',
    severity: 'success',
    action: createdNew ? 'heart_repo.created_and_pushed' : 'heart_repo.pushed_main',
    actor: input.actor || 'Admin',
    targetId: `${owner}/${repo}`,
    targetName: repo,
    detail: `${createdNew ? 'Created new GitHub repo' : 'Pushed to GitHub repo'} ${htmlUrl} (${mainBranch} @ ${headSha.slice(0, 7)}) + ${subbranchesPushed} child subbranch(es).`,
  });

  return {
    ok: true,
    createdNew,
    repoUrl: htmlUrl,
    owner,
    repo,
    mainBranch,
    commitSha: headSha.slice(0, 7),
    subbranchesPushed,
    config: getHeartRepoConfigPublic(),
    subbranches,
    message: `${createdNew ? 'Created new GitHub repository' : 'Saved to GitHub repository'} ${htmlUrl} (${mainBranch} @ ${headSha.slice(0, 7)}) with ${subbranchesPushed} child subbranch(es).`,
  };
}

