import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { googleSignIn, initAuth, logout, setWorkspaceAccessToken } from '../firebase';
import { upsertUserProfile } from '../services/firestoreSync';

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

interface FirebaseContextValue {
  user: User | null;
  accessToken: string | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  masterSsoSession: MasterSsoSessionPublic | null;
  ssoSyncing: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  syncMasterSsoSession: (currentUser?: User | null, currentWorkspaceToken?: string | null) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function broadcastSsoToChildIframes(sso: MasterSsoSessionPublic | null, currentUser: User | null) {
  if (typeof window === 'undefined') return;
  const payload = {
    type: 'BOB_MASTER_SSO_SYNC',
    sso: {
      signedIn: Boolean(sso?.active || currentUser),
      uid: sso?.uid || currentUser?.uid || null,
      email: sso?.email || currentUser?.email || null,
      displayName: sso?.name || currentUser?.displayName || null,
      photoURL: currentUser?.photoURL || null,
      role: sso?.role || 'member',
      isAdmin: Boolean(sso?.isAdmin),
      workspaceConnected: Boolean(sso?.workspaceConnected),
      parentTool: 'Bob the Genie',
      verifiedAt: sso?.verifiedAt || new Date().toISOString(),
    },
  };
  const iframes = document.querySelectorAll('iframe');
  iframes.forEach((frame) => {
    try {
      frame.contentWindow?.postMessage(payload, '*');
    } catch {
      // Ignore cross-origin frame errors
    }
  });
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [masterSsoSession, setMasterSsoSession] = useState<MasterSsoSessionPublic | null>(null);
  const [ssoSyncing, setSsoSyncing] = useState(false);

  const userRef = React.useRef<User | null>(null);
  const accessTokenRef = React.useRef<string | null>(null);
  userRef.current = user;
  accessTokenRef.current = accessToken;

  const syncMasterSsoSession = useCallback(
    async (targetUser?: User | null, targetWorkspaceToken?: string | null) => {
      const activeUser = targetUser !== undefined ? targetUser : userRef.current;
      if (!activeUser) {
        setMasterSsoSession(null);
        broadcastSsoToChildIframes(null, null);
        return;
      }
      setSsoSyncing(true);
      try {
        const idToken = await activeUser.getIdToken();
        const res = await fetch('/api/sso/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            workspaceAccessToken:
              targetWorkspaceToken !== undefined ? targetWorkspaceToken : accessTokenRef.current,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            session?: MasterSsoSessionPublic;
            workspaceAccessToken?: string | null;
          };
          if (data.session) {
            setMasterSsoSession(data.session);
            broadcastSsoToChildIframes(data.session, activeUser);
          }
          // Restore in-memory Google Workspace OAuth token from active server-side Master SSO session after reload
          if (data.workspaceAccessToken) {
            setWorkspaceAccessToken(data.workspaceAccessToken);
            setAccessToken((prev) => prev || data.workspaceAccessToken || null);
          }
        }
      } catch (err) {
        console.error('Failed to sync Master SSO session:', err);
      } finally {
        setSsoSyncing(false);
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (nextUser, token) => {
        setUser(nextUser);
        if (token) {
          setAccessToken(token);
        }
        setAuthReady(true);
        void syncMasterSsoSession(nextUser, token);
        if (nextUser.emailVerified) {
          void upsertUserProfile(nextUser).catch((err) => {
            console.error('Failed to sync user profile:', err);
          });
        }
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setMasterSsoSession(null);
        setAuthReady(true);
        broadcastSsoToChildIframes(null, null);
      }
    );
    return () => unsubscribe();
  }, [syncMasterSsoSession]);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn(user?.email);
      setUser(res.user);
      setAccessToken(res.accessToken);
      await syncMasterSsoSession(res.user, res.accessToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Master Sign-In failed.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    try {
      await fetch('/api/sso/logout', { method: 'POST' }).catch(() => {});
      await logout();
      setUser(null);
      setAccessToken(null);
      setMasterSsoSession(null);
      broadcastSsoToChildIframes(null, null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-out failed.';
      setAuthError(msg);
    }
  };

  const getIdToken = async (): Promise<string | null> => {
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        accessToken,
        authReady,
        signingIn,
        authError,
        masterSsoSession,
        ssoSyncing,
        signInWithGoogle,
        signOutUser,
        getIdToken,
        syncMasterSsoSession,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
