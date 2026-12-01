import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitCommitHorizontal,
  Hammer,
  KeyRound,
  Link2,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AppAvatarBadge } from './AppAvatar';
import type {
  AssistantMessage,
  AssistantModelId,
  AuthUserProfile,
  ChatInputAttachment,
  GenieMode,
  GroundingLink,
  ModelLimitPrompt,
  ModelSelectionMode,
  PermissionKey,
  PermissionRequestPrompt,
  ProjectSummary,
  RememberedPermission,
  SkillLaunchAction,
  TokenUsageSnapshot,
  ToolStep,
  YesNoMasterPrompt,
} from '../types/studio';

interface GenieHubViewProps {
  projects: ProjectSummary[];
  messages: AssistantMessage[];
  activeChildChatId: string | null;
  activeStage: SkillLaunchAction | null;
  modelChoice: ModelSelectionMode;
  genieMode: GenieMode;
  draftPrompt?: string;
  permissions: RememberedPermission[];
  currentUser: AuthUserProfile;
  onChangeGenieMode: (mode: GenieMode) => void;
  onDraftPromptChange?: (value: string) => void;
  onChangeModelChoice: (mode: ModelSelectionMode) => Promise<void>;
  onSelectChildChat: (projectId: string | null) => Promise<void>;
  onBindChildChat: (project: ProjectSummary, created: boolean) => void;
  onSetActiveStage: (stage: SkillLaunchAction | null) => void;
  onAppendMessage: (msg: AssistantMessage) => void;
  onUpdateMessage: (id: string, updater: (prev: AssistantMessage) => AssistantMessage) => void;
  onGrantPermission: (key: PermissionKey, note?: string) => Promise<void>;
  onProjectUpdated: (project: ProjectSummary) => void;
  onProjectsReload: () => Promise<void>;
  onToggleHideProject: (projectId: string, hidden: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onEditProjectIdentity?: (project: ProjectSummary) => void;
  onTestProjectInKidney?: (projectId: string) => void;
  onOpenLinkApps?: () => void;
  onUsageUpdated?: (usage: TokenUsageSnapshot) => void;
  onModelLimitReached?: (prompt: ModelLimitPrompt) => void;
  externalAttachment?: ChatInputAttachment | null;
  onConsumeExternalAttachment?: () => void;
}

const QUICK_BUILD_WISHES = [
  'Bob, build a mobile-friendly Expense Splitter child app',
  'Bob, create a Daily Habit Tracker for my phone and PC',
  'Bob, build a Pomodoro Focus Timer app',
  'Bob, check server uptime and health status',
];

const QUICK_CHAT_PROMPTS = [
  'Hey Bob, summarize my active child apps and their status',
  'Bob, help me brainstorm a clean architecture for a trading journal',
  'Bob, analyze the image or document I am attaching',
  'Bob, explain how Tester tests my apps with zero tokens',
];

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.csv', '.json', '.js', '.ts', '.tsx', '.jsx', '.html', '.css',
  '.py', '.xml', '.yaml', '.yml', '.log', '.sql', '.env', '.sh', '.toml', '.ini',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file data.'));
    reader.readAsDataURL(blob);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read text file.'));
    reader.readAsText(file);
  });
}

