import { useState } from "react";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Button, Card, Chip } from "@heroui/react";
import { ms, num } from "../format";
import { Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  Fields,
  focusFirstError,
  toPayload,
  useForm,
  type FieldSpec,
} from "../components/form";
import { Dialog, DialogSection } from "../components/Dialog";
import { ChevronRightIcon, EllipsisIcon, Pencil, Probe } from "../components/icons";
import type { ProviderRow, RouteRow, Stats } from "../types";

const IDENTITY: FieldSpec[] = [
  {
    name: "slug",
    label: "Slug",
    required: true,
    placeholder: "openai",
    hint: "the name routes and alerts use",
  },
  {
    name: "type",
    label: "Wire format",
    type: "select",
    options: [
      { value: "openai", label: "openai — OpenAI-compatible" },
      { value: "anthropic", label: "anthropic — Messages API" },
      { value: "gemini", label: "gemini — AI Studio native" },
      { value: "vertex", label: "vertex — Vertex AI native" },
    ],
    hint: "picks the request/response shape",
  },
];

/** base_url is wide (spans the row); the three timeouts fill one 3-track row. */
const ENDPOINT: FieldSpec[] = [
  {
    name: "base_url",
    label: "Base URL",
    wide: true,
    placeholder: "https://api.openai.com/v1",
    hint: "for vertex this may be left blank; it is derived from the location",
  },
  {
    name: "api_version",
    label: "API version",
    placeholder: "2024-10-21",
    hint: "Azure OpenAI only",
  },
  {
    name: "request_timeout_ms",
    label: "Request timeout",
    type: "number",
    inputMode: "numeric",
    suffix: "ms",
    placeholder: "60000",
  },
  {
    name: "stream_idle_timeout_ms",
    label: "Stream idle timeout",
    type: "number",
    inputMode: "numeric",
    suffix: "ms",
    placeholder: "30000",
  },
];

const VERTEX: FieldSpec[] = [
  {
    name: "project",
    label: "GCP project",
    required: true,
    placeholder: "my-project",
    hint: "billing and quota owner",
  },
  {
    name: "location",
    label: "Location",
    required: true,
    placeholder: "us-central1",
    hint: "also builds the base URL",
  },
];

const CREDENTIAL: FieldSpec[] = [
  {
    name: "api_key",
    label: "API key or service-account JSON",
    type: "password",
    wide: true,
    hint: "stored encrypted at rest",
    autoComplete: "new-password",
  },
];

/** Payload field list; the endpoint/vertex required flags are applied per type. */
const FIELDS: FieldSpec[] = [...IDENTITY, ...ENDPOINT, ...VERTEX, ...CREDENTIAL];

