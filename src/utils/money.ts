import { z } from 'zod';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

/** Money is always a whole number of paise. */
export const paiseSchema = z.number().int();

export const formatPaise = (paise: number) => rupees.format(paise / 100);

/** A plain number for spreadsheets, such as "1234.50". */
export const toRupees = (paise: number) => (paise / 100).toFixed(2);
