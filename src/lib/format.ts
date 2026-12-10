import { AVAILABILITY_STALE_HOURS } from '@/lib/constants';

const IST_TIMEZONE = 'Asia/Kolkata';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatINR(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return inrFormatter.format(num);
}

export function formatBudgetRange(
  min: number | string | null | undefined,
  max: number | string | null | undefined,
): string {
  const minNum = min !== null && min !== undefined && min !== '' ? Number(min) : null;
  const maxNum = max !== null && max !== undefined && max !== '' ? Number(max) : null;
  const hasMin = minNum !== null && Number.isFinite(minNum) && minNum > 0;
  const hasMax = maxNum !== null && Number.isFinite(maxNum) && maxNum > 0;

  if (hasMin && hasMax) return `${formatINR(minNum)} – ${formatINR(maxNum)}`;
  if (hasMin) return `From ${formatINR(minNum)}`;
  if (hasMax) return `Up to ${formatINR(maxNum)}`;
  return 'Not specified';
}

export function formatIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatISTDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function toISTDateString(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return year && month && day ? `${year}-${month}-${day}` : null;
}

export function getTodayISTDateString(now: Date = new Date()): string {
  return toISTDateString(now.toISOString()) ?? new Date().toISOString().slice(0, 10);
}

export function getISTMinutesSinceMidnight(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export interface ISTTimeSlot {
  value: string;
  label: string;
  minutes: number;
}

export function buildISTTimeSlots(stepMinutes = 15): ISTTimeSlot[] {
  const slots: ISTTimeSlot[] = [];
  for (let total = 0; total < 24 * 60; total += stepMinutes) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    const label = `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
    slots.push({ value, label, minutes: total });
  }
  return slots;
}

export function parseTimeHHMMToMinutes(timeStr: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(timeStr.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export function isISTDateTimeInPastOrNow(
  localDateTimeIST: string,
  nowMs: number = Date.now(),
): boolean {
  const utcIso = fromDatetimeLocalISTToUTC(localDateTimeIST);
  if (!utcIso) return false;
  return Date.parse(utcIso) <= nowMs;
}

export function isAvailabilityStale(
  updatedAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!updatedAt) return true;
  const ts = new Date(updatedAt).getTime();
  if (Number.isNaN(ts)) return true;
  return nowMs - ts > AVAILABILITY_STALE_HOURS * 60 * 60 * 1000;
}

/**
 * Convert a UTC ISO string into an `YYYY-MM-DDTHH:mm` string in Asia/Kolkata
 * suitable for `<input type="datetime-local">`.
 */
export function toDatetimeLocalIST(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/**
 * Interpret a `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm` or
 * `YYYY-MM-DDTHH:mm:ss`) as Asia/Kolkata (+05:30) and convert it to a UTC ISO
 * string for database storage. Rejects invalid calendar dates and times.
 */
export function fromDatetimeLocalISTToUTC(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;

  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;

  const [, yearStr, monthStr, dayStr, hourStr, minuteStr, secondStr = '00'] = match;
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const second = Number(secondStr);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  const isoWithIST = `${yearStr}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}:${secondStr}+05:30`;
  const parsed = new Date(isoWithIST);
  if (Number.isNaN(parsed.getTime())) return null;

  // Guard against calendar rollovers (e.g. Feb 30 -> Mar 2)
  const expectedLocalPrefix = `${yearStr}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}`;
  if (toDatetimeLocalIST(parsed.toISOString()) !== expectedLocalPrefix) {
    return null;
  }

  return parsed.toISOString();
}

export function humanizeCode(value: string | null | undefined, fallback = 'Unknown'): string {
  if (!value || !value.trim()) return fallback;
  return value
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
