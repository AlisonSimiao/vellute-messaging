# Visão de arquitetura — vellute-messaging

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06

> O Messaging é um produto independente e agnóstico ao consumidor. O Vellute é o primeiro
> consumidor, não a fonte do modelo. Ver [ADR-0013](../adr/0013-independencia-do-produto.md).

## 1. Princípios

1. **Produto independente.** O domínio não conhece clínica, paciente, agendamento,
   profissional, Asaas ou qualquer conceito interno de um consumidor.
2. **Um dono por dado.** Consumidor e Messaging não compartilham tabelas, banco nem migrações.
3. **HTTP é a fronteira.** Toda integração passa por API autenticada e versionada.
4. **Banco é a fonte da verdade.** Fila é mecanismo de execução, não de estado.
5. **Assíncrono por padrão no envio.** A API aceita, persiste e responde `202`; o worker entrega.
6. **Idempotência em todas as bordas.** Retry de cliente, fila at-least-once e webhook duplicado
   são normais.
7. **Provedor atrás de porta.** Meta Cloud API é o primeiro adapter, não o domínio.
8. **Módulos coesos, interfaces pequenas.** Sem camadas cerimoniais ou abstrações especulativas.

## 2. Contexto (C4 nível 1)

```mermaid
flowchart LR
  subgraph Consumers["Consumidores"]
    V[Vellute<br/>primeiro consumidor]
    C2[Outro SaaS<br/>futuro]
  end

  subgraph Messaging["vellute-messaging"]
    API[API autenticada]
    WH[Webhook Meta]
    WRK[Consumidores de fila]
    EV[Entrega de eventos]
  end

  META[Meta WhatsApp<br/>Cloud API]
  PG[(Neon Postgres)]
  Q[[Vercel Queues]]
  OBS[Logs / Sentry / métricas]

  V -->|HTTPS + HMAC| API
  C2 -->|HTTPS + HMAC| API
  API --> PG
  API --> Q
  Q --> WRK
  WRK --> META
  META -->|webhooks assinados| WH
  WH --> PG
  WH --> Q
  Q --> EV
  EV -->|webhooks assinados| V
  EV -->|webhooks assinados| C2
  API --> OBS
  WRK --> OBS
  WH --> OBS
```

**Atores externos**

| Ator | Relação |
| --- | --- |
| Consumidor (Vellute no MVP) | cliente da plataforma; provisiona tenants e envia mensagens |
| Meta Cloud API | provedor de envio e origem dos webhooks |
| Facebook Login for Business | autorização do Embedded Signup no navegador do operador |
| Neon | Postgres gerenciado |
| Vercel | compute, filas, cron e observabilidade |

## 3. Containers (C4 nível 2)

```mermaid
flowchart TB
  subgraph Vercel["Projeto Vercel: vellute-messaging"]
    direction TB
    R1["/api/v1/*<br/>Route Handlers<br/>auth HMAC + Zod"]
    R2["/api/webhooks/meta<br/>verificação + HMAC"]
    R3["/api/queues/outbound-messages<br/>handleCallback"]
    R4["/api/queues/webhook-events<br/>handleCallback"]
    R5["/api/cron/sweep<br/>scheduled + stuck"]
    R6["/api/cron/reconcile<br/>conexões e templates"]
    R7["/api/queues/sync-jobs<br/>conexão e templates"]
    R8["/api/queues/consumer-events<br/>entrega ao consumidor"]
  end

  DB[(Neon Postgres<br/>Prisma)]
  Q1[[topic: outbound-messages]]
  Q2[[topic: webhook-events]]
  Q3[[topic: sync-jobs]]
  Q4[[topic: consumer-events]]
  GRAPH[Meta Graph API]
  FB[Facebook JS SDK]

  R1 --> DB
  R1 --> Q1
  R1 --> Q3
  R2 --> DB
  R2 --> Q2
  R3 --> DB
  R3 --> GRAPH
  R4 --> DB
  R4 --> Q4
  R5 --> DB
  R5 --> Q1
  R6 --> DB
  R6 --> GRAPH
  R6 --> Q3
  R7 --> DB
  R7 --> GRAPH
  R8 --> DB
  R8 -->|POST assinado| Consumer[Webhook do consumidor]
  Q1 --> R3
  Q2 --> R4
  Q3 --> R7
  Q4 --> R8
  FB -.->|code + ids| R1
```

