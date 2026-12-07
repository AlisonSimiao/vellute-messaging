# Infraestrutura — vellute-messaging

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06

> Nada nesta seção foi provisionado. Valores de limites e preços devem ser reconfirmados no
> momento da implementação; produtos da Vercel e da Neon mudam com frequência.

## 1. Topologia de deploy

```mermaid
flowchart TB
  subgraph Vercel["Vercel — projeto vellute-messaging (região iad1)"]
    API[Route Handlers /api/v1]
    ADMIN[Route Handlers /api/v1/admin]
    WH[Webhook /api/webhooks/meta]
    C1[Consumer outbound-messages]
    C2[Consumer webhook-events]
    C3[Consumer sync-jobs]
    C4[Consumer consumer-events]
    CR1[Cron sweep — 1 min]
    CR2[Cron reconcile — 1 h]
    CR3[Cron retention — diário]
  end

  subgraph Neon["Neon — projeto vellute-messaging (aws-us-east-1)"]
    MAIN[(branch main / produção)]
    PREV[(branches de preview)]
  end

  Q1[[Vercel Queue: outbound-messages]]
  Q2[[Vercel Queue: webhook-events]]
  Q3[[Vercel Queue: sync-jobs]]
  Q4[[Vercel Queue: consumer-events]]
  META[Meta Graph API]
  CONSUMER[Webhook do consumidor]
  DRAIN[Log drain / Sentry]

  API --> MAIN
  ADMIN --> MAIN
  WH --> MAIN
  C1 --> MAIN
  C2 --> MAIN
  C3 --> MAIN
  C4 --> MAIN
  CR1 --> MAIN
  CR2 --> MAIN
  CR3 --> MAIN
  API --> Q1
  API --> Q3
  WH --> Q2
  CR1 --> Q1
  CR2 --> Q3
  Q1 --> C1
  Q2 --> C2
  Q3 --> C3
  C2 --> Q4
  Q4 --> C4
  C4 -->|POST assinado| CONSUMER
  C1 --> META
  CR2 --> META
  API --> DRAIN
  C1 --> DRAIN
  C2 --> DRAIN
  C3 --> DRAIN
  C4 --> DRAIN
  WH --> DRAIN
  PREV -.->|preview| API
```

## 2. Regiões

| Componente | Região proposta | Motivo |
| --- | --- | --- |
| Vercel Functions | `iad1` (Washington, EUA) | Vercel Queues está disponível em `iad1`, `fra1`, `sfo1`; `gru1` não é suportado pelas filas |
| Neon | `aws-us-east-1` | menor latência para `iad1`; região é fixa na criação |
| Meta Graph API | global | latência de rede é o menor dos custos |

**Trade-off:** `gru1` (São Paulo) reduziria a latência para consumidores e titulares no Brasil,
mas as filas não operam lá. Como o tráfego de integração é serviço-a-serviço e o volume do MVP é
baixo, a coerência `iad1` + `us-east-1` vence. Reavaliar se as filas chegarem a `gru1` ou se data
residency exigir Brasil.

> A escolha de região tem implicação de transferência internacional de dados (LGPD). Ver
> [ADR-0012](../adr/0012-regiao-e-residencia.md) e validação jurídica.

## 3. Ambientes

| Ambiente | Vercel | Neon | Meta | Uso |
| --- | --- | --- | --- | --- |
| Local | `next dev` | branch `dev` ou Postgres local | app de teste + número de teste | desenvolvimento |
| Preview | deploy por PR | branch efêmera por PR | app de teste | revisão e E2E |
| Production | domínio próprio | branch `main` | app em Live mode | clientes |

Regras:

- Preview **nunca** usa o app Meta de produção nem o banco de produção.
- Segredos são configurados por ambiente na Vercel (`Production`, `Preview`, `Development`).
- `NEXT_PUBLIC_*` não existe neste serviço (API-only).
- O domínio de produção precisa ser HTTPS válido e estável (webhook + Embedded Signup).

## 4. Vercel

