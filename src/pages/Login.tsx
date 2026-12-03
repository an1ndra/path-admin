import { useEffect, useState } from "react";
import { gatewayOrigin, githubStart, send } from "../api";
import { useAuth } from "../auth";

interface SessionResponse {
  session: string;
}

/** Username/password or GitHub. The first boot shows a setup form instead. */
export function Login() {
  const { mode, setupRequired, githubEnabled, signIn } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // GitHub redirects back with the session in the URL fragment, which is never sent
  // to a server. Consume it and clear it from the address bar.
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const params = new URLSearchParams(hash);
    const session = params.get("session");
    const failure = params.get("error");
    if (session) {
      signIn(session);
      window.location.assign("/");
      return;
    }
    if (failure) {
      setError(failure);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [signIn]);

  const setup = setupRequired || mode === "setup";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }
    if (setup && password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    if (setup && password.length < 10) {
      setError("Use at least 10 characters for the password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await send<SessionResponse>(
        "POST",
        setup ? "/admin/auth/setup" : "/admin/auth/login",
        { username: username.trim(), password },
      );
      signIn(result.session);
      window.location.assign("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign in.");
      setBusy(false);
    }
  }

  async function github() {
    setBusy(true);
    setError(null);
    try {
      window.location.assign(await githubStart());
    } catch (e) {
      setError(e instanceof Error ? e.message : "GitHub login is not available.");
      setBusy(false);
    }
  }

  let origin = gatewayOrigin;
  try {
    origin = new URL(gatewayOrigin).host;
  } catch {
    // keep the raw value
  }

  return (
    <div className="login">
      <div className="login-panel">
        <div className="login-brand">
          <span className="dot" /> Path
          <span className="login-tag">admin</span>
        </div>

        <h1>{setup ? "Create the first administrator" : "Sign in to the gateway console"}</h1>
        <p className="login-lede">
          {setup ? (
            <>Set the owner account for <code>{origin}</code>. You can add more users later.</>
          ) : (
            <>Sign in with your console account or GitHub. The session stays in this tab.</>
          )}
        </p>

        <form onSubmit={submit} className="login-form">
          <label htmlFor="username">Username</label>
          <div className="login-field">
            <input
              id="username"
              type="text"
              autoComplete="username"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="alice"
              autoFocus
            />
          </div>

          <label htmlFor="password">Password</label>
          <div className="login-field">
            <input
              id="password"
              type="password"
              autoComplete={setup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={setup ? "at least 10 characters" : "your password"}
            />
          </div>

          {setup ? (
            <>
              <label htmlFor="confirm">Confirm password</label>
              <div className="login-field">
                <input
                  id="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="repeat the password"
                />
              </div>
            </>
          ) : null}

          {error ? (
            <p className="login-error" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="login-submit" disabled={busy}>
            {busy ? "Signing in…" : setup ? "Create owner and sign in" : "Sign in"}
          </button>
        </form>

        {githubEnabled ? (
          <>
            <p className="login-or">or</p>
            <button type="button" className="login-github" onClick={github} disabled={busy}>
              {setup ? "Create the owner with GitHub" : "Sign in with GitHub"}
            </button>
          </>
        ) : null}

        <p className="login-foot">
          {setup
            ? "The owner can create admin and viewer accounts from Access after signing in."
            : "GitHub login is available when GATEWAY_GITHUB_CLIENT_ID and its secret are set on the gateway."}
        </p>
      </div>
    </div>
  );
}