### Responsabilidades por container

| Container | Responsabilidade | Não faz |
| --- | --- | --- |
| `api/v1` | CRUD de organização/tenant/conexão/template, aceite de envio, consulta | falar com Meta de forma síncrona no envio |
| `webhooks/meta` | verificar, persistir evento bruto, enfileirar, responder rápido | regra de negócio pesada |
| `queues/outbound-messages` | renderizar, chamar Meta, registrar tentativa, atualizar estado | decidir se o tenant deve notificar |
| `queues/webhook-events` | aplicar status, template, conta, opt-out; emitir evento ao consumidor | confiar em ordem de chegada |
| `queues/consumer-events` | entregar envelope assinado ao endpoint do consumidor | reter payload além da retenção |
| `cron/sweep` | enfileirar agendamentos vencidos e recuperar presos | enviar diretamente |
| `cron/reconcile` | sincronizar conexão/template e detectar divergência | substituir webhook |
| `queues/sync-jobs` | executar sincronização sob demanda (conexão/templates) | responder de forma síncrona à Meta |

## 4. Modelo de tenancy

Dois níveis, deliberadamente genéricos:

| Nível | Papel | Exemplos |
| --- | --- | --- |
| **Organization** | contratante da plataforma; credenciais, billing lógico e webhooks | Vellute, outro SaaS, grupo empresarial |
| **Tenant** | unidade isolada de negócio | clínica, loja, filial, workspace |

- O consumidor é identificado pela **credencial da organização**; não envia `organizationId`.
- `Tenant.id` é UUID gerado pelo Messaging; `externalId` é opaco e definido pelo consumidor.
- Conexões, templates, mensagens, contatos e agendamentos pertencem ao **tenant**.
- Credenciais e endpoints de webhook pertencem à **organização**.
- Acesso a tenant de outra organização retorna `404`, nunca `403`.

## 5. Fronteira consumidor ↔ Messaging

| Dado / decisão | Dono | Como cruza a fronteira |
| --- | --- | --- |
| Organização, usuários, clientes finais | Consumidor | `organizationId`/`tenantId` opacos |
| Preferência de notificação por evento | Consumidor | decisão já tomada; Messaging não conhece a regra |
| Consentimento de comunicação | Consumidor | afirmação no envio + consulta de opt-out |
| Opt-out de canal (STOP) | Messaging | consulta `GET /contacts/{phone}`; evento de status |
| Número WhatsApp do tenant | Messaging | `connectionId` |
| Credenciais Meta | Messaging | nunca saem do serviço |
| Template e status de aprovação | Messaging (espelho da Meta) | `templateId`/nome + idioma |
| Conteúdo e variáveis da mensagem | Consumidor envia; Messaging persiste | payload do `POST /messages` |
| Status de entrega | Messaging | consulta por `messageId` + webhook de evento |
| Saldo e consumo de créditos | Pós-MVP | modelo definido na ADR-0016; fora do MVP |
| Pagamento/recarga do consumidor | Consumidor + Messaging | recarga administrativa no MVP; sem meio de pagamento online |
| Custo por mensagem da Meta | Meta | pago pelo titular da WABA no modo `DIRECT` |

### Regras de fronteira

- O Messaging **não** consulta banco, fila ou storage do consumidor.
- O consumidor **não** conhece `waba_id`, token, `phone_number_id` nem detalhes da Meta.
- IDs são opacos: o consumidor não infere significado de `messageId`/`connectionId` e pode
  persistir esses IDs apenas como referência de correlação.
