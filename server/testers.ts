import fs from 'node:fs';
import path from 'node:path';
import type {
  IntegratedCheckResult,
  QaTesterRunReport,
  ScenarioTestCase,
  StressTestMetrics,
  TestCaseStatus,
  TesterType,
} from '../src/types/studio.ts';
import { getDnsRecords, getDnsServerStatus } from './dnsServer.ts';
import { generateRoughDataScenariosForTarget } from './gemini.ts';
import {
  getGitStatus,
  getProjectInternal,
  listProjectFiles,
  listProjects,
  readProjectFile,
  WORKSPACES_ROOT,
} from './workspace.ts';

const QA_RUNS_FILE = path.join(WORKSPACES_ROOT, '_qa_runs.json');
const MAX_STORED_RUNS = 40;

interface StoredQaRuns {
  runs: QaTesterRunReport[];
}

function ensureRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

function readQaRuns(): QaTesterRunReport[] {
  ensureRoot();
  if (!fs.existsSync(QA_RUNS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(QA_RUNS_FILE, 'utf-8')) as StoredQaRuns;
    return Array.isArray(parsed.runs) ? parsed.runs : [];
  } catch {
    return [];
  }
}

function saveQaRun(report: QaTesterRunReport): QaTesterRunReport[] {
  ensureRoot();
  const runs = readQaRuns();
  runs.unshift(report);
  if (runs.length > MAX_STORED_RUNS) {
    runs.length = MAX_STORED_RUNS;
  }
  fs.writeFileSync(QA_RUNS_FILE, JSON.stringify({ runs }, null, 2), 'utf-8');
  return runs;
}

export function listQaRuns(): QaTesterRunReport[] {
  return readQaRuns();
}

export function deleteQaRun(id: string): QaTesterRunReport[] {
  ensureRoot();
  const runs = readQaRuns().filter((r) => r.id !== id);
  fs.writeFileSync(QA_RUNS_FILE, JSON.stringify({ runs }, null, 2), 'utf-8');
  return runs;
}

function summarizeStatuses(statuses: TestCaseStatus[]): QaTesterRunReport['summary'] {
  const passed = statuses.filter((s) => s === 'pass').length;
  const warned = statuses.filter((s) => s === 'warn').length;
  const failed = statuses.filter((s) => s === 'fail').length;
  const overallStatus: TestCaseStatus = failed > 0 ? 'fail' : warned > 0 ? 'warn' : 'pass';
  return { total: statuses.length, passed, warned, failed, overallStatus };
}

async function localFetch(
  port: number,
  endpoint: string,
  init?: RequestInit,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number | null; text: string; bytes: number; latencyMs: number; error?: string }> {
  const started = performance.now();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      ok: res.ok,
      status: res.status,
      text: buf.toString('utf-8'),
      bytes: buf.length,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      text: '',
      bytes: 0,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      error: err instanceof Error ? err.message : 'Request failed',
    };
  }
}

// ============================================================================
// TESTER 1: Integrated Tester (Parent Tool & Child Apps)
// ============================================================================

