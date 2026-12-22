// Times are stored in UTC. The time zone of the start and end is stored next to them.
export function localDate(t: number, zone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: safeZone(zone) }).format(t);
}

export function localTime(t: number, zone: string, locale = 'en-GB'): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: safeZone(zone) }).format(t);
}

/** Calendar days between start and end, each in its own zone: +1 for a flight that lands the next day, -1 over the date line. */
export function dayShift(start: number, startZone: string, end: number, endZone: string): number {
  return Math.round((dayNumber(end, endZone) - dayNumber(start, startZone)) / 86_400_000);
}

function dayNumber(t: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: safeZone(zone) }).formatToParts(t);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'));
}

function safeZone(zone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}
