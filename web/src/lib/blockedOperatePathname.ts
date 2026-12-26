import type { MeRole } from "@fleetsettle/shared/schemas";
import { can, type Capability } from "./capabilities.js";

/**
 * GAP-255: the addresses Operate hosts for some of its roles only, and the
 * capability each one needs — the one the server enforces on the read the
 * screen is for. Review is `managePartnerCapital` (`GET /api/partner/:id`),
 * as More's "My share" row already is; each of the four reports is
 * `viewOwnerOnlyReports`, as its card in the catalogue already is.
 */
function neededCapability(pathname: string): Capability | undefined {
  if (pathname === "/review" || pathname.startsWith("/review/")) return "managePartnerCapital";
  switch (pathname) {
    case "/reports/goodwill":
    case "/reports/utilisation":
    case "/reports/vehicle-year":
    case "/reports/export":
      return "viewOwnerOnlyReports";
    default:
      return undefined;
  }
}

/**
 * The paths an Operate role must never host under Operate chrome; the person
 * is sent to Home instead.
 *
 * GAP-154: `/me` is the linked driver's own-data shell and `/admin/*` is the
 * platform admin shell; either one mounting inside Operate would render a
 * screen whose data reads assume a different shell entirely. GAP-255 adds the
 * owners' screens, for a manager.
 *
 * Both `FirstRunGate` (which blocks the render before those screens mount) and
 * `OperateLayout` (which redirects to `/`) have to agree on the list, so it
 * lives here rather than being spelled out twice — the two copies agreed on
 * the day they were written, which is the only day a duplicated predicate
 * ever does.
 *
 * Takes the address in lower case with no trailing slash (`useShellPathname`),
 * or a route's own pattern. Convenience, not the boundary: the server refuses
 * the same reads (`lib/capabilities.ts`).
 */
export function isBlockedOperatePathname(pathname: string, role: MeRole): boolean {
  if (pathname === "/me" || pathname === "/admin" || pathname.startsWith("/admin/")) return true;
  const capability = neededCapability(pathname);
  return capability !== undefined && !can(role, capability);
}
