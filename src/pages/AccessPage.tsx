import { useState } from "react";
import { Button, Card, Chip, Description, Input, Label, ListBox, Select, Table, TextField } from "@heroui/react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { useAuth } from "../auth";
import { when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { SkeletonTable, Updating } from "../components/ui";
import { BanKey, CircleAlert, KeyRound, LockKeyhole, ShieldCheck } from "../components/icons";
import { ErrorNote } from "../components/ErrorNote";
import { Dialog, DialogSection } from "../components/Dialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Secret } from "../components/Secret";
import type { AdminTokenRow, CreatedAdminToken } from "../types";

/**
 * Admin access management. Tokens are per person and carry either read-only or
 * read+write scope; the plaintext is shown exactly once, at creation.
 */
export function AccessPage() {
  const { t } = useI18n();
  const toast = useToast();
  const tokens = useAsync((signal) => api<AdminTokenRow[]>("/admin/tokens", { signal }), [], "admin:tokens");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const { mode } = useAuth();
  const canWrite = caps.data?.can_write !== false;
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<CreatedAdminToken | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<AdminTokenRow | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "readonly" | "inactive">("all");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 8;

  const rows = tokens.data ?? [];
  const loaded = Boolean(tokens.data);
  const activeTokens = rows.filter((token) => token.enabled && !token.expired).length;
  const readOnlyTokens = rows.filter((token) => !token.scopes.includes("write")).length;
  const inactiveTokens = rows.filter((token) => !token.enabled || token.expired).length;
  const needle = query.trim().toLowerCase();
  const filteredTokens = rows.filter((token) => {
    if (filter === "active" && (!token.enabled || token.expired)) return false;
    if (filter === "readonly" && token.scopes.includes("write")) return false;
    if (filter === "inactive" && token.enabled && !token.expired) return false;
    if (!needle) return true;
    return `${token.name} ${token.role ?? ""} ${token.scopes} ${token.masked_token}`
      .toLowerCase()
      .includes(needle);
  });
  const pageCount = Math.max(1, Math.ceil(filteredTokens.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedTokens = filteredTokens.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstShown = filteredTokens.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(filteredTokens.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 8) }, (_, index) => index);

  function exportCsv() {
    const csv = toCsv<AdminTokenRow>(
      [
        { key: "name", header: t("Name"), value: (row) => row.name },
        { key: "role", header: t("Role"), value: (row) => row.role ?? "" },
        { key: "scopes", header: t("Scopes"), value: (row) => row.scopes },
        { key: "masked", header: t("Masked token"), value: (row) => row.masked_token },
        { key: "state", header: t("State"), value: (row) => (row.expired ? "expired" : row.enabled ? "active" : "revoked") },
        { key: "expires", header: t("Expires"), value: (row) => row.expires_at ?? "" },
        { key: "created", header: t("Created"), value: (row) => row.created_at },
      ],
      rows,
    );
    downloadCsv(stampedName("admin-tokens"), csv);
  }

  async function revoke(row: AdminTokenRow) {
    setRevokeBusy(true);
    setRevokeError(null);
    try {
      await send("POST", `/admin/tokens/${row.id}/revoke`);
      toast.success(t("Revoked {name}.", { name: row.name }));
      setPendingRevoke(null);
      await tokens.reload();
    } catch (e) {
      setRevokeError(e);
    } finally {
      setRevokeBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Access")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t(
              "Admin tokens identify people who can read or change this gateway. Give everyone their own token so access is revocable without rotating the bootstrap token.",
            )}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={rows.length === 0}
          >
            {t("Export policy")}
          </Button>
          <span title={canWrite ? undefined : t("This token is read-only")} className="inline-flex">
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => setCreating(true)}
              isDisabled={!canWrite}
            >
              {t("New policy")}
            </Button>
          </span>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("Admin tokens")}
          value={loaded ? rows.length.toLocaleString() : "—"}
          sub={t("issued for people")}
          icon={<KeyRound size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Active")}
          value={loaded ? activeTokens.toLocaleString() : "—"}
          sub={t("can authenticate now")}
          icon={<ShieldCheck size={15} />}
          tone="success"
        />
        <StatCard
          label={t("Read-only")}
          value={loaded ? readOnlyTokens.toLocaleString() : "—"}
          sub={t("no write scope")}
          icon={<LockKeyhole size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Expired or revoked")}
          value={loaded ? inactiveTokens.toLocaleString() : "—"}
          sub={t("stop authenticating")}
          icon={<CircleAlert size={15} />}
          tone="warning"
        />
      </div>

      {!canWrite ? (
        <p
          className="rounded-xl border border-warning-soft bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground"
          role="note"
        >
          This token is read-only. Creating and revoking admin tokens is disabled.
        </p>
      ) : null}
      {mode === "proxy" ? (
        <p
          className="rounded-xl border border-accent-soft bg-accent-soft px-4 py-3 text-sm text-accent-soft-foreground"
          role="note"
        >
          This console is behind an SSO proxy. Per-user admin tokens are bypassed for{" "}
          <code className="rounded bg-background px-1 font-mono text-xs">/admin/**</code>; access is
          controlled by the proxy's identity and scope settings.
        </p>
      ) : null}

      {issued ? (
        <Card className="gap-0 rounded-2xl border border-separator p-0 shadow-none">
          <Card.Header className="flex flex-row items-start justify-between gap-3 border-b border-separator px-5 py-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-base font-medium leading-6 text-foreground">{t("New token")}</h2>
              <p className="text-xs text-muted">{t("shown once")}</p>
            </div>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3 p-5">
            <p className="text-sm text-muted">
              Give this token to <strong className="text-foreground">{issued.name}</strong>. It cannot be shown again.
            </p>
            <div className="rounded-xl border border-separator bg-surface-secondary p-3">
              <Secret value={issued.token} label={t("admin token")} />
            </div>
          </Card.Content>
        </Card>
      ) : null}

      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={t("Search policy, subject or condition…")}
            aria-label={t("Search admin tokens")}
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
          />
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-xl bg-default-soft p-1"
            role="group"
            aria-label={t("Filter admin tokens")}
          >
            {(
              [
                ["all", `${t("All")} ${rows.length}`],
                ["active", `${t("Active")} ${activeTokens}`],
                ["readonly", `${t("Read-only")} ${readOnlyTokens}`],
                ["inactive", `${t("Inactive")} ${inactiveTokens}`],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={filter === id}
                className={
                  filter === id
                    ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                }
                onPress={() => {
                  setFilter(id);
                  setPage(0);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2.5 text-xs text-muted">
            {tokens.loading && tokens.data ? <Updating label={t("Refreshing tokens…")} /> : null}
            <span>
              {rows.length} {t("tokens")} · {t("checked before /admin")}
            </span>
          </div>
        </div>

        {tokens.loading && !tokens.data ? (
          <SkeletonTable rows={5} columns={7} />
        ) : tokens.error ? (
          <ErrorNote error={tokens.error} />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-5 py-10 text-center">
            <p className="text-sm font-medium text-foreground">{t("No admin tokens yet")}</p>
            <p className="max-w-md text-sm text-muted">
              {t("Create one token per person. The bootstrap")} <code className="font-mono text-xs">GATEWAY_ADMIN_TOKEN</code>{" "}
              {t("is separate and always has full access.")}
            </p>
          </div>
        ) : filteredTokens.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-5 py-10 text-center">
            <p className="text-sm font-medium text-foreground">{t("No matching tokens")}</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onPress={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              {t("Clear filters")}
            </Button>
          </div>
        ) : (
          <>
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Admin tokens")} className="min-w-[960px]">
                  <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column isRowHeader id="name">{t("Policy")}</Table.Column>
                    <Table.Column id="role">{t("Subject")}</Table.Column>
                    <Table.Column id="scopes">{t("Condition")}</Table.Column>
                    <Table.Column id="state">{t("Effect")}</Table.Column>
                    <Table.Column id="expires">{t("Status")}</Table.Column>
                    <Table.Column id="created">{t("Created")}</Table.Column>
                    <Table.Column id="actions" className="w-[86px] text-right">{t("Actions")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {pagedTokens.map((token) => {
                      return (
                        <Table.Row key={token.id} id={String(token.id)}>
                          <Table.Cell>
                            <span className="block text-[13px] font-medium text-foreground">{token.name}</span>
                            <span className="block font-mono text-xs leading-4 text-muted">{token.masked_token}</span>
                          </Table.Cell>
                          <Table.Cell className="text-[13px] text-muted">
                            {token.role ?? (token.scopes.includes("write") ? "admin" : "viewer")}
                          </Table.Cell>
                          <Table.Cell>
                            <span className="font-mono text-xs text-muted">{token.scopes}</span>
                          </Table.Cell>
                          <Table.Cell>
                            <Chip
                              size="sm"
                              variant="soft"
                              color={token.scopes.includes("write") ? "accent" : "success"}
                            >
                              <Chip.Label className="px-0 text-xs">
                                {token.scopes.includes("write") ? t("Write") : t("Read")}
                              </Chip.Label>
                            </Chip>
                          </Table.Cell>
                          <Table.Cell>
                            <Chip size="sm" variant="soft" color={token.expired ? "default" : token.enabled ? "success" : "default"}>
                              <Chip.Label className="px-0 text-xs">
                                {token.expired ? t("Expired") : token.enabled ? t("Enforced") : t("Revoked")}
                              </Chip.Label>
                            </Chip>
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-xs text-muted">
                            {when(token.created_at)}
                          </Table.Cell>
                          <Table.Cell className="text-right">
                            <span title={canWrite ? undefined : t("This token is read-only")} className="inline-flex">
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                aria-label={t("Revoke {name}", { name: token.name })}
                                isDisabled={!canWrite || !token.enabled}
                                onPress={() => {
                                  setRevokeError(null);
                                  setPendingRevoke(token);
                                }}
                              >
                                <BanKey size={15} />
                              </Button>
                            </span>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
              <span className="text-xs text-muted">
                {t("Showing {first}–{last} of {count} policies", {
                  first: firstShown,
                  last: lastShown,
                  count: filteredTokens.length,
                })}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={currentPage === 0}
                  onPress={() => setPage(Math.max(0, currentPage - 1))}
                >
                  {t("Previous")}
                </Button>
                {pageNumbers.map((index) => (
                  <Button
                    key={index}
                    size="sm"
                    variant="ghost"
                    aria-label={t("Page {page}", { page: index + 1 })}
                    aria-current={currentPage === index ? "page" : undefined}
                    className={
                      currentPage === index
                        ? "size-7 min-w-7 rounded-lg bg-accent p-0 text-xs font-medium text-accent-foreground"
                        : "size-7 min-w-7 rounded-lg p-0 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                    }
                    onPress={() => setPage(index)}
                  >
                    {index + 1}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={currentPage >= pageCount - 1}
                  onPress={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                >
                  {t("Next")}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {creating ? (
        <CreateTokenDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            setIssued(created);
            toast.success(t("Created {name} with scope {scope}.", { name: created.name, scope: created.scopes }));
            tokens.reload();
          }}
        />
      ) : null}

      {pendingRevoke ? (
        <ConfirmDialog
          title={t("Revoke token “{name}”?", { name: pendingRevoke.name })}
          lede="The person using this token loses access immediately. Any automation using it starts failing on the next call."
          confirmLabel="Revoke token"
          busy={revokeBusy}
          error={revokeError}
          summary={t("{name} ({scopes}) will stop authenticating.", { name: pendingRevoke.name, scopes: pendingRevoke.scopes })}
          onConfirm={() => void revoke(pendingRevoke)}
          onClose={() => {
            if (!revokeBusy) setPendingRevoke(null);
          }}
        />
      ) : null}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  tone?: "accent" | "success" | "warning";
}) {
  return (
    <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 text-foreground shadow-surface">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[22px] font-medium leading-7  tabular-nums text-foreground">{value}</span>
      {sub ? <span className="text-xs leading-4 text-muted">{sub}</span> : null}
    </Card>
  );
}

function CreateTokenDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (created: CreatedAdminToken) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [role, setRole] = useState("admin");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = Boolean(name.trim());

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("A token name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await send<CreatedAdminToken>("POST", "/admin/tokens", {
        name: name.trim(),
        scopes: role === "viewer" ? "read" : "read,write",
        role,
        expires_at: expires.trim() || null,
      });
      onCreated(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not create the token."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t("Create admin token")}
      lede="One token per person. Read-only is the safe default; grant write only when the person needs to change configuration."
      onClose={onClose}
      onSubmit={submit}
      summary={
        ready
          ? `${name.trim()} · ${role} · ${expires.trim() ? `expires ${expires.trim()}` : "no expiry"}`
          : t("Enter a name to create this token.")
      }
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <Button type="button" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" isDisabled={busy || !ready}>
            {busy ? "Creating…" : t("Create token")}
          </Button>
        </>
      }
    >
      <DialogSection label={t("Token")} note="secret is shown once">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField className="flex flex-col gap-1.5" name="token-name" isRequired>
            <Label>
              Name <span aria-hidden="true">*</span>
            </Label>
            <Input
              id="token-name"
              value={name}
              placeholder="alice-readonly"
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              spellCheck={false}
            />
            <Description>{t("Use the person's name so the audit trail is readable.")}</Description>
          </TextField>
          <div className="flex flex-col gap-1.5">
            <Select
              id="token-role"
              value={role}
              onChange={(value) => setRole(String(value ?? "admin"))}
            >
              <Label>{t("Role")}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id="viewer" textValue={t("viewer — read only")}>
                    {t("viewer — read only")}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                  <ListBox.Item id="admin" textValue={t("admin — read and write")}>
                    {t("admin — read and write")}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                  <ListBox.Item id="owner" textValue={t("owner — full access")}>
                    {t("owner — full access")}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                </ListBox>
              </Select.Popover>
            </Select>
            <p className="text-xs leading-5 text-muted">
              {t("Viewer can see configuration and usage, never change it.")}
            </p>
          </div>
          <TextField className="flex flex-col gap-1.5" name="token-expires">
            <Label>{t("Expires")}</Label>
            <Input
              id="token-expires"
              value={expires}
              placeholder="2026-12-31T18:00:00Z (optional)"
              onChange={(e) => setExpires(e.target.value)}
              spellCheck={false}
            />
            <Description>{t("Blank means no expiry. Expired tokens stop authenticating.")}</Description>
          </TextField>
        </div>
      </DialogSection>
    </Dialog>
  );
}
