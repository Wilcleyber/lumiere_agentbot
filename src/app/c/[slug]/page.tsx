import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ChatWindow from '@/components/chat/ChatWindow';
import { getClinicBySlug } from '@/lib/constants/clinics';

export const dynamic = 'force-dynamic';

type ClinicPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: ClinicPageProps): Promise<Metadata> {
  const { slug } = await params;
  const clinic = await getClinicBySlug(slug);
  return { title: clinic ? `${clinic.name} | Luna` : 'Clínica não encontrada' };
}

export default async function ClinicPage({ params }: ClinicPageProps) {
  const { slug } = await params;
  const clinic = await getClinicBySlug(slug);
  if (!clinic) notFound();

  return <ChatWindow slug={slug} clinicName={clinic.name} />;
}
