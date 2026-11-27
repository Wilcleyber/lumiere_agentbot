# 🗺️ MAPA DO PROJETO: Lumière Agentbot (Luna)

> Use este arquivo como índice: identifique o **sintoma**, vá direto ao **arquivo** indicado.
> Gerado a partir dos arquivos do projeto em 21/11/2026. Se a estrutura mudar, atualize aqui.

---

## 1. Visão geral

Chatbot de agendamento para clínica. A cliente conversa com a **Luna** (IA) numa página web; a IA extrai serviço, horário, nome e telefone, e grava o agendamento no **Supabase**. Um **Dashboard** separado (outro projeto/deploy) mostra os agendamentos.

**Stack real (conforme `package.json`):** Next.js 15 (App Router) · React 19 · Vercel AI SDK v4 (`ai`, `@ai-sdk/groq`, `@ai-sdk/react`) · Groq (`llama-3.1-8b-instant`) · Supabase · Tailwind 3 · TypeScript.

> ⚠️ O README fala em "Next 14 / React 18 / Shadcn/UI". O código usa Next 15 / React 19 e **não** tem Shadcn instalado. O README está desatualizado.

---

## 2. Estrutura de arquivos

```
/
├── package.json / package-lock.json     Dependências e scripts (dev, build, start)
├── next.config.mjs                      Config do Next (vazia)
├── tailwind.config.ts / postcss.config.mjs   Config de estilo
├── tsconfig.json                        Alias "@/" → "./src/"
├── .eslintrc.json                       Lint (next/core-web-vitals + typescript)
├── vercel.json                          Cron do keep-alive
├── .gitignore · LICENSE (MIT) · README.md
└── src/
    ├── app/
    │   ├── layout.tsx                   Layout raiz (título, lang pt-br, fundo)
    │   ├── globals.css                  Tailwind + variáveis de cor
    │   ├── page.tsx                     ⭐ INTERFACE DO CHAT (único front)
    │   └── api/
    │       ├── chat/route.ts            ⭐ CÉREBRO DA LUNA (POST)
    │       ├── cron/keep-alive/route.ts Mantém o Supabase acordado
    │       ├── test-db/route.ts         Teste: lista serviços
    │       ├── test-appointments/route.ts  Teste: busca horários livres
    │       └── test-booking/route.ts    Teste: GRAVA agendamento de teste
    └── lib/
        ├── supabase/server.ts           Clientes Supabase (admin e normal)
        ├── constants/
        │   ├── services.ts              Busca/cache de serviços + menu em texto
        │   ├── appointments.ts          Cálculo de horários disponíveis
        │   └── booking.ts               Grava cliente + agendamento
        └── utils/interpreter.ts         Extrator por regex (⚠️ NÃO usado hoje)
```

---

## 3. Fluxo principal (uma mensagem do usuário)

```
page.tsx (useChat)
   │  POST /api/chat  { messages }
   ▼
api/chat/route.ts
   1. Calcula data de hoje (fuso America/Sao_Paulo)           → brDate
   2. generateText (Groq) extrai JSON do formulário           → form {servico, horario, nome, telefone}
   3. getServices()  (services.ts, com cache)                 → acha servicoSelecionado
   4. getNextAvailableSlots() (appointments.ts)               → slots / melDosHorarios
   5. Se form completo → finalizeBooking() (booking.ts)       → grava no Supabase
   6. streamText (Groq) com system prompt da Luna             → resposta em stream
   ▼
page.tsx exibe a resposta
```

---

## 4. Detalhe por arquivo

### `src/app/page.tsx` — Interface do chat
- Usa `useChat({ api: '/api/chat' })`. Mostra `messages`, input, botão Enviar, "Luna está pensando...".
- Auto-scroll via `scrollRef` + `useEffect`.
- Renderiza `m.content` (só texto).
- Cores/estilo: classes Tailwind inline (header `slate-900`, botão `emerald`).
- **Mexer aqui para:** visual do chat, textos de placeholder, comportamento de scroll, tratamento de erro no cliente (`onError`).

### `src/app/layout.tsx`
- Título da aba ("Lumière V2"), `lang="pt-br"`, fundo `bg-slate-50`.

### `src/app/api/chat/route.ts` — Cérebro da Luna
| Bloco | O que faz |
|---|---|
| Data/hora | `brDate` (YYYY-MM-DD em America/Sao_Paulo) |
| PASSO 1 | `generateText` extrai o JSON do formulário a partir de **todas** as mensagens |
| Lógica de negócio | Casa o serviço extraído com os do banco; busca slots |
| Disparo | Se `telefone + horario + servico + nome` → chama `finalizeBooking` (sem `await`) |
| Resposta | `streamText` com `recentMessages` (últimas 6) e system prompt com estado do formulário |
- Modelo usado nas duas chamadas: `llama-3.1-8b-instant`.
- **Mexer aqui para:** personalidade/regras da Luna (system prompt), campos extraídos, quando o agendamento é disparado, modelo de IA.

