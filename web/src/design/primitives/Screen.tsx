import { ChevronLeft } from "lucide-react";
import { useContext } from "react";
import { cn } from "../../lib/cn.js";
import { iconButton } from "../../lib/iconButton.js";
import { AppBarMergeContext } from "./AppShell.js";
import { Button } from "./Button.js";
import { HoldsSaves, WhyNotSaved } from "./HoldsSaves.js";
import { usePane } from "./ListDetail.js";

export interface ScreenAction {
  label: string;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /**
   * M-36a (21 Aug 2026), `HomeScreen`'s bell only today: a small marker on
   * the action button. A number renders as a count ("9+" past 9); the
   * literal `"unknown"` renders a plain dot with no digit — for when a
   * contributing read has failed and the true count can't be stated (W-56:
   * never render a confident number over data that didn't actually load).
   * Omit entirely, not `0`, when nothing needs marking.
   */
  badge?: number | "unknown";
}

export interface ScreenPrimaryAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "primary" | "destructive";
}

export interface ScreenProps {
  title: string;
  /** A drill-down screen's own way back to its list (UI §7.5/§7.2 wireframes: "← Trip #21", "← 5 days to confirm") — absent on a tab's own top-level screen. Not drawn in the detail pane of a `ListDetail` (M-46): the list it leads to is already beside it. */
  onBack?: () => void;
  /** One contextual action in the app bar (§4.2) — never more than one. */
  action?: ScreenAction;
  /**
   * The 56px CTA (M-24). GAP-199 (28 Aug 2026): this used to be the last
   * child *inside* the scroll region, `position: sticky`, with GAP-171's
   * `padding-bottom` reserving room for it. That reservation only ever
   * protected the *end* of the content — a sticky element pinned to the
   * bottom of a scrolling container paints over whatever normal-flow
   * content occupies that same screen band at the *current* scroll
   * position, including scroll-top, on any screen whose above-the-fold
   * content reaches that band before the user has scrolled at all. A live
   * pass found this independently of the form case GAP-171 fixed — a
   * short list (`Show all (5)`) sitting under the CTA at rest, with
   * `elementFromPoint` confirming the tap actually lands on the CTA, not
   * the list.
   *
   * Fixed by removing the shared coordinate system rather than reserving
   * more of it: the CTA is now a flex sibling *below* the scroll region,
   * not a child inside it. The scroll region's own height simply becomes
   * shorter (`flex-1` fills whatever the CTA's `shrink-0` row doesn't
   * take), so scrolled content can never reach the CTA's band at all —
   * nothing to overlap. No `position: sticky`, no `scroll-padding-bottom`,
   * no reserved `padding-bottom` on `{children}`.
   */
  primaryAction?: ScreenPrimaryAction;
  /** Slot for `OfflineBanner`, rendered below the app bar and above the scroll region (§6.4) — Screen doesn't know what "offline" means, only where the banner goes. */
  offlineBanner?: React.ReactNode;
  /** §14/M-31: top-level routes can opt into a wider canvas for a route-owned two-pane layout; ordinary forms/lists stay at the readable default. */
  contentWidth?: "default" | "wide";
  /**
   * M-28: this screen is a form that fills in, shows or sends a figure from a
   * read, so what saves in it waits while that read is old (`savesHeld.ts`).
   * For a form in steps, only the step that saves.
   */
  holdsSavesWhenOld?: boolean;
  children: React.ReactNode;
}

/**
 * §6.1 `Screen`: app bar + scroll region (the only scrolling element on the
 * screen) + optional primary-action row. GAP-199: the action row is a flex
 * sibling *below* the scroll region, not a sticky overlay inside it, the
 * same "true flex sibling, not a fixed/sticky overlay" reasoning `AppShell`'s
 * own tab bar already uses one level up — trading a little scroll-through
 * polish for a layout with no way to miscalculate an overlap, which matters
 * more here since every later screen builds on this one.
 *
 * §14/M-31 (GAP-124a, Wave 5 Step 0): the scroll region caps at a readable
 * measure and centres itself at `lg`, the baseline §14 asks for ("constrain
 * single-column content rather than stretching rows") ahead of any route
 * actually adopting the two-pane list+detail treatment §14 also names —
 * that split is per-route work for Wave 7 (GAP-124b), not this primitive's.
 * The header stays full width; only the content people read as rows narrows.
 *
 * §14/M-46 (GAP-244): inside a `ListDetail` pane this is the same frame at the
 * pane's width — its own app bar, its own scroll region, and the action row
 * still a sibling below that region.
 */
export function Screen({ holdsSavesWhenOld = false, ...frame }: ScreenProps) {
  return (
    <HoldsSaves rule={holdsSavesWhenOld ? "hold" : undefined}>
      <Frame {...frame} />
    </HoldsSaves>
  );
}

function Frame({
  title,
  onBack,
  action,
  primaryAction,
  offlineBanner,
  contentWidth = "default",
  children,
}: Omit<ScreenProps, "holdsSavesWhenOld">) {
  const ActionIcon = action?.icon;
  const merged = useContext(AppBarMergeContext);
  const showBack = usePane() !== "detail";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header
        className={cn(
          "flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line-hairline px-4 max-md:landscape:h-11 max-md:landscape:px-3",
          merged && "bg-surface",
        )}
      >
        <div className="flex min-w-0 items-center gap-1">
          {onBack !== undefined && showBack ? (
            <button type="button" onClick={onBack} aria-label="Back" className={iconButton}>
              <ChevronLeft className="size-5" aria-hidden />
            </button>
          ) : null}
          {/* Takes focus only from `returnFocus`: on arriving here, or when a control has gone. Its ring is in tokens.css. */}
          <h1 className="truncate text-title-lg font-semibold text-ink-primary max-md:landscape:text-title">
            {title}
          </h1>
        </div>
        {action !== undefined && ActionIcon !== undefined ? (
          <button
            type="button"
            onClick={action.onClick}
            aria-label={
              action.badge === undefined
                ? action.label
                : action.badge === "unknown"
                  ? `${action.label} (some items couldn't load)`
                  : `${action.label} (${action.badge.toString()} ${action.badge === 1 ? "item needs" : "items need"} attention)`
            }
            className={cn(iconButton, "relative")}
          >
            <ActionIcon className="size-5" aria-hidden />
            {action.badge !== undefined ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-1.5 right-1.5 flex min-w-3.5 items-center justify-center rounded-full bg-critical px-1 text-[10px] leading-3.5 font-semibold text-white",
                  action.badge === "unknown" ? "size-2 min-w-0 p-0" : "h-3.5",
                )}
              >
                {action.badge === "unknown"
                  ? null
                  : action.badge > 9
                    ? "9+"
                    : action.badge.toString()}
              </span>
            ) : null}
          </button>
        ) : null}
      </header>
      {offlineBanner}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-4 max-md:landscape:p-3 lg:mx-auto lg:w-full",
          contentWidth === "wide" ? "lg:max-w-6xl" : "lg:max-w-2xl",
        )}
      >
        {children}
      </div>
      <WhyNotSaved />
      {primaryAction !== undefined ? (
        <div
          className={cn(
            "shrink-0 bg-page px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] lg:mx-auto lg:w-full",
            contentWidth === "wide" ? "lg:max-w-6xl" : "lg:max-w-2xl",
          )}
        >
          <Button
            size="cta"
            variant={primaryAction.variant ?? "primary"}
            disabled={primaryAction.disabled ?? false}
            onClick={primaryAction.onClick}
          >
            {primaryAction.label}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
