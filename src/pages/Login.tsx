import { useState } from "react";
import { useI18n } from "../i18n";
import { gatewayOrigin, githubStart, send } from "../api";
import { useAuth } from "../auth";

interface SessionResponse {
  session: string;
}

/** Username/password or GitHub. The first boot shows a setup form instead. */
export function Login() {
  const { t } = useI18n();
  const { mode, setupRequired, githubEnabled, signIn, loginError } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setError(t("Use at least 10 characters for the password."));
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

        <h1>{setup ? t("Create the first administrator") : t("Sign in to the gateway console")}</h1>
        <p className="login-lede">
          {setup ? (
            <>{t("Set the owner account for")} <code>{origin}</code>{t(". You can add more users later.")}</>
          ) : (
            <>{t("Sign in with your console account or GitHub. The session stays in this tab.")}</>
          )}
        </p>

        <form onSubmit={submit} className="login-form">
          <label htmlFor="username">{t("Username")}</label>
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

          <label htmlFor="password">{t("Password")}</label>
          <div className="login-field">
            <input
              id="password"
              type="password"
              autoComplete={setup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={setup ? t("at least 10 characters") : t("your password")}
            />
          </div>

          {setup ? (
            <>
              <label htmlFor="confirm">{t("Confirm password")}</label>
              <div className="login-field">
                <input
                  id="confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder={t("repeat the password")}
                />
              </div>
            </>
          ) : null}

          {error || loginError ? (
            <p className="login-error" role="alert">
              {error ?? loginError}
            </p>
          ) : null}

          <button type="submit" className="login-submit" disabled={busy}>
            {busy ? t("Signing in…") : setup ? t("Create owner and sign in") : t("Sign in")}
          </button>
        </form>

        {githubEnabled ? (
          <>
            <p className="login-or">{t("or")}</p>
            <button type="button" className="login-github" onClick={github} disabled={busy}>
              {setup ? t("Create the owner with GitHub") : t("Sign in with GitHub")}
            </button>
          </>
        ) : null}

        <p className="login-foot">
          {setup
            ? t("The owner can create admin and viewer accounts from Access after signing in.")
            : t("GitHub login is available when GATEWAY_GITHUB_CLIENT_ID and its secret are set on the gateway.")}
        </p>
      </div>
    </div>
  );
}
