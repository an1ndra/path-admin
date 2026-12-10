import { useRef, useState } from "react";
import { translate, useI18n } from "../i18n";
import { api, download, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonFacts, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import {
  Fields,
  focusFirstError,
  useForm,
  type Errors,
  type FieldSpec,
} from "../components/form";
import { Dialog, DialogSection } from "../components/Dialog";
import { when } from "../format";
import { Activity, Check, CircleAlert, Copy, Download, Eye, FileText, Play, Send } from "lucide-react";
import type { GatewaySettings, SystemPromptSettings } from "../types";

interface MailSettings {
  configured: boolean;
  source: "console" | "environment" | "none";
  host?: string | null;
  port?: number | null;
  username?: string | null;
  from?: string | null;
  to?: string | null;
  has_password: boolean;
  updated_at?: string | null;
}

/** Payload fields. Names and types are the API contract; only the copy changes. */
const MAIL_SPEC: FieldSpec[] = [
  { name: "host", label: "SMTP host", wide: true },
  { name: "port", label: "Port", type: "number" },
  { name: "username", label: "Username" },
  { name: "password", label: "Password", type: "password" },
  { name: "from", label: "From address", type: "email" },
  { name: "to", label: "Recipients" },
];

interface BackupDbView {
  configured: boolean;
  enabled: boolean;
  host?: string | null;
  port?: number | null;
  database?: string | null;
  username?: string | null;
  has_password: boolean;
}

interface S3BackupView {
  configured: boolean;
  enabled: boolean;
  endpoint?: string | null;
  region?: string | null;
  bucket?: string | null;
  prefix?: string | null;
  has_access_key: boolean;
  has_secret_key: boolean;
  schedule_cron?: string | null;
  retention_days?: number | null;
}

interface BackupRunView {
  id: number;
  started_at: string;
  status: string;
  object_key?: string | null;
  bucket?: string | null;
  size_bytes?: number | null;
  table_count?: number | null;
  row_count?: number | null;
  error?: string | null;
}

const BACKUP_DB_FIELDS = ["host", "port", "database", "username", "password"];
const S3_FIELDS = ["endpoint", "region", "bucket", "prefix", "access_key", "secret_key", "schedule_cron", "retention_days"];

/** Backup-database fields, with any stored value named in its hint (password stays write-only). */
function backupDbFields(current: BackupDbView | null | undefined): FieldSpec[] {
  return [
    {
      name: "host", label: "Host", wide: true, required: !current?.host,
      placeholder: "db.internal",
      hint: current?.host ? `stored: ${current.host}` : "not set yet",
    },
    {
      name: "port", label: "Port", type: "number", inputMode: "numeric",
      placeholder: "5432",
      hint: current?.port ? `stored: ${current.port}` : "blank uses 5432",
    },
    {
      name: "database", label: "Database", required: !current?.database,
      placeholder: "path_backup",
      hint: current?.database ? `stored: ${current.database}` : "database on that server to hold snapshots",
    },
    {
      name: "username", label: "Username",
      placeholder: "backup",
      hint: current?.username ? `stored: ${current.username}` : "optional",
    },
    {
      name: "password", label: "Password", type: "password", autoComplete: "new-password",
      placeholder: current?.has_password ? "stored — leave blank to keep" : "not set",
      hint: "blank keeps it; - clears it",
    },
    {
      name: "enabled", label: "Use backup database for snapshots", type: "checkbox",
      hint: "Off keeps snapshots in this database instead.",
    },
  ];
}

function s3Fields(current: S3BackupView | null | undefined): FieldSpec[] {
  return [
    {
      name: "endpoint", label: "Endpoint", wide: true, required: !current?.endpoint,
      placeholder: "https://<account>.r2.cloudflarestorage.com",
      hint: current?.endpoint ? `stored: ${current.endpoint}` : "S3-compatible endpoint (R2, AWS, MinIO…)",
    },
    {
      name: "region", label: "Region",
      placeholder: "auto",
      hint: current?.region ? `stored: ${current.region}` : "blank uses auto (R2 default)",
    },
    {
      name: "bucket", label: "Bucket", required: !current?.bucket,
      placeholder: "path-backups",
      hint: current?.bucket ? `stored: ${current.bucket}` : "bucket backups are written to",
    },
    {
      name: "prefix", label: "Prefix",
      placeholder: "path-backups",
      hint: current?.prefix ? `stored: ${current.prefix}` : "folder inside the bucket",
    },
    {
      name: "access_key", label: "Access key", type: "password", autoComplete: "off",
      placeholder: current?.has_access_key ? "stored — leave blank to keep" : "not set",
      hint: "blank keeps it; - clears it",
    },
    {
      name: "secret_key", label: "Secret key", type: "password", autoComplete: "new-password",
      placeholder: current?.has_secret_key ? "stored — leave blank to keep" : "not set",
      hint: "blank keeps it; - clears it",
    },
    {
      name: "schedule_cron", label: "Schedule (cron)",
      placeholder: "0 0 3 * * *",
      hint: current?.schedule_cron
        ? `stored: ${current.schedule_cron}`
        : "second minute hour day month weekday — blank means manual runs only",
    },
    {
      name: "retention_days", label: "Retention (days)", type: "number", inputMode: "numeric",
      placeholder: "30",
      hint: current?.retention_days ? `stored: ${current.retention_days}` : "blank keeps every backup",
    },
    {
      name: "enabled", label: "Scheduled backups on", type: "checkbox",
      hint: "Off stops the schedule; manual runs still work.",
    },
  ];
}

/** What the form shows: same field names, with the stored value in each hint. */
function mailSections(current: MailSettings | null | undefined): {
  server: FieldSpec[];
  delivery: FieldSpec[];
} {
  const server: FieldSpec[] = [
    {
      name: "host",
      label: "SMTP host",
      wide: true,
      required: !current?.host,
      placeholder: "smtp.postmarkapp.com",
      hint: current?.host ? translate("stored: {value}", { value: current.host }) : translate("not set yet"),
    },
    {
      name: "port",
      label: "Port",
      type: "number",
      inputMode: "numeric",
      placeholder: "587",
      hint: current?.port ? translate("stored: {value}", { value: current.port }) : "blank uses 587",
    },
    {
      name: "username",
      label: "Username",
      placeholder: "API token or mailbox user",
      hint: current?.username ? translate("stored: {value}", { value: current.username }) : "optional",
    },
    {
      name: "password",
      label: "Password",
      type: "password",
      autoComplete: "new-password",
      placeholder: current?.has_password ? "stored — leave blank to keep" : "not set",
      hint: "blank keeps it; - clears it",
    },
  ];
  const delivery: FieldSpec[] = [
    {
      name: "from",
      label: "From address",
      type: "email",
      placeholder: "path@example.com",
      hint: current?.from ? translate("stored: {value}", { value: current.from }) : "sender shown in the inbox",
    },
    {
      name: "to",
      label: "Recipients",
      inputMode: "email",
      required: !current?.to,
      placeholder: "ops@example.com",
      hint: "comma separated addresses",
    },
  ];
  return { server, delivery };
}

function formatBytes(bytes?: number | null): string {
  if (bytes == null) return "—";
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB (${bytes.toLocaleString()} B)`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(2)} KB (${bytes.toLocaleString()} B)`;
  return `${bytes.toLocaleString()} B`;
}

/** Gateway switches and delivery. Account and token live on Settings. */
export function ConfigurationPage() {
  const { t } = useI18n();
  const settings = useAsync(() => api<GatewaySettings>("/admin/settings"), [], "admin:settings");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const mail = useAsync(() => api<MailSettings>("/admin/mail-settings"), [], "admin:mail-settings");
  const prompt = useAsync(
    () => api<SystemPromptSettings>("/admin/system-prompt"), [], "admin:system-prompt",
  );
  const backupDb = useAsync(() => api<BackupDbView>("/admin/backup-db"), [], "admin:backup-db");
  const backupS3 = useAsync(() => api<S3BackupView>("/admin/backup/settings"), [], "admin:backup-s3");
  const backupRuns = useAsync(() => api<BackupRunView[]>("/admin/backup/runs?limit=20"), [], "admin:backup-runs");
  const form = useForm({});
  const promptForm = useForm({});
  const backupForm = useForm({});
  const s3Form = useForm({});
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digest, setDigest] = useState<{ subject?: string; text?: string; reason?: string } | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [backupDbOpen, setBackupDbOpen] = useState(false);
  const [s3Open, setS3Open] = useState(false);
  const [s3Busy, setS3Busy] = useState(false);
  const [inspectRun, setInspectRun] = useState<BackupRunView | null>(null);
  const [backupTestMsg, setBackupTestMsg] = useState<string | null>(null);
  const [s3TestMsg, setS3TestMsg] = useState<string | null>(null);
  const promptFile = useRef<HTMLInputElement>(null);

  const currentMail = mail.data;
  const gw = settings.data;

  async function saveMail(): Promise<boolean> {
    const { server, delivery } = mailSections(currentMail);
    const valid = form.validate([...server, ...delivery], (values): Errors => {
      const errors: Errors = {};
      if (!(values.host?.trim() || currentMail?.host)) {
        errors.host = "A host is required.";
      }
      if (!(values.to?.trim() || currentMail?.to)) {
        errors.to = "At least one recipient is required.";
      }
      const port = (values.port ?? "").trim();
      if (port !== "") {
        const n = Number(port);
        if (!Number.isFinite(n) || n < 1 || n > 65535) errors.port = "Use a port from 1 to 65535.";
      }
      return errors;
    });
    if (!valid) {
      focusFirstError();
      return false;
    }

    form.setBusy(true);
    form.setError(null);
    setNote(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const field of MAIL_SPEC) {
        const raw = form.values[field.name];
        if (raw === undefined || raw === "") continue;
        payload[field.name] = field.type === "number" ? Number(raw) : raw;
      }
      payload.enabled = true;
      const saved = await send<MailSettings>("PUT", "/admin/mail-settings", payload);
      form.reset({});
      setNote(
        saved.configured
          ? t("Saved. Alert email goes to {to} via {host}:{port}.", { to: saved.to ?? "", host: saved.host ?? "", port: saved.port ?? 587 })
          : "Saved, but email alerting is off.",
      );
      await mail.reload();
      setMailOpen(false);
      return true;
    } catch (e) {
      form.setError(e);
      return false;
    } finally {
      form.setBusy(false);
    }
  }

  async function disableMail() {
    try {
      await send("PUT", "/admin/mail-settings", { enabled: false });
      setNote("Email alerting disabled. The configuration is kept.");
      await mail.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function enableMail() {
    try {
      await send("PUT", "/admin/mail-settings", { enabled: true });
      setNote("Email alerting enabled.");
      await mail.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  function toggleMail() {
    if (!currentMail) return;
    if (currentMail.configured) void disableMail();
    else if (currentMail.source === "console") void enableMail();
    else {
      form.reset({});
      setMailOpen(true);
    }
  }

  async function toggleBackupDb() {
    const cur = backupDb.data;
    if (!cur) return;
    if (!cur.configured) {
      backupForm.reset({});
      setBackupTestMsg(null);
      setBackupDbOpen(true);
      return;
    }
    setNote(null);
    try {
      const saved = await send<BackupDbView>("PUT", "/admin/backup-db", { enabled: !cur.enabled });
      setNote(saved.enabled ? "Backup database on." : "Backup database off. Snapshots stay in this database.");
      await backupDb.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function toggleS3() {
    const cur = backupS3.data;
    if (!cur) return;
    if (!cur.configured) {
      s3Form.reset({});
      setS3TestMsg(null);
      setS3Open(true);
      return;
    }
    setNote(null);
    try {
      const saved = await send<S3BackupView>("PUT", "/admin/backup/settings", { enabled: !cur.enabled });
      setNote(saved.enabled ? "Scheduled backups on." : "Scheduled backups off.");
      await backupS3.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  function draftPayload(
    f: ReturnType<typeof useForm>, names: string[], numeric: string[],
  ): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const name of names) {
      const raw = f.values[name];
      if (raw === undefined || raw === "") continue;
      payload[name] = numeric.includes(name) ? Number(raw) : raw;
    }
    if (f.values.enabled === "true") payload.enabled = true;
    else if (f.values.enabled === "false") payload.enabled = false;
    return payload;
  }

  async function saveBackupDb(): Promise<boolean> {
    backupForm.setBusy(true);
    backupForm.setError(null);
    setNote(null);
    try {
      const saved = await send<BackupDbView>("PUT", "/admin/backup-db",
        draftPayload(backupForm, BACKUP_DB_FIELDS, ["port"]));
      backupForm.reset({});
      setNote(saved.configured && saved.enabled
        ? `Saved. Deleted-record snapshots go to ${saved.host}:${saved.port ?? 5432}/${saved.database}.`
        : "Saved. Snapshots stay in this database.");
      await backupDb.reload();
      setBackupDbOpen(false);
      return true;
    } catch (e) {
      backupForm.setError(e);
      return false;
    } finally {
      backupForm.setBusy(false);
    }
  }

  async function testBackupDb() {
    setBackupTestMsg(null);
    try {
      const r = await send<{ latency_ms: number; message: string }>("POST", "/admin/backup-db/test",
        draftPayload(backupForm, BACKUP_DB_FIELDS, ["port"]));
      setBackupTestMsg(`Connected in ${r.latency_ms}ms. ${r.message}`);
    } catch (e) {
      setBackupTestMsg(e instanceof Error ? e.message : "Failed");
    }
  }

  async function saveS3(): Promise<boolean> {
    s3Form.setBusy(true);
    s3Form.setError(null);
    setNote(null);
    try {
      const saved = await send<S3BackupView>("PUT", "/admin/backup/settings",
        draftPayload(s3Form, S3_FIELDS, ["retention_days"]));
      s3Form.reset({});
      setNote(saved.configured
        ? `Saved. Backups go to the “${saved.bucket}” bucket.`
        : "Saved. No bucket configured yet.");
      await backupS3.reload();
      setS3Open(false);
      return true;
    } catch (e) {
      s3Form.setError(e);
      return false;
    } finally {
      s3Form.setBusy(false);
    }
  }

  async function testS3() {
    setS3TestMsg(null);
    try {
      const r = await send<{ latency_ms: number; message: string }>("POST", "/admin/backup/settings/test",
        draftPayload(s3Form, S3_FIELDS, ["retention_days"]));
      setS3TestMsg(`Connected in ${r.latency_ms}ms. ${r.message}`);
    } catch (e) {
      setS3TestMsg(e instanceof Error ? e.message : "Failed");
    }
  }

  async function runS3Now() {
    setS3Busy(true);
    setNote(null);
    try {
      const run = await send<BackupRunView>("POST", "/admin/backup/run");
      setNote(`Backup complete: ${run.object_key} (${run.size_bytes} bytes, ${run.row_count} rows).`);
      await backupRuns.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    } finally {
      setS3Busy(false);
    }
  }

  async function downloadRun(run: BackupRunView) {
    try {
      await download(`/admin/backup/runs/${run.id}/download`,
        run.object_key?.split("/").pop() ?? "path-backup.zip");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function testAlert() {
    setBusy(true);
    setNote("Sending…");
    try {
      const result = await send<{ email: boolean; webhook: boolean }>("POST", "/admin/alerts/test");
      setNote(
        result.email
          ? "Test email sent — check the mailbox."
          : "No email channel is configured yet, so nothing was sent.",
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function testDigest() {
    setDigestBusy(true);
    setNote(null);
    setDigest(null);
    try {
      const result = await send<{ sent: boolean; subject?: string; text?: string; reason?: string }>(
        "POST",
        "/admin/digest/test",
      );
      setDigest(result);
      setNote(
        result.sent
          ? "Digest sent — the rendered text is below."
          : result.reason === "no_traffic"
            ? "Yesterday had no traffic, so no digest was sent."
            : t("Digest not sent ({reason}).", { reason: result.reason ?? "unknown" }),
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    } finally {
      setDigestBusy(false);
    }
  }

  function openPrompt() {
    promptForm.reset({
      text: currentPrompt?.text ?? "",
      hi: currentPrompt?.translations?.hi ?? "",
      zh: currentPrompt?.translations?.zh ?? "",
      ko: currentPrompt?.translations?.ko ?? "",
      ja: currentPrompt?.translations?.ja ?? "",
      enabled: currentPrompt?.enabled === false ? "false" : "true",
    });
    setPromptOpen(true);
  }

  async function savePrompt(): Promise<void> {
    const text = promptForm.values.text ?? "";
    const hi = promptForm.values.hi ?? "";
    const bn = promptForm.values.bn ?? "";
    const zh = promptForm.values.zh ?? "";
    const ko = promptForm.values.ko ?? "";
    const ja = promptForm.values.ja ?? "";
    const enabled = promptForm.values.enabled !== "false";
    const valid = promptForm.validate([], (): Errors => {
      const errors: Errors = {};
      if (text.length > promptMax) {
        errors.text = translate("Use at most {max} characters.", { max: promptMax });
      } else if (enabled && !text.trim()) {
        errors.text = "Write a prompt, or switch the default off.";
      }
      if (hi.length > promptMax) {
        errors.hi = translate("Use at most {max} characters.", { max: promptMax });
      }
      if (bn.length > promptMax) {
        errors.bn = translate("Use at most {max} characters.", { max: promptMax });
      }
      if (zh.length > promptMax) {
        errors.zh = translate("Use at most {max} characters.", { max: promptMax });
      }
      if (ko.length > promptMax) {
        errors.ko = translate("Use at most {max} characters.", { max: promptMax });
      }
      if (ja.length > promptMax) {
        errors.ja = translate("Use at most {max} characters.", { max: promptMax });
      }
      return errors;
    });
    if (!valid) {
      focusFirstError();
      return;
    }

    promptForm.setBusy(true);
    promptForm.setError(null);
    setNote(null);
    try {
      const saved = await send<SystemPromptSettings>("PUT", "/admin/system-prompt",
        { enabled, text, translations: { hi, bn, zh, ko, ja } });
      setNote(
        saved.enabled
          ? t("Saved. Path now prepends {count} characters to every chat request.", { count: text.length })
          : "Saved, but the default prompt is off. The text is kept.",
      );
      await prompt.reload();
      setPromptOpen(false);
    } catch (e) {
      promptForm.setError(e);
    } finally {
      promptForm.setBusy(false);
    }
  }

  async function disablePrompt() {
    promptForm.setBusy(true);
    setNote(null);
    try {
      await send("PUT", "/admin/system-prompt", { enabled: false });
      setNote("Default system prompt disabled. The text is kept.");
      await prompt.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    } finally {
      promptForm.setBusy(false);
    }
  }

  async function enablePrompt() {
    if (!currentPrompt?.text.trim()) return;
    promptForm.setBusy(true);
    setNote(null);
    try {
      await send("PUT", "/admin/system-prompt", {
        enabled: true,
        text: currentPrompt.text,
        translations: currentPrompt.translations ?? {},
      });
      setNote("Default system prompt on. Path now prepends it to every chat request.");
      await prompt.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    } finally {
      promptForm.setBusy(false);
    }
  }

  function togglePrompt() {
    if (!currentPrompt) return;
    if (currentPrompt.enabled) void disablePrompt();
    else void enablePrompt();
  }

  async function copyPrompt() {
    if (!currentPrompt?.text) return;
    try {
      await navigator.clipboard.writeText(currentPrompt.text);
      setPromptCopied(true);
      window.setTimeout(() => setPromptCopied(false), 2000);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function loadPromptFile(file: File | undefined) {
    if (!file) return;
    promptForm.setError(null);
    if (file.size > 2_000_000) {
      promptForm.setErrors({ text: "That file is larger than 2 MB." });
      focusFirstError();
      return;
    }
    const text = await file.text();
    if (text.length > promptMax) {
      promptForm.setErrors({
        text: t("That file has {count} characters; the limit is {max}.", { count: text.length.toLocaleString(), max: promptMax.toLocaleString() }),
      });
      focusFirstError();
      return;
    }
    promptForm.setErrors({});
    promptForm.set("text", text);
  }

  function downloadPrompt() {
    if (!promptDraft) return;
    const url = URL.createObjectURL(new Blob([promptDraft], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "path-system-prompt.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  const currentPrompt = prompt.data;
  const promptMax = currentPrompt?.max_chars ?? 100000;
  const promptDraft = promptForm.values.text ?? "";
  const promptEnabled = promptForm.values.enabled !== "false";
  const promptRatio = promptMax > 0 ? promptDraft.length / promptMax : 0;
  const promptCountTone = promptRatio >= 1 ? "over" : promptRatio >= 0.9 ? "warn" : "";
  const promptTokens = Math.ceil(promptDraft.length / 4);
  const translationFields: FieldSpec[] = [
    {
      name: "hi",
      label: "Hindi (hi)",
      type: "textarea",
      wide: true,
      rows: 8,
      mono: true,
      placeholder: "Accept-Language: hi requests receive this text; blank falls back to the default.",
      hint: "Selected by Accept-Language; blank means use the default prompt",
    },
    {
      name: "zh",
      label: "Chinese (zh)",
      type: "textarea",
      wide: true,
      rows: 8,
      mono: true,
      placeholder: "Accept-Language: zh requests receive this text; blank falls back to the default.",
      hint: "Selected by Accept-Language; blank means use the default prompt",
    },
    {
      name: "ko",
      label: "Korean (ko)",
      type: "textarea",
      wide: true,
      rows: 8,
      mono: true,
      placeholder: "Accept-Language: ko requests receive this text; blank falls back to the default.",
      hint: "Selected by Accept-Language; blank means use the default prompt",
    },
    {
      name: "ja",
      label: "Japanese (ja)",
      type: "textarea",
      wide: true,
      rows: 8,
      mono: true,
      placeholder: "Accept-Language: ja requests receive this text; blank falls back to the default.",
      hint: "Selected by Accept-Language; blank means use the default prompt",
    },
  ];

  const promptFields: FieldSpec[] = [
    {
      name: "text",
      label: "Default system prompt",
      type: "textarea",
      wide: true,
      rows: 18,
      mono: true,
      placeholder: "Paste a prompt, or use Load from file… below.",
      hint: "Plain text or Markdown. Prepended before the caller's messages.",
    },
    {
      name: "enabled",
      label: "Apply to every chat request",
      type: "checkbox",
      hint: "Off keeps the text without sending it.",
    },
  ];
  const promptSummary = (
    <>
      <span className={`dlg-flag${promptEnabled ? "" : " quiet"}`}>
        {promptEnabled ? "on" : "off"}
      </span>
      {t("{count}/{max} characters", { count: promptDraft.length, max: promptMax })}
    </>
  );
  const promptUpdatedLabel = currentPrompt?.updated_at
    ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(
        new Date(currentPrompt.updated_at),
      )
    : null;

  const { server: mailServer, delivery: mailDelivery } = mailSections(currentMail);

  const effHost = form.values.host?.trim() || currentMail?.host || "";
  const effPort = form.values.port?.trim() || String(currentMail?.port ?? 587);
  const effTo = form.values.to?.trim() || currentMail?.to || "";
  // A field counts as new only when it differs from what is actually stored;
  // the password is write-only, so any value typed there replaces the secret.
  const differs = (name: string, stored: string | number | null | undefined) => {
    const value = (form.values[name] ?? "").trim();
    return value !== "" && value !== String(stored ?? "");
  };
  const changed =
    differs("host", currentMail?.host) ||
    differs("port", currentMail?.port) ||
    differs("username", currentMail?.username) ||
    differs("from", currentMail?.from) ||
    differs("to", currentMail?.to) ||
    (form.values.password ?? "").trim() !== "";
  const mailRecipients = (currentMail?.to ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  const mailRecipientsLabel = mailRecipients.length === 0
    ? "—"
    : mailRecipients.length === 1
      ? mailRecipients[0]
      : `${mailRecipients[0]}, +${mailRecipients.length - 1}`;
  const mailSummary = (
    <>
      <span className={`dlg-flag${changed ? "" : " quiet"}`}>{changed ? "new" : "current"}</span>
      {`${effHost || "smtp host"}:${effPort} → ${effTo || "no recipients"}`}
    </>
  );

  return (
    <>
      <div className="config-stack">
      {!canWrite ? (
        <p className="note" role="note">
          This token is read-only. Changing mail settings, sending a test alert or rendering a
          digest are disabled.
        </p>
      ) : null}
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Configuration")}</h1>
          <p className="page-sub">
            {t(
              "The default system prompt and alert delivery you can change here, plus backups, and the gateway switches set by environment and shown read-only.",
            )}
          </p>
        </div>
      </header>
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title={t("Default system prompt")}
        actions={
          <>
            {prompt.loading && prompt.data ? <Updating label={t("Refreshing…")} /> : null}
            {currentPrompt ? (
              <>
                <Badge tone={currentPrompt.enabled ? "good" : "neutral"} dot>
                  {currentPrompt.enabled ? t("Active") : t("Inactive")}
                </Badge>
                <button
                  type="button"
                  role="switch"
                  aria-checked={currentPrompt.enabled}
                  aria-label={t("Apply default system prompt")}
                  className="switch"
                  onClick={togglePrompt}
                  disabled={
                    promptForm.busy || !canWrite || (!currentPrompt.enabled && !currentPrompt.text.trim())
                  }
                  title={readOnlyHint}
                />
                <button
                  type="button"
                  className="ghost small"
                  onClick={openPrompt}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {t("Edit")}
                </button>
              </>
            ) : null}
          </>
        }
      >
        {prompt.loading && !prompt.data ? (
          <SkeletonFacts rows={3} />
        ) : prompt.error ? (
          <ErrorNote error={prompt.error} />
        ) : (
          <>
            <div className="config-body">
              <p className="config-lede">
                {t("Prepended to every incoming chat request before caller messages; caller system prompts are preserved.")}
              </p>
              <dl className="fact-rows">
                <div>
                  <dt>{t("Injection")}</dt>
                  <dd>{t("Prepend (non-destructive)")}</dd>
                </div>
                <div>
                  <dt>{t("Length")}</dt>
                  <dd>
                    {currentPrompt?.text
                      ? t("{count} chars · ~{tokens} tokens", {
                          count: currentPrompt.text.length.toLocaleString(),
                          tokens: Math.ceil(currentPrompt.text.length / 4).toLocaleString(),
                        })
                      : "—"}
                  </dd>
                </div>
                {promptUpdatedLabel ? (
                  <div>
                    <dt>{t("Last updated")}</dt>
                    <dd>{promptUpdatedLabel}</dd>
                  </div>
                ) : null}
              </dl>
              {promptExpanded && currentPrompt?.text ? (
                <pre className="digest fact-preview">{currentPrompt.text}</pre>
              ) : null}
            </div>
            <div className="config-card-foot">
              <button
                type="button"
                className="config-foot-btn"
                onClick={() => setPromptExpanded((v) => !v)}
                disabled={!currentPrompt?.text}
              >
                <FileText size={14} aria-hidden="true" />
                {promptExpanded ? t("Show less") : t("Preview full prompt")}
              </button>
              <button
                type="button"
                className="config-foot-btn quiet"
                onClick={() => void copyPrompt()}
                disabled={!currentPrompt?.text}
              >
                {promptCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {promptCopied ? t("Copied") : t("Copy")}
              </button>
            </div>
          </>
        )}
      </Panel>

      <Panel
        title={t("Alert email")}
        actions={
          <>
            {mail.loading && mail.data ? <Updating label={t("Refreshing…")} /> : null}
            {currentMail ? (
              <>
                <Badge tone={currentMail.configured ? "good" : "neutral"} dot>
                  {currentMail.configured ? t("Active") : t("Inactive")}
                </Badge>
                <button
                  type="button"
                  role="switch"
                  aria-checked={currentMail.configured}
                  aria-label={t("Alert email")}
                  className="switch"
                  onClick={toggleMail}
                  disabled={!canWrite}
                  title={readOnlyHint}
                />
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => {
                    form.reset({});
                    setMailOpen(true);
                  }}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {currentMail.configured ? t("Edit") : t("Configure")}
                </button>
              </>
            ) : null}
          </>
        }
      >
        {mail.loading && !mail.data ? (
          <SkeletonFacts rows={4} />
        ) : mail.error ? (
          <ErrorNote error={mail.error} />
        ) : (
          <>
            <div className="config-body">
              <p className="config-lede">
                {t(
                  "Dispatches real-time alerts for budget thresholds, provider circuit trips, and elevated error rates.",
                )}
              </p>
              <dl className="fact-rows">
                <div>
                  <dt>{t("SMTP host")}</dt>
                  <dd>{currentMail?.configured ? `${currentMail.host}:${currentMail.port ?? 587}` : "—"}</dd>
                </div>
                <div>
                  <dt>{t("Recipients")}</dt>
                  <dd>{mailRecipientsLabel}</dd>
                </div>
                <div>
                  <dt>{t("Credentials")}</dt>
                  <dd className={currentMail?.has_password ? "fact-good" : undefined}>
                    {currentMail?.has_password ? t("Encrypted (stored)") : t("Not set")}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="config-card-foot">
              <span className="config-foot-source">
                {t("source: {source}", { source: currentMail?.source ?? "none" })}
              </span>
              <button
                type="button"
                className="ghost small"
                disabled={busy || !canWrite}
                title={readOnlyHint}
                onClick={testAlert}
              >
                <Send size={13} aria-hidden="true" />
                {t("Send test alert")}
              </button>
            </div>
          </>
        )}
      </Panel>

      <Panel
        title={t("Daily digest")}
        actions={
          <>
            <Badge tone="info">{t("Scheduled")}</Badge>
            <span className="hint">{t("08:00 UTC")}</span>
            {digestBusy ? <Updating label={t("Working…")} /> : null}
          </>
        }
      >
        <div className="config-body">
          <p className="config-lede">
            {t(
              "Sends one daily summary covering yesterday's requests, spend, tokens, failures, and slowest model.",
            )}
          </p>
          <dl className="fact-rows">
            <div>
              <dt>{t("Schedule")}</dt>
              <dd>{t("08:00 UTC daily")}</dd>
            </div>
            <div>
              <dt>{t("Env override")}</dt>
              <dd>GATEWAY_DIGEST_CRON</dd>
            </div>
            <div>
              <dt>{t("Mailbox")}</dt>
              <dd>{t("Reuses Alert SMTP")}</dd>
            </div>
          </dl>
          {digest?.text ? (
            <pre className="digest">{digest.subject ? `${digest.subject}\n\n` : ""}{digest.text}</pre>
          ) : null}
        </div>
        <div className="config-card-foot">
          <span className="config-foot-source" style={{ fontFamily: "inherit" }}>
            {t("Skips empty days")}
          </span>
          <button
            type="button"
            className="ghost small"
            disabled={digestBusy || !canWrite}
            title={readOnlyHint}
            onClick={testDigest}
          >
            <Eye size={13} aria-hidden="true" />
            {digestBusy ? "Working…" : t("Render yesterday's digest")}
          </button>
        </div>
      </Panel>

      <Panel
        className="backup-span3"
        title={t("Backup database")}
        actions={
          <>
            {backupDb.loading && backupDb.data ? <Updating label={t("Refreshing…")} /> : null}
            {backupDb.data ? (
              <>
                <Badge tone={backupDb.data.configured && backupDb.data.enabled ? "good" : "neutral"} dot>
                  {backupDb.data.configured && backupDb.data.enabled ? t("Active") : t("Inactive")}
                </Badge>
                <button
                  type="button"
                  role="switch"
                  aria-checked={backupDb.data.configured && backupDb.data.enabled}
                  aria-label={t("Backup database")}
                  className="switch"
                  onClick={() => void toggleBackupDb()}
                  disabled={!canWrite}
                  title={readOnlyHint}
                />
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => {
                    setBackupTestMsg(null);
                    backupForm.reset({});
                    setBackupDbOpen(true);
                  }}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {backupDb.data.configured ? t("Edit") : t("Configure")}
                </button>
              </>
            ) : null}
          </>
        }
      >
        {backupDb.loading && !backupDb.data ? (
          <SkeletonFacts rows={3} />
        ) : backupDb.error ? (
          <ErrorNote error={backupDb.error} />
        ) : (
          <>
            <div className="config-body">
              <p className="config-lede">
                {t(
                  "Snapshots deleted and revoked records prior to removal so items can be restored from Trash on an isolated database.",
                )}
              </p>
              <dl className="fact-rows">
                <div>
                  <dt>{t("Mode")}</dt>
                  <dd>{t("Recycle-bin snapshots")}</dd>
                </div>
                <div>
                  <dt>{t("Endpoint")}</dt>
                  <dd>
                    {backupDb.data?.configured
                      ? `${backupDb.data.host}:${backupDb.data.port ?? 5432}/${backupDb.data.database}`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("Credentials")}</dt>
                  <dd className={backupDb.data?.has_password ? "fact-good" : undefined}>
                    {backupDb.data?.has_password ? t("Encrypted at rest") : t("Not set")}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="config-card-foot">
              <span className="muted" style={{ fontSize: 12.5 }}>{t("PostgreSQL target")}</span>
              <button
                type="button"
                className="ghost small"
                disabled={!canWrite}
                title={readOnlyHint}
                onClick={() => {
                  setNote(null);
                  void send<{ latency_ms: number }>("POST", "/admin/backup-db/test", {})
                    .then((r) => setNote(`Backup database test: connected in ${r.latency_ms}ms.`))
                    .catch((e) => setNote(e instanceof Error ? e.message : "Failed"));
                }}
              >
                <Activity size={13} aria-hidden="true" />
                {t("Test connection")}
              </button>
            </div>
          </>
        )}
      </Panel>

      <Panel
        className="backup-span3"
        title={t("Off-site backup")}
        actions={
          <>
            {backupS3.loading && backupS3.data ? <Updating label={t("Refreshing…")} /> : null}
            {backupS3.data ? (
              <>
                <Badge tone={backupS3.data.configured && backupS3.data.enabled ? "good" : "neutral"} dot>
                  {backupS3.data.configured && backupS3.data.enabled ? t("Active") : t("Inactive")}
                </Badge>
                <button
                  type="button"
                  role="switch"
                  aria-checked={backupS3.data.configured && backupS3.data.enabled}
                  aria-label={t("Off-site backup")}
                  className="switch"
                  onClick={() => void toggleS3()}
                  disabled={!canWrite}
                  title={readOnlyHint}
                />
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => {
                    setS3TestMsg(null);
                    s3Form.reset({});
                    setS3Open(true);
                  }}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {backupS3.data.configured ? t("Edit") : t("Configure")}
                </button>
              </>
            ) : null}
          </>
        }
      >
        {backupS3.loading && !backupS3.data ? (
          <SkeletonFacts rows={3} />
        ) : backupS3.error ? (
          <ErrorNote error={backupS3.error} />
        ) : (
          <>
            <div className="config-body">
              <p className="config-lede">
                {t(
                  "Uploads scheduled full SQL archives to S3-compatible storage such as Cloudflare R2; downloads unzip to standard dumps compatible with psql.",
                )}
              </p>
              <dl className="fact-rows">
                <div>
                  <dt>{t("Bucket")}</dt>
                  <dd>
                    {backupS3.data?.configured
                      ? `${backupS3.data.bucket}${(backupS3.data.endpoint ?? "").includes("r2.cloudflarestorage.com") ? " (R2)" : ""}`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("Schedule")}</dt>
                  <dd>
                    {backupS3.data?.configured
                      ? [
                          backupS3.data.schedule_cron
                            ? t("cron {cron}", { cron: backupS3.data.schedule_cron })
                            : t("Manual only"),
                          backupS3.data.retention_days
                            ? t("{days}d retention", { days: backupS3.data.retention_days })
                            : null,
                        ].filter(Boolean).join(" · ")
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{t("Exclusions")}</dt>
                  <dd>{t("Prompt logs & cache")}</dd>
                </div>
              </dl>
            </div>
            <div className="config-card-foot">
              <span className="muted" style={{ fontSize: 12.5 }}>{t("S3-compatible storage")}</span>
              <button
                type="button"
                className="primary small"
                disabled={s3Busy || !canWrite || !backupS3.data?.configured}
                title={readOnlyHint}
                onClick={() => void runS3Now()}
              >
                <Play size={13} aria-hidden="true" />
                {s3Busy ? "Working…" : t("Run backup now")}
              </button>
            </div>
          </>
        )}
      </Panel>

      <Panel
        className="config-wide"
        title={t("Backup runs")}
        hint={backupRuns.data ? t("{count} shown", { count: backupRuns.data.length }) : undefined}
        actions={backupRuns.loading && backupRuns.data ? <Updating label={t("Refreshing…")} /> : undefined}
      >
        {backupRuns.loading && !backupRuns.data ? (
          <SkeletonFacts rows={3} />
        ) : backupRuns.error ? (
          <ErrorNote error={backupRuns.error} />
        ) : (backupRuns.data ?? []).length === 0 ? (
          <Empty
            title={t("No backup runs yet")}
          >
            {t("Run a backup from Off-site backup, or wait for the schedule.")}
          </Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("Timestamp")}</th>
                <th>{t("Target bucket")}</th>
                <th>{t("Status")}</th>
                <th>{t("Archive size")}</th>
                <th>{t("Details")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(backupRuns.data ?? []).map((run) => (
                <tr key={run.id}>
                  <td className="muted" title={run.started_at} data-label={t("Timestamp")}>{when(run.started_at)}</td>
                  <td data-label={t("Target bucket")}>{run.bucket ?? backupS3.data?.bucket ?? "—"}</td>
                  <td data-label={t("Status")}>
                    <Badge
                      tone={run.status === "success" ? "good" : run.status === "failed" ? "bad" : "info"}
                      dot
                    >
                      {run.status === "success" ? t("Success") : run.status === "failed" ? t("Failed") : t("Running")}
                    </Badge>
                  </td>
                  <td data-label={t("Archive size")}>{formatBytes(run.size_bytes)}</td>
                  <td className="muted" data-label={t("Details")}>
                    {run.status === "failed"
                      ? (run.error ?? "—")
                      : t("Full SQL dump (.zip)")}
                  </td>
                  <td className="actions">
                    {run.object_key ? (
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() => void downloadRun(run)}
                      >
                        <Download size={13} aria-hidden="true" />
                        {t("Download")}
                      </button>
                    ) : null}
                    {run.status === "failed" ? (
                      <button
                        type="button"
                        className="danger small"
                        onClick={() => setInspectRun(run)}
                      >
                        <CircleAlert size={13} aria-hidden="true" />
                        {t("Inspect error")}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel
        className="config-wide"
        title={t("Gateway")}
        hint={t("read-only — set by environment")}
        actions={settings.loading && settings.data ? <Updating label={t("Refreshing…")} /> : undefined}
      >
        {settings.loading && !settings.data ? (
          <SkeletonFacts rows={10} />
        ) : settings.error ? (
          <ErrorNote error={settings.error} />
        ) : (
          <dl className="config-facts">
            <div>
              <dt>{t("Auth mode")}</dt>
              <dd>{gw?.auth_mode ?? "—"}</dd>
            </div>
            <div>
              <dt>{t("Identity")}</dt>
              <dd>{gw?.subject ?? "bootstrap token"}</dd>
            </div>
            <div>
              <dt>{t("Scopes")}</dt>
              <dd>
                {(gw?.scopes ?? []).length > 0 ? (
                  (gw?.scopes ?? []).map((scope) => (
                    <Badge key={scope} tone={scope === "write" ? "info" : "neutral"}>
                      {scope}
                    </Badge>
                  ))
                ) : (
                  <span className="muted">—</span>
                )}
              </dd>
            </div>
            <div>
              <dt>{t("Rate-limit backend")}</dt>
              <dd>{gw?.rate_limit_backend ?? "—"}</dd>
            </div>
            <div>
              <dt>{t("Public catalogue")}</dt>
              <dd>{gw?.public_models ? t("GET /v1/models is open") : t("key required")}</dd>
            </div>
            <div>
              <dt>{t("Demo key on first boot")}</dt>
              <dd>{gw?.demo_key_bootstrap ? t("enabled") : t("disabled")}</dd>
            </div>
            <div>
              <dt>{t("Prompt logging")}</dt>
              <dd>{gw?.prompt_logging ? t("on (PII store)") : t("off")}</dd>
            </div>
            <div>
              <dt>{t("Prompt-log redaction")}</dt>
              <dd>{gw?.guardrails?.prompt_log_redaction ? "on" : "off"}</dd>
            </div>
            <div>
              <dt>{t("Redact before send")}</dt>
              <dd>{gw?.guardrails?.redact_before_send ? "on" : "off"}</dd>
            </div>
            <div>
              <dt>{t("Moderation pre-flight")}</dt>
              <dd>{gw?.guardrails?.moderation ? "on" : "off"}</dd>
            </div>
          </dl>
        )}
      </Panel>
      </div>

      {mailOpen ? (
        <Dialog
          title={currentMail?.configured ? t("Alert email") : t("Configure alert email")}
          lede="Alerts are sent through this SMTP server. Blank fields keep the stored value; the password is write-only, and a single '-' clears it."
          onClose={() => setMailOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void saveMail();
          }}
          summary={mailSummary}
          summaryDim={!effHost || !effTo}
          error={form.error}
          actions={
            <>
              <button type="button" className="dlg-secondary" onClick={() => setMailOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="dlg-primary" disabled={form.busy}>
                {form.busy ? "Saving…" : t("Save")}
              </button>
            </>
          }
        >
          <DialogSection
            label={t("SMTP server")}
            note={currentMail?.configured ? "saved values shown below" : "not configured yet"}
          >
            <div className="dlg-current">
              <strong>{t("Stored")}</strong>
              {currentMail?.configured ? (
                <>
                  <span className="mono">
                    {currentMail.host}:{currentMail.port ?? 587}
                  </span>
                  <span>→ {currentMail.to}</span>
                  <span>· password {currentMail.has_password ? "stored" : "not set"}</span>
                  {currentMail.username ? <span>· user {currentMail.username}</span> : null}
                </>
              ) : (
                <span>Nothing stored yet — fill the host and recipients to enable alerting.</span>
              )}
            </div>
            <Fields spec={mailServer} form={form} columns={3} />
          </DialogSection>
          <DialogSection label={t("Delivery")} note="where budget and circuit alerts land">
            <Fields spec={mailDelivery} form={form} />
          </DialogSection>
        </Dialog>
      ) : null}

      {promptOpen ? (
        <Dialog
          title={t("Default system prompt")}
          lede="Path prepends this text as a system message ahead of every chat request. Caller system messages stay in place after it."
          wide
          onClose={() => setPromptOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void savePrompt();
          }}
          summary={promptSummary}
          summaryDim={promptEnabled && !promptDraft.trim()}
          error={promptForm.error}
          actions={
            <>
              <button
                type="button"
                className="dlg-secondary"
                onClick={() => setPromptOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="dlg-primary" disabled={promptForm.busy}>
                {promptForm.busy ? "Saving…" : t("Save")}
              </button>
            </>
          }
        >
          <DialogSection
            label={t("Prompt")}
            note={currentPrompt?.enabled ? "currently applied" : "currently off"}
          >
            <div className="prompt-tools">
              <button
                type="button"
                className="ghost small"
                onClick={() => promptFile.current?.click()}
              >
                Load from file…
              </button>
              <button
                type="button"
                className="ghost small"
                onClick={downloadPrompt}
                disabled={!promptDraft}
              >
                Download
              </button>
              <span className={`prompt-count ${promptCountTone}`}>
                {t("{count}/{max} chars · ~{tokens} tokens", {
                  count: promptDraft.length.toLocaleString(),
                  max: promptMax.toLocaleString(),
                  tokens: promptTokens.toLocaleString(),
                })}
              </span>
              <input
                ref={promptFile}
                type="file"
                hidden
                accept=".txt,.md,.markdown,.json,text/plain,text/markdown,application/json"
                onChange={(event) => {
                  void loadPromptFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>
            <Fields spec={promptFields} form={promptForm} />
            <p className="dlg-inline-note">
              The text is sent with every chat request, so a large prompt adds those tokens
              to every call. The token count is a rough estimate (about four characters per
              token).
            </p>
          </DialogSection>
          <DialogSection
            label={t("Translations")}
            note="selected by the caller's Accept-Language"
          >
            <Fields spec={translationFields} form={promptForm} />
          </DialogSection>
        </Dialog>
      ) : null}

      {backupDbOpen ? (
        <Dialog
          title={backupDb.data?.configured ? t("Backup database") : t("Configure backup database")}
          lede="Deleted-record snapshots are stored in this database instead of the primary one, so Trash restores survive even if this database is rebuilt. Blank fields keep the stored value; the password is write-only, and a single '-' clears it."
          onClose={() => setBackupDbOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void saveBackupDb();
          }}
          summary={
            <>
              <span className={`dlg-flag${(backupForm.values.host?.trim() || backupDb.data?.host) ? "" : " quiet"}`}>
                {backupForm.values.enabled === "false" ? "off" : "on"}
              </span>
              {`${backupForm.values.host?.trim() || backupDb.data?.host || "host"}:${backupForm.values.port?.trim() || backupDb.data?.port || 5432}/${backupForm.values.database?.trim() || backupDb.data?.database || "database"}`}
            </>
          }
          summaryDim={!((backupForm.values.host?.trim() || backupDb.data?.host) && (backupForm.values.database?.trim() || backupDb.data?.database))}
          error={backupForm.error}
          actions={
            <>
              <button type="button" className="dlg-secondary" onClick={() => setBackupDbOpen(false)}>
                Cancel
              </button>
              <button type="button" className="dlg-secondary" onClick={() => void testBackupDb()}>
                {t("Test connection")}
              </button>
              <button type="submit" className="dlg-primary" disabled={backupForm.busy}>
                {backupForm.busy ? "Saving…" : t("Save")}
              </button>
            </>
          }
        >
          <DialogSection
            label={t("Connection")}
            note={backupDb.data?.configured ? "saved values shown in hints" : "not configured yet"}
          >
            <Fields spec={backupDbFields(backupDb.data)} form={backupForm} />
            {backupTestMsg ? <p className="dlg-inline-note">{backupTestMsg}</p> : null}
            <p className="dlg-inline-note">
              {t(
                "If this database is unreachable when a delete happens, the snapshot falls back to this database so the delete stays recoverable.",
              )}
            </p>
          </DialogSection>
        </Dialog>
      ) : null}

      {s3Open ? (
        <Dialog
          title={backupS3.data?.configured ? t("Off-site backup") : t("Configure off-site backup")}
          lede="Scheduled snapshots of the whole database (except prompt logs and the response cache) are uploaded to this bucket as zip archives. Credentials are encrypted at rest and never shown; blank fields keep the stored value, and a single '-' clears a key."
          onClose={() => setS3Open(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void saveS3();
          }}
          summary={
            <>
              <span className={`dlg-flag${(s3Form.values.bucket?.trim() || backupS3.data?.bucket) ? "" : " quiet"}`}>
                {s3Form.values.enabled === "false" ? "off" : "on"}
              </span>
              {`${s3Form.values.bucket?.trim() || backupS3.data?.bucket || "bucket"}${s3Form.values.schedule_cron?.trim() || backupS3.data?.schedule_cron ? ` · ${s3Form.values.schedule_cron?.trim() || backupS3.data?.schedule_cron}` : ""}`}
            </>
          }
          summaryDim={!((s3Form.values.bucket?.trim() || backupS3.data?.bucket) && (s3Form.values.endpoint?.trim() || backupS3.data?.endpoint))}
          error={s3Form.error}
          actions={
            <>
              <button type="button" className="dlg-secondary" onClick={() => setS3Open(false)}>
                Cancel
              </button>
              <button type="button" className="dlg-secondary" onClick={() => void testS3()}>
                {t("Test connection")}
              </button>
              <button type="submit" className="dlg-primary" disabled={s3Form.busy}>
                {s3Form.busy ? "Saving…" : t("Save")}
              </button>
            </>
          }
        >
          <DialogSection label={t("Bucket")} note={backupS3.data?.configured ? "saved values shown in hints" : "not configured yet"}>
            <Fields
              spec={s3Fields(backupS3.data).filter((f) => ["endpoint", "region", "bucket", "prefix"].includes(f.name))}
              form={s3Form}
            />
          </DialogSection>
          <DialogSection label={t("Credentials")} note="encrypted at rest, never shown">
            <Fields
              spec={s3Fields(backupS3.data).filter((f) => ["access_key", "secret_key"].includes(f.name))}
              form={s3Form}
            />
          </DialogSection>
          <DialogSection label={t("Schedule")} note="Spring cron: second minute hour day month weekday">
            <Fields
              spec={s3Fields(backupS3.data).filter((f) => ["schedule_cron", "retention_days", "enabled"].includes(f.name))}
              form={s3Form}
            />
            {s3TestMsg ? <p className="dlg-inline-note">{s3TestMsg}</p> : null}
          </DialogSection>
        </Dialog>
      ) : null}

      {inspectRun ? (
        <Dialog
          title={t("Backup failed")}
          lede={t("{when} · {bucket}", {
            when: when(inspectRun.started_at),
            bucket: inspectRun.bucket ?? backupS3.data?.bucket ?? "—",
          })}
          onClose={() => setInspectRun(null)}
          actions={
            <button type="button" className="dlg-secondary" onClick={() => setInspectRun(null)}>
              {t("Close")}
            </button>
          }
        >
          <pre className="digest">{inspectRun.error ?? "—"}</pre>
        </Dialog>
      ) : null}

    </>
  );
}
