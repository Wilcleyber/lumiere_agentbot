import { createAdminClient } from '@/lib/supabase/server';
import { getServices } from './services';
import type { Service } from './services';
import type { ClinicConfig } from './clinics';
import {
  addDays,
  dayBounds,
  dbTimestampToParts,
  getBrazilNow,
  getWeekday,
  minutesToTime,
  timeToMinutes,
} from '@/lib/utils/datetime';

const maxSuggestions = 4;
const lookaheadDays = 7;

type BusyInterval = { start: number; end: number };

async function getBusyIntervals(
  clinic: ClinicConfig,
  fromDate: string,
  toDate: string
): Promise<Map<string, BusyInterval[]>> {
  const supabase = await createAdminClient();
  const from = dayBounds(fromDate);
  const to = dayBounds(toDate);
  const { data, error } = await supabase
    .from('appointments')
    .select('date, service_id, duration_at_time')
    .eq('user_id', clinic.ownerId)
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

  const services = await getServices(clinic.ownerId);
  const durations = new Map<string, number>();
  for (const service of services) {
    if (service.duration !== null) durations.set(service.id, service.duration);
  }
  const busy = new Map<string, BusyInterval[]>();

  for (const appointment of data ?? []) {
    const parts = dbTimestampToParts(appointment.date);
    const duration = appointment.duration_at_time
      ?? durations.get(appointment.service_id)
      ?? clinic.slotMin;
    const intervals = busy.get(parts.date) ?? [];
    intervals.push({
      start: parts.minutesOfDay,
      end: parts.minutesOfDay + duration,
    });
    busy.set(parts.date, intervals);
  }

  return busy;
}

export async function getNextAvailableSlots(clinic: ClinicConfig, service: Service) {
  try {
    const now = getBrazilNow();
    const serviceDuration = service.duration ?? clinic.slotMin;
    const endDate = addDays(now.dateStr, lookaheadDays - 1);
    const busy = await getBusyIntervals(clinic, now.dateStr, endDate);
    const availableSlots: { date: string; time: string; label: string }[] = [];

    for (let dayOffset = 0; dayOffset < lookaheadDays; dayOffset++) {
      const date = addDays(now.dateStr, dayOffset);
      if (!clinic.workDays.includes(getWeekday(date))) continue;

      for (
        let start = clinic.openMin;
        start + serviceDuration <= clinic.closeMin;
        start += clinic.slotMin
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

        if (availableSlots.length >= maxSuggestions) return availableSlots;
      }
    }

    return availableSlots;
  } catch {
    return [];
  }
}

export async function isSlotAvailable(
  clinic: ClinicConfig,
  dateStr: string,
  timeStr: string,
  durationMin: number
): Promise<boolean> {
  const now = getBrazilNow();
  const start = timeToMinutes(timeStr);
  const end = start + durationMin;

  if (!clinic.workDays.includes(getWeekday(dateStr))) return false;
  if (start < clinic.openMin || end > clinic.closeMin) return false;
  if ((start - clinic.openMin) % clinic.slotMin !== 0) return false;
  if (dateStr < now.dateStr || (dateStr === now.dateStr && start <= now.minutesOfDay)) {
    return false;
  }

  try {
    const busy = await getBusyIntervals(clinic, dateStr, dateStr);
    return !(busy.get(dateStr) ?? []).some(
      interval => start < interval.end && interval.start < end
    );
  } catch {
    return false;
  }
}
