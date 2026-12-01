import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  DnsQueryLogEntry,
  DnsRecord,
  DnsRecordType,
  DnsResolveResult,
  DnsServerStatus,
} from '../types/studio';

const RECORD_TYPES: DnsRecordType[] = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'SRV'];

export const DnsServerView: React.FC = () => {
  const [status, setStatus] = useState<DnsServerStatus | null>(null);
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [logs, setLogs] = useState<DnsQueryLogEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add record form
  const [recName, setRecName] = useState('');
  const [recType, setRecType] = useState<DnsRecordType>('A');
  const [recValue, setRecValue] = useState('127.0.0.1');
  const [recTtl, setRecTtl] = useState(300);

  // Live resolver
  const [lookupName, setLookupName] = useState('bob.genie');
  const [lookupType, setLookupType] = useState<DnsRecordType>('A');
  const [useUdp, setUseUdp] = useState(true);
  const [resolveResult, setResolveResult] = useState<DnsResolveResult | null>(null);

  // DuckDNS Dynamic DNS URL state
  const [duckSubdomain, setDuckSubdomain] = useState('bob-de-genie');
  const [duckTargetIp, setDuckTargetIp] = useState('103.207.183.21');
  const [duckStatus, setDuckStatus] = useState<{
    subdomain: string;
    fqdn: string;
    publicUrl: string;
    targetIp: string;
    appTargetUrl: string;
    tokenConfigured: boolean;
    lastSyncedAt?: string;
    lastResult?: 'OK' | 'KO' | 'LOCAL_ONLY';
    lastDetail?: string;
    nginxReverseProxySnippet: string;
  } | null>(null);
  const [copiedDuckUrl, setCopiedDuckUrl] = useState(false);
  const [showNginxSnippet, setShowNginxSnippet] = useState(false);

  const fetchDns = useCallback(async () => {
    try {
      const res = await fetch('/api/dns/status');
      if (res.ok) {
        const data = (await res.json()) as {
          status: DnsServerStatus;
          records: DnsRecord[];
          logs: DnsQueryLogEntry[];
          duckdns?: {
            subdomain: string;
            fqdn: string;
            publicUrl: string;
            targetIp: string;
            appTargetUrl: string;
            tokenConfigured: boolean;
            lastSyncedAt?: string;
            lastResult?: 'OK' | 'KO' | 'LOCAL_ONLY';
            lastDetail?: string;
            nginxReverseProxySnippet: string;
          };
        };
        setStatus(data.status);
        setRecords(data.records || []);
        setLogs(data.logs || []);
        if (data.duckdns) {
          setDuckStatus(data.duckdns);
          setDuckSubdomain(data.duckdns.subdomain);
          setDuckTargetIp(data.duckdns.targetIp);
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchDns();
  }, [fetchDns]);

  const runAction = async (endpoint: string, actionKey: string) => {
    setBusy(actionKey);
    setError(null);
    try {
      const res = await fetch(endpoint, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'DNS action failed');
      if (data.status) setStatus(data.status);
      if (Array.isArray(data.records)) setRecords(data.records);
      if (Array.isArray(data.logs)) setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DNS command failed');
    } finally {
      setBusy(null);
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recName.trim() || !recValue.trim()) return;
    setBusy('add');
    setError(null);
    try {
      const res = await fetch('/api/dns/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: recName.trim(),
          type: recType,
          value: recValue.trim(),
          ttl: Number(recTtl) || 300,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add DNS record');
      setRecords(data.records || []);
      if (data.status) setStatus(data.status);
      setRecName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add record');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    setBusy(`del-${id}`);
    try {
      const res = await fetch(`/api/dns/records/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        setRecords(data.records || []);
        if (data.status) setStatus(data.status);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupName.trim()) return;
    setBusy('resolve');
    setError(null);
    try {
      const res = await fetch('/api/dns/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: lookupName.trim(),
          type: lookupType,
          viaUdpLoopback: useUdp,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'DNS lookup failed');
      setResolveResult(data.result);
      if (data.status) setStatus(data.status);
      if (Array.isArray(data.logs)) setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-6">
        {/* Header & Controls */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-blue-600 dark:text-blue-400 text-xs font-semibold uppercase tracking-wider">
                <Globe className="w-4 h-4" />
                <span>Bob the Genie Authoritative DNS Server (UDP + RFC 8484 DoH)</span>
              </div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                Zone <span className="font-mono">{status?.zoneDomain || 'bob.genie'}</span>
              </h1>
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                UDP: {status?.bindAddress || '127.0.0.1'}:{status?.udpPort || 5354} · DoH: {status?.dohPath || '/dns-query'} · Upstream: {status?.upstreamResolver || '8.8.8.8'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {status?.running ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void runAction('/api/dns/stop', 'stop')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void runAction('/api/dns/start', 'start')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Start</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runAction('/api/dns/restart', 'restart')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart</span>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runAction('/api/dns/sync-apps', 'sync')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                <span>Sync Child Apps</span>
              </button>
              <a
                href="/api/dns/zone-file"
                download="bob-genie.zone"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                <span>BIND9 Zone</span>
              </a>
            </div>
          </div>

          {status && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              {[
                { label: 'Server State', value: status.running ? 'ONLINE' : 'STOPPED', tone: status.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400' },
                { label: 'Zone Records', value: String(status.recordCount) },
                { label: 'Total Queries', value: String(status.stats.totalQueries) },
                { label: 'Auth Hits', value: String(status.stats.authoritativeHits) },
                { label: 'Cache Entries', value: String(status.cacheSize) },
              ].map((m) => (
                <div key={m.label} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500">{m.label}</div>
                  <div className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${m.tone || 'text-slate-900 dark:text-white'}`}>
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
        </section>

        {/* DuckDNS Dynamic DNS URL Creator */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold uppercase tracking-wider">
                <Globe className="w-4 h-4" />
                <span>DuckDNS Custom URL for Bob the Genie</span>
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Point <span className="font-mono">https://{(duckSubdomain || 'bob-de-genie').replace(/\.duckdns\.org$/i, '')}.duckdns.org</span> to this Tool
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
                Registers an authoritative <code className="font-mono">A</code> record inside Bob the Genie DNS and updates <code className="font-mono">www.duckdns.org</code> using your server-side <code className="font-mono">DUCKDNS_TOKEN</code> secret.
              </p>
            </div>

            {duckStatus && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-mono text-emerald-800 dark:text-emerald-300">
                  <span>{duckStatus.publicUrl}</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(duckStatus.publicUrl);
                      setCopiedDuckUrl(true);
                      window.setTimeout(() => setCopiedDuckUrl(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600/15 hover:bg-emerald-600/25 text-[10px] font-sans font-semibold"
                  >
                    {copiedDuckUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedDuckUrl ? 'Copied' : 'Copy URL'}</span>
                  </button>
                  <a
                    href={duckStatus.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline text-[10px] font-sans font-semibold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy('duckdns');
              setError(null);
              try {
                const res = await fetch('/api/dns/duckdns/sync', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    subdomain: duckSubdomain.trim(),
                    targetIp: duckTargetIp.trim(),
                  }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'DuckDNS sync failed');
                if (data.duckdns) setDuckStatus(data.duckdns);
                if (data.status) setStatus(data.status);
                if (Array.isArray(data.records)) setRecords(data.records);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'DuckDNS sync failed');
              } finally {
                setBusy(null);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800"
          >
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                DuckDNS Subdomain
              </label>
              <div className="flex items-center">
                <input
                  type="text"
                  value={duckSubdomain}
                  onChange={(e) => setDuckSubdomain(e.target.value)}
                  placeholder="bob-de-genie"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-l-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <span className="px-2.5 py-1.5 text-xs font-mono bg-slate-100 dark:bg-slate-800 border border-l-0 border-slate-300 dark:border-slate-700 rounded-r-lg text-slate-500">
                  .duckdns.org
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Target IP (Kurohost VPS / Host)
              </label>
              <input
                type="text"
                value={duckTargetIp}
                onChange={(e) => setDuckTargetIp(e.target.value)}
                placeholder="103.207.183.21"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Server Secret (<code className="font-mono">DUCKDNS_TOKEN</code>)
              </label>
              <div className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                <span className={duckStatus?.tokenConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {duckStatus?.tokenConfigured ? 'Configured in Server' : 'Set in Settings → Secrets'}
                </span>
              </div>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={busy !== null}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'duckdns' ? 'animate-spin' : ''}`} />
                <span>{busy === 'duckdns' ? 'Syncing DuckDNS...' : 'Create / Sync DuckDNS URL'}</span>
              </button>
            </div>
          </form>

          {duckStatus?.lastDetail && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-slate-700 dark:text-slate-300">{duckStatus.lastDetail}</span>
              <button
                type="button"
                onClick={() => setShowNginxSnippet((v) => !v)}
                className="text-blue-600 dark:text-blue-400 font-medium underline"
              >
                {showNginxSnippet ? 'Hide Nginx Proxy Config' : 'Show Nginx Reverse-Proxy Config'}
              </button>
            </div>
          )}

          {showNginxSnippet && duckStatus?.nginxReverseProxySnippet && (
            <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto">
              {duckStatus.nginxReverseProxySnippet}
            </pre>
          )}
        </section>

        {/* Live Lookup Tester */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Live DNS Lookup Tester
          </h2>
          <form onSubmit={handleResolve} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={lookupName}
              onChange={(e) => setLookupName(e.target.value)}
              placeholder="bob.genie or myapp.bob.genie"
              className="flex-1 min-w-[200px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <select
              value={lookupType}
              onChange={(e) => setLookupType(e.target.value as DnsRecordType)}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {RECORD_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 px-2">
              <input
                type="checkbox"
                checked={useUdp}
                onChange={(e) => setUseUdp(e.target.checked)}
              />
              <span>UDP Loopback</span>
            </label>
            <button
              type="submit"
              disabled={busy === 'resolve'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Resolve</span>
            </button>
          </form>

          {resolveResult && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {resolveResult.qname} ({resolveResult.qtype}) &rarr; {resolveResult.rcode}
                </span>
                <span className="text-slate-500">
                  {resolveResult.source} · {resolveResult.latencyMs}ms
                </span>
              </div>
              {resolveResult.answers.length > 0 ? (
                resolveResult.answers.map((ans, idx) => (
                  <div key={idx} className="text-emerald-700 dark:text-emerald-400">
                    {ans.name} {ans.ttl} IN {ans.type} {ans.data}
                  </div>
                ))
              ) : (
                <div className="text-slate-500">No answer records returned.</div>
              )}
            </div>
          )}
        </section>

        {/* Zone Records + Add Record */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Authoritative Zone Records ({records.length})
            </h2>
          </div>

          <form
            onSubmit={handleAddRecord}
            className="p-4 border-b border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-5 gap-2"
          >
            <input
              type="text"
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder="sub.bob.genie"
              className="sm:col-span-2 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <select
              value={recType}
              onChange={(e) => setRecType(e.target.value as DnsRecordType)}
              className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              {RECORD_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <input
              type="text"
              value={recValue}
              onChange={(e) => setRecValue(e.target.value)}
              placeholder="127.0.0.1"
              className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy === 'add' || !recName.trim()}
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Record</span>
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Host</th>
                  <th className="px-4 py-2">Type</th>
                  <th className="px-4 py-2">Value</th>
                  <th className="px-4 py-2 text-right">TTL</th>
                  <th className="px-4 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">{r.name}</td>
                    <td className="px-4 py-2 text-blue-600 dark:text-blue-400 font-semibold">{r.type}</td>
                    <td className="px-4 py-2 text-slate-600 dark:text-slate-300">{r.value}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-slate-500">{r.ttl}s</td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteRecord(r.id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                        title="Delete record"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Query Log */}
        {logs.length > 0 && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Recent DNS Query Log ({logs.length})
            </h3>
            <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-[11px]">
              {logs.slice(0, 20).map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900/60"
                >
                  <span className="text-slate-700 dark:text-slate-200">
                    [{entry.protocol.toUpperCase()}] {entry.qname} ({entry.qtype}) &rarr; {entry.rcode}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {entry.source} · {entry.latencyMs}ms · {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
