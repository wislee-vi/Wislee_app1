import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Globe,
  Monitor,
  Play,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  AssistantMessage,
  AssistantModelId,
  GroundingLink,
  ModelLimitPrompt,
  ModelSelectionMode,
  ProjectFileEntry,
  ProjectSummary,
  ThinkingDepth,
  TokenUsageSnapshot,
  ToolStep,
} from '../types/studio';

interface BuilderViewProps {
  project: ProjectSummary;
  files: ProjectFileEntry[];
  activeFilePath: string;
  fileContent: string;
  isDirty: boolean;
  isSaving: boolean;
  previewRevision: number;
  messages: AssistantMessage[];
  modelChoice: ModelSelectionMode;
  onChangeModelChoice: (mode: ModelSelectionMode) => Promise<void>;
  onSelectFile: (path: string) => void;
  onChangeContent: (next: string) => void;
  onSaveFile: () => Promise<void>;
  onCreateFile: (path: string) => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onReloadPreview: () => void;
  onAppendMessage: (msg: AssistantMessage) => void;
  onUpdateMessage: (id: string, updater: (prev: AssistantMessage) => AssistantMessage) => void;
  onProjectUpdated?: (project: ProjectSummary) => void;
  onUsageUpdated?: (usage: TokenUsageSnapshot) => void;
  onModelLimitReached?: (prompt: ModelLimitPrompt) => void;
}

const STARTER_PROMPTS = [
  'Add a live status metrics chart and interactive filter bar to the UI',
  'Create a responsive pricing and deployment checklist section',
  'Add a /api/status JSON route to server.js and wire it to the frontend',
  'Update nginx.conf and setup-kurohost.sh for production caching',
];

