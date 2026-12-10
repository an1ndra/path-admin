import { useRef, useState } from "react";
import { translate, useI18n } from "../i18n";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Panel, SkeletonFacts, Updating } from "../components/ui";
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
  const form = useForm({});
  const promptForm = useForm({});
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digest, setDigest] = useState<{ subject?: string; text?: string; reason?: string } | null>(null);
  const [mailOpen, setMailOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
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
  const promptPreview = currentPrompt?.text
    ? currentPrompt.text.length > 240
      ? `${currentPrompt.text.slice(0, 240)}…`
      : currentPrompt.text
    : t("No prompt stored yet.");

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
              "The default system prompt and alert delivery you can change here, plus the gateway switches set by environment and shown read-only.",
            )}
          </p>
        </div>
      </header>
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title={t("Default system prompt")}
        hint={currentPrompt?.enabled ? "prepended to every chat request" : undefined}
        actions={
          <>
            {prompt.loading && prompt.data ? <Updating label={t("Refreshing…")} /> : null}
            {currentPrompt ? (
              <>
                {currentPrompt.enabled ? (
                  <button
                    type="button"
                    className="ghost small"
                    onClick={disablePrompt}
                    disabled={promptForm.busy || !canWrite}
                    title={readOnlyHint}
                  >
                    Disable
                  </button>
                ) : null}
                <button
                  type="button"
                  className="primary small"
                  onClick={openPrompt}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {t("Edit prompt")}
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
          <div className="config-body">
            <p className="config-lede">
              {t("Path sends this prompt first, then the caller's messages. A caller's own system prompt is kept, not replaced.")}
            </p>
            <p className="config-status muted">
              {currentPrompt?.enabled ? (
                <>
                  <Badge tone="good">{t("on")}</Badge>
                  <span>
                    {t("{count} characters · ~{tokens} tokens", {
                      count: currentPrompt.text.length.toLocaleString(),
                      tokens: Math.ceil(currentPrompt.text.length / 4).toLocaleString(),
                    })}
                    {currentPrompt?.updated_at ? (
                      <> · {t("updated {when}", { when: when(currentPrompt.updated_at) })}</>
                    ) : null}
                  </span>
                </>
              ) : (
                <>
                  <Badge tone="neutral">off</Badge>
                  <span>{t("callers still send their own prompts")}</span>
                </>
              )}
            </p>
            <pre className="digest">{promptPreview}</pre>
          </div>
        )}
      </Panel>

      <Panel
        title={t("Alert email")}
        hint={currentMail ? t("source: {source}", { source: currentMail.source }) : undefined}
        actions={
          <>
            {mail.loading && mail.data ? <Updating label={t("Refreshing…")} /> : null}
            {currentMail ? (
              <>
                {currentMail.configured ? (
                  <button
                    type="button"
                    className="ghost small"
                    onClick={disableMail}
                    disabled={!canWrite}
                    title={readOnlyHint}
                  >
                    Disable
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ghost small"
                  disabled={busy || !canWrite}
                  title={readOnlyHint}
                  onClick={testAlert}
                >
                  {t("Send test alert")}
                </button>
                <button
                  type="button"
                  className="primary small"
                  onClick={() => {
                    form.reset({});
                    setMailOpen(true);
                  }}
                  disabled={!canWrite}
                  title={readOnlyHint}
                >
                  {currentMail.configured ? t("Edit email") : t("Configure email")}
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
          <div className="config-body">
            <p className="config-lede">
              {t(
                "Covers budget thresholds, provider circuits, provider error rates and the daily digest. The webhook channel is separate and stays configured by environment.",
              )}
            </p>
            <p className="config-status muted">
              {currentMail?.configured ? (
                <>
                  <Badge tone="good">on</Badge>
                  <span>
                    {currentMail.host}:{currentMail.port ?? 587} → {currentMail.to} · password{" "}
                    {currentMail.has_password ? "stored" : "not set"}
                  </span>
                </>
              ) : (
                <>
                  <Badge tone="neutral">off</Badge>
                  <span>{t("alerts go nowhere until this is configured")}</span>
                </>
              )}
            </p>
          </div>
        )}
        <div className="config-subsection">
          <div className="config-sub-head">
            <h3 className="page-section-title">{t("Daily digest")}</h3>
            <span className="config-sub-actions">
              <span className="hint">{t("08:00 by default, GATEWAY_DIGEST_CRON")}</span>
              <button
                type="button"
                className="ghost small"
                disabled={digestBusy || !canWrite}
                title={readOnlyHint}
                onClick={testDigest}
              >
                {digestBusy ? "Working…" : t("Render yesterday's digest")}
              </button>
            </span>
          </div>
          <p className="config-lede">
            {t(
              "One email a day with yesterday's requests, spend, tokens, failures and the slowest model. It reuses this mailbox and sends nothing for an empty day.",
            )}
          </p>
          {digest?.text ? (
            <pre className="digest">{digest.subject ? `${digest.subject}\n\n` : ""}{digest.text}</pre>
          ) : null}
        </div>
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
    </>
  );
}
