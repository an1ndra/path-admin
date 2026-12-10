import { useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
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

/** Console accounts: password or GitHub, with owner/admin/viewer roles. */
export function UsersPage() {
  const { t } = useI18n();
  const users = useAsync(() => api<AdminUserRow[]>("/admin/users"), [], "admin:users");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const createForm = useForm({ role: "viewer" });
  const editForm = useForm({});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminUserRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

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
      setNote(t("Created {username}.", { username: createForm.values.username }));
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
      setNote(t("Updated {name}.", { name: editing.username }));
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
      setNote(t("Deleted {username}.", { username: user.username }));
      setPendingDelete(null);
      await users.reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  const rows = users.data ?? [];

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Users")}</h1>
          <p className="page-sub">
            {t(
              "Console accounts. Password and GitHub logins both produce a session; roles decide whether the account can change configuration.",
            )}
          </p>
        </div>
        <button type="button" className="primary" onClick={() => setCreating(true)} disabled={!canWrite}>
          {t("Create user")}
        </button>
      </header>
      {!canWrite ? <p className="note">This token is read-only. Creating and editing users is disabled.</p> : null}
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title={t("Console users")}
        hint={rows.length === 1 ? t("{count} account", { count: rows.length }) : t("{count} accounts", { count: rows.length })}
        actions={users.loading && users.data ? <Updating label={t("Refreshing users…")} /> : undefined}
      >
        {users.loading && !users.data ? (
          <SkeletonTable rows={5} columns={7} />
        ) : users.error ? (
          <ErrorNote error={users.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No users yet")}>{t("Reload after the first-run setup creates the owner.")}</Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("Username")}</th>
                <th>{t("Role")}</th>
                <th className="page-col-mid">{t("GitHub")}</th>
                <th className="page-col-mid">{t("Email")}</th>
                <th>{t("State")}</th>
                <th className="page-col-wide">{t("Last login")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((user) => (
                <tr key={user.id}>
                  <td data-label={t("Username")}>{user.username}</td>
                  <td data-label={t("Role")}><Badge tone="neutral">{user.role}</Badge></td>
                  <td className="muted page-col-mid" data-label={t("GitHub")}>{user.github_login ?? "—"}</td>
                  <td className="muted page-col-mid" data-label={t("Email")}>{user.email ?? "—"}</td>
                  <td data-label={t("State")}><Badge tone={user.enabled ? "good" : "neutral"}>{user.enabled ? "active" : t("disabled")}</Badge></td>
                  <td className="muted page-col-wide" data-label={t("Last login")}>{when(user.last_login_at)}</td>
                  <td className="actions">
                    <button type="button" className="ghost" onClick={() => openEdit(user)} disabled={!canWrite}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(user);
                      }}
                      disabled={!canWrite}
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
        <Dialog
          title={t("Create user")}
          lede={t("A password account. GitHub accounts are created automatically for allowlisted logins.")}
          onClose={() => setCreating(false)}
          onSubmit={(event) => { event.preventDefault(); void create(); }}
          summary={createForm.values.username ? `${createForm.values.username} · ${createForm.values.role}` : t("Enter a username")}
          error={createForm.error}
          actions={
            <>
              <button type="button" className="dlg-secondary" onClick={() => setCreating(false)}>{t("Cancel")}</button>
              <button type="submit" className="dlg-primary" disabled={createForm.busy}>
                {createForm.busy ? "Creating…" : t("Create user")}
              </button>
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
              <button type="button" className="dlg-secondary" onClick={() => setEditing(null)}>{t("Cancel")}</button>
              <button type="submit" className="dlg-primary" disabled={editForm.busy}>
                {editForm.busy ? "Saving…" : t("Save")}
              </button>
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
