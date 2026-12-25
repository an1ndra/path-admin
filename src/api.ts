import { toastEvent } from "./components/Toast";

export class Unauthorized extends Error {}

/** Everything an operator needs to report or grep for a failing call. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly param: string | undefined;
  readonly requestId: string | null;
  readonly url: string;

  constructor(message: string, init: {
    status: number; code?: string; param?: string; requestId?: string | null; url: string;
  }) {
    super(message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.param = init.param;
    this.requestId = init.requestId ?? null;
    this.url = init.url;
  }

  toText(): string {
    return [
      `POST/GET ${this.url}`,
      `status: ${this.status}`,
      this.code ? `code: ${this.code}` : null,
      this.param ? `param: ${this.param}` : null,
      this.requestId ? `request id: ${this.requestId}` : null,
      `message: ${this.message}`,
    ]
      .filter(Boolean)
      .join("\n");
  }
}

declare global {
  interface Window {
    __PATH_CONFIG__?: { gatewayUrl?: string };
  }
}

/**
 * Runtime config wins over the build-time value, so one container image works in any
 * environment: Dokploy/Compose sets GATEWAY_URL and the entrypoint rewrites config.js.
 * Empty means same origin.
 */
const BASE: string =
  (typeof window !== "undefined" ? window.__PATH_CONFIG__?.gatewayUrl : "") ||
  import.meta.env.VITE_GATEWAY_URL ||
  "";
const TOKEN_KEY = "path.admin.token";
const SESSION_KEY = "path.admin.session";

/** The token lives in sessionStorage only: never a cookie, never a URL, gone on tab close. */
export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getSession(): string | null {
  return sessionStorage.getItem(SESSION_KEY);
}

export function setSession(session: string): void {
  sessionStorage.setItem(SESSION_KEY, session);
  import("./capabilities").then((m) => m.resetCapabilities()).catch(() => {});
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
  import("./capabilities").then((m) => m.resetCapabilities()).catch(() => {});
}

export interface SessionFragment {
  session: string | null;
  error: string | null;
}

/** Read once: main.tsx calls this before the router snapshots window.location. */
let sessionFragment: SessionFragment | null = null;

/**
 * GitHub redirects back to `#session=…` (or `#error=…`). Read it before the first
 * render stores the session, so the console never paints the sign-in form on the way
 * in. The fragment is removed from the address bar; a sign-in error is returned for
 * the form to show.
 */
export function consumeSessionFragment(): SessionFragment {
  if (sessionFragment) return sessionFragment;
  const empty: SessionFragment = { session: null, error: null };
  const hash = typeof window === "undefined" ? "" : window.location.hash;
  if (!hash) {
    sessionFragment = empty;
    return sessionFragment;
  }
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const session = params.get("session");
  const error = params.get("error");
  sessionFragment = { session, error };
  if (!session && !error) return sessionFragment;
  if (session) setSession(session);
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return sessionFragment;
}

/** Session first, legacy token second. */
function authHeaders(): Record<string, string> {
  const session = getSession();
  if (session) return { "X-Admin-Session": session };
  const token = getToken();
  return token ? { "X-Admin-Token": token } : {};
}

export interface AuthStatus {
  setup_required: boolean;
  github_enabled: boolean;
  password_enabled: boolean;
}

/** Public: tells the login screen whether to show setup, password or GitHub. */
export async function authStatus(): Promise<AuthStatus> {
  try {
    const response = await fetch(`${BASE}/admin/auth/status`);
    if (!response.ok) {
      return { setup_required: false, github_enabled: false, password_enabled: true };
    }
    return (await response.json()) as AuthStatus;
  } catch {
    return { setup_required: false, github_enabled: false, password_enabled: true };
  }
}

export async function githubStart(): Promise<string> {
  const response = await fetch(`${BASE}/admin/auth/github/start`);
  if (!response.ok) {
    throw await failure(response, `${BASE}/admin/auth/github/start`);
  }
  const body = (await response.json()) as { authorize_url?: string };
  if (!body.authorize_url) throw new Error("GitHub login is not configured.");
  return body.authorize_url;
}