- Toda chamada carrega `tenantId` no path e é autenticada; não há confiança em `tenantId` vindo
  do corpo.
- Erros têm contrato estável (`problem+json`) e código de negócio; detalhes da Meta ficam em
  `provider` sem vazar segredo.
- Nenhuma entidade, campo, enum ou regra de domínio menciona clínica, paciente, agendamento,
  profissional ou Asaas.

## 6. Versionamento e compatibilidade

- A API é versionada no path (`/v1`). Mudanças compatíveis (campos opcionais, novos status)
  podem entrar em `v1`; quebra de contrato exige `/v2`.
- Campos desconhecidos em respostas devem ser ignorados pelo cliente.
- Enums podem ganhar valores; o consumidor deve tratar valor desconhecido como estado genérico,
  não como erro fatal.
- `Idempotency-Key` e `requestId` são estáveis entre versões.
- Depreciação é anunciada com pelo menos 30 dias e headers `Deprecation`/`Sunset`.

## 7. Fluxos

### 7.1 Provisionamento

```mermaid
sequenceDiagram
  participant P as Platform admin
  participant A as API
  participant D as Postgres
  participant C as Consumidor

  P->>A: POST /v1/admin/organizations
  A->>D: INSERT organization
  A-->>P: 201 organization
  P->>A: POST /v1/admin/organizations/{id}/credentials
  A-->>P: 201 {keyId, secret} (uma vez)
  P-->>C: entrega segredo por canal seguro
  C->>A: POST /v1/tenants {externalId, name}
  A->>D: upsert tenant na organização da credencial
  A-->>C: 200/201 tenant
```

### 7.2 Envio imediato

```mermaid
sequenceDiagram
  participant C as Consumidor
  participant A as API
  participant D as Postgres
  participant Q as Queue
  participant W as Worker
  participant M as Meta

  C->>A: POST /v1/tenants/{id}/messages (Idempotency-Key)
  A->>D: valida tenant/conexão/template/opt-out
  A->>D: INSERT message (QUEUED) + idempotency
  A->>Q: send(outbound-messages, {messageId})
  A-->>C: 202 {messageId, status}
  Q->>W: entrega (at-least-once)
  W->>D: claim (QUEUED -> DISPATCHING)
  W->>M: POST /{phone_number_id}/messages
  M-->>W: 200 {wamid}
  W->>D: attempt + SENT + wamid
  M-->>A: webhook status (delivered/read/failed)
  A->>D: webhook_event + enqueue
  A-->>M: 200 OK
```

### 7.3 Agendamento

```mermaid
sequenceDiagram
  participant C as Consumidor
  participant A as API
  participant D as Postgres
  participant K as Cron (1 min)
  participant Q as Queue

  C->>A: POST /scheduled-messages {scheduledAt}
  A->>D: INSERT scheduled_message (SCHEDULED)
  A-->>C: 201
  loop a cada minuto
    K->>D: SELECT due FOR UPDATE SKIP LOCKED
    K->>D: cria message (QUEUED) + marca ENQUEUED
    K->>Q: send(outbound-messages)
  end
```

O banco é o scheduler. A fila tem retenção máxima de 7 dias e não serve como agenda de longo
prazo; o sweep cobre qualquer horizonte.

### 7.4 Webhook da Meta

```mermaid
sequenceDiagram
  participant M as Meta
  participant H as /webhooks/meta
  participant D as Postgres
  participant Q as Queue
  participant W as Worker
  participant E as Consumer events

  M->>H: POST (X-Hub-Signature-256)
  H->>H: verifica HMAC no corpo bruto
  H->>D: INSERT webhook_event (dedupeKey único)
  alt duplicado
    H-->>M: 200 (ignorado)
  else novo
    H->>Q: send(webhook-events, {eventId})
    H-->>M: 200
    Q->>W: entrega
    W->>D: aplica status monotônico / opt-out / template
    W->>E: send(consumer-events, {deliveryId})
    E->>D: POST assinado ao endpoint do consumidor
  end
```

