import { createAdminClient } from '@/lib/supabase/server';
import { isSlotAvailable } from './appointments';
import { toDbTimestamp } from '@/lib/utils/datetime';
import type { ClinicConfig } from './clinics';

export type BookingResult =
  | { success: true; alreadyExists: boolean; appointmentId: string }
  | {
      success: false;
      reason: 'SERVICE_NOT_FOUND' | 'SLOT_UNAVAILABLE' | 'DB_ERROR';
      message?: string;
    };

export async function finalizeBooking({
  clinic,
  serviceId,
  name,
  phone,
  time,
  date,
}: {
  clinic: ClinicConfig;
  serviceId: string;
  name: string;
  phone: string;
  time: string;
  date: string;
}): Promise<BookingResult> {
  try {
    const supabase = await createAdminClient();
    const { data: service, error: serviceErr } = await supabase
      .from('services')
      .select('id, price, duration, user_id')
      .eq('id', serviceId)
      .eq('user_id', clinic.ownerId)
      .maybeSingle();

    if (serviceErr) return { success: false, reason: 'DB_ERROR' };
    if (!service) return { success: false, reason: 'SERVICE_NOT_FOUND' };

    const ownerId = clinic.ownerId;
    const normalizedPhone = phone.replace(/\D/g, '');
    const { data: foundClient, error: clientSearchError } = await supabase
      .from('clients')
      .select('id')
      .eq('phone', normalizedPhone)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (clientSearchError) return { success: false, reason: 'DB_ERROR' };

    let client = foundClient;
    if (!client) {
      const { data: newClient, error: clientError } = await supabase
        .from('clients')
        .insert([{ name, phone: normalizedPhone, user_id: ownerId }])
        .select('id')
        .single();
      if (clientError || !newClient) return { success: false, reason: 'DB_ERROR' };
      client = newClient;
    }

    const timestamp = toDbTimestamp(date, time);
    const { data: existingAppointment, error: existingError } = await supabase
      .from('appointments')
      .select('id')
      .eq('user_id', ownerId)
      .eq('client_id', client.id)
      .eq('service_id', service.id)
      .eq('date', timestamp)
      .neq('status', 'canceled')
      .maybeSingle();

    if (existingError) return { success: false, reason: 'DB_ERROR' };
    if (existingAppointment) {
      return {
        success: true,
        alreadyExists: true,
        appointmentId: existingAppointment.id,
      };
    }

    const duration = service.duration ?? clinic.slotMin;
    if (!(await isSlotAvailable(clinic, date, time, duration))) {
      return { success: false, reason: 'SLOT_UNAVAILABLE' };
    }

    const { data: appointment, error: bookingError } = await supabase
      .from('appointments')
      .insert([{
        client_id: client.id,
        service_id: service.id,
        user_id: ownerId,
        date: timestamp,
        status: 'pending',
        price_at_time: service.price,
        duration_at_time: duration,
      }])
      .select('id')
      .single();

    if (bookingError?.code === '23505') {
      return { success: false, reason: 'SLOT_UNAVAILABLE' };
    }
    if (bookingError || !appointment) return { success: false, reason: 'DB_ERROR' };

    return {
      success: true,
      alreadyExists: false,
      appointmentId: appointment.id,
    };
  } catch {
    return { success: false, reason: 'DB_ERROR' };
  }
}
