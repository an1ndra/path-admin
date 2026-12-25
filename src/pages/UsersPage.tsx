import { useEffect, useState } from "react";
import { Button, Card, Chip, Input, Table } from "@heroui/react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { when } from "../format";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import {
  Download,
  KeyRound,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "../components/icons";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { ErrorNote } from "../components/ErrorNote";
import { Fields, focusFirstError, useForm, type Errors, type FieldSpec } from "../components/form";
import { Dialog, DialogSection } from "../components/Dialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { AdminUserRow } from "../types";

const CREATE_FIELDS: FieldSpec[] = [
  { name: "username", label: "Username", required: true, placeholder: "alice" },
  { name: "password", label: "Password", type: "password", required: true, autoComplete: "new-password", hint: "at least 10 characters" },
  {
    name: "role",
    label: "Role",
    type: "select",
    options: [
      { value: "viewer", label: "viewer — read only" },
      { value: "admin", label: "admin — read and write" },
      { value: "owner", label: "owner — full access" },
    ],
  },
  { name: "email", label: "Email", type: "email", placeholder: "alice@example.com" },
];

const EDIT_FIELDS: FieldSpec[] = [
  {
    name: "role",
    label: "Role",
    type: "select",
    options: [
      { value: "viewer", label: "viewer — read only" },
      { value: "admin", label: "admin — read and write" },
      { value: "owner", label: "owner — full access" },
    ],
  },
  { name: "password", label: "New password", type: "password", autoComplete: "new-password", hint: "blank keeps the current password" },
  { name: "email", label: "Email", type: "email" },
  { name: "enabled", label: "Account enabled", type: "checkbox", hint: "disabled users cannot sign in" },
];

