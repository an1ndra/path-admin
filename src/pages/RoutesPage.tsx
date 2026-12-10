import { useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { ms, usd } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AddModelDialog } from "../components/AddModelDialog";
import type { ProviderRow, RouteRow } from "../types";

export function RoutesPage() {
  const { t } = useI18n();
  const routes = useAsync((signal) => api<RouteRow[]>("/admin/routes", { signal }), [], "admin:routes");
  const providers = useAsync(() => api<ProviderRow[]>("/admin/providers"), [], "admin:providers");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<RouteRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  async function toggle(row: RouteRow) {
    try {
      await send("PATCH", `/admin/routes/${row.id}`, { enabled: !row.enabled });
      setNote(t("{model} on {provider}: {state}.", { model: row.public_model_id, provider: row.provider, state: row.enabled ? t("enabled") : t("disabled") }));
      await routes.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function remove(row: RouteRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/routes/${row.id}`);
      setNote("Route deleted.");
      setPendingDelete(null);
      await routes.reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  const rows = routes.data ?? [];
  const loaded = !routes.error && routes.data !== null;

  return (
    <>
      <header className="page-head page-head-titled page-head-routes">
        <div className="page-head-titles">
          <h1>{t("Routes")}</h1>
          <p className="page-sub">
            {t(
              "A route maps a public model name to one upstream provider, with its own price, cache and failover strategy. Disable a route to pull it from traffic without deleting it.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => setCreating(true)}
          disabled={!canWrite}
          title={readOnlyHint}
        >
          {t("Add model")}
        </button>
      </header>

      {!canWrite ? (
        <p className="note page-note" role="note">
          This token is read-only. Adding, enabling, disabling and deleting routes are disabled.
        </p>
      ) : null}
      {note ? (
        <p className="note page-note" role="status">
          {note}
        </p>
      ) : null}

      <Panel
        title={t("Model routing")}
        hint={t("EWMA is per JVM")}
        className="routes-panel"
        actions={
          <>
            {routes.loading && routes.data ? <Updating label={t("Refreshing routes…")} /> : null}
            {loaded ? (
              <span className="page-count" aria-live="polite">
                {rows.length} {rows.length === 1 ? "route" : "routes"}
              </span>
            ) : null}
          </>
        }
      >
        {routes.loading && !routes.data ? (
          <SkeletonTable rows={6} columns={7} />
        ) : routes.error ? (
          <ErrorNote error={routes.error} />
        ) : rows.length === 0 ? (
          <Empty
            title={t("No routes yet")}
            action={
              <button type="button" className="primary" onClick={() => setCreating(true)}>
                Add your first model
              </button>
            }
          >
            Routes connect the model names your applications call to configured providers.
            Add a model to start serving traffic.
          </Empty>
        ) : (
          <table className="page-table rc-table">
            <thead>
              <tr>
                <th scope="col">{t("Public model")}</th>
                <th scope="col" className="page-col-mid">{t("Provider")}</th>
                <th scope="col" className="page-col-wide">{t("Upstream")}</th>
                <th scope="col" className="page-col-optional">{t("Strategy")}</th>
                <th scope="col" className="page-num page-col-optional">{t("EWMA")}</th>
                <th scope="col" className="page-num page-col-optional">{t("Errors")}</th>
                <th scope="col" className="page-num page-col-optional">{t("In $/M")}</th>
                <th scope="col" className="page-col-optional">{t("Cache")}</th>
                <th scope="col">{t("State")}</th>
                <th scope="col" className="page-col-actions">
                  <span className="page-sr">{t("Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="page-model" data-label={t("Public model")}>
                    {r.public_model_id}
                  </th>
                  <td className="muted page-trunc page-col-mid" title={r.provider} data-label={t("Provider")}>
                    {r.provider}
                  </td>
                  <td className="muted page-trunc page-col-wide" title={r.upstream_model_id} data-label={t("Upstream")}>
                    {r.upstream_model_id}
                  </td>
                  <td className="page-col-optional" data-label={t("Strategy")}>
                    <Badge tone={r.strategy === "priority" ? "neutral" : "info"}>{r.strategy}</Badge>
                  </td>
                  <td className="page-num page-col-optional" data-label={t("EWMA")}>{r.ewma_latency_ms ? ms(r.ewma_latency_ms) : "—"}</td>
                  <td data-label={t("Errors")}
                    className={
                      (r.ewma_error_rate ?? 0) >= 0.05
                        ? "page-num page-error-high page-col-optional"
                        : (r.ewma_error_rate ?? 0) > 0
                          ? "page-num page-error-some page-col-optional"
                          : "page-num page-col-optional"
                    }
                  >
                    {r.ewma_error_rate ? `${Math.round(r.ewma_error_rate * 100)}%` : "0%"}
                  </td>
                  <td className="page-num page-col-optional" data-label={t("In $/M")}>{usd(r.input_price_per_million)}</td>
                  <td className="page-col-optional" data-label={t("Cache")}>
                    {r.cache_enabled ? (
                      <Badge tone={r.semantic_cache_enabled ? "info" : "neutral"}>
                        {r.semantic_cache_enabled ? t("semantic") : t("exact")}
                      </Badge>
                    ) : (
                      <span className="muted">off</span>
                    )}
                  </td>
                  <td data-label={t("State")}>
                    <Badge tone={r.enabled ? "good" : "neutral"} dot>
                      {r.enabled ? t("enabled") : t("disabled")}
                    </Badge>
                  </td>
                  <td className="actions page-col-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => toggle(r)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                      aria-label={`${r.enabled ? t("Disable") : t("Enable")} route ${r.public_model_id}`}
                    >
                      {r.enabled ? t("Disable") : t("Enable")}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(r);
                      }}
                      disabled={!canWrite}
                      title={readOnlyHint}
                      aria-label={t("Delete route {name}", { name: r.public_model_id })}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {creating ? (
        <AddModelDialog
          providers={providers.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            setNote("Model added.");
            await routes.reload();
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Delete route?")}
          lede="Requests for this public model stop being served by this provider. Other routes for the same model are unaffected."
          confirmLabel={t("Delete route")}
          busy={deleteBusy}
          error={deleteError}
          summary={t("{public} → {provider} will be removed.", { public: pendingDelete.public_model_id, provider: pendingDelete.provider })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!deleteBusy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}
