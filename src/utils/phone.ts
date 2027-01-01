import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { z } from 'zod';

/** Accepts local Indian or international input and outputs E.164. */
export const phoneSchema = z
  .string()
  .trim()
  .max(20)
  .transform((value, ctx) => {
    const phone = parsePhoneNumberFromString(value, 'IN');
    const type = phone?.getType();
    if (!phone?.isValid() || (type !== 'MOBILE' && type !== 'FIXED_LINE_OR_MOBILE')) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid mobile number' });
      return '';
    }
    return phone.number;
  });

export function maskPhone(phone: string): string {
  return `${phone.slice(0, 3)}******${phone.slice(-4)}`;
}
