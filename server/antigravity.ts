import { GoogleGenAI } from '@google/genai';
import {
  getProjectInternal,
  listProjectFiles,
  readProjectFile,
  writeProjectFile,
} from './workspace.ts';

export type AntigravityModelId =
  | 'gemini-3.8-flash'
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

interface AntigravitySessionState {
  interactionId: string;
  environmentId: string;
  model: AntigravityModelId;
  updatedAt: string;
}

const sessionsByProject = new Map<string, AntigravitySessionState>();

function createAntigravityClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is missing. Please configure it in Settings > Secrets.');
  }
  return new GoogleGenAI({ apiKey });
}

export function getAntigravitySession(projectId: string): AntigravitySessionState | null {
  return sessionsByProject.get(projectId) || null;
}

export function resetAntigravitySession(projectId: string): void {
  sessionsByProject.delete(projectId);
}

export function generateAgentsManifest(projectId: string): { path: string; content: string } {
  const project = getProjectInternal(projectId);
  const files = listProjectFiles(projectId);
  const repoLine =
    project.github.owner && project.github.repo
      ? `https://github.com/${project.github.owner}/${project.github.repo} (branch: ${project.github.branch || 'main'})`
      : 'Local Git repository (configure GitHub target in Wislee de Genie — The Heart)';

  const content = `# AGENTS.md — ${project.name}

## Project Overview
- **Project ID:** \`${project.id}\`
- **Framework:** ${project.framework}
- **Entry File:** \`${project.entryFile}\`
- **Description:** ${project.description}

## Infrastructure & Hosting Topology
- **Version Control (GitHub):** ${repoLine}
- **Host Server (Kurohost VPS):** \`${project.kurohost.hostAlias || 'wizzgames-server'}\` (\`${project.kurohost.host || '103.207.183.21'}\`)
  - **SSH User / Port:** \`${project.kurohost.sshUser || 'root'}\` on port \`${project.kurohost.sshPort || 22}\`
  - **App Directory:** \`${project.kurohost.appDir}\`
  - **Process Manager:** \`${project.kurohost.processManager}\` (listen port \`${project.kurohost.appPort}\`)
- **Cloud Persistence:** Firebase Firestore + Google Authentication (configured in Wislee de Genie)

## Workspace Files
${files.map((f) => `- \`${f.path}\` (${f.size} bytes)`).join('\n')}

## Agent Conventions
1. Keep all application edits inside \`/workspace/app\` so synced files map cleanly back to the studio workspace.
2. Preserve \`nginx.conf\`, \`ecosystem.config.cjs\`, \`Dockerfile\`, and \`setup-kurohost.sh\` compatibility with Kurohost VPS.
3. Never hardcode API keys, SSH private keys, or GitHub tokens inside tracked source files.
`;

  writeProjectFile(projectId, '.agents/AGENTS.md', content);
  return { path: '.agents/AGENTS.md', content };
}

export type AntigravityStreamEvent = (event: {
  type:
    | 'session'
    | 'thought'
    | 'tool_call'
    | 'tool_result'
    | 'text'
    | 'done'
    | 'error';
  data: unknown;
}) => void;

