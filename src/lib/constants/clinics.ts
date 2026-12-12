import { createAdminClient } from '@/lib/supabase/server';
import { timeToMinutes } from '@/lib/utils/datetime';

export type ClinicConfig = {
  ownerId: string;
  name: string;
  slug: string | null;
  openMin: number;
  closeMin: number;
  workDays: number[];
  slotMin: number;
};

type ClinicRow = {
  user_id: string;
  name: string;
  slug: string | null;
  open_time: string | null;
  close_time: string | null;
  work_days: number[] | null;
  slot_minutes: number | null;
};

const CACHE_DURATION = 5 * 60 * 1000;
const DEFAULT_OPEN_MIN = 480;
const DEFAULT_CLOSE_MIN = 1080;
const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5];
const DEFAULT_SLOT_MIN = 30;
const clinicsCache = new Map<string, { data: ClinicConfig; ts: number }>();

function getCachedClinic(key: string): ClinicConfig | null {
  const cached = clinicsCache.get(key);
  if (!cached || Date.now() - cached.ts >= CACHE_DURATION) return null;
  return cached.data;
}

function cacheClinic(key: string, clinic: ClinicConfig): ClinicConfig {
  clinicsCache.set(key, { data: clinic, ts: Date.now() });
  return clinic;
}

function parseTime(value: string | null): number | null {
  const time = typeof value === 'string' ? value.slice(0, 5) : '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const minutes = timeToMinutes(time);
  return Number.isFinite(minutes) ? minutes : null;
}

function clinicFromRow(row: ClinicRow): ClinicConfig {
  let openMin = parseTime(row.open_time) ?? DEFAULT_OPEN_MIN;
  let closeMin = parseTime(row.close_time) ?? DEFAULT_CLOSE_MIN;
  if (closeMin <= openMin) {
    openMin = DEFAULT_OPEN_MIN;
    closeMin = DEFAULT_CLOSE_MIN;
  }

  const workDays = Array.isArray(row.work_days)
    && row.work_days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)
    ? [...row.work_days]
    : DEFAULT_WORK_DAYS;
  const slotMin = row.slot_minutes === 15 || row.slot_minutes === 30 || row.slot_minutes === 60
    ? row.slot_minutes
    : DEFAULT_SLOT_MIN;

  return {
    ownerId: row.user_id,
    name: row.name,
    slug: row.slug,
    openMin,
    closeMin,
    workDays,
    slotMin,
  };
}

export async function getClinicBySlug(slug: string): Promise<ClinicConfig | null> {
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return null;

  const key = `slug:${slug}`;
  const cached = getCachedClinic(key);
  if (cached) return cached;

  const supabase = await createAdminClient();
  const { data, error } = await supabase
    .from('clinics')
    .select('*')
    .eq('slug', slug)
    .maybeSingle();

  if (error) throw error;
  return data ? cacheClinic(key, clinicFromRow(data)) : null;
}

export async function getClinicByOwnerId(ownerId: string): Promise<ClinicConfig | null> {
  const key = `owner:${ownerId}`;
  const cached = getCachedClinic(key);
  if (cached) return cached;

  const supabase = await createAdminClient();
  const { data, error } = await supabase
    .from('clinics')
    .select('*')
    .eq('user_id', ownerId)
    .maybeSingle();

  if (error) throw error;
  return data ? cacheClinic(key, clinicFromRow(data)) : null;
}

export async function getFallbackClinic(): Promise<ClinicConfig | null> {
  const ownerId = process.env.CLINIC_OWNER_ID;
  if (!ownerId) return null;

  const clinic = await getClinicByOwnerId(ownerId);
  if (clinic) return clinic;

  return cacheClinic(`owner:${ownerId}`, {
    ownerId,
    name: 'Lumière',
    slug: null,
    openMin: DEFAULT_OPEN_MIN,
    closeMin: DEFAULT_CLOSE_MIN,
    workDays: [...DEFAULT_WORK_DAYS],
    slotMin: DEFAULT_SLOT_MIN,
  });
}
