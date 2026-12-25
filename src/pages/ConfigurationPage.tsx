import { useEffect, useRef, useState } from "react";
import { Button, Card, Chip, Switch, Table, Tabs } from "@heroui/react";
import { translate, useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { api, download, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { SkeletonFacts, Updating } from "../components/ui";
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
import { Activity, CircleAlert, Download, Eye, Play, Send } from "../components/icons";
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

type ConfigTab = "prompt" | "alerting" | "backups" | "gateway";

const CONFIG_TABS: { id: ConfigTab; label: string }[] = [
  { id: "prompt", label: "System prompt" },
  { id: "alerting", label: "Mail & digest" },
  { id: "backups", label: "Backups" },
  { id: "gateway", label: "Gateway" },
];

const PROMPT_LOCALES = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "bn", label: "বাংলা" },
  { id: "zh", label: "中文" },
  { id: "ko", label: "한국어" },
  { id: "ja", label: "日本語" },
] as const;

type PromptLang = (typeof PROMPT_LOCALES)[number]["id"];

function StatusChip({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: "good" | "neutral" | "info" | "bad" | "warn";
  dot?: boolean;
  children: React.ReactNode;
}) {
  const color =
    tone === "good"
      ? "success"
      : tone === "bad"
        ? "danger"
        : tone === "warn"
          ? "warning"
          : tone === "info"
            ? "accent"
            : "default";
  return (
    <Chip size="sm" variant="soft" color={color}>
      {dot ? <span className="size-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      <Chip.Label>{children}</Chip.Label>
    </Chip>
  );
}

function flagClass(on: boolean): string {
  return `rounded-[10px] px-2 py-0.5 text-xs font-medium ${
    on
      ? "bg-accent-soft text-accent-soft-foreground"
      : "bg-default-soft text-default-soft-foreground"
  }`;
}

function ConfigCardHeader({
  id,
  title,
  sub,
  meta,
}: {
  id: string;
  title: string;
  sub?: string;
  meta?: React.ReactNode;
}) {
  return (
    <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-3 p-0">
      <div className="min-w-0">
        <h2 className="text-base font-medium leading-6 text-foreground" id={id}>
          {title}
        </h2>
        {sub ? <p className="mt-1 text-xs leading-5 text-muted">{sub}</p> : null}
      </div>
      {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
    </Card.Header>
  );
}

function FactList({ children }: { children: React.ReactNode }) {
  return <dl className="grid gap-2 text-sm">{children}</dl>;
}

function FactRow({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-separator/60 pb-2 last:border-0 last:pb-0">
      <dt className="text-muted">{label}</dt>
      <dd className={`min-w-0 ${className ?? "text-foreground"}`}>{children}</dd>
    </div>
  );
}

/** Gateway switches and delivery. Account and token live on Settings. */
export function ConfigurationPage() {
  const { t } = useI18n();
  const toast = useToast();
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
  const [configTab, setConfigTab] = useState<ConfigTab>("prompt");
  const [busy, setBusy] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digest, setDigest] = useState<{ subject?: string; text?: string; reason?: string } | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [backupDbOpen, setBackupDbOpen] = useState(false);
  const [s3Open, setS3Open] = useState(false);
  const [s3Busy, setS3Busy] = useState(false);
  const [inspectRun, setInspectRun] = useState<BackupRunView | null>(null);
  const promptFile = useRef<HTMLInputElement>(null);
  const promptSeeded = useRef(false);
  const [promptLang, setPromptLang] = useState<PromptLang>("en");
  const [alertDigest, setAlertDigest] = useState(true);
  const [alertCircuit, setAlertCircuit] = useState(true);
  const [alertWeekly, setAlertWeekly] = useState(false);

  // The inline editor edits the same draft the dialog used, seeded once from the
  // stored prompt. Later reloads do not clobber unsaved edits.
  useEffect(() => {
    if (!prompt.data || promptSeeded.current) return;
    promptSeeded.current = true;
    promptForm.reset({
      text: prompt.data.text ?? "",
      hi: prompt.data.translations?.hi ?? "",
      bn: prompt.data.translations?.bn ?? "",
      zh: prompt.data.translations?.zh ?? "",
      ko: prompt.data.translations?.ko ?? "",
      ja: prompt.data.translations?.ja ?? "",
      enabled: prompt.data.enabled === false ? "false" : "true",
    });
  }, [prompt.data]);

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
      toast.success(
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
      toast.success("Email alerting disabled. The configuration is kept.");
      await mail.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function enableMail() {
    try {
      await send("PUT", "/admin/mail-settings", { enabled: true });
      toast.success("Email alerting enabled.");
      await mail.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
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
      
      setBackupDbOpen(true);
      return;
    }
    
    try {
      const saved = await send<BackupDbView>("PUT", "/admin/backup-db", { enabled: !cur.enabled });
      toast.success(saved.enabled ? "Backup database on." : "Backup database off. Snapshots stay in this database.");
      await backupDb.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function toggleS3() {
    const cur = backupS3.data;
    if (!cur) return;
    if (!cur.configured) {
      s3Form.reset({});
      
      setS3Open(true);
      return;
    }
    
    try {
      const saved = await send<S3BackupView>("PUT", "/admin/backup/settings", { enabled: !cur.enabled });
      toast.success(saved.enabled ? "Scheduled backups on." : "Scheduled backups off.");
      await backupS3.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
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
    
    try {
      const saved = await send<BackupDbView>("PUT", "/admin/backup-db",
        draftPayload(backupForm, BACKUP_DB_FIELDS, ["port"]));
      backupForm.reset({});
      toast.success(saved.configured && saved.enabled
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
    
    try {
      const r = await send<{ latency_ms: number; message: string }>("POST", "/admin/backup-db/test",
        draftPayload(backupForm, BACKUP_DB_FIELDS, ["port"]));
      toast.success(`Connected in ${r.latency_ms}ms. ${r.message}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function saveS3(): Promise<boolean> {
    s3Form.setBusy(true);
    s3Form.setError(null);
    
    try {
      const saved = await send<S3BackupView>("PUT", "/admin/backup/settings",
        draftPayload(s3Form, S3_FIELDS, ["retention_days"]));
      s3Form.reset({});
      toast.success(saved.configured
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
    
    try {
      const r = await send<{ latency_ms: number; message: string }>("POST", "/admin/backup/settings/test",
        draftPayload(s3Form, S3_FIELDS, ["retention_days"]));
      toast.success(`Connected in ${r.latency_ms}ms. ${r.message}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function runS3Now() {
    setS3Busy(true);
    
    try {
      const run = await send<BackupRunView>("POST", "/admin/backup/run");
      toast.success(`Backup complete: ${run.object_key} (${run.size_bytes} bytes, ${run.row_count} rows).`);
      await backupRuns.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setS3Busy(false);
    }
  }

  async function downloadRun(run: BackupRunView) {
    try {
      await download(`/admin/backup/runs/${run.id}/download`,
        run.object_key?.split("/").pop() ?? "path-backup.zip");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function testAlert() {
    setBusy(true);
    
    try {
      const result = await send<{ email: boolean; webhook: boolean }>("POST", "/admin/alerts/test");
      toast.success(
        result.email
          ? "Test email sent — check the mailbox."
          : "No email channel is configured yet, so nothing was sent.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function testDigest() {
    setDigestBusy(true);
    
    setDigest(null);
    try {
      const result = await send<{ sent: boolean; subject?: string; text?: string; reason?: string }>(
        "POST",
        "/admin/digest/test",
      );
      setDigest(result);
      toast.success(
        result.sent
          ? "Digest sent — the rendered text is below."
          : result.reason === "no_traffic"
            ? "Yesterday had no traffic, so no digest was sent."
            : t("Digest not sent ({reason}).", { reason: result.reason ?? "unknown" }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setDigestBusy(false);
    }
  }

  function openPrompt() {
    promptForm.reset({
      text: currentPrompt?.text ?? "",
      hi: currentPrompt?.translations?.hi ?? "",
      bn: currentPrompt?.translations?.bn ?? "",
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
    
    try {
      const saved = await send<SystemPromptSettings>("PUT", "/admin/system-prompt",
        { enabled, text, translations: { hi, bn, zh, ko, ja } });
      toast.success(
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
    
    try {
      await send("PUT", "/admin/system-prompt", { enabled: false });
      toast.success("Default system prompt disabled. The text is kept.");
      await prompt.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      promptForm.setBusy(false);
    }
  }

  async function enablePrompt() {
    if (!currentPrompt?.text.trim()) return;
    promptForm.setBusy(true);
    
    try {
      await send("PUT", "/admin/system-prompt", {
        enabled: true,
        text: currentPrompt.text,
        translations: currentPrompt.translations ?? {},
      });
      toast.success("Default system prompt on. Path now prepends it to every chat request.");
      await prompt.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      promptForm.setBusy(false);
    }
  }

  function togglePrompt() {
    if (!currentPrompt) return;
    if (currentPrompt.enabled) void disablePrompt();
    else void enablePrompt();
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
    const url = URL.createObjectURL(new Blob([promptDraft], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "path-system-prompt.md";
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
  const editorValue =
    promptLang === "en" ? (promptForm.values.text ?? "") : (promptForm.values[promptLang] ?? "");
  const editorLines = editorValue.split("\n").length;
  const savedLocales = currentPrompt
    ? 1 +
      Object.values(currentPrompt.translations ?? {}).filter((value) => Boolean(value?.trim())).length
    : 0;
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
      <span className={flagClass(promptEnabled)}>{promptEnabled ? "on" : "off"}</span>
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
      <span className={flagClass(changed)}>{changed ? "new" : "current"}</span>
      {`${effHost || "smtp host"}:${effPort} → ${effTo || "no recipients"}`}
    </>
  );

  return (
    <div className="flex flex-col gap-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Configuration")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Gateway-wide defaults: system prompt, mail delivery, alerts and digest tests.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
            onPress={() => {
              if (configTab === "prompt") void savePrompt();
              else if (configTab === "alerting") void saveMail();
              else toast.info(t("Nothing to save on this tab."));
            }}
            isDisabled={busy || (configTab === "prompt" && promptForm.busy)}
          >
            {t("Save changes")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={downloadPrompt}
            isDisabled={!promptDraft}
          >
            {t("Download prompt")}
          </Button>
        </div>
      </header>

      {!canWrite ? (
        <p
          className="rounded-xl border border-warning-soft bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground"
          role="note"
        >
          This token is read-only. Changing mail settings, sending a test alert or rendering a
          digest are disabled.
        </p>
      ) : null}

      <Tabs
        selectedKey={configTab}
        onSelectionChange={(key) => setConfigTab(String(key) as ConfigTab)}
        className="w-full"
      >
        <Tabs.ListContainer>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs.List aria-label={t("Configuration sections")}>
              {CONFIG_TABS.map(({ id, label }) => (
                <Tabs.Tab key={id} id={id} className="whitespace-nowrap">
                  {t(label)}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
            <span className="text-xs text-muted">
              {promptUpdatedLabel
                ? t("Last saved {when}", { when: promptUpdatedLabel })
                : t("Not saved yet")}
            </span>
          </div>
        </Tabs.ListContainer>

        <Tabs.Panel id="prompt" className="pt-5">
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card className="min-w-0 gap-4 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                    {t("Default system prompt")}
                  </h2>
                  <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                    {t("Prepended ahead of every caller's own system messages.")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {prompt.loading && prompt.data ? <Updating label={t("Refreshing…")} /> : null}
                  {currentPrompt ? (
                    <>
                      <StatusChip tone={currentPrompt.enabled ? "good" : "neutral"} dot>
                        {currentPrompt.enabled ? t("Active") : t("Inactive")}
                      </StatusChip>
                      <Switch
                        size="sm"
                        isSelected={currentPrompt.enabled}
                        onChange={() => togglePrompt()}
                        isDisabled={
                          promptForm.busy || !canWrite || (!currentPrompt.enabled && !currentPrompt.text.trim())
                        }
                      >
                        <Switch.Content>
                          <Switch.Control>
                            <Switch.Thumb />
                          </Switch.Control>
                          <span className="sr-only">{t("Apply default system prompt")}</span>
                        </Switch.Content>
                      </Switch>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 rounded-[10px] px-3 text-xs"
                        onPress={openPrompt}
                        isDisabled={!canWrite}
                      >
                        {t("Edit")}
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {prompt.loading && !prompt.data ? (
                <SkeletonFacts rows={6} />
              ) : prompt.error ? (
                <ErrorNote error={prompt.error} />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t("Prompt language")}>
                    {PROMPT_LOCALES.map((locale) => {
                      const selected = promptLang === locale.id;
                      const savedValue =
                        locale.id === "en" ? currentPrompt?.text : currentPrompt?.translations?.[locale.id];
                      return (
                        <Button
                          key={locale.id}
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-pressed={selected}
                          className={
                            selected
                              ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                              : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                          }
                          onPress={() => setPromptLang(locale.id)}
                        >
                          {locale.label}
                          {savedValue?.trim() ? null : <span className="ml-1 opacity-60">·</span>}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="flex overflow-hidden rounded-xl border border-separator bg-background-secondary">
                    <pre
                      aria-hidden="true"
                      className="m-0 select-none border-r border-separator/60 px-3 py-3 text-right font-mono text-xs leading-5 text-muted"
                    >
                      {Array.from({ length: Math.max(editorLines, 14) }, (_, index) => index + 1).join("\n")}
                    </pre>
                    <textarea
                      value={editorValue}
                      onChange={(event) => {
                        if (promptLang === "en") promptForm.set("text", event.target.value);
                        else promptForm.set(promptLang, event.target.value);
                      }}
                      spellCheck={false}
                      aria-label={t("Default system prompt")}
                      className="min-h-[300px] w-full flex-1 resize-y bg-transparent px-3 py-3 font-mono text-xs leading-5 text-foreground outline-none placeholder:text-muted"
                      placeholder={
                        promptLang === "en"
                          ? t("Paste a prompt, or use Load from file… below.")
                          : t("Accept-Language: {lang} requests receive this text; blank falls back to the default.", { lang: promptLang })
                      }
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className={promptCountTone === "over" ? "text-danger" : promptCountTone === "warn" ? "text-warning" : ""}>
                      {t("{count} characters · ~{tokens} tokens of {max} limit", {
                        count: promptDraft.length.toLocaleString(),
                        tokens: promptTokens.toLocaleString(),
                        max: promptMax.toLocaleString(),
                      })}
                    </span>
                    {promptLang !== "en" && !editorValue.trim() ? (
                      <span>· {t("blank uses the English prompt")}</span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-separator pt-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                      onPress={() => promptFile.current?.click()}
                    >
                      {t("Load from file")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                      onPress={downloadPrompt}
                      isDisabled={!promptDraft}
                    >
                      {t("Download .md")}
                    </Button>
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
                    <Button
                      type="button"
                      size="sm"
                      className="ml-auto h-8 rounded-[10px] px-4 text-xs font-medium"
                      isDisabled={promptForm.busy || !canWrite}
                      onPress={() => void savePrompt()}
                    >
                      {promptForm.busy ? t("Saving…") : t("Save prompt")}
                    </Button>
                  </div>
                  <p className="m-0 text-xs leading-4 text-muted">
                    {t("Saved variants are selected by the caller's Accept-Language header.")}
                  </p>
                </>
              )}
            </Card>

            <div className="flex min-w-0 flex-col gap-4">
              <Card className="min-w-0 gap-4 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
                <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                  {t("Prompt health")}
                </h2>
                {prompt.loading && !prompt.data ? (
                  <SkeletonFacts rows={4} />
                ) : prompt.error ? (
                  <ErrorNote error={prompt.error} />
                ) : (
                  <>
                    <FactList>
                      <FactRow label={t("Active length")}>
                        <span className="tabular-nums">
                          {promptDraft.length.toLocaleString()} / {promptMax.toLocaleString()}
                        </span>
                      </FactRow>
                      <FactRow label={t("Approx. tokens")}>
                        <span className="tabular-nums">~{promptTokens.toLocaleString()}</span>
                      </FactRow>
                      <FactRow label={t("Saved locales")}>
                        {savedLocales} {t("of")} {PROMPT_LOCALES.length}
                      </FactRow>
                      <FactRow label={t("Last updated")}>{promptUpdatedLabel ?? "—"}</FactRow>
                    </FactList>
                    <span className="block h-1 overflow-hidden rounded-full bg-default-soft" role="img" aria-label={t("{pct}% of the prompt limit used", { pct: Math.round(promptRatio * 100) })}>
                      <span
                        className={`block h-full rounded-full ${promptRatio >= 1 ? "bg-danger" : promptRatio >= 0.9 ? "bg-warning" : "bg-accent"}`}
                        style={{ width: `${Math.min(100, Math.max(0, promptRatio * 100))}%` }}
                      />
                    </span>
                  </>
                )}
              </Card>

              <Card className="min-w-0 gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
                <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                  {t("Alerting")}
                </h2>
                <p className="m-0 mt-0.5 text-[11.5] leading-4 text-muted">
                  {t("Where operator alerts are delivered")}
                </p>
                <div className="mt-2 flex flex-col">
                  <div className="flex items-center justify-between gap-3 border-b border-separator py-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-foreground">{t("Email alerts on failures")}</div>
                      <div className="text-xs leading-4 text-muted">{t("A burst of 5xx or timeout errors")}</div>
                    </div>
                    <Switch
                      size="sm"
                      isSelected={Boolean(currentMail?.configured)}
                      onChange={() => void toggleMail()}
                      isDisabled={!canWrite}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                        <span className="sr-only">{t("Email alerts on failures")}</span>
                      </Switch.Content>
                    </Switch>
                  </div>
                  {(
                    [
                      ["digest", t("Daily digest"), t("Spend, top models and failures at 08:00"), alertDigest, setAlertDigest],
                      ["circuit", t("Circuit opened"), t("Notify when a provider trips its breaker"), alertCircuit, setAlertCircuit],
                      ["weekly", t("Weekly cost report"), t("Monday morning, previous 7 days"), alertWeekly, setAlertWeekly],
                    ] as const
                  ).map(([id, label, sub, value, setValue]) => (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-3 border-b border-separator py-3 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-foreground">{label}</div>
                        <div className="text-xs leading-4 text-muted">{sub}</div>
                      </div>
                      <Switch
                        size="sm"
                        isSelected={value}
                        onChange={(next) => {
                          setValue(next);
                          toast.success(t("Saved"));
                        }}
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

              <Card className="min-w-0 gap-3 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
                <div className="min-w-0">
                  <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                    {t("Test delivery")}
                  </h2>
                  <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                    {t("Send a test message to confirm mail settings work before an incident.")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                    isDisabled={busy || !canWrite}
                    onPress={() => void testAlert()}
                  >
                    {t("Send test alert")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs font-medium"
                    isDisabled={digestBusy || !canWrite}
                    onPress={() => void testDigest()}
                  >
                    {t("Send test digest")}
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 w-fit rounded-[10px] px-2 text-xs text-accent"
                  onPress={() => setConfigTab("alerting")}
                >
                  {t("Mail settings")} →
                </Button>
                {digest?.text ? (
                  <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs text-foreground">
                    {digest.subject ? `${digest.subject}\n\n` : ""}
                    {digest.text}
                  </pre>
                ) : null}
              </Card>
            </div>
          </div>
        </Tabs.Panel>

        <Tabs.Panel id="alerting" className="pt-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="gap-4 rounded-2xl border border-separator p-5 shadow-none">
              <ConfigCardHeader
                id="config-mail-title"
                title={t("Alert email")}
                sub={t(
                  "Dispatches real-time alerts for budget thresholds, provider circuit trips, and elevated error rates.",
                )}
                meta={
                  <>
                    {mail.loading && mail.data ? <Updating label={t("Refreshing…")} /> : null}
                    {currentMail ? (
                      <>
                        <StatusChip tone={currentMail.configured ? "good" : "neutral"} dot>
                          {currentMail.configured ? t("Active") : t("Inactive")}
                        </StatusChip>
                        <Switch
                          size="sm"
                          isSelected={currentMail.configured}
                          onChange={() => toggleMail()}
                          isDisabled={!canWrite}
                          {...({ title: readOnlyHint } as object)}
                        >
                          <Switch.Content>
                            <Switch.Control>
                              <Switch.Thumb />
                            </Switch.Control>
                            <span className="sr-only">{t("Alert email")}</span>
                          </Switch.Content>
                        </Switch>
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            form.reset({});
                            setMailOpen(true);
                          }}
                          isDisabled={!canWrite}
                          {...({ title: readOnlyHint } as object)}
                        >
                          {currentMail.configured ? t("Edit") : t("Configure")}
                        </Button>
                      </>
                    ) : null}
                  </>
                }
              />

              {mail.loading && !mail.data ? (
                <Card.Content className="p-0">
                  <SkeletonFacts rows={4} />
                </Card.Content>
              ) : mail.error ? (
                <Card.Content className="p-0">
                  <ErrorNote error={mail.error} />
                </Card.Content>
              ) : (
                <>
                  <Card.Content className="p-0">
                    <FactList>
                      <FactRow label={t("SMTP host")}>
                        {currentMail?.configured ? `${currentMail.host}:${currentMail.port ?? 587}` : "—"}
                      </FactRow>
                      <FactRow label={t("Recipients")}>{mailRecipientsLabel}</FactRow>
                      <FactRow
                        label={t("Credentials")}
                        className={currentMail?.has_password ? "text-success-soft-foreground" : undefined}
                      >
                        {currentMail?.has_password ? t("Encrypted (stored)") : t("Not set")}
                      </FactRow>
                    </FactList>
                  </Card.Content>
                  <Card.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator p-0 pt-3">
                    <span className="text-xs text-muted">
                      {t("source: {source}", { source: currentMail?.source ?? "none" })}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      isDisabled={busy || !canWrite}
                      {...({ title: readOnlyHint } as object)}
                      onPress={() => void testAlert()}
                    >
                      <Send size={13} aria-hidden="true" />
                      {t("Send test alert")}
                    </Button>
                  </Card.Footer>
                </>
              )}
            </Card>

            <Card className="gap-4 rounded-2xl border border-separator p-5 shadow-none">
              <ConfigCardHeader
                id="config-digest-title"
                title={t("Daily digest")}
                sub={t(
                  "Sends one daily summary covering yesterday's requests, spend, tokens, failures, and slowest model.",
                )}
                meta={
                  <>
                    <StatusChip tone="info">{t("Scheduled")}</StatusChip>
                    <span className="text-xs text-muted">{t("08:00 UTC")}</span>
                    {digestBusy ? <Updating label={t("Working…")} /> : null}
                  </>
                }
              />

              <Card.Content className="p-0">
                <div className="flex flex-col gap-4">
                  <FactList>
                    <FactRow label={t("Schedule")}>{t("08:00 UTC daily")}</FactRow>
                    <FactRow label={t("Env override")}>GATEWAY_DIGEST_CRON</FactRow>
                    <FactRow label={t("Mailbox")}>{t("Reuses Alert SMTP")}</FactRow>
                  </FactList>
                  {digest?.text ? (
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs text-foreground">
                      {digest.subject ? `${digest.subject}\n\n` : ""}
                      {digest.text}
                    </pre>
                  ) : null}
                </div>
              </Card.Content>
              <Card.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator p-0 pt-3">
                <span className="text-xs text-muted">{t("Skips empty days")}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={digestBusy || !canWrite}
                  {...({ title: readOnlyHint } as object)}
                  onPress={() => void testDigest()}
                >
                  <Eye size={13} aria-hidden="true" />
                  {digestBusy ? "Working…" : t("Render yesterday's digest")}
                </Button>
              </Card.Footer>
            </Card>
          </div>
        </Tabs.Panel>

        <Tabs.Panel id="backups" className="pt-5">
          <div className="flex flex-col gap-4">
            <h2 className="text-xs font-medium   text-muted">{t("Backup targets")}</h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="gap-4 rounded-2xl border border-separator p-5 shadow-none">
                <ConfigCardHeader
                  id="config-backup-db-title"
                  title={t("Backup database")}
                  sub={t(
                    "Snapshots deleted and revoked records prior to removal so items can be restored from Trash on an isolated database.",
                  )}
                  meta={
                    <>
                      {backupDb.loading && backupDb.data ? <Updating label={t("Refreshing…")} /> : null}
                      {backupDb.data ? (
                        <>
                          <StatusChip
                            tone={backupDb.data.configured && backupDb.data.enabled ? "good" : "neutral"}
                            dot
                          >
                            {backupDb.data.configured && backupDb.data.enabled ? t("Active") : t("Inactive")}
                          </StatusChip>
                          <Switch
                            size="sm"
                            isSelected={backupDb.data.configured && backupDb.data.enabled}
                            onChange={() => void toggleBackupDb()}
                            isDisabled={!canWrite}
                            {...({ title: readOnlyHint } as object)}
                          >
                            <Switch.Content>
                              <Switch.Control>
                                <Switch.Thumb />
                              </Switch.Control>
                              <span className="sr-only">{t("Backup database")}</span>
                            </Switch.Content>
                          </Switch>
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              backupForm.reset({});
                              setBackupDbOpen(true);
                            }}
                            isDisabled={!canWrite}
                            {...({ title: readOnlyHint } as object)}
                          >
                            {backupDb.data.configured ? t("Edit") : t("Configure")}
                          </Button>
                        </>
                      ) : null}
                    </>
                  }
                />

                {backupDb.loading && !backupDb.data ? (
                  <Card.Content className="p-0">
                    <SkeletonFacts rows={3} />
                  </Card.Content>
                ) : backupDb.error ? (
                  <Card.Content className="p-0">
                    <ErrorNote error={backupDb.error} />
                  </Card.Content>
                ) : (
                  <>
                    <Card.Content className="p-0">
                      <FactList>
                        <FactRow label={t("Mode")}>{t("Recycle-bin snapshots")}</FactRow>
                        <FactRow label={t("Endpoint")}>
                          {backupDb.data?.configured
                            ? `${backupDb.data.host}:${backupDb.data.port ?? 5432}/${backupDb.data.database}`
                            : "—"}
                        </FactRow>
                        <FactRow
                          label={t("Credentials")}
                          className={backupDb.data?.has_password ? "text-success-soft-foreground" : undefined}
                        >
                          {backupDb.data?.has_password ? t("Encrypted at rest") : t("Not set")}
                        </FactRow>
                      </FactList>
                    </Card.Content>
                    <Card.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator p-0 pt-3">
                      <span className="text-xs text-muted">{t("PostgreSQL target")}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={!canWrite}
                        {...({ title: readOnlyHint } as object)}
                        onPress={() => {
                          void send<{ latency_ms: number }>("POST", "/admin/backup-db/test", {})
                            .then((r) => toast.success(`Backup database test: connected in ${r.latency_ms}ms.`))
                            .catch((e) => toast.error(e instanceof Error ? e.message : "Failed"));
                        }}
                      >
                        <Activity size={13} aria-hidden="true" />
                        {t("Test connection")}
                      </Button>
                    </Card.Footer>
                  </>
                )}
              </Card>

              <Card className="gap-4 rounded-2xl border border-separator p-5 shadow-none">
                <ConfigCardHeader
                  id="config-backup-s3-title"
                  title={t("Off-site backup")}
                  sub={t(
                    "Uploads scheduled full SQL archives to S3-compatible storage such as Cloudflare R2; downloads unzip to standard dumps compatible with psql.",
                  )}
                  meta={
                    <>
                      {backupS3.loading && backupS3.data ? <Updating label={t("Refreshing…")} /> : null}
                      {backupS3.data ? (
                        <>
                          <StatusChip
                            tone={backupS3.data.configured && backupS3.data.enabled ? "good" : "neutral"}
                            dot
                          >
                            {backupS3.data.configured && backupS3.data.enabled ? t("Active") : t("Inactive")}
                          </StatusChip>
                          <Switch
                            size="sm"
                            isSelected={backupS3.data.configured && backupS3.data.enabled}
                            onChange={() => void toggleS3()}
                            isDisabled={!canWrite}
                            {...({ title: readOnlyHint } as object)}
                          >
                            <Switch.Content>
                              <Switch.Control>
                                <Switch.Thumb />
                              </Switch.Control>
                              <span className="sr-only">{t("Off-site backup")}</span>
                            </Switch.Content>
                          </Switch>
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              s3Form.reset({});
                              setS3Open(true);
                            }}
                            isDisabled={!canWrite}
                            {...({ title: readOnlyHint } as object)}
                          >
                            {backupS3.data.configured ? t("Edit") : t("Configure")}
                          </Button>
                        </>
                      ) : null}
                    </>
                  }
                />

                {backupS3.loading && !backupS3.data ? (
                  <Card.Content className="p-0">
                    <SkeletonFacts rows={3} />
                  </Card.Content>
                ) : backupS3.error ? (
                  <Card.Content className="p-0">
                    <ErrorNote error={backupS3.error} />
                  </Card.Content>
                ) : (
                  <>
                    <Card.Content className="p-0">
                      <FactList>
                        <FactRow label={t("Bucket")}>
                          {backupS3.data?.configured
                            ? `${backupS3.data.bucket}${(backupS3.data.endpoint ?? "").includes("r2.cloudflarestorage.com") ? " (R2)" : ""}`
                            : "—"}
                        </FactRow>
                        <FactRow label={t("Schedule")}>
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
                        </FactRow>
                        <FactRow label={t("Exclusions")}>{t("Prompt logs & cache")}</FactRow>
                      </FactList>
                    </Card.Content>
                    <Card.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator p-0 pt-3">
                      <span className="text-xs text-muted">{t("S3-compatible storage")}</span>
                      <Button
                        size="sm"
                        isDisabled={s3Busy || !canWrite || !backupS3.data?.configured}
                        {...({ title: readOnlyHint } as object)}
                        onPress={() => void runS3Now()}
                      >
                        <Play size={13} aria-hidden="true" />
                        {s3Busy ? "Working…" : t("Run backup now")}
                      </Button>
                    </Card.Footer>
                  </>
                )}
              </Card>
            </div>

            <Card className="gap-0 overflow-hidden rounded-2xl border border-separator p-0 shadow-none">
              <Card.Header className="flex flex-row flex-wrap items-start justify-between gap-3 border-b border-separator px-5 py-4">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-base font-medium leading-6 text-foreground">{t("Backup runs")}</h2>
                  {backupRuns.data ? (
                    <p className="text-xs text-muted">
                      {t("{count} shown", { count: backupRuns.data.length })}
                    </p>
                  ) : null}
                </div>
                {backupRuns.loading && backupRuns.data ? <Updating label={t("Refreshing…")} /> : null}
              </Card.Header>
              <Card.Content className="p-0">
                {backupRuns.loading && !backupRuns.data ? (
                  <div className="p-5">
                    <SkeletonFacts rows={3} />
                  </div>
                ) : backupRuns.error ? (
                  <div className="p-5">
                    <ErrorNote error={backupRuns.error} />
                  </div>
                ) : (backupRuns.data ?? []).length === 0 ? (
                  <div className="flex flex-col items-center gap-1 px-5 py-10 text-center">
                    <p className="text-sm font-medium text-foreground">{t("No backup runs yet")}</p>
                    <p className="max-w-md text-sm text-muted">
                      {t("Run a backup from Off-site backup, or wait for the schedule.")}
                    </p>
                  </div>
                ) : (
                  <Table>
                    <Table.ScrollContainer>
                      <Table.Content aria-label={t("Backup runs")} className="min-w-[820px]">
                        <Table.Header>
                          <Table.Column isRowHeader id="timestamp">{t("Timestamp")}</Table.Column>
                          <Table.Column id="bucket">{t("Target bucket")}</Table.Column>
                          <Table.Column id="status">{t("Status")}</Table.Column>
                          <Table.Column id="size">{t("Archive size")}</Table.Column>
                          <Table.Column id="details">{t("Details")}</Table.Column>
                          <Table.Column id="actions" aria-label={t("Actions")} />
                        </Table.Header>
                        <Table.Body>
                          {(backupRuns.data ?? []).map((run) => (
                            <Table.Row key={run.id} id={String(run.id)}>
                              <Table.Cell className="text-muted">
                                <span title={run.started_at}>{when(run.started_at)}</span>
                              </Table.Cell>
                              <Table.Cell>{run.bucket ?? backupS3.data?.bucket ?? "—"}</Table.Cell>
                              <Table.Cell>
                                <StatusChip
                                  tone={run.status === "success" ? "good" : run.status === "failed" ? "bad" : "info"}
                                  dot
                                >
                                  {run.status === "success" ? t("Success") : run.status === "failed" ? t("Failed") : t("Running")}
                                </StatusChip>
                              </Table.Cell>
                              <Table.Cell>{formatBytes(run.size_bytes)}</Table.Cell>
                              <Table.Cell className="text-muted">
                                {run.status === "failed"
                                  ? (run.error ?? "—")
                                  : t("Full SQL dump (.zip)")}
                              </Table.Cell>
                              <Table.Cell>
                                <div className="flex flex-wrap items-center gap-1">
                                  {run.object_key ? (
                                    <Button size="sm" variant="ghost" onPress={() => void downloadRun(run)}>
                                      <Download size={13} aria-hidden="true" />
                                      {t("Download")}
                                    </Button>
                                  ) : null}
                                  {run.status === "failed" ? (
                                    <Button size="sm" variant="danger-soft" onPress={() => setInspectRun(run)}>
                                      <CircleAlert size={13} aria-hidden="true" />
                                      {t("Inspect error")}
                                    </Button>
                                  ) : null}
                                </div>
                              </Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table.Content>
                    </Table.ScrollContainer>
                  </Table>
                )}
              </Card.Content>
            </Card>
          </div>
        </Tabs.Panel>

        <Tabs.Panel id="gateway" className="pt-5">
          <Card className="gap-4 rounded-2xl border border-separator p-5 shadow-none">
            <ConfigCardHeader
              id="config-gateway-title"
              title={t("Gateway")}
              sub={t("read-only — set by environment")}
              meta={settings.loading && settings.data ? <Updating label={t("Refreshing…")} /> : undefined}
            />

            {settings.loading && !settings.data ? (
              <Card.Content className="p-0">
                <SkeletonFacts rows={10} />
              </Card.Content>
            ) : settings.error ? (
              <Card.Content className="p-0">
                <ErrorNote error={settings.error} />
              </Card.Content>
            ) : (
              <Card.Content className="p-0">
                <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Auth mode")}</dt>
                    <dd className="text-sm text-foreground">{gw?.auth_mode ?? "—"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Identity")}</dt>
                    <dd className="text-sm text-foreground">{gw?.subject ?? "bootstrap token"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Scopes")}</dt>
                    <dd className="flex flex-wrap items-center gap-1.5 text-sm text-foreground">
                      {(gw?.scopes ?? []).length > 0 ? (
                        (gw?.scopes ?? []).map((scope) => (
                          <Chip key={scope} size="sm" variant="soft" color={scope === "write" ? "accent" : "default"}>
                            {scope}
                          </Chip>
                        ))
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Rate-limit backend")}</dt>
                    <dd className="text-sm text-foreground">{gw?.rate_limit_backend ?? "—"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Public catalogue")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.public_models ? t("GET /v1/models is open") : t("key required")}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Demo key on first boot")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.demo_key_bootstrap ? t("enabled") : t("disabled")}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Prompt logging")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.prompt_logging ? t("on (PII store)") : t("off")}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Prompt-log redaction")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.guardrails?.prompt_log_redaction ? "on" : "off"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Redact before send")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.guardrails?.redact_before_send ? "on" : "off"}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs text-muted">{t("Moderation pre-flight")}</dt>
                    <dd className="text-sm text-foreground">
                      {gw?.guardrails?.moderation ? "on" : "off"}
                    </dd>
                  </div>
                </dl>
              </Card.Content>
            )}
          </Card>
        </Tabs.Panel>
      </Tabs>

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
              <Button type="button" variant="secondary" onPress={() => setMailOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isDisabled={form.busy}>
                {form.busy ? "Saving…" : t("Save")}
              </Button>
            </>
          }
        >
          <DialogSection
            label={t("SMTP server")}
            note={currentMail?.configured ? "saved values shown below" : "not configured yet"}
          >
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-separator bg-surface-secondary px-3 py-2 text-xs text-muted">
              <strong className="text-foreground">{t("Stored")}</strong>
              {currentMail?.configured ? (
                <>
                  <span className="font-mono">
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
              <Button type="button" variant="secondary" onPress={() => setPromptOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" isDisabled={promptForm.busy}>
                {promptForm.busy ? "Saving…" : t("Save")}
              </Button>
            </>
          }
        >
          <DialogSection
            label={t("Prompt")}
            note={currentPrompt?.enabled ? "currently applied" : "currently off"}
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onPress={() => promptFile.current?.click()}
              >
                Load from file…
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={downloadPrompt}
                isDisabled={!promptDraft}
              >
                Download
              </Button>
              <span
                className={`ml-auto text-xs tabular-nums ${
                  promptCountTone === "over"
                    ? "text-danger"
                    : promptCountTone === "warn"
                      ? "text-warning"
                      : "text-muted"
                }`}
              >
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
            <p className="text-xs leading-5 text-muted">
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
              <span className={flagClass(Boolean(backupForm.values.host?.trim() || backupDb.data?.host))}>
                {backupForm.values.enabled === "false" ? "off" : "on"}
              </span>
              {`${backupForm.values.host?.trim() || backupDb.data?.host || "host"}:${backupForm.values.port?.trim() || backupDb.data?.port || 5432}/${backupForm.values.database?.trim() || backupDb.data?.database || "database"}`}
            </>
          }
          summaryDim={!((backupForm.values.host?.trim() || backupDb.data?.host) && (backupForm.values.database?.trim() || backupDb.data?.database))}
          error={backupForm.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setBackupDbOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="secondary" onPress={() => void testBackupDb()}>
                <Activity size={14} aria-hidden="true" />
                {t("Test connection")}
              </Button>
              <Button type="submit" isDisabled={backupForm.busy}>
                {backupForm.busy ? "Saving…" : t("Save")}
              </Button>
            </>
          }
        >
          <DialogSection
            label={t("Connection")}
            note={backupDb.data?.configured ? "saved values shown in hints" : "not configured yet"}
          >
            <Fields spec={backupDbFields(backupDb.data)} form={backupForm} />
            <p className="text-xs leading-5 text-muted">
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
              <span className={flagClass(Boolean(s3Form.values.bucket?.trim() || backupS3.data?.bucket))}>
                {s3Form.values.enabled === "false" ? "off" : "on"}
              </span>
              {`${s3Form.values.bucket?.trim() || backupS3.data?.bucket || "bucket"}${s3Form.values.schedule_cron?.trim() || backupS3.data?.schedule_cron ? ` · ${s3Form.values.schedule_cron?.trim() || backupS3.data?.schedule_cron}` : ""}`}
            </>
          }
          summaryDim={!((s3Form.values.bucket?.trim() || backupS3.data?.bucket) && (s3Form.values.endpoint?.trim() || backupS3.data?.endpoint))}
          error={s3Form.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setS3Open(false)}>
                Cancel
              </Button>
              <Button type="button" variant="secondary" onPress={() => void testS3()}>
                <Activity size={14} aria-hidden="true" />
                {t("Test connection")}
              </Button>
              <Button type="submit" isDisabled={s3Form.busy}>
                {s3Form.busy ? "Saving…" : t("Save")}
              </Button>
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
            <Button type="button" variant="secondary" onPress={() => setInspectRun(null)}>
              {t("Close")}
            </Button>
          }
        >
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs text-foreground">
            {inspectRun.error ?? "—"}
          </pre>
        </Dialog>
      ) : null}
    </div>
  );
}