const PAGE_SIZE = 8;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Console accounts: password or GitHub, with owner/admin/viewer roles. */
export function UsersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const users = useAsync(() => api<AdminUserRow[]>("/admin/users"), [], "admin:users");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const createForm = useForm({ role: "viewer" });
  const editForm = useForm({});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminUserRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "pending" | "disabled">("all");
  const [page, setPage] = useState(0);

  // The topbar Invite button opens the create-account dialog here, whether the
  // operator is already on this page or arrived via navigation.
  useEffect(() => {
    function openInvite() {
      setCreating(true);
    }
    try {
      if (sessionStorage.getItem("path.admin.invite") === "1") {
        sessionStorage.removeItem("path.admin.invite");
        setCreating(true);
      }
    } catch {
      // Ignore storage failures in privacy modes.
    }
    window.addEventListener("path:invite", openInvite);
    return () => window.removeEventListener("path:invite", openInvite);
  }, []);

  async function create(): Promise<void> {
    const valid = createForm.validate(CREATE_FIELDS, (values): Errors => {
      const errors: Errors = {};
      if ((values.password ?? "").length < 10) errors.password = "Use at least 10 characters.";
      return errors;
    });
    if (!valid) {
      focusFirstError();
      return;
    }
    createForm.setBusy(true);
    createForm.setError(null);
    try {
      await send("POST", "/admin/users", {
        username: createForm.values.username?.trim(),
        password: createForm.values.password,
        role: createForm.values.role,
        email: createForm.values.email?.trim() || null,
      });
      toast.success(t("Created {username}.", { username: createForm.values.username }));
      await users.reload();
      setCreating(false);
    } catch (e) {
      createForm.setError(e);
    } finally {
      createForm.setBusy(false);
    }
  }

  function openEdit(user: AdminUserRow) {
    editForm.reset({
      role: user.role,
      email: user.email ?? "",
      password: "",
      enabled: user.enabled ? "true" : "false",
    });
    setEditing(user);
  }

  async function saveEdit(): Promise<void> {
    if (!editing) return;
    editForm.setBusy(true);
    editForm.setError(null);
    try {
      await send("PATCH", `/admin/users/${editing.id}`, {
        role: editForm.values.role,
        email: editForm.values.email?.trim() || null,
        password: editForm.values.password?.trim() || null,
        enabled: editForm.values.enabled !== "false",
      });
      toast.success(t("Updated {name}.", { name: editing.username }));
      await users.reload();
      setEditing(null);
    } catch (e) {
      editForm.setError(e);
    } finally {
      editForm.setBusy(false);
    }
  }

  async function remove(user: AdminUserRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/users/${user.id}`);
      toast.success(t("Deleted {username}.", { username: user.username }));
      setPendingDelete(null);
      await users.reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  const rows = users.data ?? [];
  const owners = rows.filter((user) => user.role === "owner").length;
  const admins = rows.filter((user) => user.role === "admin").length;
  const enabledUsers = rows.filter((user) => user.enabled).length;
  const disabledUsers = rows.length - enabledUsers;
  const isPending = (user: AdminUserRow) => !user.has_password && !user.github_login;
  const pendingUsers = rows.filter(isPending).length;
  const hasData = users.data !== null;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const needle = query.trim().toLowerCase();
  const filteredRows = rows.filter((user) => {
    if (filter === "active" && (!user.enabled || isPending(user))) return false;
    if (filter === "pending" && !isPending(user)) return false;
    if (filter === "disabled" && (user.enabled || isPending(user))) return false;
    if (!needle) return true;
    return [user.username, user.role, user.email ?? "", user.github_login ?? "", user.enabled ? "active" : "disabled"]
      .some((value) => value.toLowerCase().includes(needle));
  });
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = filteredRows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstRow = filteredRows.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastRow = Math.min(filteredRows.length, (currentPage + 1) * PAGE_SIZE);

  function applyFilter(next: "all" | "active" | "pending" | "disabled") {
    setFilter(next);
    setPage(0);
  }

  function showAllUsers() {
    setQuery("");
    setFilter("all");
    setPage(0);
  }

  function exportCsv() {
    const csv = toCsv<AdminUserRow>(
      [
        { key: "id", header: t("ID"), value: (row) => row.id },
        { key: "username", header: t("Username"), value: (row) => row.username },
        { key: "role", header: t("Role"), value: (row) => row.role },
        { key: "email", header: t("Email"), value: (row) => row.email },
        { key: "github", header: t("GitHub"), value: (row) => row.github_login },
        { key: "enabled", header: t("State"), value: (row) => (row.enabled ? "active" : "disabled") },
        { key: "created", header: t("Created"), value: (row) => row.created_at },
        { key: "last_login", header: t("Last login"), value: (row) => row.last_login_at },
      ],
      rows,
    );
    downloadCsv(stampedName("users"), csv);
  }

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Users")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t(
              "Console accounts. Password and GitHub logins both produce a session; roles decide whether the account can change configuration.",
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
            <Download size={14} aria-hidden="true" />
            {t("Export CSV")}
          </Button>
          <span className="inline-flex" title={readOnlyHint}>
            <Button
              type="button"
              variant="primary"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => setCreating(true)}
              isDisabled={!canWrite}
            >
              <UserPlus size={14} aria-hidden="true" />
              {t("Invite user")}
            </Button>
          </span>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <UserStat
          label={t("Total users")}
          value={hasData ? String(rows.length) : "—"}
          sub={hasData ? t("{count} enabled", { count: enabledUsers }) : undefined}
          icon={<Users size={16} aria-hidden="true" />}
          tone="accent"
        />
        <UserStat
          label={t("Owners")}
          value={hasData ? String(owners) : "—"}
          sub={hasData ? t("full access") : undefined}
          icon={<KeyRound size={16} aria-hidden="true" />}
          tone="accent"
        />
        <UserStat
          label={t("Admins")}
          value={hasData ? String(admins) : "—"}
          sub={hasData ? t("read and write") : undefined}
          icon={<ShieldCheck size={16} aria-hidden="true" />}
          tone="success"
        />
        <UserStat
          label={t("Pending invites")}
          value={hasData ? String(pendingUsers) : "—"}
          sub={hasData ? t("awaiting acceptance") : undefined}
          icon={<Send size={16} aria-hidden="true" />}
          tone="warning"
        />
      </div>

      {!canWrite ? (
        <p
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground"
          role="note"
        >
          This token is read-only. Creating and editing users is disabled.
        </p>
      ) : null}

      <Card
        aria-label={t("Console users")}
        className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface"
      >
        <h2 className="sr-only">{t("Console users")}</h2>
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
            value={query}
            placeholder={t("Search users")}
            aria-label={t("Search users")}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-xl bg-default-soft p-1"
            role="group"
            aria-label={t("Filter by state")}
          >
            {(
              [
                ["all", `${t("All")} ${rows.length}`],
                ["active", `${t("Active")} ${enabledUsers - pendingUsers}`],
                ["pending", `${t("Pending")} ${pendingUsers}`],
                ["disabled", `${t("Disabled")} ${disabledUsers}`],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={filter === id ? "primary" : "ghost"}
                aria-pressed={filter === id}
                className={
                  filter === id
                    ? "h-7 min-w-0 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                }
                onPress={() => applyFilter(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2 text-right text-xs text-muted">
            {users.loading && users.data ? <Updating label={t("Refreshing users…")} /> : null}
            <span>
              {rows.length} {t("operators")} · {rows.length === 1 ? t("{count} account", { count: rows.length }) : t("{count} accounts", { count: rows.length })}
            </span>
          </div>
        </div>
        {users.loading && !users.data ? (
          <SkeletonTable rows={5} columns={7} />
        ) : users.error ? (
          <ErrorNote error={users.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No users yet")}>{t("Reload after the first-run setup creates the owner.")}</Empty>
        ) : filteredRows.length === 0 ? (
          <Empty
            title={needle ? t("No users match your search") : t("No {filter} users", { filter: filter === "active" ? t("active") : t("disabled") })}
            action={
              <Button type="button" variant="ghost" onPress={showAllUsers}>
                {t("Show all users")}
              </Button>
            }
          >
            {needle ? t("Try a different name or clear the search.") : undefined}
          </Empty>
        ) : (
          <div className="pb-1">
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Console users")} className="min-w-[880px]">
                  <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column isRowHeader id="username">{t("User")}</Table.Column>
                    <Table.Column id="handle">{t("Username")}</Table.Column>
                    <Table.Column id="role">{t("Role")}</Table.Column>
                    <Table.Column id="auth">{t("Auth method")}</Table.Column>
                    <Table.Column id="last_login">{t("Last active")}</Table.Column>
                    <Table.Column id="state">{t("Status")}</Table.Column>
                    <Table.Column id="actions" className="w-[92px] text-right">{t("Actions")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {pagedRows.map((user) => (
                      <Table.Row key={user.id} id={user.id}>
                        <Table.Cell>
                          <span className="inline-flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-xs font-medium text-accent"
                            >
                              {initials(user.username)}
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-[13px] font-medium text-foreground">{user.username}</span>
                              <span className="truncate text-xs leading-4 text-muted">{user.email ?? "—"}</span>
                            </span>
                          </span>
                        </Table.Cell>
                        <Table.Cell className="font-mono text-xs text-muted">{user.username.toLowerCase()}</Table.Cell>
                        <Table.Cell>
                          <Chip
                            color={user.role === "owner" ? "accent" : "default"}
                            size="sm"
                            variant="soft"
                            className="capitalize"
                          >
                            {user.role}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="text-muted">
                          {user.github_login
                            ? `GitHub · ${user.github_login}`
                            : user.has_password
                              ? "Password"
                              : "Invite"}
                        </Table.Cell>
                        <Table.Cell className="text-muted">{when(user.last_login_at)}</Table.Cell>
                        <Table.Cell>
                          <Chip
                            color={isPending(user) ? "warning" : user.enabled ? "success" : "default"}
                            size="sm"
                            variant="soft"
                          >
                            {user.enabled && !isPending(user) ? (
                              <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                            ) : null}
                            <Chip.Label>
                              {isPending(user) ? t("Pending") : user.enabled ? "Active" : t("disabled")}
                            </Chip.Label>
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <span className="inline-flex" title={readOnlyHint}>
                              <Button
                                type="button"
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                                aria-label={t("Edit {name}", { name: user.username })}
                                onPress={() => openEdit(user)}
                                isDisabled={!canWrite}
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </Button>
                            </span>
                            <span className="inline-flex" title={readOnlyHint}>
                              <Button
                                type="button"
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                aria-label={t("Delete {name}", { name: user.username })}
                                onPress={() => {
                                  setDeleteError(null);
                                  setPendingDelete(user);
                                }}
                                isDisabled={!canWrite}
                              >
                                <Trash2 size={14} aria-hidden="true" />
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
          </div>
        )}
        {!(users.loading && !users.data) && !users.error && filteredRows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
            <span className="text-xs text-muted">
              {t("Showing {first}–{last} of {count} users", {
                first: firstRow,
                last: lastRow,
                count: filteredRows.length,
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
              {pageCount <= 8 ? (
                Array.from({ length: pageCount }, (_, index) => (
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
                ))
              ) : (
                <span className="px-2 text-xs tabular-nums text-muted">
                  {currentPage + 1} / {pageCount}
                </span>
              )}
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
        ) : null}
      </Card>

      {creating ? (
        <Dialog
          title={t("Create user")}
          lede={t("A password account. GitHub accounts are created automatically for allowlisted logins.")}
          onClose={() => setCreating(false)}
          onSubmit={(event) => { event.preventDefault(); void create(); }}
          summary={createForm.values.username ? `${createForm.values.username} · ${createForm.values.role}` : t("Enter a username")}
          error={createForm.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setCreating(false)}>{t("Cancel")}</Button>
              <Button type="submit" variant="primary" isDisabled={createForm.busy}>
                {createForm.busy ? "Creating…" : t("Create user")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Account")}>
            <Fields spec={CREATE_FIELDS} form={createForm} />
          </DialogSection>
        </Dialog>
      ) : null}

      {editing ? (
        <Dialog
          title={`Edit ${editing.username}`}
          onClose={() => setEditing(null)}
          onSubmit={(event) => { event.preventDefault(); void saveEdit(); }}
          summary={`${editing.username} · ${editForm.values.role ?? editing.role}`}
          error={editForm.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setEditing(null)}>{t("Cancel")}</Button>
              <Button type="submit" variant="primary" isDisabled={editForm.busy}>
                {editForm.busy ? "Saving…" : t("Save")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Account")}>
            <Fields spec={EDIT_FIELDS} form={editForm} />
          </DialogSection>
        </Dialog>
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Delete user “{username}”?", { username: pendingDelete.username })}
          lede={t("Their sessions end immediately and the account cannot sign in again. Configured IP rules and client keys are unaffected.")}
          confirmLabel={t("Delete user")}
          requireText={pendingDelete.username}
          busy={deleteBusy}
          error={deleteError}
          summary={t("{name} ({role}) will be removed.", { name: pendingDelete.username, role: pendingDelete.role })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!deleteBusy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}

function UserStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ReactNode;
  tone: "accent" | "success" | "warning";
}) {
  return (
    <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs   text-muted">{label}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground tabular-nums">
            {value}
          </span>
        </div>
      </div>
      {sub ? <span className="text-xs leading-4 text-muted">{sub}</span> : null}
    </Card>
  );
}
