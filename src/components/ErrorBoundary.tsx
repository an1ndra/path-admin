import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@heroui/react";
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
    <div className="flex flex-col gap-4 rounded-2xl border border-separator bg-surface p-6 text-surface-foreground" role="alert">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-2xl font-medium  text-foreground">{t("This page could not render")}</h1>
        <p className="m-0 max-w-2xl text-sm leading-relaxed text-muted">
          The gateway answered in a shape this build did not expect, or a component threw.
          The rest of the console still works.
        </p>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        {reset ? <Button onPress={reset}>{t("Try again")}</Button> : null}
        <Button variant="secondary" onPress={() => window.location.assign("/")}>
          Back to dashboard
        </Button>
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
        <div className="flex flex-col gap-4 rounded-2xl border border-separator bg-surface p-6 text-surface-foreground" role="alert">
          <div className="flex flex-col gap-1.5">
            <h1 className="m-0 text-2xl font-medium  text-foreground">{translate("The console hit an error")}</h1>
            <p className="m-0 max-w-2xl text-sm leading-relaxed text-muted">{translate("Reloading usually clears it. Nothing was changed on the gateway.")}</p>
          </div>
          <ErrorNote error={this.state.error} />
          <div className="flex flex-wrap gap-2">
            <Button onPress={() => this.setState({ error: null })}>{translate("Try again")}</Button>
            <Button variant="secondary" onPress={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
