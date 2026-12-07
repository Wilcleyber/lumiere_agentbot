export const BR_TIMEZONE = 'America/Sao_Paulo';
export const BR_OFFSET = '-03:00';

const brazilDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BR_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function getParts(value: Date) {
  const parts = brazilDateTimeFormatter.formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(item => item.type === type)?.value ?? '';

  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
  };
}

export function getBrazilNow(): {
  dateStr: string;
  timeStr: string;
  minutesOfDay: number;
} {
  const parts = getParts(new Date());
  const timeStr = `${parts.hour}:${parts.minute}`;

  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr,
    minutesOfDay: timeToMinutes(timeStr),
  };
}

export function addDays(dateStr: string, n: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + n));

  return [
    date.getUTCFullYear().toString().padStart(4, '0'),
    (date.getUTCMonth() + 1).toString().padStart(2, '0'),
    date.getUTCDate().toString().padStart(2, '0'),
  ].join('-');
}

export function getWeekday(dateStr: string): number {
  const [year, month, day] = dateStr.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function toDbTimestamp(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr}:00${BR_OFFSET}`;
}

export function dayBounds(dateStr: string): { start: string; end: string } {
  return {
    start: `${dateStr}T00:00:00${BR_OFFSET}`,
    end: `${dateStr}T23:59:59${BR_OFFSET}`,
  };
}

export function dbTimestampToParts(value: string | Date): {
  date: string;
  time: string;
  minutesOfDay: number;
} {
  const parts = getParts(value instanceof Date ? value : new Date(value));
  const time = `${parts.hour}:${parts.minute}`;

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time,
    minutesOfDay: timeToMinutes(time),
  };
}

export function timeToMinutes(timeStr: string): number {
  const [hours, minutes] = timeStr.split(':').map(Number);

  return hours * 60 + minutes;
}

export function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  return `${hours.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
}