const ALLOWED_ANTIGRAVITY_MODELS = new Set<AntigravityModelId>([
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

export async function runAntigravityTurn(params: {
  projectId: string;
  prompt: string;
  model?: string;
  resetSandbox?: boolean;
  onEvent: AntigravityStreamEvent;
}): Promise<void> {
  const ai = createAntigravityClient();
  const project = getProjectInternal(params.projectId);

  const selectedModel: AntigravityModelId = ALLOWED_ANTIGRAVITY_MODELS.has(
    params.model as AntigravityModelId
  )
    ? (params.model as AntigravityModelId)
    : 'gemini-3.8-flash';

  if (params.resetSandbox) {
    sessionsByProject.delete(params.projectId);
  }

  const existingSession = sessionsByProject.get(params.projectId);

  // Build inline workspace sources when provisioning a fresh sandbox
  let environmentParam: string | { type: 'remote'; sources: Array<{ type: 'inline'; target: string; content: string }> };

  if (existingSession?.environmentId) {
    environmentParam = existingSession.environmentId;
  } else {
    const manifest = generateAgentsManifest(params.projectId);
    const workspaceFiles = listProjectFiles(params.projectId).slice(0, 25);
    const sources: Array<{ type: 'inline'; target: string; content: string }> = [
      {
        type: 'inline',
        target: '/workspace/app/.agents/AGENTS.md',
        content: manifest.content,
      },
    ];

    for (const entry of workspaceFiles) {
      if (entry.path === '.agents/AGENTS.md' || entry.size > 120_000) continue;
      try {
        const content = readProjectFile(params.projectId, entry.path);
        sources.push({
          type: 'inline',
          target: `/workspace/app/${entry.path}`,
          content,
        });
      } catch {
        // Skip unreadable files
      }
    }

    environmentParam = {
      type: 'remote',
      sources,
    };
  }

  const promptWithContext = existingSession
    ? `Master's next directive:\n${params.prompt}`
    : `You are Genie, the Master's autonomous supercomputer architect running inside the Antigravity sandbox. Address the user concisely as Master.\nProject "${project.name}" is mounted in /workspace/app (see /workspace/app/.agents/AGENTS.md).\n\nMaster's directive:\n${params.prompt}`;

  // Use server-defined agent, environment, and agent_config (never raw client body)
  const stream = await ai.interactions.create(
    {
      agent: 'antigravity-preview-09-2026',
      input: promptWithContext,
      environment: environmentParam as never,
      ...(existingSession?.interactionId
        ? { previous_interaction_id: existingSession.interactionId }
        : {}),
      agent_config: {
        type: 'antigravity',
        model: selectedModel,
      },
      stream: true,
    },
    { timeout: 300_000 }
  );

  let fullText = '';
  let latestInteractionId = existingSession?.interactionId || '';
  let latestEnvironmentId = existingSession?.environmentId || '';

  for await (const rawEvent of stream as AsyncIterable<Record<string, unknown>>) {
    const eventType = String(rawEvent.event_type || '');

    if (eventType === 'step.delta') {
      const delta = (rawEvent.delta || {}) as Record<string, unknown>;
      const deltaType = String(delta.type || '');
      if (deltaType === 'text' && typeof delta.text === 'string') {
        fullText += delta.text;
        params.onEvent({ type: 'text', data: delta.text });
      } else if (deltaType === 'thought_summary' && typeof delta.text === 'string') {
        params.onEvent({ type: 'thought', data: delta.text });
      } else if (deltaType === 'code_execution_call') {
        params.onEvent({
          type: 'tool_call',
          data: {
            id: String(delta.id || `exec-${Date.now()}`),
            name: 'sandbox_code_execution',
            args: { language: delta.language || 'shell' },
          },
        });
      } else if (deltaType === 'code_execution_result') {
        const resultVal = typeof delta.result === 'string' ? delta.result : 'Executed in sandbox';
        params.onEvent({
          type: 'tool_result',
          data: {
            id: String(delta.call_id || delta.id || `exec-${Date.now()}`),
            name: 'sandbox_code_execution',
            status: 'completed',
            summary: resultVal.slice(0, 140),
          },
        });
      }
    } else if (eventType === 'interaction.completed') {
      const interaction = (rawEvent.interaction || {}) as Record<string, unknown>;
      if (typeof interaction.id === 'string') latestInteractionId = interaction.id;
      if (typeof interaction.environment_id === 'string') {
        latestEnvironmentId = interaction.environment_id;
      }

      // Extract any text from steps if stream deltas missed trailing sections
      if (!fullText && Array.isArray(interaction.steps)) {
        for (const step of interaction.steps as Array<Record<string, unknown>>) {
          if (step.type === 'model_output' && Array.isArray(step.content)) {
            for (const c of step.content as Array<Record<string, unknown>>) {
              if (c.type === 'text' && typeof c.text === 'string') {
                fullText += c.text;
                params.onEvent({ type: 'text', data: c.text });
              }
            }
          }
        }
      }
    }
  }

  if (latestInteractionId && latestEnvironmentId) {
    const nextState: AntigravitySessionState = {
      interactionId: latestInteractionId,
      environmentId: latestEnvironmentId,
      model: selectedModel,
      updatedAt: new Date().toISOString(),
    };
    sessionsByProject.set(params.projectId, nextState);
    params.onEvent({ type: 'session', data: nextState });
  }

  params.onEvent({
    type: 'done',
    data: {
      text: fullText,
      interactionId: latestInteractionId,
      environmentId: latestEnvironmentId,
    },
  });
}

export async function syncFilesFromAntigravity(projectId: string): Promise<{
  syncedFiles: string[];
  environmentId: string;
}> {
  const session = sessionsByProject.get(projectId);
  if (!session?.environmentId) {
    throw new Error('No active Antigravity sandbox session for this project.');
  }

  const ai = createAntigravityClient();
  const listing = await ai.environments.files.list({
    environment: session.environmentId,
    path: 'workspace/app',
    recursive: true,
  });

  const syncedFiles: string[] = [];
  const entries = listing.files ?? [];

  for (const file of entries) {
    if (file.type === 'directory' || !file.path) continue;
    const cleanedRel = file.path
      .replace(/^\/?workspace\/app\/?/, '')
      .replace(/^\/+/, '');
    if (!cleanedRel || cleanedRel.startsWith('.git/') || cleanedRel.includes('..')) continue;

    const bytes = await ai.environments.files.download({
      environment: session.environmentId,
      path: file.path,
    });
    const textContent = Buffer.from(bytes as Uint8Array).toString('utf-8');
    writeProjectFile(projectId, cleanedRel, textContent);
    syncedFiles.push(cleanedRel);
  }

  return {
    syncedFiles,
    environmentId: session.environmentId,
  };
}
