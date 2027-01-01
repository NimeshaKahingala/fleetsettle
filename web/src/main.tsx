import { AuthProvider } from "@asgardeo/auth-react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.js";
import { AuthGate } from "./app/AuthGate.js";
import { createAppRouteTree } from "./app/router.js";
import { createApiClient } from "./lib/api.js";
import { watchForUpdates } from "./lib/appUpdate.js";
import {
  asgardeoConfig,
  createAsgardeoSignOutGetter,
  createAsgardeoTokenGetter,
} from "./lib/auth-asgardeo.js";
import { createStubSignOut, createStubTokenGetter, isStubAuthEnabled } from "./lib/auth-stub.js";
import { leaveScreen, watchEntryFields } from "./lib/entryOnScreen.js";
import { watchLostEntries } from "./lib/heldEntries.js";
import { createAppQueryClient } from "./lib/queryClient.js";
import { businessIdToSend } from "./lib/savedUnder.js";
import "./design/tokens.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");

const apiBaseUrl = (import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "";

// §12.1: "the token getter is injected rather than imported, so the API
// layer never depends on the auth SDK directly" — which is what made
// swapping the stub for the real Asgardeo getter a change to this file
// alone, touching no screen and no query.
const stubbed = isStubAuthEnabled();
const getToken = stubbed ? createStubTokenGetter() : createAsgardeoTokenGetter();
const signOut = stubbed ? createStubSignOut() : createAsgardeoSignOutGetter();

watchForUpdates();
watchEntryFields();

const apiClient = createApiClient(apiBaseUrl, getToken, businessIdToSend);
const queryClient = createAppQueryClient(() => apiClient.get("/api/session"));
watchLostEntries(queryClient);
const router = createAppRouteTree();
router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
  if (pathChanged) leaveScreen();
});
const app = (
  <App router={router} queryClient={queryClient} apiClient={apiClient} signOut={signOut} />
);

// The stub path renders no AuthProvider at all, rather than an AuthProvider in
// a disabled mode: `npm run dev` and the e2e suite must not reach Asgardeo, and
// the surest way to guarantee that is for the SDK to have no instance to reach
// it with. `isStubAuthEnabled` is an explicit VITE_AUTH_MODE=stub and never
// `import.meta.env.DEV` — auth-stub.ts records why.
createRoot(root).render(
  <StrictMode>
    {stubbed ? (
      app
    ) : (
      <AuthProvider config={asgardeoConfig(window.location.origin)}>
        <AuthGate>{app}</AuthGate>
      </AuthProvider>
    )}
  </StrictMode>,
);
