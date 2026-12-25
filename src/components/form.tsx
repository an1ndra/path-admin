import { useState } from "react";
import {
  Checkbox,
  Input,
  InputGroup,
  Label,
  ListBox,
  Select,
  TextArea,
  TextField,
  cn,
} from "@heroui/react";
import { useI18n } from "../i18n";

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "email" | "url" | "number" | "password" | "select" | "checkbox" | "textarea";
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  wide?: boolean;
  required?: boolean;
  /** Rendered inside the input, right-aligned, e.g. "$/M". */
  suffix?: string;
  /** Keyboard hint for numeric/monetary fields; defaults to decimal for numbers. */
  inputMode?: "text" | "numeric" | "decimal" | "email" | "url" | "tel";
  autoComplete?: string;
  /** Overrides "X is required." when the default wording is not specific enough. */
  requiredMessage?: string;
  /** Textarea height in rows; defaults to 6. */
  rows?: number;
  /** Monospace textarea, for prompts and other structured text. */
  mono?: boolean;
};

export type Values = Record<string, string>;
export type Errors = Record<string, string | undefined>;

/** Small form state holder: strings in, JSON-ready values out. */
export function useForm(initial: Values) {
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  /** Typing in a field clears only that field's error, not the rest of the form. */
  function set(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    // A server rejection describes the previous payload; editing invalidates it.
    setError(null);
    setErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function clearErrors(names?: string[]) {
    if (!names) {
      setErrors({});
      return;
    }
    setErrors((current) => {
      const next = { ...current };
      for (const name of names) delete next[name];
      return next;
    });
  }

  /**
   * Checks required fields (and numeric shape), then any page-specific rules.
   * Returns true when the form is clean; the errors are already applied.
   */
  function validate(spec: FieldSpec[], extra?: (values: Values) => Errors): boolean {
    const next: Errors = {};
    for (const field of spec) {
      const raw = (values[field.name] ?? "").trim();
      if (field.required && raw === "") {
        next[field.name] = field.requiredMessage ?? `${field.label} is required.`;
        continue;
      }
      if (field.type === "number" && raw !== "") {
        const n = Number(raw);
        if (!Number.isFinite(n)) next[field.name] = "Enter a number.";
      }
    }
    Object.assign(next, extra?.(values) ?? {});
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  return {
    values,
    errors,
    busy,
    error,
    setError,
    setBusy,
    set,
    setErrors,
    clearErrors,
    validate,
    reset: (next: Values = initial) => {
      setValues(next);
      setErrors({});
      setError(null);
    },
  };
}

export type FormState = ReturnType<typeof useForm>;

/**
 * Focus the first control the last validate() marked invalid. Called from a
 * submit handler, after the new errors have been rendered.
 */
export function focusFirstError(): void {
  requestAnimationFrame(() => {
    const root = document.querySelector<HTMLElement>('[data-slot="modal-dialog"]');
    if (!root) return;
    const target =
      root.querySelector<HTMLElement>(
        'input[aria-invalid="true"], ' +
          'select[aria-invalid="true"], ' +
          'textarea[aria-invalid="true"], ' +
          '[role="combobox"][aria-invalid="true"], ' +
          '[data-slot="select-trigger"][aria-invalid="true"]',
      ) ??
      root.querySelector<HTMLElement>(
        '[data-invalid="true"] input, ' +
          '[data-invalid="true"] select, ' +
          '[data-invalid="true"] textarea, ' +
          '[data-invalid="true"] [data-slot="select-trigger"]',
      );
    target?.focus();
  });
}

/** Drops empty strings; coerces numeric fields; leaves booleans as booleans. */
export function toPayload(spec: FieldSpec[], values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of spec) {
    const raw = values[field.name];
    if (raw === undefined) continue;
    if (field.type === "checkbox") {
      out[field.name] = raw === "true";
      continue;
    }
    if (raw.trim() === "") continue;
    if (field.type === "number") {
      const n = Number(raw);
      if (!Number.isNaN(n)) out[field.name] = n;
      continue;
    }
    out[field.name] = raw.trim();
  }
  return out;
}

const EMPTY_OPTION = "__field_empty__";

export function Fields({
  spec,
  form,
  columns,
  onChange,
}: {
  spec: FieldSpec[];
  form: FormState;
  /** 2 (default) or 3 equal tracks; pick the one that leaves no orphan cell. */
  columns?: 3;
  /** Fires after a value is written, for pages that reset conditional state. */
  onChange?: (name: string, value: string) => void;
}) {
  const { t } = useI18n();
  function change(field: FieldSpec, value: string) {
    form.set(field.name, value);
    onChange?.(field.name, value);
  }

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3 sm:gap-x-3 sm:gap-y-3",
        columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {spec.map((field) => {
        const id = `field-${field.name}`;
        const messageId = `${id}-msg`;
        const error = form.errors[field.name];
        const message = error ?? field.hint ?? "";

        if (field.type === "checkbox") {
          return (
            <Checkbox
              key={field.name}
              id={id}
              className="col-span-full items-start gap-2.5 rounded-lg border border-separator bg-field p-2.5 hover:border-border-secondary data-[selected=true]:border-accent/40 data-[selected=true]:bg-accent-soft"
              variant="secondary"
              isSelected={form.values[field.name] === "true"}
              onChange={(selected) => change(field, selected ? "true" : "false")}
            >
              <Checkbox.Content className="items-start gap-2.5">
                <Checkbox.Control className="mt-0.5">
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground">{t(field.label)}</span>
                  {field.hint ? (
                    <span className="text-xs text-muted">{t(field.hint)}</span>
                  ) : null}
                </span>
              </Checkbox.Content>
            </Checkbox>
          );
        }

        return (
          <TextField
            key={field.name}
            className={cn("flex min-w-0 flex-col gap-1.5", field.wide && "col-span-full")}
            value={form.values[field.name] ?? ""}
            onChange={(value) => change(field, value)}
            isInvalid={Boolean(error)}
            isRequired={field.required}
            variant="secondary"
          >
            <Label htmlFor={id} className="text-xs font-medium text-foreground">
              {t(field.label)}
            </Label>

            {field.type === "textarea" ? (
              <TextArea
                id={id}
                rows={field.rows ?? 6}
                className={cn(
                  "min-h-[132px] w-full resize-y",
                  field.mono && "font-mono text-xs leading-relaxed",
                )}
                aria-invalid={error ? true : undefined}
                aria-describedby={messageId}
                spellCheck={false}
              />
            ) : field.type === "select" ? (
              <Select
                className="flex min-w-0 flex-col"
                value={
                  (form.values[field.name] ?? "") === ""
                    ? field.placeholder
                      ? EMPTY_OPTION
                      : null
                    : (form.values[field.name] ?? "")
                }
                onChange={(value) =>
                  change(
                    field,
                    value == null || value === EMPTY_OPTION ? "" : String(value),
                  )
                }
                isInvalid={Boolean(error)}
                isRequired={field.required}
                variant="secondary"
              >
                <Select.Trigger
                  id={id}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={messageId}
                >
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {field.placeholder ? (
                      <ListBox.Item id={EMPTY_OPTION} textValue={t(field.placeholder)}>
                        {t(field.placeholder)}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ) : null}
                    {(field.options ?? []).map((option) => (
                      <ListBox.Item key={option.value} id={option.value} textValue={t(option.label)}>
                        {t(option.label)}
                        <ListBox.ItemIndicator />
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            ) : field.suffix ? (
              <InputGroup className="w-full" variant="secondary">
                <InputGroup.Input
                  id={id}
                  type={field.type === "number" ? "text" : (field.type ?? "text")}
                  inputMode={
                    field.inputMode ??
                    (field.type === "number"
                      ? "decimal"
                      : field.type === "email"
                        ? "email"
                        : undefined)
                  }
                  placeholder={field.placeholder ? t(field.placeholder) : undefined}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={messageId}
                  autoComplete={field.autoComplete ?? "off"}
                  spellCheck={false}
                />
                <InputGroup.Suffix className="px-3 text-xs text-muted">
                  {field.suffix}
                </InputGroup.Suffix>
              </InputGroup>
            ) : (
              <Input
                id={id}
                type={field.type === "number" ? "text" : (field.type ?? "text")}
                inputMode={
                  field.inputMode ??
                  (field.type === "number"
                    ? "decimal"
                    : field.type === "email"
                      ? "email"
                      : undefined)
                }
                placeholder={field.placeholder ? t(field.placeholder) : undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={messageId}
                autoComplete={field.autoComplete ?? "off"}
                spellCheck={false}
              />
            )}

            <span
              id={messageId}
              className={cn(
                "block min-h-[14px] truncate text-xs leading-[14px]",
                error ? "text-danger" : "text-muted",
              )}
              title={message || undefined}
            >
              {message}
            </span>
          </TextField>
        );
      })}
    </div>
  );
}
