import { createContext } from "react";
import type { User } from "./api";

/** Everyone's profile by id, for pictures and statuses deep in the tree. */
export const People = createContext<Map<number, User>>(new Map());
/** Opens someone's profile card. */
export const OpenProfile = createContext<(userId: number) => void>(() => {});

/** "Tomorrow at 9:00" style presets, as Slack offers them. */
export function at9(daysAhead: number, weekday?: number): Date {
  const d = new Date();
  if (weekday !== undefined) d.setDate(d.getDate() + (((weekday - d.getDay() + 7) % 7) || 7));
  else d.setDate(d.getDate() + daysAhead);
  d.setHours(9, 0, 0, 0);
  return d;
}
export const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
export const schedulePresets = () => [
  { label: "Tomorrow at 9:00 AM", at: at9(1) },
  { label: "Monday at 9:00 AM", at: at9(0, 1) },
];
export const remindPresets = () => [
  { label: "In 20 minutes", at: inMinutes(20) },
  { label: "In 1 hour", at: inMinutes(60) },
  { label: "In 3 hours", at: inMinutes(180) },
  { label: "Tomorrow at 9:00 AM", at: at9(1) },
];
export const pausePresets = () => [
  { label: "For 30 minutes", at: inMinutes(30) },
  { label: "For 1 hour", at: inMinutes(60) },
  { label: "For 2 hours", at: inMinutes(120) },
  { label: "Until tomorrow at 9:00 AM", at: at9(1) },
];
export const whenText = (d: Date | string) =>
  new Date(d).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
