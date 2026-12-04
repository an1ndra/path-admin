import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { AuthProvider } from "./auth";
import { ThemeProvider } from "./theme";
import { I18nProvider } from "./i18n";
import { Layout } from "./components/Layout";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { RoutesPage } from "./pages/RoutesPage";
import { KeysPage } from "./pages/KeysPage";
import { ProvidersPage } from "./pages/ProvidersPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ConfigurationPage } from "./pages/ConfigurationPage";
import { AccessPage } from "./pages/AccessPage";
import { UsagePage } from "./pages/UsagePage";
import { AuditPage } from "./pages/AuditPage";
import { IpAccessPage } from "./pages/IpAccessPage";
import { EndUsersPage } from "./pages/EndUsersPage";
import { UsersPage } from "./pages/UsersPage";
import { SecurityPage } from "./pages/SecurityPage";
import { consumeSessionFragment } from "./api";
import "./styles.css";

// The GitHub callback lands here with #session=…; take it before the router snapshots
// window.location, which would otherwise put the fragment back in the address bar.
consumeSessionFragment();

const rootRoute = createRootRoute({
  component: () => (
    <I18nProvider>
      <ThemeProvider>
        <AuthProvider>
          <Layout />
        </AuthProvider>
      </ThemeProvider>
    </I18nProvider>
  ),
});

const routes = [
  createRoute({ getParentRoute: () => rootRoute, path: "/", component: Dashboard }),
  createRoute({ getParentRoute: () => rootRoute, path: "/usage", component: UsagePage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/end-users", component: EndUsersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/users", component: UsersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/security", component: SecurityPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/audit", component: AuditPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/ip-access", component: IpAccessPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/routes", component: RoutesPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/keys", component: KeysPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/providers", component: ProvidersPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/configuration", component: ConfigurationPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/access", component: AccessPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: "/login", component: Login }),
];

const router = createRouter({ routeTree: rootRoute.addChildren(routes) });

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
