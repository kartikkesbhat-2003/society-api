import { z } from 'zod';

/** A calendar day without a time, such as a due date. These compare correctly as text. */
export const daySchema = z.iso.date();

/** Today's date where the society is, whatever time zone the server runs in. */
export const todayIn = (timeZone: string) =>
  // The Swedish format is the ISO order.
  new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' }).format(new Date());

/** The Indian financial year, April to March, in the form "2026-27". */
export function toFinancialYear(day: string): string {
  const [year = 0, month = 1] = day.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
