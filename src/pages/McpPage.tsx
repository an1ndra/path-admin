import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Button,
  Card,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  SearchField,
  Select,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import {
  Activity,
  Pencil,
  Plus,
  Power,
  RotateCw,
  ChevronRightIcon,
  EllipsisIcon,
  Globe,
  Search,
  SlidersHorizontal,
  TerminalIcon,
  Trash2,
} from "../components/icons";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { SkeletonTable } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { ms, num, when } from "../format";
import type { McpCatalogueEntry, McpProbe, McpServerRow, McpStats } from "../types";

type ChipTone = "neutral" | "good" | "warn" | "bad" | "info";

function StatusChip({
  tone = "neutral",
  dot = false,
  className = "",
  children,
}: {
  tone?: ChipTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const color =
    tone === "good"
      ? "success"
      : tone === "warn"
        ? "warning"
        : tone === "bad"
          ? "danger"
          : tone === "info"
            ? "accent"
            : "default";
  return (
    <Chip color={color} variant="soft" size="sm" className={className}>
      <Chip.Label className="inline-flex items-center gap-1.5">
        {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
        {children}
      </Chip.Label>
    </Chip>
  );
}

function SectionCard({
  title,
  hint,
  actions,
  className = "",
  contentClassName,
  children,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card
      className={`min-w-0 gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 shadow-none ${className}`}
    >
      <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pb-4 pt-5">
        <div className="flex min-w-0 flex-col gap-1">
          <Card.Title className="text-base font-medium leading-6  text-foreground">
            {title}
          </Card.Title>
          {hint ? (
            <Card.Description className="text-xs leading-5 text-muted">{hint}</Card.Description>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </Card.Header>
      <Card.Content className={`min-w-0 gap-0 ${contentClassName ?? "px-5 pb-5"}`}>
        {children}
      </Card.Content>
    </Card>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="gap-1 rounded-2xl border border-separator bg-surface p-4 shadow-none">
      <span className="text-xs font-medium   text-muted">{label}</span>
      <span className="text-[26px] font-medium leading-tight  tabular-nums text-foreground">
        {value}
      </span>
      {sub ? <span className="text-xs text-muted">{sub}</span> : null}
    </Card>
  );
}

function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="m-0 py-2 text-sm text-muted">{children}</p>;
}

function SelectField({
  label,
  value,
  onChange,
  options,
  hint,
  disabledKeys,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ id: string; label: string; textValue?: string }>;
  hint?: string;
  disabledKeys?: string[];
  className?: string;
}) {
  return (
    <Select
      className={`flex w-full flex-col gap-1.5 ${className}`}
      selectedKey={value}
      onSelectionChange={(key) => {
        if (key != null) onChange(String(key));
      }}
      disabledKeys={disabledKeys}
      placeholder={label}
    >
      <Label className="text-xs font-medium text-foreground">{label}</Label>
      <Select.Trigger className="w-full">
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      {hint ? <Description className="text-xs text-muted">{hint}</Description> : null}
      <Select.Popover>
        <ListBox>
          {options.map((option) => (
            <ListBox.Item key={option.id} id={option.id} textValue={option.textValue ?? option.label}>
              {option.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

function DialogField({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
  required = false,
  type,
  disabled = false,
  autoComplete,
  spellCheck = true,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  type?: string;
  disabled?: boolean;
  autoComplete?: string;
  spellCheck?: boolean;
}) {
  return (
    <TextField
      className="flex min-w-0 flex-col gap-1.5"
      value={value}
      onChange={onChange}
      isDisabled={disabled}
      isRequired={required}
    >
      <Label className="text-xs font-medium text-foreground">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </Label>
      <Input
        id={id}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        spellCheck={spellCheck}
        className="w-full"
      />
      {hint ? <Description className="text-xs text-muted">{hint}</Description> : null}
    </TextField>
  );
}

/**
 * Remote MCP servers. The admin connects a vendor once and holds its token; clients reach
 * every server through the gateway with their own `sk-gw-...` key, so a vendor credential
 * never reaches a user's machine.
 */
export function McpPage() {
  const { t } = useI18n();
  const toast = useToast();
  const catalogue = useAsync(
    () => api<McpCatalogueEntry[]>("/admin/mcp/catalogue"),
    [],
    "admin:mcp:catalogue",
  );
  const servers = useAsync(() => api<McpServerRow[]>("/admin/mcp/servers"), [], "admin:mcp:servers");
  const stats = useAsync(
    () => api<McpStats>("/admin/mcp/stats?window=24h"),
    [],
    "admin:mcp:stats:24h",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [installing, setInstalling] = useState(false);
  const [installChoice, setInstallChoice] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "enabled" | "disabled" | "new">("all");
  const [catalogueEdit, setCatalogueEdit] = useState<McpCatalogueEntry | "new" | null>(null);
  const [catalogueDelete, setCatalogueDelete] = useState<McpCatalogueEntry | null>(null);
  const [rotating, setRotating] = useState<McpServerRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServerRow | null>(null);
  const [probe, setProbe] = useState<McpProbe | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const installed = useMemo(
    () => new Set((servers.data ?? []).map((server) => server.slug)),
    [servers.data],
  );

  async function reload() {
    servers.reload();
    catalogue.reload();
    stats.reload();
  }

  async function probeServer(row: McpServerRow) {
    toast.info(t("Probing {slug}…", { slug: row.slug }));
    setProbe(null);
    try {
      const result = await send<McpProbe>("POST", `/admin/mcp/servers/${row.id}/probe`);
      setProbe(result);
      toast.success(
        result.ok
          ? (result.tool_count === 1
              ? t("{slug}: {count} tool in {ms}ms", { slug: row.slug, count: result.tool_count, ms: result.latency_ms })
              : t("{slug}: {count} tools in {ms}ms", { slug: row.slug, count: result.tool_count, ms: result.latency_ms }))
          : t("{slug}: {error}", { slug: row.slug, error: result.error ?? t("Probe failed") }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Probe failed"));
    }
  }

  async function toggle(row: McpServerRow) {
    setError(null);
    try {
      await send("PATCH", `/admin/mcp/servers/${row.id}`, { enabled: !row.enabled });
      toast.success(t("{slug} {state}.", { slug: row.slug, state: row.enabled ? t("enabled") : t("disabled") }));
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not change the server state"));
    }
  }

  async function remove(row: McpServerRow) {
    setBusy(true);
    setError(null);
    try {
      await send("DELETE", `/admin/mcp/servers/${row.id}`);
      toast.success(t("Removed {slug}.", { slug: row.slug }));
      setPendingDelete(null);
      setProbe(null);
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function removeCatalogue(entry: McpCatalogueEntry) {
    setBusy(true);
    setError(null);
    try {
      await send("DELETE", `/admin/mcp/catalogue/${entry.slug}`);
      toast.success(t("Removed catalogue entry {slug}.", { slug: entry.slug }));
      setCatalogueDelete(null);
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const serverBySlug = new Map((servers.data ?? []).map((row) => [row.slug, row]));
  const catalogueSlugs = new Set((catalogue.data ?? []).map((entry) => entry.slug));
  const unifiedRows = [
    ...(catalogue.data ?? []).map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      category: entry.category ?? "",
      endpoint: entry.url,
      auth: entry.auth_type,
      authHeader: entry.auth_header ?? "",
      entry,
      server: serverBySlug.get(entry.slug) ?? null,
    })),
    ...(servers.data ?? [])
      .filter((row) => !catalogueSlugs.has(row.slug))
      .map((row) => ({
        slug: row.slug,
        name: row.name,
        category: row.category ?? t("custom"),
        endpoint: row.url,
        auth: row.auth_type,
        authHeader: row.auth_header ?? "",
        entry: null as McpCatalogueEntry | null,
        server: row as McpServerRow | null,
      })),
  ];
  const visibleRows = unifiedRows.filter((row) => {
    if (stateFilter === "enabled" && !row.server?.enabled) return false;
    if (stateFilter === "disabled" && !(row.server && !row.server.enabled)) return false;
    if (stateFilter === "new" && row.server) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${row.name} ${row.slug} ${row.category} ${row.endpoint}`.toLowerCase().includes(needle);
  });
  const installedRows = servers.data ?? [];
  const enabledCount = installedRows.filter((row) => row.enabled).length;
  const exposedTools = stats.data
    ? stats.data.by_tool.length
    : probe?.ok
      ? probe.tool_count
      : null;

  const disabledInstalled = installedRows.filter((row) => !row.enabled).length;

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("MCP servers")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Model Context Protocol servers, their tools and live call volume.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            isIconOnly
            variant="secondary"
            aria-label={t("Search servers")}
            aria-expanded={showFilters}
            className="size-9 min-w-9 rounded-[10px] border border-separator bg-surface text-muted data-[hover=true]:text-foreground"
            onPress={() => setShowFilters((current) => !current)}
          >
            <Search size={15} />
          </Button>
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => {
                setError(null);
                setInstallChoice(undefined);
                setInstalling(true);
              }}
              isDisabled={!canWrite}
            >
              {t("Add server")}
            </Button>
          </span>
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={() => {
              void reload();
              toast.success(t("Registry synced"));
            }}
          >
            {t("Sync registry")}
          </Button>
        </div>
      </header>

      {!canWrite ? (
        <p
          role="note"
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-5 text-warning-soft-foreground"
        >
          {t(
            "This token is read-only. Installing, probing, rotating and removing MCP servers are disabled.",
          )}
        </p>
      ) : null}

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("Servers online")}
          value={servers.data ? `${num(enabledCount)} / ${num(installedRows.length)}` : "—"}
          sub={
            installedRows.length === 0
              ? t("no servers yet")
              : disabledInstalled > 0
                ? t("{count} awaiting re-auth", { count: num(disabledInstalled) })
                : t("all servers connected")
          }
        />
        <StatCard
          label={t("Exposed tools")}
          value={exposedTools === null ? "—" : num(exposedTools)}
          sub={t("across {count} servers", { count: num(installedRows.length) })}
        />
        <StatCard
          label={t("Calls 24h")}
          value={stats.data ? num(stats.data.requests) : "—"}
          sub={stats.data ? `p95 ${ms(stats.data.p95_latency_ms)}` : t("Gateway calls")}
        />
        <StatCard
          label={t("Error rate")}
          value={stats.data ? `${(stats.data.error_rate * 100).toFixed(2)}%` : "—"}
          sub={stats.data ? `${num(stats.data.errors)} ${t("failed calls")}` : t("Last 24h")}
        />
      </div>

      {showFilters ? (
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-separator bg-surface p-3.5">
          <SearchField className="min-w-[220px] flex-1" value={query} onChange={setQuery}>
            <Label className="text-xs text-muted">{t("Search servers")}</Label>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input
                id="mcp-server-search"
                placeholder={t("Search servers…")}
                aria-label={t("Search servers")}
              />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <div className="flex flex-col gap-1.5 text-xs text-muted">
            <span id="mcp-server-state-label">{t("State")}</span>
            <ToggleButtonGroup
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={new Set([stateFilter])}
              onSelectionChange={(keys) => {
                const next = [...keys][0];
                if (next !== undefined) setStateFilter(String(next) as typeof stateFilter);
              }}
              aria-label={t("Filter by state")}
              aria-labelledby="mcp-server-state-label"
              className="rounded-[10px] border border-separator bg-background-secondary p-1"
            >
              {(
                [
                  ["all", t("All")],
                  ["enabled", t("Enabled")],
                  ["disabled", t("Disabled")],
                  ["new", t("Not installed")],
                ] as const
              ).map(([id, label]) => (
                <ToggleButton key={id} id={id} className="rounded-[10px] px-3 text-xs">
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </div>
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              variant="ghost"
              className="h-9 rounded-[10px] px-3 text-[13px]"
              onPress={() => setCatalogueEdit("new")}
              isDisabled={!canWrite}
            >
              <Plus size={13} aria-hidden="true" />
              {t("New catalogue entry")}
            </Button>
          </span>
        </div>
      ) : null}

      {servers.loading && !servers.data && catalogue.loading && !catalogue.data ? (
        <Card className="mb-4 gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0">
          <SkeletonTable rows={4} columns={3} />
        </Card>
      ) : servers.error && catalogue.error ? (
        <ErrorNote error={servers.error} />
      ) : visibleRows.length === 0 ? (
        <Card className="mb-4 rounded-2xl border border-separator bg-surface p-6 text-center">
          <EmptyMessage>
            {query || stateFilter !== "all"
              ? t("No servers match that filter.")
              : t("No MCP servers yet. Install one from the catalogue — entries you add appear here too.")}
          </EmptyMessage>
        </Card>
      ) : (
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleRows.map((row) => {
            const server = row.server;
            const transport = server?.transport ?? row.entry?.transport ?? "streamable_http";
            const transportLabel =
              transport === "stdio" ? "STDIO" : transport === "http" ? "HTTP" : transport.toUpperCase();
            const allowlist = server?.tool_allowlist ?? row.entry?.tool_allowlist ?? "";
            const listedTools = allowlist
              .split(/[\s,]+/)
              .map((tool) => tool.trim())
              .filter(Boolean);
            const probeTools = probe && probe.ok && probe.server === row.slug ? probe.tools : [];
            const chips = probeTools.length > 0 ? probeTools : listedTools;
            const serverStats = stats.data?.by_server.find((item) => item.server === row.slug);
            const toolCount = probeTools.length > 0 ? probeTools.length : listedTools.length;
            const menuOpen = menuFor === row.slug;
            const connected = Boolean(server?.enabled);
            return (
              <Card
                key={row.slug}
                role="article"
                className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-secondary text-accent-soft-foreground"
                    >
                      {transport === "stdio" ? <TerminalIcon size={18} /> : <Globe size={18} />}
                    </span>
                    <div className="min-w-0">
                      <h2 className="m-0 truncate text-[18px] font-medium leading-6  text-foreground">
                        {row.name}
                      </h2>
                      <span className="block text-xs font-medium   text-muted">
                        {transportLabel}
                      </span>
                    </div>
                  </div>
                  <div className="relative flex shrink-0 flex-col items-end gap-1.5">
                    {!server ? (
                      <StatusChip tone="warn">{t("Not installed")}</StatusChip>
                    ) : connected ? (
                      <StatusChip tone="good">{t("Connected")}</StatusChip>
                    ) : (
                      <StatusChip tone="bad">{t("Disconnected")}</StatusChip>
                    )}
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="size-6 min-w-6 rounded-md text-muted data-[hover=true]:text-foreground"
                      aria-label={t("More actions for {name}", { name: row.name })}
                      aria-expanded={menuOpen}
                      aria-haspopup="menu"
                      onPress={() => setMenuFor((current) => (current === row.slug ? null : row.slug))}
                    >
                      <EllipsisIcon size={16} />
                    </Button>
                    {menuOpen ? (
                      <div
                        role="menu"
                        className="absolute right-0 top-10 z-30 min-w-[172px] rounded-xl border border-separator bg-overlay p-1 text-overlay-foreground shadow-overlay"
                      >
                        {!server ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                              onPress={() => {
                                setMenuFor(null);
                                setError(null);
                                setInstallChoice(row.slug);
                                setInstalling(true);
                              }}
                              isDisabled={!canWrite}
                            >
                              <Plus size={13} />
                              {t("Install")}
                            </Button>
                            {row.entry ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                                onPress={() => {
                                  setMenuFor(null);
                                  setCatalogueEdit(row.entry!);
                                }}
                                isDisabled={!canWrite}
                              >
                                <Pencil size={13} />
                                {t("Edit template")}
                              </Button>
                            ) : null}
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                              onPress={() => {
                                setMenuFor(null);
                                void probeServer(server);
                              }}
                              isDisabled={!canWrite}
                            >
                              <Activity size={13} />
                              {t("Probe")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                              onPress={() => {
                                setMenuFor(null);
                                void toggle(server);
                              }}
                              isDisabled={!canWrite}
                            >
                              <Power size={13} />
                              {server.enabled ? t("Disable") : t("Enable")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                              onPress={() => {
                                setMenuFor(null);
                                setError(null);
                                setRotating(server);
                              }}
                              isDisabled={!canWrite}
                            >
                              <RotateCw size={13} />
                              {t("Rotate")}
                            </Button>
                            {row.entry ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 w-full justify-start rounded-lg px-2.5 text-xs"
                                onPress={() => {
                                  setMenuFor(null);
                                  setCatalogueEdit(row.entry!);
                                }}
                                isDisabled={!canWrite}
                              >
                                <SlidersHorizontal size={13} />
                                {t("Template")}
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs text-danger data-[hover=true]:bg-danger-soft"
                              onPress={() => {
                                setMenuFor(null);
                                setError(null);
                                setPendingDelete(server);
                              }}
                              isDisabled={!canWrite}
                            >
                              <Trash2 size={13} />
                              {t("Delete")}
                            </Button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <p
                  className="mb-0 mt-3 truncate font-mono text-xs text-muted"
                  title={row.endpoint}
                >
                  {row.endpoint}
                </p>

                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium   text-muted">
                      {t("Tools")}
                    </span>
                    <span className="text-[17px] font-medium leading-6 tabular-nums text-foreground">
                      {toolCount > 0 ? num(toolCount) : "—"}
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium   text-muted">
                      {t("Calls 24h")}
                    </span>
                    <span className="text-[17px] font-medium leading-6 tabular-nums text-foreground">
                      {serverStats ? num(serverStats.requests) : "—"}
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium   text-muted">
                      {t("P95 latency")}
                    </span>
                    <span className="text-[17px] font-medium leading-6 tabular-nums text-foreground">
                      — 
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium   text-muted">
                    {t("Tools exposed")}
                  </span>
                  {chips.length > 0 ? (
                    <>
                      {chips.slice(0, 4).map((tool, index) => (
                        <span
                          key={`${tool}-${index}`}
                          className="rounded-[10px] bg-default-soft px-2.5 py-1 text-xs font-medium text-foreground"
                        >
                          {tool}
                        </span>
                      ))}
                      {chips.length > 4 ? (
                        <span className="text-xs text-muted">+{chips.length - 4}</span>
                      ) : null}
                    </>
                  ) : (
                    <span className="rounded-[10px] bg-default-soft px-2.5 py-1 text-xs font-medium text-foreground">
                      {t("all tools")}
                    </span>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={`min-w-0 truncate text-xs ${
                      server && !server.enabled ? "text-danger" : "text-muted"
                    }`}
                  >
                    {server
                      ? `${t("Last synced")} ${when(server.updated_at ?? server.created_at)}${
                          server.enabled ? "" : ` · ${t("needs auth")}`
                        }`
                      : t("Not installed")}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!server ? (
                      <span title={readOnlyHint} className="inline-flex">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                          onPress={() => {
                            setError(null);
                            setInstallChoice(row.slug);
                            setInstalling(true);
                          }}
                          isDisabled={!canWrite}
                        >
                          <Plus size={13} />
                          {t("Install")}
                        </Button>
                      </span>
                    ) : connected ? (
                      <span title={readOnlyHint} className="inline-flex">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                          onPress={() => void probeServer(server)}
                          isDisabled={!canWrite}
                        >
                          {t("Open tools")}
                        </Button>
                      </span>
                    ) : (
                      <span title={readOnlyHint} className="inline-flex">
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 rounded-[10px] px-3 text-xs font-medium"
                          onPress={() => {
                            setError(null);
                            setRotating(server);
                          }}
                          isDisabled={!canWrite}
                        >
                          {t("Reconnect")}
                        </Button>
                      </span>
                    )}
                    <span title={readOnlyHint} className="inline-flex">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        className="size-8 min-w-8 rounded-lg text-muted data-[hover=true]:text-foreground"
                        aria-label={
                          row.entry
                            ? t("Edit template for {name}", { name: row.name })
                            : t("Edit {name}", { name: row.name })
                        }
                        onPress={() => {
                          if (row.entry) setCatalogueEdit(row.entry);
                          else if (server) {
                            setError(null);
                            setRotating(server);
                          }
                        }}
                        isDisabled={!canWrite}
                      >
                        <Pencil size={15} />
                      </Button>
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {probe ? (
        <SectionCard
          title={t("{slug} tools", { slug: probe.server })}
          hint={probe.ok ? t("{count} reachable", { count: probe.tool_count }) : t("Probe failed")}
          className="mb-4"
          actions={
            <Button type="button" variant="ghost" size="sm" onPress={() => setProbe(null)}>
              {t("Dismiss")}
            </Button>
          }
        >
          {probe.ok ? (
            probe.tools.length === 0 ? (
              <EmptyMessage>{t("The token can reach the server but it lists no tools.")}</EmptyMessage>
            ) : (
              <p className="px-4 py-3 font-mono text-sm leading-7 text-muted">
                {probe.tools.join(" · ")}
              </p>
            )
          ) : (
            <p role="alert" className="px-4 py-3 text-xs leading-5 text-muted">
              {probe.error}
            </p>
          )}
        </SectionCard>
      ) : null}

      <Card className="gap-0 rounded-2xl border border-separator bg-surface px-5 py-4 text-foreground shadow-surface">
        <div className="flex flex-wrap items-center gap-3">
          <Chip color="accent" variant="soft" size="sm">
            <Chip.Label className="px-0 text-xs font-medium">{t("Analytics")}</Chip.Label>
          </Chip>
          <span className="text-xs leading-5 text-muted">
            {t(
              "See per-tool latency, error breakdown and caller attribution across every MCP server.",
            )}
          </span>
          <Link
            to="/mcp/analytics"
            className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            {t("Open MCP analytics")}
            <ChevronRightIcon size={13} />
          </Link>
        </div>
      </Card>

      {installing ? (
        <InstallDialog
          catalogue={catalogue.data ?? []}
          installed={installed}
          initialSlug={installChoice}
          onClose={() => setInstalling(false)}
          onCreateCatalogue={() => {
            setInstalling(false);
            setCatalogueEdit("new");
          }}
          onInstalled={async (slug) => {
            setInstalling(false);
            toast.success(t("Installed {slug}. Probe it to confirm the token works.", { slug }));
            await reload();
          }}
        />
      ) : null}

      {rotating ? (
        <RotateDialog
          server={rotating}
          onClose={() => setRotating(null)}
          onRotated={async () => {
            setRotating(null);
            toast.success(t("Rotated the token for {slug}.", { slug: rotating.slug }));
            await reload();
          }}
        />
      ) : null}

      {catalogueEdit ? (
        <CatalogueDialog
          entry={catalogueEdit === "new" ? null : catalogueEdit}
          onClose={() => setCatalogueEdit(null)}
          onSaved={async () => {
            const slug = catalogueEdit === "new" ? "entry" : catalogueEdit.slug;
            setCatalogueEdit(null);
            toast.success(t("Saved catalogue entry {slug}.", { slug }));
            await reload();
          }}
        />
      ) : null}

      {catalogueDelete ? (
        <ConfirmDialog
          title={t("Delete catalogue entry “{slug}”?", { slug: catalogueDelete.slug })}
          lede="Installed servers keep the endpoint they were installed with; only the template goes."
          confirmLabel="Delete entry"
          requireText={catalogueDelete.slug}
          busy={busy}
          error={error}
          summary={t("{slug} will no longer be offered for install.", { slug: catalogueDelete.slug })}
          onConfirm={() => void removeCatalogue(catalogueDelete)}
          onClose={() => {
            if (!busy) setCatalogueDelete(null);
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Remove MCP server “{slug}”?", { slug: pendingDelete.slug })}
          lede="Clients lose its tools immediately and the stored credential is deleted with it. This cannot be undone."
          confirmLabel="Remove server"
          requireText={pendingDelete.slug}
          busy={busy}
          error={error}
          summary={t("{slug} and its credential will be removed.", { slug: pendingDelete.slug })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!busy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}

const CUSTOM = "__custom";

function InstallDialog({
  catalogue,
  installed,
  initialSlug,
  onClose,
  onInstalled,
  onCreateCatalogue,
}: {
  catalogue: McpCatalogueEntry[];
  installed: Set<string>;
  initialSlug?: string;
  onClose: () => void;
  onInstalled: (slug: string) => void | Promise<void>;
  onCreateCatalogue?: () => void;
}) {
  const { t } = useI18n();
  const [choice, setChoice] = useState(initialSlug ?? CUSTOM);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authType, setAuthType] = useState("bearer");
  const [authHeader, setAuthHeader] = useState("");
  const [token, setToken] = useState("");
  const [allowlist, setAllowlist] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const entry = catalogue.find((item) => item.slug === choice) ?? null;
  const custom = choice === CUSTOM;
  // A blank token installs the server disabled rather than blocking the install: the whole
  // catalogue can be connected in one pass and credentials filled in as they arrive.
  const ready = custom
    ? Boolean(slug.trim() && name.trim() && url.trim())
    : Boolean(entry);

  async function install() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = custom
        ? {
            slug: slug.trim(),
            name: name.trim(),
            url: url.trim(),
            transport: "streamable_http",
            auth_type: authType,
            auth_header: authHeader.trim() || undefined,
            token: token.trim() || undefined,
            enabled: token.trim() !== "" || authType === "none",
            tool_allowlist: allowlist.trim() || undefined,
          }
        : {
            catalogue_slug: choice,
            token: token.trim() || undefined,
            enabled: token.trim() !== "" || entry?.auth_type === "none",
            tool_allowlist: allowlist.trim() || undefined,
          };
      await send("POST", "/admin/mcp/servers", payload);
      await onInstalled(custom ? slug.trim() : choice);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const summary = ready
    ? token.trim() || (!custom && entry?.auth_type === "none") || (custom && authType === "none")
      ? custom
        ? `${slug.trim()} → ${url.trim()}`
        : `${entry?.name} · ${entry?.url}`
      : t("{slug} installs disabled — add its token to enable it", { slug: custom ? slug.trim() : (entry?.slug ?? "") })
    : custom
      ? "A slug, name and URL are required."
      : "Choose a server.";

  const options = [
    ...catalogue.map((item) => ({
      id: item.slug,
      label: `${item.name}${item.category ? ` · ${item.category}` : ""}${installed.has(item.slug) ? " (installed)" : ""}`,
      textValue: `${item.name}${item.category ? ` · ${item.category}` : ""}${installed.has(item.slug) ? " (installed)" : ""}`,
    })),
    { id: CUSTOM, label: t("Custom server…"), textValue: t("Custom server…") },
  ];

  return (
    <Dialog
      title={t("Install MCP server")}
      lede="The catalogue knows the endpoint, transport and auth mode. You provide the token; the gateway stores it encrypted and never shows it again."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void install();
      }}
      summary={summary}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <Button type="button" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !ready}>
            {busy ? "Installing…" : t("Install")}
          </Button>
        </>
      }
    >
      <DialogSection label={t("Server")} note="catalogue entries carry their own endpoint">
        <div className="grid grid-cols-1 gap-3">
          <SelectField
            label={t("Vendor")}
            value={choice}
            onChange={(next) => {
              setChoice(next);
              setToken("");
              setAllowlist("");
              setError(null);
            }}
            options={options}
            disabledKeys={[...installed]}
            hint={entry?.notes ?? t("Any Streamable HTTP MCP endpoint; https is required.")}
          />
          {onCreateCatalogue ? (
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 rounded-[10px] px-2.5 text-xs"
                onPress={onCreateCatalogue}
              >
                <Plus size={13} />
                {t("New catalogue entry")}
              </Button>
            </div>
          ) : null}
        </div>
      </DialogSection>

      {custom ? (
        <DialogSection label={t("Endpoint")} note="required">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <DialogField
              id="mcp-slug"
              label="Slug"
              value={slug}
              onChange={setSlug}
              placeholder="acme"
              hint={t("prefixes every tool name")}
              required
              spellCheck={false}
            />
            <DialogField
              id="mcp-name"
              label="Name"
              value={name}
              onChange={setName}
              placeholder="Acme tools"
              required
            />
            <DialogField
              id="mcp-url"
              label="URL"
              value={url}
              onChange={setUrl}
              placeholder="https://mcp.example.com/mcp"
              hint={t("https, or http on loopback")}
              required
              spellCheck={false}
            />
          </div>
        </DialogSection>
      ) : null}

      <DialogSection label={t("Credential")} note="encrypted at rest">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {custom ? (
            <>
              <SelectField
                label={t("Auth")}
                value={authType}
                onChange={setAuthType}
                options={[
                  { id: "bearer", label: t("bearer — Authorization header") },
                  { id: "header", label: t("header — custom header") },
                  { id: "none", label: t("none — open server") },
                ]}
              />
              <DialogField
                id="mcp-header"
                label={t("Header")}
                value={authHeader}
                onChange={setAuthHeader}
                placeholder="X-API-Key"
                hint={t("only for the header mode")}
                disabled={authType !== "header"}
              />
            </>
          ) : null}
          <DialogField
            id="mcp-token"
            label={t("Token")}
            value={token}
            onChange={setToken}
            type="password"
            placeholder={entry?.token_label ?? "paste the token"}
            autoComplete="off"
            disabled={custom ? authType === "none" : entry?.auth_type === "none"}
            hint={
              custom
                ? authType === "none"
                  ? "this server needs none"
                  : "blank installs disabled; rotate later to enable"
                : entry?.auth_type === "none"
                  ? "this server needs none"
                  : "blank installs disabled; rotate later to enable"
            }
          />
          <DialogField
            id="mcp-allowlist"
            label={t("Tool allowlist")}
            value={allowlist}
            onChange={setAllowlist}
            placeholder="list_*, get_*"
            hint={t("blank exposes every tool")}
            spellCheck={false}
          />
        </div>
      </DialogSection>
    </Dialog>
  );
}

function RotateDialog({
  server,
  onClose,
  onRotated,
}: {
  server: McpServerRow;
  onClose: () => void;
  onRotated: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [token, setToken] = useState("");
  const [enable, setEnable] = useState(!server.enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function rotate() {
    setBusy(true);
    setError(null);
    try {
      await send("POST", `/admin/mcp/servers/${server.id}/rotate`, { token: token.trim() });
      if (enable && !server.enabled) {
        await send("PATCH", `/admin/mcp/servers/${server.id}`, { enabled: true });
      }
      await onRotated();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t("Rotate the token for {slug}", { slug: server.slug })}
      lede="The new token replaces the stored one immediately; the old value is not kept anywhere."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void rotate();
      }}
      summary={token.trim() ? t("Replaces the credential for {slug}.", { slug: server.slug }) : t("Paste the new token.")}
      summaryDim={!token.trim()}
      error={error}
      actions={
        <>
          <Button type="button" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !token.trim()}>
            {busy ? "Rotating…" : "Rotate token"}
          </Button>
        </>
      }
    >
      <DialogSection label={t("New credential")} note="write-only">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <DialogField
            id="mcp-rotate"
            label={t("Token")}
            value={token}
            onChange={setToken}
            type="password"
            autoComplete="off"
            required
            hint={`current: ${server.credential_hint ?? "none"}`}
          />
          <Switch isSelected={enable} onChange={setEnable} className="self-center">
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("Enable this server")}</Label>
            </Switch.Content>
            <Description>it is currently {server.enabled ? t("enabled") : t("disabled")}</Description>
          </Switch>
        </div>
      </DialogSection>
    </Dialog>
  );
}

/** Add or edit a catalogue template. Stored in the database, seeded from the jar files. */
export function CatalogueDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: McpCatalogueEntry | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [slug, setSlug] = useState(entry?.slug ?? "");
  const [name, setName] = useState(entry?.name ?? "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const [docs, setDocs] = useState(entry?.docs ?? "");
  const [url, setUrl] = useState(entry?.url ?? "");
  const [transport, setTransport] = useState(entry?.transport ?? "streamable_http");
  const [auth, setAuth] = useState(entry?.auth_type ?? "bearer");
  const [authHeader, setAuthHeader] = useState(entry?.auth_header ?? "");
  const [tokenLabel, setTokenLabel] = useState(entry?.token_label ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [allowlist, setAllowlist] = useState(entry?.tool_allowlist ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const ready = Boolean(slug.trim() && name.trim() && url.trim());
  const creating = entry === null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        slug: slug.trim(),
        name: name.trim(),
        category: category.trim() || undefined,
        docs: docs.trim() || undefined,
        url: url.trim(),
        transport,
        auth,
        auth_header: authHeader.trim() || undefined,
        token_label: tokenLabel.trim() || undefined,
        notes: notes.trim() || undefined,
        tool_allowlist: allowlist.trim() || undefined,
      };
      if (creating) {
        await send("POST", "/admin/mcp/catalogue", payload);
      } else {
        await send("PATCH", `/admin/mcp/catalogue/${entry.slug}`, payload);
      }
      await onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={creating ? t("New catalogue entry") : `Edit ${entry.slug}`}
      lede="A template an admin installs servers from. Editing it does not change servers already installed."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      summary={ready ? `${slug.trim()} → ${url.trim()}` : "A slug, name and URL are required."}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <Button type="button" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !ready}>
            {busy ? "Saving…" : creating ? t("Add entry") : t("Save changes")}
          </Button>
        </>
      }
    >
      <DialogSection label={t("Server")} note="required">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <DialogField
            id="cat-slug"
            label="Slug"
            value={slug}
            onChange={setSlug}
            placeholder="acme"
            hint="prefixes every tool name"
            required
            spellCheck={false}
          />
          <DialogField
            id="cat-name"
            label="Name"
            value={name}
            onChange={setName}
            placeholder="Acme tools"
            required
            spellCheck={false}
          />
          <DialogField
            id="cat-url"
            label="URL"
            value={url}
            onChange={setUrl}
            placeholder="https://mcp.example.com/mcp"
            hint="https, or http on loopback"
            required
            spellCheck={false}
          />
        </div>
      </DialogSection>
      <DialogSection label={t("Auth")} note="how the stored token is sent">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <SelectField
            label={t("Transport")}
            value={transport}
            onChange={setTransport}
            options={[
              { id: "streamable_http", label: "streamable_http" },
              { id: "sse", label: t("sse — legacy, refused by the gateway") },
            ]}
          />
          <SelectField
            label={t("Auth")}
            value={auth}
            onChange={setAuth}
            options={[
              { id: "bearer", label: t("bearer — Authorization header") },
              { id: "header", label: t("header — custom header") },
              { id: "none", label: t("none — open server") },
            ]}
          />
          <DialogField
            id="cat-header"
            label="Header"
            value={authHeader}
            onChange={setAuthHeader}
            placeholder="X-API-Key"
            hint="only for the header mode"
            spellCheck={false}
          />
        </div>
      </DialogSection>
      <DialogSection label={t("Display")} note="optional">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <DialogField
            id="cat-category"
            label="Category"
            value={category}
            onChange={setCategory}
            placeholder="search"
            spellCheck={false}
          />
          <DialogField
            id="cat-docs"
            label="Docs URL"
            value={docs}
            onChange={setDocs}
            placeholder="https://…"
            spellCheck={false}
          />
          <DialogField
            id="cat-token-label"
            label="Token label"
            value={tokenLabel}
            onChange={setTokenLabel}
            placeholder="API key"
            spellCheck={false}
          />
          <DialogField
            id="cat-allowlist"
            label="Default tool allowlist"
            value={allowlist}
            onChange={setAllowlist}
            placeholder="list_*"
            hint="blank exposes every tool"
            spellCheck={false}
          />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3">
          <DialogField
            id="cat-notes"
            label={t("Notes")}
            value={notes}
            onChange={setNotes}
            placeholder={t("What the token should be scoped to")}
          />
        </div>
      </DialogSection>
    </Dialog>
  );
}
