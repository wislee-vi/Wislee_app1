import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenieVoiceName, TokenUsageSnapshot } from '../types/studio';

export type LiveVoiceStatus = 'idle' | 'connecting' | 'live' | 'error';

interface UseGenieLiveVoiceOptions {
  projectId: string;
  onTurnCompleted: (masterText: string, genieText: string) => void;
  onFileChanged: () => void;
  onUsageSnapshot: (snapshot: TokenUsageSnapshot) => void;
}

function floatToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export function useGenieLiveVoice({
  projectId,
  onTurnCompleted,
  onFileChanged,
  onUsageSnapshot,
}: UseGenieLiveVoiceOptions) {
  const [status, setStatus] = useState<LiveVoiceStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isGenieSpeaking, setIsGenieSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [liveMasterCaption, setLiveMasterCaption] = useState('');
  const [liveGenieCaption, setLiveGenieCaption] = useState('');
  const [activeToolNote, setActiveToolNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef<boolean>(false);

  const masterTranscriptRef = useRef<string>('');
  const genieTranscriptRef = useRef<string>('');
  const callbacksRef = useRef({ onTurnCompleted, onFileChanged, onUsageSnapshot });

  useEffect(() => {
    callbacksRef.current = { onTurnCompleted, onFileChanged, onUsageSnapshot };
  }, [onTurnCompleted, onFileChanged, onUsageSnapshot]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsGenieSpeaking(false);
  }, []);

  const stopCall = useCallback(() => {
    // Flush any partial transcripts before closing
    const pendingMaster = masterTranscriptRef.current.trim();
    const pendingGenie = genieTranscriptRef.current.trim();
    if (pendingMaster || pendingGenie) {
      callbacksRef.current.onTurnCompleted(pendingMaster, pendingGenie);
      masterTranscriptRef.current = '';
      genieTranscriptRef.current = '';
    }

    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    setStatus('idle');
    setIsMuted(false);
    mutedRef.current = false;
    setMicLevel(0);
    setLiveMasterCaption('');
    setLiveGenieCaption('');
    setActiveToolNote(null);
  }, [stopPlaybackQueue]);

  // Stop active voice session cleanly on unmount or project switch
  useEffect(() => {
    return () => {
      stopCall();
    };
  }, [projectId, stopCall]);

  const playPcmChunk = useCallback((base64Audio: string) => {
    const outCtx = outputCtxRef.current;
    if (!outCtx) return;
    if (outCtx.state === 'suspended') {
      void outCtx.resume();
    }

    const float32 = pcm16Base64ToFloat32(base64Audio);
    if (float32.length === 0) return;

    const audioBuffer = outCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(float32), 0);

    const source = outCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startTime = Math.max(now + 0.01, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    setIsGenieSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsGenieSpeaking(false);
      }
    };
  }, []);

  const startCall = useCallback(
    async (voice: GenieVoiceName = 'Charon') => {
      if (status === 'connecting' || status === 'live') return;
      setError(null);
      setStatus('connecting');
      setLiveMasterCaption('');
      setLiveGenieCaption('');
      setActiveToolNote(null);
      masterTranscriptRef.current = '';
      genieTranscriptRef.current = '';

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;

        // Input: 16kHz for mic capture; Output: 24kHz for Gemini Live playback
        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${wsProto}//${window.location.host}/api/live-voice?projectId=${encodeURIComponent(projectId)}&voice=${encodeURIComponent(voice)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          // Connect through zero-gain node to avoid mic echo feedback while keeping processor alive
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;
          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);

          processor.onaudioprocess = (event) => {
            if (mutedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
              setMicLevel(0);
              return;
            }
            const channelData = event.inputBuffer.getChannelData(0);
            let sumSq = 0;
            for (let i = 0; i < channelData.length; i++) {
              sumSq += channelData[i] * channelData[i];
            }
            const rms = Math.sqrt(sumSq / channelData.length);
            setMicLevel(Math.min(1, rms * 6));

            const base64 = floatToPcm16Base64(channelData);
            wsRef.current.send(JSON.stringify({ audio: base64 }));
          };
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(String(event.data)) as {
              type?: string;
              audio?: string;
              text?: string;
              message?: string;
              name?: string;
              summary?: string;
              snapshot?: TokenUsageSnapshot;
            };

            if (msg.type === 'ready') {
              setStatus('live');
            } else if (msg.type === 'audio' && msg.audio) {
              playPcmChunk(msg.audio);
            } else if (msg.type === 'interrupted') {
              stopPlaybackQueue();
            } else if (msg.type === 'inputTranscript' && msg.text) {
              masterTranscriptRef.current += msg.text;
              setLiveMasterCaption(masterTranscriptRef.current.trim());
            } else if (msg.type === 'outputTranscript' && msg.text) {
              genieTranscriptRef.current += msg.text;
              setLiveGenieCaption(genieTranscriptRef.current.trim());
            } else if (msg.type === 'turnComplete') {
              const finalMaster = masterTranscriptRef.current.trim();
              const finalGenie = genieTranscriptRef.current.trim();
              if (finalMaster || finalGenie) {
                callbacksRef.current.onTurnCompleted(finalMaster, finalGenie);
              }
              masterTranscriptRef.current = '';
              genieTranscriptRef.current = '';
              setLiveMasterCaption('');
              setLiveGenieCaption('');
              setActiveToolNote(null);
            } else if (msg.type === 'tool_call') {
              setActiveToolNote(`Executing ${msg.name || 'workspace action'}...`);
            } else if (msg.type === 'tool_result') {
              setActiveToolNote(msg.summary || 'Workspace updated');
            } else if (msg.type === 'file_changed') {
              callbacksRef.current.onFileChanged();
            } else if (msg.type === 'usage' && msg.snapshot) {
              callbacksRef.current.onUsageSnapshot(msg.snapshot);
            } else if (msg.type === 'error') {
              setError(msg.message || 'Live voice session error');
              setStatus('error');
            } else if (msg.type === 'closed') {
              stopCall();
            }
          } catch {
            // Ignore malformed socket frames
          }
        };

        ws.onerror = () => {
          setError('Unable to maintain Live Voice connection. Check your microphone and server.');
          setStatus('error');
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
          }
        };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Microphone permission denied or unavailable.';
        setError(msg);
        setStatus('error');
        stopCall();
        setError(msg);
        setStatus('error');
      }
    },
    [projectId, status, playPcmChunk, stopPlaybackQueue, stopCall]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      return next;
    });
  }, []);

  const sendImageSnapshot = useCallback((base64Data: string, mimeType = 'image/jpeg') => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ video: { data: base64Data, mimeType } }));
    }
  }, []);

  return {
    status,
    isMuted,
    isGenieSpeaking,
    micLevel,
    liveMasterCaption,
    liveGenieCaption,
    activeToolNote,
    error,
    startCall,
    stopCall,
    toggleMute,
    sendImageSnapshot,
  };
}
