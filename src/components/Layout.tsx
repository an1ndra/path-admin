import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import { Login } from "../pages/Login";
import { api, gatewayOrigin } from "../api";
import { NAV } from "../nav";
import { when } from "../format";
import { CommandPalette } from "./CommandPalette";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Boxes,
  ChevronDown,
  Globe,
  Info,
  KeyRound,
  Languages,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MoonIcon,
  PanelLeft,
  Route,
  ScrollText,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  SunIcon,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  X,
} from "./icons";
import { Avatar, Button, Card } from "@heroui/react";
import type { AuditRow } from "../types";

export function TopProgress({ label }: { label: string }) {
  return (
    <div className="fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden bg-transparent" role="progressbar" aria-label={label} aria-busy="true">
      <span className="block h-full w-1/3 animate-pulse bg-brass" aria-hidden="true" />
    </div>
  );
}

function authLabel(mode: string, t: (key: string) => string): string {
  if (mode === "proxy") return t("SSO proxy");
  if (mode === "session") return t("Console session");
  return t("Admin token");
}

const NAV_ICONS: Record<string, typeof Search> = {
  "/": LayoutDashboard,
  "/usage": LayoutDashboard,
  "/end-users": Users,
  "/security": ShieldCheck,
  "/audit": ScrollText,
  "/routes": Route,
  "/keys": KeyRound,
  "/providers": Server,
  "/mcp": Boxes,
  "/ip-access": Globe,
  "/users": UserRound,
  "/configuration": SlidersHorizontal,
  "/access": LockKeyhole,
  "/trash": Trash2,
  "/settings": Settings,
};

const PAGE_INFO: Record<string, { title: string; description: string; bullets: string[] }> = {
  "/": {
    title: "Dashboard",
    description: "Live overview of gateway traffic, spend, cache, latency and provider health.",
    bullets: ["Switch time ranges or pick a custom date range", "Track requests, spend, cache, latency and fallbacks", "Review provider health and recent failures"],
  },
  "/usage": {
    title: "Usage",
    description: "Browse every stored request handled by the gateway.",
    bullets: ["Filter by window, key, end user or model", "Inspect tokens, cost, latency and status", "Export the filtered rows as CSV"],
  },
  "/end-users": {
    title: "End users",
    description: "Requests grouped by end-user id, with spend limits and blocking controls.",
    bullets: ["Review spend against daily limits", "Block or unblock end users", "Export the current list"],
  },
  "/security": {
    title: "Security",
    description: "Requests grouped by client address, with signals and user agents.",
    bullets: ["Spot blocked or watched addresses", "Export signals for review", "Add or adjust IP rules"],
  },
  "/audit": {
    title: "Audit",
    description: "Every write against the admin API with actor, action, target and time.",
    bullets: ["Filter by exact action", "Inspect request details", "Export the current page"],
  },
  "/routes": {
    title: "Routes",
    description: "Map public model ids and aliases to upstream providers.",
    bullets: ["Create and edit routes", "Choose routing strategy and fallbacks", "Enable or disable targets"],
  },
  "/keys": {
    title: "Client keys",
    description: "Issue, rotate and revoke API keys with budget and rate limits.",
    bullets: ["Create or edit keys", "Copy, roll and revoke credentials", "Track credit burn and usage"],
  },
  "/providers": {
    title: "Providers",
    description: "Upstream model providers, credentials and circuit state.",
    bullets: ["Connect a new provider", "Probe connectivity", "Edit or delete upstreams"],
  },
  "/mcp": {
    title: "MCP servers",
    description: "Model Context Protocol servers and the tools they expose to callers.",
    bullets: ["Inspect connected servers and tools", "Edit server configuration", "Reconnect disconnected servers"],
  },
  "/mcp/analytics": {
    title: "MCP analytics",
    description: "Per-tool latency, error breakdown and call volume for MCP tools.",
    bullets: ["Compare tools and servers", "Spot errors and latency", "Export usage rows"],
  },
  "/mcp/configuration": {
    title: "MCP configuration",
    description: "Registry, connection defaults and per-server MCP settings.",
    bullets: ["Manage secrets and endpoints", "Sync the registry", "Save or reset defaults"],
  },
  "/ip-access": {
    title: "IP access",
    description: "Allow and deny rules evaluated before authentication and routing.",
    bullets: ["Add CIDR rules", "Edit or remove entries", "Review observed addresses"],
  },
  "/users": {
    title: "Users",
    description: "Console operators and their roles.",
    bullets: ["Invite or create an account", "Change roles and status", "Remove access"],
  },
  "/configuration": {
    title: "Configuration",
    description: "Gateway-wide defaults: system prompt, mail settings and alerting.",
    bullets: ["Edit the default system prompt", "Configure mail delivery", "Send test alerts and digests"],
  },
  "/access": {
    title: "Access",
    description: "Admin API tokens and policy rules for programmatic access.",
    bullets: ["Create tokens with a role and expiry", "Revoke existing tokens", "Review policy rules"],
  },
  "/trash": {
    title: "Trash",
    description: "Soft-deleted keys, routes and providers awaiting restore or permanent deletion.",
    bullets: ["View a deleted item", "Restore or purge entries", "Empty the trash"],
  },
  "/settings": {
    title: "Settings",
    description: "Console preferences, session policy, localization and appearance.",
    bullets: ["Edit your console profile", "Manage active sessions", "Rotate admin tokens"],
  },
};

