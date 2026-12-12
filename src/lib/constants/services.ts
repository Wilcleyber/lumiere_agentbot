import { createAdminClient } from '@/lib/supabase/server';

export interface Service {
  id: string;
  name: string;
  price: number;
  duration: number | null;
  user_id: string;
}

const servicesCache = new Map<string, { data: Service[]; ts: number }>();
const CACHE_DURATION = 5 * 60 * 1000;

export async function getServices(ownerId: string): Promise<Service[]> {
  const now = Date.now();
  const cached = servicesCache.get(ownerId);

  if (cached && now - cached.ts < CACHE_DURATION) {
    return cached.data;
  }

  try {
    const supabase = await createAdminClient();
    const { data, error } = await supabase
      .from('services')
      .select('id, name, price, duration, user_id')
      .eq('user_id', ownerId);

    if (error) throw error;

    const services = (data ?? []) as Service[];
    servicesCache.set(ownerId, { data: services, ts: now });
    return services;
  } catch (error) {
    console.error("❌ Erro ao buscar serviços:", error);
    return cached?.data ?? [];
  }
}

export async function getServicesAsText(ownerId: string): Promise<string> {
  const services = await getServices(ownerId);
  
  if (!services || services.length === 0) {
    return "No momento, não temos serviços cadastrados.";
  }

  return services
    .map(s => `- ${s.name}: R$ ${s.price}`)
    .join('\n');
}
