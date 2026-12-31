import { parse, toWire, type Minor } from "@fleetsettle/shared";
import {
  autoWaiveThresholdSchema,
  businessSettingDaysSchema,
  type BusinessSettingsResponse,
  type UpdateBusinessSettingsBody,
} from "@fleetsettle/shared/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useState } from "react";
import { AlertStrip } from "../../components/AlertStrip.js";
import { MoneyField } from "../../components/MoneyField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { FieldError } from "../../design/primitives/FieldError.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Screen } from "../../design/primitives/Screen.js";
import { useApi } from "../../lib/ApiContext.js";
import { can } from "../../lib/capabilities.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { useMe } from "../../lib/useMe.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { ChangedSince } from "../../components/ChangedSince.js";

const BUSINESS_SETTINGS_QUERY_KEY = ["business-settings"] as const;

export interface BusinessSettingsScreenProps {
  onBack: () => void;
}

type DayKey = "depositHoldDays" | "paperworkWarnDays" | "holdExpiryDays";
type FieldKey = DayKey | "autoWaiveThresholdMinor";

/**
 * UI M-42's labels and sentences — §9.6's vocabulary, never the column
 * names. Each sentence says what the figure does and whether it reaches
 * back to what is already recorded (FL INV-52).
 */
const DAY_FIELDS: readonly { key: DayKey; label: string; help: string }[] = [
  {
    key: "depositHoldDays",
    label: "Days to hold a deposit after a rental ends",
    help: "When you hold a deposit at the end of a rental, it comes back to Home this many days later to release. Deposits already being held keep their date.",
  },
  {
    key: "paperworkWarnDays",
    label: "Days of warning before paperwork expires",
    help: "Insurance, registration, licences and permits appear on Home this many days before they run out. This changes what Home shows straight away.",
  },
  {
    key: "holdExpiryDays",
    label: "Days a trip hold lasts",
    help: "A held trip keeps the vehicle reserved for this many days from the day you book it. Holds already made keep their date.",
  },
];

const WAIVER_LABEL = "Waive extra mileage up to";
const WAIVER_HELP =
  "An extra-mileage charge at or below this amount is waived automatically and counts in goodwill given. A manager can also waive up to this amount without an owner. Rs 0 waives nothing. Charges already made stay as they are.";

interface Draft {
  autoWaiveThresholdMinor: Minor;
  depositHoldDays: string;
  paperworkWarnDays: string;
  holdExpiryDays: string;
}

function toDraft(settings: BusinessSettingsResponse): Draft {
  return {
    autoWaiveThresholdMinor: parse(settings.autoWaiveThresholdMinor),
    depositHoldDays: String(settings.depositHoldDays),
    paperworkWarnDays: String(settings.paperworkWarnDays),
    holdExpiryDays: String(settings.holdExpiryDays),
  };
}

/** Digits only, or the value is refused by the same shared schema the Worker uses — so "1.5", "-3" and "" all get the server's own message, before any request. */
function parseDays(text: string): number {
  const trimmed = text.trim();
  // eslint-disable-next-line no-restricted-syntax -- a count of days, not money
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

type Outcome =
  | { kind: "invalid"; errors: Partial<Record<FieldKey, string>> }
  | { kind: "unchanged" }
  | { kind: "ok"; body: UpdateBusinessSettingsBody };

/** Validates every field, then keeps only the ones that differ from what the server last said — the PATCH sends exactly what changed (FL F-1.13). */
function buildRequest(draft: Draft, current: BusinessSettingsResponse): Outcome {
  const errors: Partial<Record<FieldKey, string>> = {};
  const body: UpdateBusinessSettingsBody = {};

  const waiverWire = toWire(draft.autoWaiveThresholdMinor);
  const waiver = autoWaiveThresholdSchema.safeParse(waiverWire);
  if (!waiver.success) {
    errors.autoWaiveThresholdMinor = waiver.error.issues[0]?.message ?? "Not allowed";
  } else if (waiverWire !== current.autoWaiveThresholdMinor) {
    body.autoWaiveThresholdMinor = waiverWire;
  }

  for (const { key } of DAY_FIELDS) {
    const days = businessSettingDaysSchema.safeParse(parseDays(draft[key]));
    if (!days.success) {
      errors[key] = days.error.issues[0]?.message ?? "Not allowed";
    } else if (days.data !== current[key]) {
      body[key] = days.data;
    }
  }

  if (Object.keys(errors).length > 0) return { kind: "invalid", errors };
  if (Object.keys(body).length === 0) return { kind: "unchanged" };
  return { kind: "ok", body };
}

/**
 * UI M-42 / FL F-1.13 (GAP-240): the business's four working figures,
 * owners only. Gated twice — More's own row is `<Can>`-absent for a
 * manager, and this screen re-checks so a typed `/settings` shows him no
 * form (M-22: the server's 403 is the boundary; this is convenience).
 */
export function BusinessSettingsScreen({ onBack }: BusinessSettingsScreenProps) {
  const me = useMe();
  if (!can(me.role, "manageBusinessSettings")) {
    return (
      <Screen title="Settings" onBack={onBack}>
        <p className="text-body text-ink-secondary">
          Only an owner can see or change the business settings.
        </p>
      </Screen>
    );
  }
  return <SettingsLoader onBack={onBack} />;
}

function SettingsLoader({ onBack }: BusinessSettingsScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: BUSINESS_SETTINGS_QUERY_KEY,
    queryFn: () => api.get<BusinessSettingsResponse>("/api/business-settings"),
  });
  const state = useQueryState(query);

  if (state.kind === "ready") return <SettingsForm settings={state.data} onBack={onBack} />;
  return (
    <Screen title="Settings" onBack={onBack}>
      {state.kind === "error" ? (
        <QueryStateFailure error={state.error} retry={state.retry} of="the business settings" />
      ) : (
        // The form is on its way: `UpdatePrompt` would otherwise come and go with it.
        <p className="text-body-sm text-ink-muted" data-entry-field>
          Loading…
        </p>
      )}
    </Screen>
  );
}