export function ProvidersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const providers = useAsync(() => api<ProviderRow[]>("/admin/providers"), [], "admin:providers");
  const routes = useAsync(() => api<RouteRow[]>("/admin/routes"), [], "admin:routes");
  const stats = useAsync(() => api<Stats>("/admin/stats?window=24h"), [], "admin:stats");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const form = useForm({ type: "openai" });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProviderRow | null>(null);
    const [pendingDelete, setPendingDelete] = useState<ProviderRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  async function reload() {
    await providers.reload();
  }

  const type = form.values.type ?? "openai";
  const vertex = type === "vertex";
  const ready =
    Boolean(form.values.slug?.trim()) &&
    (vertex
      ? Boolean(form.values.project?.trim() && form.values.location?.trim())
      : Boolean(form.values.base_url?.trim()));

  /**
   * Required state is derived from the current type, so switching away from
   * vertex drops its required markers before a second submit can see them.
   */
  const identitySpec = IDENTITY;
  const endpointSpec: FieldSpec[] = ENDPOINT.map((field) =>
    field.name === "base_url" ? { ...field, required: !vertex } : field,
  );
  const vertexSpec = vertex ? VERTEX : [];
  const credentialSpec: FieldSpec[] = CREDENTIAL.map((field) => ({
    ...field,
    hint: editing ? "blank keeps the stored credential" : field.hint,
    placeholder: editing
      ? "Leave blank to keep the stored credential"
      : vertex
        ? "{ service-account JSON }"
        : "sk-…",
  }));
  const validateSpec: FieldSpec[] = [
    ...identitySpec,
    ...endpointSpec,
    ...vertexSpec,
    ...credentialSpec,
  ];

  async function create() {
    if (!form.validate(validateSpec)) {
      focusFirstError();
      return;
    }
    form.setBusy(true);
    form.setError(null);
    try {
      await send("POST", "/admin/providers", toPayload(FIELDS, form.values));
      form.reset({ type: "openai" });
      setCreating(false);
      toast.success("Provider created.");
      await reload();
    } catch (e) {
      form.setError(e);
    } finally {
      form.setBusy(false);
    }
  }

  async function update() {
    if (!editing) return;
    if (!form.validate(validateSpec)) {
      focusFirstError();
      return;
    }
    form.setBusy(true);
    form.setError(null);
    try {
      await send("PATCH", `/admin/providers/${editing.id}`, toPayload(FIELDS, form.values));
      setEditing(null);
      form.reset({ type: "openai" });
      toast.success("Provider updated.");
      await reload();
    } catch (e) {
      form.setError(e);
    } finally {
      form.setBusy(false);
    }
  }

  async function probe(row: ProviderRow) {
    toast.info(t("Probing {slug}…", { slug: row.slug }));
    try {
      const result = await send<{ ok: boolean; status: number; latency_ms: number }>(
        "POST",
        `/admin/providers/${row.id}/probe`,
      );
      toast.success(
        t("{slug}: {result} (HTTP {status}, {ms}ms)", { slug: row.slug, result: result.ok ? "ok" : t("failed"), status: result.status, ms: result.latency_ms }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Probe failed");
    }
  }

  async function remove(row: ProviderRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/providers/${row.id}`);
      toast.success(t("Deleted {slug}.", { slug: row.slug }));
      setPendingDelete(null);
      await reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  function startEdit(row: ProviderRow) {
    form.reset({
      slug: row.slug,
      type: row.type.toLowerCase(),
      base_url: row.base_url,
      api_version: row.api_version ?? "",
      project: row.project ?? "",
      location: row.location ?? "",
    });
    setEditing(row);
  }

  function providerSections() {
    return (
      <>
        <DialogSection label={t("Identity")} note="how this upstream is referenced">
          <Fields
            spec={identitySpec}
            form={form}
            onChange={(name) => {
              // A new wire format invalidates the previous type's required set.
              if (name === "type") form.clearErrors();
            }}
          />
        </DialogSection>
        <DialogSection
          label={t("Endpoint")}
          note={vertex ? "derived from the location when blank" : undefined}
        >
          <Fields spec={endpointSpec} form={form} columns={3} />
        </DialogSection>
        {vertex ? (
          <DialogSection label={t("Vertex")} note="required for this wire format">
            <Fields spec={vertexSpec} form={form} />
          </DialogSection>
        ) : null}
        <DialogSection
          label={t("Credential")}
          note={editing ? "write-only — blank keeps the stored secret" : "encrypted at rest"}
        >
          <Fields spec={credentialSpec} form={form} />
        </DialogSection>
      </>
    );
  }

  const target = vertex
    ? `${form.values.location?.trim() || "location"} / ${form.values.project?.trim() || "project"}`
    : form.values.base_url?.trim() || "base URL";
  const summary = ready
    ? `${form.values.slug?.trim()} · ${type} → ${target}`
    : vertex
      ? "A slug, location and project are required."
      : "A slug and a base URL are required.";

  function actions(busyLabel: string, label: string) {
    return (
      <>
        <Button
          type="button"
          variant="ghost"
          onPress={() => {
            setCreating(false);
            setEditing(null);
          }}
        >
          Cancel
        </Button>
        <Button type="submit" isDisabled={form.busy}>
          {form.busy ? busyLabel : label}
        </Button>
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

  async function testAll() {
    const rows = providers.data ?? [];
    await Promise.all(rows.map((row) => probe(row)));
  }

  const rows = providers.data ?? [];

  return (
    <>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Providers")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Upstream model providers, circuit state and connectivity. Probe or edit each provider from here.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={() => void testAll()}
            isDisabled={!canWrite || rows.length === 0}
          >
            {t("Test all")}
          </Button>
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => {
                form.reset({ type: "openai" });
                setCreating(true);
              }}
              isDisabled={!canWrite}
            >
              {t("Add provider")}
            </Button>
          </span>
        </div>
      </header>
      {!canWrite ? (
        <p
          role="note"
          className="mb-3.5 rounded-xl border border-separator bg-surface px-3 py-2 text-xs leading-relaxed text-muted"
        >
          This token is read-only. Creating, editing, probing and deleting providers are disabled.
        </p>
      ) : null}
      {providers.loading && !providers.data ? (
        <Card className="gap-0 p-4">
          <Updating label={t("Refreshing providers…")} />
        </Card>
      ) : providers.error ? (
        <ErrorNote error={providers.error} />
      ) : rows.length === 0 ? (
        <Card className="items-center gap-1.5 p-6 text-center">
          <p className="m-0 text-sm font-medium text-foreground">{t("No providers yet.")}</p>
          <p className="m-0 max-w-md text-xs leading-relaxed text-muted">
            {t("Add your first upstream provider to begin routing models.")}
          </p>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {rows.map((p) => {
              const chipColor: "danger" | "warning" | "success" =
                p.circuit_state === "open" ? "danger" : p.circuit_state === "half_open" ? "warning" : "success";
              const label = p.circuit_state === "closed" ? t("Healthy") : p.circuit_state === "half_open" ? t("Degraded") : t("Circuit open");
              const stateText =
                p.circuit_state === "closed"
                  ? t("Circuit closed")
                  : p.circuit_state === "half_open"
                    ? t("Circuit half-open · probing")
                    : t("Circuit open");
              const dotClass =
                p.circuit_state === "open"
                  ? "bg-danger"
                  : p.circuit_state === "half_open"
                    ? "bg-warning"
                    : "bg-success";
              const models = [
                ...new Set(
                  (routes.data ?? [])
                    .filter((route) => route.provider === p.slug)
                    .map((route) => route.upstream_model_id || route.public_model_id),
                ),
              ];
              const providerStats = (stats.data?.by_provider?.[p.slug] ?? null) as
                | {
                    requests: number;
                    cost_usd: number;
                    p95_latency_ms?: number;
                    success_rate?: number;
                    success_24h?: number;
                  }
                | null;
              const latencyValue =
                providerStats?.p95_latency_ms != null ? ms(providerStats.p95_latency_ms) : "—";
              const successValue =
                providerStats?.success_rate != null
                  ? `${(providerStats.success_rate * 100).toFixed(2)}%`
                  : providerStats?.success_24h != null
                    ? `${(providerStats.success_24h * 100).toFixed(2)}%`
                    : "—";
              return (
                <Card
                  key={p.id}
                  role="article"
                  className="gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-secondary text-[15px] font-medium text-accent-soft-foreground"
                      >
                        {(p.display_name || p.slug).slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <h2 className="m-0 truncate text-[18px] font-medium leading-6  text-foreground">
                          {p.display_name || p.slug}
                        </h2>
                        <p className="m-0 truncate text-xs leading-4 text-muted">
                          {t("provider")} {p.slug} · {hostOf(p.base_url)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <Chip color={chipColor} variant="soft" size="sm">
                        <Chip.Label className="px-0 text-xs">{label}</Chip.Label>
                      </Chip>
                      <div className="relative">
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          className="size-6 min-w-6 rounded-md text-muted data-[hover=true]:text-foreground"
                          aria-label={t("More actions for {name}", { name: p.display_name || p.slug })}
                          aria-expanded={menuFor === p.id}
                          aria-haspopup="menu"
                          onPress={() => setMenuFor((current) => (current === p.id ? null : p.id))}
                        >
                          <EllipsisIcon size={16} />
                        </Button>
                        {menuFor === p.id ? (
                          <div
                            role="menu"
                            className="absolute right-0 top-7 z-30 min-w-[150px] rounded-xl border border-separator bg-overlay p-1 text-overlay-foreground shadow-overlay"
                          >
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 w-full justify-start rounded-lg px-2.5 text-xs text-danger data-[hover=true]:bg-danger-soft"
                              onPress={() => {
                                setMenuFor(null);
                                setDeleteError(null);
                                setPendingDelete(p);
                              }}
                              isDisabled={!canWrite}
                            >
                              {t("Delete provider")}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="mt-5 grid grid-cols-3 gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium   text-muted">
                        {t("Models")}
                      </span>
                      <span className="text-[17px] font-medium leading-6 text-foreground">
                        {num(models.length)}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium   text-muted">
                        {t("P95 latency")}
                      </span>
                      <span className="text-[17px] font-medium leading-6 tabular-nums text-foreground">
                        {latencyValue}
                      </span>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium   text-muted">
                        {t("Success 24h")}
                      </span>
                      <span className="text-[17px] font-medium leading-6 tabular-nums text-foreground">
                        {successValue}
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium   text-muted">
                      {t("Models")}
                    </span>
                    {models.length > 0 ? (
                      <>
                        {models.slice(0, 4).map((model) => (
                          <span
                            key={model}
                            className="rounded-[10px] bg-default-soft px-2.5 py-1 text-xs font-medium text-foreground"
                          >
                            {model}
                          </span>
                        ))}
                        {models.length > 4 ? (
                          <span className="text-xs text-muted">+{models.length - 4}</span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-3">
                    <span className="inline-flex min-w-0 items-center gap-2 text-xs text-muted">
                      <span className={`size-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                      <span className="truncate">
                        {stateText}
                        {p.circuit_state === "closed" ? ` · ${t("retries")} 2` : ""}
                      </span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="inline-flex" title={readOnlyHint}>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          className="size-8 min-w-8 rounded-[10px] bg-default-soft text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                          aria-label={t("Probe {name}", { name: p.display_name || p.slug })}
                          onPress={() => void probe(p)}
                          isDisabled={!canWrite}
                        >
                          <Probe size={15} />
                        </Button>
                      </span>
                      <span className="inline-flex" title={readOnlyHint}>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          className="size-8 min-w-8 rounded-[10px] bg-default-soft text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                          aria-label={t("Edit {name}", { name: p.display_name || p.slug })}
                          onPress={() => startEdit(p)}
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
          <Card className="mt-4 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <Chip color="accent" variant="soft" size="sm">
                  <Chip.Label className="px-0 text-xs font-medium">{t("Fallback order")}</Chip.Label>
                </Chip>
                <h2 className="m-0 text-[15px] font-medium leading-5  text-foreground">
                  {t("Routing & fallback policy")}
                </h2>
                <p className="m-0 max-w-[58ch] text-xs leading-5 text-muted">
                  {t("Retry twice per provider, then fall through the chain in order. A circuit opens after 5 failures in 60s and probes again after 30s.")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                {rows.map((p, index) => {
                  const dotClass =
                    p.circuit_state === "open"
                      ? "bg-danger"
                      : p.circuit_state === "half_open"
                        ? "bg-warning"
                        : "bg-success";
                  return (
                    <span key={p.id} className="inline-flex items-center gap-1.5">
                      {index > 0 ? <ChevronRightIcon size={13} className="text-muted" /> : null}
                      <span className="inline-flex items-center gap-2 rounded-[10px] bg-default-soft px-3 py-1.5 text-xs font-medium text-foreground">
                        <span className={`size-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                        {p.display_name || p.slug}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          </Card>
          {providers.loading ? <Updating label={t("Refreshing providers…")} /> : null}
        </>
      )}

      {creating ? (
        <Dialog
          title={t("New provider")}
          lede="A provider is one upstream endpoint. Add routes after creating it so clients can reach its models."
          onClose={() => setCreating(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
          summary={summary}
          summaryDim={!ready}
          error={form.error}
          actions={actions("Creating…", "Create provider")}
        >
          {providerSections()}
        </Dialog>
      ) : null}

      {editing ? (
        <Dialog
          title={t("Edit {name}", { name: editing.slug })}
          lede="Credentials are write-only; leaving the credential field blank keeps the stored secret. A blank endpoint field keeps the stored value."
          onClose={() => setEditing(null)}
          onSubmit={(event) => {
            event.preventDefault();
            void update();
          }}
          summary={summary}
          summaryDim={!ready}
          error={form.error}
          actions={actions("Saving…", "Save changes")}
        >
          {providerSections()}
        </Dialog>
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Delete provider “{slug}”?", { slug: pendingDelete.slug })}
          lede="Routes that point at this provider stop working. Its credential is removed with it; this cannot be undone."
          confirmLabel="Delete provider"
          requireText={pendingDelete.slug}
          busy={deleteBusy}
          error={deleteError}
          summary={t("{slug} and its credential will be removed.", { slug: pendingDelete.slug })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!deleteBusy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}
