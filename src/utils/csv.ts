/** Excel runs text that starts with these characters as a formula. */
const STARTS_FORMULA = /^[=+\-@\t\r]/;

function toCell(value: string): string {
  const safe = STARTS_FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const toCsvLine = (values: string[]) => `${values.map(toCell).join(',')}\r\n`;