### `src/lib/constants/services.ts`
- `getServices()` → lê `services(name, price, duration, user_id)`; **cache em memória de 30 min** (`CACHE_DURATION`). Em erro, devolve o cache antigo ou `[]`.
- `getServicesAsText()` → monta o menu `- Nome: R$ preço` para o prompt.
- **Mexer aqui para:** serviço novo não aparece (cache!), formato do menu.

### `src/lib/constants/appointments.ts` — Horários disponíveis
- `getNextAvailableSlots(serviceName)`:
  - Procura próximos **7 dias**, pula **sábado e domingo**.
  - Gera slots de **08:00 a 17:30**, de 30 em 30 min.
  - Remove ocupados (`appointments` com `status = 'pending'` do dono).
  - Se for hoje, ignora horários que já passaram.
  - Para ao juntar **4 slots** (limite fixo).
  - Retorna `{ date, time, label }`.
- **Mexer aqui para:** horário de funcionamento, dias da semana, duração do slot, quantidade de opções, regra de ocupação.

### `src/lib/constants/booking.ts` — Gravação
- `finalizeBooking(name, phone, serviceName, time, date)`:
  1. Busca serviço por `ilike %nome%` → pega `id`, `price`, `user_id` (dono).
  2. Busca cliente por `phone + user_id`; se não existir, cria.
  3. Insere em `appointments` com `status: 'pending'`, `date: "${date} ${time}:00"`, `price_at_time`.
- Usa **admin client** (service role, ignora RLS).
- **Mexer aqui para:** colunas gravadas, status inicial, formato de data/hora, criação de cliente.

### `src/lib/supabase/server.ts`
- `createAdminClient()` → service role key (acesso total, sem sessão). Usado em `booking.ts` e importado no `chat/route.ts`.
- `createClient()` → `@supabase/ssr` com cookies + **anon key** (sujeito a RLS). Usado em `services.ts`, `appointments.ts` e `keep-alive`.

### `src/lib/utils/interpreter.ts`
- `interpretScheduleIntent(text)` extrai hora, telefone e nome por regex.
- **Não é importado por nenhum arquivo atual.** Sobra de uma versão anterior (antes da extração por IA).

### Rotas de apoio
| Rota | Função | Observação |
|---|---|---|
| `GET /api/cron/keep-alive` | Faz um `select` em `services` | Agendada em `vercel.json`: `0 12 * * *` (12:00 UTC = 09:00 Brasília) |
| `GET /api/test-db` | Lista serviços | Teste de conexão |
| `GET /api/test-appointments` | Slots de "Limpeza de Pele" | Teste |
| `GET /api/test-booking` | **Grava** agendamento fake (Wil Testador, 29/04/2026 11:30) | Data fixa no passado agora; rota pública |

---

## 5. Banco de dados (Supabase) — tabelas inferidas do código

| Tabela | Colunas usadas |
|---|---|
| `services` | `id`, `name`, `price`, `duration`, `user_id` |
| `clients` | `id`, `name`, `phone`, `user_id` |
| `appointments` | `client_id`, `service_id`, `user_id`, `date` (timestamp), `status`, `price_at_time` |

`user_id` = dono da clínica (multi-tenant simples). Toda consulta filtra/propaga por ele.

---

## 6. Variáveis de ambiente (`.env.local` / painel da Vercel)

| Variável | Usada em |
|---|---|
| `GROQ_API_KEY` | `api/chat/route.ts` |
| `NEXT_PUBLIC_SUPABASE_URL` | `supabase/server.ts` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `supabase/server.ts` (`createClient`) |
| `SUPABASE_SERVICE_ROLE_KEY` | `supabase/server.ts` (`createAdminClient`) |

---

## 7. 🔎 Guia de diagnóstico: "Se acontecer X, vá em Y"

