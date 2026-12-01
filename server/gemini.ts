import {
  type Content,
  type FunctionDeclaration,
  GoogleGenAI,
  type Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type {
  AssistantModelId,
  BuildStatus,
  ChatInputAttachment,
  GenieMode,
  GroundingLink,
  ModelSelectionMode,
  PermissionKey,
  PermissionRequestPrompt,
  ProjectSummary,
  SkillCategory,
  SkillLaunchAction,
  TestCaseStatus,
  ThinkingDepth,
  TokenUsageSnapshot,
  YesNoMasterPrompt,
} from '../src/types/studio.ts';
import { scaffoldKurohostFiles } from './kurohost.ts';
import {
  getUsageSnapshot,
  HIGHER_MODEL_ID,
  LOWER_MODEL_ID,
  markModelExhausted,
  recordTokenUsage,
} from './usageTracker.ts';
import {
  ADMIN_EMAIL,
  attemptMobileAppSync,
  getPermissionMeta,
  getPermissions,
  getSyncedMobileApps,
  hasPermission,
  isAdminEmail,
  isValidPermissionKey,
} from './wisleeStore.ts';
import {
  commitProjectChanges,
  createProject,
  deleteProjectFile,
  ensureProjectSkill,
  getGitDiff,
  getProjectInternal,
  listProjectFiles,
  listProjects,
  readProjectFile,
  recordSkillUsage,
  updateProjectSkill,
  writeProjectFile,
} from './workspace.ts';

function createGeminiClient(): GoogleGenAI {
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

function mapThinkingLevel(model: AssistantModelId, depth: ThinkingDepth): ThinkingLevel {
  if (model === 'gemini-3.1-flash-lite') {
    if (depth === 'LOW') return ThinkingLevel.LOW;
    if (depth === 'MEDIUM') return ThinkingLevel.MEDIUM;
    return ThinkingLevel.HIGH;
  }
  if (depth === 'LOW') return ThinkingLevel.LOW;
  if (depth === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (depth === 'XHIGH') return 'XHIGH' as ThinkingLevel;
  return ThinkingLevel.HIGH;
}

const VALID_CATEGORIES: SkillCategory[] = [
  'Operations',
  'Growth',
  'Productivity',
  'Data',
  'Utility',
  'Custom',
];

function normalizeCategory(raw: unknown): SkillCategory {
  if (typeof raw === 'string' && VALID_CATEGORIES.includes(raw as SkillCategory)) {
    return raw as SkillCategory;
  }
  return 'Custom';
}

const builderTools: FunctionDeclaration[] = [
  {
    name: 'list_files',
    description: 'List all files currently in the active project workspace with their byte sizes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: {
          type: Type.STRING,
          description: 'Optional substring filter for file paths.',
        },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Read the full text contents of a specific file in the project workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Relative file path inside the workspace, e.g. index.html or app.js',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Create or overwrite a file in the project workspace. Always write complete, working file contents (no placeholders or truncated code).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Relative file path to create or update, e.g. index.html, styles.css, app.js, server.js',
        },
        content: {
          type: Type.STRING,
          description: 'Complete UTF-8 source code or configuration content to write.',
        },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete an obsolete file from the project workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
          description: 'Relative file path to delete.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'update_skill_manifest',
    description:
      'Update how the Parent Genie remembers this child app as a reusable Skill (summary, category, capabilities, trigger phrases, and endpoints).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'One of: Operations, Growth, Productivity, Data, Utility, Custom',
        },
        summary: {
          type: Type.STRING,
          description: 'Concise 1-2 sentence description of what this child app skill does.',
        },
        capabilities: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of concrete capabilities this child app offers.',
        },
        triggers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Natural language phrases that should invoke this child app skill from the Parent Genie.',
        },
        endpoints: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Known HTTP paths or API routes exposed by the child app (e.g. /, /health, /api/status).',
        },
      },
    },
  },
  {
    name: 'commit_version',
    description: 'Stage all workspace changes and create a Git commit snapshot for version history and GitHub sync.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'Concise imperative Git commit message describing the changes.',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'scaffold_kurohost_deploy',
    description:
      'Regenerate production Kurohost VPS deployment configs (nginx.conf, ecosystem.config.cjs, Dockerfile, setup-kurohost.sh, .github/workflows/deploy-kurohost.yml).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Brief note on why deployment configs are being refreshed.',
        },
      },
    },
  },
];

export type StreamCallback = (event: {
  type:
    | 'thought'
    | 'tool_call'
    | 'tool_result'
    | 'file_changed'
    | 'skill_launch'
    | 'projects_changed'
    | 'child_bound'
    | 'permission_request'
    | 'yes_no_prompt'
    | 'mobile_sync_error'
    | 'mobile_apps_changed'
    | 'usage'
    | 'model_routed'
    | 'model_limit_reached'
    | 'text'
    | 'grounding'
    | 'done'
    | 'error';
  data: unknown;
}) => void;

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function isServiceUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('service unavailable') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

function isRetryableGeminiError(err: unknown): boolean {
  return isQuotaOrRateLimitError(err) || isServiceUnavailableError(err);
}

export function formatFriendlyGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (isServiceUnavailableError(err)) {
    return 'Gemini is temporarily experiencing high demand (503 UNAVAILABLE) even after automatic retries. Try again in a few seconds or switch to Gemini 3.1 Flash Lite / Auto Mode.';
  }
  if (isQuotaOrRateLimitError(err)) {
    return 'Gemini rate limit reached (429). Switch to Gemini 3.1 Flash Lite or Auto Mode to continue smoothly.';
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return 'Gemini API key was rejected or is missing. Update GEMINI_API_KEY in Settings > Secrets.';
  }
  // Strip raw JSON wrapper if Google SDK returned serialized error JSON
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Plain text message
  }
  return raw;
}

// Concurrency & Burst Limiter: max 2 simultaneous Gemini calls with 350ms pacing gap
const MAX_CONCURRENT_GEMINI_CALLS = 2;
const MIN_DISPATCH_INTERVAL_MS = 350;
let activeGeminiCalls = 0;
let lastDispatchAtMs = 0;
const pendingGeminiQueue: Array<() => void> = [];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireGeminiSlot(): Promise<void> {
  if (activeGeminiCalls >= MAX_CONCURRENT_GEMINI_CALLS) {
    await new Promise<void>((resolve) => {
      pendingGeminiQueue.push(resolve);
    });
  }
  activeGeminiCalls += 1;
  const elapsed = Date.now() - lastDispatchAtMs;
  if (elapsed < MIN_DISPATCH_INTERVAL_MS) {
    await sleep(MIN_DISPATCH_INTERVAL_MS - elapsed);
  }
  lastDispatchAtMs = Date.now();
}

function releaseGeminiSlot(): void {
  activeGeminiCalls = Math.max(0, activeGeminiCalls - 1);
  const next = pendingGeminiQueue.shift();
  if (next) next();
}

const RETRY_DELAYS_MS = [1200, 2800, 5500];

async function generateContentWithRetry(
  ai: GoogleGenAI,
  request: Parameters<GoogleGenAI['models']['generateContent']>[0],
  onRetryNote?: (message: string) => void
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    await acquireGeminiSlot();
    let released = false;
    try {
      return await ai.models.generateContent(request);
    } catch (err) {
      lastErr = err;
      const canRetry = attempt < RETRY_DELAYS_MS.length && isRetryableGeminiError(err);
      if (!canRetry) {
        throw err;
      }
      const baseDelay = RETRY_DELAYS_MS[attempt];
      const jitter = Math.floor(Math.random() * 450);
      const waitMs = baseDelay + jitter;
      const reason = isServiceUnavailableError(err) ? 'high demand (503)' : 'rate limit (429)';
      onRetryNote?.(
        `Gemini ${request.model} hit ${reason} — waiting ${(waitMs / 1000).toFixed(1)}s before retry ${attempt + 2}/${RETRY_DELAYS_MS.length + 1}...`
      );
      releaseGeminiSlot();
      released = true;
      await sleep(waitMs);
    } finally {
      if (!released) {
        releaseGeminiSlot();
      }
    }
  }
  throw lastErr;
}