export const BuilderView: React.FC<BuilderViewProps> = ({
  project,
  files,
  activeFilePath,
  fileContent,
  isDirty,
  isSaving,
  previewRevision,
  messages,
  modelChoice,
  onChangeModelChoice,
  onSelectFile,
  onChangeContent,
  onSaveFile,
  onCreateFile,
  onDeleteFile,
  onRefreshWorkspace,
  onReloadPreview,
  onAppendMessage,
  onUpdateMessage,
  onProjectUpdated,
  onUsageUpdated,
  onModelLimitReached,
}) => {
  const [prompt, setPrompt] = useState('');
  const [thinkingDepth, setThinkingDepth] = useState<ThinkingDepth>('HIGH');
  const [enableWebSearch, setEnableWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);

  const [newFileName, setNewFileName] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const [viewportMode, setViewportMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [centerTab, setCenterTab] = useState<'code' | 'preview'>('code');

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const lineCount = useMemo(() => Math.max(1, fileContent.split('\n').length), [fileContent]);

  const handleKeyDownEditor = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void onSaveFile();
    }
  };

  const handleCreateFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim();
    if (!cleaned) return;
    await onCreateFile(cleaned);
    setNewFileName('');
    setShowNewFileInput(false);
  };

  const handleSendPrompt = async (customPrompt?: string, modelOverride?: ModelSelectionMode) => {
    const textToSend = (customPrompt ?? prompt).trim();
    if (!textToSend || isStreaming) return;

    const effectiveModel = modelOverride ?? modelChoice;
    if (!customPrompt) setPrompt('');

    const userMsg: AssistantMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: textToSend,
      createdAt: new Date().toISOString(),
    };

    const assistantId = `assistant-${Date.now()}`;
    const initialAssistantMsg: AssistantMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      model: effectiveModel === 'gemini-3.1-flash-lite' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
      requestedModel: effectiveModel,
      steps: [],
      thoughts: [],
      groundingLinks: [],
      createdAt: new Date().toISOString(),
    };

    onAppendMessage(userMsg);
    onAppendMessage(initialAssistantMsg);
    setIsStreaming(true);

    const historyPayload = messages
      .filter((m) => m.content.trim().length > 0 && !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const response = await fetch(`/api/projects/${project.id}/assistant/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: textToSend,
          history: historyPayload,
          model: effectiveModel,
          thinkingDepth,
          enableWebSearch,
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let needsRefresh = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event: ')) {
              eventType = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
              dataLine += line.slice(6);
            }
          }
          if (!dataLine) continue;

          const parsed = JSON.parse(dataLine) as unknown;

          if (eventType === 'thought') {
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              thoughts: [...(prev.thoughts || []), String(parsed)],
            }));
          } else if (eventType === 'tool_call') {
            const call = parsed as { id: string; name: string; args?: Record<string, unknown> };
            const step: ToolStep = {
              id: call.id,
              name: call.name,
              args: call.args,
              status: 'running',
            };
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              steps: [...(prev.steps || []), step],
            }));
          } else if (eventType === 'tool_result') {
            const res = parsed as { id: string; status: 'completed' | 'error'; summary: string };
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              steps: (prev.steps || []).map((s) =>
                s.id === res.id ? { ...s, status: res.status, result: res.summary } : s
              ),
            }));
          } else if (eventType === 'file_changed') {
            needsRefresh = true;
          } else if (eventType === 'projects_changed') {
            const payload = parsed as { project?: ProjectSummary };
            if (payload.project && onProjectUpdated) {
              onProjectUpdated(payload.project);
            }
          } else if (eventType === 'usage') {
            if (onUsageUpdated) {
              onUsageUpdated(parsed as TokenUsageSnapshot);
            }
          } else if (eventType === 'model_routed') {
            const routed = parsed as {
              resolvedModel?: AssistantModelId;
              reason?: string;
            };
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              model: routed.resolvedModel || prev.model,
              routingNote: routed.reason || prev.routingNote,
            }));
          } else if (eventType === 'model_limit_reached') {
            const limitInfo = parsed as ModelLimitPrompt;
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              limitPrompt: limitInfo,
            }));
            if (onModelLimitReached) {
              onModelLimitReached(limitInfo);
            }
          } else if (eventType === 'text') {
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              content: prev.content + String(parsed),
            }));
          } else if (eventType === 'grounding') {
            const links = parsed as GroundingLink[];
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              groundingLinks: links,
            }));
          } else if (eventType === 'error') {
            const errObj = parsed as { message?: string };
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              error: errObj.message || 'Assistant execution failed.',
            }));
          }
        }
      }

      if (needsRefresh) {
        await onRefreshWorkspace();
        onReloadPreview();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reach Gemini assistant.';
      onUpdateMessage(assistantId, (prev) => ({
        ...prev,
        error: msg,
      }));
    } finally {
      setIsStreaming(false);
    }
  };

  const previewUrl = `/preview/${project.id}/?rev=${previewRevision}`;

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[380px_1fr] xl:grid-cols-[390px_1fr_460px] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
      {/* Left Column: Gemini Standard-Key Coding Assistant */}
      <section className="flex flex-col min-h-0 bg-white dark:bg-[#0F172A]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Gemini Builder Assistant</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Standard key · Autonomous workspace tools
            </p>
          </div>
          <select
            aria-label="Select Gemini model"
            value={modelChoice}
            onChange={(e) => void onChangeModelChoice(e.target.value as ModelSelectionMode)}
            className="text-xs px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="auto">Auto (Smart Routing)</option>
            <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Higher)</option>
            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Lower)</option>
          </select>
        </div>

        {/* Assistant Options Bar */}
        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Reasoning</span>
            <select
              aria-label="Reasoning depth"
              value={thinkingDepth}
              onChange={(e) => setThinkingDepth(e.target.value as ThinkingDepth)}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              {modelChoice !== 'gemini-3.1-flash-lite' && <option value="XHIGH">Max (XHigh)</option>}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setEnableWebSearch((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border transition-colors whitespace-nowrap shrink-0 ${
              enableWebSearch
                ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Search {enableWebSearch ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Chat Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  Ready on {project.name}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  Ask Gemini to scaffold features, inspect files, write full-stack code, create Git commits, or update Kurohost VPS configs without needing a paid key.
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="text-xs text-slate-500 dark:text-slate-400">Quick tasks</div>
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => void handleSendPrompt(item)}
                    className="w-full text-left px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="space-y-2">
                {msg.role === 'user' ? (
                  <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-sm text-slate-900 dark:text-slate-100">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {msg.model || 'gemini-4-hydrogen'}
                        {msg.requestedModel === 'auto' ? ' · Auto' : ''}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {msg.routingNote && msg.requestedModel === 'auto' && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {msg.routingNote}
                      </div>
                    )}

                    {/* Reasoning Thoughts Accordion */}
                    {msg.thoughts && msg.thoughts.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedThoughts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 hover:text-slate-900 dark:hover:text-slate-200"
                        >
                          <span>Reasoning trace · {msg.thoughts.length} blocks</span>
                          {expandedThoughts[msg.id] ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {expandedThoughts[msg.id] && (
                          <div className="p-3 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-mono leading-relaxed border-t border-slate-200 dark:border-slate-800 max-h-48 overflow-y-auto">
                            {msg.thoughts.join('\n\n')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tool Proof-of-Work Steps */}
                    {msg.steps && msg.steps.length > 0 && (
                      <div className="space-y-1">
                        {msg.steps.map((step) => (
                          <div
                            key={step.id}
                            className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Terminal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                {step.name}
                                {step.args && typeof step.args.path === 'string' ? `(${step.args.path})` : ''}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-mono ${
                                step.status === 'error'
                                  ? 'text-red-600 dark:text-red-400'
                                  : step.status === 'completed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {step.status === 'running' ? 'Running' : step.result || 'Done'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.content && (
                      <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </div>
                    )}

                    {msg.groundingLinks && msg.groundingLinks.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Sources</div>
                        {msg.groundingLinks.map((link) => (
                          <a
                            key={link.uri}
                            href={link.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-xs text-blue-600 dark:text-blue-400 hover:underline truncate"
                          >
                            {link.title}
                          </a>
                        ))}
                      </div>
                    )}

                    {msg.error && (
                      <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                        {msg.error}
                      </div>
                    )}

                    {msg.limitPrompt && (
                      <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/30 text-xs space-y-2">
                        <div className="text-amber-900 dark:text-amber-200 leading-relaxed">
                          {msg.limitPrompt.reason}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await onChangeModelChoice(msg.limitPrompt!.suggestedModel);
                              if (msg.limitPrompt?.retryPrompt) {
                                void handleSendPrompt(msg.limitPrompt.retryPrompt, msg.limitPrompt.suggestedModel);
                              }
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap"
                          >
                            {msg.limitPrompt.retryPrompt
                              ? 'Switch to Gemini 3.1 Flash Lite & Retry'
                              : 'Switch to Gemini 3.1 Flash Lite'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onChangeModelChoice('auto')}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-amber-400/70 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-900/40 whitespace-nowrap"
                          >
                            Enable Auto Mode
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Prompt Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendPrompt();
          }}
          className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40"
        >
          <div className="flex flex-col gap-2">
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendPrompt();
                }
              }}
              placeholder="Describe a feature, UI edit, or Kurohost server route to build..."
              className="w-full resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Enter to send · Shift+Enter for newline
              </span>
              <button
                type="submit"
                disabled={isStreaming || !prompt.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isStreaming ? 'Building...' : 'Build with Gemini'}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Center Column: Workspace Files + Code Editor (with toggle to Preview on < xl screens) */}
      <section className="flex flex-col min-h-0 bg-slate-50 dark:bg-[#0B1120]">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex xl:hidden items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setCenterTab('code')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  centerTab === 'code'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Code
              </button>
              <button
                type="button"
                onClick={() => setCenterTab('preview')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  centerTab === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Preview
              </button>
            </div>
            <span className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate">
              {activeFilePath || 'No file selected'}
              {isDirty ? ' · Unsaved' : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onSaveFile()}
              disabled={!isDirty || isSaving || !activeFilePath}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isDirty ? 'Save File' : 'Saved'}</span>
            </button>
          </div>
        </div>

        {centerTab === 'preview' ? (
          <div className="flex-1 xl:hidden flex flex-col min-h-0 p-4">
            <div className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white overflow-hidden">
              <iframe
                title="Live App Preview"
                src={previewUrl}
                allow="camera; microphone; geolocation; display-capture; clipboard-read; clipboard-write; fullscreen"
                className="w-full h-full border-0"
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[210px_1fr] divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
            {/* File Tree */}
            <aside className="flex flex-col min-h-0 bg-white dark:bg-[#0F172A]">
              <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5" />
                  Files ({files.length})
                </span>
                <button
                  type="button"
                  title="New file"
                  onClick={() => setShowNewFileInput((v) => !v)}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {showNewFileInput && (
                <form onSubmit={(e) => void handleCreateFileSubmit(e)} className="p-2 border-b border-slate-200 dark:border-slate-800 flex gap-1.5">
                  <input
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="src/utils.js"
                    autoFocus
                    className="flex-1 min-w-0 px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 text-xs rounded bg-blue-600 text-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}

              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                {files.map((file) => {
                  const active = file.path === activeFilePath;
                  return (
                    <div
                      key={file.path}
                      className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                        active
                          ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                      onClick={() => onSelectFile(file.path)}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className="font-mono truncate">{file.path}</span>
                      </div>
                      <button
                        type="button"
                        title={`Delete ${file.path}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteFile(file.path);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-red-600 dark:hover:text-red-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Code Editor */}
            <div className="flex-1 min-h-0 flex bg-white dark:bg-[#0B1120] overflow-hidden">
              <div className="py-3 px-2.5 text-right select-none border-r border-slate-200 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/30 font-mono text-xs text-slate-400 dark:text-slate-600 tabular-nums leading-6 overflow-hidden">
                {Array.from({ length: Math.min(lineCount, 400) }, (_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={fileContent}
                onChange={(e) => onChangeContent(e.target.value)}
                onKeyDown={handleKeyDownEditor}
                spellCheck={false}
                aria-label="Code editor"
                className="flex-1 w-full h-full resize-none p-3 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 leading-6 focus:outline-none overflow-auto"
              />
            </div>
          </div>
        )}
      </section>

      {/* Right Column (Desktop xl+): Live Preview Viewport */}
      <section className="hidden xl:flex flex-col min-h-0 bg-slate-100 dark:bg-[#0B1120]">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
              /preview/{project.id}/
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                title="Desktop viewport"
                onClick={() => setViewportMode('desktop')}
                className={`p-1 rounded ${viewportMode === 'desktop' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Tablet viewport"
                onClick={() => setViewportMode('tablet')}
                className={`p-1 rounded ${viewportMode === 'tablet' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
              >
                <Tablet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Mobile viewport"
                onClick={() => setViewportMode('mobile')}
                className={`p-1 rounded ${viewportMode === 'mobile' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              title="Reload preview"
              onClick={onReloadPreview}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <a
              href={`/preview/${project.id}/`}
              target="_blank"
              rel="noreferrer"
              title="Open preview in new tab"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="flex-1 min-h-0 p-4 flex justify-center overflow-auto">
          <div
            className={`h-full bg-white rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden transition-all ${
              viewportMode === 'desktop'
                ? 'w-full'
                : viewportMode === 'tablet'
                  ? 'w-[768px] max-w-full'
                  : 'w-[375px] max-w-full'
            }`}
          >
            <iframe
              key={`${project.id}-${previewRevision}`}
              title={`${project.name} Live Preview`}
              src={previewUrl}
              allow="camera; microphone; geolocation; display-capture; clipboard-read; clipboard-write; fullscreen"
              className="w-full h-full border-0 bg-white"
            />
          </div>
        </div>
      </section>
    </div>
  );
};
