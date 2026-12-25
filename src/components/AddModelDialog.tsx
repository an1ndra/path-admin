import { useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  Input,
  InputGroup,
  Label,
  ListBox,
  Select,
  TextField,
  cn,
} from "@heroui/react";
import { useI18n } from "../i18n";
import { api, send } from "../api";
import { Dialog, DialogSection } from "./Dialog";
import { focusFirstError } from "./form";
import type { ProviderModelList, ProviderRow, RouteRow } from "../types";

interface Props {
  providers: ProviderRow[];
  onClose: () => void;
  onCreated: () => void | Promise<void>;
  /** Existing route to edit, or the template to duplicate. */
  route?: RouteRow;
  mode?: "edit" | "duplicate";
}

interface Values {
  publicModel: string;
  providerId: string;
  upstream: string;
  inputPrice: string;
  outputPrice: string;
  cachedPrice: string;
  priority: string;
  strategy: string;
  latencySlo: string;
  contextLength: string;
  cacheEnabled: boolean;
  semanticEnabled: boolean;
  semanticThreshold: string;
}

type ErrorKey =
  | "publicModel"
  | "providerId"
  | "upstream"
  | "inputPrice"
  | "outputPrice"
  | "cachedPrice"
  | "latencySlo"
  | "contextLength"
  | "semanticThreshold";

const INITIAL: Values = {
  publicModel: "",
  providerId: "",
  upstream: "",
  inputPrice: "",
  outputPrice: "",
  cachedPrice: "",
  priority: "100",
  strategy: "priority",
  latencySlo: "",
  contextLength: "",
  semanticEnabled: false,
  cacheEnabled: false,
  semanticThreshold: "",
};

/** Numeric route fields: [form key, payload key, error wording]. */
const NUMBERS: [keyof Values, string][] = [
  ["inputPrice", "input_price_per_million"],
  ["outputPrice", "output_price_per_million"],
  ["cachedPrice", "cached_input_price_per_million"],
  ["latencySlo", "latency_slo_ms"],
  ["contextLength", "context_length"],
  ["semanticThreshold", "semantic_threshold"],
];

const HINT_CLASS = "block min-h-[14px] truncate text-xs leading-[14px] text-muted";
const ERROR_CLASS = "block min-h-[14px] truncate text-xs leading-[14px] text-danger";

/**
 * Add a model route. One public id to one upstream deployment; a second route with the
 * same public id and a higher priority is how a fallback chain is built.
 */
function initialFromRoute(route: RouteRow | undefined, providers: ProviderRow[]): Values {
  if (!route) return INITIAL;
  const provider = providers.find((item) => item.slug === route.provider);
  return {
    publicModel: route.public_model_id,
    providerId: provider ? String(provider.id) : "",
    upstream: route.upstream_model_id,
    inputPrice:
      route.input_price_per_million != null ? String(route.input_price_per_million) : "",
    outputPrice:
      route.output_price_per_million != null ? String(route.output_price_per_million) : "",
    cachedPrice: "",
    priority: String(route.priority ?? 100),
    strategy: route.strategy || "priority",
    latencySlo: "",
    contextLength: "",
    cacheEnabled: Boolean(route.cache_enabled),
    semanticEnabled: Boolean(route.semantic_cache_enabled),
    semanticThreshold: "",
  };
}