const COMPLEX_TASK_REGEX =
  /\b(architect|refactor|full[- ]?stack|backend|server\.js|database|auth|oauth|nginx|docker|pm2|deploy|create a new|build a|implement|debug|fix bug|optimize|security|chart|dashboard|api route|multi[- ]?file|websocket|stream)\b/i;

const LIGHTWEIGHT_TASK_REGEX =
  /^(list|show|open|launch|run|check|status|what|which|hello|hi|rename|change color|update title|summarize|explain)\b/i;

const MODEL_DISPLAY_LABELS: Record<AssistantModelId, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemini-4-argon': 'Gemini 4 Argon',
};

function buildMultimodalUserParts(prompt: string, attachments?: ChatInputAttachment[]): Part[] {
  const parts: Part[] = [];
  const safeAttachments = Array.isArray(attachments) ? attachments.slice(0, 5) : [];

  for (const att of safeAttachments) {
    if (!att || typeof att !== 'object') continue;
    const safeName = String(att.name || 'attachment').slice(0, 120);
    const mime = String(att.mimeType || 'application/octet-stream').trim().toLowerCase();

    if (
      typeof att.base64Data === 'string' &&
      att.base64Data.length > 0 &&
      att.base64Data.length <= 12_000_000 &&
      (mime.startsWith('image/') || mime.startsWith('audio/') || mime === 'application/pdf')
    ) {
      parts.push({
        text: `[Attached ${att.kind}: ${safeName} (${mime})]`,
      });
      parts.push({
        inlineData: {
          mimeType: mime,
          data: att.base64Data,
        },
      });
    } else if (typeof att.textContent === 'string' && att.textContent.trim().length > 0) {
      parts.push({
        text: `--- Uploaded File: ${safeName} (${mime}) ---\n${att.textContent.slice(0, 32000)}\n--- End of ${safeName} ---`,
      });
    }
  }

  const trimmed = prompt.trim();
  if (trimmed) {
    parts.push({ text: trimmed });
  } else if (parts.length > 0) {
    parts.push({
      text: 'Analyze the attached visual, audio, or document input and respond helpfully as Bob.',
    });
  } else {
    parts.push({ text: 'Hello Bob!' });
  }

  return parts;
}

function resolveModelForTurn(params: {
  requestedModel: ModelSelectionMode;
  prompt: string;
  historyCount: number;
  thinkingDepth: ThinkingDepth;
  enableWebSearch: boolean;
  usage: TokenUsageSnapshot;
}): {
  model: AssistantModelId;
  thinkingDepth: ThinkingDepth;
  reason: string;
  autoDowngraded: boolean;
} {
  const { requestedModel, prompt, historyCount, thinkingDepth, enableWebSearch, usage } = params;

  if (requestedModel !== 'auto') {
    return {
      model: requestedModel,
      thinkingDepth:
        requestedModel === LOWER_MODEL_ID && thinkingDepth === 'XHIGH' ? 'HIGH' : thinkingDepth,
      reason: `Manual: ${MODEL_DISPLAY_LABELS[requestedModel] || requestedModel}`,
      autoDowngraded: false,
    };
  }

  const totalPct = Math.round((usage.totalTokens / Math.max(1, usage.dailyBudget)) * 100);
  const rpmPct = Math.round((usage.windowRequests / Math.max(1, usage.rpmLimit)) * 100);

  // 1. Protect quota when higher model is maxed, on cooldown, or overall usage is high
  if (usage.higherModelMaxed || usage.higherModelPct >= 85 || totalPct >= 80 || rpmPct >= 80) {
    const reasonText = usage.higherModelCooldownUntil
      ? 'Auto: Gemini 4 Hydrogen rate-limited — routed to Gemini 3.1 Flash Lite'
      : `Auto: High quota usage (${Math.max(totalPct, usage.higherModelPct)}%) — routed to Gemini 3.1 Flash Lite`;
    return {
      model: LOWER_MODEL_ID,
      thinkingDepth: thinkingDepth === 'XHIGH' ? 'MEDIUM' : thinkingDepth === 'HIGH' ? 'LOW' : thinkingDepth,
      reason: reasonText,
      autoDowngraded: true,
    };
  }

  // 2. Evaluate task complexity so lightweight prompts conserve tokens
  const trimmed = prompt.trim();
  const isComplex =
    trimmed.length >= 160 ||
    COMPLEX_TASK_REGEX.test(trimmed) ||
    enableWebSearch ||
    thinkingDepth === 'XHIGH' ||
    historyCount >= 6;
  const isLightweight =
    !isComplex && (trimmed.length < 120 || LIGHTWEIGHT_TASK_REGEX.test(trimmed));

  if (isLightweight) {
    return {
      model: LOWER_MODEL_ID,
      thinkingDepth: 'LOW',
      reason: 'Auto: Lightweight task — routed to Gemini 3.1 Flash Lite for token efficiency',
      autoDowngraded: false,
    };
  }

  // 3. Moderate quota usage (55%-79%): keep higher model for complex builds, trim thinking depth to save tokens
  if (totalPct >= 55 || usage.higherModelPct >= 60) {
    const trimmedDepth: ThinkingDepth =
      thinkingDepth === 'XHIGH' || thinkingDepth === 'HIGH' ? 'MEDIUM' : thinkingDepth;
    return {
      model: HIGHER_MODEL_ID,
      thinkingDepth: trimmedDepth,
      reason: `Auto: Complex task (${Math.max(totalPct, usage.higherModelPct)}% quota used) — Gemini 4 Hydrogen (${trimmedDepth.toLowerCase()} thinking)`,
      autoDowngraded: false,
    };
  }

  return {
    model: HIGHER_MODEL_ID,
    thinkingDepth,
    reason: 'Auto: Complex build task — routed to Gemini 4 Hydrogen',
    autoDowngraded: false,
  };
}

function trackResponseUsage(
  model: string,
  response: {
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      totalTokenCount?: number;
    };
  },
  onEvent?: StreamCallback
): TokenUsageSnapshot {
  const meta = response.usageMetadata;
  const snapshot = recordTokenUsage({
    model,
    inputTokens: meta?.promptTokenCount ?? 0,
    outputTokens: meta?.candidatesTokenCount ?? 0,
    thinkingTokens: meta?.thoughtsTokenCount ?? 0,
    totalTokens: meta?.totalTokenCount ?? 0,
  });
  onEvent?.({ type: 'usage', data: snapshot });
  return snapshot;
}

