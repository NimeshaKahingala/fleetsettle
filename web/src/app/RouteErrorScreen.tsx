import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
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
  const router = useRouter();
  const queryClient = useQueryClient();
  /**
   * Not a page reload: photos still uploading live only in memory
   * (`attachmentUploader`). The failed screen has unmounted, so its reads are
   * the inactive ones; an answer it could not draw has to go, or the retry
   * would draw the same one again. Reloading the route clears the router's
   * error boundary.
   */
  const retry = () => {
    queryClient.removeQueries({ type: "inactive" });
    void router.invalidate();
  };
  return (
    <Screen title="Something went wrong" onBack={leave}>
      <div role="alert">
        <EmptyState
          message="This page couldn't be opened."
          action={{ label: "Try again", onClick: retry }}
        />
      </div>
    </Screen>
  );
}
