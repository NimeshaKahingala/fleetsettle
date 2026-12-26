import type { Page } from "@playwright/test";
import type {
  DepositResponse,
  DriverResponse,
  DriverViewDeposit,
  DriverViewDepositMovement,
  DriverViewResponse,
} from "@fleetsettle/shared/schemas";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./mocks.js";

const SUNIL: DriverResponse = {
  id: "d1",
  name: "Sunil Perera",
  mobile: null,
  driverDayFeeMinor: null,
  driverTripFeeMinor: null,
  licenceExpiry: null,
};

/** Rs 2,500 held by driver `d1`. */
export function heldDeposit(movements: DriverViewDepositMovement[] = []): DriverViewDeposit {
  return { id: "dep1", status: "held", heldMinor: "250000", movements };
}

/** That deposit as a write on it returns it. */
export function depositAfterMovement(heldMinor: string) {
  return {
    id: "dep1",
    partyType: "driver",
    partyCustomerId: null,
    partyDriverId: SUNIL.id,
    status: "held",
    heldMinor,
    movementId: "m1",
    movementReplacesId: null,
  } satisfies DepositResponse;
}

/** Every read driver `d1`'s detail screen makes. The balances are the view's own two figures. */
export async function mockDriverDetail(
  page: Page,
  overrides: Partial<DriverViewResponse>,
): Promise<void> {
  const view: DriverViewResponse = {
    owedToUsMinor: "0",
    owedByUsMinor: "0",
    days: [],
    trips: [],
    advances: [],
    offsets: [],
    deposit: null,
    owedToUsObligations: [],
    ...overrides,
  };
  const { owedToUsMinor, owedByUsMinor } = view;
  const balances = { driverId: SUNIL.id, owedToUsMinor, owedByUsMinor };
  const reads: [string | RegExp, unknown][] = [
    ["**/api/me", ME_OPERATE],
    ["**/api/session", SESSION_OPERATE],
    ["**/api/driver/d1", SUNIL],
    ["**/api/driver/d1/balances", balances],
    [/\/api\/driver\/d1\/view\?/, view],
    [/\/api\/write-off\?/, []],
  ];
  for (const [url, body] of reads) await mockJson(page, url, 200, body);
}