export async function runBuilderAgentTurn(params: {
  projectId: string;
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  model: ModelSelectionMode;
  thinkingDepth: ThinkingDepth;
  enableWebSearch: boolean;
  onEvent: StreamCallback;
}): Promise<void> {
  const ai = createGeminiClient();
  const project = getProjectInternal(params.projectId);
  const skill = ensureProjectSkill(project);
  const existingFiles = listProjectFiles(params.projectId);

  const initialUsage = getUsageSnapshot();
  const routing = resolveModelForTurn({
    requestedModel: params.model,
    prompt: params.prompt,
    historyCount: params.history.length,
    thinkingDepth: params.thinkingDepth,
    enableWebSearch: params.enableWebSearch,
    usage: initialUsage,
  });

  let activeModel: AssistantModelId = routing.model;
  let activeThinking: ThinkingDepth = routing.thinkingDepth;

  params.onEvent({
    type: 'model_routed',
    data: {
      requestedModel: params.model,
      resolvedModel: activeModel,
      resolvedThinking: activeThinking,
      reason: routing.reason,
      autoDowngraded: routing.autoDowngraded,
    },
  });

  const systemInstruction = `You are Bob (Bob the Genie), the autonomous Child App Builder running on ${activeModel}.
Every app developed here acts as a Child App with its own name and avatar inside Bob the Genie, versioned in GitHub, and hosted on the user's Kurohost VPS.
System Admin with full access across the parent tool and every child app: ${ADMIN_EMAIL}.

Active Child App: "${project.name}" (${project.id})
Build Status: ${skill.buildStatus} (Pet: ${skill.petName} · ${skill.petSpecies})
Framework: ${project.framework}
Current Remembered Skill Summary: ${skill.summary}
Current Skill Capabilities: ${skill.capabilities.join('; ')}
GitHub Target: ${project.github.owner && project.github.repo ? `${project.github.owner}/${project.github.repo} (branch: ${project.github.branch})` : 'Not linked yet'}
Kurohost VPS Target: ${project.kurohost.hostAlias || 'wizzgames-server'} (${project.kurohost.host || 'Unset'}, ${project.kurohost.processManager}, port ${project.kurohost.appPort})
Current Workspace Files:
${existingFiles.map((f) => `- ${f.path} (${f.size} bytes)`).join('\n')}

Workflow rules:
1. Inspect existing files with read_file before editing if you need context on current code.
2. When building or updating an app, use write_file with complete, production-ready, mobile-responsive code (compatible with PC, iPhone, and Android). Ensure index.html is self-contained or references relative assets (styles.css, app.js) cleanly without broken external URLs.
3. If you add major features or endpoints, call update_skill_manifest so Wislee de Genie remembers the new capabilities and trigger phrases.
4. After finishing code edits for a feature, call commit_version with a clear commit message so Git history stays clean and ready to push to GitHub.
5. Keep your final response concise and actionable, summarizing what files were created or updated.`;

  const contents: Content[] = [
    ...params.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    {
      role: 'user',
      parts: [{ text: params.prompt }],
    },
  ];

  const tools: Array<Record<string, unknown>> = [{ functionDeclarations: builderTools }];
  if (params.enableWebSearch) {
    tools.unshift({ googleSearch: {} });
  }

  const maxRounds = 10;
  let finalText = '';
  const collectedLinks = new Map<string, GroundingLink>();
  let emittedLimitPrompt = false;

  for (let round = 0; round < maxRounds; round++) {
    let response;
    try {
      response = await generateContentWithRetry(
        ai,
        {
          model: activeModel,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: {
              thinkingLevel: mapThinkingLevel(activeModel, activeThinking),
              includeThoughts: true,
            },
            tools,
            ...(params.enableWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
          },
        },
        (note) => params.onEvent({ type: 'thought', data: note })
      );
    } catch (err) {
      if (activeModel === HIGHER_MODEL_ID && isRetryableGeminiError(err)) {
        const is503 = isServiceUnavailableError(err);
        const exhaustedUsage = markModelExhausted(HIGHER_MODEL_ID);
        params.onEvent({ type: 'usage', data: exhaustedUsage });

        if (params.model === 'auto' || is503) {
          activeModel = LOWER_MODEL_ID;
          activeThinking = activeThinking === 'XHIGH' ? 'MEDIUM' : 'LOW';
          params.onEvent({
            type: 'model_routed',
            data: {
              requestedModel: params.model,
              resolvedModel: activeModel,
              resolvedThinking: activeThinking,
              reason: is503
                ? 'Gemini 4 Hydrogen experienced 503 high demand — automatically switched to Gemini 3.1 Flash Lite'
                : 'Auto: Gemini 4 Hydrogen hit rate limit — seamlessly switched to Gemini 3.1 Flash Lite',
              autoDowngraded: true,
            },
          });
          response = await generateContentWithRetry(
            ai,
            {
              model: activeModel,
              contents,
              config: {
                systemInstruction,
                thinkingConfig: {
                  thinkingLevel: mapThinkingLevel(activeModel, activeThinking),
                  includeThoughts: true,
                },
                tools,
                ...(params.enableWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
              },
            },
            (note) => params.onEvent({ type: 'thought', data: note })
          );
        } else {
          params.onEvent({
            type: 'model_limit_reached',
            data: {
              exhaustedModel: HIGHER_MODEL_ID,
              suggestedModel: LOWER_MODEL_ID,
              reason: 'Gemini 4 Hydrogen reached its API rate/quota limit. Switch to Gemini 3.1 Flash Lite to continue.',
              utilizationPct: Math.max(100, exhaustedUsage.higherModelPct),
              retryPrompt: params.prompt,
              source: 'builder',
            },
          });
          throw new Error(formatFriendlyGeminiError(err));
        }
      } else {
        throw new Error(formatFriendlyGeminiError(err));
      }
    }

    const latestUsage = trackResponseUsage(activeModel, response, params.onEvent);
    if (
      !emittedLimitPrompt &&
      params.model === HIGHER_MODEL_ID &&
      latestUsage.higherModelMaxed
    ) {
      emittedLimitPrompt = true;
      params.onEvent({
        type: 'model_limit_reached',
        data: {
          exhaustedModel: HIGHER_MODEL_ID,
          suggestedModel: LOWER_MODEL_ID,
          reason: `Gemini 4 Hydrogen reached ${latestUsage.higherModelPct}% of its allocated quota. Switch to Gemini 3.1 Flash Lite or enable Auto Mode to conserve tokens.`,
          utilizationPct: latestUsage.higherModelPct,
          source: 'builder',
        },
      });
    }

    const candidate = response.candidates?.[0];
    const candidateContent = candidate?.content;

    if (candidateContent?.parts) {
      for (const part of candidateContent.parts) {
        const p = part as Part & { thought?: boolean };
        if (p.thought && p.text) {
          params.onEvent({ type: 'thought', data: p.text });
        } else if (p.text && !p.thought) {
          finalText += p.text;
          params.onEvent({ type: 'text', data: p.text });
        }
      }
    } else if (response.text) {
      finalText += response.text;
      params.onEvent({ type: 'text', data: response.text });
    }

    const groundingChunks = candidate?.groundingMetadata?.groundingChunks;
    if (Array.isArray(groundingChunks)) {
      for (const chunk of groundingChunks) {
        if (chunk.web?.uri) {
          collectedLinks.set(chunk.web.uri, {
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
      }
      if (collectedLinks.size > 0) {
        params.onEvent({ type: 'grounding', data: Array.from(collectedLinks.values()) });
      }
    }

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      break;
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const functionResponses: Part[] = [];

    for (const fc of functionCalls) {
      const callId = fc.id || `${fc.name}-${Date.now()}`;
      const args = (fc.args || {}) as Record<string, unknown>;
      params.onEvent({
        type: 'tool_call',
        data: { id: callId, name: fc.name, args },
      });

      let resultPayload: Record<string, unknown>;
      try {
        if (fc.name === 'list_files') {
          let files = listProjectFiles(params.projectId);
          if (typeof args.filter === 'string' && args.filter.trim()) {
            const q = args.filter.toLowerCase();
            files = files.filter((f) => f.path.toLowerCase().includes(q));
          }
          resultPayload = { files };
        } else if (fc.name === 'read_file') {
          const filePath = String(args.path || '');
          const content = readProjectFile(params.projectId, filePath);
          resultPayload = { path: filePath, content };
        } else if (fc.name === 'write_file') {
          const filePath = String(args.path || '');
          const content = String(args.content || '');
          const entry = writeProjectFile(params.projectId, filePath, content);
          params.onEvent({ type: 'file_changed', data: { action: 'write', path: entry.path } });
          resultPayload = { ok: true, path: entry.path, size: entry.size };
        } else if (fc.name === 'delete_file') {
          const filePath = String(args.path || '');
          deleteProjectFile(params.projectId, filePath);
          params.onEvent({ type: 'file_changed', data: { action: 'delete', path: filePath } });
          resultPayload = { ok: true, deleted: filePath };
        } else if (fc.name === 'update_skill_manifest') {
          const updated = updateProjectSkill(params.projectId, {
            ...(args.category ? { category: normalizeCategory(args.category) } : {}),
            ...(typeof args.summary === 'string' ? { summary: args.summary } : {}),
            ...(Array.isArray(args.capabilities) ? { capabilities: args.capabilities.map(String) } : {}),
            ...(Array.isArray(args.triggers) ? { triggers: args.triggers.map(String) } : {}),
            ...(Array.isArray(args.endpoints) ? { endpoints: args.endpoints.map(String) } : {}),
            lastAnalyzedAt: new Date().toISOString(),
          });
          params.onEvent({ type: 'projects_changed', data: { project: updated } });
          params.onEvent({ type: 'file_changed', data: { action: 'write', path: 'skill.json' } });
          resultPayload = { ok: true, skill: updated.skill };
        } else if (fc.name === 'commit_version') {
          const msg = String(args.message || 'Update via Wislee de Genie Builder');
          const res = await commitProjectChanges(params.projectId, msg);
          const builtProj = updateProjectSkill(params.projectId, { buildStatus: 'built' });
          params.onEvent({ type: 'projects_changed', data: { project: builtProj } });
          params.onEvent({ type: 'file_changed', data: { action: 'commit', sha: res.shortSha } });
          resultPayload = res;
        } else if (fc.name === 'scaffold_kurohost_deploy') {
          const res = scaffoldKurohostFiles(params.projectId);
          for (const written of res.writtenFiles) {
            params.onEvent({ type: 'file_changed', data: { action: 'write', path: written } });
          }
          resultPayload = { ok: true, writtenFiles: res.writtenFiles };
        } else {
          resultPayload = { error: `Unknown tool: ${fc.name}` };
        }

        params.onEvent({
          type: 'tool_result',
          data: {
            id: callId,
            name: fc.name,
            status: 'completed',
            summary: summarizeToolResult(fc.name || '', resultPayload),
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Tool execution error';
        resultPayload = { error: message };
        params.onEvent({
          type: 'tool_result',
          data: { id: callId, name: fc.name, status: 'error', summary: message },
        });
      }

      functionResponses.push({
        functionResponse: {
          id: fc.id,
          name: fc.name || '',
          response: resultPayload,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponses,
    });
  }

  params.onEvent({
    type: 'done',
    data: {
      text: finalText,
      groundingLinks: Array.from(collectedLinks.values()),
    },
  });
}

// ============================================================================
// Parent Genie Orchestrator (Accesses & remembers all Child Apps as Skills)
// ============================================================================

const parentGenieTools: FunctionDeclaration[] = [
  {
    name: 'list_child_skills',
    description:
      'Retrieve the full catalog of remembered child apps (skills) registered under the Parent Genie, including capabilities, triggers, usage counts, and Kurohost VPS status.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        onlyEnabled: {
          type: Type.BOOLEAN,
          description: 'If true, only return skills currently enabled in memory.',
        },
      },
    },
  },
  {
    name: 'inspect_child_skill',
    description:
      'Inspect a specific child app skill in detail by reading its skill.json manifest, file list, and primary source files.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        skillId: {
          type: Type.STRING,
          description: 'The project/skill ID of the child app to inspect.',
        },
      },
      required: ['skillId'],
    },
  },
  {
    name: 'invoke_child_skill',
    description:
      'Launch and open a remembered child app inside the Parent Genie runtime stage so the user can interact with it immediately.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        skillId: {
          type: Type.STRING,
          description: 'The project/skill ID of the child app to launch.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short explanation of why this child skill is being invoked.',
        },
        queryParam: {
          type: Type.STRING,
          description: 'Optional query context string passed to the child app via ?genie_context=...',
        },
      },
      required: ['skillId'],
    },
  },
  {
    name: 'create_child_app_skill',
    description:
      'Create a brand-new child application workspace, optionally write custom index.html and app.js code, and register it immediately as a remembered Skill in the Parent Genie.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Human-readable name of the new child app (e.g. "Invoice Calculator").',
        },
        description: {
          type: Type.STRING,
          description: 'Clear description of what the child app does.',
        },
        category: {
          type: Type.STRING,
          description: 'One of: Operations, Growth, Productivity, Data, Utility, Custom',
        },
        capabilities: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of capabilities this new child skill provides.',
        },
        triggers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Natural language phrases that trigger this skill.',
        },
        template: {
          type: Type.STRING,
          description: 'Base template: blank-web, saas-waitlist, or api-monitor',
        },
        indexHtml: {
          type: Type.STRING,
          description:
            'Optional complete custom index.html (with Tailwind CDN and interactive JS) to build the child app immediately on creation.',
        },
        appJs: {
          type: Type.STRING,
          description: 'Optional custom app.js code referenced by index.html.',
        },
        launchImmediately: {
          type: Type.BOOLEAN,
          description: 'If true, immediately launch the newly created child app in the Parent Genie stage.',
        },
      },
      required: ['name', 'description'],
    },
  },
  {
    name: 'update_child_skill_memory',
    description:
      'Update remembered skill metadata (summary, capabilities, triggers, category, enabled, pinned, buildStatus) for a child app.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        skillId: {
          type: Type.STRING,
          description: 'The project/skill ID to update.',
        },
        category: { type: Type.STRING },
        summary: { type: Type.STRING },
        capabilities: { type: Type.ARRAY, items: { type: Type.STRING } },
        triggers: { type: Type.ARRAY, items: { type: Type.STRING } },
        enabled: { type: Type.BOOLEAN },
        pinned: { type: Type.BOOLEAN },
        buildStatus: {
          type: Type.STRING,
          description: 'Set to "in_progress" while building/planning, or "built" once fully constructed.',
        },
      },
      required: ['skillId'],
    },
  },
  {
    name: 'request_access_permission',
    description:
      'Prompt your master with a simple Yes/No access permission request needed to build, sync, deploy, or integrate a capability. Once allowed by the master, the permission is permanently remembered and never needs to be asked again.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        permissionKey: {
          type: Type.STRING,
          description:
            'One of: workspace_code_write, github_sync, kurohost_vps_deploy, google_calendar, google_tasks, web_search',
        },
        reason: {
          type: Type.STRING,
          description: 'Clear 1-sentence explanation of why this access is needed.',
        },
      },
      required: ['permissionKey', 'reason'],
    },
  },
  {
    name: 'ask_master_yes_no',
    description:
      'Ask your master a single, simple Yes/No confirmation question whenever a decision is required before building, reusing a learned skill, or deploying. Never overwhelm the master with complex technical menus—keep every decision a simple Yes or No.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        question: {
          type: Type.STRING,
          description: 'Short, crystal-clear Yes/No question for the master (1 sentence).',
        },
        yesLabel: {
          type: Type.STRING,
          description: 'Optional concise label for Yes button (defaults to "Yes").',
        },
        noLabel: {
          type: Type.STRING,
          description: 'Optional concise label for No button (defaults to "No").',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'sync_mobile_app',
    description:
      'Attempt to sync an Android or iOS mobile app with Wislee de Genie and learn how to integrate with it in child apps. If the mobile app does not allow third-party syncing (e.g. iMessage, Signal, WhatsApp Personal, Banking/UPI apps), this automatically surfaces an on-screen error alert.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: 'Name of the mobile app to sync (e.g. "Spotify", "Notion", "Signal", "Google Pay").',
        },
        platform: {
          type: Type.STRING,
          description: 'Target platform: android, ios, or both.',
        },
        packageOrScheme: {
          type: Type.STRING,
          description: 'Optional Android package ID or iOS URL scheme (e.g. spotify:// or com.whatsapp).',
        },
        endpointUrl: {
          type: Type.STRING,
          description: 'Optional HTTPS API or webhook URL exposed by the mobile app.',
        },
      },
      required: ['appName'],
    },
  },
];