| Sintoma | Onde olhar primeiro |
|---|---|
| Chat não abre / visual quebrado | `page.tsx`, `layout.tsx`, `globals.css`, `tailwind.config.ts` |
| Mensagem enviada e nada responde / "Erro interno" | `api/chat/route.ts` (catch "💥 Erro Fatal"), `GROQ_API_KEY`, limite de uso do Groq |
| Luna "esquece" dados ou pergunta de novo | Extração JSON no PASSO 1 de `chat/route.ts` (modelo 8b pode errar; `JSON.parse` falho zera o formulário) |
| Luna responde fora do fluxo / muda de personalidade | System prompt em `chat/route.ts` (bloco 4) |
| Serviço não é reconhecido | `services.ts` (cache 30 min) e o casamento de nomes em `chat/route.ts` |
| Serviço novo/preço novo não aparece | Cache em `services.ts` (espere 30 min ou reinicie o servidor) |
| Menu de serviços vazio ("não temos serviços") | RLS da tabela `services` (usa anon key), `services.ts` |
| Não oferece horários / lista errada | `appointments.ts` (dias, janela 8–17:30, limite de 4, filtro `pending`) |
| Horário ocupado sendo oferecido | `appointments.ts`: consulta usa **anon key + RLS**; se RLS bloquear a leitura de `appointments`, nada aparece como ocupado |
| Horário oferecido some ou cai no dia errado | Fuso em `appointments.ts` (`toISOString()` sobre data convertida) |
| Agendamento não grava | `booking.ts` + log "❌ Erro ao salvar" (erro é só logado, o usuário não vê); service role key; nome exato do serviço; colunas NOT NULL |
| Agendamento duplicado | `chat/route.ts` bloco 3: dispara a cada mensagem enquanto o formulário estiver completo |
| Cliente duplicado | `booking.ts` passo 2 (busca por `phone + user_id`) |
| Data gravada errada | `dataParaAgendamento` em `chat/route.ts` e `finalTimestamp` em `booking.ts` |
| Banco "dormindo" / primeira chamada lenta | `api/cron/keep-alive` e `vercel.json` |
| Erro no build da Vercel | `package.json`, `tsconfig.json`, `.eslintrc.json` (uso de `any` pode gerar avisos de lint) |
| Dashboard não mostra o agendamento | Projeto do Dashboard (fora deste repo); aqui só conferir o insert em `booking.ts` |

---

## 8. ⚠️ Pontos de atenção encontrados (candidatos a bugs futuros)

1. **Agendamento duplicado:** em `chat/route.ts`, `finalizeBooking` roda toda vez que o formulário está completo, e a extração relê a conversa inteira. Cada mensagem depois da confirmação pode criar outro registro. Falta uma trava (ex.: flag/verificação de agendamento já existente).
2. **`finalizeBooking` sem `await`:** a Luna pode confirmar mesmo que a gravação falhe; o erro só vai para o log.
3. **Conflito de horário não revalidado:** `booking.ts` não confere se o horário ainda está livre antes de inserir.
4. **Horário escolhido fora dos 4 slots:** só acha a data correta se o horário estiver entre os 4 oferecidos; senão `dataParaAgendamento` fica como **hoje**.
5. **Leitura de `appointments` com anon key:** se o RLS estiver ativo, a lista de ocupados pode vir vazia (leva a conflitos). Escrita usa service role, leitura não.
6. **Fuso horário:** `appointments.ts` converte "agora" para São Paulo e depois usa `toISOString()` (UTC), o que pode deslocar o dia. O comentário em `booking.ts` diz "Fuso -03:00", mas o timestamp é gravado sem offset.
7. **Rotas de teste e cron públicas:** `/api/test-booking` escreve no banco sem autenticação; o cron não valida `CRON_SECRET`. Considere proteger ou remover em produção.
8. **Dependência de `.single()`:** em `booking.ts`, `ilike` com `.single()` falha se dois serviços casarem com o nome (ex.: "Limpeza" e "Limpeza de Pele").
9. **Código morto:** `interpreter.ts` não é usado; `createAdminClient` é instanciado em `chat/route.ts` mas não é usado ali; `generateText` roda sobre **todo** o histórico (custo/limite de tokens cresce).
10. **Documentação desatualizada:** README cita Next 14/React 18/Shadcn/Realtime; o código usa Next 15/React 19 e não implementa Realtime neste repo. O diagrama Mermaid do README está sem o bloco ` ```mermaid `, então não renderiza.
11. **Organização:** lógica de negócio (`booking.ts`, `appointments.ts`, `services.ts`) está dentro de `lib/constants/`; o nome sugere constantes, mas são serviços. Mover para `lib/services/` facilitaria a leitura.

---

## 9. Comandos úteis

```bash
npm run dev      # desenvolvimento
npm run build    # build de produção
npm run start    # roda o build
```

Rotas para testar manualmente (local): `/api/test-db` → `/api/test-appointments` → `/api/test-booking`.

---

## 10. Links do ecossistema (do README)

- Agente (Luna): https://lumiere-agentbot.vercel.app/
- Dashboard: https://lumiere-ten-vert.vercel.app
- Demo em GIF: `media/Demo.gif` (não incluso nos arquivos analisados)
