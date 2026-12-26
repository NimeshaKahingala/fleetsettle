import type { ActiveDailyLeaseRow, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import type { HeldCard } from "./earlierDays.js";

/** One of today's cards, or the card of the day before that stays in its place (M-50). */
export type TodayPlace =
  | { lease: ActiveDailyLeaseRow; held: null; height?: number }
  | { lease: null; held: HeldCard; day: UnconfirmedDayRecordRow };

/**
 * Where today's cards go once some of the day before's are held past midnight.
 * A held card keeps its bus's place. The new day's card for that bus goes
 * after everything else that records a day: there it cannot push a button down.
 */
export function todayPlaces(
  leases: ActiveDailyLeaseRow[],
  held: HeldCard[],
  /** Four or more buses, drawn as one row: there are no places to keep. */
  collapsed: boolean,
): { places: TodayPlace[]; after: TodayPlace[] } {
  const left = held.flatMap((card): Extract<TodayPlace, { lease: null }>[] => {
    const [day] = card.days;
    return day === undefined ? [] : [{ lease: null, held: card, day }];
  });
  if (collapsed) return { places: [], after: left };
  const newDays: TodayPlace[] = [];
  const places = leases.map((lease): TodayPlace => {
    const index = left.findIndex(({ day }) => day.dailyLeaseId === lease.id);
    const [mine] = index === -1 ? [] : left.splice(index, 1);
    if (mine === undefined) return { lease, held: null };
    newDays.push({ lease, held: null, height: mine.held.height });
    return mine;
  });
  return { places, after: [...left, ...newDays] };
}