Responder rápido é obrigatório: a Meta reenvia em caso de falha por até 7 dias. O evento de
status/template fica persistido mesmo se o processamento falhar; inbound é persistido
**sanitizado**, sem texto ou mídia ([ADR-0015](../adr/0015-sem-conteudo-inbound.md)).

Campos assinados no app (MVP):

| Campo | Uso |
| --- | --- |
| `messages` | status de envio e mensagens recebidas (STOP) |
| `message_template_status_update` | aprovação, rejeição, pausa e desabilitação |
| `account_update` | restrição/atualização da conta WhatsApp |
| `phone_number_quality_update` | qualidade e limite do número |
| `business_capability_update` | mudanças de capacidade do portfólio |

Eventos de campos não assinados são ignorados com `IGNORED`, sem erro.

### 7.5 Embedded Signup v4

```mermaid
sequenceDiagram
  participant U as Navegador do operador
  participant C as Consumidor
  participant A as API
  participant F as Facebook
  participant M as Meta Graph

  U->>C: clica "conectar WhatsApp"
  C->>A: POST /connections/embedded-signup-sessions
  A-->>C: {sessionId, configId, state}
  C-->>U: abre FB.login(config_id, state)
  U->>F: escolhe WABA, verifica número
  F-->>U: code + waba_id + phone_number_id + business_id
  U->>C: entrega resultado
  C->>A: POST /connections {code, ids, state}
  A->>A: valida state (single-use, TTL)
  A->>M: GET /oauth/access_token (code)
  A->>M: POST /{waba_id}/subscribed_apps
  A->>M: POST /{phone_number_id}/register {pin}
  A->>A: persiste conexão + token cifrado
  A-->>C: 201 {connectionId, status}
```

### 7.6 Cobrança pré-paga (pós-MVP)

O modelo pré-pago por tenant está definido na [ADR-0016](../adr/0016-cobranca-pre-paga.md), mas
**não é implementado no MVP**: não há carteira, reserva de crédito, `402 insufficient_credits`
nem bloqueio por saldo. A cobrança do piloto é operacional/contratual, fora do caminho de envio.

## 8. Entrega de eventos ao consumidor

- Cada organização registra `WebhookEndpoint`s e escolhe os tipos de evento.
- O envelope é assinado com `HMAC-SHA256(secret, timestamp + "." + raw_body)`.
- A entrega é at-least-once; o consumidor deduplica por `id` do evento.
- Ordem não é garantida; o consumidor aplica o estado mais recente por `occurredAt`.
- Após 8 tentativas, a entrega fica `FAILED` e gera alerta; pode ser reprocessada manualmente.
- URLs são validadas contra SSRF (sem loopback, link-local ou redes privadas).
- Pull continua disponível como fallback e para reconciliação.

Detalhes: [ADR-0014](../adr/0014-entrega-de-eventos.md).

## 9. Síncrono vs assíncrono

| Operação | Modo | Justificativa |
| --- | --- | --- |
| Criar organização/tenant, consultar status, listar | síncrono | resposta necessária para a UI |
| Criar sessão de signup | síncrono | depende do navegador |
| Concluir signup (troca de code/registro) | síncrono com timeout curto | o operador está esperando; falha é acionável |
| Enviar mensagem | assíncrono | latência e falha da Meta não podem bloquear o consumidor |
| Processar webhook | assíncrono após persistir | responder rápido e absorver picos |
| Entregar evento ao consumidor | assíncrono | desacoplar e retentar |
| Sincronizar templates | assíncrono | volume e latência da Meta |
| Sincronizar conexão | assíncrono | chamada externa pode oscilar; UI acompanha status |
| Agendar | síncrono no aceite; execução por cron | previsibilidade |