### 4.1 Configuração

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "regions": ["iad1"],
  "crons": [
    { "path": "/api/cron/sweep", "schedule": "* * * * *" },
    { "path": "/api/cron/reconcile", "schedule": "0 * * * *" },
    { "path": "/api/cron/retention", "schedule": "0 4 * * *" }
  ]
}
```

- Cron por minuto exige plano Pro ou superior; no Hobby o mínimo é uma vez ao dia.
- `maxDuration` é declarado no route handler:

```ts
// src/app/api/queues/outbound-messages/route.ts
export const maxDuration = 60
export const dynamic = 'force-dynamic'
```

- Consumidores de fila devem ter `maxDuration` **menor ou igual** ao visibility timeout
  configurado para o tópico, evitando reentrega durante a execução.
- Cron endpoints validam `Authorization: Bearer ${CRON_SECRET}` (a Vercel envia esse header
  quando `CRON_SECRET` está configurado).

### 4.2 Limites relevantes

| Item | Limite | Uso no projeto |
| --- | --- | --- |
| Duração de função | até 1800 s (beta) em Route Handlers; padrão menor | consumidores com 60 s |
| Corpo de requisição | ~4,5 MB | webhook limitado a 3 MB pela Meta |
| Cron mínimo | 1 min (Pro) | sweep |
| Retenção de fila | 60 s a 7 dias (padrão 24 h) | 24 h para envio; 7 dias para eventos |
| Delay de fila | até 7 dias, limitado ao TTL | não usado para agendamento longo |
| Mensagem de fila | limite do produto | payload só com IDs, nunca PII/segredo |

### 4.3 Preview deploys

- Cada PR ganha URL própria; webhook da Meta **não** aponta para preview.
- Testes de webhook usam payload assinado com o app secret de teste.
- Branches Neon efêmeras são removidas ao fechar o PR (política de retenção da integração).

### 4.4 Domínio público e DNS

- Domínio de produção: `message.vellute.online`, apontado para o projeto `vellute-messaging`.
- O DNS do apex `vellute.online` é externo, hospedado no GoDaddy
  (`ns27.domaincontrol.com` / `ns28.domaincontrol.com`). A Vercel não gerencia a zona.
- Registro configurado (2026-12-07):

| Tipo | Nome | Valor | TTL |
| --- | --- | --- | --- |
| `CNAME` | `message` | `cname.vercel-dns.com` | padrão |

- O apex `vellute.online` pertence ao produto Vellute (outro projeto Vercel). Não usar o apex
  nem `www` para o Messaging.
- Deployment Protection: `all_except_custom_domains`. O domínio próprio é público — requisito
  para a Meta abrir termos, privacidade e exclusão de dados — e as URLs `*.vercel.app`
  permanecem protegidas.
- Estado verificado: `message.vellute.online` resolve, HTTP responde `308` para HTTPS e as três
  páginas retornam `200`. O certificado Let's Encrypt é emitido e renovado automaticamente pela
  Vercel.

## 5. Neon + Prisma

### 5.1 Provisionamento

Via Vercel Marketplace (integração Neon):

```bash
vercel install neon
vercel integration add neon
vercel integration resource connect
```

O comando exato e os nomes de recurso devem ser confirmados na CLI no momento da execução.
Alternativa: criar o projeto no console Neon e configurar as variáveis manualmente.

### 5.2 Connection strings

| Variável | Uso | Observação |
| --- | --- | --- |
| `DATABASE_URL` | runtime | host pooled (`-pooler`), TLS obrigatório |
| `DIRECT_URL` | migrações | conexão direta, sem pooler; role com `CREATE` no schema `public` (owner ou migrador) |

Prisma 7 com `@prisma/adapter-pg`:

```ts
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as {
  prisma?: PrismaClient
  pool?: Pool
}

function createClient() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3, // por instância; o pooler do Neon multiplexa
  })
  return new PrismaClient({ adapter: new PrismaPg(pool) })
}

