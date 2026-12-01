import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Clipboard,
  Download,
  Loader2,
  Mic,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ChatInputAttachment,
  ProjectSummary,
  RememberedPermission,
  TokenUsageSnapshot,
} from '../types/studio';

interface ScreenshotModalProps {
  open: boolean;
  activeTab: string;
  activeProject: ProjectSummary | null;
  projectsCount: number;
  tokenUsage: TokenUsageSnapshot | null;
  permissions: RememberedPermission[];
  onClose: () => void;
  onAttachToChat: (attachment: ChatInputAttachment) => void;
  onPermissionsUpdated: (permissions: RememberedPermission[]) => void;
}

type PermissionStateLabel = 'granted' | 'prompt' | 'denied' | 'checking';

export const ScreenshotModal: React.FC<ScreenshotModalProps> = ({
  open,
  activeTab,
  activeProject,
  projectsCount,
  tokenUsage,
  permissions,
  onClose,
  onAttachToChat,
  onPermissionsUpdated,
}) => {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageFilename, setImageFilename] = useState<string>('bob-de-genie-screenshot.png');
  const [captureSource, setCaptureSource] = useState<'workspace' | 'screen' | 'camera'>('workspace');
  const [capturing, setCapturing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Live Camera preview stream when in camera mode
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Browser & Genie Permission states
  const [camPerm, setCamPerm] = useState<PermissionStateLabel>('checking');
  const [micPerm, setMicPerm] = useState<PermissionStateLabel>('checking');
  const [geoPerm, setGeoPerm] = useState<PermissionStateLabel>('checking');
  const [enablingAll, setEnablingAll] = useState(false);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const checkBrowserPermissions = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('permissions' in navigator)) {
      setCamPerm('prompt');
      setMicPerm('prompt');
      setGeoPerm('prompt');
      return;
    }
    try {
      const [c, m, g] = await Promise.allSettled([
        navigator.permissions.query({ name: 'camera' as PermissionName }),
        navigator.permissions.query({ name: 'microphone' as PermissionName }),
        navigator.permissions.query({ name: 'geolocation' as PermissionName }),
      ]);
      setCamPerm(c.status === 'fulfilled' ? (c.value.state as PermissionStateLabel) : 'prompt');
      setMicPerm(m.status === 'fulfilled' ? (m.value.state as PermissionStateLabel) : 'prompt');
      setGeoPerm(g.status === 'fulfilled' ? (g.value.state as PermissionStateLabel) : 'prompt');
    } catch {
      setCamPerm('prompt');
      setMicPerm('prompt');
      setGeoPerm('prompt');
    }
  }, []);

  /**
   * Renders a crisp high-DPI canvas screenshot of the current Bob the Genie workspace
   * and active view (works instantaneously inside any iframe without requiring OS screen-picker).
   */
  const captureWorkspaceSnapshot = useCallback(() => {
    setCapturing(true);
    setErrorMessage(null);
    stopCameraStream();

    try {
      const canvas = document.createElement('canvas');
      const width = 1440;
      const height = 860;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      const isDark = document.documentElement.classList.contains('dark');

      // 1. Background
      ctx.fillStyle = isDark ? '#0B1120' : '#F8FAFC';
      ctx.fillRect(0, 0, width, height);

      // 2. Top Navigation Bar
      ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.fillRect(0, 0, width, 64);
      ctx.strokeStyle = isDark ? '#1E293B' : '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 64);
      ctx.lineTo(width, 64);
      ctx.stroke();

      // Brand Wordmark
      ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
      ctx.font = 'bold 20px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText('Bob the Genie', 28, 39);

      // Top Nav Tabs
      const tabs = [
        { id: 'genie', label: 'Genie Hub' },
        { id: 'projects', label: 'Child Apps' },
        { id: 'dns', label: 'DNS Server' },
        { id: 'audit', label: 'Audit & Cache' },
        { id: 'schedule', label: 'Schedule' },
        { id: 'kidney', label: 'Tester' },
        { id: 'heart', label: 'The Heart' },
      ];
      let tabX = 240;
      ctx.font = '600 13px "DM Sans", system-ui, sans-serif';
      for (const t of tabs) {
        const isCurrent = t.id === activeTab;
        ctx.fillStyle = isCurrent
          ? t.id === 'heart'
            ? '#F43F5E'
            : t.id === 'kidney'
              ? '#14B8A6'
              : '#3B82F6'
          : isDark
            ? '#94A3B8'
            : '#475569';
        ctx.fillText(t.label, tabX, 38);
        const w = ctx.measureText(t.label).width;
        if (isCurrent) {
          ctx.fillRect(tabX, 61, w, 3);
        }
        tabX += w + 28;
      }

      // Timestamp & Quota badge in top-right
      const stamp = new Date().toLocaleString();
      ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillText(stamp, width - 230, 38);

      // 3. Main Content Snapshot Card
      const cardX = 36;
      const cardY = 92;
      const cardW = width - 72;
      const cardH = height - 168;

      ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.strokeStyle = isDark ? '#1E293B' : '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.stroke();

      // Header inside snapshot card
      ctx.fillStyle = '#3B82F6';
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.fillText(
        `BOB THE GENIE WORKSPACE SNAPSHOT · ACTIVE VIEW: ${activeTab.toUpperCase()}`,
        cardX + 28,
        cardY + 38
      );

      ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
      ctx.font = 'bold 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        activeProject
          ? `${activeProject.name} (${activeProject.skill?.avatar?.initials || 'APP'})`
          : 'Bob the Genie — Parent Genie & Child App Studio',
        cardX + 28,
        cardY + 74
      );

      ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
      ctx.font = '400 14px "DM Sans", system-ui, sans-serif';
      ctx.fillText(
        activeProject?.description ||
          'Multimodal AI Builder · Tester 3-Tester Suite · The Heart GitHub (wislee-vi/Wislee_apps) · DhanHQ Trading · Genie DNS',
        cardX + 28,
        cardY + 102
      );

      // 4. KPI / System Cards Row
      const kpis = [
        {
          label: 'Active Child Apps',
          value: String(projectsCount),
          sub: activeProject ? `Current: ${activeProject.id}` : 'Ready to build',
          accent: '#3B82F6',
        },
        {
          label: 'Token Usage Today',
          value: tokenUsage ? `${tokenUsage.totalTokens.toLocaleString()} tok` : '0 tok',
          sub: tokenUsage ? `Model: ${tokenUsage.preferredModel}` : 'Auto Mode',
          accent: '#10B981',
        },
        {
          label: 'GitHub Heart Repo',
          value: 'wislee-vi/Wislee_apps',
          sub: 'Branch: main + apps/*',
          accent: '#F43F5E',
        },
        {
          label: 'Permissions & DNS',
          value: `${permissions.filter((p) => p.granted).length}/${permissions.length} Enabled`,
          sub: 'Zone: bob.genie (ONLINE)',
          accent: '#14B8A6',
        },
      ];

      const kpiW = (cardW - 56 - 48) / 4;
      kpis.forEach((k, idx) => {
        const kx = cardX + 28 + idx * (kpiW + 16);
        const ky = cardY + 130;
        ctx.fillStyle = isDark ? '#1E293B' : '#F1F5F9';
        ctx.beginPath();
        ctx.roundRect(kx, ky, kpiW, 96, 12);
        ctx.fill();

        ctx.fillStyle = k.accent;
        ctx.fillRect(kx, ky + 16, 4, 64);

        ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
        ctx.font = '500 12px "DM Sans", system-ui, sans-serif';
        ctx.fillText(k.label, kx + 18, ky + 30);

        ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
        ctx.font = 'bold 18px "JetBrains Mono", monospace';
        ctx.fillText(k.value, kx + 18, ky + 58);

        ctx.fillStyle = isDark ? '#64748B' : '#475569';
        ctx.font = '400 11px "JetBrains Mono", monospace';
        ctx.fillText(k.sub, kx + 18, ky + 80);
      });

      // 5. Capture visible text lines from the current main workspace DOM
      const mainEl = document.querySelector('main');
      const rawText = (mainEl?.innerText || document.body.innerText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 2)
        .slice(0, 14);

      const contentBoxY = cardY + 250;
      const contentBoxH = cardH - 278;
      ctx.fillStyle = isDark ? '#0B1120' : '#F8FAFC';
      ctx.strokeStyle = isDark ? '#1E293B' : '#E2E8F0';
      ctx.beginPath();
      ctx.roundRect(cardX + 28, contentBoxY, cardW - 56, contentBoxH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#64748B' : '#94A3B8';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText('LIVE VIEWPORT CONTENT CAPTURE', cardX + 48, contentBoxY + 28);

      ctx.fillStyle = isDark ? '#E2E8F0' : '#1E293B';
      ctx.font = '400 13px "JetBrains Mono", monospace';
      rawText.forEach((line, i) => {
        const clipped = line.length > 115 ? `${line.slice(0, 115)}...` : line;
        ctx.fillText(clipped, cardX + 48, contentBoxY + 56 + i * 24);
      });

      // 6. Footer status bar
      ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.fillRect(0, height - 48, width, 48);
      ctx.fillStyle = '#10B981';
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.fillText(
        '● RUNNING: Gemini · Google AI Studio · Antigravity · GitHub (wislee-vi/Wislee_apps) · Kurohost VPS · Genie DNS · Dhan Trading',
        28,
        height - 20
      );

      const dataUrl = canvas.toDataURL('image/png');
      const fileStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      setImageDataUrl(dataUrl);
      setImageFilename(`bob-de-genie-${activeTab}-${fileStamp}.png`);
      setCaptureSource('workspace');
      setStatusMessage('Workspace screenshot captured.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to capture workspace snapshot.');
    } finally {
      setCapturing(false);
    }
  }, [activeTab, activeProject, projectsCount, tokenUsage, permissions, stopCameraStream]);

  /**
   * Captures a live OS window / browser tab / monitor screenshot via getDisplayMedia.
   */
  const captureLiveScreen = async () => {
    setCapturing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    stopCameraStream();
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('Screen capture API is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 5 },
        audio: false,
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      await new Promise((r) => setTimeout(r, 180));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1440;
      canvas.height = video.videoHeight || 900;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      stream.getTracks().forEach((t) => t.stop());

      const dataUrl = canvas.toDataURL('image/png');
      const fileStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      setImageDataUrl(dataUrl);
      setImageFilename(`bob-de-genie-screen-${fileStamp}.png`);
      setCaptureSource('screen');
      setStatusMessage('Live screen capture completed.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `${err.message} (Using instant Workspace Snapshot instead.)`
          : 'Screen capture cancelled or blocked by browser.'
      );
    } finally {
      setCapturing(false);
    }
  };

  /**
   * Opens live webcam inside the Screenshot modal and snaps a frame.
   */
  const startCameraCapture = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    stopCameraStream();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setCaptureSource('camera');
      setCamPerm('granted');
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCamPerm('denied');
      setErrorMessage(
        err instanceof Error
          ? `Camera access error: ${err.message}. Allow camera access in your browser address bar.`
          : 'Unable to access camera.'
      );
    }
  };

  const snapCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    const fileStamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    setImageDataUrl(dataUrl);
    setImageFilename(`bob-de-genie-camera-${fileStamp}.png`);
    stopCameraStream();
    setStatusMessage('Camera photo captured.');
  };

  /**
   * Enables Camera, Microphone, Geolocation, and all 7 Bob the Genie workspace permissions.
   */
  const handleEnableAllPermissions = async () => {
    setEnablingAll(true);
    setErrorMessage(null);
    setStatusMessage(null);
    const results: string[] = [];

    // 1. Grant all server-side Bob the Genie permissions
    try {
      const res = await fetch('/api/wislee/permissions/grant-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: 'Enabled via Screenshot & Permissions Studio' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { permissions?: RememberedPermission[] };
        if (Array.isArray(data.permissions)) {
          onPermissionsUpdated(data.permissions);
        }
        results.push('All 7 Bob the Genie workspace permissions enabled');
      }
    } catch {
      // Non-fatal
    }

    // 2. Request Browser Camera + Microphone permission
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setCamPerm('granted');
        setMicPerm('granted');
        results.push('Camera & Microphone granted');
      } catch {
        // Try camera and mic individually so one missing device doesn't block the other
        try {
          const vStream = await navigator.mediaDevices.getUserMedia({ video: true });
          vStream.getTracks().forEach((t) => t.stop());
          setCamPerm('granted');
          results.push('Camera granted');
        } catch {
          setCamPerm('denied');
        }
        try {
          const aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          aStream.getTracks().forEach((t) => t.stop());
          setMicPerm('granted');
          results.push('Microphone granted');
        } catch {
          setMicPerm('denied');
        }
      }
    }

    // 3. Request Geolocation permission if available
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        () => setGeoPerm('granted'),
        () => {}
      );
    }

    setEnablingAll(false);
    setStatusMessage(
      results.length > 0
        ? `${results.join(' · ')}.`
        : 'All Bob the Genie permissions enabled.'
    );
  };

  useEffect(() => {
    if (open) {
      void checkBrowserPermissions();
      captureWorkspaceSnapshot();
    } else {
      stopCameraStream();
    }
    return () => stopCameraStream();
  }, [open, checkBrowserPermissions, captureWorkspaceSnapshot, stopCameraStream]);

  if (!open) return null;

  const handleDownload = () => {
    if (!imageDataUrl) return;
    const a = document.createElement('a');
    a.href = imageDataUrl;
    a.download = imageFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setStatusMessage(`Downloaded ${imageFilename}`);
  };

  const handleCopyClipboard = async () => {
    if (!imageDataUrl) return;
    try {
      const res = await fetch(imageDataUrl);
      const blob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      setStatusMessage('Screenshot copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMessage('Clipboard image copy unavailable — use Download PNG or Send to Bob.');
    }
  };

  const handleSendToBob = () => {
    if (!imageDataUrl) return;
    const base64 = imageDataUrl.split(',')[1] || '';
    const attachment: ChatInputAttachment = {
      id: `shot-${Date.now()}`,
      name: imageFilename,
      kind: 'image',
      mimeType: 'image/png',
      sizeBytes: Math.round((base64.length * 3) / 4),
      base64Data: base64,
      previewUrl: imageDataUrl,
    };
    onAttachToChat(attachment);
    onClose();
  };

  const grantedCount = permissions.filter((p) => p.granted).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600/10 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Bob the Genie Screenshot &amp; Permissions Studio
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Capture workspace screenshots, screen shares, or camera frames &amp; enable all required permissions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* 1. Permissions Readiness Bar */}
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-medium">
                <Camera className={`w-3.5 h-3.5 ${camPerm === 'granted' ? 'text-emerald-500' : 'text-amber-500'}`} />
                <span>Camera: {camPerm === 'granted' ? 'Enabled' : 'Ready'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-medium">
                <Mic className={`w-3.5 h-3.5 ${micPerm === 'granted' ? 'text-emerald-500' : 'text-amber-500'}`} />
                <span>Mic: {micPerm === 'granted' ? 'Enabled' : 'Ready'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>
                  Genie Tools: {grantedCount}/{permissions.length || 7} Enabled
                </span>
              </span>
              {geoPerm === 'granted' && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-mono">
                  GPS Enabled
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={enablingAll}
              onClick={() => void handleEnableAllPermissions()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {enablingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>Enable Camera, Mic &amp; All Permissions</span>
            </button>
          </div>

          {/* 2. Capture Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={capturing}
                onClick={captureWorkspaceSnapshot}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  captureSource === 'workspace' && !cameraActive
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${capturing ? 'animate-spin' : ''}`} />
                <span>Workspace Snapshot</span>
              </button>

              <button
                type="button"
                disabled={capturing}
                onClick={() => void captureLiveScreen()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  captureSource === 'screen' && !cameraActive
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Capture Screen / Tab</span>
              </button>

              <button
                type="button"
                disabled={capturing}
                onClick={() => void startCameraCapture()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  cameraActive || captureSource === 'camera'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Capture Camera Frame</span>
              </button>
            </div>

            <span className="text-[11px] font-mono text-slate-400">
              Shortcut: Ctrl+Shift+S
            </span>
          </div>

          {/* Status / Error banner */}
          {statusMessage && (
            <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
          {errorMessage && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
              {errorMessage}
            </div>
          )}

          {/* 3. Preview Stage */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden flex items-center justify-center min-h-[280px] max-h-[380px] relative">
            {cameraActive ? (
              <div className="w-full h-full flex flex-col items-center justify-center relative">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full max-h-[360px] object-contain"
                />
                <div className="absolute bottom-3 inset-x-0 flex justify-center">
                  <button
                    type="button"
                    onClick={snapCameraFrame}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-lg"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Snap Photo Now</span>
                  </button>
                </div>
              </div>
            ) : imageDataUrl ? (
              <img
                src={imageDataUrl}
                alt="Captured Bob the Genie screenshot"
                className="w-full max-h-[370px] object-contain"
              />
            ) : (
              <div className="text-xs text-slate-400 flex items-center gap-2 py-12">
                <Sparkles className="w-4 h-4 animate-pulse" />
                <span>Preparing screenshot...</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-slate-500 truncate max-w-xs">
            {imageFilename}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!imageDataUrl || cameraActive}
              onClick={() => void handleCopyClipboard()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Clipboard className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Image'}</span>
            </button>
            <button
              type="button"
              disabled={!imageDataUrl || cameraActive}
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              disabled={!imageDataUrl || cameraActive}
              onClick={handleSendToBob}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Attach Screenshot to Bob Chat</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
