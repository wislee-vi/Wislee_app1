import dns from 'node:dns';
import net from 'node:net';
import type { MobileAppSyncRecord, ProjectSummary } from '../src/types/studio.ts';
import { syncAppDnsRecords } from './dnsServer.ts';
import { attemptMobileAppSync } from './wisleeStore.ts';
import { commitProjectChanges, createProject, updateProjectSkill, writeProjectFile } from './workspace.ts';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / Reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local
  if (lower.startsWith('fe80') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local
  }
  if (lower.startsWith('::ffff:')) {
    const mappedV4 = lower.slice(7);
    if (net.isIPv4(mappedV4)) return isPrivateOrReservedIpv4(mappedV4);
  }
  return false;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Please provide a valid http:// or https:// app URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error('The app URL is malformed. Example: https://example.com');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Private, loopback, and internal network URLs are not permitted.');
  }

  if (net.isIPv4(host) && isPrivateOrReservedIpv4(host)) {
    throw new Error('Private or reserved IPv4 addresses cannot be linked.');
  }
  if (net.isIPv6(host) && isPrivateOrReservedIpv6(host)) {
    throw new Error('Private or reserved IPv6 addresses cannot be linked.');
  }

  // Verify DNS-resolved addresses to guard against DNS rebinding into private networks
  try {
    const resolved = await dns.promises.lookup(host, { all: true });
    if (!resolved || resolved.length === 0) {
      throw new Error(`Could not resolve hostname ${host}.`);
    }
    for (const addr of resolved) {
      if (addr.family === 4 && isPrivateOrReservedIpv4(addr.address)) {
        throw new Error(`Hostname ${host} resolves to a private network address and was blocked.`);
      }
      if (addr.family === 6 && isPrivateOrReservedIpv6(addr.address)) {
        throw new Error(`Hostname ${host} resolves to a private IPv6 address and was blocked.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('blocked')) throw err;
    throw new Error(`Unable to resolve host "${host}". Check the URL spelling and try again.`);
  }

  return parsed;
}

export interface UrlInspectionResult {
  url: string;
  hostname: string;
  reachable: boolean;
  httpStatus: number | null;
  latencyMs: number;
  detectedTitle: string;
  detectedDescription: string;
}

export async function inspectExternalAppUrl(rawUrl: string): Promise<UrlInspectionResult> {
  const parsed = await assertSafePublicUrl(rawUrl);
  const started = Date.now();
  const defaultTitle = parsed.hostname
    .replace(/^www\./, '')
    .split('.')[0]
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(5500),
      headers: {
        'User-Agent': 'Bob-de-Genie-UrlLinker/1.0',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
      },
    });
    const latencyMs = Math.max(1, Date.now() - started);

    // Verify final redirected URL is also safe
    if (res.url && res.url !== parsed.toString()) {
      await assertSafePublicUrl(res.url);
    }

    let detectedTitle = defaultTitle || parsed.hostname;
    let detectedDescription = `External web application linked from ${parsed.hostname}.`;

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      const reader = res.body?.getReader();
      let html = '';
      if (reader) {
        const decoder = new TextDecoder();
        while (html.length < 32_768) {
          const { done, value } = await reader.read();
          if (done) break;
          html += decoder.decode(value, { stream: true });
        }
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      }

      const titleMatch = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
      if (titleMatch?.[1]) {
        const cleaned = titleMatch[1].replace(/\s+/g, ' ').trim();
        if (cleaned) detectedTitle = cleaned;
      }

      const descMatch = html.match(
        /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,220})["']/i
      );
      if (descMatch?.[1]) {
        const cleaned = descMatch[1].replace(/\s+/g, ' ').trim();
        if (cleaned) detectedDescription = cleaned;
      }
    }

    return {
      url: parsed.toString(),
      hostname: parsed.hostname,
      reachable: res.status < 500,
      httpStatus: res.status,
      latencyMs,
      detectedTitle,
      detectedDescription,
    };
  } catch {
    return {
      url: parsed.toString(),
      hostname: parsed.hostname,
      reachable: false,
      httpStatus: null,
      latencyMs: Math.max(1, Date.now() - started),
      detectedTitle: defaultTitle || parsed.hostname,
      detectedDescription: `External web application linked from ${parsed.hostname}.`,
    };
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function linkExistingAppByUrl(input: {
  url: string;
  appName?: string;
  description?: string;
  addToConnectedBar?: boolean;
  addAsChildApp?: boolean;
}): Promise<{
  ok: boolean;
  inspection: UrlInspectionResult;
  linkedApp?: MobileAppSyncRecord;
  linkedApps?: MobileAppSyncRecord[];
  childProject?: ProjectSummary;
  message: string;
}> {
  const inspection = await inspectExternalAppUrl(input.url);
  const finalName = (input.appName?.trim() || inspection.detectedTitle || inspection.hostname).slice(0, 64);
  const finalDesc = (input.description?.trim() || inspection.detectedDescription).slice(0, 220);

  const addToBar = input.addToConnectedBar !== false;
  const addAsChild = Boolean(input.addAsChildApp);

  let linkedApp: MobileAppSyncRecord | undefined;
  let linkedApps: MobileAppSyncRecord[] | undefined;
  let childProject: ProjectSummary | undefined;

  if (addToBar) {
    const syncRes = await attemptMobileAppSync({
      appName: finalName,
      platform: 'both',
      packageOrScheme: inspection.hostname,
      endpointUrl: inspection.url,
      allowExternalSync: true,
    });
    if (syncRes.ok) {
      linkedApp = syncRes.app;
      linkedApps = syncRes.apps;
    }
  }

  if (addAsChild) {
    const created = await createProject({
      name: finalName,
      description: finalDesc,
      framework: 'Linked Web App',
    });

    const safeName = escapeHtml(finalName);
    const safeUrl = escapeHtml(inspection.url);
    const safeDesc = escapeHtml(finalDesc);

    const wrapperHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} — Linked via Bob the Genie</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; display: flex; flex-direction: column; height: 100vh; }
    header { padding: 10px 16px; background: #0f172a; border-bottom: 1px solid #1e293b; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .meta { min-width: 0; }
    .title { font-size: 14px; font-weight: 600; color: #fff; margin: 0; }
    .url { font-size: 12px; font-family: ui-monospace, monospace; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    a.btn { padding: 7px 12px; border-radius: 8px; background: #2563eb; color: #fff; text-decoration: none; font-size: 12px; font-weight: 600; white-space: nowrap; }
    a.btn:hover { background: #1d4ed8; }
    main { flex: 1; position: relative; background: #fff; }
    iframe { width: 100%; height: 100%; border: 0; display: block; }
    .hint { position: absolute; bottom: 12px; right: 12px; background: rgba(15, 23, 42, 0.9); color: #cbd5e1; padding: 8px 12px; border-radius: 8px; font-size: 11px; border: 1px solid #334155; }
  </style>
</head>
<body>
  <header>
    <div class="meta">
      <h1 class="title">${safeName}</h1>
      <div class="url">${safeUrl}</div>
    </div>
    <a class="btn" href="${safeUrl}" target="_blank" rel="noopener noreferrer">Open Live App</a>
  </header>
  <main>
    <iframe src="${safeUrl}" title="${safeName}" referrerpolicy="no-referrer"></iframe>
    <div class="hint">${safeDesc} — If the site blocks embedding, click Open Live App above.</div>
  </main>
</body>
</html>`;

    writeProjectFile(created.id, 'index.html', wrapperHtml);
    await commitProjectChanges(created.id, `Link external app URL ${inspection.url}`);
    childProject = updateProjectSkill(created.id, {
      category: 'Utility',
      summary: finalDesc,
      capabilities: [`Open linked app at ${inspection.hostname}`, 'Embed or launch directly from Bob the Genie'],
      triggers: [finalName.toLowerCase(), inspection.hostname],
      endpoints: [inspection.url],
      buildStatus: 'built',
      externalUrl: inspection.url,
    });
  }

  // Keep DNS records synced with any newly linked app
  await syncAppDnsRecords().catch(() => {});

  return {
    ok: true,
    inspection,
    linkedApp,
    linkedApps,
    childProject,
    message: inspection.reachable
      ? `Linked "${finalName}" (${inspection.url}) · HTTP ${inspection.httpStatus} in ${inspection.latencyMs}ms.`
      : `Linked "${finalName}" (${inspection.url}). Live probe did not return HTTP 2xx–4xx, so verify reachability from your network.`,
  };
}
