import { format, type Minor } from "@fleetsettle/shared";
import { Money } from "../../components/Money.js";

/** "Rs 1,240,000" is 12: what the hero size holds inside a 320px screen's card. */
const HERO_CHARACTERS = 12;

/** A headline amount that steps down a size when it is too long for its card, since an amount is never cut short (§8.2). */
export function HeroMoney({ value }: { value: Minor }) {
  const long = `Rs ${format(value)}`.length > HERO_CHARACTERS;
  return <Money value={value} {...(long ? { className: "block text-title-lg" } : {})} />;
}
