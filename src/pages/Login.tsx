import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useI18n } from "../i18n";
import { gatewayOrigin, githubStart, send } from "../api";
import { useAuth } from "../auth";

interface SessionResponse {
  session: string;
}

/** GitHub mark. lucide-react no longer ships brand icons, so this is inline SVG. */
function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

/**
 * Concentric arcs for the showcase pane, centred off its left edge so the rings
 * cross the pane divider like a radar dial. Purely decorative (the pane is
 * aria-hidden), drawn in the theme's strong line colour.
 *
 * Each layer rotates slowly at its own speed (like Infisical's signup dial):
 * inner rings 140s, outer rings 95s, spokes 70s, dots 45s per revolution.
 * The dashed outer ring is what makes that slowest layer visible.
 */
function ShowcaseArt() {
  const spokes = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
  return (
    <svg className="login-showcase-art" viewBox="0 0 640 640" aria-hidden="true" focusable="false">
      <g className="login-dial-140" fill="none" stroke="currentColor" strokeWidth="1">
        <circle cx="320" cy="320" r="70" />
        <circle cx="320" cy="320" r="120" />
        <circle cx="320" cy="320" r="170" />
      </g>
      <g className="login-dial-95" fill="none" stroke="currentColor" strokeWidth="1">
        <circle cx="320" cy="320" r="220" />
        <circle cx="320" cy="320" r="270" />
        <circle cx="320" cy="320" r="315" strokeDasharray="2 9" />
      </g>
      <g className="login-dial-70" stroke="currentColor" strokeWidth="1">
        {spokes.map((angle) => (
          <line
            key={angle}
            x1="320"
            y1="105"
            x2="320"
            y2="170"
            transform={`rotate(${angle} 320 320)`}
          />
        ))}
      </g>
      <g className="login-dial-45" fill="currentColor">
        {spokes.map((angle) => (
          <circle
            key={angle}
            cx="320"
            cy="50"
            r="3"
            transform={`rotate(${angle + 15} 320 320)`}
          />
        ))}
        <circle cx="320" cy="320" r="5" />
      </g>
    </svg>
  );
}

/** Username/password or GitHub. The first boot shows a setup form instead. */
export function Login() {
  const { t, lang, setLang, languages } = useI18n();
  const { mode, setupRequired, githubEnabled, signIn, loginError } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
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
      <div className="login-pane">
        <header className="login-top">
          <div className="login-brand">
            <span className="dot" aria-hidden="true" /> Path
            <span className="login-tag">admin</span>
          </div>
          <label className="login-lang">
            <select
              value={lang}
              aria-label={t("Language")}
              onChange={(e) => setLang(e.target.value as typeof lang)}
            >
              {languages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.label}
                </option>
              ))}
            </select>
          </label>
        </header>

        <div className="login-panel">
          <h1>{setup ? t("Create the first administrator") : t("Sign in to the gateway console")}</h1>
          <p className="login-lede">
            {setup ? (
              <>{t("Set the owner account for")} <code>{origin}</code>{t(". You can add more users later.")}</>
            ) : (
              <>{t("Sign in with your console account or GitHub. The session stays in this tab.")}</>
            )}
          </p>

          {githubEnabled ? (
            <>
              <button type="button" className="login-github" onClick={github} disabled={busy}>
                <GithubMark />
                {setup ? t("Create the owner with GitHub") : t("Sign in with GitHub")}
              </button>
              <p className="login-or" aria-hidden="true">
                <span>{t("or")}</span>
              </p>
            </>
          ) : null}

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
                type={showPassword ? "text" : "password"}
                autoComplete={setup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={setup ? t("at least 10 characters") : t("your password")}
              />
              <button
                type="button"
                className="login-reveal"
                aria-label={showPassword ? t("Hide password") : t("Show password")}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((show) => !show)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>

            {setup ? (
              <>
                <label htmlFor="confirm">{t("Confirm password")}</label>
                <div className="login-field">
                  <input
                    id="confirm"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder={t("repeat the password")}
                  />
                  <button
                    type="button"
                    className="login-reveal"
                    aria-label={showConfirm ? t("Hide password") : t("Show password")}
                    aria-pressed={showConfirm}
                    onClick={() => setShowConfirm((show) => !show)}
                  >
                    {showConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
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
        </div>

        <p className="login-foot">
          {setup
            ? t("The owner can create admin and viewer accounts from Access after signing in.")
            : t("GitHub login is available when GATEWAY_GITHUB_CLIENT_ID and its secret are set on the gateway.")}
        </p>
      </div>

      <aside className="login-showcase" aria-hidden="true">
        <ShowcaseArt />
        <div className="login-showcase-copy">
          <p className="login-eyebrow">{t("One gateway · every provider")}</p>
          <h2>
            {t("Every model.")} <mark>{t("One endpoint.")}</mark>
          </h2>
          <p className="login-showcase-sub">
            {t("Routing, fallback, metering and credits — one OpenAI-shaped API for every provider you connect.")}
          </p>
        </div>
      </aside>
    </div>
  );
}
