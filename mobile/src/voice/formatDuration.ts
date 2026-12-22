import { fmt, plural, strings } from '@/src/i18n';

/** "30 min", "1 hour", "1 hour 30 min" ("1 час 30 мин", "1 soat 30 daqiqa") */
export function formatDuration(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const s = strings().duration;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours) parts.push(plural(s.hours, hours));
  if (rest) parts.push(fmt(s.minutes, { count: rest }));
  return parts.join(' ');
}