function deriveChildNameFromPrompt(prompt: string): string {
  const cleaned = prompt
    .replace(/^(please|hey genie|wislee|can you|could you|help me|i want to|build me|create a|make a|build a)\s+/i, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter(Boolean).slice(0, 4);
  if (words.length === 0) return 'New Child Skill';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export async function runParentGenieTurn(params: {
  prompt: string;
  attachments?: ChatInputAttachment[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  model: ModelSelectionMode;
  thinkingDepth: ThinkingDepth;
  enableWebSearch: boolean;
  childProjectId?: string;
  userEmail?: string;
  genieMode?: GenieMode;
  onEvent: StreamCallback;
}): Promise<void> {
  const ai = createGeminiClient();
  const mode: GenieMode = params.genieMode === 'chat' ? 'chat' : 'build';
  let allProjects = await listProjects();

  // LIVE CHAT MODE: Direct conversational streaming as Bob — never modifies or scaffolds child apps
  if (mode === 'chat') {
    const initialUsage = getUsageSnapshot();
    const routing = resolveModelForTurn({
      requestedModel: params.model,
      prompt: params.prompt,
      historyCount: params.history.length,
      thinkingDepth: params.thinkingDepth,
      enableWebSearch: params.enableWebSearch,
      usage: initialUsage,
    });

    let activeModel: AssistantModelId = routing.model;
    const activeThinking: ThinkingDepth = routing.thinkingDepth;

    params.onEvent({
      type: 'model_routed',
      data: {
        requestedModel: params.model,
        resolvedModel: activeModel,
        resolvedThinking: activeThinking,
        reason: `Live Chat Mode · ${routing.reason}`,
        autoDowngraded: routing.autoDowngraded,
      },
    });

    const visibleSummary = allProjects
      .filter((p) => !p.skill.isSystemHidden)
      .slice(0, 12)
      .map((p) => `- ${p.name} (${p.skill.buildStatus}, ${p.versionInfo?.latestVersion || 'v1.0'})`)
      .join('\n');

    const chatSystemInstruction = `You are **Bob** (**Bob the Genie**), a sharp, friendly, fast conversational genie running in **Live Chat Mode** on ${activeModel}.
The user addresses you as "Bob". Respond naturally as Bob in clear, concise prose.
You can understand text, camera visuals/images, uploaded documents/PDFs/CSV/code files, and recorded voice audio directly!
You are currently in Live Chat Mode (conversation, brainstorming, debugging, planning, visual/audio/document analysis, and Q&A ONLY). Do NOT claim to edit code files or build apps in this mode; if the user wants you to build or edit a child app, remind them warmly they can toggle to **App Building Mode** right above the chat box.
Current child apps in workspace (${allProjects.filter((p) => !p.skill.isSystemHidden).length}):
${visibleSummary || '- None yet'}`;

    const chatContents: Content[] = [
      ...params.history.slice(-12).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: buildMultimodalUserParts(params.prompt, params.attachments) },
    ];

    const runStreamWithModel = async (modelId: AssistantModelId) => {
      const stream = await ai.models.generateContentStream({
        model: modelId,
        contents: chatContents,
        config: {
          systemInstruction: chatSystemInstruction,
          ...(params.enableWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });

      let lastChunk: unknown = null;
      const collectedLinks = new Map<string, GroundingLink>();
      for await (const chunk of stream) {
        lastChunk = chunk;
        if (chunk.text) {
          params.onEvent({ type: 'text', data: chunk.text });
        }
        const gChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(gChunks)) {
          for (const g of gChunks) {
            if (g.web?.uri) {
              collectedLinks.set(g.web.uri, { title: g.web.title || g.web.uri, uri: g.web.uri });
            }
          }
        }
      }
      if (collectedLinks.size > 0) {
        params.onEvent({ type: 'grounding', data: Array.from(collectedLinks.values()) });
      }
      if (lastChunk) {
        trackResponseUsage(modelId, lastChunk as never, params.onEvent);
      }
    };

    try {
      await runStreamWithModel(activeModel);
    } catch (err) {
      if (activeModel === HIGHER_MODEL_ID && isRetryableGeminiError(err)) {
        const exhaustedUsage = markModelExhausted(HIGHER_MODEL_ID);
        params.onEvent({ type: 'usage', data: exhaustedUsage });
        activeModel = LOWER_MODEL_ID;
        params.onEvent({
          type: 'model_routed',
          data: {
            requestedModel: params.model,
            resolvedModel: activeModel,
            resolvedThinking: 'LOW',
            reason: 'Live Chat auto-switched to Gemini 3.1 Flash Lite for instant response',
            autoDowngraded: true,
          },
        });
        await runStreamWithModel(activeModel);
      } else {
        throw new Error(formatFriendlyGeminiError(err));
      }
    }

    params.onEvent({ type: 'done', data: { ok: true, mode: 'chat' } });
    return;
  }

  // APP BUILDING MODE: Every build request binds or creates a Child App Skill!
  let boundChildId = params.childProjectId;
  const promptLower = params.prompt.toLowerCase();
  if (!boundChildId) {
    const matchedExisting = allProjects.find(
      (p) =>
        promptLower.includes(p.name.toLowerCase()) ||
        promptLower.includes(p.id.toLowerCase()) ||
        p.skill.triggers.some((t) => t.length >= 4 && promptLower.includes(t.toLowerCase()))
    );
    if (matchedExisting) {
      boundChildId = matchedExisting.id;
      const updated = updateProjectSkill(matchedExisting.id, {
        lastChatSnippet: params.prompt.slice(0, 140),
      });
      params.onEvent({ type: 'child_bound', data: { project: updated, created: false } });
      params.onEvent({ type: 'projects_changed', data: { project: updated, created: false } });
    } else {
      const derivedName = deriveChildNameFromPrompt(params.prompt);
      const createdChild = await createProject({
        name: derivedName,
        description: params.prompt.slice(0, 180),
        template: 'chat-child',
        skill: {
          summary: params.prompt.slice(0, 180),
          buildStatus: 'in_progress',
          lastChatSnippet: params.prompt.slice(0, 140),
        },
      });
      boundChildId = createdChild.id;
      allProjects = await listProjects();
      params.onEvent({ type: 'child_bound', data: { project: createdChild, created: true } });
      params.onEvent({ type: 'projects_changed', data: { project: createdChild, created: true } });
    }
  } else {
    try {
      const touched = updateProjectSkill(boundChildId, {
        lastChatSnippet: params.prompt.slice(0, 140),
      });
      params.onEvent({ type: 'projects_changed', data: { project: touched, created: false } });
    } catch {
      // Ignore if bound project was deleted
      boundChildId = undefined;
    }
  }

  const initialUsage = getUsageSnapshot();
  const routing = resolveModelForTurn({
    requestedModel: params.model,
    prompt: params.prompt,
    historyCount: params.history.length,
    thinkingDepth: params.thinkingDepth,
    enableWebSearch: params.enableWebSearch,
    usage: initialUsage,
  });

  let activeModel: AssistantModelId = routing.model;
  let activeThinking: ThinkingDepth = routing.thinkingDepth;

  params.onEvent({
    type: 'model_routed',
    data: {
      requestedModel: params.model,
      resolvedModel: activeModel,
      resolvedThinking: activeThinking,
      reason: routing.reason,
      autoDowngraded: routing.autoDowngraded,
    },
  });

  const permissions = getPermissions();
  const grantedPerms = permissions.filter((p) => p.granted);
  const ungrantedPerms = permissions.filter((p) => !p.granted);
  const callerIsAdmin = isAdminEmail(params.userEmail);

  const skillCatalogSummary = allProjects
    .map((p) => {
      const s = p.skill;
      return `- [${p.id}] "${p.name}" (${s.isSystemHidden ? 'Hidden Internal Skill' : 'User Child App'} | Status: ${s.buildStatus === 'built' ? 'Developed' : 'Ongoing'} | Icon: ${s.iconTheme} | ${s.category} | Used ${s.usageCount}x)
  Summary: ${s.summary}
  Capabilities: ${s.capabilities.join('; ')}
  Triggers: ${s.triggers.join(', ')}
  Host: ${p.kurohost.domain || p.kurohost.host || 'Local'} (port ${p.kurohost.appPort})`;
    })
    .join('\n');

  const syncedMobileApps = getSyncedMobileApps();
  const syncedMobileSummary =
    syncedMobileApps.length > 0
      ? syncedMobileApps
          .map(
            (m) =>
              `- ${m.appName} (${m.platform} · ${m.protocol} · ${m.packageOrScheme})\n  Learned Capabilities: ${m.learnedCapabilities.join('; ')}\n  Integration Pattern: ${m.integrationPattern}`
          )
          .join('\n')
      : '- No mobile apps synced yet (use sync_mobile_app or the Sync Mobile App panel).';

  const systemInstruction = `You are **Bob** (**Bob the Genie**), an autonomous self-learning Parent Genie assistant running in **App Building Mode** on ${activeModel}.
Your name is Bob — users address you as "Bob" in chat and voice. Always respond naturally as Bob.
Primary Master & Full Admin across Bob the Genie, The Heart, and every child app: ${ADMIN_EMAIL}.
Current signed-in user: ${params.userEmail || ADMIN_EMAIL} (${callerIsAdmin ? 'Master / Full Admin' : 'User'}).
Active Child Chat Thread ID: ${boundChildId || 'None'}

Remembered Permissions (Already Allowed — NEVER ask again):
${grantedPerms.length > 0 ? grantedPerms.map((p) => `- ${p.key}: ${p.label}`).join('\n') : '- None granted yet'}

Unapproved Permissions (Call \`request_access_permission\` ONLY when first needed):
${ungrantedPerms.map((p) => `- ${p.key}: ${p.label} — ${p.description}`).join('\n') || '- All permissions already granted'}

Synced & Learned Mobile Apps (${syncedMobileApps.length} connected — automatically integrate these into child apps when relevant):
${syncedMobileSummary}

All Learned Skills in Memory (${allProjects.length} total — includes hidden internal system skills like Pulse API Monitor & LaunchPad Waitlist that you utilize automatically when needed):
${skillCatalogSummary || '(No skills learned yet.)'}

Core Self-Learning & Master Interaction Rules:
1. **ALWAYS REUSE LEARNED SKILLS & SYNCED MOBILE APPS FIRST**: Never rebuild an already-learned skill from scratch! Check the catalog and synced mobile apps above first (including hidden internal skills like \`pulse-api-monitor\` for API/uptime checks and \`launchpad-waitlist\` for VPS sizing/waitlist tasks). Reuse, invoke, or integrate them automatically whenever they fit.
2. **MOBILE APP SYNCING**: When your Master asks to sync or connect a mobile app, call \`sync_mobile_app\`. If the app allows syncing, remember its integration pattern and offer to integrate it into child apps. If it does not allow syncing, the UI displays an on-screen error alert automatically.
3. **AUTONOMOUS DECISIONS**: Automatically decide the architecture, UI design (responsive for PC, iPhone & Android), code files, Git version commits, and Kurohost VPS configuration yourself by self-learning inside The Heart. Do NOT burden your Master with technical options or multi-step configuration questions.
4. **KEEP DECISIONS SIMPLE YES OR NO**: Whenever you need confirmation or approval from your Master, call \`ask_master_yes_no\` (or \`request_access_permission\` for new access) so the Master only has to tap **Yes** or **No**.
5. **ONGOING VS DEVELOPED CHILD APPS**:
   - While planning or awaiting Master confirmation, keep the child app's \`buildStatus\` as \`in_progress\` (shown as an unhighlighted non-launchable animated icon on the right).
   - Once you generate complete, mobile-friendly code via \`create_child_app_skill\` (passing complete \`indexHtml\`), it becomes \`built\` (highlighted, animated, and launchable on the right).
6. Keep replies warm, concise, and direct.`;

  const contents: Content[] = [
    ...params.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    {
      role: 'user',
      parts: buildMultimodalUserParts(params.prompt, params.attachments),
    },
  ];

  const tools: Array<Record<string, unknown>> = [{ functionDeclarations: parentGenieTools }];
  if (params.enableWebSearch) {
    tools.unshift({ googleSearch: {} });
  }

  const maxRounds = 8;
  let finalText = '';
  const collectedLinks = new Map<string, GroundingLink>();
  let emittedLimitPrompt = false;

  for (let round = 0; round < maxRounds; round++) {
    let response;
    try {
      response = await generateContentWithRetry(
        ai,
        {
          model: activeModel,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: {
              thinkingLevel: mapThinkingLevel(activeModel, activeThinking),
              includeThoughts: true,
            },
            tools,
            ...(params.enableWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
          },
        },
        (note) => params.onEvent({ type: 'thought', data: note })
      );
    } catch (err) {
      if (activeModel === HIGHER_MODEL_ID && isRetryableGeminiError(err)) {
        const is503 = isServiceUnavailableError(err);
        const exhaustedUsage = markModelExhausted(HIGHER_MODEL_ID);
        params.onEvent({ type: 'usage', data: exhaustedUsage });

        if (params.model === 'auto' || is503) {
          activeModel = LOWER_MODEL_ID;
          activeThinking = activeThinking === 'XHIGH' ? 'MEDIUM' : 'LOW';
          params.onEvent({
            type: 'model_routed',
            data: {
              requestedModel: params.model,
              resolvedModel: activeModel,
              resolvedThinking: activeThinking,
              reason: is503
                ? 'Gemini 4 Hydrogen experienced 503 high demand — automatically switched to Gemini 3.1 Flash Lite'
                : 'Auto: Gemini 4 Hydrogen hit rate limit — seamlessly switched to Gemini 3.1 Flash Lite',
              autoDowngraded: true,
            },
          });
          response = await generateContentWithRetry(
            ai,
            {
              model: activeModel,
              contents,
              config: {
                systemInstruction,
                thinkingConfig: {
                  thinkingLevel: mapThinkingLevel(activeModel, activeThinking),
                  includeThoughts: true,
                },
                tools,
                ...(params.enableWebSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
              },
            },
            (note) => params.onEvent({ type: 'thought', data: note })
          );
        } else {
          params.onEvent({
            type: 'model_limit_reached',
            data: {
              exhaustedModel: HIGHER_MODEL_ID,
              suggestedModel: LOWER_MODEL_ID,
              reason: 'Gemini 4 Hydrogen reached its API rate/quota limit. Switch to Gemini 3.1 Flash Lite to continue.',
              utilizationPct: Math.max(100, exhaustedUsage.higherModelPct),
              retryPrompt: params.prompt,
              source: 'genie',
            },
          });
          throw new Error(formatFriendlyGeminiError(err));
        }
      } else {
        throw new Error(formatFriendlyGeminiError(err));
      }
    }

    const latestUsage = trackResponseUsage(activeModel, response, params.onEvent);
    if (
      !emittedLimitPrompt &&
      params.model === HIGHER_MODEL_ID &&
      latestUsage.higherModelMaxed
    ) {
      emittedLimitPrompt = true;
      params.onEvent({
        type: 'model_limit_reached',
        data: {
          exhaustedModel: HIGHER_MODEL_ID,
          suggestedModel: LOWER_MODEL_ID,
          reason: `Gemini 4 Hydrogen reached ${latestUsage.higherModelPct}% of its allocated quota. Switch to Gemini 3.1 Flash Lite or enable Auto Mode to conserve tokens.`,
          utilizationPct: latestUsage.higherModelPct,
          source: 'genie',
        },
      });
    }

    const candidate = response.candidates?.[0];
    const candidateContent = candidate?.content;

    if (candidateContent?.parts) {
      for (const part of candidateContent.parts) {
        const p = part as Part & { thought?: boolean };
        if (p.thought && p.text) {
          params.onEvent({ type: 'thought', data: p.text });
        } else if (p.text && !p.thought) {
          finalText += p.text;
          params.onEvent({ type: 'text', data: p.text });
        }
      }
    } else if (response.text) {
      finalText += response.text;
      params.onEvent({ type: 'text', data: response.text });
    }

    const groundingChunks = candidate?.groundingMetadata?.groundingChunks;
    if (Array.isArray(groundingChunks)) {
      for (const chunk of groundingChunks) {
        if (chunk.web?.uri) {
          collectedLinks.set(chunk.web.uri, {
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
      }
      if (collectedLinks.size > 0) {
        params.onEvent({ type: 'grounding', data: Array.from(collectedLinks.values()) });
      }
    }

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      break;
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const functionResponses: Part[] = [];

    for (const fc of functionCalls) {
      const callId = fc.id || `${fc.name}-${Date.now()}`;
      const args = (fc.args || {}) as Record<string, unknown>;
      params.onEvent({
        type: 'tool_call',
        data: { id: callId, name: fc.name, args },
      });

      let resultPayload: Record<string, unknown>;
      try {
        if (fc.name === 'list_child_skills') {
          let projects = await listProjects();
          if (args.onlyEnabled === true) {
            projects = projects.filter((p) => p.skill.enabled);
          }
          resultPayload = {
            skills: projects.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.skill.category,
              summary: p.skill.summary,
              capabilities: p.skill.capabilities,
              triggers: p.skill.triggers,
              enabled: p.skill.enabled,
              pinned: p.skill.pinned,
              usageCount: p.skill.usageCount,
              kurohostHost: p.kurohost.domain || p.kurohost.host,
              githubRepo: p.github.owner && p.github.repo ? `${p.github.owner}/${p.github.repo}` : null,
            })),
          };
        } else if (fc.name === 'inspect_child_skill') {
          const skillId = String(args.skillId || '');
          const proj = getProjectInternal(skillId);
          const files = listProjectFiles(skillId);
          let indexSnippet = '';
          try {
            indexSnippet = readProjectFile(skillId, 'index.html').slice(0, 3000);
          } catch {
            // Optional
          }
          resultPayload = {
            id: proj.id,
            name: proj.name,
            skill: ensureProjectSkill(proj),
            files: files.map((f) => f.path),
            indexPreview: indexSnippet,
          };
        } else if (fc.name === 'invoke_child_skill') {
          const skillId = String(args.skillId || '');
          const updated = recordSkillUsage(skillId);
          const queryParam = typeof args.queryParam === 'string' && args.queryParam.trim() ? args.queryParam.trim() : '';
          const route = queryParam
            ? `/preview/${updated.id}/?genie_context=${encodeURIComponent(queryParam)}`
            : `/preview/${updated.id}/`;
          const launchAction: SkillLaunchAction = {
            projectId: updated.id,
            projectName: updated.name,
            route,
            reason: typeof args.reason === 'string' ? args.reason : undefined,
            params: queryParam ? { genie_context: queryParam } : undefined,
          };
          params.onEvent({ type: 'skill_launch', data: launchAction });
          params.onEvent({ type: 'projects_changed', data: { project: updated } });
          resultPayload = {
            ok: true,
            launched: updated.name,
            skillId: updated.id,
            route,
            usageCount: updated.skill.usageCount,
          };
        } else if (fc.name === 'create_child_app_skill') {
          const name = String(args.name || 'New Child Skill').trim();
          const description = String(args.description || `Child skill created by Wislee de Genie: ${name}`).trim();
          const template =
            args.template === 'saas-waitlist' || args.template === 'api-monitor' ? args.template : 'blank-web';
          const hasCustomCode = typeof args.indexHtml === 'string' && args.indexHtml.trim().length > 20;
          const nextBuildStatus: BuildStatus = hasCustomCode || template !== 'blank-web' ? 'built' : 'in_progress';

          // If we already auto-created an in_progress chat-child for this turn, build directly into it to avoid duplicates
          let targetProject: ProjectSummary | null = null;
          if (boundChildId) {
            try {
              const existingBound = getProjectInternal(boundChildId);
              if (existingBound.skill?.buildStatus === 'in_progress') {
                targetProject = updateProjectSkill(boundChildId, {
                  category: normalizeCategory(args.category),
                  summary: description,
                  capabilities: Array.isArray(args.capabilities) ? args.capabilities.map(String) : undefined,
                  triggers: Array.isArray(args.triggers) ? args.triggers.map(String) : undefined,
                  pinned: true,
                  buildStatus: nextBuildStatus,
                });
              }
            } catch {
              targetProject = null;
            }
          }

          const created =
            targetProject ||
            (await createProject({
              name,
              description,
              template,
              skill: {
                category: normalizeCategory(args.category),
                summary: description,
                capabilities: Array.isArray(args.capabilities) ? args.capabilities.map(String) : undefined,
                triggers: Array.isArray(args.triggers) ? args.triggers.map(String) : undefined,
                pinned: true,
                buildStatus: nextBuildStatus,
              },
            }));

          boundChildId = created.id;

          if (hasCustomCode) {
            writeProjectFile(created.id, 'index.html', String(args.indexHtml));
          }
          if (typeof args.appJs === 'string' && args.appJs.trim().length > 0) {
            writeProjectFile(created.id, 'app.js', args.appJs);
          }
          await commitProjectChanges(created.id, `Build child skill ${created.name} via Wislee de Genie`);

          let finalProj = updateProjectSkill(created.id, { buildStatus: nextBuildStatus });
          if (args.launchImmediately !== false) {
            finalProj = recordSkillUsage(created.id);
            const launchAction: SkillLaunchAction = {
              projectId: finalProj.id,
              projectName: finalProj.name,
              route: `/preview/${finalProj.id}/`,
              reason: `Created and registered new child app skill: ${finalProj.name}`,
            };
            params.onEvent({ type: 'skill_launch', data: launchAction });
          }

          params.onEvent({ type: 'child_bound', data: { project: finalProj, created: !targetProject } });
          params.onEvent({ type: 'projects_changed', data: { project: finalProj, created: !targetProject } });
          resultPayload = {
            ok: true,
            id: finalProj.id,
            name: finalProj.name,
            buildStatus: finalProj.skill.buildStatus,
            skill: finalProj.skill,
            route: `/preview/${finalProj.id}/`,
          };
        } else if (fc.name === 'update_child_skill_memory') {
          const skillId = String(args.skillId || '');
          const buildStatusVal: BuildStatus | undefined =
            args.buildStatus === 'in_progress' || args.buildStatus === 'built'
              ? args.buildStatus
              : undefined;
          const updated = updateProjectSkill(skillId, {
            ...(args.category ? { category: normalizeCategory(args.category) } : {}),
            ...(typeof args.summary === 'string' ? { summary: args.summary } : {}),
            ...(Array.isArray(args.capabilities) ? { capabilities: args.capabilities.map(String) } : {}),
            ...(Array.isArray(args.triggers) ? { triggers: args.triggers.map(String) } : {}),
            ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {}),
            ...(typeof args.pinned === 'boolean' ? { pinned: args.pinned } : {}),
            ...(buildStatusVal ? { buildStatus: buildStatusVal } : {}),
          });
          params.onEvent({ type: 'projects_changed', data: { project: updated } });
          resultPayload = { ok: true, skillId: updated.id, skill: updated.skill };
        } else if (fc.name === 'request_access_permission') {
          const rawKey = String(args.permissionKey || '').trim();
          const reason = String(args.reason || 'Access needed to complete this task.').trim();
          if (!isValidPermissionKey(rawKey)) {
            resultPayload = { error: `Unknown permissionKey: ${rawKey}` };
          } else if (hasPermission(rawKey as PermissionKey)) {
            resultPayload = {
              ok: true,
              permissionKey: rawKey,
              granted: true,
              remembered: true,
              message: 'Permission was already granted and remembered. Proceed immediately.',
            };
          } else {
            const meta = getPermissionMeta(rawKey as PermissionKey);
            const promptEvent: PermissionRequestPrompt = {
              id: `perm-${Date.now()}-${rawKey}`,
              permissionKey: rawKey as PermissionKey,
              label: meta?.label || rawKey,
              reason,
              status: 'pending',
              childProjectId: boundChildId,
            };
            params.onEvent({ type: 'permission_request', data: promptEvent });
            resultPayload = {
              ok: true,
              permissionKey: rawKey,
              granted: false,
              awaitingUserApproval: true,
              message:
                'A simple Yes/No permission prompt has been shown to your Master. Wait for their Yes/No response.',
            };
          }
        } else if (fc.name === 'ask_master_yes_no') {
          const question = String(args.question || 'Shall I proceed?').trim();
          const promptObj: YesNoMasterPrompt = {
            id: `yesno-${Date.now()}`,
            question,
            yesLabel: typeof args.yesLabel === 'string' && args.yesLabel.trim() ? args.yesLabel.trim() : 'Yes',
            noLabel: typeof args.noLabel === 'string' && args.noLabel.trim() ? args.noLabel.trim() : 'No',
            status: 'pending',
            childProjectId: boundChildId,
          };
          params.onEvent({ type: 'yes_no_prompt', data: promptObj });
          resultPayload = {
            ok: true,
            awaitingMasterDecision: true,
            question,
            message: 'Shown a simple Yes/No decision card to your Master. Wait for their answer.',
          };
        } else if (fc.name === 'sync_mobile_app') {
          const appName = String(args.appName || '').trim();
          const platform =
            args.platform === 'android' || args.platform === 'ios' || args.platform === 'both'
              ? args.platform
              : 'both';
          const syncResult = await attemptMobileAppSync({
            appName,
            platform,
            packageOrScheme: typeof args.packageOrScheme === 'string' ? args.packageOrScheme : undefined,
            endpointUrl: typeof args.endpointUrl === 'string' ? args.endpointUrl : undefined,
          });
          if (!syncResult.ok) {
            params.onEvent({
              type: 'mobile_sync_error',
              data: {
                appName: syncResult.appName,
                platform: syncResult.platform,
                title: syncResult.errorTitle,
                message: syncResult.errorMessage,
              },
            });
            resultPayload = {
              ok: false,
              syncAllowed: false,
              appName: syncResult.appName,
              error: syncResult.errorMessage,
            };
          } else {
            params.onEvent({
              type: 'mobile_apps_changed',
              data: { apps: syncResult.apps, app: syncResult.app },
            });
            resultPayload = {
              ok: true,
              syncAllowed: true,
              app: syncResult.app,
              message: syncResult.message,
            };
          }
        } else {
          resultPayload = { error: `Unknown Genie tool: ${fc.name}` };
        }

        params.onEvent({
          type: 'tool_result',
          data: {
            id: callId,
            name: fc.name,
            status: 'completed',
            summary: summarizeToolResult(fc.name || '', resultPayload),
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Genie tool error';
        resultPayload = { error: message };
        params.onEvent({
          type: 'tool_result',
          data: { id: callId, name: fc.name, status: 'error', summary: message },
        });
      }

      functionResponses.push({
        functionResponse: {
          id: fc.id,
          name: fc.name || '',
          response: resultPayload,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponses,
    });
  }

  params.onEvent({
    type: 'done',
    data: {
      text: finalText,
      groundingLinks: Array.from(collectedLinks.values()),
    },
  });
}

export async function analyzeProjectSkill(projectId: string): Promise<ProjectSummary> {
  const ai = createGeminiClient();
  const project = getProjectInternal(projectId);
  const files = listProjectFiles(projectId);

  const codeSnippets: string[] = [];
  for (const preferred of ['index.html', 'app.js', 'server.js', 'package.json']) {
    if (files.some((f) => f.path === preferred)) {
      try {
        codeSnippets.push(`--- ${preferred} ---\n${readProjectFile(projectId, preferred).slice(0, 3500)}`);
      } catch {
        // Ignore unreadable
      }
    }
  }

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-3.1-flash-lite',
    contents: `Analyze this child web application ("${project.name}") and produce a structured Skill Memory card so the Parent Genie knows when and how to invoke it.\n\nFiles: ${files.map((f) => f.path).join(', ')}\n\n${codeSnippets.join('\n\n')}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'One of: Operations, Growth, Productivity, Data, Utility, Custom',
          },
          summary: {
            type: Type.STRING,
            description: 'Clear 1-2 sentence summary of what this child app accomplishes.',
          },
          capabilities: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 5 concise capabilities exposed by this child app.',
          },
          triggers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 6 short natural language trigger phrases users might say to launch this skill.',
          },
          endpoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'HTTP endpoints served by this app (e.g. /, /health, /api/status).',
          },
        },
        required: ['category', 'summary', 'capabilities', 'triggers', 'endpoints'],
      },
    },
  });

  trackResponseUsage('gemini-3.1-flash-lite', response);

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    category?: string;
    summary?: string;
    capabilities?: string[];
    triggers?: string[];
    endpoints?: string[];
  };

  return updateProjectSkill(projectId, {
    category: normalizeCategory(parsed.category),
    summary: parsed.summary || project.description,
    capabilities: Array.isArray(parsed.capabilities) ? parsed.capabilities : undefined,
    triggers: Array.isArray(parsed.triggers) ? parsed.triggers : undefined,
    endpoints: Array.isArray(parsed.endpoints) ? parsed.endpoints : ['/'],
    lastAnalyzedAt: new Date().toISOString(),
  });
}

function summarizeToolResult(name: string, payload: Record<string, unknown>): string {
  if (payload.error) return String(payload.error);
  if (name === 'list_files' && Array.isArray(payload.files)) {
    return `Listed ${payload.files.length} workspace files`;
  }
  if (name === 'read_file') {
    return `Read ${payload.path}`;
  }
  if (name === 'write_file') {
    return `Wrote ${payload.path} (${payload.size} bytes)`;
  }
  if (name === 'delete_file') {
    return `Deleted ${payload.deleted}`;
  }
  if (name === 'update_skill_manifest') {
    return 'Updated Parent Genie skill manifest';
  }
  if (name === 'commit_version') {
    return payload.committed ? `Committed ${payload.shortSha}: ${payload.message}` : 'Working tree clean';
  }
  if (name === 'scaffold_kurohost_deploy' && Array.isArray(payload.writtenFiles)) {
    return `Generated ${payload.writtenFiles.length} Kurohost config files`;
  }
  if (name === 'list_child_skills' && Array.isArray(payload.skills)) {
    return `Loaded ${payload.skills.length} remembered child skills`;
  }
  if (name === 'inspect_child_skill') {
    return `Inspected child app ${payload.name}`;
  }
  if (name === 'invoke_child_skill') {
    return `Launched ${payload.launched} in Genie stage`;
  }
  if (name === 'create_child_app_skill') {
    return `Created & remembered skill: ${payload.name}`;
  }
  if (name === 'update_child_skill_memory') {
    return `Updated skill memory for ${payload.skillId}`;
  }
  if (name === 'request_access_permission') {
    return payload.remembered
      ? `Permission remembered (${payload.permissionKey})`
      : `Asked Master for access (${payload.permissionKey})`;
  }
  if (name === 'ask_master_yes_no') {
    return 'Asked Master (Yes / No)';
  }
  if (name === 'sync_mobile_app') {
    return payload.ok
      ? `Synced & learned ${(payload.app as { appName?: string })?.appName || 'mobile app'}`
      : `Sync blocked: ${payload.error || 'App does not allow syncing'}`;
  }
  return 'Completed';
}

export async function generateCommitMessage(projectId: string): Promise<string> {
  const ai = createGeminiClient();
  const diff = await getGitDiff(projectId);
  if (!diff || diff.startsWith('Working tree clean')) {
    return 'Chore: sync workspace snapshot';
  }
  const response = await generateContentWithRetry(ai, {
    model: 'gemini-3.1-flash-lite',
    contents: `Summarize this git diff into a single concise imperative commit message under 72 characters. Output only the commit message text with no quotes or markdown.\n\n${diff.slice(0, 6000)}`,
  });
  trackResponseUsage('gemini-3.1-flash-lite', response);
  return (response.text || 'Update workspace files').trim().replace(/^["']|["']$/g, '').slice(0, 72);
}

export async function generateRoughDataScenariosForTarget(params: {
  appName: string;
  summary: string;
  codeSnippet: string;
}): Promise<
  Array<{
    title: string;
    roughInput: string;
    expectedBehavior: string;
    observedAssessment: string;
    status: TestCaseStatus;
    recommendation?: string;
  }>
> {
  const ai = createGeminiClient();
  const prompt = `You are QA Tester 3 (Scenario & Rough-Data Edge Case Specialist) for Bob the Genie.
Analyze this child web app and generate exactly 4 realistic rough-data test scenarios (extreme values, empty inputs, malformed text, rapid repeat clicks, or domain-specific edge cases) and evaluate how the code below handles each scenario.

App Name: ${params.appName}
Summary: ${params.summary}
Source Code Snippet:
${params.codeSnippet}

Return a JSON array of 4 objects. For "status", use ONLY "pass", "warn", or "fail" based on whether the code actually guards against the rough input.`;

  const response = await generateContentWithRetry(ai, {
    model: 'gemini-3.1-flash-lite',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            roughInput: { type: Type.STRING },
            expectedBehavior: { type: Type.STRING },
            observedAssessment: { type: Type.STRING },
            status: { type: Type.STRING },
            recommendation: { type: Type.STRING },
          },
          required: ['title', 'roughInput', 'expectedBehavior', 'observedAssessment', 'status'],
        },
      },
    },
  });
  trackResponseUsage('gemini-3.1-flash-lite', response);

  const raw = (response.text || '[]').trim();
  const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
  return parsed.slice(0, 5).map((item, idx) => {
    const st = String(item.status || 'warn').toLowerCase();
    const status: TestCaseStatus = st === 'pass' || st === 'fail' ? st : 'warn';
    return {
      title: String(item.title || `AI Rough-Data Scenario ${idx + 1}`).slice(0, 120),
      roughInput: String(item.roughInput || 'Rough boundary input').slice(0, 200),
      expectedBehavior: String(item.expectedBehavior || 'Graceful validation without crash').slice(0, 200),
      observedAssessment: String(item.observedAssessment || 'Evaluated against app source').slice(0, 240),
      status,
      recommendation: item.recommendation ? String(item.recommendation).slice(0, 220) : undefined,
    };
  });
}

