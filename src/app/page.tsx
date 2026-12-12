import ChatWindow from '@/components/chat/ChatWindow';
import { getFallbackClinic } from '@/lib/constants/clinics';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const clinic = await getFallbackClinic();
  return <ChatWindow clinicName={clinic?.name ?? 'Lumière'} />;
}
