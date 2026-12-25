import { format, type Minor } from "@fleetsettle/shared";
import { Money } from "../../components/Money.js";
import { StatTile, type StatTileProps } from "../../design/primitives/StatTile.js";
import { cn } from "../../lib/cn.js";

/** The tile to put a `HeroMoney` in: its value slot is full width, or there is no width to query. */
export function HeroTile({ className, ...props }: Omit<StatTileProps, "size">) {
  return <StatTile {...props} size="hero" className={cn("[&>div]:w-full", className)} />;
}

/**
 * A headline amount that steps down a size where it does not fit its card,
 * since an amount is never cut short (§8.2). Up to "Rs 1,240,000" (12
 * characters) the hero size fits even a 320px screen; beyond that it needs
 * the room each step names.
 */
export function HeroMoney({ value }: { value: Minor }) {
  const characters = `Rs ${format(value)}`.length;
  const size =
    characters <= 12
      ? ""
      : characters <= 14
        ? "text-title-lg @min-[18rem]:text-hero"
        : characters <= 16
          ? "text-title-lg @min-[20rem]:text-hero"
          : "text-title-lg @min-[26rem]:text-hero";
  return (
    <span className="@container block">
      <Money value={value} className={size} />
    </span>
  );
}
