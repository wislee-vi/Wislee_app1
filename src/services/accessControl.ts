import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { UserAccessRecord, UserApprovalStatus } from '../types/studio';

export const ADMIN_EMAIL = 'veteran.wislee@gmail.com';

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  return new Date().toISOString();
}

function parseAccessRecord(uid: string, raw: Record<string, unknown>): UserAccessRecord {
  const email = typeof raw.email === 'string' ? raw.email : '';
  const role = raw.role === 'admin' || isAdminEmail(email) ? 'admin' : 'user';
  const rawStatus = raw.status;
  const status: UserApprovalStatus =
    role === 'admin'
      ? 'approved'
      : rawStatus === 'approved' || rawStatus === 'rejected'
        ? rawStatus
        : 'pending';

  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : uid,
    email,
    displayName: typeof raw.displayName === 'string' ? raw.displayName : email.split('@')[0] || 'User',
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : '',
    role,
    status,
    note: typeof raw.note === 'string' ? raw.note : '',
    reviewedBy: typeof raw.reviewedBy === 'string' ? raw.reviewedBy : '',
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

/**
 * Ensures an /accessRequests/{uid} document exists for the signed-in Google user.
 * - veteran.wislee@gmail.com is auto-approved as admin.
 * - Any other new user starts as status: 'pending' and requires Admin approval.
 */
export async function ensureUserAccessRecord(user: User): Promise<UserAccessRecord> {
  const path = `accessRequests/${user.uid}`;
  const ref = doc(db, 'accessRequests', user.uid);
  const email = (user.email || '').trim();
  const admin = isAdminEmail(email);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return parseAccessRecord(user.uid, snap.data() as Record<string, unknown>);
    }

    const displayName = (user.displayName || email.split('@')[0] || 'User').slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 512);
    const payload = {
      uid: user.uid,
      email: email.slice(0, 254),
      displayName,
      photoURL,
      role: admin ? ('admin' as const) : ('user' as const),
      status: admin ? ('approved' as const) : ('pending' as const),
      note: '',
      reviewedBy: admin ? email.slice(0, 254) : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    const now = new Date().toISOString();
    return {
      uid: user.uid,
      email: payload.email,
      displayName: payload.displayName,
      photoURL: payload.photoURL,
      role: payload.role,
      status: payload.status,
      note: '',
      reviewedBy: payload.reviewedBy,
      createdAt: now,
      updatedAt: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Real-time subscription to the current user's approval record so approval unlocks immediately.
 */
export function subscribeMyAccessStatus(
  user: User,
  onUpdate: (record: UserAccessRecord | null) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `accessRequests/${user.uid}`;
  const ref = doc(db, 'accessRequests', user.uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseAccessRecord(user.uid, snap.data() as Record<string, unknown>));
    },
    (err) => {
      console.error(`Firestore subscription error (${path}):`, err);
      onError?.(err);
    }
  );
}

/**
 * Allows a pending user to send/update a short request note to the Admin.
 */
export async function updateMyAccessNote(user: User, note: string): Promise<void> {
  const path = `accessRequests/${user.uid}`;
  const ref = doc(db, 'accessRequests', user.uid);
  try {
    await updateDoc(ref, {
      displayName: (user.displayName || (user.email || '').split('@')[0] || 'User').slice(0, 120),
      photoURL: (user.photoURL || '').slice(0, 512),
      note: note.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Admin-only real-time listener for all user access requests.
 */
export function subscribeAllAccessRequests(
  onUpdate: (records: UserAccessRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(collection(db, 'accessRequests'), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => parseAccessRecord(d.id, d.data() as Record<string, unknown>));
      onUpdate(rows);
    },
    (err) => {
      console.error('Firestore admin accessRequests list error:', err);
      onError?.(err);
    }
  );
}

/**
 * Admin action to approve, reject, or revoke access for a user.
 */
export async function setUserApprovalStatus(
  targetUid: string,
  nextStatus: UserApprovalStatus,
  adminEmail: string,
  nextRole: 'admin' | 'user' = 'user'
): Promise<void> {
  const path = `accessRequests/${targetUid}`;
  const ref = doc(db, 'accessRequests', targetUid);
  try {
    await updateDoc(ref, {
      status: nextStatus,
      role: nextRole,
      reviewedBy: adminEmail.trim().slice(0, 254),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
