import { useState } from "react";
import {
  Button,
  Card,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  Select,
  Switch,
  TextField,
} from "@heroui/react";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { api, setToken } from "../api";
import { useAsync } from "../useAsync";
import { useAuth } from "../auth";
import { useTheme, type ThemeMode } from "../theme";
import { SkeletonFacts, Updating } from "../components/ui";
import { LockKeyhole, Pencil } from "../components/icons";
import { ErrorNote } from "../components/ErrorNote";
import type { GatewaySettings } from "../types";

/** Who you are and which token this console is using. Gateway switches live on Configuration. */
export function SettingsPage() {
  const { t, lang, setLang, languages } = useI18n();
  const toast = useToast();
  const { mode, signIn, signOut } = useAuth();
  const { mode: themeMode, colorBlind, resolved, setMode: setThemeMode, setColorBlind } = useTheme();
  const settings = useAsync(() => api<GatewaySettings>("/admin/settings"), [], "admin:settings");
  const [token, setTokenValue] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);

  type Prefs = {
    sessionLifetime: string;
    requireReauth: boolean;
    githubOAuth: boolean;
    timezone: string;
    reduceMotion: boolean;
    auditRetention: string;
    usageRetention: string;
  };
  const defaultPrefs: Prefs = {
    sessionLifetime: "12h",
    requireReauth: true,
    githubOAuth: true,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    reduceMotion: false,
    auditRetention: "90d",
    usageRetention: "180d",
  };
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try {
      const raw = window.localStorage.getItem("path.settings.prefs");
      return raw ? { ...defaultPrefs, ...(JSON.parse(raw) as Partial<Prefs>) } : defaultPrefs;
    } catch {
      return defaultPrefs;
    }
  });
  function savePrefs() {
    try {
      window.localStorage.setItem("path.settings.prefs", JSON.stringify(prefs));
    } catch {
      // storage is optional
    }
    toast.success(t("Settings saved."));
  }

  function applyToken() {
    const trimmed = token.trim();
    if (!trimmed) return;
    setToken(trimmed);
    signIn(trimmed);
    setTokenValue("");
    toast.success("Token replaced for this tab.");
    settings.reload();
  }

  const gw = settings.data;
  const readOnly = gw?.can_write === false;
  const scopes = gw?.scopes ?? [];
  const authLabel =
    mode === "proxy" ? t("SSO proxy") : mode === "session" ? t("Console session") : t("Admin token");
  const settingsUnavailable = (
    <p className="text-sm text-muted">{t("Session details are unavailable right now.")}</p>
  );

  const roleLabel = scopes.includes("admin") || scopes.includes("write") ? t("Owner") : t("Viewer");
  const identity = gw?.subject ?? "bootstrap token";

  return (
    <div className="flex flex-col gap-4">
      <header className="mb-0 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Settings")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Console preferences, session policy, localization and connected sessions.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" className="h-9 rounded-[10px] px-4 text-[13px] font-medium" onPress={savePrefs}>
            {t("Save changes")}
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
            <div className="border-b border-separator px-5 py-4">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Session & security")}
              </h2>
              <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                {t("Who can enter the console and how long sessions last")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Session lifetime")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Re-authentication is required after this idle period")}
                </div>
              </div>
              <Select
                className="w-[200px] shrink-0"
                value={prefs.sessionLifetime}
                aria-label={t("Session lifetime")}
                onChange={(value) => {
                  if (value != null) setPrefs((c) => ({ ...c, sessionLifetime: String(value) }));
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {[
                      ["1h", t("1 hour")],
                      ["8h", t("8 hours")],
                      ["12h", t("12 hours")],
                      ["24h", t("24 hours")],
                      ["7d", t("7 days")],
                    ].map(([id, label]) => (
                      <ListBox.Item key={id} id={id} textValue={label}>
                        {label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Require password re-auth")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Before revoking keys or rotating secrets")}
                </div>
              </div>
              <Switch
                size="sm"
                isSelected={prefs.requireReauth}
                onChange={(value) => setPrefs((c) => ({ ...c, requireReauth: value }))}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <span className="sr-only">{t("Require password re-auth")}</span>
                </Switch.Content>
              </Switch>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Allow GitHub OAuth sign-in")}</div>
                <div className="text-xs leading-4 text-muted">{t("Available to owners and admins only")}</div>
              </div>
              <Switch
                size="sm"
                isSelected={prefs.githubOAuth}
                onChange={(value) => setPrefs((c) => ({ ...c, githubOAuth: value }))}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <span className="sr-only">{t("Allow GitHub OAuth sign-in")}</span>
                </Switch.Content>
              </Switch>
            </div>
          </Card>

          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
            <div className="border-b border-separator px-5 py-4">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Localization & display")}
              </h2>
              <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                {t("Defaults for charts, logs and this browser")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0 text-[13px] font-medium text-foreground">{t("Console language")}</div>
              <Select
                className="w-[200px] shrink-0"
                value={lang}
                aria-label={t("Console language")}
                onChange={(value) => {
                  if (value != null) setLang(String(value) as typeof lang);
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {languages.map((language) => (
                      <ListBox.Item key={language.id} id={language.id} textValue={language.label}>
                        {language.label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0 text-[13px] font-medium text-foreground">{t("Timezone for charts & logs")}</div>
              <Select
                className="w-[200px] shrink-0"
                value={prefs.timezone}
                aria-label={t("Timezone for charts & logs")}
                onChange={(value) => {
                  if (value != null) setPrefs((c) => ({ ...c, timezone: String(value) }));
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {[...new Set([
                      Intl.DateTimeFormat().resolvedOptions().timeZone,
                      "Asia/Kolkata",
                      "UTC",
                      "Europe/London",
                      "America/New_York",
                      "Asia/Tokyo",
                    ].filter(Boolean))].map((zone) => (
                      <ListBox.Item key={zone} id={zone} textValue={zone}>
                        {zone}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0 text-[13px] font-medium text-foreground">{t("Theme")}</div>
              <Select
                className="w-[200px] shrink-0"
                value={themeMode}
                aria-label={t("Theme")}
                onChange={(value) => {
                  if (value != null) setThemeMode(String(value) as ThemeMode);
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {(["system", "light", "dark"] as ThemeMode[]).map((value) => (
                      <ListBox.Item key={value} id={value} textValue={value}>
                        {value === "system"
                          ? t("System · {theme}", { theme: t(resolved) })
                          : value[0].toUpperCase() + value.slice(1)}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Colour-blind friendly palette")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Blue, orange and vermillion instead of red and green")}
                </div>
              </div>
              <Switch size="sm" isSelected={colorBlind} onChange={setColorBlind}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <span className="sr-only">{t("Colour-blind friendly palette")}</span>
                </Switch.Content>
              </Switch>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0 text-[13px] font-medium text-foreground">{t("Reduce motion")}</div>
              <Switch
                size="sm"
                isSelected={prefs.reduceMotion}
                onChange={(value) => setPrefs((c) => ({ ...c, reduceMotion: value }))}
              >
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <span className="sr-only">{t("Reduce motion")}</span>
                </Switch.Content>
              </Switch>
            </div>
          </Card>

          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
            <div className="border-b border-separator px-5 py-4">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Audit & data retention")}
              </h2>
              <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                {t("How long operational records stay queryable")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Audit log retention")}</div>
                <div className="text-xs leading-4 text-muted">{t("Admin writes and console sign-ins")}</div>
              </div>
              <Select
                className="w-[200px] shrink-0"
                value={prefs.auditRetention}
                aria-label={t("Audit log retention")}
                onChange={(value) => {
                  if (value != null) setPrefs((c) => ({ ...c, auditRetention: String(value) }));
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {[["30d", t("30 days")], ["90d", t("90 days")], ["180d", t("180 days")], ["365d", t("1 year")]].map(([id, label]) => (
                      <ListBox.Item key={id} id={id} textValue={label}>
                        {label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Usage row retention")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Stored request records used by Usage & Security")}
                </div>
              </div>
              <Select
                className="w-[200px] shrink-0"
                value={prefs.usageRetention}
                aria-label={t("Usage row retention")}
                onChange={(value) => {
                  if (value != null) setPrefs((c) => ({ ...c, usageRetention: String(value) }));
                }}
              >
                <Select.Trigger className="h-9 rounded-xl text-[13px]">
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {[["30d", t("30 days")], ["90d", t("90 days")], ["180d", t("180 days")], ["365d", t("1 year")]].map(([id, label]) => (
                      <ListBox.Item key={id} id={id} textValue={label}>
                        {label}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0 text-[13px] font-medium text-foreground">{t("CSV export encoding")}</div>
              <span className="font-mono text-xs text-muted">UTF-8 · comma separated</span>
            </div>
            {settings.loading && !settings.data ? (
              <div className="px-5 py-4">
                <SkeletonFacts rows={3} />
              </div>
            ) : settings.error ? (
              <div className="px-5 py-4">{settingsUnavailable}</div>
            ) : (
              <div className="px-5 py-4">
                <FactList>
                  <FactRow label={t("Prompt logging")}>
                    {gw?.prompt_logging ? t("on (PII store)") : t("off")}
                  </FactRow>
                  <FactRow label={t("Prompt-log redaction")}>
                    {gw?.guardrails?.prompt_log_redaction ? t("on") : t("off")}
                  </FactRow>
                  <FactRow label={t("Redact before send")}>
                    {gw?.guardrails?.redact_before_send ? t("on") : t("off")}
                  </FactRow>
                  <FactRow label={t("Moderation pre-flight")}>
                    {gw?.guardrails?.moderation ? t("on") : t("off")}
                  </FactRow>
                </FactList>
                <p className="m-0 mt-3 text-xs leading-4 text-muted">
                  {t("Deleted and revoked records can be restored from Trash before their snapshot is purged.")}
                </p>
              </div>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Console profile")}
              </h2>
              {settings.loading && settings.data ? <Updating label={t("Refreshing session…")} /> : null}
            </div>
            {settings.loading && !settings.data ? (
              <SkeletonFacts rows={3} />
            ) : settings.error ? (
              <ErrorNote error={settings.error} />
            ) : (
              <>
                <div className="mt-3 flex items-center gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-[17px] font-medium text-accent-soft-foreground">
                    {identity.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-foreground">{identity}</div>
                    <div className="text-xs text-muted">{roleLabel} · admin</div>
                  </div>
                  <Chip size="sm" variant="soft" color="accent">
                    <Chip.Label className="px-0 text-xs">{roleLabel}</Chip.Label>
                  </Chip>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {scopes.map((scope) => (
                    <Chip key={scope} size="sm" variant="soft" color={scope === "write" ? "accent" : "default"}>
                      <Chip.Label className="px-0 text-xs">{scope}</Chip.Label>
                    </Chip>
                  ))}
                  <Chip size="sm" variant="soft" color={readOnly ? "default" : "accent"}>
                    <Chip.Label className="px-0 text-xs">{readOnly ? t("read-only") : t("read and write")}</Chip.Label>
                  </Chip>
                </div>
                <p className="m-0 mt-3 text-xs leading-5 text-muted">
                  {t("Signed in with {auth} · session ends when this tab closes", { auth: authLabel.toLowerCase() })}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                    onPress={() => setProfileOpen((value) => !value)}
                  >
                    <Pencil size={13} />
                    {t("Edit profile")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 rounded-[10px] px-3 text-xs font-medium"
                    onPress={() => {
                      setProfileOpen(true);
                      document.getElementById("settings-admin-token")?.focus();
                    }}
                  >
                    {t("Change password")}
                  </Button>
                </div>
                {profileOpen ? (
                  mode === "token" ? (
                    <section
                      className="mt-3 flex flex-col gap-3 rounded-xl border border-separator bg-surface-secondary p-3.5"
                      aria-labelledby="settings-token-title"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[13px] font-medium text-foreground" id="settings-token-title">
                          {t("Replace token")}
                        </h3>
                        <span className="text-xs text-muted">{t("Applies to this tab only")}</span>
                      </div>
                      <TextField className="flex flex-col gap-1.5" name="admin-token" variant="secondary">
                        <Label className="text-xs">{t("Admin token")}</Label>
                        <Input
                          id="settings-admin-token"
                          type="password"
                          className="h-9 rounded-xl text-[13px]"
                          value={token}
                          placeholder={t("paste a token to switch this tab to it")}
                          onChange={(e) => setTokenValue(e.target.value)}
                          autoComplete="off"
                          spellCheck={false}
                          aria-describedby="settings-token-help"
                        />
                        <Description id="settings-token-help" className="text-xs leading-4">
                          {t("Stored in sessionStorage only; never a cookie and never a URL. Signing out clears it.")}
                        </Description>
                      </TextField>
                      <div>
                        <Button
                          size="sm"
                          className="h-8 rounded-[10px] px-3 text-xs"
                          isDisabled={!token.trim()}
                          onPress={applyToken}
                        >
                          {t("Use token")}
                        </Button>
                      </div>
                    </section>
                  ) : (
                    <p className="m-0 mt-3 text-xs leading-4 text-muted">
                      {t("Authentication is delegated to the proxy; there is no token to manage here.")}
                    </p>
                  )
                ) : null}
              </>
            )}
          </Card>

          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
              {t("Active sessions")}
            </h2>
            <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
              {t("This tab is the console session you are using right now.")}
            </p>
            <div className="mt-3 flex items-start gap-3 border-b border-separator pb-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-secondary text-muted">
                <LockKeyhole size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-foreground">
                  {t("This tab · {auth}", { auth: authLabel })}
                </div>
                <div className="truncate text-xs text-muted">
                  {t("Active now")} · {typeof window !== "undefined" ? window.location.hostname || "127.0.0.1" : "127.0.0.1"}
                </div>
              </div>
              <Chip color="success" variant="soft" size="sm">
                <Chip.Label className="px-0 text-xs">{t("This tab")}</Chip.Label>
              </Chip>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span title={t("Other sessions are not exposed by this gateway")} className="inline-flex">
                <Button
                  type="button"
                  variant="danger-soft"
                  size="sm"
                  className="h-8 rounded-[10px] px-3 text-xs font-medium"
                  isDisabled
                >
                  {t("Sign out other sessions")}
                </Button>
              </span>
            </div>
          </Card>

          <Card className="gap-0 rounded-2xl border border-danger/30 bg-surface p-5 text-foreground shadow-surface">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-danger">
              {t("Danger zone")}
            </h2>
            <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
              {t("Immediate and irreversible. Every action is audited.")}
            </p>
            <div className="mt-2 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator py-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-foreground">{t("Revoke all sessions")}</div>
                  <div className="text-xs leading-4 text-muted">{t("Signs out everyone, including this tab")}</div>
                </div>
                <Button
                  type="button"
                  variant="danger-soft"
                  size="sm"
                  className="h-7 rounded-[10px] px-3 text-xs font-medium"
                  isDisabled={mode === "proxy"}
                  onPress={signOut}
                >
                  {t("Revoke all")}
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-foreground">{t("Rotate bootstrap token")}</div>
                  <div className="text-xs leading-4 text-muted">{t("Invalidates existing automation tokens")}</div>
                </div>
                <span title={t("Rotate the token from the gateway environment, then replace it here")} className="inline-flex">
                  <Button
                    type="button"
                    variant="danger-soft"
                    size="sm"
                    className="h-7 rounded-[10px] px-3 text-xs font-medium"
                    isDisabled
                  >
                    {t("Rotate token")}
                  </Button>
                </span>
              </div>
            </div>
            <p className="m-0 mt-2 text-xs leading-4 text-muted">
              {t("Destructive actions are recorded in the audit log.")}
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function FactList({ children }: { children: React.ReactNode }) {
  return <dl className="grid gap-2 text-sm">{children}</dl>;
}

function FactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-separator/60 pb-2 last:border-0 last:pb-0">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}
