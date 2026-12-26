import type {
  AccountingPeriodListRow,
  MeResponse,
  OverheadsResponse,
  PartnerSummaryResponse,
  VehicleMonthResponse,
} from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReviewThisMonthScreen } from "./ReviewThisMonthScreen.js";

const me: MeResponse = { userId: "u1", businessId: "b1", role: "owner" };

const periods: AccountingPeriodListRow[] = [
  {
    id: "p-jul",
    periodStart: "2026-07-01",
    periodEnd: "2026-07-31",
    status: "open",
    closedAt: null,
  },
];

const currentReport: VehicleMonthResponse = {
  period: { id: "p-jul", periodStart: "2026-07-01", periodEnd: "2026-07-31" },
  vehicles: [
    {
      vehicleId: "v1",
      registration: "NB-1234",
      earnedMinor: "18000000",
      costsMinor: "4600000",
      profitMinor: "13400000",
      noEntriesYet: false,
      ownerShares: [
        { userId: "u1", displayName: "Me", shareBp: 10000, profitShareMinor: "13400000" },
      ],
    },
  ],
};

const overheads: OverheadsResponse = { totalMinor: "200000" };
const partner: PartnerSummaryResponse = {
  userId: "u1",
  displayName: "Me",
  period: { id: "p-jul", periodStart: "2026-07-01", periodEnd: "2026-07-31" },
  putIn: { contributionsMinor: "0", outOfPocketMinor: "0" },
  takenOut: { payoutsMinor: "0", settlementsMinor: "0" },
  earned: { profitShareMinor: "13400000", managementFeeMinor: "0" },
  holdingMinor: "0",
  balanceMinor: "13400000",
};

test("first period: no predecessor, so the delta line is omitted entirely — and the golden vehicle-month figure reproduces", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    if (path.startsWith("/api/reports/vehicle-month")) return Promise.resolve(currentReport);
    if (path.startsWith("/api/reports/overheads")) return Promise.resolve(overheads);
    if (path === "/api/home/paperwork-warnings") return Promise.resolve([]);
    if (path === "/api/partner/u1") return Promise.resolve(partner);
    return Promise.resolve([]);
  });

  renderWithProviders(
    <ReviewThisMonthScreen onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    me,
  );

  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
  expect(screen.getAllByText("Rs 134,000")).not.toHaveLength(0);
  expect(screen.queryByText(/vs last month/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Compare with/ })).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("group", { name: "NB-1234, month by month" })).getAllByLabelText(
      "Not available: no earlier month",
    ),
  ).toHaveLength(4);
  expect(await screen.findAllByText("Overheads (no vehicle)")).not.toHaveLength(0);
  expect(screen.getAllByText("Rs 2,000")).not.toHaveLength(0);
  expect(await screen.findByText("What I'm owed")).toBeInTheDocument();
});

test("a vehicle's paperwork warning shows the doc type's plain-English label, never the raw code", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    if (path.startsWith("/api/reports/vehicle-month")) return Promise.resolve(currentReport);
    if (path.startsWith("/api/reports/overheads")) return Promise.resolve(overheads);
    if (path === "/api/home/paperwork-warnings") {
      return Promise.resolve([
        {
          subjectType: "vehicle",
          subjectId: "v1",
          subjectLabel: "NB-1234",
          docType: "revenue_licence",
          expiryDate: "2026-09-01",
          isExpired: false,
        },
      ]);
    }
    if (path === "/api/partner/u1") return Promise.resolve(partner);
    return Promise.resolve([]);
  });

  renderWithProviders(
    <ReviewThisMonthScreen onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    me,
  );

  expect(await screen.findByText(/Revenue licence expires/)).toBeInTheDocument();
  expect(screen.queryByText(/revenue_licence/)).not.toBeInTheDocument();
});

test("GAP-153/F-5: can render a Back affordance when opened from Operate's More hub", async () => {
  const user = userEvent.setup();
  const onBack = vi.fn();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    if (path.startsWith("/api/reports/vehicle-month")) return Promise.resolve(currentReport);
    if (path.startsWith("/api/reports/overheads")) return Promise.resolve(overheads);
    if (path === "/api/home/paperwork-warnings") return Promise.resolve([]);
    if (path === "/api/partner/u1") return Promise.resolve(partner);
    return Promise.resolve([]);
  });

  renderWithProviders(
    <ReviewThisMonthScreen onBack={onBack} onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    me,
  );

  await user.click(await screen.findByRole("button", { name: "Back" }));

  expect(onBack).toHaveBeenCalledTimes(1);
});

