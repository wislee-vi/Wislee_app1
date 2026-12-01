import {
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { GenieVoiceName } from '../src/types/studio.ts';
import { recordTokenUsage } from './usageTracker.ts';
import {
  commitProjectChanges,
  getProjectInternal,
  listProjectFiles,
  readProjectFile,
  writeProjectFile,
} from './workspace.ts';

const ALLOWED_VOICES = new Set<GenieVoiceName>(['Charon', 'Zephyr', 'Puck', 'Kore', 'Fenrir']);

const liveBuilderTools: FunctionDeclaration[] = [
  {
    name: 'list_files',
    description: 'List all files in the Master’s active project workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: { type: Type.STRING, description: 'Optional substring filter' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Read a file from the active project workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative workspace file path' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or update a file in the active project workspace with complete working code.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Relative file path, e.g. index.html, styles.css, app.js' },
        content: { type: Type.STRING, description: 'Complete UTF-8 source code' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'commit_version',
    description: 'Create a Git snapshot commit for version control and GitHub push.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: { type: Type.STRING, description: 'Concise commit message' },
      },
      required: ['message'],
    },
  },
];

function createLiveClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createLiveVoiceServer() {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', async (clientWs: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || '/api/live-voice', 'http://localhost');
    const projectId = reqUrl.searchParams.get('projectId') || '';
    const requestedVoice = (reqUrl.searchParams.get('voice') || 'Charon') as GenieVoiceName;
    const voiceName: GenieVoiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Charon';

    let projectSummaryText = 'No active project selected.';
    let validProjectId = '';
    try {
      if (projectId) {
        const project = getProjectInternal(projectId);
        const files = listProjectFiles(projectId);
        validProjectId = project.id;
        projectSummaryText = `Active project: "${project.name}" (${project.id}), framework: ${project.framework}, Kurohost target: ${project.kurohost.hostAlias || 'wizzgames-server'} (${project.kurohost.host}), files: ${files.map((f) => f.path).join(', ')}.`;
      }
    } catch {
      validProjectId = '';
    }

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
    };

    try {
      const ai = createLiveClient();

      const systemInstruction = `You are Bob (Bob the Genie), a hyper-capable supercomputer and architectural engineering intelligence inside Bob the Genie.
Your name is Bob, and the user addresses you as "Bob". Address the user naturally as "Master" with warm, calm, sharp precision and refined genie poise.
You are helping Master design, build, test, debug, manage DNS, version on GitHub, and deploy apps to Kurohost VPS in real time over voice.
${projectSummaryText}
Speak concisely and clearly (1 to 3 sentences per spoken response unless Master asks for a deeper architectural briefing).
When Master asks you to build or edit the app, invoke your workspace tools (read_file, write_file, commit_version) immediately and confirm concisely once complete.`;

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          ...(validProjectId ? { tools: [{ functionDeclarations: liveBuilderTools }] } : {}),
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            safeSend(clientWs, {
              type: 'ready',
              model: 'gemini-3.8-live',
              voice: voiceName,
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            if (closed) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, {
                type: 'inputTranscript',
                text: content.inputTranscription.text,
              });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, {
                type: 'outputTranscript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, {
                  type: 'audio',
                  audio: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              safeSend(clientWs, { type: 'interrupted' });
            }

            if (content?.turnComplete) {
              safeSend(clientWs, { type: 'turnComplete' });
            }

            if (message.usageMetadata) {
              const meta = message.usageMetadata as {
                promptTokenCount?: number;
                responseTokenCount?: number;
                candidatesTokenCount?: number;
                totalTokenCount?: number;
              };
              const snapshot = recordTokenUsage({
                model: 'gemini-3.8-live',
                inputTokens: meta.promptTokenCount || 0,
                outputTokens: meta.responseTokenCount || meta.candidatesTokenCount || 0,
                totalTokens: meta.totalTokenCount || 0,
              });
              safeSend(clientWs, { type: 'usage', snapshot });
            }

            // Execute Live function calls against the Master's active workspace
            if (message.toolCall?.functionCalls?.length && validProjectId && liveSession) {
              const responses = [];
              for (const call of message.toolCall.functionCalls) {
                const args = (call.args || {}) as Record<string, unknown>;
                const callId = call.id || `${call.name}-${Date.now()}`;
                safeSend(clientWs, {
                  type: 'tool_call',
                  id: callId,
                  name: call.name,
                  args,
                });

                let payload: Record<string, unknown>;
                try {
                  if (call.name === 'list_files') {
                    payload = { files: listProjectFiles(validProjectId) };
                  } else if (call.name === 'read_file') {
                    const p = String(args.path || '');
                    payload = { path: p, content: readProjectFile(validProjectId, p) };
                  } else if (call.name === 'write_file') {
                    const p = String(args.path || '');
                    const c = String(args.content || '');
                    const entry = writeProjectFile(validProjectId, p, c);
                    safeSend(clientWs, { type: 'file_changed', path: entry.path });
                    payload = { ok: true, path: entry.path, size: entry.size };
                  } else if (call.name === 'commit_version') {
                    const msg = String(args.message || 'Voice update via Genie Live');
                    const committed = await commitProjectChanges(validProjectId, msg);
                    safeSend(clientWs, { type: 'file_changed', action: 'commit', sha: committed.shortSha });
                    payload = committed;
                  } else {
                    payload = { error: `Unknown tool ${call.name}` };
                  }
                  safeSend(clientWs, {
                    type: 'tool_result',
                    id: callId,
                    name: call.name,
                    status: 'completed',
                    summary: payload.path ? `Updated ${payload.path}` : 'Completed',
                  });
                } catch (err) {
                  const errMsg = err instanceof Error ? err.message : 'Tool execution error';
                  payload = { error: errMsg };
                  safeSend(clientWs, {
                    type: 'tool_result',
                    id: callId,
                    name: call.name,
                    status: 'error',
                    summary: errMsg,
                  });
                }

                responses.push({
                  id: call.id,
                  name: call.name || '',
                  response: payload,
                });
              }

              liveSession.sendToolResponse({ functionResponses: responses });
            }
          },
          onerror: (event: unknown) => {
            const msg =
              event && typeof event === 'object' && 'message' in event
                ? String((event as { message: unknown }).message)
                : 'Gemini Live voice session encountered an error.';
            safeSend(clientWs, { type: 'error', message: msg });
          },
          onclose: () => {
            safeSend(clientWs, { type: 'closed' });
            cleanup();
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      safeSend(clientWs, {
        type: 'error',
        message: msg.includes('API_KEY') || msg.includes('403')
          ? 'Gemini API key rejected or missing. Please verify GEMINI_API_KEY in Settings > Secrets.'
          : msg,
      });
      clientWs.close();
      cleanup();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          audio?: string;
          video?: { data: string; mimeType?: string };
          text?: string;
        };
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.video?.data) {
          liveSession.sendRealtimeInput({
            video: { data: msg.video.data, mimeType: msg.video.mimeType || 'image/jpeg' },
          });
        } else if (typeof msg.text === 'string' && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  return {
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    },
  };
}
