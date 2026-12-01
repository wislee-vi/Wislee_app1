import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  AssistantMessage,
  DeployMethod,
  DeployRecord,
  ProcessManager,
  ProjectSummary,
} from '../types/studio';

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned && ID_PATTERN.test(cleaned) ? cleaned : fallback;
}

function clampString(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

function clampPort(val: unknown, fallback: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n) || n < 1 || n > 65535) return fallback;
  return n;
}

function clampDuration(val: unknown): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, 3600000);
}

function coerceProcessManager(val: unknown): ProcessManager {
  return val === 'systemd' || val === 'docker' ? val : 'pm2';
}

function coerceDeployMethod(val: unknown): DeployMethod {
  return val === 'webhook' || val === 'github-actions' ? val : 'ssh-rsync';
}

function coerceDeployStatus(val: unknown): 'success' | 'failed' | 'bundled' {
  return val === 'success' || val === 'failed' ? val : 'bundled';
}

function toIsoString(ts: unknown): string {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

export async function upsertUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: clampString(user.displayName || 'Bob the Genie User', 120),
        email: clampString(user.email, 254),
        photoURL: clampString(user.photoURL || '', 512),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: clampString(user.displayName || 'Bob the Genie User', 120),
        photoURL: clampString(user.photoURL || '', 512),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncProjectToCloud(
  user: User,
  project: ProjectSummary,
  updateScope: 'auto' | 'metadata' | 'github' | 'kurohost' = 'auto'
): Promise<void> {
  if (!user.emailVerified) return;
  const projectId = sanitizeId(project.id);
  const ownerId = sanitizeId(user.uid);
  const path = `projects/${projectId}`;
  const ref = doc(db, 'projects', projectId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: projectId,
        ownerId,
        name: clampString(project.name || projectId, 120),
        description: clampString(project.description, 500),
        framework: clampString(project.framework || 'HTML / Tailwind / Node.js', 100),
        entryFile: clampString(project.entryFile || 'index.html', 200),
        githubOwner: clampString(project.github.owner, 100),
        githubRepo: clampString(project.github.repo, 100),
        githubBranch: clampString(project.github.branch || 'main', 100),
        githubLastRemoteSha: clampString(project.github.lastRemoteSha || '', 64),
        kurohostAlias: clampString(project.kurohost.hostAlias || 'wizzgames-server', 100),
        kurohostHost: clampString(project.kurohost.host || '', 255),
        kurohostSshPort: clampPort(project.kurohost.sshPort, 22),
        kurohostSshUser: clampString(project.kurohost.sshUser || 'root', 64),
        kurohostIdentityFilePath: clampString(project.kurohost.identityFilePath || '', 300),
        kurohostAppDir: clampString(project.kurohost.appDir || `/var/www/${projectId}`, 300),
        kurohostDomain: clampString(project.kurohost.domain || '', 255),
        kurohostAppPort: clampPort(project.kurohost.appPort, 3000),
        kurohostProcessManager: coerceProcessManager(project.kurohost.processManager),
        kurohostDeployMethod: coerceDeployMethod(project.kurohost.deployMethod),
        kurohostDeployWebhookUrl: clampString(project.kurohost.deployWebhookUrl || '', 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    if (updateScope === 'github') {
      await updateDoc(ref, {
        githubOwner: clampString(project.github.owner, 100),
        githubRepo: clampString(project.github.repo, 100),
        githubBranch: clampString(project.github.branch || 'main', 100),
        githubLastRemoteSha: clampString(project.github.lastRemoteSha || '', 64),
        updatedAt: serverTimestamp(),
      });
    } else if (updateScope === 'kurohost') {
      await updateDoc(ref, {
        kurohostAlias: clampString(project.kurohost.hostAlias || 'wizzgames-server', 100),
        kurohostHost: clampString(project.kurohost.host || '', 255),
        kurohostSshPort: clampPort(project.kurohost.sshPort, 22),
        kurohostSshUser: clampString(project.kurohost.sshUser || 'root', 64),
        kurohostIdentityFilePath: clampString(project.kurohost.identityFilePath || '', 300),
        kurohostAppDir: clampString(project.kurohost.appDir || `/var/www/${projectId}`, 300),
        kurohostDomain: clampString(project.kurohost.domain || '', 255),
        kurohostAppPort: clampPort(project.kurohost.appPort, 3000),
        kurohostProcessManager: coerceProcessManager(project.kurohost.processManager),
        kurohostDeployMethod: coerceDeployMethod(project.kurohost.deployMethod),
        kurohostDeployWebhookUrl: clampString(project.kurohost.deployWebhookUrl || '', 500),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: clampString(project.name || projectId, 120),
        description: clampString(project.description, 500),
        framework: clampString(project.framework || 'HTML / Tailwind / Node.js', 100),
        entryFile: clampString(project.entryFile || 'index.html', 200),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProjectFromCloud(projectId: string): Promise<void> {
  const safeId = sanitizeId(projectId);
  const path = `projects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'projects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logDeploymentToCloud(
  user: User,
  project: ProjectSummary,
  record: DeployRecord
): Promise<void> {
  if (!user.emailVerified) return;
  const projectId = sanitizeId(project.id);
  const ownerId = sanitizeId(user.uid);
  const deploymentId = sanitizeId(record.id, `dep-${Date.now()}`);
  const path = `projects/${projectId}/deployments/${deploymentId}`;

  // Ensure parent project doc exists first for Master Gate rule
  await syncProjectToCloud(user, project, 'kurohost');

  try {
    await setDoc(doc(db, 'projects', projectId, 'deployments', deploymentId), {
      id: deploymentId,
      projectId,
      ownerId,
      commitSha: clampString(record.commitSha, 64),
      commitMessage: clampString(record.commitMessage, 240),
      targetHost: clampString(record.targetHost, 255),
      method: coerceDeployMethod(record.method),
      status: coerceDeployStatus(record.status),
      durationMs: clampDuration(record.durationMs),
      summary: clampString(record.summary, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function logChatMessageToCloud(
  user: User,
  project: ProjectSummary,
  message: AssistantMessage
): Promise<void> {
  if (!user.emailVerified || !message.content.trim()) return;
  const projectId = sanitizeId(project.id);
  const ownerId = sanitizeId(user.uid);
  const messageId = sanitizeId(message.id, `msg-${Date.now()}`);
  const path = `projects/${projectId}/messages/${messageId}`;

  await syncProjectToCloud(user, project, 'auto');

  try {
    await setDoc(doc(db, 'projects', projectId, 'messages', messageId), {
      id: messageId,
      projectId,
      ownerId,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: clampString(message.content, 20000),
      model: clampString(message.model || '', 64),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CloudProjectRecord {
  id: string;
  name: string;
  description: string;
  framework: string;
  entryFile: string;
  githubOwner: string;
  githubRepo: string;
  githubBranch: string;
  githubLastRemoteSha: string;
  kurohostAlias: string;
  kurohostHost: string;
  kurohostSshPort: number;
  kurohostSshUser: string;
  kurohostIdentityFilePath: string;
  kurohostAppDir: string;
  kurohostDomain: string;
  kurohostAppPort: number;
  kurohostProcessManager: ProcessManager;
  kurohostDeployMethod: DeployMethod;
  kurohostDeployWebhookUrl: string;
  updatedAt: string;
}

export function subscribeCloudProjects(
  user: User,
  onProjects: (records: CloudProjectRecord[]) => void
): () => void {
  const path = 'projects';
  const q = query(collection(db, path), where('ownerId', '==', user.uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const records: CloudProjectRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          name: String(data.name || d.id),
          description: String(data.description || ''),
          framework: String(data.framework || 'HTML / Tailwind / Node.js'),
          entryFile: String(data.entryFile || 'index.html'),
          githubOwner: String(data.githubOwner || ''),
          githubRepo: String(data.githubRepo || ''),
          githubBranch: String(data.githubBranch || 'main'),
          githubLastRemoteSha: String(data.githubLastRemoteSha || ''),
          kurohostAlias: String(data.kurohostAlias || 'wizzgames-server'),
          kurohostHost: String(data.kurohostHost || ''),
          kurohostSshPort: Number(data.kurohostSshPort || 22),
          kurohostSshUser: String(data.kurohostSshUser || 'root'),
          kurohostIdentityFilePath: String(data.kurohostIdentityFilePath || ''),
          kurohostAppDir: String(data.kurohostAppDir || ''),
          kurohostDomain: String(data.kurohostDomain || ''),
          kurohostAppPort: Number(data.kurohostAppPort || 3000),
          kurohostProcessManager: coerceProcessManager(data.kurohostProcessManager),
          kurohostDeployMethod: coerceDeployMethod(data.kurohostDeployMethod),
          kurohostDeployWebhookUrl: String(data.kurohostDeployWebhookUrl || ''),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      onProjects(records);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeCloudDeployments(
  user: User,
  projectId: string,
  onDeployments: (records: DeployRecord[]) => void
): () => void {
  const safeId = sanitizeId(projectId);
  const path = `projects/${safeId}/deployments`;
  const q = query(
    collection(db, 'projects', safeId, 'deployments'),
    where('ownerId', '==', user.uid),
    where('projectId', '==', safeId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const records: DeployRecord[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            timestamp: toIsoString(data.createdAt),
            commitSha: String(data.commitSha || ''),
            commitMessage: String(data.commitMessage || ''),
            targetHost: String(data.targetHost || ''),
            method: coerceDeployMethod(data.method),
            status: coerceDeployStatus(data.status),
            durationMs: Number(data.durationMs || 0),
            summary: String(data.summary || ''),
          };
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      onDeployments(records);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeCloudMessages(
  user: User,
  projectId: string,
  onMessages: (messages: AssistantMessage[]) => void
): () => void {
  const safeId = sanitizeId(projectId);
  const path = `projects/${safeId}/messages`;
  const q = query(
    collection(db, 'projects', safeId, 'messages'),
    where('ownerId', '==', user.uid),
    where('projectId', '==', safeId)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const msgs: AssistantMessage[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            role: (data.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
            content: String(data.content || ''),
            model: data.model ? (String(data.model) as AssistantMessage['model']) : undefined,
            createdAt: toIsoString(data.createdAt),
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      onMessages(msgs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
