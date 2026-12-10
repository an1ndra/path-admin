import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useNavigate } from "@tanstack/react-router";
import { api } from "../api";
import { NAV } from "../nav";
import { num, usd } from "../format";
import type { EndUserRow, KeyRow, ProviderRow, RouteRow } from "../types";

interface Entry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
  /** Extra words that should match a query, e.g. a key's prefix. */
  keywords?: string;
}

const PAGE_ENTRIES: Entry[] = NAV.flatMap((group) =>
  group.items.flatMap((item) => [
    {
      id: `page:${item.to}`,
      group: "Pages",
      label: item.label,
      hint: group.label,
      href: item.to,
      keywords: group.label,
    },
    ...(item.children ?? []).map((child) => ({
      id: `page:${child.to}`,
      group: "Pages",
      label: `${item.label} — ${child.label}`,
      hint: group.label,
      href: child.to,
      keywords: `${group.label} ${item.label} ${child.label}`,
    })),
  ]),
);

/**
 * ⌘K / Ctrl-K palette over pages and the things an operator looks up by name:
 * client keys, routes, providers and end users. Entities load when the palette
 * opens, not on every page, and a failed lookup just leaves that group empty.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [entities, setEntities] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    input.current?.focus();
    const controller = new AbortController();
    setLoading(true);
    const get = <T,>(path: string) => api<T>(path, { signal: controller.signal });
    Promise.allSettled([
      get<KeyRow[]>("/admin/keys"),
      get<RouteRow[]>("/admin/routes"),
      get<ProviderRow[]>("/admin/providers"),
      get<EndUserRow[]>("/admin/end-users?limit=200"),
    ]).then(([keys, routes, providers, endUsers]) => {
      if (controller.signal.aborted) return;
      const next: Entry[] = [];
      if (keys.status === "fulfilled") {
        for (const key of keys.value) {
          next.push({
            id: `key:${key.id}`,
            group: t("Client keys"),
            label: key.name,
            hint: t("{amount} used · {state}", { amount: usd(key.used_usd), state: key.enabled ? t("active") : t("revoked") }),
            href: `/usage?keyId=${key.id}`,
            keywords: key.prefix ?? "",
          });
        }
      }
      if (routes.status === "fulfilled") {
        for (const route of routes.value) {
          next.push({
            id: `route:${route.id}`,
            group: t("Routes"),
            label: route.public_model_id,
            hint: `→ ${route.provider}/${route.upstream_model_id}`,
            href: "/routes",
            keywords: `${route.provider} ${route.upstream_model_id} ${route.strategy}`,
          });
        }
      }
      if (providers.status === "fulfilled") {
        for (const provider of providers.value) {
          next.push({
            id: `provider:${provider.id}`,
            group: t("Providers"),
            label: provider.slug,
            hint: `${provider.type} · ${provider.circuit_state}`,
            href: "/providers",
            keywords: provider.display_name,
          });
        }
      }
      if (endUsers.status === "fulfilled") {
        for (const endUser of endUsers.value) {
          next.push({
            id: `enduser:${endUser.end_user}`,
            group: t("End users"),
            label: endUser.end_user,
            hint: t("{count} calls · {cost}{blocked}", { count: num(endUser.requests), cost: usd(endUser.cost_usd), blocked: endUser.blocked ? ` · ${t("blocked")}` : "" }),
            href: `/usage?endUser=${encodeURIComponent(endUser.end_user)}`,
          });
        }
      }
      setEntities(next);
      setLoading(false);
    });
    return () => controller.abort();
  }, [open]);

  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const all = [...PAGE_ENTRIES, ...entities];
    if (words.length === 0) return all.slice(0, 40);
    const scored = all
      .map((entry) => {
        const haystack = `${entry.label} ${entry.group} ${entry.hint ?? ""} ${entry.keywords ?? ""}`.toLowerCase();
        if (!words.every((word) => haystack.includes(word))) return null;
        // A prefix match on the label wins over a mid-string match elsewhere.
        const rank = entry.label.toLowerCase().startsWith(words[0]) ? 0 : 1;
        return { entry, rank };
      })
      .filter((value): value is { entry: Entry; rank: number } => value !== null)
      .sort((a, b) => a.rank - b.rank || a.entry.label.localeCompare(b.entry.label));
    return scored.slice(0, 40).map((value) => value.entry);
  }, [entities, query]);

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, results.length - 1)));
  }, [results.length]);

  // Keep the highlighted row visible while arrowing through a long list.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  function choose(entry: Entry | undefined) {
    if (!entry) return;
    onClose();
    navigate({ href: entry.href });
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(results.length - 1, current + 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      choose(results[active]);
    }
  }

  let lastGroup = "";

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("Search the console")}>
        <input
          ref={input}
          className="palette-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t("Search pages, keys, routes, providers, end users…")}
          aria-label={t("Search")}
          autoComplete="off"
          spellCheck={false}
        />
        <ul className="palette-list" role="listbox" aria-label={t("Results")} ref={listRef}>
          {results.length === 0 ? (
            <li className="palette-empty">
              {loading ? t("Loading…") : t("Nothing matches “{q}”.", { q: query.trim() })}
            </li>
          ) : (
            results.map((entry, index) => {
              const group = entry.group !== lastGroup ? entry.group : null;
              lastGroup = entry.group;
              return (
                <li key={entry.id} role="presentation">
                  {group ? (
                    <div className="palette-group" role="presentation">
                      {group}
                    </div>
                  ) : null}
                  <div
                    role="option"
                    aria-selected={index === active}
                    className="palette-item"
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(entry)}
                  >
                    <span>{entry.label}</span>
                    {entry.hint ? <span className="palette-hint">{entry.hint}</span> : null}
                  </div>
                </li>
              );
            })
          )}
        </ul>
        <div className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to move
          </span>
          <span>
            <kbd>↵</kbd> to open
          </span>
          <span>
            <kbd>{t("esc")}</kbd> to close
          </span>
        </div>
      </div>
    </div>
  );
}
