import { user } from "./fakeApi";

export const conv = (id: number, over: Record<string, unknown> = {}) => ({
  id, kind: "channel", name: `c${id}`, topic: "", isPrivate: false, archivedAt: null, createdBy: 1,
  memberIds: [1], unread: 0, lastReadId: null, lastMessageId: null, ...over,
});
export const person = (id: number, displayName: string) => ({ ...user, id, email: `p${id}@techomato.com`, displayName });
export const general = conv(1, { name: "general", memberIds: [1, 2] });