test("GAP-101/F2: a failed vehicle-month read blocks the screen with a failure notice, never an eternal spinner", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    if (path.startsWith("/api/reports/vehicle-month")) {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    return Promise.resolve([]);
  });

  renderWithProviders(
    <ReviewThisMonthScreen onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    me,
  );

  expect(await screen.findByText("Something went wrong loading this month.")).toBeInTheDocument();
  expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
});

test("GAP-101: overheads and 'What I'm owed' each fail in place — a failed secondary read doesn't silently vanish, and doesn't block the vehicles that did load", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    if (path.startsWith("/api/reports/vehicle-month")) return Promise.resolve(currentReport);
    if (path.startsWith("/api/reports/overheads")) {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    if (path === "/api/home/paperwork-warnings") return Promise.resolve([]);
    if (path === "/api/partner/u1") {
      return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
    }
    return Promise.resolve([]);
  });

  renderWithProviders(
    <ReviewThisMonthScreen onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    me,
  );

  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
  expect(await screen.findByText("Something went wrong loading overheads.")).toBeInTheDocument();
  expect(
    await screen.findByText("Something went wrong loading what you're owed."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Overheads (no vehicle)")).not.toBeInTheDocument();
  expect(screen.queryByText("What I'm owed")).not.toBeInTheDocument();
});

const juneReport: VehicleMonthResponse = {
  period: { id: "p-jun", periodStart: "2026-06-01", periodEnd: "2026-06-30" },
  vehicles: [
    {
      vehicleId: "v1",
      registration: "NB-1234",
      earnedMinor: "16000000",
      costsMinor: "5000000",
      profitMinor: "11000000",
      noEntriesYet: false,
      ownerShares: [
        { userId: "u1", displayName: "Me", shareBp: 10000, profitShareMinor: "11000000" },
      ],
      lateFacts: [
        {
          id: "late-jun",
          line: "entry",
          label: "Fuel",
          amountMinor: "300000",
          sign: "cost",
          belongsToPeriodStart: "2026-05-01",
        },
      ],
    },
  ],
};

const twoPeriods: AccountingPeriodListRow[] = [
  ...periods,
  {
    id: "p-jun",
    periodStart: "2026-06-01",
    periodEnd: "2026-06-30",
    status: "closed",
    closedAt: "2026-07-01T00:00:00Z",
  },
];

function renderTwoMonths({
  role = me.role,
  julyReport = currentReport,
  june = () => Promise.resolve(juneReport),
  july = "open",
}: {
  julyReport?: VehicleMonthResponse;
  july?: "open" | "closed";
  june?: () => Promise<VehicleMonthResponse>;
  role?: MeResponse["role"];
} = {}) {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") {
      return Promise.resolve(
        twoPeriods.map((p) => (p.id === "p-jul" ? { ...p, status: july } : p)),
      );
    }
    if (path === "/api/reports/vehicle-month?periodId=p-jul") return Promise.resolve(julyReport);
    if (path === "/api/reports/vehicle-month?periodId=p-jun") return june();
    if (path === "/api/reports/overheads?periodId=p-jul") return Promise.resolve(overheads);
    if (path === "/api/reports/overheads?periodId=p-jun") {
      return Promise.resolve({ totalMinor: "0" });
    }
    if (path === "/api/partner/u1") return Promise.resolve(partner);
    return Promise.resolve([]);
  });
  renderWithProviders(
    <ReviewThisMonthScreen onSelectVehicle={() => {}} onSelectMyMoney={() => {}} />,
    { get },
    undefined,
    { ...me, role },
  );
}

test("M-49: this month beside last month, for the whole fleet, each vehicle and the overheads", async () => {
  renderTwoMonths();
  const vehicle = await screen.findByRole("group", { name: "NB-1234, month by month" });
  expect(await within(vehicle).findByText("Rs 160,000")).toBeInTheDocument();
  expect(within(vehicle).getAllByText(/22% · Rs 24,000 more/)).toHaveLength(2);
  expect(within(vehicle).getByText(/8% · Rs 4,000 less/)).toBeInTheDocument();
  expect(within(vehicle).getAllByTestId("amount-bar")).toHaveLength(8);

  const fleet = screen.getByRole("group", { name: "All vehicles, month by month" });
  expect(within(fleet).getByText("Rs 160,000")).toBeInTheDocument();
  // A total over several vehicles is on no vehicle's scale, so it draws no bar.
  expect(within(fleet).queryByTestId("amount-bar")).not.toBeInTheDocument();

  // Last month's overheads were a real zero: shown, with no percentage of it.
  const overheadsGroup = screen.getByRole("group", { name: "Overheads, month by month" });
  expect(await within(overheadsGroup).findByText("Rs 0")).toBeInTheDocument();
  expect(within(overheadsGroup).getByText("Rs 2,000 more")).toBeInTheDocument();
});

