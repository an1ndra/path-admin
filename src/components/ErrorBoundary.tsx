import { Component, type ErrorInfo, type ReactNode } from "react";
import { translate, useI18n } from "../i18n";
import { ErrorNote } from "./ErrorNote";

/**
 * The router's error slot. A page that throws renders this instead of blanking the
 * whole console: the operator keeps the sidebar, gets the real error, and can retry
 * or go back to the dashboard.
 */
export function RouteError({
  error,
  reset,
}: {
  error: unknown;
  reset?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="page-error" role="alert">
      <div className="page-error-head">
        <h1>{t("This page could not render")}</h1>
        <p className="page-sub">
          The gateway answered in a shape this build did not expect, or a component threw.
          The rest of the console still works.
        </p>
      </div>
      <ErrorNote error={error} />
      <div className="page-error-actions">
        {reset ? (
          <button type="button" className="primary" onClick={reset}>
            {t("Try again")}
          </button>
        ) : null}
        <button type="button" className="ghost" onClick={() => window.location.assign("/")}>
          Back to dashboard
        </button>
      </div>
    </div>
  );
}

/**
 * Catches render errors outside the router (the shell itself, providers, dialogs)
 * so a single bad component cannot leave a white screen with no way out.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the component stack in the console for a bug report; the UI stays readable.
    console.error("Console render failed", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page-error" role="alert">
          <div className="page-error-head">
            <h1>{translate("The console hit an error")}</h1>
            <p className="page-sub">{translate("Reloading usually clears it. Nothing was changed on the gateway.")}</p>
          </div>
          <ErrorNote error={this.state.error} />
          <div className="page-error-actions">
            <button type="button" className="primary" onClick={() => this.setState({ error: null })}>
              {translate("Try again")}
            </button>
            <button type="button" className="ghost" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
