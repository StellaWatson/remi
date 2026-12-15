/**
 * IANA timezone helpers for the timezone dropdown.
 *
 * Uses `Intl.supportedValuesOf('timeZone')` where the JS engine provides it and
 * falls back to a short list of common zones otherwise.
 */

const FALLBACK_TIMEZONES = [
  'UTC',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Africa/Nairobi',
  'America/Anchorage',
  'America/Argentina/Buenos_Aires',
  'America/Bogota',
  'America/Chicago',
  'America/Denver',
  'America/Halifax',
  'America/Lima',
  'America/Los_Angeles',
  'America/Mexico_City',
  'America/New_York',
  'America/Phoenix',
  'America/Santiago',
  'America/Sao_Paulo',
  'America/Toronto',
  'America/Vancouver',
  'Asia/Almaty',
  'Asia/Baku',
  'Asia/Bangkok',
  'Asia/Dhaka',
  'Asia/Dubai',
  'Asia/Hong_Kong',
  'Asia/Jakarta',
  'Asia/Jerusalem',
  'Asia/Karachi',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Manila',
  'Asia/Riyadh',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tashkent',
  'Asia/Tbilisi',
  'Asia/Tehran',
  'Asia/Tokyo',
  'Atlantic/Reykjavik',
  'Australia/Adelaide',
  'Australia/Brisbane',
  'Australia/Melbourne',
  'Australia/Perth',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Athens',
  'Europe/Berlin',
  'Europe/Istanbul',
  'Europe/Kyiv',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Madrid',
  'Europe/Moscow',
  'Europe/Paris',
  'Europe/Rome',
  'Europe/Stockholm',
  'Europe/Warsaw',
  'Europe/Zurich',
  'Pacific/Auckland',
  'Pacific/Honolulu',
];

let cached: string[] | null = null;

export function allTimezones(): string[] {
  if (cached) {
    return cached;
  }
  let zones: string[] = FALLBACK_TIMEZONES;
  try {
    const supportedValuesOf = (Intl as { supportedValuesOf?: (key: string) => string[] })
      .supportedValuesOf;
    const supported = supportedValuesOf?.('timeZone');
    if (Array.isArray(supported) && supported.length > 0) {
      zones = supported.includes('UTC') ? supported : ['UTC', ...supported];
    }
  } catch {
    // Keep the fallback list.
  }
  cached = zones;
  return zones;
}

/** "GMT+5", "GMT-4", or "" if the engine cannot format offsets. */
export function timezoneOffsetLabel(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(now);
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

/** "Asia/Tashkent" -> "Tashkent", "America/Argentina/Buenos_Aires" -> "Buenos Aires" */
export function timezoneCity(timeZone: string): string {
  const last = timeZone.split('/').pop() ?? timeZone;
  return last.replace(/_/g, ' ');
}

/** Case-insensitive match on the full id or the city; spaces match underscores. */
export function searchTimezones(zones: string[], query: string): string[] {
  const needle = query.trim().toLowerCase().replace(/\s+/g, '_');
  if (!needle) {
    return zones;
  }
  return zones.filter((zone) => zone.toLowerCase().includes(needle));
}

/** Puts `preferred` zones first (deduplicated, only if they exist). */
export function withPreferredFirst(zones: string[], preferred: string[]): string[] {
  const front = preferred.filter((zone, index) => zone && preferred.indexOf(zone) === index);
  const rest = zones.filter((zone) => !front.includes(zone));
  return [...front, ...rest];
}
