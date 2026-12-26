import { businessDateAt } from "@fleetsettle/shared";
import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import type { FileTable } from "./reportCsv.js";

/** Which days a report's figures are for: `words` on paper, `stamp` in a file's name. */
export interface ReportDates {
  words: string;
  stamp: string;
}

/**
 * What a report can hand over once its figures are on screen (M-51). A report
 * gives this only when it has loaded and has something in it, so a read that
 * is loading, failed or refused offers nothing to download or print.
 */
export interface ReportOutput {
  dates: ReportDates;
  /** When the figures were read, as `query.dataUpdatedAt`: a tab left open overnight prints them under a later date. */
  readAt: number;
  /** The registration, for a report about one vehicle: its table does not say which. */
  vehicle?: string;
  /** For a table too wide for a page standing up. */
  landscape?: boolean;
  file: () => FileTable;
  paper: React.ReactNode;
}

export function datesBetween(from: string, to: string): ReportDates {
  return { words: `${formatShortDate(from)} – ${formatShortDate(to)}`, stamp: `${from}-to-${to}` };
}

/** An accounting month, which says so while it is open: its figures can still change, and its last day may not have come. */
export function datesOfMonth(from: string, to: string, open: boolean): ReportDates {
  const { words, stamp } = datesBetween(from, to);
  return open ? { words: `${words} (open)`, stamp: `${stamp}-open` } : { words, stamp };
}

export function datesAsOf(date: string): ReportDates {
  return { words: `As of ${formatShortDate(date)}`, stamp: date };
}

/** For a report with no dates of its own: the business day its figures were read, which is not always the day they are printed. */
export function datesAsRead(dataUpdatedAt: number): ReportDates {
  return datesAsOf(businessDateAt(new Date(dataUpdatedAt)));
}

/** The vehicle's registration, from the list the report's own vehicle field reads. Undefined until it is known: a page that cannot say which vehicle it is about is not a record of anything. */
export function useRegistration(vehicleId: string | undefined): string | undefined {
  const api = useApi();
  // allow: the vehicle field above the report makes this same read and says when it fails.
  const { data } = useQuery({
    queryKey: ["vehicle"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
  });
  return data?.find((vehicle) => vehicle.id === vehicleId)?.registration;
}
