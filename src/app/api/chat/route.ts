import { createGroq } from '@ai-sdk/groq';
import { streamText, generateText } from 'ai';
import { getServicesAsText, getServices } from '@/lib/constants/services';
import { getNextAvailableSlots } from '@/lib/constants/appointments';
import { finalizeBooking } from '@/lib/constants/booking';
import { getClinicBySlug, getFallbackClinic } from '@/lib/constants/clinics';
import { createAdminClient } from '@/lib/supabase/server';
import { getBrazilNow, minutesToTime } from '@/lib/utils/datetime';

export const dynamic = 'force-dynamic';
const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
const MODEL_ID = 'openai/gpt-oss-20b';

export async function POST(req: Request) {
  try {
    const { messages, slug } = await req.json();
    const clinic = slug !== undefined
      ? await getClinicBySlug(slug)
      : await getFallbackClinic();
    if (!clinic) {
      return slug !== undefined
        ? Response.json({ error: 'CLINIC_NOT_FOUND' }, { status: 404 })
        : Response.json({ error: 'CLINIC_REQUIRED' }, { status: 400 });
    }

    const lastUserMessage = messages.filter((m: any) => m.role === 'user').at(-1)?.content || "";
    const recentMessages = messages.slice(-6);
    const supabase = await createAdminClient();

    // 1. DATA E HORA
    const brDate = getBrazilNow().dateStr;

    // 🧠 PASSO 1: A LUNA "PENSANDO" (EXTRAÇÃO SEMÂNTICA)
    const { text: extractedJson } = await generateText({
      model: groq(MODEL_ID),
      system: `Analise a conversa e extraia os dados para o formulário. 
               Seja preciso. Se o usuário mudar de ideia, use a última informação.
               Converta horas para HH:mm.
               Retorne APENAS um JSON: {"servico": string|null, "horario": string|null, "nome": string|null, "telefone": string|null}`,
      prompt: `Conversa Recente: ${messages.map((m: any) => `${m.role}: ${m.content}`).join('\n')}`,
    });

    let form;
    try { 
        form = JSON.parse(extractedJson); 
        console.log("📝 Formulário Preenchido pela IA:", form);
    } catch { 
        form = { servico: null, horario: null, nome: null, telefone: null }; 
    }

    // 2. LOGICA DE NEGÓCIO (SERVIÇOS E SLOTS)
    const servicesRaw = await getServices(clinic.ownerId);
    const menuDeServicos = await getServicesAsText(clinic.ownerId);
    
    // Busca o objeto do serviço no banco com base no nome que a IA extraiu
    let servicoSelecionado = servicesRaw.find(s => 
        form.servico?.toLowerCase().includes(s.name.toLowerCase()) || 
        s.name.toLowerCase().includes(form.servico?.toLowerCase())
    );

    let melDosHorarios = "";
    let dataParaAgendamento = brDate;

    if (servicoSelecionado) {
      const slots = await getNextAvailableSlots(clinic, servicoSelecionado);
      
      if (form.horario) {
        const slotEscolhido = slots.find(s => s.time === form.horario);
        if (slotEscolhido) dataParaAgendamento = slotEscolhido.date;
      }

      if (!form.horario && slots.length > 0) {
        melDosHorarios = `\n\nHORÁRIOS DISPONÍVEIS: ${slots.map(s => s.label).join(', ')}.`;
      }
    }

    // 3. DISPARO DO AGENDAMENTO (O Finalizador)
    let bookingStatus:
      | 'CONFIRMADO'
      | 'JÁ ESTAVA CONFIRMADO'
      | 'HORÁRIO INDISPONÍVEL'
      | 'ERRO'
      | 'NÃO INICIADO' = 'NÃO INICIADO';
    if (form.telefone && form.horario && servicoSelecionado && form.nome) {
       console.log("🚀 AGENDAMENTO VALIDADO! Enviando para o banco...");
       try {
         const bookingResult = await finalizeBooking({
           clinic,
           serviceId: servicoSelecionado.id,
           name: form.nome,
           phone: form.telefone,
           time: form.horario,
           date: dataParaAgendamento,
         });
         bookingStatus = bookingResult.success
           ? bookingResult.alreadyExists ? 'JÁ ESTAVA CONFIRMADO' : 'CONFIRMADO'
           : bookingResult.reason === 'SLOT_UNAVAILABLE' ? 'HORÁRIO INDISPONÍVEL' : 'ERRO';
       } catch {
         bookingStatus = 'ERRO';
       }
    }

    // 4. RESPOSTA FLUIDA DA LUNA
    return streamText({
      model: groq(MODEL_ID),
      messages: recentMessages,
      system: `Você é a Luna, atendente da Clínica ${clinic.name}. ✨
      Funcionamento: ${clinic.workDays.map(day => ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][day]).join(', ') || 'nenhum dia'} — ${minutesToTime(clinic.openMin)} às ${minutesToTime(clinic.closeMin)}.
      
      DADOS DO FORMULÁRIO ATUAL:
      - SERVIÇO: ${servicoSelecionado?.name || 'Pendente'}
      - HORA: ${form.horario || 'Pendente'}
      - CLIENTE: ${form.nome || 'Pendente'}
      - TELEFONE: ${form.telefone || 'Pendente'}
      STATUS DO AGENDAMENTO: ${bookingStatus}

      Só diga que o agendamento está confirmado se o status for CONFIRMADO ou JÁ ESTAVA CONFIRMADO. Se for HORÁRIO INDISPONÍVEL, peça desculpas e ofereça outro horário da lista. Se for ERRO, peça para tentar novamente.

      SUA MISSÃO:
      1. Siga o fluxo: Saudação -> Serviço -> Horário -> Nome/Tel -> Confirmação.
      2. Use os dados acima para saber onde você está na conversa.
      3. Se o serviço já está definido, não ofereça o menu novamente.
      4. Ofereça os horarios da lista "HORÁRIOS DISPONÍVEIS", e so aceite eles como opção valida!
      4. Se o telefone falta, peça-o gentilmente.
      
      DISPONIBILIDADE REAL (Hoje é ${brDate}):
      ${melDosHorarios || 'Consulte o cliente sobre o horário preferido.'}
      
      MENU:
      ${menuDeServicos}`,
    }).toDataStreamResponse();

  } catch (error) {
    console.error("💥 Erro Fatal:", error);
    return new Response("Erro interno", { status: 500 });
  }
}