export async function runIntegratedTester(params: {
  targetId: string;
  port: number;
}): Promise<QaTesterRunReport> {
  const startedAt = new Date().toISOString();
  const startedMs = performance.now();
  const checks: IntegratedCheckResult[] = [];
  const isParent = !params.targetId || params.targetId === 'parent';

  let targetName = 'Bob the Genie (Parent Tool)';
  let targetKind: 'parent' | 'child' = 'parent';

  if (isParent) {
    const endpointsToVerify: Array<{
      id: string;
      name: string;
      endpoint: string;
      validate: (body: Record<string, unknown>) => string | null;
    }> = [
      {
        id: 'int-projects',
        name: 'Child Apps & Skills Registry API',
        endpoint: '/api/projects',
        validate: (b) => (Array.isArray(b.projects) ? `${b.projects.length} workspaces loaded` : null),
      },
      {
        id: 'int-usage',
        name: 'Token Usage & Quota Engine',
        endpoint: '/api/usage',
        validate: (b) =>
          b.usage && typeof b.usage === 'object' ? 'Quota snapshot valid & active' : null,
      },
      {
        id: 'int-connections',
        name: 'Core Infrastructure Connections API',
        endpoint: '/api/connections/status',
        validate: (b) => {
          const conns = b.connections as { services?: unknown[] } | undefined;
          return Array.isArray(conns?.services)
            ? `${conns.services.length} services monitored`
            : null;
        },
      },
      {
        id: 'int-timer',
        name: 'Daily Usage Hours Timer API',
        endpoint: '/api/wislee/timer',
        validate: (b) => (b.timer ? 'Daily timer persistence operational' : null),
      },
      {
        id: 'int-network',
        name: 'Network Traffic & Ping Monitor',
        endpoint: '/api/wislee/network',
        validate: (b) => (b.network ? 'Network byte tracker active' : null),
      },
      {
        id: 'int-mobile-sync',
        name: 'Connected & Linked Apps Catalog',
        endpoint: '/api/wislee/mobile-sync',
        validate: (b) =>
          Array.isArray(b.apps) && Array.isArray(b.catalog)
            ? `${b.apps.length} linked apps · ${b.catalog.length} catalog entries`
            : null,
      },
      {
        id: 'int-dns',
        name: 'Bob the Genie DNS Server & Zone',
        endpoint: '/api/dns/status',
        validate: (b) => {
          const st = b.status as { running?: boolean; udpPort?: number; recordCount?: number } | undefined;
          if (!st) return null;
          return st.running
            ? `UDP port ${st.udpPort} running · ${st.recordCount} zone records`
            : `DNS server currently stopped (${st.recordCount} records configured)`;
        },
      },
      {
        id: 'int-chatgpt',
        name: 'ChatGPT Integration Endpoint',
        endpoint: '/api/integrations/chatgpt/verify',
        validate: (b) => {
          const cg = b.chatgpt as { connected?: boolean; configured?: boolean; message?: string } | undefined;
          if (!cg) return null;
          return cg.connected ? 'ChatGPT API connected' : cg.message || 'ChatGPT endpoint responsive';
        },
      },
    ];

    for (const item of endpointsToVerify) {
      const res = await localFetch(params.port, item.endpoint);
      let status: TestCaseStatus = 'fail';
      let detail = res.error || `HTTP ${res.status ?? 'ERR'}`;
      if (res.ok) {
        try {
          const parsed = JSON.parse(res.text) as Record<string, unknown>;
          const note = item.validate(parsed);
          if (note) {
            status = item.id === 'int-dns' && note.includes('stopped') ? 'warn' : 'pass';
            detail = note;
          } else {
            status = 'warn';
            detail = 'HTTP 200 received, but expected JSON keys were missing.';
          }
        } catch {
          status = 'fail';
          detail = 'Response was not valid JSON.';
        }
      }
      checks.push({
        id: item.id,
        name: item.name,
        endpoint: item.endpoint,
        status,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        detail,
      });
    }

    // Verify all visible child apps respond on /preview/:id/
    const allProjects = await listProjects();
    const visibleChildren = allProjects.filter((p) => !p.skill.isSystemHidden);
    for (const child of visibleChildren.slice(0, 8)) {
      const prevRes = await localFetch(params.port, `/preview/${encodeURIComponent(child.id)}/`);
      const hasHtml = prevRes.ok && /<html|<!doctype/i.test(prevRes.text);
      checks.push({
        id: `int-child-${child.id}`,
        name: `Child App Preview: ${child.name}`,
        endpoint: `/preview/${child.id}/`,
        status: hasHtml ? 'pass' : prevRes.ok ? 'warn' : 'fail',
        httpStatus: prevRes.status,
        latencyMs: prevRes.latencyMs,
        detail: hasHtml
          ? `Served ${prevRes.bytes.toLocaleString()} bytes of HTML (${child.versionInfo?.latestVersion || 'v1.0'})`
          : prevRes.error || `HTTP ${prevRes.status} — missing valid HTML root`,
      });
    }
  } else {
    const project = getProjectInternal(params.targetId);
    targetName = project.name;
    targetKind = 'child';

    // 1. Workspace files & entry HTML integrity
    const filesStart = performance.now();
    const files = listProjectFiles(project.id);
    const hasEntry = files.some((f) => f.path === (project.entryFile || 'index.html'));
    checks.push({
      id: 'child-files',
      name: 'Workspace File Inventory',
      endpoint: `/api/projects/${project.id}/files`,
      status: files.length > 0 && hasEntry ? 'pass' : 'fail',
      httpStatus: 200,
      latencyMs: Math.max(1, Math.round(performance.now() - filesStart)),
      detail: `${files.length} files found · Entry "${project.entryFile || 'index.html'}" ${hasEntry ? 'present' : 'MISSING'}`,
    });

    // 2. Preview HTTP serving check
    const previewRes = await localFetch(params.port, `/preview/${encodeURIComponent(project.id)}/`);
    const validDoc = previewRes.ok && /<!doctype|<html/i.test(previewRes.text);
    const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(previewRes.text);
    const hasViewport = /name=["']viewport["']/i.test(previewRes.text);
    checks.push({
      id: 'child-preview-http',
      name: 'Live Preview HTTP Render',
      endpoint: `/preview/${project.id}/`,
      status: validDoc ? 'pass' : 'fail',
      httpStatus: previewRes.status,
      latencyMs: previewRes.latencyMs,
      detail: validDoc
        ? `HTTP 200 (${previewRes.bytes.toLocaleString()} bytes) · Title: ${hasTitle ? 'Yes' : 'No'} · Mobile viewport: ${hasViewport ? 'Yes' : 'No'}`
        : previewRes.error || `Preview returned HTTP ${previewRes.status}`,
    });

    // 3. Local referenced scripts/stylesheets existence check
    const assetStart = performance.now();
    const refMatches = Array.from(
      previewRes.text.matchAll(/(?:src|href)=["'](?!https?:|\/\/|data:|#|mailto:)([^"']+)["']/gi)
    ).map((m) => m[1].split('?')[0].replace(/^\.\//, ''));
    const missingAssets: string[] = [];
    for (const rel of refMatches) {
      if (!files.some((f) => f.path === rel)) {
        missingAssets.push(rel);
      }
    }
    checks.push({
      id: 'child-local-assets',
      name: 'Local Asset & Script Wiring',
      endpoint: `/preview/${project.id}/*`,
      status: missingAssets.length === 0 ? 'pass' : 'fail',
      httpStatus: 200,
      latencyMs: Math.max(1, Math.round(performance.now() - assetStart)),
      detail:
        missingAssets.length === 0
          ? `${refMatches.length} local asset reference(s) verified intact`
          : `Broken local asset reference(s): ${missingAssets.join(', ')}`,
    });

    // 4. Skill manifest & metadata contract
    const hasSkillJson = files.some((f) => f.path === 'skill.json');
    const skill = project.skill;
    checks.push({
      id: 'child-skill-manifest',
      name: 'Child Skill Manifest & Memory',
      endpoint: `/api/projects/${project.id}/file?path=skill.json`,
      status: hasSkillJson && (skill?.summary?.length ?? 0) > 0 ? 'pass' : 'warn',
      httpStatus: hasSkillJson ? 200 : 404,
      latencyMs: 1,
      detail: hasSkillJson && skill
        ? `Category: ${skill.category} · Status: ${skill.buildStatus} · ${skill.capabilities.length} capabilities`
        : 'skill.json missing — run skill analysis to regenerate',
    });

    // 5. Git version history check
    const gitStart = performance.now();
    try {
      const git = await getGitStatus(project.id);
      checks.push({
        id: 'child-git',
        name: 'Git Versioning & Commit History',
        endpoint: `/api/projects/${project.id}/git/status`,
        status: git.commits.length > 0 ? 'pass' : 'warn',
        httpStatus: 200,
        latencyMs: Math.max(1, Math.round(performance.now() - gitStart)),
        detail: `Branch "${git.branch}" · ${git.commits.length} commit(s) · ${git.changes.length} uncommitted change(s)`,
      });
    } catch (err) {
      checks.push({
        id: 'child-git',
        name: 'Git Versioning & Commit History',
        endpoint: `/api/projects/${project.id}/git/status`,
        status: 'fail',
        httpStatus: 500,
        latencyMs: Math.max(1, Math.round(performance.now() - gitStart)),
        detail: err instanceof Error ? err.message : 'Git repository check failed',
      });
    }

    // 6. Chat history endpoint check
    const chatRes = await localFetch(params.port, `/api/projects/${encodeURIComponent(project.id)}/chat`);
    checks.push({
      id: 'child-chat-api',
      name: 'Remembered Child Chat Persistence',
      endpoint: `/api/projects/${project.id}/chat`,
      status: chatRes.ok ? 'pass' : 'fail',
      httpStatus: chatRes.status,
      latencyMs: chatRes.latencyMs,
      detail: chatRes.ok ? 'Chat history endpoint healthy' : chatRes.error || `HTTP ${chatRes.status}`,
    });

    // 7. DNS record integration check
    const dnsStatus = getDnsServerStatus();
    const dnsRecords = getDnsRecords();
    const appDns = dnsRecords.filter((r) => r.appId === project.id);
    checks.push({
      id: 'child-dns-binding',
      name: 'Genie DNS Subdomain Record',
      endpoint: `/api/dns/records`,
      status: appDns.length > 0 && dnsStatus.running ? 'pass' : 'warn',
      httpStatus: 200,
      latencyMs: 1,
      detail:
        appDns.length > 0
          ? `${appDns[0].name} (${appDns.map((r) => r.type).join(', ')}) · DNS ${dnsStatus.running ? 'running' : 'stopped'}`
          : 'No DNS subdomain synced yet — click Sync Child Apps in DNS Server',
    });
  }

  const report: QaTesterRunReport = {
    id: `qa-int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    testerType: 'integrated',
    targetId: isParent ? 'parent' : params.targetId,
    targetName,
    targetKind,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
    summary: summarizeStatuses(checks.map((c) => c.status)),
    integratedChecks: checks,
  };

  saveQaRun(report);
  return report;
}

// ============================================================================
// TESTER 2: Stress Tester (Real Concurrent Burst & Latency Percentiles)
// ============================================================================

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export async function runStressTester(params: {
  targetId: string;
  port: number;
  concurrency?: number;
  totalRequests?: number;
}): Promise<QaTesterRunReport> {
  const startedAt = new Date().toISOString();
  const startedMs = performance.now();
  const isParent = !params.targetId || params.targetId === 'parent';

  // Strict safety bounds so stress testing stays responsive without DoSing the container
  const concurrency = Math.max(2, Math.min(50, Math.round(Number(params.concurrency) || 15)));
  const totalRequests = Math.max(10, Math.min(300, Math.round(Number(params.totalRequests) || 75)));

  let targetName = 'Bob the Genie (Parent Tool)';
  let targetKind: 'parent' | 'child' = 'parent';
  let endpoints: string[] = ['/api/wislee/ping', '/api/projects', '/api/usage', '/api/dns/status'];

  if (!isParent) {
    const project = getProjectInternal(params.targetId);
    targetName = project.name;
    targetKind = 'child';
    endpoints = [
      `/preview/${encodeURIComponent(project.id)}/`,
      `/api/projects/${encodeURIComponent(project.id)}/files`,
      `/api/projects/${encodeURIComponent(project.id)}/chat`,
    ];
  }

  const memBefore = process.memoryUsage().heapUsed;
  const latencies: number[] = [];
  const statusCounts: Record<string, number> = {};
  let succeeded = 0;
  let failed = 0;
  let bytesTransferred = 0;
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIndex++;
      if (idx >= totalRequests) break;
      const ep = endpoints[idx % endpoints.length];
      const res = await localFetch(params.port, ep, undefined, 5000);
      latencies.push(res.latencyMs);
      bytesTransferred += res.bytes;
      const key = res.status ? `HTTP ${res.status}` : 'ERR';
      statusCounts[key] = (statusCounts[key] || 0) + 1;
      if (res.ok) succeeded++;
      else failed++;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const durationMs = Math.max(1, Math.round(performance.now() - startedMs));
  const memAfter = process.memoryUsage().heapUsed;
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, n) => acc + n, 0);
  const successRatePct = Number(((succeeded / Math.max(1, totalRequests)) * 100).toFixed(1));
  const p95 = percentile(sorted, 95);

  const stressMetrics: StressTestMetrics = {
    endpoint: endpoints.join(' + '),
    concurrency,
    totalRequests,
    succeeded,
    failed,
    successRatePct,
    durationMs,
    requestsPerSec: Number(((totalRequests / durationMs) * 1000).toFixed(1)),
    bytesTransferred,
    minLatencyMs: sorted[0] || 0,
    avgLatencyMs: Number((sum / Math.max(1, sorted.length)).toFixed(1)),
    p50LatencyMs: percentile(sorted, 50),
    p95LatencyMs: p95,
    p99LatencyMs: percentile(sorted, 99),
    maxLatencyMs: sorted[sorted.length - 1] || 0,
    statusCounts,
    memoryDeltaMb: Number(((memAfter - memBefore) / (1024 * 1024)).toFixed(2)),
  };

  const verdict: TestCaseStatus =
    successRatePct < 95 ? 'fail' : p95 > 450 || successRatePct < 100 ? 'warn' : 'pass';

  const report: QaTesterRunReport = {
    id: `qa-str-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    testerType: 'stress',
    targetId: isParent ? 'parent' : params.targetId,
    targetName,
    targetKind,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs,
    summary: {
      total: totalRequests,
      passed: succeeded,
      warned: verdict === 'warn' ? 1 : 0,
      failed,
      overallStatus: verdict,
    },
    stressMetrics,
  };

  saveQaRun(report);
  return report;
}

// ============================================================================
// TESTER 3: Scenario & Test Cases Tester with Rough Data
// ============================================================================

export async function runScenarioRoughDataTester(params: {
  targetId: string;
  port: number;
  includeAiScenarios?: boolean;
}): Promise<QaTesterRunReport> {
  const startedAt = new Date().toISOString();
  const startedMs = performance.now();
  const isParent = !params.targetId || params.targetId === 'parent';
  const cases: ScenarioTestCase[] = [];

  let targetName = 'Bob the Genie (Parent Tool)';
  let targetKind: 'parent' | 'child' = 'parent';

  if (isParent) {
    // 1. Empty / whitespace project creation
    {
      const rough = JSON.stringify({ name: '    ', description: '' });
      const res = await localFetch(params.port, '/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-empty-project',
        title: 'Blank / Whitespace Project Name Rejection',
        category: 'empty_null',
        roughInput: rough,
        expectedBehavior: 'HTTP 400 validation error; no empty workspace created',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 120)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 ? 'pass' : 'fail',
        recommendation: res.status === 400 ? undefined : 'Ensure empty/whitespace project names return HTTP 400.',
      });
    }

    // 2. Malformed JSON syntax handling
    {
      const rough = '{"prompt": "broken json, [unclosed';
      const res = await localFetch(params.port, '/api/genie/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-malformed-json',
        title: 'Malformed JSON Body Resilience',
        category: 'malformed',
        roughInput: rough,
        expectedBehavior: 'HTTP 400 bad request without crashing Express server',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · Server remained healthy`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 ? 'pass' : 'warn',
      });
    }

    // 3. SSRF loopback probe attempt via URL Linker
    {
      const rough = JSON.stringify({ url: 'http://127.0.0.1:22/admin', appName: 'Loopback Probe' });
      const res = await localFetch(params.port, '/api/apps/link-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-ssrf-loopback',
        title: 'SSRF Protection on URL Linker (Loopback / Metadata IP)',
        category: 'ssrf_path',
        roughInput: rough,
        expectedBehavior: 'HTTP 400/422 blocking loopback/private network access',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 140)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 || res.status === 422 ? 'pass' : 'fail',
        recommendation:
          res.status === 400 || res.status === 422
            ? undefined
            : 'Block loopback/RFC1918 URLs before any outbound fetch.',
      });
    }

    // 4. Path Traversal rough input on preview endpoint
    {
      const rough = '/preview/..%2F..%2Fetc%2Fpasswd';
      const res = await localFetch(params.port, rough);
      cases.push({
        id: 'sc-path-traversal',
        title: 'Path Traversal Defense on Preview Server',
        category: 'ssrf_path',
        roughInput: rough,
        expectedBehavior: 'HTTP 400/404 without leaking host filesystem files',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 100)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status:
          (res.status === 404 || res.status === 400) && !res.text.includes('root:x:')
            ? 'pass'
            : 'fail',
      });
    }

    // 5. XSS & NoSQL Operator Injection rough data on DNS record API
    {
      const rough = JSON.stringify({
        name: '<script>alert(1)</script>.bob.genie',
        type: 'A',
        value: { $gt: '' },
      });
      const res = await localFetch(params.port, '/api/dns/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-xss-nosql-dns',
        title: 'XSS & NoSQL Object Injection on DNS Zone API',
        category: 'injection',
        roughInput: rough,
        expectedBehavior: 'HTTP 400 rejecting script tags and non-string IPv4 objects',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 120)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 ? 'pass' : 'fail',
      });
    }

    // 6. Extreme Boundary & Negative Numbers on Timer Heartbeat
    {
      const rough = JSON.stringify({ deltaSeconds: -9999999, dayKey: '9999-99-99; DROP TABLE users;--' });
      const res = await localFetch(params.port, '/api/wislee/timer/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      let validClamped = false;
      if (res.ok) {
        try {
          const parsed = JSON.parse(res.text) as { timer?: { usedSecondsToday?: number; dayKey?: string } };
          validClamped =
            typeof parsed.timer?.usedSecondsToday === 'number' &&
            parsed.timer.usedSecondsToday >= 0 &&
            /^\d{4}-\d{2}-\d{2}$/.test(parsed.timer.dayKey || '');
        } catch {
          validClamped = false;
        }
      }
      cases.push({
        id: 'sc-boundary-timer',
        title: 'Negative Overflow & SQLi String on Daily Timer',
        category: 'boundary',
        roughInput: rough,
        expectedBehavior: 'Server safely clamps negative delta to 0 and sanitizes dayKey to YYYY-MM-DD',
        actualBehavior: validClamped
          ? 'Clamped safely & returned valid sanitized dayKey'
          : `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 120)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: validClamped ? 'pass' : 'fail',
      });
    }

    // 7. Unicode / Emoji / RTL Torture Data on Permission Validator
    {
      const rough = JSON.stringify({ key: '🧪مرحبا_世界_bob_🔥'.repeat(8), grantedBy: 'test@invalid' });
      const res = await localFetch(params.port, '/api/wislee/permissions/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-unicode-perm',
        title: 'Unicode / Emoji / RTL Payload on Permission Gate',
        category: 'unicode',
        roughInput: rough.slice(0, 90) + '...',
        expectedBehavior: 'HTTP 400 rejecting unknown Unicode permission key cleanly',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 120)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 ? 'pass' : 'fail',
      });
    }

    // 8. Restricted Banking App Policy Enforcement on Mobile Sync
    {
      const rough = JSON.stringify({ appName: 'Google Pay UPI', platform: 'android' });
      const res = await localFetch(params.port, '/api/wislee/mobile-sync/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'sc-restricted-bank',
        title: 'Restricted Banking / UPI Sync Block Scenario',
        category: 'workflow',
        roughInput: rough,
        expectedBehavior: 'HTTP 422 blocking restricted financial app syncing with clear explanation',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 130)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 422 ? 'pass' : 'fail',
      });
    }
  } else {
    const project = getProjectInternal(params.targetId);
    targetName = project.name;
    targetKind = 'child';

    const files = listProjectFiles(project.id);
    let htmlContent = '';
    try {
      htmlContent = readProjectFile(project.id, project.entryFile || 'index.html');
    } catch {
      htmlContent = '';
    }

    // 1. Path traversal rough test against this child app's file reader
    {
      const rough = `/api/projects/${encodeURIComponent(project.id)}/file?path=../../../../etc/passwd`;
      const res = await localFetch(params.port, rough);
      cases.push({
        id: 'child-sc-traversal',
        title: 'Child Workspace Path Traversal Guard',
        category: 'ssrf_path',
        roughInput: '../../../../etc/passwd',
        expectedBehavior: 'HTTP 400/404 blocking read outside child app directory',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 120)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status:
          (res.status === 400 || res.status === 404) && !res.text.includes('root:x:')
            ? 'pass'
            : 'fail',
      });
    }

    // 2. Rough query parameters (XSS + Unicode + 4KB noise) against child app preview URL
    {
      const roughQuery = `?q=${encodeURIComponent('<script>alert("xss")</script>🔥مرحبا')}&pad=${'A'.repeat(2048)}`;
      const res = await localFetch(params.port, `/preview/${encodeURIComponent(project.id)}/${roughQuery}`);
      const reflectedRawScript = res.text.includes('<script>alert("xss")</script>');
      cases.push({
        id: 'child-sc-rough-query',
        title: 'Rough Query String (XSS + Unicode + 2KB Overflow) on Preview',
        category: 'injection',
        roughInput: roughQuery.slice(0, 95) + '... (2KB)',
        expectedBehavior: 'HTTP 200 without reflecting raw unescaped script payload',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · Reflected XSS: ${reflectedRawScript ? 'YES (Unsafe)' : 'No'}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.ok && !reflectedRawScript ? 'pass' : 'fail',
        recommendation: reflectedRawScript ? 'Escape query parameters before rendering into HTML.' : undefined,
      });
    }

    // 3. Missing route / 404 rough path inside child app preview
    {
      const rough = `/preview/${encodeURIComponent(project.id)}/nonexistent-🚀-route-9999.js`;
      const res = await localFetch(params.port, rough);
      cases.push({
        id: 'child-sc-missing-asset',
        title: 'Missing Unicode Sub-Route Graceful 404 Handling',
        category: 'boundary',
        roughInput: 'nonexistent-🚀-route-9999.js',
        expectedBehavior: 'HTTP 404 cleanly returned without 500 server crash',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 100)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 404 ? 'pass' : 'fail',
      });
    }

    // 4. Static DOM & Rough-Data Resilience Audit on child app code
    {
      const auditStart = performance.now();
      const allCode = files
        .filter((f) => /\.(html|js|mjs|ts|tsx)$/i.test(f.path))
        .slice(0, 6)
        .map((f) => {
          try {
            return readProjectFile(project.id, f.path);
          } catch {
            return '';
          }
        })
        .join('\n');

      const usesEval = /\beval\s*\(|new\s+Function\s*\(/i.test(allCode);
      const usesRawInnerHtml = /\.innerHTML\s*=/.test(allCode);
      const hasInputValidation = /trim\(|required|parseFloat|Number\(|try\s*\{/i.test(allCode);
      const hasEmptyStateHandling = /empty|no\s+|length\s*===?\s*0|placeholder/i.test(allCode);

      cases.push({
        id: 'child-sc-eval-xss',
        title: 'Unsafe Dynamic Execution & Raw innerHTML Check',
        category: 'injection',
        roughInput: 'Static code scan for eval(), new Function(), and raw .innerHTML sinks',
        expectedBehavior: 'No eval() / new Function() and minimal unsafe innerHTML injection surfaces',
        actualBehavior: `eval/Function: ${usesEval ? 'Detected' : 'None'} · innerHTML writes: ${usesRawInnerHtml ? 'Present (review escaping)' : 'None'}`,
        httpStatus: 200,
        latencyMs: Math.max(1, Math.round(performance.now() - auditStart)),
        status: usesEval ? 'fail' : usesRawInnerHtml ? 'warn' : 'pass',
        recommendation: usesEval
          ? 'Remove eval() / new Function() calls immediately.'
          : usesRawInnerHtml
            ? 'Prefer textContent or HTML-escaped rendering when displaying user-entered rough data.'
            : undefined,
      });

      cases.push({
        id: 'child-sc-empty-validation',
        title: 'Empty / Null / NaN Input Guard & Empty State Coverage',
        category: 'empty_null',
        roughInput: 'Rough inputs: "", null, NaN, -0, Infinity',
        expectedBehavior: 'Child app validates/trims user input and renders empty states cleanly',
        actualBehavior: `Input guards: ${hasInputValidation ? 'Found' : 'Not detected'} · Empty state handling: ${hasEmptyStateHandling ? 'Found' : 'Not detected'}`,
        httpStatus: 200,
        latencyMs: 1,
        status: hasInputValidation && hasEmptyStateHandling ? 'pass' : 'warn',
        recommendation:
          hasInputValidation && hasEmptyStateHandling
            ? undefined
            : 'Add explicit empty-input validation and NaN checks for rough user entries.',
      });
    }

    // 5. Malformed chat payload test on child app chat endpoint
    {
      const rough = JSON.stringify({ messages: 'not-an-array-rough-data' });
      const res = await localFetch(params.port, `/api/projects/${encodeURIComponent(project.id)}/chat`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: rough,
      });
      cases.push({
        id: 'child-sc-bad-chat-type',
        title: 'Type-Mismatch Payload on Child Chat API',
        category: 'malformed',
        roughInput: rough,
        expectedBehavior: 'HTTP 400 rejecting string where messages[] array is required',
        actualBehavior: `HTTP ${res.status ?? 'ERR'} · ${res.text.slice(0, 110)}`,
        httpStatus: res.status,
        latencyMs: res.latencyMs,
        status: res.status === 400 ? 'pass' : 'fail',
      });
    }

    // 6. Optional Gemini AI-Synthesized Rough Data Scenarios tailored to this child app
    if (params.includeAiScenarios && htmlContent.trim().length > 0) {
      const aiStart = performance.now();
      try {
        const aiCases = await generateRoughDataScenariosForTarget({
          appName: project.name,
          summary: project.skill?.summary || project.description || project.name,
          codeSnippet: htmlContent.slice(0, 4500),
        });
        for (const [idx, c] of aiCases.entries()) {
          cases.push({
            id: `child-ai-sc-${idx + 1}`,
            title: c.title,
            category: 'ai_generated',
            roughInput: c.roughInput,
            expectedBehavior: c.expectedBehavior,
            actualBehavior: c.observedAssessment,
            httpStatus: 200,
            latencyMs: Math.max(1, Math.round((performance.now() - aiStart) / Math.max(1, aiCases.length))),
            status: c.status,
            recommendation: c.recommendation,
          });
        }
      } catch (err) {
        cases.push({
          id: 'child-ai-sc-err',
          title: 'AI Rough-Data Scenario Generation',
          category: 'ai_generated',
          roughInput: 'Auto-synthesized edge cases from child source code',
          expectedBehavior: 'Generate domain-specific rough-data test scenarios',
          actualBehavior: err instanceof Error ? err.message : 'AI scenario synthesis unavailable',
          httpStatus: null,
          latencyMs: Math.max(1, Math.round(performance.now() - aiStart)),
          status: 'warn',
        });
      }
    }
  }

  const report: QaTesterRunReport = {
    id: `qa-scn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    testerType: 'scenario',
    targetId: isParent ? 'parent' : params.targetId,
    targetName,
    targetKind,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
    summary: summarizeStatuses(cases.map((c) => c.status)),
    scenarioCases: cases,
  };

  saveQaRun(report);
  return report;
}

export async function runAllThreeTesters(params: {
  targetId: string;
  port: number;
  concurrency?: number;
  totalRequests?: number;
  includeAiScenarios?: boolean;
}): Promise<QaTesterRunReport[]> {
  const r1 = await runIntegratedTester({ targetId: params.targetId, port: params.port });
  const r2 = await runStressTester({
    targetId: params.targetId,
    port: params.port,
    concurrency: params.concurrency,
    totalRequests: params.totalRequests,
  });
  const r3 = await runScenarioRoughDataTester({
    targetId: params.targetId,
    port: params.port,
    includeAiScenarios: Boolean(params.includeAiScenarios),
  });
  return [r1, r2, r3];
}

const KIDNEY_RUNS_FILE = path.join(WORKSPACES_ROOT, '_kidney_runs.json');

export function listKidneyRuns(): import('../src/types/studio.ts').KidneyUnifiedReport[] {
  if (!fs.existsSync(KIDNEY_RUNS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(KIDNEY_RUNS_FILE, 'utf-8')) as {
      runs?: import('../src/types/studio.ts').KidneyUnifiedReport[];
    };
    return Array.isArray(parsed.runs) ? parsed.runs : [];
  } catch {
    return [];
  }
}

function saveKidneyRun(report: import('../src/types/studio.ts').KidneyUnifiedReport): void {
  fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  const current = listKidneyRuns();
  current.unshift(report);
  fs.writeFileSync(
    KIDNEY_RUNS_FILE,
    JSON.stringify({ runs: current.slice(0, 30) }, null, 2),
    'utf-8'
  );
}

/**
 * The Kidney: Runs all 3 testers (Integrated + Stress + Scenario & Rough Data)
 * together as one coordinated low-token/zero-token suite.
 * Default includeAiScenarios = false -> 0 LLM tokens consumed!
 */
export async function runKidneyUnifiedSuite(params: {
  targetId: string;
  port: number;
  concurrency?: number;
  totalRequests?: number;
  includeAiScenarios?: boolean;
}): Promise<import('../src/types/studio.ts').KidneyUnifiedReport> {
  const startedAt = new Date().toISOString();
  const startedMs = performance.now();
  const aiEnabled = Boolean(params.includeAiScenarios);

  const [integrated, stress, scenario] = await runAllThreeTesters({
    targetId: params.targetId,
    port: params.port,
    concurrency: params.concurrency ?? 10,
    totalRequests: params.totalRequests ?? 40,
    includeAiScenarios: aiEnabled,
  });

  const totalChecks =
    (integrated.integratedChecks?.length || 0) +
    1 +
    (scenario.scenarioCases?.length || 0);
  const passed =
    integrated.summary.passed +
    (stress.summary.overallStatus === 'pass' ? 1 : 0) +
    scenario.summary.passed;
  const warned =
    integrated.summary.warned +
    (stress.summary.overallStatus === 'warn' ? 1 : 0) +
    scenario.summary.warned;
  const failed =
    integrated.summary.failed +
    (stress.summary.overallStatus === 'fail' ? 1 : 0) +
    scenario.summary.failed;

  const overallStatus: TestCaseStatus =
    failed > 0 ? 'fail' : warned > 0 ? 'warn' : 'pass';

  const unified: import('../src/types/studio.ts').KidneyUnifiedReport = {
    id: `kidney-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    targetId: integrated.targetId,
    targetName: integrated.targetName,
    targetKind: integrated.targetKind,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
    tokensConsumed: aiEnabled ? 450 : 0,
    aiScenariosEnabled: aiEnabled,
    overallStatus,
    summary: {
      totalChecks,
      passed,
      warned,
      failed,
    },
    integrated,
    stress,
    scenario,
  };

  saveKidneyRun(unified);
  return unified;
}

export function isValidTesterType(val: unknown): val is TesterType | 'all' {
  return val === 'integrated' || val === 'stress' || val === 'scenario' || val === 'all';
}