export const prisma = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
```

- `max` baixo por instância evita esgotar conexões com muitas lambdas.
- Não usar `PrismaClient` novo por request.
- Transações interativas devem ser curtas (sem chamada de rede à Meta dentro da transação).

### 5.3 Migrações

- `prisma migrate deploy` no pipeline, contra `DIRECT_URL`, **antes** do deploy da aplicação.
- O role de runtime (`DATABASE_URL`) não deve ter DDL. Em Neon, o schema `public` pertence a
  `pg_database_owner`; use o owner ou um role dedicado de migração no `DIRECT_URL`.
- Nunca `prisma db push` em produção.
- Estratégia expand/contract para mudanças incompatíveis:
  1. adiciona coluna nullable + código que escreve nos dois formatos;
  2. backfill em job;
  3. torna obrigatória e remove o formato antigo.
- Migrações destrutivas exigem backup/branch e janela combinada.

### 5.4 Branches e restore

- `main` = produção.
- Branch por PR para preview, com schema migrado.
- Branch de teste para integração no CI.
- PITR (point-in-time restore) disponível conforme plano; validar janela exata.
- Restore de desastre: criar branch a partir do ponto desejado e promover; nunca sobrescrever
  `main` sem cópia.

### 5.5 Dimensionamento inicial

| Recurso | Inicial | Observação |
| --- | --- | --- |
| Compute | 0,25–1 CU com autoscaling | picos de webhook |
| Storage | < 10 GB no piloto | mensagens e payloads |
| Conexões | pooler + `max: 3` por lambda | monitorar saturação |
| Scale to zero | desligado em produção | evita cold start no webhook |

## 6. Filas

### 6.1 Tópicos

| Tópico | Produtor | Consumidor | Payload |
| --- | --- | --- | --- |
| `outbound-messages` | API, sweep | `/api/queues/outbound-messages` | `{ messageId, tenantId }` |
| `webhook-events` | webhook Meta | `/api/queues/webhook-events` | `{ webhookEventId }` |
| `sync-jobs` | API, reconcile | `/api/queues/sync-jobs` | `{ kind, tenantId, connectionId }` |
| `consumer-events` | webhook-events | `/api/queues/consumer-events` | `{ deliveryId }` |

Payload mínimo: IDs, nunca telefone, texto, token ou payload completo.

### 6.2 Configuração

| Parâmetro | `outbound-messages` | `webhook-events` | `sync-jobs` | `consumer-events` |
| --- | --- | --- | --- | --- |
| Entrega | at-least-once | at-least-once | at-least-once | at-least-once |
| Tentativas máximas | 5 | 8 | 5 | 8 |
| Backoff | exponencial com jitter | exponencial com jitter | exponencial com jitter | exponencial com jitter |
| Visibility timeout | 90 s | 60 s | 120 s | 60 s |
| Retenção | 24 h | 7 dias | 24 h | 7 dias |
| Concorrência | limitada por consumidor | alta | baixa | média |

- Após esgotar tentativas, o estado permanece no banco (`FAILED`, `WebhookEvent.FAILED` ou
  `WebhookDelivery.FAILED`) e o cron de reconciliação alerta. A fila não é fonte da verdade.
- `send` aceita chave de idempotência; usar `messageId`/`webhookEventId`/`deliveryId` para evitar
  duplicata de publicação.
- Filas são region-bound: produtor e consumidor em `iad1`.
- A API `@vercel/queue` está em beta; ver [ADR-0003](../adr/0003-vercel-queues.md).

### 6.3 Semântica de consumo

```ts
// outbound-messages
const claimed = await messages.claim(messageId) // QUEUED -> DISPATCHING
if (!claimed) return                            // já processado ou cancelado
try {
  await sender.send(claimed)
} catch (err) {
  await messages.handleFailure(claimed, err)    // decide retry/falha
  throw err
}
```

O consumidor é idempotente: se a mensagem já está `SENT`/`FAILED`, retorna sem reenviar.

## 7. Cron e agendamento

| Job | Frequência | Função |
| --- | --- | --- |
| `sweep` | 1 min | enfileira `ScheduledMessage` vencidos; recupera `Message.QUEUED` antigos |
| `reconcile` | 1 h | sincroniza conexões/templates; detecta divergência e token inválido |
| `retention` | diário | apaga dados além da retenção; expira idempotency keys |

Sweep com claim atômico:

```sql
SELECT id FROM "ScheduledMessage"
WHERE status = 'SCHEDULED' AND "scheduledAt" <= now()
ORDER BY "scheduledAt"
LIMIT 100
FOR UPDATE SKIP LOCKED;
```

- Limite por execução (ex.: 100) para caber no tempo da função.
- Se houver mais de 100 vencidos, a próxima execução continua.
- Recuperação de presos: `Message.status IN ('QUEUED','DISPATCHING') AND updatedAt < now() - interval '5 minutes'`.
- `DISPATCHING` antigo é marcado `UNKNOWN` e reconciliado, não reenviado cegamente.

## 8. Observabilidade

### 8.1 Logs

JSON via `pino`, uma linha por evento:

```json
{
  "level": "info",
  "msg": "message.sent",
  "requestId": "req_...",
  "organizationId": "org_...",
  "tenantId": "8f1c...",
  "messageId": "msg_...",
  "wamid": "wamid...",
  "attempt": 1,
  "durationMs": 412
}
```

Redaction obrigatória: `authorization`, `x-messaging-signature`, `x-platform-signature`,
`access_token`, `code`, `pin`, `phone`, `to`, `payload`, `components`, `secret`.

### 8.2 Métricas e alertas

| Métrica | Alerta |
| --- | --- |
| Taxa de `FAILED` / total | > 2% em 5 min |
| Latência `POST /messages` p95 | > 1 s |
| Idade do evento de webhook | p95 > 60 s |
| Mensagens `QUEUED` > 5 min | > 10 |
| Fila sem consumo | > 5 min |
| Entregas de evento `FAILED` | > 1% em 15 min |
| Erros 401/403 | > 20/min |
| Erros 190 (token) | qualquer |
| Conexões Postgres | > 80% do limite |
| Falha de cron | 2 execuções seguidas |

### 8.3 Ferramentas

- **Vercel Observability** para invocações, erros e duração.
- **Log drain** para Axiom/Datadog/Better Stack (escolher um; não acoplar o código).
- **Sentry** para exceções, com `sendDefaultPii: false` e scrub de telefone/payload.
- **Dashboard** mínimo: envios/hora, sucesso, falha por código Meta, fila, webhook lag,
  entregas ao consumidor.

## 9. CI/CD

```text
PR
 ├─ install (lockfile)
 ├─ lint
 ├─ typecheck
 ├─ unit (vitest)
 ├─ integration (Postgres efêmero/branch Neon)
 ├─ build
 └─ preview deploy + migrate

