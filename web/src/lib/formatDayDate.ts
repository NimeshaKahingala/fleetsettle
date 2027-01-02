const formatter = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** `BusinessDate` → "Wed 30 Jul" (or as the browser writes it): a day somebody has to recognise. See `formatShortDate`. */
export const formatDayDate = (date: string): string =>
  formatter.format(new Date(`${date}T00:00:00Z`));
