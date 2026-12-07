import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { user } from "./fakeApi";

export const conv = (id: number, over: Record<string, unknown> = {}) => ({
  id, kind: "channel", name: `c${id}`, topic: "", isPrivate: false, archivedAt: null, createdBy: 1,
  memberIds: [1], unread: 0, lastReadId: null, lastMessageId: null, ...over,
});
export const person = (id: number, displayName: string) => ({ ...user, id, email: `p${id}@techomato.com`, displayName });
export const general = conv(1, { name: "general", memberIds: [1, 2] });

// The Slack layout keeps some actions in menus; these open them the way a person would.

/** Sidebar "Add channels" menu → "Create a new channel" or "Browse channels". */
export async function addChannels(item: "Create a new channel" | "Browse channels") {
  await userEvent.click(await screen.findByRole("button", { name: "Add channels" }));
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
}
/** A message's ⋮ menu; returns once its items are on screen. */
export async function messageMenu(from = /^More actions for message/) {
  await userEvent.click(await screen.findByRole("button", { name: from }));
  return screen.getByRole("menu");
}
/** The "You" menu on the rail → Sign out. */
export async function signOut() {
  await userEvent.click(await screen.findByRole("button", { name: "You" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
}
/** The channel name in the header opens its details. */
export const openDetails = async (channel: string) => userEvent.click(await screen.findByRole("button", { name: `#${channel}` }));
