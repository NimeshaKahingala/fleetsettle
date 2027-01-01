import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { ExpenseResponse, OdometerSource, VehicleResponse } from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { EntityPicker, type EntityOption } from "../../components/EntityPicker.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { MoneyField } from "../../components/MoneyField.js";
import { PhotoCapture } from "../../components/PhotoCapture.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { Disclosure } from "../../design/primitives/Disclosure.js";
import { Input } from "../../design/primitives/Input.js";
import { Label } from "../../design/primitives/Label.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { usePhotoUpload } from "../../lib/attachmentUploader.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { useRequestKey } from "../../lib/useRequestKey.js";
import {
  isValidOdometerReadingKm,
  OdometerReadingField,
  parseOdometerReadingKm,
} from "./OdometerReadingField.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { useEntryMutation } from "../../lib/useEntryMutation.js";

export interface FuelFillSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: BusinessDate;
  onRecorded: (expense: ExpenseResponse) => void;
}

/** One fill as it stood when Save was tapped. `request` is sent as it is; `flushPhotos` sends the photos taken for it. */
interface HeldFuelFill {
  request: { vehicleId: string; amountMinor: string; requestKey: string };
  flushPhotos: (expenseId: string) => void;
}

/**
 * F-3.3/UC-34/W-20, UI §7.3 — "the ten-second flow": reached from `＋` →
 * Fuel. Level 1 is vehicle (pre-filled, U-3), amount and the date (today
 * unless changed); litres, borne-by
 * and an optional odometer reading are level 2, and litres must stay
 * optional (W-20 — a daily-lease driver buys his own fuel and has no reason
 * to report it, and a report built on a field nobody fills is an empty
 * report). "Pre-filled with the one that has something pending" degrades to
 * "first in the vehicle list" — the same simplification `HomeScreen`'s own
 * "most-recently-used" already made (Web-P3), since nothing in this schema
 * tracks which vehicle a manager last touched.
 *
 * GAP-264: archived vehicles are not in this list at all, so none can be the
 * pre-filled one. A late fuel bill for one goes through Record expense,
 * which lists it and says what dates it takes.
 *
 * **Odometer, added GAP-216.** This doc comment previously said odometer
 * had no domain/query wiring at all — stale since GAP-30 closed 14 Aug
 * 2026; `createExpense` has written a real `odometer_reading` row for every
 * expense category, this one included, since then. A fuel fill is the one
 * frequent, low-friction moment most vehicles get a reading at all — a
 * daily-lease bus or a charter van with no lease-boundary readings has no
 * other route to the "later reading" side of GAP-68's service-interval
 * comparison, so without this the prompt only ever updates at the next
 * service. Trip-link stays out; nothing in this sheet's own flow implies one.
 */
