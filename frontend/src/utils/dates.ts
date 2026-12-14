/**
 * Formatting for IST calendar dates ("YYYY-MM-DD"). The strings are already IST dates,
 * so they are formatted as UTC midnight to avoid any shift from the viewer's own timezone.
 */
function asUtc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function formatLongDate(date: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(asUtc(date));
}

export function formatWeekday(date: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short' }).format(asUtc(date));
}

export function formatDayMonth(date: string): { day: string; month: string } {
  const d = asUtc(date);
  return {
    day: new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric' }).format(d),
    month: new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short' }).format(d),
  };
}
