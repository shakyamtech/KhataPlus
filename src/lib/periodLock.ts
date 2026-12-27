/**
 * Year-End Period Lock helper for KhataPlus.
 * When `books_locked_until` (YYYY-MM-DD) is configured on the shop profile,
 * entries dated on or before that date cannot be created, edited, or deleted.
 */

import { formatNepaliDate } from "./fiscalYear";

export function isDateLocked(
  entryDate: string | Date | null | undefined,
  lockedUntil?: string | null
): boolean {
  if (!lockedUntil || !lockedUntil.trim()) return false;
  if (!entryDate) return false;
  try {
    const lockDateStr = lockedUntil.trim().slice(0, 10);
    const lockEnd = new Date(`${lockDateStr}T23:59:59.999`);
    if (isNaN(lockEnd.getTime())) return false;

    const d = typeof entryDate === "string" ? new Date(entryDate) : entryDate;
    if (isNaN(d.getTime())) return false;

    return d.getTime() <= lockEnd.getTime();
  } catch {
    return false;
  }
}

export function getLockedPeriodMessage(
  lockedUntil: string,
  lang: "ENG" | "NEP" | string = "ENG"
): string {
  const dateAd = lockedUntil.trim().slice(0, 10);
  const dateBs = formatNepaliDate(new Date(`${dateAd}T12:00:00`));
  if (lang === "NEP") {
    return `आर्थिक अवधि लक गरिएको छ (${dateBs || dateAd} सम्म)। पुरानो मितिको बिल/भाउचर सच्याउन, मेटाउन वा थप्न पहिले Settings बाट Period Lock खोल्नुहोस्।`;
  }
  return `Books are locked up to ${dateAd}${dateBs ? ` (${dateBs} BS)` : ""}. Please unlock the period in Settings before adding, editing, or deleting entries on or before this date.`;
}