function SettingsForm({
  settings,
  onBack,
}: {
  settings: BusinessSettingsResponse;
  onBack: () => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  // Only what has been typed: the rest follows the settings as they are now, or
  // an old figure would be sent back over a newer one (M-28).
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const draft: Draft = { ...toDraft(settings), ...typed };
  const [opening, setOpening] = useState(draft);
  /** What a figure nobody has touched was at the opening, if it has changed. */
  const was = (key: FieldKey) =>
    key in typed || opening[key] === draft[key] ? undefined : opening[key];
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [note, setNote] = useState<"saved" | "unchanged" | null>(null);

  const mutation = useMutation({
    mutationFn: (body: UpdateBusinessSettingsBody) =>
      api.patch<BusinessSettingsResponse>("/api/business-settings", body),
    onSuccess: (saved) => {
      queryClient.setQueryData(BUSINESS_SETTINGS_QUERY_KEY, saved);
      const now = toDraft(saved);
      setOpening(now);
      setTyped((t) =>
        Object.fromEntries(
          Object.entries(t).filter(([key, value]) => now[key as FieldKey] !== value),
        ),
      );
      void queryClient.invalidateQueries({ queryKey: BUSINESS_SETTINGS_QUERY_KEY });
      // The paperwork window moves Home's warnings at once; every other
      // figure only reaches records made later (INV-52), but `["home"]` is
      // the prefix every Home read shares, so one call covers the lot.
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      setNote("saved");
    },
  });

  const edit = (patch: Partial<Draft>) => {
    setTyped((t) => ({ ...t, ...patch }));
    setNote(null);
  };

  const save = () => {
    const outcome = buildRequest(draft, settings);
    setErrors(outcome.kind === "invalid" ? outcome.errors : {});
    if (outcome.kind === "invalid") {
      setNote(null);
      return;
    }
    if (outcome.kind === "unchanged") {
      setNote("unchanged");
      return;
    }
    mutation.mutate(outcome.body);
  };

  return (
    <Screen
      title="Settings"
      onBack={onBack}
      heldBy={[BUSINESS_SETTINGS_QUERY_KEY]}
      primaryAction={{
        label: mutation.isPending ? "Saving…" : "Save settings",
        onClick: save,
        disabled: mutation.isPending,
      }}
    >
      <form
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="text-body-sm text-ink-secondary">
          The figures this business runs on. A change applies from now on.
        </p>

        <div className="flex flex-col gap-1">
          <MoneyField
            label={WAIVER_LABEL}
            valueMinor={draft.autoWaiveThresholdMinor}
            onChange={(value) => edit({ autoWaiveThresholdMinor: value })}
          />
          <ChangedSince was={was("autoWaiveThresholdMinor")} />
          <p className="text-caption text-ink-muted">{WAIVER_HELP}</p>
          <FieldError
            id={fieldErrorId("autoWaiveThresholdMinor")}
            {...(errors.autoWaiveThresholdMinor !== undefined
              ? { message: errors.autoWaiveThresholdMinor }
              : {})}
          />
        </div>

        {DAY_FIELDS.map(({ key, label, help }) => (
          <div key={key} className="flex flex-col gap-1">
            <Field label={label} htmlFor={key} error={errors[key]}>
              <Input
                id={key}
                type="text"
                inputMode="numeric"
                value={draft[key]}
                aria-invalid={errors[key] !== undefined}
                aria-describedby={`${key}-help ${fieldErrorId(key)}`}
                onChange={(e) => edit({ [key]: e.target.value })}
              />
            </Field>
            <ChangedSince was={was(key)} />
            <p id={`${key}-help`} className="text-caption text-ink-muted">
              {help}
            </p>
          </div>
        ))}

        {/* Submitting from the keyboard's own "Go" reaches `save` too. */}
        <Button type="submit" saves hidden aria-hidden tabIndex={-1} />
      </form>

      <div aria-live="polite" className="mt-4">
        {note === "saved" ? (
          <p className="flex items-center gap-2 text-body-sm text-ink-secondary" role="status">
            <CircleCheck className="size-4 text-good-ink" aria-hidden />
            Saved.
          </p>
        ) : note === "unchanged" ? (
          <p className="text-body-sm text-ink-secondary" role="status">
            Nothing to change.
          </p>
        ) : null}
      </div>

      {mutation.isError ? (
        <AlertStrip severity="critical" icon={CircleAlert} className="mt-4">
          {mutation.error.message}
        </AlertStrip>
      ) : null}
    </Screen>
  );
}