export const GenieHubView: React.FC<GenieHubViewProps> = ({
  projects,
  messages,
  activeChildChatId,
  activeStage,
  modelChoice,
  genieMode,
  draftPrompt,
  permissions,
  currentUser,
  onChangeGenieMode,
  onDraftPromptChange,
  onChangeModelChoice,
  onSelectChildChat,
  onBindChildChat,
  onSetActiveStage,
  onAppendMessage,
  onUpdateMessage,
  onGrantPermission,
  onProjectUpdated,
  onProjectsReload,
  onToggleHideProject,
  onDeleteProject,
  onEditProjectIdentity,
  onTestProjectInKidney,
  onOpenLinkApps,
  onUsageUpdated,
  onModelLimitReached,
  externalAttachment,
  onConsumeExternalAttachment,
}) => {
  const [prompt, setPrompt] = useState(draftPrompt || '');
  const [attachments, setAttachments] = useState<ChatInputAttachment[]>([]);
  const [inputNotice, setInputNotice] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [mobilePane, setMobilePane] = useState<'chat' | 'apps'>('chat');
  const [stageRevision, setStageRevision] = useState(1);
  const [stageSource, setStageSource] = useState<'local' | 'kurohost'>('local');
  const [showHiddenDrawer, setShowHiddenDrawer] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyAppId, setBusyAppId] = useState<string | null>(null);
  const [expandedVersionsId, setExpandedVersionsId] = useState<string | null>(null);

  // Camera capture modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const fileUploadInputRef = useRef<HTMLInputElement | null>(null);

  // Voice recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (draftPrompt !== undefined && draftPrompt !== prompt && !isStreaming) {
      setPrompt(draftPrompt);
    }
  }, [draftPrompt]);

  useEffect(() => {
    if (externalAttachment) {
      setAttachments((prev) => [...prev, externalAttachment]);
      setInputNotice(`Screenshot attached: ${externalAttachment.name}`);
      onConsumeExternalAttachment?.();
    }
  }, [externalAttachment, onConsumeExternalAttachment]);

  const updatePrompt = (next: string) => {
    setPrompt(next);
    onDraftPromptChange?.(next);
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    setStageSource('local');
    if (activeStage) {
      setMobilePane('apps');
    }
  }, [activeStage?.projectId]);

  // Cleanup camera and microphone tracks on unmount
  useEffect(() => {
    return () => {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    };
  }, []);

  // --- Camera Capture Handlers ---
  const stopCameraStream = () => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
  };

  const openCameraModal = async () => {
    setCameraError(null);
    setInputNotice(null);
    setCameraOpen(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live webcam is unavailable here — use "Take / Pick Photo" below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError('Camera permission denied or unavailable. You can still capture/pick a photo below.');
    }
  };

  const closeCameraModal = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraError(null);
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError('Camera stream is not ready yet.');
      return;
    }
    const canvas = document.createElement('canvas');
    const maxW = 1280;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64Data = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const approxBytes = Math.round((base64Data.length * 3) / 4);
    const item: ChatInputAttachment = {
      id: `cam-${Date.now()}`,
      kind: 'image',
      name: `camera-${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: approxBytes,
      base64Data,
      previewUrl: dataUrl,
    };
    setAttachments((prev) => [...prev, item].slice(-5));
    closeCameraModal();
  };

  // --- Multi-Format Upload Handler ---
  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setInputNotice(null);
    const nextItems: ChatInputAttachment[] = [];

    for (const file of Array.from(fileList).slice(0, 5)) {
      if (file.size > 15 * 1024 * 1024) {
        setInputNotice(`Skipped "${file.name}" (max 15 MB per file).`);
        continue;
      }
      const lower = file.name.toLowerCase();
      const dotIdx = lower.lastIndexOf('.');
      const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
      const mime = file.type || 'application/octet-stream';

      try {
        if (mime.startsWith('image/')) {
          const base64Data = await readBlobAsBase64(file);
          nextItems.push({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'image',
            name: file.name,
            mimeType: mime,
            sizeBytes: file.size,
            base64Data,
            previewUrl: `data:${mime};base64,${base64Data}`,
          });
        } else if (mime.startsWith('audio/')) {
          const base64Data = await readBlobAsBase64(file);
          nextItems.push({
            id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'audio',
            name: file.name,
            mimeType: mime,
            sizeBytes: file.size,
            base64Data,
          });
        } else if (mime === 'application/pdf' || ext === '.pdf') {
          const base64Data = await readBlobAsBase64(file);
          nextItems.push({
            id: `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'document',
            name: file.name,
            mimeType: 'application/pdf',
            sizeBytes: file.size,
            base64Data,
          });
        } else if (
          mime.startsWith('text/') ||
          mime === 'application/json' ||
          mime === 'application/xml' ||
          TEXT_EXTENSIONS.has(ext)
        ) {
          const textContent = (await readFileAsText(file)).slice(0, 80_000);
          nextItems.push({
            id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'text',
            name: file.name,
            mimeType: mime || 'text/plain',
            sizeBytes: file.size,
            textContent,
          });
        } else {
          const base64Data = await readBlobAsBase64(file);
          nextItems.push({
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'document',
            name: file.name,
            mimeType: mime,
            sizeBytes: file.size,
            base64Data,
          });
        }
      } catch {
        setInputNotice(`Could not read "${file.name}".`);
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems].slice(-5));
    }
  };

  // --- Voice Audio Input Handler (Real MediaRecorder audio clip sent to Bob) ---
  const handleToggleVoiceRecord = async () => {
    setInputNotice(null);
    if (isRecordingVoice) {
      mediaRecorderRef.current?.stop();
      setIsRecordingVoice(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setInputNotice('Microphone recording is not supported in this browser. You can upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = async () => {
        const cleanMime = mimeType.split(';')[0];
        const blob = new Blob(audioChunksRef.current, { type: cleanMime });
        stream.getTracks().forEach((t) => t.stop());
        voiceStreamRef.current = null;
        if (blob.size > 0) {
          const base64Data = await readBlobAsBase64(blob);
          const ext = cleanMime.includes('mp4') ? 'm4a' : 'webm';
          const item: ChatInputAttachment = {
            id: `voice-${Date.now()}`,
            kind: 'audio',
            name: `voice-to-bob-${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.${ext}`,
            mimeType: cleanMime,
            sizeBytes: blob.size,
            base64Data,
          };
          setAttachments((prev) => [...prev, item].slice(-5));
          setInputNotice('Voice clip ready — press Send so Bob listens and responds.');
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordingSeconds(0);
      setIsRecordingVoice(true);
      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setInputNotice('Microphone permission was denied. Allow mic access to record voice input for Bob.');
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  // Visible child apps
  const visibleChildSkills = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden && !p.skill.userHidden),
    [projects]
  );

  const userHiddenSkills = useMemo(
    () => projects.filter((p) => !p.skill.isSystemHidden && Boolean(p.skill.userHidden)),
    [projects]
  );

  const builtApps = useMemo(
    () => visibleChildSkills.filter((p) => p.skill.buildStatus === 'built'),
    [visibleChildSkills]
  );

  const ongoingApps = useMemo(
    () => visibleChildSkills.filter((p) => p.skill.buildStatus === 'in_progress'),
    [visibleChildSkills]
  );

  const handleToggleHide = async (projectId: string, hidden: boolean) => {
    setBusyAppId(projectId);
    try {
      await onToggleHideProject(projectId, hidden);
    } finally {
      setBusyAppId(null);
    }
  };

  const handleConfirmDelete = async (projectId: string) => {
    setBusyAppId(projectId);
    try {
      await onDeleteProject(projectId);
      setConfirmDeleteId(null);
    } finally {
      setBusyAppId(null);
    }
  };

  const activeChildProject = useMemo(
    () => (activeChildChatId ? projects.find((p) => p.id === activeChildChatId) || null : null),
    [activeChildChatId, projects]
  );

  const stageProject = useMemo(
    () => (activeStage ? projects.find((p) => p.id === activeStage.projectId) || null : null),
    [activeStage, projects]
  );

  const webSearchRemembered = useMemo(
    () => permissions.some((p) => p.key === 'web_search' && p.granted),
    [permissions]
  );

  const handleLaunchBuiltSkill = async (project: ProjectSummary) => {
    if (project.skill.buildStatus !== 'built') return;
    setMobilePane('apps');
    try {
      const res = await fetch(`/api/projects/${project.id}/skill/launch`, { method: 'POST' });
      const data = (await res.json()) as {
        project?: ProjectSummary;
        launch?: SkillLaunchAction;
      };
      if (res.ok && data.project) {
        onProjectUpdated(data.project);
      }
      onSetActiveStage({
        projectId: project.id,
        projectName: project.name,
        route: data.launch?.route || `/preview/${project.id}/`,
      });
      setStageRevision((r) => r + 1);
    } catch {
      onSetActiveStage({
        projectId: project.id,
        projectName: project.name,
        route: `/preview/${project.id}/`,
      });
    }
  };

  const handleSendGenie = async (customPrompt?: string, modelOverride?: ModelSelectionMode) => {
    const textToSend = (customPrompt ?? prompt).trim();
    const attachedToSend = customPrompt ? [] : attachments;
    if ((!textToSend && attachedToSend.length === 0) || isStreaming) return;

    const effectiveModel = modelOverride ?? modelChoice;
    if (!customPrompt) {
      updatePrompt('');
      setAttachments([]);
      setInputNotice(null);
    }

    const userMsg: AssistantMessage = {
      id: `genie-u-${Date.now()}`,
      role: 'user',
      content: textToSend || `[Sent ${attachedToSend.length} attachment(s) to Bob]`,
      attachments: attachedToSend.length > 0 ? attachedToSend : undefined,
      childProjectId: activeChildChatId || undefined,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `genie-a-${Date.now()}`;
    const initialAssistant: AssistantMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      model: effectiveModel === 'auto' ? 'gemini-4-hydrogen' : effectiveModel,
      requestedModel: effectiveModel,
      childProjectId: activeChildChatId || undefined,
      steps: [],
      thoughts: [],
      groundingLinks: [],
      createdAt: new Date().toISOString(),
    };

    onAppendMessage(userMsg);
    onAppendMessage(initialAssistant);
    setIsStreaming(true);

    const historyPayload = messages
      .filter((m) => m.content.trim().length > 0 && !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const response = await fetch('/api/genie/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: textToSend,
          attachments: attachedToSend.map((a) => ({
            id: a.id,
            kind: a.kind,
            name: a.name,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            base64Data: a.base64Data,
            textContent: a.textContent,
          })),
          history: historyPayload,
          model: effectiveModel,
          genieMode,
          thinkingDepth: 'HIGH',
          enableWebSearch: webSearchRemembered,
          childProjectId: activeChildChatId || undefined,
          userEmail: currentUser.email,
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let shouldReloadList = false;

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
            if (line.startsWith('event: ')) eventType = line.slice(7).trim();
            else if (line.startsWith('data: ')) dataLine += line.slice(6);
          }
          if (!dataLine) continue;

          const parsed = JSON.parse(dataLine) as unknown;

          if (eventType === 'child_bound') {
            const bound = parsed as { project?: ProjectSummary; created?: boolean };
            if (bound.project) {
              onBindChildChat(bound.project, Boolean(bound.created));
              onUpdateMessage(assistantId, (prev) => ({
                ...prev,
                childProjectId: bound.project!.id,
              }));
            }
          } else if (eventType === 'permission_request') {
            const reqPrompt = parsed as PermissionRequestPrompt;
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              permissionRequest: reqPrompt,
            }));
          } else if (eventType === 'yes_no_prompt') {
            const yn = parsed as YesNoMasterPrompt;
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              yesNoPrompt: yn,
            }));
          } else if (eventType === 'thought') {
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
          } else if (eventType === 'skill_launch') {
            const action = parsed as SkillLaunchAction;
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              launchedSkill: action,
            }));
            onSetActiveStage(action);
            setStageRevision((r) => r + 1);
          } else if (eventType === 'projects_changed') {
            const payload = parsed as { project?: ProjectSummary; created?: boolean };
            if (payload.created) {
              shouldReloadList = true;
            } else if (payload.project) {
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
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              groundingLinks: parsed as GroundingLink[],
            }));
          } else if (eventType === 'error') {
            const errObj = parsed as { message?: string };
            onUpdateMessage(assistantId, (prev) => ({
              ...prev,
              error: errObj.message || 'Bob could not complete that turn.',
            }));
          }
        }
      }

      if (shouldReloadList) {
        await onProjectsReload();
      }
    } catch (err) {
      onUpdateMessage(assistantId, (prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Unable to reach Bob the Genie.',
      }));
    } finally {
      setIsStreaming(false);
    }
  };

  const handleResolvePermission = async (
    msgId: string,
    permReq: PermissionRequestPrompt,
    decision: 'allowed' | 'denied'
  ) => {
    onUpdateMessage(msgId, (prev) => ({
      ...prev,
      permissionRequest: prev.permissionRequest
        ? { ...prev.permissionRequest, status: decision }
        : undefined,
    }));

    if (decision === 'allowed') {
      await onGrantPermission(permReq.permissionKey, permReq.reason);
      void handleSendGenie(
        `Yes Bob — I allow and remember "${permReq.label}". Please proceed.`
      );
    } else {
      void handleSendGenie(`No Bob — do not use "${permReq.label}" right now.`);
    }
  };

  const handleResolveYesNo = (
    msgId: string,
    yn: YesNoMasterPrompt,
    decision: 'yes' | 'no'
  ) => {
    onUpdateMessage(msgId, (prev) => ({
      ...prev,
      yesNoPrompt: prev.yesNoPrompt ? { ...prev.yesNoPrompt, status: decision } : undefined,
    }));

    const replyText =
      decision === 'yes'
        ? `${yn.yesLabel || 'Yes'} Bob — go ahead.`
        : `${yn.noLabel || 'No'} Bob — skip that.`;
    void handleSendGenie(replyText);
  };

  const stageIframeSrc = useMemo(() => {
    if (!activeStage) return '';
    if (stageSource === 'kurohost' && stageProject?.kurohost.domain) {
      const dom = stageProject.kurohost.domain.trim();
      return dom.startsWith('http') ? dom : `https://${dom}`;
    }
    const sep = activeStage.route.includes('?') ? '&' : '?';
    const adminParam = currentUser.isAdmin
      ? `&wislee_admin=${encodeURIComponent(currentUser.email)}`
      : '';
    return `${activeStage.route}${sep}rev=${stageRevision}${adminParam}`;
  }, [activeStage, stageProject, stageSource, stageRevision, currentUser]);

  const quickPrompts = genieMode === 'chat' ? QUICK_CHAT_PROMPTS : QUICK_BUILD_WISHES;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[460px_1fr] lg:divide-x divide-slate-200 dark:divide-slate-800">
      {/* Mobile Pane Switcher */}
      <div className="lg:hidden px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('chat')}
          className={`flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            mobilePane === 'chat'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Talk to Bob</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('apps')}
          className={`flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            mobilePane === 'apps'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Child Apps ({visibleChildSkills.length})</span>
        </button>
      </div>

      {/* Left Column: Bob the Genie Chat with Live Chat / App Building Switch & Multimodal Camera / Upload / Voice Composer */}
      <section
        className={`${
          mobilePane === 'chat' ? 'flex' : 'hidden lg:flex'
        } flex-1 lg:flex-initial flex-col min-h-0 bg-white dark:bg-[#0F172A]`}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Bob the Genie
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activeChildProject && !activeChildProject.skill.isSystemHidden
                  ? `Active child: ${activeChildProject.name}`
                  : 'Address me as Bob · Camera, Upload, & Voice ready'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onSelectChildChat(null)}
              title="Start a new chat with Bob"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-blue-500 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
          </div>

          {/* Prominent Mode Switch: Live Chat Mode vs App Building Mode */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onChangeGenieMode('chat')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                genieMode === 'chat'
                  ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Live Chat Mode</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeGenieMode('build')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                genieMode === 'build'
                  ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Hammer className="w-3.5 h-3.5" />
              <span>App Building Mode</span>
            </button>
          </div>
        </div>

        {/* Conversation Stream */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-3">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2">
                <div className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-medium">
                  <Sparkles className="w-4 h-4" />
                  <span>Bob the Genie · {genieMode === 'chat' ? 'Live Chat' : 'App Builder'}</span>
                </div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
                  Hi, I&apos;m Bob. How can I help today?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {genieMode === 'chat'
                    ? 'Ask Bob anything using text, camera visuals, uploaded documents/PDFs/code, or voice audio — without modifying workspace files.'
                    : 'Tell Bob what to build using text, camera snapshots, uploaded specs/files, or voice audio. Bob builds child apps, gives each a name & avatar, and reuses learned skills.'}
                </p>
              </div>
              <div className="space-y-1.5">
                {quickPrompts.map((wish) => (
                  <button
                    key={wish}
                    type="button"
                    onClick={() => void handleSendGenie(wish)}
                    className="w-full text-left px-3.5 py-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {wish}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="space-y-2">
                {msg.role === 'user' ? (
                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-sm text-slate-900 dark:text-slate-100 space-y-2">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                          >
                            {att.kind === 'image' && att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="w-6 h-6 rounded object-cover"
                              />
                            ) : att.kind === 'audio' ? (
                              <Volume2 className="w-3.5 h-3.5 text-blue-500" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-slate-500" />
                            )}
                            <span className="max-w-[140px] truncate font-mono">{att.name}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div>{msg.content}</div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate font-medium text-slate-700 dark:text-slate-300">
                        Bob{msg.model ? ` · ${msg.model}` : ''}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {msg.yesNoPrompt && (
                      <div className="p-3.5 rounded-xl border border-blue-300 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/30 space-y-2.5 text-xs">
                        <p className="font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                          {msg.yesNoPrompt.question}
                        </p>
                        {msg.yesNoPrompt.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleResolveYesNo(msg.id, msg.yesNoPrompt!, 'yes')}
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{msg.yesNoPrompt.yesLabel || 'Yes'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveYesNo(msg.id, msg.yesNoPrompt!, 'no')}
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{msg.yesNoPrompt.noLabel || 'No'}</span>
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            Master chose: {msg.yesNoPrompt.status === 'yes' ? 'Yes' : 'No'}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.permissionRequest && (
                      <div className="p-3.5 rounded-xl border border-blue-300 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/30 space-y-2.5 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                          <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Allow {msg.permissionRequest.label}?</span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                          {msg.permissionRequest.reason}
                        </p>
                        {msg.permissionRequest.status === 'pending' ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleResolvePermission(
                                  msg.id,
                                  msg.permissionRequest!,
                                  'allowed'
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Yes, Remember</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleResolvePermission(
                                  msg.id,
                                  msg.permissionRequest!,
                                  'denied'
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>No</span>
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            {msg.permissionRequest.status === 'allowed'
                              ? 'Yes — Allowed & Remembered'
                              : 'No — Declined'}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.thoughts && msg.thoughts.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedThoughts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                          }
                          className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50"
                        >
                          <span>Bob thinking · {msg.thoughts.length} steps</span>
                          {expandedThoughts[msg.id] ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {expandedThoughts[msg.id] && (
                          <div className="p-3 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-mono leading-relaxed border-t border-slate-200 dark:border-slate-800 max-h-40 overflow-y-auto">
                            {msg.thoughts.join('\n\n')}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.steps && msg.steps.length > 0 && (
                      <div className="space-y-1">
                        {msg.steps.map((step) => (
                          <div
                            key={step.id}
                            className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                                {step.result || step.name}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-mono ${
                                step.status === 'error'
                                  ? 'text-red-500'
                                  : step.status === 'completed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-blue-500'
                              }`}
                            >
                              {step.status === 'running' ? '...' : 'OK'}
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
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Sources</div>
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
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await onChangeModelChoice(msg.limitPrompt!.suggestedModel);
                              if (msg.limitPrompt?.retryPrompt) {
                                void handleSendGenie(
                                  msg.limitPrompt.retryPrompt,
                                  msg.limitPrompt.suggestedModel
                                );
                              }
                            }}
                            className="px-3 py-1 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            Yes, Switch Model
                          </button>
                          <button
                            type="button"
                            onClick={() => void onChangeModelChoice('auto')}
                            className="px-3 py-1 text-xs font-medium rounded-md border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                          >
                            Use Auto Mode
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

        {/* Hidden Multi-Format Upload & Mobile Camera Fallback Inputs */}
        <input
          ref={fileUploadInputRef}
          type="file"
          multiple
          accept="image/*,audio/*,.pdf,.txt,.md,.json,.csv,.js,.ts,.tsx,.jsx,.html,.css,.py,.xml,.yaml,.yml,.log,.sql"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={cameraFallbackInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
            closeCameraModal();
          }}
          className="hidden"
        />

        {/* Multimodal Prompt Composer: Text + Camera + Upload + Voice right next to Send */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendGenie();
          }}
          className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2"
        >
          {/* Attachment Preview Strip */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200"
                >
                  {att.kind === 'image' && att.previewUrl ? (
                    <img src={att.previewUrl} alt={att.name} className="w-6 h-6 rounded object-cover" />
                  ) : att.kind === 'audio' ? (
                    <Volume2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span className="max-w-[120px] truncate font-mono">{att.name}</span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {formatBytes(att.sizeBytes)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remove ${att.name}`}
                    className="p-0.5 text-slate-400 hover:text-rose-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {inputNotice && (
            <div className="text-[11px] text-blue-700 dark:text-blue-300 px-1">
              {inputNotice}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => updatePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendGenie();
                }
              }}
              placeholder={
                genieMode === 'chat'
                  ? 'Ask Bob anything, or capture camera / upload docs / record voice...'
                  : 'Tell Bob what to build, or attach camera / docs / voice input...'
              }
              className="w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isRecordingVoice
                  ? `Recording audio for Bob · ${String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:${String(recordingSeconds % 60).padStart(2, '0')}`
                  : genieMode === 'chat'
                    ? 'Live Chat with Bob'
                    : 'Building with Bob'}
              </span>

              {/* Multimodal Controls right next to Send: Camera, Upload, Voice, Send */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void openCameraModal()}
                  disabled={isStreaming}
                  title="Camera — capture visual input for Bob"
                  aria-label="Capture visual input with camera"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="hidden sm:inline">Camera</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileUploadInputRef.current?.click()}
                  disabled={isStreaming}
                  title="Upload documents, PDFs, text, CSV, JSON, code, or images"
                  aria-label="Upload file or document input"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors disabled:opacity-50"
                >
                  <Paperclip className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">Upload</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleVoiceRecord()}
                  disabled={isStreaming}
                  title={isRecordingVoice ? 'Stop voice recording' : 'Voice — record audio input for Bob'}
                  aria-label={isRecordingVoice ? 'Stop voice recording' : 'Record voice input'}
                  className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
                    isRecordingVoice
                      ? 'border-rose-500 bg-rose-600 text-white animate-pulse'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {isRecordingVoice ? (
                    <MicOff className="w-3.5 h-3.5" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                  )}
                  <span className="hidden sm:inline">{isRecordingVoice ? 'Stop' : 'Voice'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isStreaming || (!prompt.trim() && attachments.length === 0)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isStreaming ? 'Bob Working...' : 'Send'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      {/* Right Column: Child Apps with Name & Avatar + Quick Kidney / Identity / URL Link Controls */}
      <section
        className={`${
          mobilePane === 'apps' ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-h-0 bg-slate-50 dark:bg-[#0B1120]`}
      >
        {activeStage && stageProject ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSetActiveStage(null)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>All Apps</span>
                </button>
                <AppAvatarBadge
                  name={stageProject.name}
                  id={stageProject.id}
                  avatar={stageProject.skill.avatar}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {stageProject.name}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {stageProject.skill.category} Skill
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onTestProjectInKidney && (
                  <button
                    type="button"
                    onClick={() => onTestProjectInKidney(stageProject.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-300 text-xs font-medium hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Open in Tester</span>
                  </button>
                )}
                {stageProject.kurohost.domain && (
                  <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setStageSource('local')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        stageSource === 'local'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Local
                    </button>
                    <button
                      type="button"
                      onClick={() => setStageSource('kurohost')}
                      className={`px-2.5 py-1 rounded font-medium ${
                        stageSource === 'kurohost'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Live VPS
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  title="Reload child app"
                  onClick={() => setStageRevision((r) => r + 1)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <a
                  href={stageIframeSrc}
                  target="_blank"
                  rel="noreferrer"
                  title="Open in new tab"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="flex-1 min-h-0 p-3 sm:p-4">
              <div className="w-full h-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white overflow-hidden">
                <iframe
                  key={`${stageProject.id}-${stageSource}-${stageRevision}`}
                  title={`${stageProject.name} Child App`}
                  src={stageIframeSrc}
                  allow="camera; microphone; geolocation; display-capture; clipboard-read; clipboard-write; fullscreen"
                  className="w-full h-full border-0 bg-white"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
            {/* Top Utility Row: Link App URL + Hidden Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Bob the Genie Child Apps ({visibleChildSkills.length})
              </div>
              <div className="flex items-center gap-2">
                {onOpenLinkApps && (
                  <button
                    type="button"
                    onClick={onOpenLinkApps}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-medium text-blue-600 dark:text-blue-400 hover:border-blue-500 transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Link App URL</span>
                  </button>
                )}
                {userHiddenSkills.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHiddenDrawer((s) => !s)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-blue-500/60"
                  >
                    {showHiddenDrawer ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>
                      {showHiddenDrawer
                        ? `Hide Hidden (${userHiddenSkills.length})`
                        : `Hidden (${userHiddenSkills.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {showHiddenDrawer && userHiddenSkills.length > 0 && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0F172A]/80 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Hidden Child Apps ({userHiddenSkills.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {userHiddenSkills.map((project) => (
                    <div
                      key={project.id}
                      className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <AppAvatarBadge
                          name={project.name}
                          id={project.id}
                          avatar={project.skill.avatar}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {project.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {project.versionInfo?.progressPercent ?? 100}% · {project.versionInfo?.latestVersion || 'v1.0'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyAppId === project.id}
                        onClick={() => void handleToggleHide(project.id, false)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium shrink-0"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Show</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {visibleChildSkills.length === 0 ? (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3">
                <div className="w-16 h-16 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-400">
                  <Sparkles className="w-7 h-7" />
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Your Child Apps Appear Here
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Ask Bob on the left to build any app — or link an existing app URL. Every app receives its own name, avatar, version history, and subbranch.
                </p>
              </div>
            ) : (
              <>
                {builtApps.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Developed ({builtApps.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {builtApps.map((project) => {
                        const isActiveChat = activeChildChatId === project.id;
                        const progressPct = project.versionInfo?.progressPercent ?? 100;
                        const versionCount = project.versionInfo?.versionCount ?? 1;
                        const latestVersion = project.versionInfo?.latestVersion || 'v1.0';
                        const versionsList = project.versionInfo?.availableVersions || [];
                        const isConfirmingDelete = confirmDeleteId === project.id;
                        const isExpandedVersions = expandedVersionsId === project.id;

                        return (
                          <div
                            key={project.id}
                            className={`p-4 rounded-2xl border transition-colors flex flex-col justify-between gap-3 bg-white dark:bg-[#0F172A] ${
                              isActiveChat
                                ? 'border-blue-500 shadow-sm'
                                : 'border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-mono uppercase tracking-wide text-emerald-600 dark:text-emerald-400 font-semibold">
                                Ready
                              </span>
                              <div className="flex items-center gap-0.5">
                                {onEditProjectIdentity && (
                                  <button
                                    type="button"
                                    title={`Edit name & avatar for ${project.name}`}
                                    onClick={() => onEditProjectIdentity(project)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {onTestProjectInKidney && (
                                  <button
                                    type="button"
                                    title={`Test ${project.name} in Tester`}
                                    onClick={() => onTestProjectInKidney(project.id)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Activity className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title={`Chat with Bob about ${project.name}`}
                                  onClick={() => {
                                    void onSelectChildChat(project.id);
                                    setMobilePane('chat');
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAppId === project.id}
                                  title={`Hide ${project.name}`}
                                  onClick={() => void handleToggleHide(project.id, true)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <EyeOff className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAppId === project.id}
                                  title={`Delete ${project.name}`}
                                  onClick={() =>
                                    setConfirmDeleteId(isConfirmingDelete ? null : project.id)
                                  }
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isConfirmingDelete && (
                              <div className="p-2 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-red-700 dark:text-red-300 font-medium">
                                  Delete app?
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busyAppId === project.id}
                                    onClick={() => void handleConfirmDelete(project.id)}
                                    className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleLaunchBuiltSkill(project)}
                              title={`Launch ${project.name}`}
                              className="flex flex-col items-center gap-2.5 w-full py-1 cursor-pointer focus:outline-none text-center"
                            >
                              <AppAvatarBadge
                                name={project.name}
                                id={project.id}
                                avatar={project.skill.avatar}
                                size="lg"
                              />
                              <div className="w-full space-y-0.5">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {project.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {project.skill.category}
                                </div>
                              </div>
                            </button>

                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-left">
                              <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                  {progressPct}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedVersionsId(isExpandedVersions ? null : project.id)
                                  }
                                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-blue-600"
                                >
                                  <GitCommitHorizontal className="w-3 h-3 shrink-0" />
                                  <span>
                                    {latestVersion} · {versionCount}v
                                  </span>
                                </button>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-500 transition-all"
                                  style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                                />
                              </div>
                              {isExpandedVersions && versionsList.length > 0 && (
                                <div className="pt-1.5 space-y-1 max-h-24 overflow-y-auto text-[10px] font-mono">
                                  {versionsList.map((v) => (
                                    <div
                                      key={`${project.id}-${v.shortSha}-${v.label}`}
                                      className="flex items-center justify-between gap-2 text-slate-500"
                                    >
                                      <span className="font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                                        {v.label}
                                      </span>
                                      <span className="truncate">{v.message}</span>
                                      <span className="shrink-0">{v.shortSha}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {ongoingApps.length > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Ongoing ({ongoingApps.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {ongoingApps.map((project) => {
                        const progressPct = project.versionInfo?.progressPercent ?? 30;
                        const versionCount = project.versionInfo?.versionCount ?? 1;
                        const latestVersion = project.versionInfo?.latestVersion || 'v1.0';
                        return (
                          <div
                            key={project.id}
                            className="p-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/40 flex flex-col justify-between gap-3"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-mono uppercase text-amber-600 dark:text-amber-400 font-semibold">
                                Ongoing
                              </span>
                              <div className="flex items-center gap-0.5">
                                {onEditProjectIdentity && (
                                  <button
                                    type="button"
                                    onClick={() => onEditProjectIdentity(project)}
                                    title={`Edit name & avatar for ${project.name}`}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleToggleHide(project.id, true)}
                                  title={`Hide ${project.name}`}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                                >
                                  <EyeOff className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                void onSelectChildChat(project.id);
                                setMobilePane('chat');
                              }}
                              className="flex flex-col items-center gap-2.5 w-full py-1 text-center"
                            >
                              <AppAvatarBadge
                                name={project.name}
                                id={project.id}
                                avatar={project.skill.avatar}
                                size="lg"
                                className="opacity-75 grayscale-[30%]"
                              />
                              <div className="w-full space-y-0.5">
                                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                                  {project.name}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  Tap to continue with Bob
                                </div>
                              </div>
                            </button>

                            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-1 text-[10px] font-mono tabular-nums">
                              <div className="flex justify-between">
                                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                  {progressPct}%
                                </span>
                                <span className="text-slate-500">
                                  {latestVersion} · {versionCount}v
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-amber-500"
                                  style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Live Webcam Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Camera className="w-4 h-4 text-blue-500" />
                <span>Capture Visual Input for Bob</span>
              </div>
              <button
                type="button"
                onClick={closeCameraModal}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="aspect-video rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center">
                {cameraError ? (
                  <p className="text-xs text-slate-300 px-6 text-center">{cameraError}</p>
                ) : (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => cameraFallbackInputRef.current?.click()}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Take / Pick Photo
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeCameraModal}
                    className="px-3 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  {!cameraError && (
                    <button
                      type="button"
                      onClick={captureCameraFrame}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Capture Frame</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
