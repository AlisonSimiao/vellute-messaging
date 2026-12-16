# Runbook — vellute-messaging

Procedimentos operacionais do piloto. Escopo do piloto: uma organização, uma conexão
WhatsApp compartilhada, envio por template, status por webhook e opt-out.

## 1. Deploy e migração

1. `npm run lint && npm run typecheck && npm test` (deve ficar verde).
2. Migração é **manual**, nunca no build:
   ```bash
   DIRECT_URL="postgresql://…" npm run prisma:deploy
   ```
   `DATABASE_URL` (pooler) é do runtime; `DIRECT_URL` (host direto, role owner) só existe
   para migrar. As migrações são aditivas; a de retry (`202612141400_message_retry`) adiciona
   coluna anulável e índice, sem downtime.
3. Deploy da aplicação.
4. Smoke test: `GET /v1/health` deve retornar `status: ok` e `database: ok`.

### Conexão por organização (ADR-0018) — migração em duas fases

`whatsapp_connections` deixa de ter `tenantId` e passa a ter `organizationId`. A mudança é
feita em duas migrações para o código antigo continuar funcionando durante o deploy:

1. Antes de subir o código novo, aplicar só a FASE 1 (compatível com os dois códigos):
   ```bash
   DIRECT_URL="postgresql://…" npx prisma migrate deploy
   # ou, manualmente, só o SQL de 202612141800_organization_connection
   ```
2. Subir o código novo e conferir `/v1/health` + um envio de teste.
3. Aplicar a FASE 2 (`202612141900_connection_drop_tenant`), que remove `tenantId`.
   Se o passo 2 falhar, a FASE 2 não deve ser aplicada e o rollback do código continua
   possível (a FASE 1 é retrocompatível).

## 2. Sweep e retentativa

O `POST /messages` responde `202` antes de chamar a Meta e despacha logo depois da resposta
(`after()` do Next.js, best-effort). Se o despacho não rodar, a mensagem fica `QUEUED` (ou
`DISPATCHING` vencida) e o sweep a despacha. Falha **transitória** (429/5xx) volta a
mensagem para `QUEUED` com `nextAttemptAt`; o sweep despacha as vencidas e recupera mensagens
presas em `DISPATCHING`.

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `SWEEP_SECRET` | — | obrigatório; sem ele o sweep responde 503 |
| `SWEEP_BATCH_SIZE` | 25 | mensagens por passagem |
| `MESSAGE_MAX_ATTEMPTS` | 5 | total de tentativas, contando a primeira |
| `MESSAGE_RETRY_BASE_SECONDS` | 30 | espera após a 1ª falha; dobra a cada tentativa |
| `MESSAGE_RETRY_MAX_SECONDS` | 900 | teto da espera |
| `MESSAGE_DISPATCH_STALE_SECONDS` | 300 | idade para recuperar `DISPATCHING` |

Chamada:

```bash
curl -fsS -X POST https://message.vellute.online/v1/internal/sweep \
  -H "Authorization: Bearer $SWEEP_SECRET"
# {"reclaimed":0,"dispatched":0}
```

Agendamento:

- **Agora (Vercel)**: cron externo gratuito (ex.: cron-job.org) a cada 5 minutos apontando
  para o endpoint com o header acima. O cron da Vercel no plano Hobby roda só 1×/dia, então
  não use para retry.
- **Netlify**: Scheduled Function a cada 1–5 minutos chamando a mesma rota (ver §7).

## 3. Falha transitória vs permanente

- Transitória: `429`, `5xx`, `131000` (erro genérico da Meta) → retenta até `MESSAGE_MAX_ATTEMPTS`.
- Permanente: 4xx de negócio (template inexistente, opt-out, número inválido) → `FAILED`
  imediatamente, com `providerErrorCode`, `providerErrorTitle` e `providerErrorMessage`.
- `404`/`401` de configuração (token revogado) **não** é transitório; não entra em retry.

Diagnóstico:

```sql
select id, status, "nextAttemptAt", "providerErrorCode", "providerErrorMessage"
from messages
where status in ('QUEUED','DISPATCHING')
order by "createdAt";
```

Detalhe com histórico de tentativas: `GET /v1/tenants/{tenantId}/messages/{messageId}`
(inclui `attempts[]` e `nextAttemptAt`).

## 4. Mensagem presa

1. `status = DISPATCHING` há mais de `MESSAGE_DISPATCH_STALE_SECONDS`: o sweep devolve para
   `QUEUED` e loga `reclaimed stale dispatching messages`.
2. Se o sweep não rodou, force manualmente:
   ```sql
   update messages set status = 'QUEUED', "nextAttemptAt" = now() where id = '<id>';
   ```
   Depois chame o sweep.
