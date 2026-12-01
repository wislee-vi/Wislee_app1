import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  FileCog,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Rocket,
  Server,
  Terminal,
} from 'lucide-react';
import type {
  DeployMethod,
  DeployRecord,
  KurohostProbeResult,
  ProcessManager,
  ProjectSummary,
  VpsResourceMetrics,
} from '../types/studio';
import { formatBytes } from './VpsMetricsBar';

interface KurohostViewProps {
  project: ProjectSummary;
  vpsMetrics: VpsResourceMetrics | null;
  refreshingVpsMetrics: boolean;
  onRefreshVpsMetrics: () => Promise<void>;
  onReportVpsMetrics: (rawText: string) => Promise<void>;
  onProjectUpdated: (project: ProjectSummary) => void;
  onWorkspaceChanged: () => Promise<void>;
  onOpenFileInBuilder: (path: string) => void;
}

export const KurohostView: React.FC<KurohostViewProps> = ({
  project,
  vpsMetrics,
  refreshingVpsMetrics,
  onRefreshVpsMetrics,
  onReportVpsMetrics,
  onProjectUpdated,
  onWorkspaceChanged,
  onOpenFileInBuilder,
}) => {
  const kh = project.kurohost;

  const [hostAlias, setHostAlias] = useState(kh.hostAlias || 'wizzgames-server');
  const [host, setHost] = useState(kh.host || '103.207.183.21');
  const [sshPort, setSshPort] = useState(String(kh.sshPort || 22));
  const [sshUser, setSshUser] = useState(kh.sshUser || 'root');
  const [identityFilePath, setIdentityFilePath] = useState(
    kh.identityFilePath || 'C:/Users/WELCOME/.ssh/SVC-02896-ssh-key.pem'
  );
  const [appDir, setAppDir] = useState(kh.appDir || `/var/www/${project.id}`);
  const [domain, setDomain] = useState(kh.domain || '');
  const [appPort, setAppPort] = useState(String(kh.appPort || 3000));
  const [processManager, setProcessManager] = useState<ProcessManager>(kh.processManager || 'pm2');
  const [deployMethod, setDeployMethod] = useState<DeployMethod>(kh.deployMethod || 'ssh-rsync');
  const [deployWebhookUrl, setDeployWebhookUrl] = useState(kh.deployWebhookUrl || '');
  const [deploySecret, setDeploySecret] = useState('');

  const [pushGithubFirst, setPushGithubFirst] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');

  const [busy, setBusy] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<KurohostProbeResult | null>(null);
  const [lastSshCommand, setLastSshCommand] = useState<string>('');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedSyncCmd, setCopiedSyncCmd] = useState(false);
  const [showSyncImport, setShowSyncImport] = useState(false);
  const [rawVpsStats, setRawVpsStats] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setHostAlias(project.kurohost.hostAlias || 'wizzgames-server');
    setHost(project.kurohost.host || '103.207.183.21');
    setSshPort(String(project.kurohost.sshPort || 22));
    setSshUser(project.kurohost.sshUser || 'root');
    setIdentityFilePath(project.kurohost.identityFilePath || '');
    setAppDir(project.kurohost.appDir || `/var/www/${project.id}`);
    setDomain(project.kurohost.domain || '');
    setAppPort(String(project.kurohost.appPort || 3000));
    setProcessManager(project.kurohost.processManager || 'pm2');
    setDeployMethod(project.kurohost.deployMethod || 'ssh-rsync');
    setDeployWebhookUrl(project.kurohost.deployWebhookUrl || '');
    setDeploySecret('');
    setProbeResult(null);
  }, [project.id, project.kurohost]);

  const computedSshCommand =
    lastSshCommand ||
    `scp ${identityFilePath ? `-i "${identityFilePath}" -o IdentitiesOnly=yes ` : ''}-P ${sshPort || 22} ${project.id}-release.tar.gz ${sshUser || 'root'}@${host || '103.207.183.21'}:/tmp/ && ssh ${identityFilePath ? `-i "${identityFilePath}" -o IdentitiesOnly=yes ` : ''}-p ${sshPort || 22} ${sshUser || 'root'}@${host || '103.207.183.21'} "mkdir -p ${appDir} && tar -xzf /tmp/${project.id}-release.tar.gz -C ${appDir} && cd ${appDir} && bash setup-kurohost.sh"`;

  const saveConfig = async (silent = false): Promise<boolean> => {
    if (!silent) setBusy('save');
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/kurohost/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostAlias,
          host,
          sshPort: Number(sshPort) || 22,
          sshUser,
          identityFilePath,
          appDir,
          domain,
          appPort: Number(appPort) || 3000,
          processManager,
          deployMethod,
          deployWebhookUrl,
          deploySecret: deploySecret || undefined,
        }),
      });
      const data = (await res.json()) as { project?: ProjectSummary; error?: string };
      if (!res.ok || !data.project) throw new Error(data.error || 'Failed to save Kurohost configuration.');
      onProjectUpdated(data.project);
      setDeploySecret('');
      if (!silent) {
        setFeedback({ type: 'ok', text: `Saved Kurohost VPS target (${hostAlias || host}).` });
      }
      return true;
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
      return false;
    } finally {
      if (!silent) setBusy(null);
    }
  };

  const handleProbe = async () => {
    setBusy('probe');
    setFeedback(null);
    const saved = await saveConfig(true);
    if (!saved) {
      setBusy(null);
      return;
    }
    try {
      const res = await fetch(`/api/projects/${project.id}/kurohost/probe`, { method: 'POST' });
      const data = (await res.json()) as {
        probe?: KurohostProbeResult;
        project?: ProjectSummary;
        error?: string;
      };
      if (!res.ok || !data.probe) throw new Error(data.error || 'Probe failed');
      setProbeResult(data.probe);
      if (data.project) onProjectUpdated(data.project);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Probe error' });
    } finally {
      setBusy(null);
    }
  };

  const handleScaffold = async () => {
    setBusy('scaffold');
    setFeedback(null);
    const saved = await saveConfig(true);
    if (!saved) {
      setBusy(null);
      return;
    }
    try {
      const res = await fetch(`/api/projects/${project.id}/kurohost/scaffold`, { method: 'POST' });
      const data = (await res.json()) as {
        writtenFiles?: string[];
        project?: ProjectSummary;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to scaffold Kurohost files');
      if (data.project) onProjectUpdated(data.project);
      await onWorkspaceChanged();
      setFeedback({
        type: 'ok',
        text: `Generated ${data.writtenFiles?.join(', ') || 'deployment files'} in workspace.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Scaffold error' });
    } finally {
      setBusy(null);
    }
  };

  const handleDeploy = async () => {
    setBusy('deploy');
    setFeedback(null);
    const saved = await saveConfig(true);
    if (!saved) {
      setBusy(null);
      return;
    }
    try {
      const res = await fetch(`/api/projects/${project.id}/kurohost/deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commitMessage: commitMessage.trim() || undefined,
          pushGithubFirst,
        }),
      });
      const data = (await res.json()) as {
        record?: DeployRecord;
        project?: ProjectSummary;
        sshCommand?: string;
        error?: string;
      };
      if (!res.ok || !data.record) throw new Error(data.error || 'Deployment failed');
      if (data.project) onProjectUpdated(data.project);
      if (data.sshCommand) setLastSshCommand(data.sshCommand);
      setCommitMessage('');
      await onWorkspaceChanged();
      setFeedback({
        type: data.record.status === 'failed' ? 'err' : 'ok',
        text: data.record.summary,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Deployment error' });
    } finally {
      setBusy(null);
    }
  };

  const handleCopyCommand = async () => {
    await navigator.clipboard.writeText(computedSshCommand);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const handleCopySyncCommand = async () => {
    if (!vpsMetrics?.syncCommand) return;
    await navigator.clipboard.writeText(vpsMetrics.syncCommand);
    setCopiedSyncCmd(true);
    setTimeout(() => setCopiedSyncCmd(false), 1800);
  };

  const handleImportVpsStats = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawVpsStats.trim()) return;
    setBusy('sync-metrics');
    setFeedback(null);
    try {
      await onReportVpsMetrics(rawVpsStats);
      setRawVpsStats('');
      setShowSyncImport(false);
      setFeedback({ type: 'ok', text: 'Updated host server storage and memory utilization from VPS telemetry.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to parse VPS stats' });
    } finally {
      setBusy(null);
    }
  };

  const applyWizzgamesPreset = () => {
    setHostAlias('wizzgames-server');
    setHost('103.207.183.21');
    setSshPort('22');
    setSshUser('root');
    setIdentityFilePath('C:/Users/WELCOME/.ssh/SVC-02896-ssh-key.pem');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Kurohost VPS Host Server
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Configure your dedicated VPS target, verify TCP/HTTP reachability, generate Nginx & PM2/Docker configs, and ship releases.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyWizzgamesPreset}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Load wizzgames-server
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleProbe()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{busy === 'probe' ? 'Probing...' : 'Probe VPS'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleScaffold()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
            >
              <FileCog className="w-3.5 h-3.5" />
              <span>Generate VPS Configs</span>
            </button>
          </div>
        </div>

        {/* 4-Column Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">VPS Host Target</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 font-mono truncate">
              {hostAlias || 'kurohost'} · {host || 'Unset'}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">SSH User & Port</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 font-mono tabular-nums">
              {sshUser || 'root'} · Port {sshPort || '22'}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Runtime & App Port</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 font-mono tabular-nums">
              {processManager.toUpperCase()} · :{appPort || '3000'}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Latest Probe</div>
            <div className="text-sm font-semibold mt-1 font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {kh.lastProbeStatus === 'reachable'
                ? `Reachable · ${kh.lastProbeLatencyMs ?? '--'} ms`
                : kh.lastProbeStatus === 'unreachable'
                  ? 'Unreachable'
                  : 'Not probed yet'}
            </div>
          </div>
        </div>

        {/* VPS Host Server Storage & Memory Utilization */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Host Server Storage & Memory Utilization
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                {vpsMetrics
                  ? `${vpsMetrics.hostAlias} (${vpsMetrics.host}) · ${
                      vpsMetrics.source === 'vps-live'
                        ? 'Live SSH Telemetry'
                        : vpsMetrics.source === 'vps-synced'
                          ? 'Synced VPS Snapshot'
                          : 'Runtime Host Stats'
                    } · ${vpsMetrics.cpuCores} vCPU · Load ${vpsMetrics.loadAvg1m.toFixed(2)}`
                  : 'Loading host resource metrics...'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopySyncCommand()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedSyncCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSyncCmd ? 'Copied Sync Command' : 'Copy SSH Sync Cmd'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSyncImport((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {showSyncImport ? 'Close Import' : 'Paste df/free Output'}
              </button>
              <button
                type="button"
                disabled={refreshingVpsMetrics}
                onClick={() => void onRefreshVpsMetrics()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingVpsMetrics ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
            {/* Memory Utilization */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                  <MemoryStick className="w-4 h-4 text-slate-500" />
                  Memory (RAM) Utilization
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {vpsMetrics?.memory.usedPercent ?? 0}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    (vpsMetrics?.memory.usedPercent ?? 0) >= 90
                      ? 'bg-red-600'
                      : (vpsMetrics?.memory.usedPercent ?? 0) >= 75
                        ? 'bg-amber-500'
                        : 'bg-emerald-600 dark:bg-emerald-500'
                  }`}
                  style={{ width: `${Math.max(vpsMetrics?.memory.usedPercent ?? 0, 2)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  Used:{' '}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {vpsMetrics ? formatBytes(vpsMetrics.memory.usedBytes) : '--'}
                  </strong>{' '}
                  / {vpsMetrics ? formatBytes(vpsMetrics.memory.totalBytes) : '--'}
                </span>
                <span>Available: {vpsMetrics ? formatBytes(vpsMetrics.memory.freeBytes) : '--'}</span>
              </div>
            </div>

            {/* Storage Utilization */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                  <HardDrive className="w-4 h-4 text-slate-500" />
                  Storage ({vpsMetrics?.storage.mountPath || '/'}) Utilization
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {vpsMetrics?.storage.usedPercent ?? 0}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    (vpsMetrics?.storage.usedPercent ?? 0) >= 90
                      ? 'bg-red-600'
                      : (vpsMetrics?.storage.usedPercent ?? 0) >= 75
                        ? 'bg-amber-500'
                        : 'bg-blue-600 dark:bg-blue-500'
                  }`}
                  style={{ width: `${Math.max(vpsMetrics?.storage.usedPercent ?? 0, 2)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  Used:{' '}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {vpsMetrics ? formatBytes(vpsMetrics.storage.usedBytes) : '--'}
                  </strong>{' '}
                  / {vpsMetrics ? formatBytes(vpsMetrics.storage.totalBytes) : '--'}
                </span>
                <span>
                  Free: {vpsMetrics ? formatBytes(vpsMetrics.storage.freeBytes) : '--'} · Apps:{' '}
                  {vpsMetrics ? formatBytes(vpsMetrics.storage.workspaceBytes) : '--'}
                </span>
              </div>
            </div>
          </div>

          {showSyncImport && (
            <form
              onSubmit={(e) => void handleImportVpsStats(e)}
              className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5"
            >
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Run <code className="font-mono text-slate-900 dark:text-slate-200">df -B1 / && free -b</code> on{' '}
                <span className="font-mono">{hostAlias || host}</span> and paste the output below (or run the copied SSH Sync command directly from your terminal):
              </div>
              <textarea
                rows={4}
                value={rawVpsStats}
                onChange={(e) => setRawVpsStats(e.target.value)}
                placeholder={`/dev/vda1 53687091200 18253611008 33285996544 36% /\nMem: 4123456789 1649382715 1184231424 12582912 1289842650 2231201792`}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSyncImport(false)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy !== null || !rawVpsStats.trim()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  {busy === 'sync-metrics' ? 'Syncing...' : 'Apply VPS Metrics'}
                </button>
              </div>
            </form>
          )}
        </section>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-xs ${
              feedback.type === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {probeResult && (
          <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">SSH TCP Socket ({host}:{sshPort})</div>
              <div
                className={`font-mono mt-1 ${
                  probeResult.tcpReachable
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {probeResult.tcpMessage}
                {probeResult.tcpLatencyMs !== null ? ` (${probeResult.tcpLatencyMs} ms)` : ''}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">HTTP Endpoint Check</div>
              <div className="font-mono mt-1 text-slate-800 dark:text-slate-200">
                {probeResult.httpMessage}
                {probeResult.httpLatencyMs !== null ? ` (${probeResult.httpLatencyMs} ms)` : ''}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[460px_1fr] gap-6">
          {/* Left: Kurohost Server Configuration */}
          <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Server className="w-4 h-4 text-blue-500" />
                Server & SSH Profile
              </h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveConfig(false);
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">SSH Host Alias</label>
                  <input
                    type="text"
                    value={hostAlias}
                    onChange={(e) => setHostAlias(e.target.value)}
                    placeholder="wizzgames-server"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">HostName / IP</label>
                  <input
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="103.207.183.21"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">SSH User</label>
                  <input
                    type="text"
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    placeholder="root"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">SSH Port</label>
                  <input
                    type="number"
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Local IdentityFile Path (for generated SSH/SCP commands)
                </label>
                <input
                  type="text"
                  value={identityFilePath}
                  onChange={(e) => setIdentityFilePath(e.target.value)}
                  placeholder="C:/Users/WELCOME/.ssh/SVC-02896-ssh-key.pem"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Remote App Directory</label>
                  <input
                    type="text"
                    value={appDir}
                    onChange={(e) => setAppDir(e.target.value)}
                    placeholder={`/var/www/${project.id}`}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">App Listen Port</label>
                  <input
                    type="number"
                    value={appPort}
                    onChange={(e) => setAppPort(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Public Domain (optional)</label>
                  <input
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="app.wizzgames.com"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Process Manager</label>
                  <select
                    value={processManager}
                    onChange={(e) => setProcessManager(e.target.value as ProcessManager)}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="pm2">PM2 Cluster</option>
                    <option value="docker">Docker Container</option>
                    <option value="systemd">Systemd Service</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Deployment Trigger Method</label>
                <select
                  value={deployMethod}
                  onChange={(e) => setDeployMethod(e.target.value as DeployMethod)}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="ssh-rsync">Release Bundle + SSH / SCP Deploy</option>
                  <option value="webhook">Signed HTTPS Webhook to VPS Listener</option>
                  <option value="github-actions">GitHub Actions Push-to-Deploy</option>
                </select>
              </div>

              {deployMethod === 'webhook' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Webhook URL</label>
                    <input
                      type="url"
                      value={deployWebhookUrl}
                      onChange={(e) => setDeployWebhookUrl(e.target.value)}
                      placeholder="https://103.207.183.21:9000/deploy"
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                      HMAC Secret {kh.hasDeploySecret ? '(Saved)' : '(Optional)'}
                    </label>
                    <input
                      type="password"
                      value={deploySecret}
                      onChange={(e) => setDeploySecret(e.target.value)}
                      placeholder={kh.hasDeploySecret ? '••••••••' : 'webhook-secret'}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-2">
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50"
                >
                  {busy === 'save' ? 'Saving...' : 'Save VPS Profile'}
                </button>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenFileInBuilder('setup-kurohost.sh')}
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    setup-kurohost.sh
                  </button>
                  <span className="text-slate-400">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenFileInBuilder('nginx.conf')}
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    nginx.conf
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Right: Release Execution + Command + History */}
          <div className="space-y-6 min-w-0">
            <section className="p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Release & Deployment Pipeline
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Commits latest workspace changes, refreshes VPS configs, and dispatches or packages the release.
                  </p>
                </div>
                <a
                  href={`/api/projects/${project.id}/export`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .tar.gz</span>
                </a>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  placeholder={`Release ${project.name} to ${hostAlias || host}`}
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleDeploy()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>{busy === 'deploy' ? 'Deploying...' : 'Build Release & Deploy'}</span>
                </button>
              </div>

              {project.github.owner && project.github.repo && project.github.hasToken && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pushGithubFirst}
                    onChange={(e) => setPushGithubFirst(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 accent-blue-600"
                  />
                  <span>
                    Push commit to GitHub ({project.github.owner}/{project.github.repo}) before deploying
                  </span>
                </label>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5" />
                    Direct SCP + SSH Command ({hostAlias || host})
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand()}
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCmd ? 'Copied' : 'Copy command'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                  {computedSshCommand}
                </pre>
              </div>
            </section>

            {/* Deployment History Table */}
            <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Deployment History
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {project.deployments.length} releases
                </span>
              </div>

              {project.deployments.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  No releases dispatched yet. Click Build Release & Deploy to create your first release artifact.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/40">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Commit</th>
                        <th className="px-4 py-2.5 font-medium">Target</th>
                        <th className="px-4 py-2.5 font-medium">Summary</th>
                        <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {project.deployments.map((d) => (
                        <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                d.status === 'success'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : d.status === 'failed'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {d.status === 'success'
                                ? 'Deployed'
                                : d.status === 'failed'
                                  ? 'Failed'
                                  : 'Bundled'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                            {d.commitSha}
                          </td>
                          <td className="px-4 py-2.5 font-mono whitespace-nowrap text-slate-600 dark:text-slate-400">
                            {d.targetHost}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 max-w-xs truncate">
                            {d.summary}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {d.durationMs} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