export async function logoutSession(session: string): Promise<void> {
  await fetch(`${BASE}/admin/auth/logout`, {
    method: "POST",
    headers: { "X-Admin-Session": session },
  }).catch(() => {});
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
  import("./capabilities").then((m) => m.resetCapabilities()).catch(() => {});
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  import("./capabilities").then((m) => m.resetCapabilities()).catch(() => {});
}

export interface RequestOptions {
  /** Lets a hook cancel a request whose result is no longer wanted (see useAsync). */
  signal?: AbortSignal;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = `${BASE}${path}`;
  let response: Response;
  try {
    response = await fetch(url, { headers: authHeaders(), signal: options.signal });
  } catch (e) {
    throw new ApiError(networkHint(e, url), { status: 0, url });
  }
  if (response.status === 401 || response.status === 403) {
    clearToken();
    clearSession();
    throw new Unauthorized((await failure(response, url)).message);
  }
  if (!response.ok) {
    throw await failure(response, url);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) {
    // Almost always the admin console calling itself instead of the gateway: the static
    // server answers with index.html and JSON.parse would say "Unexpected token '<'".
    throw new ApiError(
      `${BASE || "this origin"}${path} answered with ${contentType || "no content type"}, not JSON. ` +
        "The console is probably pointed at the wrong gateway: check GATEWAY_URL (config.js).",
      { status: response.status, url },
    );
  }
  return (await response.json()) as T;
}

async function failure(response: Response, url: string): Promise<Error> {
  const requestId = response.headers.get("X-Request-Id");
  try {
    const body = await response.json();
    const error = body?.error ?? {};
    return new ApiError(error.message ?? `HTTP ${response.status}`, {
      status: response.status,
      code: error.code,
      param: error.param,
      requestId,
      url,
    });
  } catch {
    return new ApiError(`HTTP ${response.status} with no JSON body`, {
      status: response.status,
      requestId,
      url,
    });
  }
}

/** Write calls share the same auth, error envelope and 401 handling as reads. */
export async function send<T>(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `${BASE}${path}`;
  const headers: Record<string, string> = {
    ...authHeaders(),
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new ApiError(networkHint(e, url), { status: 0, url });
  }

  if (response.status === 401 || response.status === 403) {
    clearToken();
    clearSession();
    throw new Unauthorized((await failure(response, url)).message);
  }
  if (!response.ok) {
    throw await failure(response, url);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

/** Fetch a file with the admin token and hand it to the browser as a download. */
export async function download(path: string, fallbackName = "export.csv"): Promise<void> {
  const url = `${BASE}${path}`;
  let response: Response;
  try {
    response = await fetch(url, { headers: authHeaders() });
  } catch (e) {
    throw new ApiError(networkHint(e, url), { status: 0, url });
  }
  if (response.status === 401 || response.status === 403) {
    clearToken();
    clearSession();
    throw new Unauthorized((await failure(response, url)).message);
  }
  if (!response.ok) {
    throw await failure(response, url);
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="?([^";]+)"?/.exec(disposition);
  const name = match?.[1] ?? fallbackName;
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = name;
  link.click();
  URL.revokeObjectURL(objectUrl);
  toastEvent("success", `Downloaded ${name}`);
}

/** A thrown fetch is usually not a code bug; say which one it is. */
function networkHint(e: unknown, url: string): string {
  const detail = e instanceof Error ? e.message : String(e);
  return (
    `Could not reach ${url} (${detail}). Usually: the gateway is down, the URL in ` +
    "config.js is wrong, or the gateway's GATEWAY_CORS_ORIGINS does not include this origin."
  );
}

/** True when the gateway is behind an authenticating proxy, i.e. no token is needed. */
export async function detectAuthMode(): Promise<"proxy" | "token"> {
  try {
    const response = await fetch(`${BASE}/admin/settings`);
    if (!response.ok) return "token";
    const body = await response.json();
    return body?.auth_mode === "proxy" ? "proxy" : "token";
  } catch {
    return "token";
  }
}

export const gatewayOrigin = BASE || window.location.origin;