test("M-49: a phone opens the comparison with a button naming the month", async () => {
  const user = userEvent.setup();
  renderTwoMonths();
  const button = await screen.findByRole("button", { name: "Compare with June 2026" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  await user.click(button);
  expect(screen.getByRole("button", { name: "Hide June 2026" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("F-8.1: late entries keep their 'Belongs to' label, in both months", async () => {
  const [vehicle] = currentReport.vehicles;
  if (vehicle === undefined) throw new Error("fixture has a vehicle");
  renderTwoMonths({
    julyReport: {
      ...currentReport,
      vehicles: [
        {
          ...vehicle,
          lateFacts: [
            {
              id: "late-jul",
              line: "entry",
              label: "Repairs",
              amountMinor: "450000",
              sign: "cost",
              belongsToPeriodStart: "2026-06-01",
            },
          ],
        },
      ],
    },
  });
  expect(await screen.findByText("Belongs to June 2026")).toBeInTheDocument();
  expect(screen.getByText("Spent · Repairs")).toBeInTheDocument();
  expect(await screen.findByText("Belongs to May 2026")).toBeInTheDocument();
  expect(screen.getByText("Recorded in June 2026")).toBeInTheDocument();
  // Once per month's list, beside the totals each belongs to.
  expect(screen.getAllByText("The figures above already allow for these")).toHaveLength(2);
});

test("GAP-251: a vehicle that joined this month has no last month, no change and no percentage; the business's own totals still compare", async () => {
  const [vehicle] = currentReport.vehicles;
  if (vehicle === undefined) throw new Error("fixture has a vehicle");
  renderTwoMonths({
    julyReport: {
      ...currentReport,
      vehicles: [vehicle, { ...vehicle, vehicleId: "v2", registration: "CAR-5678" }],
    },
  });
  const joined = await screen.findByRole("group", { name: "CAR-5678, month by month" });
  expect(
    await within(joined).findAllByLabelText("Not available: not in the fleet yet"),
  ).toHaveLength(4);
  expect(within(joined).getAllByLabelText("Not available: can't compare")).toHaveLength(4);
  expect(within(joined).queryByText(/%|Rs 0/)).not.toBeInTheDocument();

  const fleet = screen.getByRole("group", { name: "All vehicles, month by month" });
  expect(within(fleet).getByText("Rs 160,000")).toBeInTheDocument();
  expect(within(fleet).queryByLabelText(/Not available/)).not.toBeInTheDocument();
});

test("GAP-251: a vehicle with no entries yet is on the screen with the reason, and has nothing to compare", async () => {
  const [vehicle] = currentReport.vehicles;
  if (vehicle === undefined) throw new Error("fixture has a vehicle");
  const unused = {
    ...vehicle,
    vehicleId: "v9",
    registration: "NEW-1",
    earnedMinor: "0",
    costsMinor: "0",
    profitMinor: "0",
    ownerShares: [],
    noEntriesYet: true,
  };
  renderTwoMonths({ julyReport: { ...currentReport, vehicles: [unused, vehicle] } });
  const card = await screen.findByRole("button", { name: /NEW-1/ });
  expect(within(card).getByLabelText("Not available: no entries yet")).toBeInTheDocument();
  expect(card).not.toHaveTextContent("Rs");
  expect(screen.queryByRole("group", { name: "NEW-1, month by month" })).not.toBeInTheDocument();
  const fleet = screen.getByRole("group", { name: "All vehicles, month by month" });
  expect(await within(fleet).findByText("Rs 160,000")).toBeInTheDocument();
  expect(within(fleet).queryByLabelText(/Not available/)).not.toBeInTheDocument();
});

test("a manager newly given a vehicle (reached by typed address): it has no bar, no zero and no change, and the total refuses to compare", async () => {
  const [vehicle] = currentReport.vehicles;
  if (vehicle === undefined) throw new Error("fixture has a vehicle");
  renderTwoMonths({
    role: "manager",
    julyReport: {
      ...currentReport,
      vehicles: [vehicle, { ...vehicle, vehicleId: "v2", registration: "CAR-5678" }],
    },
  });
  const added = await screen.findByRole("group", { name: "CAR-5678, month by month" });
  expect(
    await within(added).findAllByLabelText("Not available: not in that month's report"),
  ).toHaveLength(4);
  expect(within(added).getAllByLabelText("Not available: can't compare")).toHaveLength(4);
  expect(within(added).getAllByTestId("amount-bar")).toHaveLength(4);
  expect(within(added).queryByText("Rs 0")).not.toBeInTheDocument();
  expect(within(added).queryByText(/%/)).not.toBeInTheDocument();

  const fleet = screen.getByRole("group", { name: "All vehicles, month by month" });
  expect(
    within(fleet).getAllByLabelText("Not available: different vehicles that month"),
  ).toHaveLength(4);
  expect(screen.queryByText(/^vs /)).not.toBeInTheDocument();
});

test("M-49: last month failing to load says so, and invents neither a figure nor a 'not available'", async () => {
  renderTwoMonths({
    june: () => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1")),
  });
  expect(await screen.findByText("Something went wrong loading last month.")).toBeInTheDocument();
  const vehicle = screen.getByRole("group", { name: "NB-1234, month by month" });
  expect(within(vehicle).getAllByTestId("amount-bar")).toHaveLength(4);
  expect(within(vehicle).queryByLabelText(/Not available/)).not.toBeInTheDocument();
  expect(screen.queryByText(/^vs /)).not.toBeInTheDocument();
});

/** The headline tile: its label, amount and change as one string. */
async function headline() {
  const label = await screen.findByText(/^My share this month/);
  await screen.findByRole("button", { name: "Compare with June 2026" });
  return label.parentElement;
}

function withShare(report: VehicleMonthResponse, share: string | null): VehicleMonthResponse {
  return {
    ...report,
    vehicles: report.vehicles.map((v) => ({
      ...v,
      ownerShares: [
        {
          userId: share === null ? "u2" : "u1",
          displayName: null,
          shareBp: 10000,
          profitShareMinor: share ?? "13400000",
        },
      ],
    })),
  };
}

test("M-49: while the month is open the headline says so, compares with a whole month in words, and takes no colour", async () => {
  renderTwoMonths({
    julyReport: withShare(currentReport, "1400000"),
    june: () => Promise.resolve(withShare(juneReport, "5650000")),
  });
  const change = await screen.findByText("vs all of June 2026");
  expect(await headline()).toHaveTextContent(
    "My share this month so farRs 14,00075%vs all of June 2026",
  );
  expect(change.parentElement?.querySelector(".lucide-arrow-down")).toBeInTheDocument();
  expect(change.parentElement).toHaveClass("text-ink-secondary");
  expect(change.parentElement).not.toHaveClass("text-serious-ink");
});

test.each([
  ["up", "11000000", "10000000", "10%", "text-good-ink"],
  ["down", "9000000", "10000000", "10%", "text-serious-ink"],
])(
  "a finished month's headline goes %s with its percentage and colour",
  async (direction, now, before, percent, colour) => {
    renderTwoMonths({
      july: "closed",
      julyReport: withShare(currentReport, now),
      june: () => Promise.resolve(withShare(juneReport, before)),
    });
    const change = (await screen.findByText("vs last month")).parentElement;
    expect(change).toHaveTextContent(`${percent}vs last month`);
    expect(change?.querySelector(`.lucide-arrow-${direction}`)).toBeInTheDocument();
    expect(change).toHaveClass(colour);
    expect(screen.queryByText(/so far$/)).not.toBeInTheDocument();
  },
);

test("equal shares: the headline and the panel both say no change, and neither draws an arrow", async () => {
  renderTwoMonths({ june: () => Promise.resolve(withShare(juneReport, "13400000")) });
  expect(await screen.findByText("No change vs all of June 2026")).toBeInTheDocument();
  const tile = await headline();
  expect(tile).not.toHaveTextContent("%");
  expect(tile?.querySelector("svg")).not.toBeInTheDocument();
});

test("no share held this month: the headline says so, like the panel, and never Rs 0 or a 100% fall", async () => {
  renderTwoMonths({
    julyReport: withShare(currentReport, null),
    june: () => Promise.resolve(withShare(juneReport, "50000")),
  });
  const tile = await headline();
  await screen.findAllByText("Rs 500");
  expect(tile).toHaveTextContent("no share held");
  expect(tile).not.toHaveTextContent(/Rs|%/);
});

test("§8.2: a fleet loss carries the word on the phone's own card", async () => {
  const [vehicle] = currentReport.vehicles;
  if (vehicle === undefined) throw new Error("fixture has a vehicle");
  renderTwoMonths({
    julyReport: { ...currentReport, vehicles: [{ ...vehicle, profitMinor: "-650000" }] },
  });
  const card = (await screen.findByText("All vehicles")).parentElement;
  expect(card).toHaveTextContent("Profitloss Rs −6,500");
});
