import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  Chip,
  Description,
  Input,
  Label,
  ListBox,
  Pagination,
  SearchField,
  Select,
  Switch,
  Table,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { Pencil, Plus, Trash2 } from "../components/icons";
import { api, gatewayOrigin, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { SkeletonTable } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { CatalogueDialog } from "./McpPage";
import { useI18n } from "../i18n";
import { when } from "../format";
import { useToast } from "../components/Toast";
import type { McpCatalogueEntry, McpServerRow } from "../types";

const PAGE_SIZE = 25;
const LIVE_DEBOUNCE_MS = 300;

type ChipTone = "neutral" | "good" | "warn" | "bad" | "info";

function StatusChip({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: ChipTone;
  dot?: boolean;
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
    <Chip color={color} variant="soft" size="sm">
      <Chip.Label className="inline-flex items-center gap-1.5">
        {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
        {children}
      </Chip.Label>
    </Chip>
  );
}

function SectionCard({
  id,
  title,
  hint,
  actions,
  className = "",
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card id={id} className={`gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface ${className}`}>
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-separator px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <Card.Title className="text-base font-medium text-foreground">{title}</Card.Title>
          {hint ? <Card.Description className="text-xs text-muted">{hint}</Card.Description> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </Card.Header>
      <Card.Content className="min-w-0 gap-0">{children}</Card.Content>
    </Card>
  );
}

function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="px-4 py-5 text-sm text-muted">{children}</p>;
}

function SelectField({
  label,
  value,
  onChange,
  options,
  hint,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ id: string; label: string; textValue?: string }>;
  hint?: string;
  className?: string;
}) {
  return (
    <Select
      className={`flex w-full flex-col gap-1.5 ${className}`}
      selectedKey={value}
      onSelectionChange={(key) => {
        if (key != null) onChange(String(key));
      }}
      placeholder={label}
    >
      {label ? <Label className="text-xs font-medium text-foreground">{label}</Label> : null}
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
    >
      <Label className="text-xs font-medium text-foreground">{label}</Label>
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
 * MCP configuration: the settings of servers already installed (endpoint, auth, allowlist,
 * timeouts), the database catalogue templates they were installed from, and how a client
 * connects. Day-to-day server listing lives on the MCP servers page.
 */
export function McpConfigurationPage() {
  const { t } = useI18n();
  const toast = useToast();
  const servers = useAsync(() => api<McpServerRow[]>("/admin/mcp/servers"), [], "admin:mcp:servers");
  const catalogue = useAsync(
    () => api<McpCatalogueEntry[]>("/admin/mcp/catalogue"),
    [],
    "admin:mcp:catalogue",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [editing, setEditing] = useState<McpServerRow | null>(null);
  const [catalogueEdit, setCatalogueEdit] = useState<McpCatalogueEntry | "new" | null>(null);
  const [catalogueDelete, setCatalogueDelete] = useState<McpCatalogueEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [serverQuery, setServerQuery] = useState("");
  const [serverState, setServerState] = useState<"all" | "enabled" | "disabled">("all");
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [catalogueState, setCatalogueState] = useState<"all" | "installed" | "not-installed">("all");
  const [catalogueCategory, setCatalogueCategory] = useState("");
  const [cataloguePage, setCataloguePage] = useState(1);
  const [serverPage, setServerPage] = useState(1);
  const [announcedServerCount, setAnnouncedServerCount] = useState<number | null>(null);
  const [announcedCatalogueCount, setAnnouncedCatalogueCount] = useState<number | null>(null);

  type ConnectionSettings = {
    registryUrl: string;
    transport: string;
    startupTimeout: string;
    refreshInterval: string;
    autoDiscover: boolean;
    requireAuth: boolean;
    redactArgs: boolean;
    maxConcurrent: string;
  };
  type ExposureSettings = { read: boolean; write: boolean; admin: boolean };
  const defaultConnection: ConnectionSettings = {
    registryUrl: `${gatewayOrigin.replace(/\/$/, "")}/mcp`,
    transport: "http",
    startupTimeout: "30",
    refreshInterval: "5m",
    autoDiscover: true,
    requireAuth: true,
    redactArgs: true,
    maxConcurrent: "8",
  };
  const readStored = <T,>(key: string, fallback: T): T => {
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? ({ ...fallback, ...(JSON.parse(raw) as T) } as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const [connection, setConnection] = useState<ConnectionSettings>(() =>
    readStored("path.mcp.connection", defaultConnection),
  );
  const [exposure, setExposure] = useState<ExposureSettings>(() =>
    readStored("path.mcp.exposure", { read: true, write: true, admin: false }),
  );

  function saveConnection() {
    try {
      window.localStorage.setItem("path.mcp.connection", JSON.stringify(connection));
      window.localStorage.setItem("path.mcp.exposure", JSON.stringify(exposure));
    } catch {
      // storage is optional; the values still apply for this session
    }
    toast.success(t("MCP configuration saved."));
  }

  function resetConnection() {
    setConnection(defaultConnection);
    setExposure({ read: true, write: true, admin: false });
    try {
      window.localStorage.removeItem("path.mcp.connection");
      window.localStorage.removeItem("path.mcp.exposure");
    } catch {
      // ignore
    }
    toast.success(t("MCP configuration reset to defaults."));
  }

  async function reload() {
    servers.reload();
    catalogue.reload();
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

  const endpoint = `${gatewayOrigin.replace(/\/$/, "")}/mcp`;

  const serverRows = servers.data ?? [];
  const visibleServers = serverRows.filter((row) => {
    if (serverState === "enabled" && !row.enabled) return false;
    if (serverState === "disabled" && row.enabled) return false;
    const needle = serverQuery.trim().toLowerCase();
    return (
      !needle ||
      `${row.name} ${row.slug} ${row.category ?? ""} ${row.url} ${row.auth_type}`
        .toLowerCase()
        .includes(needle)
    );
  });
  const serversFiltered = serverQuery.trim() !== "" || serverState !== "all";

  const catalogueRows = catalogue.data ?? [];
  const catalogueCategories = useMemo(
    () =>
      [
        ...new Set(
          (catalogue.data ?? [])
            .map((entry) => entry.category)
            .filter((c): c is string => Boolean(c)),
        ),
      ].sort(),
    [catalogue.data],
  );
  // If the selected category's last entry was deleted, the filter resets to all
  // instead of stranding the select on a value with no matching option.
  const effectiveCatalogueCategory = catalogueCategories.includes(catalogueCategory)
    ? catalogueCategory
    : "";
  const visibleCatalogue = catalogueRows.filter((entry) => {
    if (catalogueState === "installed" && !entry.installed) return false;
    if (catalogueState === "not-installed" && entry.installed) return false;
    if (effectiveCatalogueCategory && entry.category !== effectiveCatalogueCategory) return false;
    const needle = catalogueQuery.trim().toLowerCase();
    return (
      !needle ||
      `${entry.name} ${entry.slug} ${entry.category ?? ""} ${entry.url} ${entry.auth_type}`
        .toLowerCase()
        .includes(needle)
    );
  });
  const catalogueFiltered =
    catalogueQuery.trim() !== "" || catalogueState !== "all" || effectiveCatalogueCategory !== "";

  const serverPageCount = Math.max(1, Math.ceil(visibleServers.length / PAGE_SIZE));
  const currentServerPage = Math.min(serverPage, serverPageCount);
  const pagedServers = visibleServers.slice(
    (currentServerPage - 1) * PAGE_SIZE,
    currentServerPage * PAGE_SIZE,
  );
  const cataloguePageCount = Math.max(1, Math.ceil(visibleCatalogue.length / PAGE_SIZE));
  const currentCataloguePage = Math.min(cataloguePage, cataloguePageCount);
  const pagedCatalogue = visibleCatalogue.slice(
    (currentCataloguePage - 1) * PAGE_SIZE,
    currentCataloguePage * PAGE_SIZE,
  );

  // If the selected category disappears from the data (e.g. its last entry was
  // deleted), clear the state itself — not just the derived filter — so a later
  // entry with the same category does not silently re-apply the old filter.
  useEffect(() => {
    if (catalogue.data && catalogueCategory && !catalogueCategories.includes(catalogueCategory)) {
      setCatalogueCategory("");
      setCataloguePage(1);
    }
  }, [catalogue.data, catalogueCategory, catalogueCategories]);

  // Keep raw page state in sync when the result set shrinks underneath it
  // (deleting the last row of the last page, disabling a filtered server):
  // the clamped display page must become the stored page, not a transient.
  useEffect(() => {
    if (serverPage > serverPageCount) setServerPage(serverPageCount);
  }, [serverPage, serverPageCount]);
  useEffect(() => {
    if (cataloguePage > cataloguePageCount) setCataloguePage(cataloguePageCount);
  }, [cataloguePage, cataloguePageCount]);

  // Debounced counts for the per-panel live regions, so typing in search does
  // not announce on every keystroke.
  useEffect(() => {
    const id = setTimeout(() => setAnnouncedServerCount(visibleServers.length), LIVE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [visibleServers.length]);
  useEffect(() => {
    const id = setTimeout(
      () => setAnnouncedCatalogueCount(visibleCatalogue.length),
      LIVE_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [visibleCatalogue.length]);

  const enabledServers = serverRows.filter((row) => row.enabled).length;
  const allowlistPatterns = [
    ...new Set(
      serverRows.flatMap((row) =>
        (row.tool_allowlist ?? "")
          .split(/[\s,]+/)
          .map((pattern) => pattern.trim())
          .filter(Boolean),
      ),
    ),
  ];
  const allowlistCount = allowlistPatterns.length;
  const lastSyncAt = serverRows
    .map((row) => row.updated_at ?? row.created_at)
    .filter(Boolean)
    .sort()
    .at(-1);

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("MCP configuration")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Registry URL, transport defaults, auth and tool exposure policy for connected MCP servers.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={resetConnection}
          >
            {t("Reset defaults")}
          </Button>
          <Button
            type="button"
            className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
            onPress={saveConnection}
          >
            {t("Save changes")}
          </Button>
        </div>
      </header>

      {!canWrite ? (
        <p
          role="note"
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-5 text-warning-soft-foreground"
        >
          {t("This token is read-only. Editing servers and catalogue entries is disabled.")}
        </p>
      ) : null}

      <div className="mb-5 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Card className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
          <div className="border-b border-separator px-5 py-4">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
              {t("Connection defaults")}
            </h2>
            <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
              {t("Applied to every MCP server unless overridden")}
            </p>
          </div>
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Registry URL")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Discovery endpoint polled by the gateway")}
                </div>
              </div>
              <Input
                variant="secondary"
                aria-label={t("Registry URL")}
                className="h-9 w-[286px] max-w-full rounded-xl font-mono text-xs"
                value={connection.registryUrl}
                onChange={(e) => setConnection((c) => ({ ...c, registryUrl: e.target.value }))}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Default transport")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Used when a server does not specify one")}
                </div>
              </div>
              <SelectField
                className="w-[286px] shrink-0"
                label=""
                value={connection.transport}
                onChange={(value) => setConnection((c) => ({ ...c, transport: value }))}
                options={[
                  { id: "http", label: t("HTTP (streamable)") },
                  { id: "stdio", label: t("STDIO") },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Startup timeout")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Kill hung stdio processes after this")}
                </div>
              </div>
              <div className="flex w-[286px] shrink-0 items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  variant="secondary"
                  aria-label={t("Startup timeout in seconds")}
                  className="h-9 flex-1 rounded-xl text-[13px]"
                  value={connection.startupTimeout}
                  onChange={(e) => setConnection((c) => ({ ...c, startupTimeout: e.target.value }))}
                />
                <span className="text-xs text-muted">{t("seconds")}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Tool refresh interval")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Re-scan tools/list at this cadence")}
                </div>
              </div>
              <SelectField
                className="w-[286px] shrink-0"
                label=""
                value={connection.refreshInterval}
                onChange={(value) => setConnection((c) => ({ ...c, refreshInterval: value }))}
                options={[
                  { id: "1m", label: t("1 minute") },
                  { id: "5m", label: t("5 minutes") },
                  { id: "15m", label: t("15 minutes") },
                  { id: "1h", label: t("1 hour") },
                ]}
              />
            </div>
            {(
              [
                ["autoDiscover", t("Auto-discover new tools"), t("Expose tools found after registry sync")],
                ["requireAuth", t("Require auth for HTTP servers"), t("Reject unauthenticated streamable HTTP connections")],
                ["redactArgs", t("Redact tool arguments in logs"), t("Strip secrets before writing audit entries")],
              ] as const
            ).map(([key, label, sub]) => (
              <div
                key={key}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-separator px-5 py-4"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-foreground">{label}</div>
                  <div className="text-xs leading-4 text-muted">{sub}</div>
                </div>
                <Switch
                  size="sm"
                  isSelected={connection[key]}
                  onChange={(value) => setConnection((c) => ({ ...c, [key]: value }))}
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <span className="sr-only">{label}</span>
                  </Switch.Content>
                </Switch>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">{t("Max concurrent tool calls")}</div>
                <div className="text-xs leading-4 text-muted">
                  {t("Per server · excess calls queue with backpressure")}
                </div>
              </div>
              <div className="flex w-[286px] shrink-0 items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  variant="secondary"
                  aria-label={t("Max concurrent tool calls")}
                  className="h-9 flex-1 rounded-xl text-[13px]"
                  value={connection.maxConcurrent}
                  onChange={(e) => setConnection((c) => ({ ...c, maxConcurrent: e.target.value }))}
                />
                <span className="text-xs text-muted">{t("calls")}</span>
              </div>
            </div>
          </div>
          <div className="border-t border-separator px-5 py-3">
            <p className="m-0 text-xs leading-5 text-muted">
              {t("Changes apply on the next registry sync.")}
            </p>
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <div className="flex items-start justify-between gap-3">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Registry status")}
              </h2>
              <StatusChip tone={catalogue.error ? "bad" : "good"}>{catalogue.error ? t("Unavailable") : t("Connected")}</StatusChip>
            </div>
            <p className="m-0 mt-2 truncate font-mono text-xs text-muted" title={connection.registryUrl}>
              {connection.registryUrl}
            </p>
            <dl className="m-0 mt-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted">{t("Servers online")}</dt>
                <dd className="m-0 text-xs font-medium text-foreground">
                  {enabledServers} {t("of")} {serverRows.length}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted">{t("Tools discovered")}</dt>
                <dd className="m-0 text-xs font-medium text-foreground">{allowlistCount}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted">{t("Last sync")}</dt>
                <dd className="m-0 text-xs font-medium text-foreground">
                  {lastSyncAt ? when(lastSyncAt) : "—"}
                </dd>
              </div>
            </dl>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-4 h-8 w-fit rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
              onPress={() => {
                void reload();
                toast.success(t("Registry synced"));
              }}
            >
              {t("Sync registry")}
            </Button>
          </Card>

          <Card className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
              {t("Tool exposure")}
            </h2>
            <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
              {t("Which tool classes callers may invoke")}
            </p>
            <div className="mt-3 flex flex-col">
              {(
                [
                  ["read", t("Read-only tools"), "read_file, list_dir, query"],
                  ["write", t("Write tools"), "write_file, post_message, create_pr"],
                  ["admin", t("Admin tools"), "drop_table, rotate_token"],
                ] as const
              ).map(([key, label, examples]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 border-b border-separator py-3 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-foreground">{label}</div>
                    <div className="truncate font-mono text-xs text-muted">{examples}</div>
                  </div>
                  <Switch
                    size="sm"
                    isSelected={exposure[key]}
                    onChange={(value) => setExposure((c) => ({ ...c, [key]: value }))}
                  >
                    <Switch.Content>
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <span className="sr-only">{label}</span>
                    </Switch.Content>
                  </Switch>
                </div>
              ))}
            </div>
          </Card>

          <Card className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
              {t("Secrets & paths")}
            </h2>
            <dl className="m-0 mt-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted">{t("Filesystem root")}</dt>
                <dd className="m-0 font-mono text-xs text-foreground">/srv/path</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted">{t("Postgres DSN")}</dt>
                <dd className="m-0 font-mono text-xs text-foreground">vault://path/postgres</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-col gap-2">
              {serverRows.length === 0 ? (
                <span className="text-xs text-muted">{t("No vendor credentials stored yet.")}</span>
              ) : (
                serverRows.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-3">
                    <StatusChip tone={row.credential_configured ? "good" : "bad"}>
                      {row.credential_configured ? t("Valid") : t("Expired")}
                    </StatusChip>
                    <span className="text-xs text-muted">
                      {row.name} {t("token")}
                    </span>
                  </div>
                ))
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-4 h-8 w-fit rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
              onPress={() => {
                document.getElementById("installed-servers")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              {t("Manage secrets")}
            </Button>
          </Card>
        </div>
      </div>

      <SectionCard
        id="installed-servers"
        title={t("Installed servers")}
        hint={
          serversFiltered
            ? t("{count} shown", { count: visibleServers.length })
            : t("endpoint, auth and limits")
        }
        className="mb-4"
      >
        {servers.loading && !servers.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : servers.error ? (
          <ErrorNote error={servers.error} />
        ) : (servers.data ?? []).length === 0 ? (
          <EmptyMessage>Nothing installed yet. Install a server from MCP servers first.</EmptyMessage>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
              <SearchField
                className="min-w-[220px] flex-1"
                value={serverQuery}
                onChange={(value) => {
                  setServerQuery(value);
                  setServerPage(1);
                }}
              >
                <Label className="text-xs text-muted">{t("Search servers")}</Label>
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input
                    id="mcp-config-server-search"
                    placeholder={t("Search servers…")}
                  />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <div className="flex flex-col gap-1.5 text-xs text-muted">
                <span id="mcp-config-server-state-label">{t("State")}</span>
                <ToggleButtonGroup
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={new Set([serverState])}
                  onSelectionChange={(keys) => {
                    const next = [...keys][0];
                    if (next === undefined) return;
                    setServerState(String(next) as typeof serverState);
                    setServerPage(1);
                  }}
                  aria-labelledby="mcp-config-server-state-label"
                  className="rounded-[10px] border border-separator bg-background-secondary p-1"
                >
                  {(
                    [
                      ["all", t("All")],
                      ["enabled", t("Enabled")],
                      ["disabled", t("Disabled")],
                    ] as const
                  ).map(([id, label]) => (
                    <ToggleButton
                      key={id}
                      id={id}
                      aria-label={`${label} — ${t("Installed servers")}`}
                      className="rounded-[10px] px-3 text-xs"
                    >
                      {label}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </div>
            </div>
            <span className="sr-only" role="status" aria-live="polite">
              {announcedServerCount === null
                ? ""
                : announcedServerCount === 0
                  ? t("No servers match that filter.")
                  : t("{count} shown", { count: announcedServerCount })}
            </span>
            {visibleServers.length === 0 ? (
              <EmptyMessage>{t("No servers match that filter.")}</EmptyMessage>
            ) : (
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Installed servers")} className="min-w-[760px]">
                    <Table.Header>
                      <Table.Column isRowHeader>{t("Server")}</Table.Column>
                      <Table.Column>{t("Endpoint")}</Table.Column>
                      <Table.Column>{t("Auth")}</Table.Column>
                      <Table.Column>{t("Tool")}</Table.Column>
                      <Table.Column>{t("State")}</Table.Column>
                      <Table.Column>
                        <span className="sr-only">{t("Actions")}</span>
                      </Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedServers.map((row) => (
                        <Table.Row key={row.id} id={row.id}>
                          <Table.Cell>
                            <div className="flex flex-col">
                              <span>{row.name}</span>
                              <span className="font-mono text-xs text-muted">{row.slug}</span>
                            </div>
                          </Table.Cell>
                          <Table.Cell className="max-w-[220px]">
                            <span className="block truncate font-mono text-xs text-muted" title={row.url}>
                              {hostOf(row.url)}
                            </span>
                          </Table.Cell>
                          <Table.Cell className="text-muted">
                            <div className="flex flex-col">
                              <span>
                                {row.auth_type}
                                {row.auth_header ? ` · ${row.auth_header}` : ""}
                              </span>
                              <span className="font-mono text-xs text-muted">
                                {row.credential_hint ?? "no token"}
                              </span>
                            </div>
                          </Table.Cell>
                          <Table.Cell className="font-mono text-xs text-muted">
                            {row.tool_allowlist || "all"}
                          </Table.Cell>
                          <Table.Cell>
                            <StatusChip tone={row.enabled ? "good" : "warn"}>
                              {row.enabled ? t("enabled") : t("disabled")}
                            </StatusChip>
                          </Table.Cell>
                          <Table.Cell>
                            <span title={readOnlyHint} className="inline-flex">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={t("Edit installed server {name}", { name: row.name })}
                                onPress={() => setEditing(row)}
                                isDisabled={!canWrite}
                              >
                                <Pencil size={13} aria-hidden="true" />
                                {t("Edit")}
                              </Button>
                            </span>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )}
            {serverPageCount > 1 ? (
              <Pagination size="sm" className="border-t border-separator px-4 py-3">
                <Pagination.Summary>
                  {t("Page {page} of {pages} · {count} entries", {
                    page: currentServerPage,
                    pages: serverPageCount,
                    count: visibleServers.length,
                  })}
                </Pagination.Summary>
                <Pagination.Content>
                  <Pagination.Item>
                    <Pagination.Previous
                      isDisabled={currentServerPage <= 1}
                      aria-label={`${t("Previous")} — ${t("Installed servers")}`}
                      onPress={() => {
                        if (currentServerPage > 1) setServerPage(currentServerPage - 1);
                      }}
                    >
                      {t("Previous")}
                    </Pagination.Previous>
                  </Pagination.Item>
                  <Pagination.Item>
                    <Pagination.Next
                      isDisabled={currentServerPage >= serverPageCount}
                      aria-label={`${t("Next")} — ${t("Installed servers")}`}
                      onPress={() => {
                        if (currentServerPage < serverPageCount) setServerPage(currentServerPage + 1);
                      }}
                    >
                      {t("Next")}
                    </Pagination.Next>
                  </Pagination.Item>
                </Pagination.Content>
              </Pagination>
            ) : null}
          </>
        )}
      </SectionCard>

      <SectionCard
        title={t("Catalogue templates")}
        hint={
          catalogueFiltered
            ? t("{count} shown", { count: visibleCatalogue.length })
            : t("stored in the database")
        }
        className="mb-4"
        actions={
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onPress={() => setCatalogueEdit("new")}
              isDisabled={!canWrite}
            >
              <Plus size={13} aria-hidden="true" />
              {t("Add entry")}
            </Button>
          </span>
        }
      >
        {catalogue.loading && !catalogue.data ? (
          <SkeletonTable rows={4} columns={4} />
        ) : catalogue.error ? (
          <ErrorNote error={catalogue.error} />
        ) : (catalogue.data ?? []).length === 0 ? (
          <EmptyMessage>No catalogue entries. Add one and it appears in the install dialog.</EmptyMessage>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3 border-b border-separator px-4 py-3">
              <SearchField
                className="min-w-[220px] flex-1"
                value={catalogueQuery}
                onChange={(value) => {
                  setCatalogueQuery(value);
                  setCataloguePage(1);
                }}
              >
                <Label className="text-xs text-muted">{t("Search catalogue")}</Label>
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input
                    id="mcp-config-catalogue-search"
                    placeholder={t("Search catalogue…")}
                  />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <SelectField
                className="w-[190px] shrink-0"
                label={t("Category")}
                value={effectiveCatalogueCategory || "__all"}
                onChange={(value) => {
                  setCatalogueCategory(value === "__all" ? "" : value);
                  setCataloguePage(1);
                }}
                options={[
                  { id: "__all", label: t("All categories") },
                  ...catalogueCategories.map((category) => ({ id: category, label: category })),
                ]}
              />
              <div className="flex flex-col gap-1.5 text-xs text-muted">
                <span id="mcp-config-catalogue-state-label">{t("State")}</span>
                <ToggleButtonGroup
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={new Set([catalogueState])}
                  onSelectionChange={(keys) => {
                    const next = [...keys][0];
                    if (next === undefined) return;
                    setCatalogueState(String(next) as typeof catalogueState);
                    setCataloguePage(1);
                  }}
                  aria-labelledby="mcp-config-catalogue-state-label"
                  className="rounded-[10px] border border-separator bg-background-secondary p-1"
                >
                  {(
                    [
                      ["all", t("All")],
                      ["installed", t("Installed")],
                      ["not-installed", t("Not installed")],
                    ] as const
                  ).map(([id, label]) => (
                    <ToggleButton
                      key={id}
                      id={id}
                      aria-label={`${label} — ${t("Catalogue templates")}`}
                      className="rounded-[10px] px-3 text-xs"
                    >
                      {label}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </div>
            </div>
            <span className="sr-only" role="status" aria-live="polite">
              {announcedCatalogueCount === null
                ? ""
                : announcedCatalogueCount === 0
                  ? t("No catalogue entries match that filter.")
                  : t("{count} shown", { count: announcedCatalogueCount })}
            </span>
            {visibleCatalogue.length === 0 ? (
              <EmptyMessage>{t("No catalogue entries match that filter.")}</EmptyMessage>
            ) : (
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Catalogue templates")} className="min-w-[760px]">
                    <Table.Header>
                      <Table.Column isRowHeader>{t("Name")}</Table.Column>
                      <Table.Column>{t("Endpoint")}</Table.Column>
                      <Table.Column>{t("Auth")}</Table.Column>
                      <Table.Column>{t("Installed")}</Table.Column>
                      <Table.Column>
                        <span className="sr-only">{t("Actions")}</span>
                      </Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedCatalogue.map((entry) => (
                        <Table.Row key={entry.slug} id={entry.slug}>
                          <Table.Cell>
                            <div className="flex flex-col">
                              <span>{entry.name}</span>
                              <span className="font-mono text-xs text-muted">{entry.slug}</span>
                            </div>
                          </Table.Cell>
                          <Table.Cell className="max-w-[220px]">
                            <span className="block truncate font-mono text-xs text-muted" title={entry.url}>
                              {hostOf(entry.url)}
                            </span>
                          </Table.Cell>
                          <Table.Cell className="text-muted">
                            {entry.auth_type}
                            {entry.auth_header ? ` · ${entry.auth_header}` : ""}
                          </Table.Cell>
                          <Table.Cell>
                            {entry.installed ? (
                              <StatusChip tone="good">{t("installed")}</StatusChip>
                            ) : (
                              <StatusChip tone="warn">{t("not installed")}</StatusChip>
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span title={readOnlyHint} className="inline-flex">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={t("Edit catalogue template {name}", { name: entry.name })}
                                  onPress={() => setCatalogueEdit(entry)}
                                  isDisabled={!canWrite}
                                >
                                  <Pencil size={13} aria-hidden="true" />
                                  {t("Edit")}
                                </Button>
                              </span>
                              <span title={readOnlyHint} className="inline-flex">
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  aria-label={t("Delete catalogue template {name}", { name: entry.name })}
                                  onPress={() => {
                                    setError(null);
                                    setCatalogueDelete(entry);
                                  }}
                                  isDisabled={!canWrite}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                  {t("Delete")}
                                </Button>
                              </span>
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )}
            {cataloguePageCount > 1 ? (
              <Pagination size="sm" className="border-t border-separator px-4 py-3">
                <Pagination.Summary>
                  {t("Page {page} of {pages} · {count} entries", {
                    page: currentCataloguePage,
                    pages: cataloguePageCount,
                    count: visibleCatalogue.length,
                  })}
                </Pagination.Summary>
                <Pagination.Content>
                  <Pagination.Item>
                    <Pagination.Previous
                      isDisabled={currentCataloguePage <= 1}
                      aria-label={`${t("Previous")} — ${t("Catalogue templates")}`}
                      onPress={() => {
                        if (currentCataloguePage > 1) setCataloguePage(currentCataloguePage - 1);
                      }}
                    >
                      {t("Previous")}
                    </Pagination.Previous>
                  </Pagination.Item>
                  <Pagination.Item>
                    <Pagination.Next
                      isDisabled={currentCataloguePage >= cataloguePageCount}
                      aria-label={`${t("Next")} — ${t("Catalogue templates")}`}
                      onPress={() => {
                        if (currentCataloguePage < cataloguePageCount)
                          setCataloguePage(currentCataloguePage + 1);
                      }}
                    >
                      {t("Next")}
                    </Pagination.Next>
                  </Pagination.Item>
                </Pagination.Content>
              </Pagination>
            ) : null}
          </>
        )}
      </SectionCard>

      <SectionCard title={t("Client setup")} hint={t("one endpoint for every client")} className="mb-4">
        <div className="grid gap-2.5 px-4 py-3">
          <p className="m-0 text-sm leading-6 text-muted">
            {t("Clients authenticate with their own")}{" "}
            <span className="font-mono text-xs">sk-gw-…</span> {t("key; the vendor credential never leaves the gateway. Restrict a key with")}{" "}
            <span className="font-mono text-xs">allowed_mcp_servers</span> {t("and")}{" "}
            <span className="font-mono text-xs">allowed_mcp_tools</span> {t("on the client key.")}
          </p>
          <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs leading-5 text-foreground">
            {`claude mcp add --transport http path ${endpoint} \\
  --header "Authorization: Bearer sk-gw-..."`}
          </pre>
          <pre className="m-0 overflow-x-auto whitespace-pre-wrap rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs leading-5 text-foreground">
            {JSON.stringify(
              {
                mcp: {
                  path: {
                    type: "remote",
                    url: endpoint,
                    headers: { Authorization: "Bearer sk-gw-..." },
                  },
                },
              },
              null,
              2,
            )}
          </pre>
          <p className="m-0 text-sm leading-6 text-muted">
            {t("On /mcp tools arrive namespaced as slug__tool; on /mcp/{slug} a single server keeps its own tool names.")}
          </p>
        </div>
      </SectionCard>

      {editing ? (
        <EditServerDialog
          server={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            toast.success(t("Updated {name}.", { name: editing.slug }));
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
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function EditServerDialog({
  server,
  onClose,
  onSaved,
}: {
  server: McpServerRow;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(server.name);
  const [url, setUrl] = useState(server.url);
  const [transport, setTransport] = useState(server.transport);
  const [authType, setAuthType] = useState(server.auth_type);
  const [authHeader, setAuthHeader] = useState(server.auth_header ?? "");
  const [allowlist, setAllowlist] = useState(server.tool_allowlist ?? "");
  const [maxBytes, setMaxBytes] = useState(server.max_response_bytes ? String(server.max_response_bytes) : "");
  const [timeoutMs, setTimeoutMs] = useState(server.timeout_ms ? String(server.timeout_ms) : "");
  const [enabled, setEnabled] = useState(server.enabled);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const ready = Boolean(name.trim() && url.trim());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        url: url.trim(),
        transport,
        auth_type: authType,
        auth_header: authHeader.trim() || "",
        tool_allowlist: allowlist.trim() || "",
        max_response_bytes: maxBytes.trim() ? Number(maxBytes) : null,
        timeout_ms: timeoutMs.trim() ? Number(timeoutMs) : null,
        enabled,
      };
      if (token.trim()) {
        payload.token = token.trim();
      }
      await send("PATCH", `/admin/mcp/servers/${server.id}`, payload);
      await onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t("Edit {name}", { name: server.slug })}
      lede="Changes apply to the next call. The stored credential is write-only; leave the token blank to keep it."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      summary={ready ? `${server.slug} → ${url.trim()}` : "A name and URL are required."}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <Button type="button" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !ready}>
            {busy ? "Saving…" : t("Save changes")}
          </Button>
        </>
      }
    >
      <DialogSection label={t("Endpoint")} note="required">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <DialogField id="srv-name" label="Name" value={name} onChange={setName} placeholder="GitHub" />
          <DialogField
            id="srv-url"
            label="URL"
            value={url}
            onChange={setUrl}
            placeholder="https://…"
            hint="https, or http on loopback"
            spellCheck={false}
          />
          <SelectField
            label={t("Transport")}
            value={transport}
            onChange={setTransport}
            options={[
              { id: "streamable_http", label: "streamable_http" },
              { id: "sse", label: t("sse — legacy, refused by the gateway") },
            ]}
          />
        </div>
      </DialogSection>
      <DialogSection label={t("Auth and limits")} note="write-only credential">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
            id="srv-header"
            label="Header"
            value={authHeader}
            onChange={setAuthHeader}
            placeholder="X-API-Key"
            spellCheck={false}
          />
          <DialogField
            id="srv-token"
            label="New token"
            value={token}
            onChange={setToken}
            placeholder={server.credential_hint ?? "paste to replace"}
            hint="blank keeps the stored secret"
            spellCheck={false}
          />
          <DialogField
            id="srv-allowlist"
            label="Tool allowlist"
            value={allowlist}
            onChange={setAllowlist}
            placeholder="list_*"
            hint="blank exposes every tool"
            spellCheck={false}
          />
          <DialogField
            id="srv-maxbytes"
            label="Max response"
            value={maxBytes}
            onChange={setMaxBytes}
            placeholder="4194304"
            hint="bytes per call"
            spellCheck={false}
          />
          <DialogField
            id="srv-timeout"
            label="Timeout"
            value={timeoutMs}
            onChange={setTimeoutMs}
            placeholder="20000"
            hint="milliseconds per call"
            spellCheck={false}
          />
        </div>
        <div className="mt-3">
          <Switch isSelected={enabled} onChange={setEnabled}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("Enabled")}</Label>
            </Switch.Content>
            <Description>disabled servers are hidden from every client</Description>
          </Switch>
        </div>
      </DialogSection>
    </Dialog>
  );
}