export function AddModelDialog({ providers, onClose, onCreated, route, mode = "edit" }: Props) {
  const { t } = useI18n();
  const isEdit = Boolean(route && mode === "edit");
  const [values, setValues] = useState<Values>(() => initialFromRoute(route, providers));
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modelList, setModelList] = useState<ProviderModelList | null>(null);
  const [listState, setListState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [listError, setListError] = useState<string | null>(null);
  const [customUpstream, setCustomUpstream] = useState(false);

  /**
   * The provider's own model list, fetched when one is chosen. It drives the dropdown,
   * but it is never a gate: "Other" switches to free text, which is the only way to name
   * an Azure deployment or a Vertex model, and it is what remains when the provider
   * publishes no list.
   */
  useEffect(() => {
    setModelList(null);
    setListError(null);
    setCustomUpstream(false);
    if (!values.providerId) {
      setListState("idle");
      return;
    }
    const controller = new AbortController();
    setListState("loading");
    api<ProviderModelList>(`/admin/providers/${values.providerId}/models`, {
      signal: controller.signal,
    })
      .then((list) => {
        setModelList(list);
        setListState("ready");
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setListError(e instanceof Error ? e.message : t("Could not read the provider's model list."));
        setListState("error");
      });
    return () => controller.abort();
  }, [values.providerId]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setServerError(null);
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key as ErrorKey];
      return next;
    });
  };

  const ready = Boolean(values.publicModel.trim() && values.providerId && values.upstream.trim());
  const provider = providers.find((p) => String(p.id) === values.providerId);
  const suggestions = (modelList?.models ?? []).filter((m) => m.chat);
  const current = values.upstream.trim();
  // A typed id that is not in the list keeps the free-text field, so switching provider
  // never silently blanks a value the operator already entered.
  const picker =
    suggestions.length > 0 &&
    !customUpstream &&
    (current === "" || suggestions.some((m) => m.id === current));

  let upstreamHint = "the id the provider expects";
  if (listState === "loading") {
    upstreamHint = "reading the provider’s model list…";
  } else if (listState === "error") {
    upstreamHint = "Could not read this provider’s model list — type the id below.";
  } else if (listState === "ready" && modelList) {
    if (suggestions.length === 0) {
      upstreamHint =
        modelList.note ?? t("The provider listed no chat models — type the id it expects.");
    } else if (picker) {
      upstreamHint = modelList.note
        ? modelList.note
        : `${suggestions.length} ${suggestions.length === 1 ? "model" : "models"} from ${provider?.slug ?? "the provider"}`;
    } else {
      upstreamHint = t("Type the id {provider} expects", { provider: provider?.slug ?? "provider" });
    }
  }
  const priority = values.priority.trim() || "100";
  const strategySuffix =
    values.strategy === "fastest"
      ? ` · ${t("fastest")}`
      : values.strategy === "cheapest-viable"
        ? ` · ${t("cheapest-viable")}`
        : "";
  const summary = ready
    ? `${t("{public} → {provider} / {upstream} · priority {priority}", {
        public: values.publicModel.trim(),
        provider: provider?.slug ?? "provider",
        upstream: values.upstream.trim(),
        priority,
      })}${strategySuffix}`
    : t("Fill the public model id, provider and upstream model to add this route.");

  async function submit(event: React.FormEvent) {
    event.preventDefault();

    const next: Partial<Record<ErrorKey, string>> = {};
    if (!values.publicModel.trim()) next.publicModel = t("A public model id is required.");
    if (!values.providerId) next.providerId = t("Choose a provider.");
    if (!values.upstream.trim()) next.upstream = t("An upstream model id is required.");

    for (const [key] of NUMBERS) {
      const raw = String(values[key]).trim();
      if (raw !== "" && !Number.isFinite(Number(raw))) next[key as ErrorKey] = "Enter a number.";
    }
    if (values.semanticThreshold.trim() !== "") {
      const threshold = Number(values.semanticThreshold);
      if (Number.isFinite(threshold) && (threshold < 0.5 || threshold > 1)) {
        next.semanticThreshold = "Use a value between 0.5 and 1.0.";
      }
    }

    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError();
      return;
    }

    setBusy(true);
    setServerError(null);
    const payload: Record<string, unknown> = {
      public_model_id: values.publicModel.trim(),
      provider_id: Number(values.providerId),
      upstream_model_id: values.upstream.trim(),
      priority: Number(priority),
      strategy: values.strategy,
      cache_enabled: values.cacheEnabled,
      semantic_cache_enabled: values.semanticEnabled,
    };
    for (const [from, to] of NUMBERS) {
      const raw = String(values[from]).trim();
      if (raw === "") continue;
      const parsed = Number(raw);
      if (!Number.isNaN(parsed)) payload[to] = parsed;
    }
    try {
      if (isEdit && route) {
        await send("PATCH", `/admin/routes/${route.id}`, payload);
      } else {
        await send("POST", "/admin/routes", payload);
      }
      await onCreated();
    } catch (e) {
      setServerError(
        e instanceof Error
          ? e.message
          : isEdit
            ? t("Could not save the route.")
            : t("Could not create the route."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={
        isEdit
          ? t("Edit route")
          : route
            ? t("Duplicate route")
            : t("Add model")
      }
      lede={
        isEdit
          ? "Update the target, pricing, priority and cache settings for this route."
          : "One public model id maps to one upstream deployment. Add a second route with the same public id and a higher priority to build a fallback chain."
      }
      onClose={onClose}
      onSubmit={submit}
      summary={summary}
      summaryDim={!ready}
      error={serverError}
      actions={
        <>
          <Button type="button" variant="secondary" size="sm" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" isDisabled={busy}>
            {busy
              ? isEdit
                ? "Saving…"
                : "Adding…"
              : isEdit
                ? t("Save changes")
                : route
                  ? t("Duplicate route")
                  : t("Add model")}
          </Button>
        </>
      }
    >
      <DialogSection label={t("Model")} note="required">
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
          <TextField
            id="route-public"
            className="flex min-w-0 flex-col gap-1.5"
            value={values.publicModel}
            onChange={(value) => set("publicModel", value)}
            isInvalid={Boolean(errors.publicModel)}
            isRequired
            variant="secondary"
          >
            <Label className="text-xs font-medium text-foreground">Public model id</Label>
            <Input
              placeholder="gpt-4o-mini"
              aria-describedby={
                errors.publicModel ? "route-public-error" : "route-public-hint"
              }
              aria-invalid={errors.publicModel ? true : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            {errors.publicModel ? (
              <span className={ERROR_CLASS} id="route-public-error" role="alert">
                {errors.publicModel}
              </span>
            ) : (
              <span className={HINT_CLASS} id="route-public-hint">
                {t("clients send this as “model”")}
              </span>
            )}
          </TextField>

          <Select
            className="flex min-w-0 flex-col gap-1.5"
            value={values.providerId || null}
            onChange={(value) => set("providerId", value == null ? "" : String(value))}
            placeholder={t("Select a provider…")}
            isInvalid={Boolean(errors.providerId)}
            isRequired
            variant="secondary"
          >
            <Label htmlFor="route-provider" className="text-xs font-medium text-foreground">
              Provider
            </Label>
            <Select.Trigger
              id="route-provider"
              aria-describedby={
                errors.providerId ? "route-provider-error" : "route-provider-hint"
              }
              aria-invalid={errors.providerId ? true : undefined}
            >
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {providers.map((p) => (
                  <ListBox.Item
                    key={p.id}
                    id={String(p.id)}
                    textValue={`${p.slug} · ${p.type.toLowerCase()}`}
                  >
                    {p.slug} · {p.type.toLowerCase()}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            {errors.providerId ? (
              <span className={ERROR_CLASS} id="route-provider-error" role="alert">
                {errors.providerId}
              </span>
            ) : (
              <span className={HINT_CLASS} id="route-provider-hint">
                {t("the upstream this route sends to")}
              </span>
            )}
          </Select>

          {picker ? (
            <Select
              className="flex min-w-0 flex-col gap-1.5"
              value={current === "" ? null : current}
              onChange={(value) => {
                if (value === "__custom") {
                  setCustomUpstream(true);
                  return;
                }
                set("upstream", value == null ? "" : String(value));
              }}
              placeholder={t("Select a model…")}
              isInvalid={Boolean(errors.upstream)}
              isRequired
              variant="secondary"
            >
              <Label htmlFor="route-upstream" className="text-xs font-medium text-foreground">
                Upstream model
              </Label>
              <Select.Trigger
                id="route-upstream"
                aria-describedby={
                  errors.upstream ? "route-upstream-error" : "route-upstream-hint"
                }
                aria-invalid={errors.upstream ? true : undefined}
              >
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {suggestions.map((m) => (
                    <ListBox.Item
                      key={m.id}
                      id={m.id}
                      textValue={m.routed ? t("{model} · already routed", { model: m.id }) : m.id}
                    >
                      {m.routed ? t("{model} · already routed", { model: m.id }) : m.id}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                  <ListBox.Item id="__custom" textValue={t("Other — type the id…")}>
                    {t("Other — type the id…")}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                </ListBox>
              </Select.Popover>
              {errors.upstream ? (
                <span className={ERROR_CLASS} id="route-upstream-error" role="alert">
                  {errors.upstream}
                </span>
              ) : (
                <span
                  className={HINT_CLASS}
                  id="route-upstream-hint"
                  title={listState === "error" ? (listError ?? undefined) : undefined}
                >
                  {upstreamHint}
                  {customUpstream && suggestions.length > 0 ? (
                    <>
                      {" · "}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="inline h-auto min-h-0 px-0 py-0 text-xs font-normal text-accent underline"
                        onPress={() => setCustomUpstream(false)}
                      >
                        pick from list
                      </Button>
                    </>
                  ) : null}
                </span>
              )}
            </Select>
          ) : (
            <TextField
              id="route-upstream"
              className="flex min-w-0 flex-col gap-1.5"
              value={values.upstream}
              onChange={(value) => set("upstream", value)}
              isInvalid={Boolean(errors.upstream)}
              isRequired
              variant="secondary"
            >
              <Label htmlFor="route-upstream" className="text-xs font-medium text-foreground">
                Upstream model
              </Label>
              <Input
                placeholder="gpt-4o-mini"
                aria-describedby={
                  errors.upstream ? "route-upstream-error" : "route-upstream-hint"
                }
                aria-invalid={errors.upstream ? true : undefined}
                autoComplete="off"
                spellCheck={false}
              />
              {errors.upstream ? (
                <span className={ERROR_CLASS} id="route-upstream-error" role="alert">
                  {errors.upstream}
                </span>
              ) : (
                <span
                  className={HINT_CLASS}
                  id="route-upstream-hint"
                  title={listState === "error" ? (listError ?? undefined) : undefined}
                >
                  {upstreamHint}
                  {customUpstream && suggestions.length > 0 ? (
                    <>
                      {" · "}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="inline h-auto min-h-0 px-0 py-0 text-xs font-normal text-accent underline"
                        onPress={() => setCustomUpstream(false)}
                      >
                        pick from list
                      </Button>
                    </>
                  ) : null}
                </span>
              )}
            </TextField>
          )}
        </div>
      </DialogSection>

      <DialogSection label={t("Pricing")} note="optional — blank keeps the route unpriced">
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
          {(
            [
              ["inputPrice", "route-input-price", "Input", "route-input-price-hint", "per million input tokens"],
              [
                "outputPrice",
                "route-output-price",
                "Output",
                "route-output-price-hint",
                "per million output tokens",
              ],
              [
                "cachedPrice",
                "route-cached-price",
                "Cached input",
                "route-cached-price-hint",
                "falls back to the input price",
              ],
            ] as const
          ).map(([key, id, label, hintId, hint]) => (
            <TextField
              key={key}
              id={id}
              className="flex min-w-0 flex-col gap-1.5"
              value={values[key]}
              onChange={(value) => set(key, value)}
              isInvalid={Boolean(errors[key])}
              variant="secondary"
            >
              <Label htmlFor={id} className="text-xs font-medium text-foreground">
                {label}
              </Label>
              <InputGroup className="w-full" variant="secondary">
                <InputGroup.Input
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-invalid={errors[key] ? true : undefined}
                  aria-describedby={errors[key] ? `${id}-error` : hintId}
                  autoComplete="off"
                />
                <InputGroup.Suffix className="px-3 text-xs text-muted">$/M</InputGroup.Suffix>
              </InputGroup>
              {errors[key] ? (
                <span className={ERROR_CLASS} id={`${id}-error`} role="alert">
                  {errors[key]}
                </span>
              ) : (
                <span className={HINT_CLASS} id={hintId}>
                  {hint}
                </span>
              )}
            </TextField>
          ))}
        </div>
      </DialogSection>

      <DialogSection label={t("Routing")} note="lower priority is tried first">
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          <TextField
            id="route-priority"
            className="flex min-w-0 flex-col gap-1.5"
            value={values.priority}
            onChange={(value) => set("priority", value)}
            variant="secondary"
          >
            <Label htmlFor="route-priority" className="text-xs font-medium text-foreground">
              {t("Priority")}
            </Label>
            <Input
              inputMode="numeric"
              placeholder="100"
              aria-describedby="route-priority-hint"
              autoComplete="off"
            />
            <span className={HINT_CLASS} id="route-priority-hint">
              {t("100 is the default")}
            </span>
          </TextField>

          <Select
            className="flex min-w-0 flex-col gap-1.5"
            value={values.strategy}
            onChange={(value) => set("strategy", value == null ? "priority" : String(value))}
            variant="secondary"
          >
            <Label htmlFor="route-strategy" className="text-xs font-medium text-foreground">
              {t("Strategy")}
            </Label>
            <Select.Trigger id="route-strategy" aria-describedby="route-strategy-hint">
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="priority" textValue={t("priority — declared order")}>
                  {t("priority — declared order")}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
                <ListBox.Item id="fastest" textValue={t("fastest — lowest EWMA latency")}>
                  {t("fastest — lowest EWMA latency")}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
                <ListBox.Item id="cheapest-viable" textValue={t("cheapest-viable — under the SLO")}>
                  {t("cheapest-viable — under the SLO")}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              </ListBox>
            </Select.Popover>
            <span className={HINT_CLASS} id="route-strategy-hint">
              {t("how fallback order is chosen")}
            </span>
          </Select>

          <TextField
            id="route-latency"
            className="flex min-w-0 flex-col gap-1.5"
            value={values.latencySlo}
            onChange={(value) => set("latencySlo", value)}
            isInvalid={Boolean(errors.latencySlo)}
            variant="secondary"
          >
            <Label htmlFor="route-latency" className="text-xs font-medium text-foreground">
              {t("Latency SLO")}
            </Label>
            <InputGroup className="w-full" variant="secondary">
              <InputGroup.Input
                inputMode="numeric"
                placeholder="0"
                aria-invalid={errors.latencySlo ? true : undefined}
                aria-describedby={
                  errors.latencySlo ? "route-latency-error" : "route-latency-hint"
                }
                autoComplete="off"
              />
              <InputGroup.Suffix className="px-3 text-xs text-muted">ms</InputGroup.Suffix>
            </InputGroup>
            {errors.latencySlo ? (
              <span className={ERROR_CLASS} id="route-latency-error" role="alert">
                {errors.latencySlo}
              </span>
            ) : (
              <span className={HINT_CLASS} id="route-latency-hint">
                {t("cheapest-viable only")}
              </span>
            )}
          </TextField>

          <TextField
            id="route-context"
            className="flex min-w-0 flex-col gap-1.5"
            value={values.contextLength}
            onChange={(value) => set("contextLength", value)}
            isInvalid={Boolean(errors.contextLength)}
            variant="secondary"
          >
            <Label htmlFor="route-context" className="text-xs font-medium text-foreground">
              {t("Context length")}
            </Label>
            <InputGroup className="w-full" variant="secondary">
              <InputGroup.Input
                inputMode="numeric"
                placeholder="0"
                aria-invalid={errors.contextLength ? true : undefined}
                aria-describedby={
                  errors.contextLength ? "route-context-error" : "route-context-hint"
                }
                autoComplete="off"
              />
              <InputGroup.Suffix className="px-3 text-xs text-muted">
                tokens
              </InputGroup.Suffix>
            </InputGroup>
            {errors.contextLength ? (
              <span className={ERROR_CLASS} id="route-context-error" role="alert">
                {errors.contextLength}
              </span>
            ) : (
              <span className={HINT_CLASS} id="route-context-hint">
                {t("window the model accepts")}
              </span>
            )}
          </TextField>
        </div>
      </DialogSection>

      <DialogSection label={t("Caching")} note="optional — off means every request goes upstream">
        <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
          <Checkbox
            className={cn(
              "min-h-[74px] items-start gap-2.5 rounded-lg border border-separator bg-field p-2.5 hover:border-border-secondary data-[selected=true]:border-accent/40 data-[selected=true]:bg-accent-soft",
            )}
            variant="secondary"
            isSelected={values.cacheEnabled}
            onChange={(selected) => set("cacheEnabled", selected)}
          >
            <Checkbox.Content className="items-start gap-2.5">
              <Checkbox.Control className="mt-0.5">
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="flex min-w-0 flex-col gap-0.5">
                <strong className="block text-xs font-medium text-foreground">
                  {t("Exact-match cache")}
                </strong>
                <small className="block text-xs text-muted">{t("temperature 0, tool-free")}</small>
              </span>
            </Checkbox.Content>
          </Checkbox>

          <Checkbox
            className={cn(
              "min-h-[74px] items-start gap-2.5 rounded-lg border border-separator bg-field p-2.5 hover:border-border-secondary data-[selected=true]:border-accent/40 data-[selected=true]:bg-accent-soft",
            )}
            variant="secondary"
            isSelected={values.semanticEnabled}
            onChange={(selected) => set("semanticEnabled", selected)}
          >
            <Checkbox.Content className="items-start gap-2.5">
              <Checkbox.Control className="mt-0.5">
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="flex min-w-0 flex-col gap-0.5">
                <strong className="block text-xs font-medium text-foreground">
                  {t("Semantic cache")}
                </strong>
                <small className="block text-xs text-muted">
                  {t("needs an embedding model")}
                </small>
              </span>
            </Checkbox.Content>
          </Checkbox>

          <TextField
            id="route-threshold"
            className="flex min-w-0 flex-col gap-1 rounded-lg border border-separator bg-field p-2.5"
            value={values.semanticThreshold}
            onChange={(value) => set("semanticThreshold", value)}
            isInvalid={Boolean(errors.semanticThreshold)}
            variant="secondary"
          >
            <Label htmlFor="route-threshold" className="text-xs font-medium text-foreground">
              {t("Semantic threshold")}
            </Label>
            <Input
              inputMode="decimal"
              placeholder="0.95"
              aria-invalid={errors.semanticThreshold ? true : undefined}
              aria-describedby={
                errors.semanticThreshold ? "route-threshold-error" : "route-threshold-hint"
              }
              autoComplete="off"
            />
            {errors.semanticThreshold ? (
              <span className={ERROR_CLASS} id="route-threshold-error" role="alert">
                {errors.semanticThreshold}
              </span>
            ) : (
              <span className={HINT_CLASS} id="route-threshold-hint">
                {t("0.5 – 1.0, used by semantic cache")}
              </span>
            )}
          </TextField>
        </div>
      </DialogSection>
    </Dialog>
  );
}
