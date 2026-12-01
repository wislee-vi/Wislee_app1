/**
 * Phase 0: Payload-First Security TDD specification for KuroForge Studio Firestore Rules.
 * Verifies all 12 "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 *
 * Run against the Firebase Emulator Suite when testing locally:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read of StudioProject',
    operation: 'get',
    path: '/projects/launchpad-waitlist',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Create Project',
    operation: 'create',
    path: '/projects/unverified-proj',
    auth: { uid: 'user-1', email: 'unverified@example.com', email_verified: false },
    payload: { id: 'unverified-proj', ownerId: 'user-1', name: 'Blocked App' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'PII Cross-User Read on /users/{userId}',
    operation: 'get',
    path: '/users/victim-uid',
    auth: { uid: 'attacker-uid', email: 'attacker@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'User Collection Enumeration (/users list)',
    operation: 'list',
    path: '/users',
    auth: { uid: 'attacker-uid', email: 'attacker@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Project Create',
    operation: 'create',
    path: '/projects/spoofed-proj',
    auth: { uid: 'attacker-uid', email: 'attacker@example.com', email_verified: true },
    payload: { id: 'spoofed-proj', ownerId: 'victim-uid', name: 'Hijacked' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection (isAdmin: true)',
    operation: 'create',
    path: '/projects/shadow-proj',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { id: 'shadow-proj', ownerId: 'user-1', name: 'Shadow', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    path: '/projects/invalid$id!chars',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { id: 'invalid$id!chars', ownerId: 'user-1', name: 'Poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/projects/backdated-proj',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { id: 'backdated-proj', ownerId: 'user-1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable Field Mutation (ownerId)',
    operation: 'update',
    path: '/projects/owned-proj',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { ownerId: 'user-2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning on kurohostSshPort & name length',
    operation: 'update',
    path: '/projects/owned-proj',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { kurohostSshPort: 999999, name: 'A'.repeat(200) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Cross-Tenant Subcollection Deployment Create',
    operation: 'create',
    path: '/projects/victim-proj/deployments/dep-1',
    auth: { uid: 'attacker-uid', email: 'attacker@example.com', email_verified: true },
    payload: { id: 'dep-1', projectId: 'victim-proj', ownerId: 'attacker-uid', status: 'success' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Terminal Deployment Status Tampering',
    operation: 'update',
    path: '/projects/owned-proj/deployments/dep-1',
    auth: { uid: 'user-1', email: 'user1@example.com', email_verified: true },
    payload: { status: 'success' },
    expected: 'PERMISSION_DENIED',
  },
];