export function FuelFillSheet({
  open,
  onOpenChange,
  today: todayNow,
  onRecorded,
}: FuelFillSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const [selectedVehicle, setSelectedVehicle] = useState<EntityOption | null>(null);
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [spentOn, setSpentOn] = useState<BusinessDate>(today);
  const [litresText, setLitresText] = useState("");
  const [borneByUs, setBorneByUs] = useState(false);
  // GAP-216: string, parsed at submit — the same idiom as `RecordExpenseSheet`.
  const [odometerReadingKm, setOdometerReadingKm] = useState("");
  const [odometerSource, setOdometerSource] = useState<OdometerSource | null>(null);
  const photoUpload = usePhotoUpload("expense_receipt", "expense");

  const vehiclesQuery = useQuery({
    queryKey: ["vehicles"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
    enabled: open,
  });
  const vehicles = (vehiclesQuery.data ?? []).filter((v) => v.lifecycle === "active");
  // GAP-101: this is level 1 and required to save — a failed read must say
  // so rather than render an empty, unexplained picker on the flow UI §7.3
  // specifies as ten seconds end to end.
  const vehiclesState = useQueryState(vehiclesQuery);

  useEffect(() => {
    if (open) {
      setAmountMinor(null);
      setSpentOn(today);
      setLitresText("");
      setBorneByUs(false);
      setSelectedVehicle(null);
      setOdometerReadingKm("");
      setOdometerSource(null);
      photoUpload.reset();
    }
    // Sync on open, not close — the same reason `CloseTripSheet` does.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only
  }, [open]);

  useEffect(() => {
    const first = vehicles[0];
    if (!open || selectedVehicle !== null || first === undefined) return;
    // U-3 pre-fill only — never overrides a manager's own choice once made.
    // GAP-347: runs again once the choice from the last opening is cleared
    // above, which is after the vehicles are already there.
    setSelectedVehicle((chosen) => chosen ?? { id: first.id, label: first.registration });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pre-fill only, not a controlled sync
  }, [open, selectedVehicle === null, vehicles.length]);

  const litres =
    litresText.trim() === ""
      ? undefined
      : // eslint-disable-next-line no-restricted-syntax -- fuel litres, not money (UC-72)
        Number(litresText);
  const litresValid = litres === undefined || (Number.isFinite(litres) && litres > 0);

  const mutation = useEntryMutation(open, {
    entry: "fuel",
    sameEntry: true,
    mutationFn: ({ request }: HeldFuelFill) => api.post<ExpenseResponse>("/api/expense", request),
    onSuccess: (expense, { request, flushPhotos }, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["expenses"] });
      void queryClient.invalidateQueries({
        queryKey: ["vehicle", request.vehicleId, "expense"],
      });
      // The record saves first and the photos follow it (UI §6.3) — any
      // photo captured before Save was only ever held locally until now.
      // GAP-274: the sheet may hold the next entry by now. Its photos and
      // details stay with it.
      if (!onScreen) {
        flushPhotos(expense.id);
        return;
      }
      photoUpload.flush(expense.id);
      onRecorded(expense);
    },
  });

  // GAP-274: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save() {
    if (amountMinor === null || selectedVehicle === null) return;
    // Copilot review, PR #180: `canSave` already blocks a malformed
    // reading from reaching here — re-checked rather than trusted, the
    // same defence-in-depth this codebase's other guarded mutations use.
    const parsedReading = parseOdometerReadingKm(odometerReadingKm);
    const request = {
      vehicleId: selectedVehicle.id,
      category: "fuel" as const,
      amountMinor: toWire(amountMinor),
      spentOn,
      ...(borneByUs ? { borneBy: "us" as const } : {}),
      ...(litres !== undefined ? { litres } : {}),
      ...(parsedReading !== undefined && odometerSource !== null
        ? { odometerReadingKm: parsedReading, odometerSource }
        : {}),
      requestKey: requestKey(),
    };
    mutation.mutate({ request, flushPhotos: photoUpload.flush });
  }

  // GAP-216: same both-or-neither gate as `RecordExpenseSheet` — a typed km
  // with no source picked would 400 against the schema's own refine.
  const odometerSourceMissing = odometerReadingKm.trim() !== "" && odometerSource === null;
  // Copilot review, PR #180: a non-integer or partial reading ("80500.5",
  // "80500km") must block save the same way a missing source does, rather
  // than reach `Number.parseInt` and silently store a truncated figure.
  const odometerReadingInvalid =
    odometerReadingKm.trim() !== "" && !isValidOdometerReadingKm(odometerReadingKm);
  const canSave =
    selectedVehicle !== null &&
    amountMinor !== null &&
    amountMinor > 0n &&
    litresValid &&
    !odometerSourceMissing &&
    !odometerReadingInvalid;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Log a fuel fill">
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        {vehiclesState.kind === "error" ? (
          <QueryStateFailure
            error={vehiclesState.error}
            retry={vehiclesState.retry}
            of="the vehicle list"
          />
        ) : null}
        <EntityPicker
          label="Vehicle"
          options={vehicles.map((v) => ({ id: v.id, label: v.registration }))}
          value={selectedVehicle}
          onChange={setSelectedVehicle}
        />
        <MoneyField label="Amount" valueMinor={amountMinor} onChange={setAmountMinor} />
        <DateField label="Date" value={spentOn} today={today} onChange={setSpentOn} />

        <Disclosure
          sectionName="Litres, borne by, odometer and photo"
          forceOpen={odometerSourceMissing || odometerReadingInvalid}
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="fuel-litres">Litres</Label>
              <Input
                id="fuel-litres"
                type="text"
                inputMode="decimal"
                value={litresText}
                onChange={(e) => setLitresText(e.target.value)}
                aria-invalid={!litresValid}
              />
              {!litresValid ? (
                <p className="text-body-sm text-critical-ink">
                  Enter a positive number, or leave blank
                </p>
              ) : null}
            </div>

            <OdometerReadingField
              idPrefix="fuel"
              readingKm={odometerReadingKm}
              onReadingKmChange={setOdometerReadingKm}
              source={odometerSource}
              onSourceChange={setOdometerSource}
              sourceMissing={odometerSourceMissing}
            />

            <div className="flex flex-col gap-1">
              <span className="text-label font-medium text-ink-secondary">Borne by</span>
              <p className="text-body text-ink-primary">
                {borneByUs ? "Us (the business)" : "Resolved automatically"}
              </p>
              <button
                type="button"
                data-entry-choice
                onClick={() => setBorneByUs((b) => !b)}
                className="min-h-tap w-fit rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-brand-ink"
              >
                {borneByUs ? "Use the automatic default instead" : "Override to Us"}
              </button>
              <p className="text-caption text-ink-muted">
                Defaults to the usual party for this vehicle (§6.7) — already correct for a daily
                lease, where the driver buys his own fuel
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-label font-medium text-ink-secondary">Photo</span>
              <PhotoCapture
                onCapture={photoUpload.onCapture}
                uploadStatus={photoUpload.uploadStatus}
                onRetryUpload={photoUpload.onRetryUpload}
              />
            </div>
          </div>
        </Disclosure>

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button size="cta" disabled={!canSave || mutation.isPending} onClick={save}>
          Log fuel fill
        </Button>
      </div>
    </Sheet>
  );
}
