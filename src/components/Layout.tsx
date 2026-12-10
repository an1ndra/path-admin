import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { Login } from "../pages/Login";
import { gatewayOrigin } from "../api";
import { NAV } from "../nav";
import { CommandPalette } from "./CommandPalette";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "../styles/shell.css";

/**
 * Indeterminate progress bar pinned to the top of the viewport. Used while the
 * auth mode is still being detected — before the shell (and its sidebar) exists —
 * so there is no visible text, only the bar; `label` is for assistive tech.
 */
export function TopProgress({ label }: { label: string }) {
  return (
    <div className="top-progress" role="progressbar" aria-label={label} aria-busy="true">
      <span className="top-progress-bar" aria-hidden="true" />
    </div>
  );
}

/** How this tab authenticated: the footer used to say "Admin token" even for a session. */
function authLabel(mode: string, t: (key: string) => string): string {
  if (mode === "proxy") return t("SSO proxy");
  if (mode === "session") return t("Console session");
  return t("Admin token");
}

export function Layout() {
  const { mode, signOut } = useAuth();
  const { t, lang, setLang, languages } = useI18n();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (menuOpen) wasOpen.current = true;
  }, [menuOpen]);

  // ⌘K / Ctrl-K opens the palette from anywhere in the console.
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

  // Rotating or resizing past the drawer breakpoint must not leave an open drawer
  // rendered without its media-query styles (and with the page scroll locked).
  useEffect(() => {
    const media = window.matchMedia("(max-width: 820px)");
    const onChange = () => {
      if (!media.matches) setMenuOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // A route change closes the drawer and moves focus to the new page, so a keyboard
  // user does not land back on <body>.
  useEffect(() => {
    if (!wasOpen.current) return;
    wasOpen.current = false;
    setMenuOpen(false);
    mainRef.current?.focus();
  }, [path]);

  useEffect(() => {
    if (!menuOpen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = menuRef.current?.querySelector<HTMLElement>("a, button");
    first?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !menuRef.current) return;
      const focusable = Array.from(
        menuRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
      );
      if (focusable.length === 0) return;
      const start = focusable[0];
      const end = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === start) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        start.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [menuOpen]);

  if (mode === "token" || mode === "session" || mode === "proxy") {
    // authenticated (or SSO); render the shell
  } else if (mode === "login" || mode === "setup") {
    return <Login />;
  } else {
    return <TopProgress label={t("Checking how this console is authenticated…")} />;
  }

  return (
    <div className="shell">
      <a className="shell-skip" href="#main-content">
        {t("Skip to content")}
      </a>

      <aside className="sidebar shell-sidebar">
        <div className="brand shell-brand">
          <span className="dot" aria-hidden="true" />
          <div className="shell-brand-text">
            <span className="shell-brand-name">Path</span>
            <span className="shell-brand-sub">{t("LLM gateway")}</span>
          </div>
        </div>

        <button
          type="button"
          className="shell-search"
          onClick={() => setPaletteOpen(true)}
          aria-label={t("Search the console")}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">
            <path
              d="M10.5 10.5 14 14M11.5 6.75a4.75 4.75 0 1 1-9.5 0 4.75 4.75 0 0 1 9.5 0Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>{t("Search…")}</span>
          <kbd className="palette-kbd">⌘K</kbd>
        </button>

        <nav className="shell-nav" aria-label={t("Primary")}>
          {NAV.map((group) => (
            <div className="shell-nav-group" key={group.label}>
              <p className="shell-nav-label">{t(group.label)}</p>
              {group.items.map((item) => {
                const active = path === item.to;
                const sectionActive = path === item.to || path.startsWith(item.to + "/");
                return (
                  <div key={item.to}>
                    <Link
                      to={item.to}
                      className={active ? "nav shell-nav-link active" : "nav shell-nav-link"}
                      aria-current={active ? "page" : undefined}
                    >
                      {t(item.label)}
                    </Link>
                    {item.children && sectionActive
                      ? item.children.map((child) => (
                          <Link
                            key={child.to}
                            to={child.to}
                            className={
                              path === child.to
                                ? "nav shell-nav-link shell-nav-sublink active"
                                : "nav shell-nav-link shell-nav-sublink"
                            }
                            aria-current={path === child.to ? "page" : undefined}
                          >
                            {t(child.label)}
                          </Link>
                        ))
                      : null}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        <button
          type="button"
          className="shell-search-icon"
          onClick={() => setPaletteOpen(true)}
          aria-label={t("Search the console")}
        >
          <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true" focusable="false">
            <path
              d="M10.5 10.5 14 14M11.5 6.75a4.75 4.75 0 1 1-9.5 0 4.75 4.75 0 0 1 9.5 0Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <button
          ref={toggleRef}
          type="button"
          className="shell-menu-toggle"
          aria-label={menuOpen ? t("Close menu") : t("Open menu")}
          aria-expanded={menuOpen}
          aria-controls="shell-mobile-menu"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? (
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
              <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          )}
        </button>

        <div className="sidebar-foot shell-foot">
          <FootRow label={t("Language")} className="shell-foot-lang">
            <select
              className="shell-lang"
              value={lang}
              aria-label={t("Language")}
              title={lang === "en" ? undefined : t("Navigation and headings are translated; some page text is English-only.")}
              onChange={(e) => setLang(e.target.value as typeof lang)}
            >
              {languages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.label}
                </option>
              ))}
            </select>
          </FootRow>
          <FootRow label={t("Gateway")} className="shell-foot-gateway">
            <code className="shell-foot-origin" title={gatewayOrigin || "same origin"}>
              {trimOrigin(gatewayOrigin) || "same origin"}
            </code>
          </FootRow>
          <FootRow label={t("Auth")} className="shell-foot-auth">
            <span className="shell-foot-value">{authLabel(mode, t)}</span>
          </FootRow>
          <FootRow label={t("Build")} className="shell-foot-build">
            <code className="shell-foot-hash" title={`build ${__BUILD_ID__}`}>
              {__BUILD_ID__}
            </code>
          </FootRow>
          {mode === "token" || mode === "session" ? (
            <button type="button" className="link shell-signout" onClick={signOut}>
              {t("Sign out")}
            </button>
          ) : null}
        </div>
      </aside>

      {menuOpen ? (
        <>
          <div
            className="shell-mobile-backdrop"
            aria-hidden="true"
            onMouseDown={() => {
              setMenuOpen(false);
              toggleRef.current?.focus();
            }}
          />
        </>
      ) : null}

      <div
        className="shell-mobile-menu"
        id="shell-mobile-menu"
        ref={menuRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("Menu")}
        hidden={!menuOpen}
      >
        <div className="shell-mobile-head">
          <span className="shell-brand">
            <span className="dot" aria-hidden="true" />
            <span className="shell-brand-name">Path</span>
          </span>
          <button
            type="button"
            className="shell-mobile-close"
            aria-label={t("Close menu")}
            onClick={() => {
              setMenuOpen(false);
              toggleRef.current?.focus();
            }}
          >
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <nav className="shell-mobile-nav" aria-label={t("Primary")}>
          {NAV.map((group) => (
            <div className="shell-mobile-group" key={group.label}>
              <p className="shell-nav-label">{t(group.label)}</p>
              {group.items.map((item) => {
                const active = path === item.to;
                const sectionActive = path === item.to || path.startsWith(item.to + "/");
                return (
                  <div key={item.to}>
                    <Link
                      to={item.to}
                      className={active ? "shell-mobile-link active" : "shell-mobile-link"}
                      aria-current={active ? "page" : undefined}
                    >
                      {t(item.label)}
                    </Link>
                    {item.children && sectionActive
                      ? item.children.map((child) => (
                          <Link
                            key={child.to}
                            to={child.to}
                            className={
                              path === child.to
                                ? "shell-mobile-link shell-nav-sublink active"
                                : "shell-mobile-link shell-nav-sublink"
                            }
                            aria-current={path === child.to ? "page" : undefined}
                          >
                            {t(child.label)}
                          </Link>
                        ))
                      : null}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="shell-mobile-foot">
          <div>
            <span>{t("Language")}</span>
            <select
              className="shell-lang"
              value={lang}
              aria-label={t("Language")}
              title={lang === "en" ? undefined : t("Navigation and headings are translated; some page text is English-only.")}
              onChange={(e) => setLang(e.target.value as typeof lang)}
            >
              {languages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span>{t("Gateway")}</span>
            <code>{trimOrigin(gatewayOrigin) || "same origin"}</code>
          </div>
          <div>
            <span>{t("Auth")}</span>
            <code>{authLabel(mode, t)}</code>
          </div>
          <div>
            <span>{t("Build")}</span>
            <code>{__BUILD_ID__}</code>
          </div>
          {mode === "token" || mode === "session" ? (
            <button type="button" className="shell-mobile-signout" onClick={signOut}>
              {t("Sign out")}
            </button>
          ) : null}
        </div>
      </div>

      <main className="content" id="main-content" tabIndex={-1} ref={mainRef}>
        <Outlet />
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

function FootRow({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className ? `shell-foot-row ${className}` : "shell-foot-row"}>
      <span className="shell-foot-label">{label}</span>
      {children}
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