main
 ├─ migrate deploy (DIRECT_URL)
 ├─ deploy Vercel
 └─ smoke test (health + envio sandbox)
```

- Migração roda em job separado e falha o deploy se não aplicar.
- Smoke test usa organização/tenant/conexão de sandbox e template aprovado de teste.
- Rollback: promover deploy anterior na Vercel; migrações devem ser compatíveis para trás.
- Segredos de CI ficam no GitHub Environments, com aprovação para produção.

## 10. Backup e continuidade

| Item | Meta |
| --- | --- |
| RPO | ≤ 5 min (PITR) |
| RTO | ≤ 1 h |
| Backup de schema | migrações versionadas no Git |
| Backup de segredos | cofre do time; chave de criptografia com cópia segura |
| Teste de restore | trimestral, em branch separada |
| Perda de token Meta | reonboarding do tenant; documentado no runbook |

Se a `ENCRYPTION_MASTER_KEY` for perdida, tokens e credenciais são irrecuperáveis. A chave deve
ter backup em cofre com acesso restrito e rotação planejada.

## 11. Capacidade e custo (ordem de grandeza)

Premissas: 50 tenants, 100 mil mensagens/mês, payload médio 2 KB.

| Item | Consumo estimado |
| --- | --- |
| Funções | ~250 k invocações/mês (API + fila + cron + entrega) |
| Banco | < 5 GB, 0,25–1 CU |
| Filas | ~250 k mensagens/mês |
| Logs | ~1 GB/mês |
| Egress de webhooks | ~50 k entregas/mês |
| Meta | cobrança por mensagem entregue, paga pelo titular da WABA no modelo Tech Provider |

Valores monetários devem ser calculados com a tabela vigente da Vercel, Neon e Meta. Não
incluir preço fixo na documentação para não envelhecer.

## 12. Checklist de provisionamento (fase 1)

- [ ] Projeto Vercel `vellute-messaging` em `iad1`.
- [ ] Projeto Neon `vellute-messaging` em `aws-us-east-1`, branch `main`.
- [ ] `DATABASE_URL` (pooled) e `DIRECT_URL` (direct) configuradas.
- [x] `CNAME message -> cname.vercel-dns.com` no GoDaddy e `message.vellute.online` resolvendo
      com HTTPS público.
- [ ] `PLATFORM_KEY_ID`, `PLATFORM_SECRET`, `META_APP_SECRET`, `META_VERIFY_TOKEN`,
      `META_CONFIG_ID`, `ENCRYPTION_MASTER_KEY`, `CRON_SECRET` configurados por ambiente.
- [ ] App Meta de teste com webhook apontando para o domínio de produção.
- [ ] Tópicos `outbound-messages`, `webhook-events`, `sync-jobs` e `consumer-events` criados.
- [ ] Crons `sweep`, `reconcile` e `retention` ativos.
- [ ] Log drain e Sentry conectados.
- [ ] PITR habilitado e restore testado.
- [ ] Alertas da seção 8.2 configurados.
