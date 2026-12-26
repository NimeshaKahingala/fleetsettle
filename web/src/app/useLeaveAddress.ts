import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";

/**
 * Back for a screen that can be opened straight from a typed or shared
 * address: there may be nothing behind it in this tab, and then Back would do
 * nothing or leave the app. `"/"` suits every shell — each one sends it on to
 * its own landing screen.
 */
export function useLeaveAddress(fallback: "/" | "/review/vehicles" = "/"): () => void {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();
  return () => {
    if (canGoBack) router.history.back();
    else void navigate({ to: fallback, replace: true });
  };
}
