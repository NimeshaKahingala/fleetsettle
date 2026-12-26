import { EmptyState } from "../components/EmptyState.js";
import { Screen } from "../design/primitives/Screen.js";
import { useLeaveAddress } from "./useLeaveAddress.js";

/**
 * GAP-256: what a person sees when a route throws. Without it the router draws
 * its own "Something went wrong! Show Error". The router and React both log
 * the error, so nothing is hidden from a developer by not printing it here.
 */
export function RouteErrorScreen() {
  const leave = useLeaveAddress();
  return (
    <Screen title="Something went wrong" onBack={leave}>
      <div role="alert">
        <EmptyState
          message="This page couldn't be opened."
          action={{ label: "Try again", onClick: () => window.location.reload() }}
        />
      </div>
    </Screen>
  );
}
