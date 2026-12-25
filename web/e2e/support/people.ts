import type { Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./mocks.js";

const driver = (n: number) => ({
  id: `d${n.toString()}`,
  name: n === 2 ? "Wickramasinghe Arachchige Sunil Perera" : `Driver ${n.toString()}`,
  mobile: "0771234567",
  driverDayFeeMinor: null,
  driverTripFeeMinor: null,
  licenceExpiry: null,
});
const customer = (n: number) => ({
  id: `c${n.toString()}`,
  customerType: "organisation",
  name: `Customer ${n.toString()}`,
  nic: null,
  registrationNo: null,
  contactPerson: null,
  mobile: null,
  address: null,
});

const DRIVERS = Array.from({ length: 9 }, (_, i) => driver(i + 1));
const CUSTOMERS = Array.from({ length: 5 }, (_, i) => customer(i + 1));

const DRIVER_VIEW = {
  owedToUsMinor: "750000",
  owedByUsMinor: "0",
  days: [],
  trips: [],
  advances: ["2026-12-01", "2026-12-08", "2026-12-15"].map((issuedOn, i) => ({
    id: `a${i.toString()}`,
    issuedOn,
    amountMinor: "250000",
    status: "open",
  })),
  offsets: [],
  deposit: null,
  owedToUsObligations: [],
};

/** A business with enough people that the list has to scroll. */
export async function mockPeople(page: Page): Promise<void> {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/driver", 200, DRIVERS);
  await mockJson(page, "**/api/customer", 200, CUSTOMERS);
  await mockJson(page, /\/api\/write-off\?/, 200, []);
  for (const person of DRIVERS) {
    const url = `**/api/driver/${person.id}`;
    await mockJson(page, url, 200, person);
    await mockJson(page, `${url}/balances`, 200, {
      driverId: person.id,
      owedToUsMinor: DRIVER_VIEW.owedToUsMinor,
      owedByUsMinor: DRIVER_VIEW.owedByUsMinor,
    });
    await mockJson(page, `${url}/view?*`, 200, DRIVER_VIEW);
  }
  for (const person of CUSTOMERS) {
    const url = `**/api/customer/${person.id}`;
    await mockJson(page, url, 200, person);
    for (const part of ["obligation", "payment", "deposit"]) {
      await mockJson(page, `${url}/${part}`, 200, []);
    }
  }
}
