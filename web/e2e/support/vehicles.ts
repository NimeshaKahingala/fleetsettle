import type { Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson, mockVehicleOverviewSections } from "./mocks.js";

const TYPES = ["Bus", "Car", "Van"];
const ARRANGEMENTS = ["B", "A", "C"];

export const vehicle = (n: number) => ({
  id: `v${n.toString()}`,
  registration: `WP CAB-${(1000 + n).toString()}`,
  vehicleType: TYPES[(n - 1) % 3],
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: ARRANGEMENTS[(n - 1) % 3],
});

export const LOAN = {
  id: "11111111-1111-4111-8111-111111111111",
  vehicleId: "v1",
  lender: "People's Leasing",
  liabilityOwnerUserId: null,
  principalMinor: "100000000",
  totalRepayableMinor: "124000000",
  termMonths: 24,
  monthlyPaymentMinor: "5000000",
  paymentDay: null,
  amortisationMethod: "flat",
  downPaymentMinor: null,
  downPaymentByUserId: null,
  startedOn: "2026-03-01",
  closedOn: null,
  remainingToPayMinor: "99000000",
  behindByMinor: "4500000",
};

const LOAN_PAYMENT = {
  id: "22222222-2222-4222-8222-222222222222",
  loanId: LOAN.id,
  amountMinor: "5000000",
  paidOn: "2026-08-12",
  isSettlement: false,
  waivedMinor: "0",
  note: null,
  voidedAt: null,
  voidedReason: null,
  replacesId: null,
};

/**
 * A fleet long enough that the list has to scroll. The first vehicle has
 * every section its overview can show; the others have none. A posted loan
 * payment is kept, so a test can see the section refetch after saving one.
 */
export async function mockVehicles(page: Page): Promise<void> {
  const fleet = Array.from({ length: 12 }, (_, i) => vehicle(i + 1));
  const payments = [LOAN_PAYMENT];

  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/vehicle", 200, fleet);
  for (const one of fleet) {
    await mockVehicleOverviewSections(page, one.id);
    await mockJson(page, `**/api/vehicle/${one.id}`, 200, one);
  }

  const first = "**/api/vehicle/v1";
  await mockJson(page, `${first}/document`, 200, [
    { docType: "insurance", expiryDate: "2027-01-30" },
    { docType: "revenue_licence", expiryDate: "2027-02-15", reference: "RL-1" },
  ]);
  await mockJson(page, `${first}/daily-lease`, 200, [
    {
      id: "dl1",
      effectiveFrom: "2026-06-01",
      effectiveTo: null,
      dailyLeaseAmountMinor: "450000",
      amounts: [
        { dailyLeaseAmountMinor: "450000", effectiveFrom: "2026-06-01", effectiveTo: null },
      ],
      driverId: "d1",
      driverName: "Sunil Perera",
    },
  ]);
  await mockJson(page, "**/api/daily-lease/dl1/exception", 200, []);
  await mockJson(page, `${first}/incident`, 200, [
    { id: "i1", vehicleId: "v1", occurredOn: "2026-11-02", description: "Mirror", status: "open" },
  ]);
  await mockJson(page, `${first}/loan`, 200, [LOAN]);
  await page.route(`**/api/vehicle-loan/${LOAN.id}/payment`, async (route) => {
    if (route.request().method() === "POST") {
      const sent = route.request().postDataJSON() as { amountMinor: string; paidOn: string };
      payments.push({ ...LOAN_PAYMENT, ...sent, id: "33333333-3333-4333-8333-333333333333" });
      await route.fulfill({ status: 201, json: payments.at(-1) });
      return;
    }
    await route.fulfill({ status: 200, json: payments });
  });
}
