export const OFFICE_TIMEZONE = 'Asia/Karachi';

/**
 * Returns today's date in Asia/Karachi as YYYY-MM-DD.
 */
export function getKarachiDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: OFFICE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Returns current month in Asia/Karachi as YYYY-MM.
 */
export function getKarachiMonth(date: Date = new Date()): string {
  return getKarachiDate(date).slice(0, 7);
}

/**
 * Returns current time in Asia/Karachi as 24h HH:mm.
 */
export function getKarachiTimeHHmm(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: OFFICE_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

/**
 * Formats readable Karachi clock & date for header/dashboard display.
 */
export function formatKarachiDisplayDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: OFFICE_TIMEZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatKarachiDisplayTime(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: OFFICE_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Parses HH:mm to minutes since midnight.
 */
export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Evaluates late arrival against office opening time + grace minutes.
 */
export function evaluateCheckIn(
  checkInHHmm: string,
  openingTime: string,
  graceMinutes: number
): { isLate: boolean; lateMinutes: number; status: 'present' | 'late' } {
  const inMin = timeToMinutes(checkInHHmm);
  const openMin = timeToMinutes(openingTime);
  const diff = inMin - openMin;
  if (diff > graceMinutes) {
    return { isLate: true, lateMinutes: diff, status: 'late' };
  }
  return { isLate: false, lateMinutes: Math.max(0, diff), status: 'present' };
}

/**
 * Evaluates check-out: work hours, early departure, and half-day vs present/late status.
 */
export function evaluateCheckOut(
  checkInHHmm: string,
  checkOutHHmm: string,
  closingTime: string,
  halfDayHours: number,
  wasLate: boolean
): {
  isValidOrder: boolean;
  workHours: number;
  isEarlyDeparture: boolean;
  status: 'present' | 'late' | 'half_day';
} {
  const inMin = timeToMinutes(checkInHHmm);
  const outMin = timeToMinutes(checkOutHHmm);
  if (outMin <= inMin) {
    return { isValidOrder: false, workHours: 0, isEarlyDeparture: false, status: wasLate ? 'late' : 'present' };
  }
  const workHours = Number(((outMin - inMin) / 60).toFixed(2));
  const closeMin = timeToMinutes(closingTime);
  const isEarlyDeparture = outMin < closeMin;
  const status = workHours < halfDayHours ? 'half_day' : wasLate ? 'late' : 'present';
  return { isValidOrder: true, workHours, isEarlyDeparture, status };
}

/**
 * Computes inclusive calendar days between YYYY-MM-DD dates.
 */
export function calculateDaysInclusive(startDate: string, endDate: string): number {
  const s = new Date(`${startDate}T00:00:00Z`).getTime();
  const e = new Date(`${endDate}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.floor((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

/**
 * Formats Firestore Timestamp or ISO string into clean Karachi readable string.
 */
export function formatTimestampKarachi(value: unknown): string {
  if (!value) return 'Just now';
  let d: Date | null = null;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    d = (value as { toDate: () => Date }).toDate();
  } else if (value instanceof Date) {
    d = value;
  } else if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d) return 'Just now';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: OFFICE_TIMEZONE,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatCurrencyPKR(amount: number): string {
  return `PKR ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function isValidFirestoreId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

export function sanitizeIdSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 64);
}
