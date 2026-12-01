import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MobileAppSyncRecord,
  MobilePlatform,
  MobileSyncCatalogEntry,
} from '../types/studio';

interface LinkAppsModalProps {
  open: boolean;
  linkedApps: MobileAppSyncRecord[];
  catalog: MobileSyncCatalogEntry[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onConnectCatalogApp: (catalogId: string) => Promise<{ ok: boolean; error?: string }>;
  onConnectCustomApp: (input: {
    appName: string;
    platform: MobilePlatform;
    packageOrScheme: string;
    endpointUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onLinkAppByUrl?: (input: {
    url: string;
    name?: string;
    description?: string;
    addToConnectedBar: boolean;
    createChildApp: boolean;
  }) => Promise<{ ok: boolean; error?: string; message?: string }>;
  onResyncApp: (id: string) => Promise<void>;
  onRemoveApp: (id: string) => Promise<void>;
}

export const LinkAppsModal: React.FC<LinkAppsModalProps> = ({
  open,
  linkedApps,
  catalog,
  onClose,
  onRefresh,
  onConnectCatalogApp,
  onConnectCustomApp,
  onLinkAppByUrl,
  onResyncApp,
  onRemoveApp,
}) => {
  const [tab, setTab] = useState<'url' | 'directory' | 'custom' | 'linked'>('url');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Link by URL form
  const [urlInput, setUrlInput] = useState('');
  const [urlName, setUrlName] = useState('');
  const [urlDesc, setUrlDesc] = useState('');
  const [addToConnectedBar, setAddToConnectedBar] = useState(true);
  const [createChildApp, setCreateChildApp] = useState(true);

  // Custom app form
  const [customName, setCustomName] = useState('');
  const [customPlatform, setCustomPlatform] = useState<MobilePlatform>('both');
  const [customScheme, setCustomScheme] = useState('');
  const [customEndpoint, setCustomEndpoint] = useState('');

  const linkedIds = useMemo(() => new Set(linkedApps.map((a) => a.id)), [linkedApps]);
  const supportedCatalog = useMemo(() => catalog.filter((c) => c.syncAllowed), [catalog]);
  const restrictedCatalog = useMemo(() => catalog.filter((c) => !c.syncAllowed), [catalog]);

  if (!open) return null;

  const handleInspectUrl = async () => {
    if (!urlInput.trim()) return;
    setBusyId('inspect-url');
    setFeedback(null);
    try {
      const res = await fetch('/api/apps/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not inspect URL');
      if (data.suggestedName && !urlName) setUrlName(data.suggestedName);
      if (data.description && !urlDesc) setUrlDesc(data.description);
      setFeedback({
        type: 'ok',
        text: `Verified ${data.finalUrl || urlInput.trim()} (HTTP ${data.httpStatus ?? 200} · ${data.latencyMs ?? 0}ms).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to inspect URL.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || !onLinkAppByUrl) return;
    setBusyId('link-url');
    setFeedback(null);
    try {
      const res = await onLinkAppByUrl({
        url: urlInput.trim(),
        name: urlName.trim() || undefined,
        description: urlDesc.trim() || undefined,
        addToConnectedBar,
        createChildApp,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Failed to link app URL.' });
      } else {
        setFeedback({
          type: 'ok',
          text: res.message || 'Existing app linked by URL to Bob the Genie.',
        });
        setUrlInput('');
        setUrlName('');
        setUrlDesc('');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to link URL.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkCatalog = async (entry: MobileSyncCatalogEntry) => {
    setBusyId(entry.id);
    setFeedback(null);
    try {
      const res = await onConnectCatalogApp(entry.id);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || `${entry.appName} could not be linked.` });
      } else {
        setFeedback({
          type: 'ok',
          text: `${entry.appName} linked and synced with Bob the Genie.`,
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    setBusyId('custom-submit');
    setFeedback(null);
    try {
      const res = await onConnectCustomApp({
        appName: customName.trim(),
        platform: customPlatform,
        packageOrScheme:
          customScheme.trim() ||
          `${customName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')}://`,
        endpointUrl: customEndpoint.trim() || undefined,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Could not link custom app.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `${customName.trim()} linked successfully and added to the Connected Apps bar.`,
        });
        setCustomName('');
        setCustomScheme('');
        setCustomEndpoint('');
        setTab('linked');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleResync = async (id: string) => {
    setBusyId(`resync-${id}`);
    setFeedback(null);
    try {
      await onResyncApp(id);
      setFeedback({ type: 'ok', text: 'App connection verified and resynced.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (id: string, name: string) => {
    setBusyId(`remove-${id}`);
    setFeedback(null);
    try {
      await onRemoveApp(id);
      setFeedback({ type: 'ok', text: `${name} unlinked from Bob the Genie.` });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-apps-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="link-apps-modal-title" className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Link Existing Apps by URL &amp; External Integrations
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Connected apps sync with Bob the Genie and appear on the Connected Apps bar and Child Apps deck.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTab('url')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              tab === 'url'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Link by URL</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('directory')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              tab === 'directory'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            Directory ({supportedCatalog.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              tab === 'custom'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Custom App</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('linked')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
              tab === 'linked'
                ? 'bg-slate-900 dark:bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            Linked ({linkedApps.length})
          </button>
        </div>

        {feedback && (
          <div
            className={`mx-5 mt-3 p-3 rounded-lg border text-xs flex items-start gap-2 ${
              feedback.type === 'ok'
                ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'url' && (
            <form onSubmit={handleLinkUrlSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Existing App URL (HTTPS)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    required
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://my-existing-app.example.com"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={busyId === 'inspect-url' || !urlInput.trim()}
                    onClick={() => void handleInspectUrl()}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busyId === 'inspect-url' ? 'Inspecting...' : 'Inspect'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    App Name (auto-detected or custom)
                  </label>
                  <input
                    type="text"
                    value={urlName}
                    onChange={(e) => setUrlName(e.target.value)}
                    placeholder="e.g. Portfolio Tracker"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Description (optional)
                  </label>
                  <input
                    type="text"
                    value={urlDesc}
                    onChange={(e) => setUrlDesc(e.target.value)}
                    placeholder="Short description of this web app"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addToConnectedBar}
                    onChange={(e) => setAddToConnectedBar(e.target.checked)}
                  />
                  <span>Add to Connected Apps bar</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createChildApp}
                    onChange={(e) => setCreateChildApp(e.target.checked)}
                  />
                  <span>Create launchable Child App card with Avatar &amp; DNS entry</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busyId === 'link-url' || !urlInput.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {busyId === 'link-url' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                <span>Link Existing App URL to Bob the Genie</span>
              </button>
            </form>
          )}

          {tab === 'directory' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {supportedCatalog.map((entry) => {
                  const isLinked = linkedIds.has(entry.id);
                  const isBusy = busyId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {entry.appName}
                          </span>
                          <span className="text-[10px] font-mono uppercase text-slate-500">
                            {entry.protocol.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {entry.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <span className="text-[10px] font-mono text-slate-400 truncate">
                          {entry.packageOrScheme}
                        </span>
                        {isLinked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Linked</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleLinkCatalog(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />}
                            <span>Link</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {restrictedCatalog.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    <span>Restricted / OS-Sandboxed Apps</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {restrictedCatalog.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-[11px] flex items-center justify-between"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-300">{entry.appName}</span>
                        <button
                          type="button"
                          onClick={() => void handleLinkCatalog(entry)}
                          className="text-[10px] font-mono text-amber-600 hover:underline"
                        >
                          Why blocked?
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'custom' && (
            <form onSubmit={handleLinkCustom} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    App Name
                  </label>
                  <input
                    type="text"
                    required
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. Linear, Discord, Airtable"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Platform
                  </label>
                  <select
                    value={customPlatform}
                    onChange={(e) => setCustomPlatform(e.target.value as MobilePlatform)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="both">Web · Android · iOS</option>
                    <option value="android">Android</option>
                    <option value="ios">iOS</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  URL Scheme or Package ID
                </label>
                <input
                  type="text"
                  value={customScheme}
                  onChange={(e) => setCustomScheme(e.target.value)}
                  placeholder="discord:// or com.linear.app"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Live HTTPS Endpoint (optional)
                </label>
                <input
                  type="url"
                  value={customEndpoint}
                  onChange={(e) => setCustomEndpoint(e.target.value)}
                  placeholder="https://api.example.com/health"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={busyId === 'custom-submit' || !customName.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Link App to Bob the Genie</span>
              </button>
            </form>
          )}

          {tab === 'linked' && (
            <div className="space-y-3">
              {linkedApps.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No external apps linked yet.
                </div>
              ) : (
                linkedApps.map((app) => (
                  <div
                    key={app.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {app.appName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {app.endpointUrl || app.packageOrScheme}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleResync(app.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                      >
                        Resync
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemove(app.id, app.appName)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