## 10. Por que Next.js na Vercel

**A favor**

- stack conhecida do time, com TypeScript, Zod e Prisma;
- Route Handlers resolvem API, webhook e consumidores no mesmo deploy;
- integração nativa com Vercel Queues, Cron/Schedules, logs e preview deploys;
- Fluid Compute e `maxDuration` configurável atendem consumidores de até alguns minutos.

**Contra / limites**

- não é um runtime de longa duração: trabalho precisa caber em uma invocação ou ser fatiado;
- cold start e concorrência exigem atenção ao pool de conexões do Postgres;
- `next build` acopla API e eventuais páginas; mitigado mantendo o app API-only;
- Vercel Queues está em beta.

**Alternativas descartadas para o MVP**

| Alternativa | Por que não agora |
| --- | --- |
| Worker dedicado (Fly/Railway/ECS) | mais um deploy, rede e observabilidade; sem ganho no volume do piloto |
| Supabase/Firebase | stack diferente e acoplamento de auth/storage não necessário |
| Monólito do consumidor | viola isolamento de domínio, credenciais e escala de webhook |
| AWS Lambda + SQS | viável, porém fora da plataforma já operada pelo time |

## 11. Modos de falha e resposta

| Falha | Efeito | Tratamento |
| --- | --- | --- |
| Meta indisponível | envio atrasa | retry com backoff; mensagem permanece `QUEUED` |
| Rate limit (429/80007) | envio atrasa | respeitar `Retry-After`, backoff exponencial com jitter |
| Timeout ambíguo na Meta | risco de duplicata | marcar `UNKNOWN`, não reenviar cegamente; reconciliar por status |
| Fila indisponível no aceite | mensagem presa | aceite ainda é `202`; sweep reenfileira `QUEUED` antigo |
| Consumidor falha após enviar | duplicata potencial | transição idempotente + registro de `wamid`; aceitar risco documentado |
| Webhook duplicado | status repetido | unique `(wamid, status, occurredAt)` + monotonicidade |
| Webhook fora de ordem | regressão | ranking de status; `READ` implica `DELIVERED` |
| Endpoint do consumidor fora | evento atrasa | retry com backoff; após 8 falhas, `FAILED` + alerta |
| Token revogado | envios falham | `CONNECTED → ERROR`, alerta, reonboarding |
| Banco indisponível | tudo para | health check, alerta, retry do chamador |

## 12. Decisões de arquitetura relacionadas

- [ADR-0001 — Next.js Route Handlers como host da API](../adr/0001-nextjs-route-handlers.md)
- [ADR-0002 — Prisma + Neon](../adr/0002-prisma-neon.md)
- [ADR-0003 — Vercel Queues com banco como fonte da verdade](../adr/0003-vercel-queues.md)
- [ADR-0004 — Agendamento no banco + sweep por cron](../adr/0004-db-scheduling.md)
- [ADR-0005 — Porta de provedor WhatsApp](../adr/0005-whatsapp-provider-port.md)
- [ADR-0006 — Organization, Tenant e isolamento](../adr/0006-tenant-isolation.md)
- [ADR-0007 — Autenticação por organização com HMAC](../adr/0007-service-auth.md)
- [ADR-0009 — Cobrança independente e modelo Meta](../adr/0009-tech-provider.md)
- [ADR-0010 — Ingestão de webhook da Meta](../adr/0010-webhook-ingestion.md)
- [ADR-0013 — Independência do produto](../adr/0013-independencia-do-produto.md)
- [ADR-0014 — Entrega de eventos ao consumidor](../adr/0014-entrega-de-eventos.md)
- [ADR-0015 — Sem conteúdo inbound](../adr/0015-sem-conteudo-inbound.md)
- [ADR-0016 — Cobrança pré-paga por tenant](../adr/0016-cobranca-pre-paga.md)
