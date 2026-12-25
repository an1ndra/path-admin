import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/geist-sans/latin-400.css";
import "@fontsource/geist-sans/latin-500.css";
import "@fontsource/geist-sans/latin-600.css";
import "@fontsource/geist-mono/latin-400.css";
import "@fontsource/geist-mono/latin-500.css";
import { Navigate, RouterProvider, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { AuthProvider, useAuth } from "./auth";
import { ThemeProvider } from "./theme";
import { I18nProvider } from "./i18n";
import { Layout } from "./components/Layout";
import { ErrorBoundary, RouteError } from "./components/ErrorBoundary";
import { Dashboard } from "./pages/Dashboard";
import { RoutesPage } from "./pages/RoutesPage";
import { KeysPage } from "./pages/KeysPage";
import { ProvidersPage } from "./pages/ProvidersPage";
import { McpPage } from "./pages/McpPage";
import { McpAnalyticsPage } from "./pages/McpAnalyticsPage";
import { McpConfigurationPage } from "./pages/McpConfigurationPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ConfigurationPage } from "./pages/ConfigurationPage";
import { AccessPage } from "./pages/AccessPage";
import { DeletedPage } from "./pages/DeletedPage";
import { ToastProvider } from "./components/Toast";
import { UsagePage } from "./pages/UsagePage";
import { AuditPage } from "./pages/AuditPage";
import { IpAccessPage } from "./pages/IpAccessPage";
import { EndUsersPage } from "./pages/EndUsersPage";
import { UsersPage } from "./pages/UsersPage";
import { SecurityPage } from "./pages/SecurityPage";
import { consumeSessionFragment } from "./api";
import { Button } from "@heroui/react";
import { auditSearch, dashboardSearch, usageSearch } from "./lib/search";
import "./styles/hero.css";

// The GitHub callback lands here with #session=…; take it before the router snapshots
// window.location, which would otherwise put the fragment back in the address bar.
consumeSessionFragment();

/**
 * The GitHub callback's console URL points at /login, so a signed-in operator can land
 * here with a live session. Send them to the dashboard instead of drawing the form on
 * top of the shell. Unknown means the auth bootstrap is still running: render nothing,
 * because Layout already shows the sign-in screen when the tab really is signed out.
 */
function LoginRoute() {
  const { mode } = useAuth();
  if (mode === "unknown") return null;
  return <Navigate to="/" replace />;
}

function NotFound() {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-separator bg-surface p-6 text-surface-foreground">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-2xl font-semibold tracking-tight text-foreground">Page not found</h1>
        <p className="m-0 text-sm text-muted">That address is not part of the console.</p>
      </div>
      <div>
        <Button onPress={() => window.location.assign("/")}>
          Back to dashboard
        </Button>
      </div>
    </div>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <ErrorBoundary>
      <I18nProvider>
        <ThemeProvider>
          <AuthProvider>
            <ToastProvider>
              <Layout />
            </ToastProvider>
          </AuthProvider>
        </ThemeProvider>
      </I18nProvider>
    </ErrorBoundary>
  ),
  notFoundComponent: NotFound,
  errorComponent: RouteError,
});

const routes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    validateSearch: dashboardSearch,
    component: Dashboard,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/usage",
    validateSearch: usageSearch,
    component: UsagePage,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/end-users", component: EndUsersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/users", component: UsersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/security", component: SecurityPage }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/audit",
    validateSearch: auditSearch,
    component: AuditPage,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/ip-access", component: IpAccessPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/routes", component: RoutesPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/keys", component: KeysPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/providers", component: ProvidersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/mcp", component: McpPage }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/mcp/analytics",
    component: McpAnalyticsPage,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/mcp/configuration",
    component: McpConfigurationPage,
  }),
  createRoute({ getParentRoute: () => rootRoute, path: "/configuration", component: ConfigurationPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/access", component: AccessPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/trash", component: DeletedPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/login", component: LoginRoute }),
];

const router = createRouter({
  routeTree: rootRoute.addChildren(routes),
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
