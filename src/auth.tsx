import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  api,
  authStatus,
  clearSession,
  clearToken,
  consumeSessionFragment,
  detectAuthMode,
  getSession,
  getToken,
  setSession,
  logoutSession,
  type AuthStatus,
} from "./api";
import { cacheClear } from "./cache";

type Mode = "unknown" | "setup" | "login" | "proxy" | "session" | "token";

interface AuthState {
  mode: Mode;
  session: string | null;
  setupRequired: boolean;
  githubEnabled: boolean;
  /** Sign-in error handed back by the GitHub redirect, if any. */
  loginError: string | null;
  signIn: (session: string) => void;
  signOut: () => void;
  refreshStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Consume the OAuth fragment before anything renders: otherwise the bootstrap below
  // finds no session and briefly shows the login form to a user who already signed in.
  const [fragment] = useState(consumeSessionFragment);
  const [session, setSessionState] = useState<string | null>(() => getSession());
  // A fragment session was minted seconds ago, so start on the shell and let the
  // /auth/me check below demote it if it is somehow already invalid.
  const [mode, setMode] = useState<Mode>(() => (fragment.session ? "session" : "unknown"));
  const [loginError, setLoginError] = useState<string | null>(fragment.error);
  const [status, setStatus] = useState<AuthStatus>({
    setup_required: false,
    github_enabled: false,
    password_enabled: true,
  });

  async function refreshStatus() {
    const next = await authStatus();
    setStatus(next);
    if (next.setup_required) setMode("setup");
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const detected = await detectAuthMode();
      if (cancelled) return;
      if (detected === "proxy") {
        setMode("proxy");
        return;
      }
      const next = await authStatus();
      if (cancelled) return;
      setStatus(next);
      if (getSession()) {
        try {
          await api("/admin/auth/me");
          if (!cancelled) setMode("session");
          return;
        } catch {
          clearSession();
        }
      }
      if (getToken()) {
        setMode("token");
        return;
      }
      setMode(next.setup_required ? "setup" : "login");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        mode,
        session,
        setupRequired: status.setup_required,
        githubEnabled: status.github_enabled,
        loginError,
        signIn: (value: string) => {
          cacheClear();
          setSession(value);
          clearToken();
          setSessionState(value);
          setLoginError(null);
          setMode("session");
        },
        signOut: () => {
          const current = getSession();
          cacheClear();
          clearSession();
          clearToken();
          setSessionState(null);
          setMode("login");
          if (current) {
            void logoutSession(current);
          }
        },
        refreshStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
