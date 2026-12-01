import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

export const ADMIN_EMAIL = 'veteran.wislee@gmail.com';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
let cachedProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
      if (parsed.projectId) {
        cachedProjectId = parsed.projectId;
        return cachedProjectId;
      }
    }
  } catch {
    // Fallback below
  }
  cachedProjectId = process.env.FIREBASE_PROJECT_ID || '';
  return cachedProjectId;
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public keys (HTTP ${res.status}).`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  const certs = (await res.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAt: Date.now() + ttlMs,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const raw = Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf-8');
  return JSON.parse(raw) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isAdmin: boolean;
}

export interface MasterSsoSubsystemStatus {
  id: string;
  label: string;
  authenticated: boolean;
  role: 'admin' | 'member';
  detail: string;
}

export interface MasterSsoSessionPublic {
  active: boolean;
  uid: string | null;
  email: string | null;
  name: string | null;
  isAdmin: boolean;
  role: 'admin' | 'member' | 'guest';
  workspaceConnected: boolean;
  verifiedAt: string | null;
  expiresAt: string | null;
  subsystems: MasterSsoSubsystemStatus[];
}

interface InternalMasterSsoSession {
  user: VerifiedFirebaseUser;
  workspaceAccessToken: string | null;
  workspaceTokenExpiresAt: number | null;
  verifiedAt: number;
  expiresAt: number;
}

const MASTER_SSO_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours for Master SSO session
const WORKSPACE_TOKEN_TTL_MS = 55 * 60 * 1000; // 55 minutes for Google OAuth access token

// Strictly in-memory server-side Master SSO state (never written to disk)
let activeMasterSession: InternalMasterSsoSession | null = null;

function isMasterSessionValid(session: InternalMasterSsoSession | null): session is InternalMasterSsoSession {
  if (!session) return false;
  return Date.now() < session.expiresAt;
}

function isWorkspaceTokenValid(session: InternalMasterSsoSession | null): boolean {
  if (!session || !session.workspaceAccessToken || !session.workspaceTokenExpiresAt) {
    return false;
  }
  return Date.now() < session.workspaceTokenExpiresAt;
}

export function buildMasterSsoSubsystems(
  user: VerifiedFirebaseUser | null,
  workspaceConnected: boolean
): MasterSsoSubsystemStatus[] {
  const authed = Boolean(user);
  const role: 'admin' | 'member' = user?.isAdmin ? 'admin' : 'member';
  return [
    {
      id: 'genie-hub',
      label: 'Genie Hub & Multimodal Chat',
      authenticated: authed,
      role,
      detail: authed ? 'Master SSO active for Parent & Child Genie chat' : 'Awaiting Master Sign-In',
    },
    {
      id: 'child-apps',
      label: 'Child Apps & Live Previews',
      authenticated: authed,
      role,
      detail: authed ? 'window.BOB_MASTER_SSO auto-injected into all child apps' : 'Awaiting Master Sign-In',
    },
    {
      id: 'the-kidney',
      label: 'Tester (Unified 3-Tester Suite)',
      authenticated: authed,
      role,
      detail: authed ? 'Scenario, Integrated & Stress Testers authorized' : 'Awaiting Master Sign-In',
    },
    {
      id: 'the-heart',
      label: 'The Heart & Builder Internals',
      authenticated: Boolean(user?.isAdmin),
      role,
      detail: user?.isAdmin ? 'Full Master Admin access to The Heart' : 'Admin privilege required',
    },
    {
      id: 'heart-repo',
      label: 'Heart GitHub Repo & Child Exports',
      authenticated: authed,
      role,
      detail: user?.isAdmin
        ? 'Master Admin repo push, publish & export approvals active'
        : 'Child export request & workspace access active',
    },
    {
      id: 'dhan-trading',
      label: 'DhanHQ v2 Trading Desk',
      authenticated: Boolean(user?.isAdmin),
      role,
      detail: user?.isAdmin ? 'Master Admin DhanHQ v2 portfolio & orders unlocked' : 'Admin privilege required',
    },
    {
      id: 'genie-dns',
      label: 'Genie DNS & DuckDNS Bridge',
      authenticated: authed,
      role,
      detail: authed ? 'Authoritative DNS, DoH & DuckDNS URL controls active' : 'Awaiting Master Sign-In',
    },
    {
      id: 'audit-cache',
      label: 'Audit, Cache & Auto-Checkpoints',
      authenticated: authed,
      role,
      detail: authed ? 'Audit trail, cache purge & checkpoint restore active' : 'Awaiting Master Sign-In',
    },
    {
      id: 'google-workspace',
      label: 'Google Workspace (Gmail, Calendar & Tasks)',
      authenticated: authed && workspaceConnected,
      role,
      detail:
        authed && workspaceConnected
          ? 'OAuth scopes active in memory for Gmail, Calendar & Tasks'
          : authed
            ? 'Master Identity verified (OAuth Workspace scope ready to refresh)'
            : 'Awaiting Master Sign-In',
    },
  ];
}

export function establishOrSyncMasterSsoSession(
  user: VerifiedFirebaseUser,
  workspaceAccessToken?: string | null
): {
  session: MasterSsoSessionPublic;
  restoredWorkspaceAccessToken: string | null;
} {
  const now = Date.now();
  const existingForSameUser =
    activeMasterSession && activeMasterSession.user.uid === user.uid && isMasterSessionValid(activeMasterSession)
      ? activeMasterSession
      : null;

  let nextWorkspaceToken = existingForSameUser && isWorkspaceTokenValid(existingForSameUser)
    ? existingForSameUser.workspaceAccessToken
    : null;
  let nextWorkspaceExpiresAt = existingForSameUser && isWorkspaceTokenValid(existingForSameUser)
    ? existingForSameUser.workspaceTokenExpiresAt
    : null;

  if (typeof workspaceAccessToken === 'string' && workspaceAccessToken.trim().length > 0) {
    nextWorkspaceToken = workspaceAccessToken.trim();
    nextWorkspaceExpiresAt = now + WORKSPACE_TOKEN_TTL_MS;
  }

  activeMasterSession = {
    user,
    workspaceAccessToken: nextWorkspaceToken,
    workspaceTokenExpiresAt: nextWorkspaceExpiresAt,
    verifiedAt: existingForSameUser?.verifiedAt || now,
    expiresAt: now + MASTER_SSO_TTL_MS,
  };

  return {
    session: getMasterSsoPublicStatus(user),
    restoredWorkspaceAccessToken: nextWorkspaceToken,
  };
}

export function clearMasterSsoSession(): void {
  activeMasterSession = null;
}

export function getActiveMasterSsoUser(): VerifiedFirebaseUser | null {
  if (!isMasterSessionValid(activeMasterSession)) {
    activeMasterSession = null;
    return null;
  }
  return activeMasterSession.user;
}

export function getMasterSsoPublicStatus(overrideUser?: VerifiedFirebaseUser | null): MasterSsoSessionPublic {
  const validSession = isMasterSessionValid(activeMasterSession) ? activeMasterSession : null;
  const user = overrideUser || validSession?.user || null;
  const workspaceConnected = isWorkspaceTokenValid(validSession);

  if (!user) {
    return {
      active: false,
      uid: null,
      email: null,
      name: null,
      isAdmin: false,
      role: 'guest',
      workspaceConnected: false,
      verifiedAt: null,
      expiresAt: null,
      subsystems: buildMasterSsoSubsystems(null, false),
    };
  }

  return {
    active: true,
    uid: user.uid,
    email: user.email,
    name: user.name,
    isAdmin: user.isAdmin,
    role: user.isAdmin ? 'admin' : 'member',
    workspaceConnected,
    verifiedAt: validSession ? new Date(validSession.verifiedAt).toISOString() : new Date().toISOString(),
    expiresAt: validSession
      ? new Date(validSession.expiresAt).toISOString()
      : new Date(Date.now() + MASTER_SSO_TTL_MS).toISOString(),
    subsystems: buildMasterSsoSubsystems(user, workspaceConnected),
  };
}

/**
 * Cryptographically verifies a Firebase Auth ID Token (RS256) against Google's
 * official securetoken X.509 public certificates without requiring a service account key.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  }>(payloadB64);

  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);

  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Authentication token missing subject.');
  }
  if (!payload.exp || payload.exp < nowSec - 30) {
    throw new Error('Authentication token has expired. Please refresh and try again.');
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued-at timestamp is invalid.');
  }
  if (projectId) {
    const expectedIss = `https://securetoken.google.com/${projectId}`;
    if (payload.aud !== projectId || payload.iss !== expectedIss) {
      throw new Error('Authentication token audience or issuer does not match this project.');
    }
  }

  let certs = await fetchGooglePublicCerts();
  let certPem = certs[header.kid];
  if (!certPem) {
    // Force refresh once in case Google rotated keys
    certCache = null;
    certs = await fetchGooglePublicCerts();
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Authentication token signing key not recognized.');
  }

  const signedContent = Buffer.from(`${headerB64}.${payloadB64}`, 'utf-8');
  const signature = decodeBase64UrlBuffer(sigB64);
  const valid = crypto.verify('RSA-SHA256', signedContent, certPem, signature);
  if (!valid) {
    throw new Error('Authentication token signature verification failed.');
  }

  const email = (payload.email || '').trim().toLowerCase();
  const emailVerified = Boolean(payload.email_verified);
  const isAdmin = email === ADMIN_EMAIL && emailVerified;

  const verifiedUser: VerifiedFirebaseUser = {
    uid: payload.sub,
    email,
    emailVerified,
    name: (payload.name || email.split('@')[0] || 'User').slice(0, 120),
    isAdmin,
  };

  // Automatically keep the server-side Master SSO session synchronized on any valid token check
  establishOrSyncMasterSsoSession(verifiedUser);

  return verifiedUser;
}

export async function getVerifiedRequestUser(req: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return await verifyFirebaseIdToken(token);
    }
  }
  // Fall back to the active verified Master SSO session so internal tabs & child apps never need a second login
  return getActiveMasterSsoUser();
}

export async function requireVerifiedUser(req: Request): Promise<VerifiedFirebaseUser> {
  const user = await getVerifiedRequestUser(req);
  if (!user) {
    const err = new Error('Master Sign-In required. Please sign in once with Bob the Genie Master SSO.');
    (err as Error & { statusCode?: number }).statusCode = 401;
    throw err;
  }
  return user;
}

export async function requireVerifiedAdmin(req: Request): Promise<VerifiedFirebaseUser> {
  const user = await requireVerifiedUser(req);
  if (!user.isAdmin) {
    const err = new Error(`Master Admin approval required (${ADMIN_EMAIL} only).`);
    (err as Error & { statusCode?: number }).statusCode = 403;
    throw err;
  }
  return user;
}
