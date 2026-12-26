import { EmptyState } from "../components/EmptyState.js";
import { Screen } from "../design/primitives/Screen.js";
import { useLeaveAddress } from "./useLeaveAddress.js";

/** GAP-257: an address whose record id cannot be one. Same words as a record the server cannot find, and no request is sent to find out. */
export function RecordNotFoundScreen() {
  const leave = useLeaveAddress();
  return (
    <Screen title="Not found" onBack={leave}>
      <EmptyState
        message="This record isn't here any more."
        detail="The address may be cut short or mistyped."
      />
    </Screen>
  );
}
