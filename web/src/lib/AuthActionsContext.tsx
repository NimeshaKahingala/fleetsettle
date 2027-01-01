import type { QueryClient } from "@tanstack/react-query";
import { createContext, Fragment, useContext, useState } from "react";
import { leaveScreen } from "./entryOnScreen.js";
import { noteLostEntries } from "./heldEntries.js";
import { clearSelectedBusinessId } from "./storage.js";

export interface AuthActions {
  /**
   * Clears the query cache before the underlying sign-out call, never after
   * — the call is a real navigation in real auth mode, so anything queued
   * behind it would never run. TanStack Query holds one person's money on
   * screen; the next sign-in on the same device must not paint it before
   * the first fetch returns (GAP-40's trap).
   *
   * Decision 25: also clears the stored business selection, here and only
   * here — this is the one path both `auth-asgardeo.ts`'s and
   * `auth-stub.ts`'s `signOut` route through, so neither can forget it.
   * **Not** `AuthGate.tsx`: that fires on every unauthenticated render,
   * including a transient token refresh, and would wipe the selection out
   * from under a still-live session.
   *
   * GAP-347: clearing also discards the entries this page still holds.
   * `entriesAgreed` says the person was shown the waiting ones and chose that.
   * Without it, as when a lapsed session is signed in again, they are noted
   * first, and the next sign-in says so.
   */
  signOut: (options?: { entriesAgreed: boolean }) => Promise<void>;
}

const AuthActionsContext = createContext<AuthActions | null>(null);

/**
 * Mirrors `ApiContext.tsx`'s shape: the composition root (`main.tsx`) builds
 * the one real `signOut` function — stub or Asgardeo, decided once, the same
 * way `getToken` is — and every screen reaches it through this rather than
 * importing the SDK or the stub directly.
 */
export function AuthActionsProvider({
  queryClient,
  rawSignOut,
  children,
}: {
  queryClient: QueryClient;
  rawSignOut: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [visitor, setVisitor] = useState({ number: 0, leaving: false });
  const signOut: AuthActions["signOut"] = async ({ entriesAgreed } = { entriesAgreed: false }) => {
    // M-28: what one person typed, or a sheet kept open for it, is not for the
    // next. The screen goes at once and, if the page is still here afterwards,
    // starts again with nothing of theirs.
    setVisitor(({ number }) => ({ number, leaving: true }));
    // Nor does what they entered, or an answer of theirs still to come, count
    // as the next one's: it would keep the figures up when that session ends.
    leaveScreen();
    noteLostEntries(queryClient, entriesAgreed);
    queryClient.clear();
    clearSelectedBusinessId();
    try {
      await rawSignOut();
    } finally {
      setVisitor(({ number }) => ({ number: number + 1, leaving: false }));
    }
  };
  return (
    <AuthActionsContext.Provider value={{ signOut }}>
      {visitor.leaving ? (
        <p role="status" className="p-4 text-body-sm text-ink-muted">
          One moment…
        </p>
      ) : (
        <Fragment key={visitor.number}>{children}</Fragment>
      )}
    </AuthActionsContext.Provider>
  );
}

export function useAuthActions(): AuthActions {
  const actions = useContext(AuthActionsContext);
  if (!actions)
    throw new Error(
      "useAuthActions() called outside an AuthActionsProvider — is the app root missing it?",
    );
  return actions;
}
