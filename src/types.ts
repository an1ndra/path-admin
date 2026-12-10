export interface Stats {
  requests: number;
  cost_usd: number | string;
  total_tokens: number;
  cache?: {
    prompt_tokens: number;
    cached_input_tokens: number;
    hit_ratio: number;
    savings_usd: number | string;
    semantic_hits?: number;
    exact_hits?: number;
  };
  latency_ms?: { p50: number; p95: number; p99: number };
  fallback_requests?: number;
  by_model?: { model: string; requests: number; tokens: number; cost_usd: number }[];
  by_provider?: Record<string, { requests: number; cost_usd: number }>;
}

export interface GatewaySettings {
  auth_mode: "token" | "proxy" | string;
  subject?: string | null;
  scopes?: string[];
  can_write?: boolean;
  prompt_logging: boolean;
  guardrails?: {
    prompt_log_redaction: boolean;
    redact_before_send: boolean;
    moderation: boolean;
  };
  rate_limit_backend: string;
  public_models: boolean;
  demo_key_bootstrap: boolean;
}

export interface SystemPromptSettings {
  enabled: boolean;
  text: string;
  translations?: Record<string, string>;
  updated_at?: string | null;
  max_chars: number;
}

export interface ProviderRow {
  id: number;
  slug: string;
  display_name: string;
  type: string;
  base_url: string;
  api_version?: string | null;
  project?: string | null;
  location?: string | null;
  enabled: boolean;
  circuit_state: string;
  circuit_retry_after_seconds?: number;
  credential_hint?: string;
}

/** One id from the provider's own model list, as GET /admin/providers/{id}/models returns it. */
export interface ProviderModel {
  id: string;
  /** Already has a route on this provider. */
  routed: boolean;
  /** False for embedding, image, audio and similar ids that cannot serve a chat route. */
  chat: boolean;
}

export interface ProviderModelList {
  provider: string;
  type: string;
  count: number;
  models: ProviderModel[];
  /** Why the list is empty or needs care (Vertex, Azure deployments, missing credential). */
  note?: string;
}

export interface RouteRow {
  id: number;
  public_model_id: string;
  provider: string;
  upstream_model_id: string;
  priority: number;
  strategy: string;
  enabled: boolean;
  cache_enabled: boolean;
  semantic_cache_enabled?: boolean;
  ewma_latency_ms?: number | null;
  ewma_error_rate?: number;
  input_price_per_million?: number | string;
  output_price_per_million?: number | string;
}

export interface KeyRow {
  id: number;
  name: string;
  prefix?: string;
  key_prefix?: string;
  key_suffix?: string;
  masked_key?: string;
  enabled: boolean;
  credit_limit_usd?: number | string | null;
  used_usd?: number | string;
  daily_limit_usd?: number | string | null;
  monthly_limit_usd?: number | string | null;
  end_user_daily_limit_usd?: number | string | null;
  rpm_limit?: number;
  max_concurrent_requests?: number | null;
  max_output_tokens?: number | null;
  allowed_models?: string | null;
  allowed_ips?: string | null;
  project_id?: number | null;
  created_at?: string | null;
  last_used_at?: string | null;
  revoked_at?: string | null;
}

export interface UsagePage {
  object: "list";
  window: string;
  project_id?: number | null;
  end_user?: string | null;
  page: number;
  limit: number;
  count: number;
  total: number;
  has_more: boolean;
  data: UsageRow[];
}

export interface IpRuleRow {
  id: number;
  cidr: string;
  scope: "admin" | "api" | "all";
  action: "allow" | "deny";
  note?: string | null;
  enabled: boolean;
  expires_at?: string | null;
  expired: boolean;
  created_by?: string | null;
  created_at?: string | null;
}

export interface IpObservationRow {
  ip: string;
  scope: "admin" | "api";
  country?: string | null;
  user_agent?: string | null;
  first_seen?: string | null;
  last_seen?: string | null;
  requests: number;
  blocked: boolean;
  block_reason?: string | null;
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string;
  details?: string | null;
}

export interface UsageRow {
  id: number;
  at: string;
  key_id?: number | null;
  key_name: string;
  model: string;
  provider: string;
  status: string;
  cost_usd: number | string;
  total_tokens: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  cached_input_tokens?: number;
  cached_savings_usd?: number | string;
  latency_ms: number;
  end_user?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  upstream_request_id?: string | null;
  request_id?: string | null;
  client_ip?: string | null;
  user_agent?: string | null;
  attempts?: number;
  fallback_from?: string | null;
}

export interface AdminTokenRow {
  id: number;
  name: string;
  masked_token: string;
  scopes: string;
  role?: "owner" | "admin" | "viewer" | null;
  enabled: boolean;
  expires_at?: string | null;
  expired?: boolean;
  created_at: string;
}

export interface AdminUserRow {
  id: number;
  username: string;
  role: "owner" | "admin" | "viewer";
  email?: string | null;
  github_login?: string | null;
  enabled: boolean;
  has_password: boolean;
  created_at?: string | null;
  last_login_at?: string | null;
}

export interface EndUserRow {
  end_user: string;
  requests: number;
  total_tokens: number;
  cost_usd: number | string;
  last_seen?: string | null;
  blocked: boolean;
}

export interface CreatedAdminToken {
  id: number;
  name: string;
  scopes: string;
  token: string;
  warning: string;
}

/** One vendor in the gateway's shipped MCP catalogue, as the admin API returns it. */
export interface McpCatalogueEntry {
  slug: string;
  name: string;
  category?: string | null;
  docs?: string | null;
  url: string;
  transport: string;
  auth_type: string;
  auth_header?: string | null;
  token_label?: string | null;
  notes?: string | null;
  tool_allowlist?: string | null;
  installed: boolean;
}

/** A remote MCP server this installation connected. The credential is never returned. */
export interface McpServerRow {
  id: number;
  slug: string;
  name: string;
  category?: string | null;
  docs_url?: string | null;
  url: string;
  transport: string;
  auth_type: string;
  auth_header?: string | null;
  credential_configured: boolean;
  credential_hint?: string | null;
  tool_allowlist?: string | null;
  max_response_bytes?: number | null;
  timeout_ms?: number | null;
  enabled: boolean;
  tool_endpoint: string;
  created_at: string;
  updated_at?: string | null;
}

export interface McpProbe {
  server: string;
  ok: boolean;
  status: number;
  latency_ms: number;
  tool_count: number;
  server_name?: string | null;
  tools: string[];
  error?: string;
}

export interface McpCallRow {
  at: string;
  key_name?: string | null;
  server?: string | null;
  tool?: string | null;
  ok: boolean;
  latency_ms?: number | null;
  error_code?: string | null;
  request_id?: string | null;
}

/** One bucket of the MCP call series, as GET /admin/mcp/stats returns it. */
export interface McpSeriesPoint {
  from: string;
  requests: number;
  failures: number;
  p95_latency_ms: number;
}

export interface McpNameRow {
  requests: number;
  errors: number;
}

/** Windowed MCP analytics: totals, a bucketed series and per-server/per-tool rows. */
export interface McpStats {
  window: string;
  bucket_seconds: number;
  requests: number;
  ok: number;
  errors: number;
  error_rate: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  request_bytes: number;
  response_bytes: number;
  series: McpSeriesPoint[];
  by_server: (McpNameRow & { server: string })[];
  by_tool: (McpNameRow & { tool: string })[];
}
