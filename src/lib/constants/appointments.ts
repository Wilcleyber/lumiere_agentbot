import { createAdminClient } from '@/lib/supabase/server';
import { getServices } from './services';
import {
  addDays,
  dayBounds,
  dbTimestampToParts,
  getBrazilNow,
  getWeekday,
  minutesToTime,
  timeToMinutes,
} from '@/lib/utils/datetime';

const BUSINESS = {
  openMin: 8 * 60,
  closeMin: 18 * 60,
  slotMin: 30,
  workDays: [1, 2, 3, 4, 5],
  maxSuggestions: 4,
  lookaheadDays: 7,
};

type BusyInterval = { start: number; end: number };

async function getBusyIntervals(
  ownerId: string,
  fromDate: string,
  toDate: string
): Promise<Map<string, BusyInterval[]>> {
  const supabase = await createAdminClient();
  const from = dayBounds(fromDate);
  const to = dayBounds(toDate);
  const { data, error } = await supabase
    .from('appointments')
    .select('date, service_id')
    .eq('user_id', ownerId)
    .neq('status', 'canceled')
    .gte('date', from.start)
    .lte('date', to.end);

  if (error) {
    console.error(
      'Erro ao consultar horários ocupados:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    throw error;
  }

  const services = await getServices();
  const durations = new Map<string, number>();
  for (const service of services) {
    if (service.user_id === ownerId) {
      durations.set(service.id, service.duration || BUSINESS.slotMin);
    }
  }
  const busy = new Map<string, BusyInterval[]>();

  for (const appointment of data ?? []) {
    const parts = dbTimestampToParts(appointment.date);
    const duration = durations.get(appointment.service_id) || BUSINESS.slotMin;
    const intervals = busy.get(parts.date) ?? [];
    intervals.push({
      start: parts.minutesOfDay,
      end: parts.minutesOfDay + duration,
    });
    busy.set(parts.date, intervals);
  }

  return busy;
}

export async function getNextAvailableSlots(serviceName: string) {
  try {
    const services = await getServices();
    const service = services.find(s =>
      s.name.toLowerCase().includes(serviceName.toLowerCase())
    );
    if (!service) return [];

    const now = getBrazilNow();
    const serviceDuration = service.duration || BUSINESS.slotMin;
    const endDate = addDays(now.dateStr, BUSINESS.lookaheadDays - 1);
    const busy = await getBusyIntervals(service.user_id, now.dateStr, endDate);
    const availableSlots: { date: string; time: string; label: string }[] = [];

    for (let dayOffset = 0; dayOffset < BUSINESS.lookaheadDays; dayOffset++) {
      const date = addDays(now.dateStr, dayOffset);
      if (!BUSINESS.workDays.includes(getWeekday(date))) continue;

      for (
        let start = BUSINESS.openMin;
        start + serviceDuration <= BUSINESS.closeMin;
        start += BUSINESS.slotMin
      ) {
        if (dayOffset === 0 && start <= now.minutesOfDay) continue;

        const end = start + serviceDuration;
        const overlaps = (busy.get(date) ?? []).some(
          interval => start < interval.end && interval.start < end
        );
        if (overlaps) continue;

        const time = minutesToTime(start);
        const [, month, day] = date.split('-');
        const label = dayOffset === 0
          ? `hoje às ${time}`
          : dayOffset === 1
            ? `amanhã às ${time}`
            : `dia ${Number(day)}/${Number(month)} às ${time}`;
        availableSlots.push({ date, time, label });

        if (availableSlots.length >= BUSINESS.maxSuggestions) return availableSlots;
      }
    }

    return availableSlots;
  } catch {
    return [];
  }
}

export async function isSlotAvailable(
  ownerId: string,
  dateStr: string,
  timeStr: string,
  durationMin: number
): Promise<boolean> {
  const now = getBrazilNow();
  const start = timeToMinutes(timeStr);
  const end = start + durationMin;

  if (!BUSINESS.workDays.includes(getWeekday(dateStr))) return false;
  if (start < BUSINESS.openMin || end > BUSINESS.closeMin) return false;
  if (dateStr < now.dateStr || (dateStr === now.dateStr && start <= now.minutesOfDay)) {
    return false;
  }

  try {
    const busy = await getBusyIntervals(ownerId, dateStr, dateStr);
    return !(busy.get(dateStr) ?? []).some(
      interval => start < interval.end && interval.start < end
    );
  } catch {
    return false;
  }
}