3. **Atenção:** recuperar `DISPATCHING` pode duplicar a mensagem se a Meta já tiver recebido.
   Para lembrete, duplicata é preferível a perda; registre no log do incidente.

## 5. Reprocessar uma mensagem que falhou em definitivo

Não reenvie com a mesma `Idempotency-Key` — a resposta antiga é devolvida. Use uma chave nova:

```bash
node --env-file=.env scripts/send-test-message.mjs \
  --to +5516... --template lembrete_agendamento \
  --params '["Nome","Clínica","Profissional","dd/mm/aaaa","hh:mm"]'
```

## 6. Token da Meta e conexão

- Token por conexão é cifrado com `ENCRYPTION_MASTER_KEY`. `keyId` divergente = falha de
  decriptação (503, `dispatch_error`).
- Sem rotina de refresh: se o token expirar, todo envio falha com 401 da Meta. Recrie a conexão:
  ```bash
  CONNECTION_TOKEN="<token novo>" npm run connection:create
  ```
- Verificação ponta a ponta: envie um template para um número de teste e confirme `DELIVERED`
  em `GET /messages/{id}`.

## 7. Próximo host (Netlify)

- `netlify.toml`: build `npm run build`, publish `.next` (adapter OpenNext automático).
- Não rodar `prisma migrate deploy` no build.
- `DATABASE_URL` no pooler do Neon.
- Sweep como Scheduled Function:
  ```ts
  export default async () => {
    await fetch(`${process.env.SITE_URL}/v1/internal/sweep`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SWEEP_SECRET}` },
    });
  };
  export const config = { schedule: "*/5 * * * *" };
  ```
  Scheduled Functions têm limite de 30s e cobram compute em créditos; 5 minutos é o equilíbrio.

## 8. Webhook da Meta parado

1. Confira `webhook_events` recentes (`status`, `lastError`, `attempts`).
2. A Meta reenvia por até 7 dias; eventos duplicados são deduplicados por `dedupeKey`.
3. `GET /webhooks/meta` valida `hub.verify_token`; `POST` valida `X-Hub-Signature-256`
   com `META_APP_SECRET`.
4. Eventos `RECEIVED` presos indicam erro de processamento; o status fica visível na tabela.

## 9. Limitações conhecidas do piloto

- Sem fila: o dispatch roda depois da resposta (`after()`); pico de volume depende do retry/sweep.
- Sem validação local de template aprovado (a Meta decide no envio).
- Sem agendamento interno: quem agenda é o consumidor.
- Opt-in não é exigido no envio: contato `unknown` recebe mensagens. O consumidor pode
  registrar opt-in/opt-out por tenant em `PUT /v1/tenants/{id}/contacts/consent`; só o
  destinatário desfaz um STOP do WhatsApp.
- Palavras de opt-out: `STOP`, `SAIR`, `PARAR`; opt-in: `START`, `VOLTAR`. `CANCELAR` não é
  opt-out (em avisos de agendamento significa cancelar a consulta). Supressões gravadas antes
  dessa mudança por "CANCELAR" continuam ativas: a origem é `WHATSAPP_REPLY` e o texto não é
  guardado, então não há como distingui-las de um STOP.
- Sem entrega de eventos assinados ao consumidor: use `GET /messages/{id}`.
- Uma conexão por organização, compartilhada por todos os tenants (ADR-0018).
- Número atual é um 555 emitido pela Meta (EUA), não portável; trocar por número
  brasileiro da marca antes de paciente real.

## 10. Templates aprovados (pt_BR, UTILITY)

Assinatura na WABA `1192580437055008` (parâmetros posicionais, todos `type: "body"`):

| Template | Parâmetros |
| --- | --- |
| `agendamento_criado` | `{{1}}` paciente, `{{2}}` clínica, `{{3}}` procedimento, `{{4}}` profissional, `{{5}}` data e horário |
| `confirmacao_presenca` | `{{1}}` paciente, `{{2}}` clínica, `{{3}}` procedimento, `{{4}}` profissional, `{{5}}` data e horário, `{{6}}` link |
| `agendamento_cancelado` | `{{1}}` paciente, `{{2}}` clínica, `{{3}}` procedimento, `{{4}}` data, `{{5}}` hora |
| `lembrete_agendamento` | `{{1}}` paciente, `{{2}}` clínica, `{{3}}` profissional, `{{4}}` data, `{{5}}` hora |

Antes de mudar qualquer parâmetro, conferir o texto atual no WhatsApp Manager — o layout
de `agendamento_cancelado` e `lembrete_agendamento` é diferente (hora separada, e o lembrete
não tem procedimento).
