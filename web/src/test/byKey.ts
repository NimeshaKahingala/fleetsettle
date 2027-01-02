import type { UserEvent } from "@testing-library/user-event";

/**
 * The same person, choosing a button with the keyboard. For a button that does
 * not take a tap in its first half second (`useTapGuard`): a key is not held to
 * that, so a test need not wait.
 */
export const byKey = (user: UserEvent): UserEvent => ({
  ...user,
  click: async (button) => {
    (button as HTMLElement).focus();
    if (document.activeElement === button) await user.keyboard("{Enter}");
  },
});