const PAGE_GROUP: Record<string, string> = Object.fromEntries(
  NAV.flatMap((group) => group.items.flatMap((item) => [
    [item.to, group.label],
    ...(item.children ?? []).map((child) => [child.to, item.label] as [string, string]),
  ])),
);

interface MeResponse {
  username?: string;
  role?: string;
  email?: string | null;
  user?: { username?: string; role?: string; email?: string | null };
}

const navItemBase =
  "relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13.5px] transition-colors";
const navItemIdle = "text-muted hover:bg-surface hover:text-foreground";
const navItemActive =
  "bg-surface font-medium text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] before:absolute before:left-0 before:top-1/2 before:h-4 before:w-[2px] before:-translate-y-1/2 before:rounded-full before:bg-brass";

export function Layout() {
  const { mode, signOut } = useAuth();
  const { t, lang, setLang, languages } = useI18n();
  const { resolved: theme, setMode: setThemeMode } = useTheme();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [panel, setPanel] = useState<"bell" | "info" | "profile" | null>(null);
  const [me, setMe] = useState<{ username: string; role: string; email: string | null } | null>(null);
  const [auditRows, setAuditRows] = useState<AuditRow[] | null>(null);
  const [auditFailed, setAuditFailed] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const infoRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode !== "session") {
      setMe(null);
      return;
    }
    let cancelled = false;
    api<MeResponse>("/admin/auth/me")
      .then((data) => {
        if (cancelled) return;
        const source = data.user ?? data;
        if (source.username) setMe({ username: source.username, role: source.role ?? "admin", email: source.email ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => setPanel(null), [path]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!panel) return;
    function onPress(event: MouseEvent) {
      const target = event.target as Node;
      if ([bellRef, infoRef, profileRef].some((ref) => ref.current?.contains(target))) return;
      setPanel(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPanel(null);
    }
    document.addEventListener("mousedown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  useEffect(() => {
    if (panel !== "bell") return;
    const controller = new AbortController();
    setAuditFailed(false);
    if (!auditRows) setAuditRows(null);
    api<AuditRow[]>("/admin/audit?limit=4&page=0", { signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setAuditRows(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAuditFailed(true);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  useEffect(() => {
    if (!menuOpen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [menuOpen]);

  if (mode !== "token" && mode !== "session" && mode !== "proxy") {
    if (mode === "login" || mode === "setup") return <Login />;
    return <TopProgress label={t("Checking how this console is authenticated…")} />;
  }

  const displayName = me?.username || (mode === "proxy" ? "Operator" : mode === "session" ? "Operator" : "Admin");
  const initial = displayName.slice(0, 1).toUpperCase() || "P";
  const roleLabel = me?.role
    ? me.role.slice(0, 1).toUpperCase() + me.role.slice(1)
    : mode === "proxy"
      ? "SSO"
      : mode === "session"
        ? "Admin"
        : "Admin token";
  const info = PAGE_INFO[path] ?? PAGE_INFO["/"];
  const groupLabel = PAGE_GROUP[path];
  const popover =
    "absolute right-0 top-[calc(100%+8px)] z-50 w-[360px] max-w-[calc(100vw-28px)] rounded-xl border border-separator bg-overlay p-2 text-overlay-foreground shadow-overlay";
  const popHead = "flex items-center justify-between gap-3 px-2.5 pb-2 pt-1.5";

  function openInvite() {
    setPanel(null);
    if (path === "/users") {
      window.dispatchEvent(new CustomEvent("path:invite"));
      return;
    }
    try {
      sessionStorage.setItem("path.admin.invite", "1");
    } catch {
      // ignore
    }
    navigate({ to: "/users" });
  }

  const navGroups = (
    <nav className="flex flex-col gap-6" aria-label={t("Primary")}>
      {NAV.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <p className="mb-2 px-3 text-xs font-normal text-muted">{t(group.label)}</p>
          {group.items.map((item) => {
            const active = path === item.to;
            const sectionActive = path === item.to || path.startsWith(item.to + "/");
            const Icon = NAV_ICONS[item.to] ?? LayoutDashboard;
            return (
              <div key={item.to} className="flex flex-col gap-0.5">
                <Link
                  to={item.to}
                  className={`${navItemBase} ${active ? navItemActive : navItemIdle}`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={16} className={active ? "shrink-0 text-brass" : "shrink-0"} />
                  <span>{t(item.label)}</span>
                </Link>
                {item.children && sectionActive
                  ? item.children.map((child) => (
                      <Link
                        key={child.to}
                        to={child.to}
                        className={
                          path === child.to
                            ? "flex h-8 items-center rounded-lg pl-9 pr-3 text-[13px] font-medium text-foreground"
                            : "flex h-8 items-center rounded-lg pl-9 pr-3 text-[13px] text-muted hover:bg-surface hover:text-foreground"
                        }
                        aria-current={path === child.to ? "page" : undefined}
                      >
                        <span>{t(child.label)}</span>
                      </Link>
                    ))
                  : null}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const profileMenu = panel === "profile" ? (
    <Card className="absolute inset-x-0 bottom-[calc(100%+8px)] z-50 gap-0.5 rounded-xl border border-separator bg-overlay p-2 text-overlay-foreground shadow-overlay">
      <div className="mb-1 flex flex-col gap-0.5 border-b border-separator px-2.5 pb-2.5 pt-2">
        <strong className="text-[13px] font-medium">{displayName}</strong>
        <span className="truncate text-xs text-muted">{me?.email || authLabel(mode, t)}</span>
      </div>
      <Link to="/settings" className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] hover:bg-surface-secondary" onClick={() => setPanel(null)}>
        <Settings size={15} /> {t("Settings")}
      </Link>
      <Link to="/audit" className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] hover:bg-surface-secondary" onClick={() => setPanel(null)}>
        <ScrollText size={15} /> {t("Audit log")}
      </Link>
      <div className="my-1 h-px bg-separator" />
      <label className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted">
        <Languages size={15} />
        <span>{t("Language")}</span>
        <select
          value={lang}
          aria-label={t("Language")}
          onChange={(e) => setLang(e.target.value as typeof lang)}
          className="ml-auto h-7 rounded-lg border border-separator bg-field px-1.5 text-xs text-foreground"
        >
          {languages.map((language) => (
            <option key={language.id} value={language.id}>{language.label}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-xs text-muted">
        <span>{t("Gateway")}</span>
        <code className="truncate font-mono text-xs">{trimOrigin(gatewayOrigin) || "same origin"}</code>
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-xs text-muted">
        <span>{t("Auth")}</span>
        <code className="truncate font-mono text-xs">{authLabel(mode, t)}</code>
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-xs text-muted">
        <span>{t("Build")}</span>
        <code className="truncate font-mono text-xs">{__BUILD_ID__}</code>
      </div>
      {mode === "token" || mode === "session" ? (
        <>
          <div className="my-1 h-px bg-separator" />
          <Button variant="danger-soft" size="sm" className="w-full justify-start" onPress={signOut}>
            <LogOut size={15} /> {t("Sign out")}
          </Button>
        </>
      ) : null}
    </Card>
  ) : null;

  return (
    <div className="grid min-h-screen grid-cols-[248px_minmax(0,1fr)] bg-background text-foreground max-[1000px]:grid-cols-1">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[120] focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:text-accent-foreground">
        {t("Skip to content")}
      </a>

      <aside className="sticky top-0 flex h-screen w-[248px] flex-col gap-5 overflow-y-auto border-r border-separator bg-background-secondary px-3 pb-4 pt-5 max-[1000px]:hidden">
        <Link to="/" className="flex items-center gap-2.5 px-2 py-1 text-left" aria-label="Path admin">
          <Route size={19} className="shrink-0 text-brass" />
          <span className="flex items-baseline gap-1.5">
            <strong className="text-[17px] font-medium leading-none">Path</strong>
            <span className="text-xs text-muted">Admin</span>
          </span>
        </Link>

        {navGroups}

        <div className="mt-auto flex flex-col gap-2 border-t border-separator pt-3">
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left hover:bg-surface"
              onClick={() => setPanel(panel === "profile" ? null : "profile")}
              aria-haspopup="menu"
              aria-expanded={panel === "profile"}
            >
              <Avatar size="sm" className="size-8 shrink-0 bg-surface-secondary text-foreground">
                <Avatar.Fallback className="text-xs font-medium">{initial}</Avatar.Fallback>
              </Avatar>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <strong className="truncate text-[13px] font-medium text-foreground">{displayName}</strong>
                <small className="mt-0.5 text-xs font-normal text-muted">{roleLabel}</small>
              </span>
              <ChevronDown size={14} className="shrink-0 text-muted" />
            </button>
            {profileMenu}
          </div>
          <div className="flex items-center justify-between px-2 pb-1 font-mono text-xs text-muted">
            <span>Path admin</span>
            <span>v0.1.0</span>
          </div>
        </div>
      </aside>

      {menuOpen ? (
        <div className="fixed inset-0 z-50 bg-backdrop min-[1001px]:hidden" onClick={() => setMenuOpen(false)}>
          <div className="fixed inset-y-0 right-0 flex w-80 max-w-[88vw] flex-col gap-5 overflow-y-auto bg-overlay p-4 text-overlay-foreground shadow-overlay" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-separator pb-3">
              <span className="flex items-center gap-2.5 px-1">
                <Route size={19} className="text-brass" />
                <strong className="text-[17px] font-medium">Path</strong>
                <span className="text-xs text-muted">Admin</span>
              </span>
              <Button isIconOnly size="sm" variant="ghost" aria-label={t("Close menu")} onPress={() => setMenuOpen(false)}>
                <X size={18} />
              </Button>
            </div>
            {navGroups}
            <div className="mt-auto flex flex-col gap-3 border-t border-separator pt-3">
              <span className="flex items-center gap-2.5 px-2">
                <Avatar size="sm" className="size-8 bg-surface-secondary text-foreground"><Avatar.Fallback className="text-xs font-medium">{initial}</Avatar.Fallback></Avatar>
                <span className="flex flex-col">
                  <strong className="text-[13px] font-medium">{displayName}</strong>
                  <small className="text-xs font-normal text-muted">{roleLabel}</small>
                </span>
              </span>
              {mode === "token" || mode === "session" ? (
                <Button variant="danger-soft" size="sm" onPress={signOut}>{t("Sign out")}</Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-separator bg-background/95 px-8 max-[1000px]:px-4 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-3">
            <Button isIconOnly size="sm" variant="ghost" className="min-[1001px]:hidden" aria-label={t("Toggle navigation")} onPress={() => setMenuOpen((open) => !open)}>
              <PanelLeft size={18} />
            </Button>
            <span className="flex min-w-0 items-center gap-2 text-[13px]">
              {groupLabel ? (
                <>
                  <span className="hidden truncate text-muted sm:inline">{t(groupLabel)}</span>
                  <span className="hidden text-muted/60 sm:inline" aria-hidden="true">/</span>
                </>
              ) : null}
              <span className="truncate font-medium text-foreground">{t(info.title)}</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className="mr-1 hidden h-9 items-center gap-2 rounded-[10px] border border-separator bg-surface px-3 text-[13px] text-muted hover:border-border-secondary hover:text-foreground md:flex"
              onClick={() => setPaletteOpen(true)}
              aria-label={t("Search the console")}
            >
              <Search size={15} />
              <span>{t("Search")}</span>
              <kbd className="ml-4 rounded border border-separator bg-background px-1.5 py-0.5 font-mono text-xs text-muted">⌘K</kbd>
            </button>
            <Button isIconOnly size="sm" variant="ghost" className="md:hidden" aria-label={t("Search the console")} onPress={() => setPaletteOpen(true)}>
              <Search size={17} />
            </Button>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
              onPress={() => setThemeMode(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <SunIcon size={17} /> : <MoonIcon size={17} />}
            </Button>
            <div className="relative" ref={bellRef}>
              <Button isIconOnly size="sm" variant="ghost" aria-label={t("Notifications")} onPress={() => setPanel(panel === "bell" ? null : "bell")}>
                <Bell size={17} />
              </Button>
              {panel === "bell" ? (
                <div className={popover} role="dialog" aria-label={t("Notifications")}>
                  <div className={popHead}>
                    <h3 className="m-0 text-[13px] font-medium">{t("Notifications")}</h3>
                    <Button isIconOnly size="sm" variant="ghost" aria-label={t("Close")} onPress={() => setPanel(null)}>
                      <X size={15} />
                    </Button>
                  </div>
                  <div className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
                    {auditFailed ? (
                      <p className="m-0 px-2.5 py-4 text-center text-xs text-muted">{t("Could not load recent activity.")}</p>
                    ) : auditRows === null ? (
                      <p className="m-0 px-2.5 py-4 text-center text-xs text-muted">{t("Loading…")}</p>
                    ) : auditRows.length === 0 ? (
                      <p className="m-0 px-2.5 py-4 text-center text-xs text-muted">{t("No recent admin activity.")}</p>
                    ) : (
                      auditRows.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface-secondary"
                          onClick={() => {
                            setPanel(null);
                            navigate({ to: "/audit" });
                          }}
                        >
                          <ScrollText size={15} className="mt-0.5 shrink-0 text-muted" />
                          <span className="flex min-w-0 flex-col">
                            <strong className="truncate font-mono text-xs font-normal text-foreground">{row.action}</strong>
                            <small className="truncate text-xs text-muted">
                              {row.actor}{row.target ? ` · ${row.target}` : ""} · {when(row.at)}
                            </small>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    className="mt-1 w-full rounded-lg border-t border-separator px-2.5 py-2 text-left text-[13px] text-foreground hover:bg-surface-secondary"
                    onClick={() => { setPanel(null); navigate({ to: "/audit" }); }}
                  >
                    {t("View audit log")}
                  </button>
                </div>
              ) : null}
            </div>
            <div className="relative" ref={infoRef}>
              <Button isIconOnly size="sm" variant="ghost" aria-label={t("Page info")} onPress={() => setPanel(panel === "info" ? null : "info")}>
                <Info size={17} />
              </Button>
              {panel === "info" ? (
                <div className={popover} role="dialog" aria-label={t("Page info")}>
                  <div className={popHead}>
                    <h3 className="m-0 text-[13px] font-medium">{t("Page info")}</h3>
                    <Button isIconOnly size="sm" variant="ghost" aria-label={t("Close")} onPress={() => setPanel(null)}>
                      <X size={15} />
                    </Button>
                  </div>
                  <div className="px-2.5 pb-2.5">
                    <strong className="text-[14px] font-medium">{t(info.title)}</strong>
                    <p className="mb-3 mt-1 text-[13px] leading-relaxed text-muted">{t(info.description)}</p>
                    <span className="mb-2 block text-xs text-muted">{t("What you can do")}</span>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {info.bullets.map((bullet) => (
                        <li key={bullet} className="text-[13px] leading-snug text-foreground">
                          {t(bullet)}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </div>
            <Button size="sm" variant="secondary" className="ml-1" onPress={openInvite}>
              <UserPlus size={15} /> {t("Invite")}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] min-w-0 flex-1 px-8 pb-16 pt-7 max-[1000px]:px-4" id="main-content" tabIndex={-1} ref={mainRef}>
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

function trimOrigin(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}
