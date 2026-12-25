import { useState } from "react";
import {
  Eye,
  EyeOff,
  Github,
  LockKeyhole,
  Route,
  SunIcon,
  MoonIcon,
  UserRound,
} from "../components/icons";
import { useI18n } from "../i18n";
import { gatewayOrigin, githubStart, send } from "../api";
import { useAuth } from "../auth";
import { useTheme } from "../theme";
import { Button, Card, InputGroup, Label, TextField } from "@heroui/react";

interface SessionResponse {
  session: string;
}

/** Username/password or GitHub. The first boot shows a setup form instead. */
export function Login() {
  const { t, lang, setLang, languages } = useI18n();
  const { resolved: theme, setMode: setThemeMode } = useTheme();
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

  let host = gatewayOrigin;
  try {
    host = new URL(gatewayOrigin).host;
  } catch {
    // keep the raw value
  }

  const inputGroup =
    "h-11 rounded-[10px] border border-separator bg-field shadow-none data-[focus-within=true]:border-brass";
  const inputClass = "bg-transparent px-0 text-sm text-foreground placeholder:text-muted";
  const labelClass = "text-xs font-normal text-secondary";

  const facts = [
    ["Traffic and spend", "Requests, tokens, cache hits and latency by model."],
    ["Routes and providers", "Upstream targets, failover order and circuit state."],
    ["Keys and access", "Credit caps, rotations and every admin write in the audit log."],
  ] as const;

  return (
    <div className="grid min-h-screen bg-background text-foreground lg:grid-cols-[minmax(0,1fr)_minmax(480px,44%)]">
      <div className="fixed right-6 top-5 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setThemeMode(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
          title={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
          className="grid size-8 place-items-center rounded-lg border border-separator bg-surface text-muted hover:text-foreground"
        >
          {theme === "dark" ? <SunIcon size={16} /> : <MoonIcon size={16} />}
        </button>
        <select
          value={lang}
          aria-label={t("Language")}
          onChange={(e) => setLang(e.target.value as typeof lang)}
          className="h-8 rounded-lg border border-separator bg-surface px-2.5 text-xs text-foreground"
        >
          {languages.map((language) => (
            <option key={language.id} value={language.id}>
              {language.label}
            </option>
          ))}
        </select>
      </div>

      <section className="relative hidden flex-col border-r border-separator bg-background-secondary px-14 pb-10 pt-10 lg:flex xl:px-20">
        <div className="flex items-center gap-2.5">
          <Route size={20} className="text-brass" />
          <span className="flex items-baseline gap-1.5">
            <strong className="text-[18px] font-medium leading-none">Path</strong>
            <span className="text-xs text-muted">Admin</span>
          </span>
        </div>

        <div className="flex max-w-[540px] flex-1 flex-col justify-center py-12">
          <h1 className="m-0 text-[44px] font-medium leading-[1.08] tracking-[-0.025em] text-foreground">
            {t("The console for your Path gateway")}
          </h1>
          <p className="mb-0 mt-5 max-w-[46ch] text-[15px] leading-relaxed text-secondary">
            {t(
              "See what your self-hosted LLM gateway is spending, which provider served each route, and who holds a key.",
            )}
          </p>

          <dl className="mb-0 mt-12 grid grid-cols-[auto_1fr] gap-x-8 gap-y-5 border-t border-separator pt-8">
            {facts.map(([title, body], index) => (
              <div key={title} className="contents">
                <dt className="flex items-start gap-3 text-sm font-medium text-foreground">
                  <span className="font-mono text-xs leading-6 text-muted">0{index + 1}</span>
                  {t(title)}
                </dt>
                <dd className="m-0 pt-0.5 text-[13px] leading-6 text-muted">{t(body)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs text-muted">
          <span>Path v0.1.0</span>
          <span aria-hidden="true" className="h-px flex-1 bg-separator" />
          <span className="flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-brass" aria-hidden="true" />
            {host || t("same origin")}
          </span>
        </div>
      </section>

      <section className="flex min-w-0 flex-col items-center justify-center px-6 pb-14 pt-20 lg:px-10">
        <Card className="w-[440px] max-w-full gap-0 rounded-2xl border border-separator bg-surface p-0 shadow-none">
          <div className="px-8 pb-8 pt-8">
            <h2 className="m-0 text-[26px] font-medium leading-tight tracking-[-0.015em] text-foreground">
              {setup ? t("Create the first administrator") : t("Sign in")}
            </h2>
            <p className="mb-6 mt-2 text-[13px] leading-relaxed text-muted">
              {setup ? (
                <>
                  {t("Set the owner account for")} <code className="rounded bg-background px-1 font-mono text-xs">{host}</code>
                  {t(". You can add more users later.")}
                </>
              ) : (
                t("Use your console account. The session stays in this tab.")
              )}
            </p>

            <form onSubmit={submit} className="flex flex-col" noValidate>
              <TextField className="flex flex-col gap-1.5" name="username">
                <Label className={labelClass}>{t("Username")}</Label>
                <InputGroup className={inputGroup}>
                  <InputGroup.Prefix>
                    <UserRound size={16} className="text-muted" />
                  </InputGroup.Prefix>
                  <InputGroup.Input
                    id="username"
                    autoComplete="username"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="anindra"
                    autoFocus
                    className={inputClass}
                  />
                </InputGroup>
              </TextField>

              <TextField className="mt-4 flex flex-col gap-1.5" name="password">
                <Label className={labelClass}>{t("Password")}</Label>
                <InputGroup className={inputGroup}>
                  <InputGroup.Prefix>
                    <LockKeyhole size={16} className="text-muted" />
                  </InputGroup.Prefix>
                  <InputGroup.Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={setup ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={setup ? t("at least 10 characters") : t("your password")}
                    className={inputClass}
                  />
                  <InputGroup.Suffix>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="size-7 min-w-7 rounded-lg text-muted"
                      aria-label={showPassword ? t("Hide password") : t("Show password")}
                      onPress={() => setShowPassword((show) => !show)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </Button>
                  </InputGroup.Suffix>
                </InputGroup>
              </TextField>

              {setup ? (
                <>
                  <TextField className="mt-4 flex flex-col gap-1.5" name="confirm">
                    <Label className={labelClass}>{t("Confirm password")}</Label>
                    <InputGroup className={inputGroup}>
                      <InputGroup.Prefix>
                        <LockKeyhole size={16} className="text-muted" />
                      </InputGroup.Prefix>
                      <InputGroup.Input
                        id="confirm"
                        type={showConfirm ? "text" : "password"}
                        autoComplete="new-password"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        placeholder={t("repeat the password")}
                        className={inputClass}
                      />
                      <InputGroup.Suffix>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          className="size-7 min-w-7 rounded-lg text-muted"
                          aria-label={showConfirm ? t("Hide password") : t("Show password")}
                          onPress={() => setShowConfirm((show) => !show)}
                        >
                          {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                        </Button>
                      </InputGroup.Suffix>
                    </InputGroup>
                  </TextField>
                </>
              ) : null}

              {error || loginError ? (
                <p role="alert" className="mt-4 rounded-[10px] border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground">
                  {error ?? loginError}
                </p>
              ) : null}

              <Button
                type="submit"
                isDisabled={busy}
                className="mt-6 h-11 w-full rounded-[10px] text-sm font-medium"
              >
                {busy
                  ? t("Signing in…")
                  : setup
                    ? t("Create owner and sign in")
                    : t("Sign in")}
              </Button>
            </form>

            {githubEnabled ? (
              <>
                <div aria-hidden="true" className="my-4 flex items-center gap-3 text-xs text-muted">
                  <span className="h-px flex-1 bg-separator" />
                  <span>{t("or continue with")}</span>
                  <span className="h-px flex-1 bg-separator" />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  isDisabled={busy}
                  onPress={github}
                  className="h-11 w-full rounded-[10px] border border-separator bg-surface px-4 text-sm font-medium text-foreground"
                >
                  <Github size={16} />
                  {setup ? t("Create the owner with GitHub") : t("Continue with GitHub")}
                </Button>
              </>
            ) : null}

            <p className="mb-0 mt-6 border-t border-separator pt-4 text-xs leading-relaxed text-muted">
              {t("All admin actions are written to the gateway audit log.")}
            </p>
          </div>
        </Card>

        <p className="mb-0 mt-6 text-center text-xs text-muted">
          {t("Protected admin console")} · {t("Rotate your keys regularly")} ·{" "}
          {t("Cloudflare Access recommended")}
        </p>
      </section>
    </div>
  );
}
