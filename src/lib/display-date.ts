type DisplayDateValue = Date | string | number | null | undefined;
type DisplayTimeOptions = Pick<Intl.DateTimeFormatOptions, 'hour' | 'minute' | 'second' | 'hour12' | 'timeZone'>;

const calendarDayPattern = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: DisplayDateValue): Date | null {
  if (value == null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatParts(day: number | string, month: number | string, year: number | string): string {
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${String(year).padStart(4, '0')}`;
}

export function formatDisplayDate(value: DisplayDateValue, timeZone?: string): string {
  const date = validDate(value);
  if (!date) {
    return '';
  }

  // Calendar days already identify a date independently of the device time zone.
  if (typeof value === 'string' && calendarDayPattern.test(value)) {
    if (date.toISOString().slice(0, 10) !== value) {
      return '';
    }
    return formatParts(date.getUTCDate(), date.getUTCMonth() + 1, date.getUTCFullYear());
  }
  if (!timeZone) {
    return formatParts(date.getDate(), date.getMonth() + 1, date.getFullYear());
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return formatParts(fields.day, fields.month, fields.year);
}

export function formatDisplayDateTime(
  value: DisplayDateValue,
  locale: string | undefined,
  options: DisplayTimeOptions = {},
): string {
  if (typeof value === 'string' && calendarDayPattern.test(value)) {
    return formatDisplayDate(value);
  }
  const date = validDate(value);
  if (!date) {
    return '';
  }

  const day = formatDisplayDate(date, options.timeZone);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', ...options });
  return `${day}, ${time}`;
}
