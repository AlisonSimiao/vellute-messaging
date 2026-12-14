# Modelo de domínio — vellute-messaging

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06

> Princípio: o Messaging é um produto agnóstico ao consumidor. O domínio não conhece clínica,
> paciente, agendamento, profissional ou Asaas. Ver [ADR-0013](../adr/0013-independencia-do-produto.md).

## 1. Módulos (bounded contexts)

| Módulo | Responsabilidade | Agregado raiz |
| --- | --- | --- |
| `organizations` | contratante, billing lógico, credenciais e webhooks | `Organization` |
| `tenants` | unidade isolada de negócio | `Tenant` |
| `connections` | Embedded Signup, credenciais Meta, saúde do número | `WhatsAppConnection` |
| `templates` | espelho local do ciclo de vida na Meta | `Template` |
| `messages` | requisição, tentativas, status, histórico | `Message` |
| `scheduling` | agendamento e sweep | `ScheduledMessage` |
| `contacts` | opt-in/opt-out de canal | `Contact` |
| `webhooks` | ingestão Meta e entrega ao consumidor | `WebhookEvent`, `WebhookDelivery` |
| `signup` | sessões de Embedded Signup | `EmbeddedSignupSession` |
| `billing` | saldo pré-pago, ledger e consumo (pós-MVP) | `CreditWallet` |

Dependências: `tenants` → `organizations`; `messages` → `templates`, `connections`, `contacts`;
`webhooks` → `messages`, `templates`, `connections`, `contacts`; `scheduling` → `messages`.
`billing` é pós-MVP e não é dependência do envio no MVP. O sentido inverso é proibido.

## 2. Diagrama de agregados

```mermaid
erDiagram
  ORGANIZATION ||--o{ TENANT : possui
  ORGANIZATION ||--o{ API_CREDENTIAL : emite
  ORGANIZATION ||--o{ WEBHOOK_ENDPOINT : registra
  WEBHOOK_ENDPOINT ||--o{ WEBHOOK_DELIVERY : entrega
  TENANT ||--o{ WHATSAPP_CONNECTION : possui
  TENANT ||--o{ TEMPLATE : possui
  TENANT ||--o{ MESSAGE : possui
  TENANT ||--o{ CONTACT : possui
  TENANT ||--o{ SCHEDULED_MESSAGE : possui
  TENANT ||--o{ EMBEDDED_SIGNUP_SESSION : abre
  TENANT ||--|| CREDIT_WALLET : possui
  CREDIT_WALLET ||--o{ CREDIT_LEDGER_ENTRY : registra
  MESSAGE ||--o{ CREDIT_LEDGER_ENTRY : consome
  WHATSAPP_CONNECTION ||--o{ TEMPLATE : espelha
  WHATSAPP_CONNECTION ||--o{ MESSAGE : envia
  TEMPLATE ||--o{ MESSAGE : referencia
  MESSAGE ||--o{ MESSAGE_ATTEMPT : tenta
  MESSAGE ||--o{ MESSAGE_STATUS_EVENT : evolui
  SCHEDULED_MESSAGE ||--o| MESSAGE : origina
  WEBHOOK_EVENT ||--o{ MESSAGE_STATUS_EVENT : aplica
```

## 3. Entidades

### 3.1 Organization

Contratante do Messaging. É a unidade de credencial, billing lógico e webhooks.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | interno; exposto como `organizationId` |
| `externalId` | string único | identificador opaco do consumidor; imutável |
| `name` | string | nome de exibição |
| `status` | enum | `ACTIVE`, `SUSPENDED`, `DISABLED` |
| `metaBillingMode` | enum | `DIRECT` (padrão) ou `PLATFORM` (futuro) |
| `metadata` | json? | dados não sensíveis |
| `createdAt` / `updatedAt` | timestamps | auditoria |

**Invariantes**

- `externalId` não pode ser reutilizado.
- Organização suspensa não cria tenant nem envia mensagem.
- `PLATFORM` exige contrato de Solution Partner; não é habilitado no MVP.

### 3.2 Tenant

Unidade isolada de negócio (clínica, loja, filial, workspace). É o escopo de conexões,
templates, mensagens e contatos.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | exposto como `tenantId` |
| `organizationId` | fk | obrigatório |
| `externalId` | string | opaco, único por organização |
| `name` | string | nome de exibição |
| `status` | enum | `ACTIVE`, `SUSPENDED`, `DISABLED` |
| `metadata` | json? | dados não sensíveis |
| `createdAt` / `updatedAt` | timestamps | |

**Invariantes**

- `@@unique([organizationId, externalId])`.
- Tenant não muda de organização.
- Tenant suspenso não envia nem cria conexão.
- Todo recurso tenant-scoped referencia um tenant da mesma organização da credencial.

### 3.3 ApiCredential

Credencial HMAC de uma organização.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `organizationId` | fk | |
| `keyId` | string único | público, prefixo `msg_` |
| `secretCiphertext` | bytes | segredo cifrado (envelope) |
| `secretKeyId` | string | versão da KEK |
| `label` | string? | identificação operacional |
| `status` | enum | `ACTIVE`, `REVOKED`, `EXPIRED` |
| `expiresAt` | timestamp? | |
| `lastUsedAt` | timestamp? | atualizado de forma amostrada |
| `createdAt` / `updatedAt` | timestamps | |

**Invariantes**

- Segredo só existe cifrado; é exibido uma única vez na emissão.
- Revogação é imediata; não há “modo permissivo”.
- Duas credenciais ativas são permitidas durante rotação.

### 3.4 WhatsAppConnection

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | exposto como `connectionId` |
| `organizationId` | fk | obrigatório (ADR-0018: o número é do Vellute) |
| `wabaId` | string | conta WhatsApp Business (Messaging account) |
| `phoneNumberId` | string | id do número na Cloud API |
| `businessId` | string? | portfólio Meta |
| `displayPhoneNumber` | string | E.164 para exibição |
| `verifiedName` | string? | nome verificado na Meta |
| `status` | enum | ver máquina de estados |
| `accessTokenCiphertext` | bytes | token Meta cifrado |
| `accessTokenKeyId` | string | versão da KEK |
| `tokenExpiresAt` | timestamp? | |
| `registeredAt` | timestamp? | |
| `qualityRating` | string? | `GREEN`/`YELLOW`/`RED` |
| `messagingLimit` | string? | ex.: `TIER_250` |
| `lastSyncedAt` | timestamp? | |
| `lastErrorCode` / `lastErrorTitle` | string? | |
| `disconnectedAt` | timestamp? | |

**Invariantes**

- `@@unique([organizationId, phoneNumberId])`.
- Una conexão atende todos os tenants da organização (ADR-0018).
- Token só existe cifrado; nunca é serializado.
- `CONNECTED` exige `registeredAt` e token válido.
- Desconectar preserva histórico.

### 3.4.1 ChannelSuppression

`channel_suppressions (organizationId, phoneE164, source)` guarda o opt-out no nível
da organização (ADR-0018). O `STOP` vem do inbound e vale para o número inteiro:
bloqueia o envio (`422 recipient_opted_out`) antes de qualquer chamada à Meta,
inclusive para contatos que ainda não existem naquela clínica. O `START` remove a
supressão. O `optInStatus` do contato continua existindo para o histórico por tenant.

### 3.5 Template

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `tenantId` / `connectionId` | fk | |
| `metaTemplateId` | string? | id na Meta |
| `name` | string | `^[a-z0-9_]{1,512}$` |
| `language` | string | BCP-47 |
| `category` | enum | `UTILITY`, `MARKETING`, `AUTHENTICATION` |
| `status` | enum | `PENDING`, `APPROVED`, `REJECTED`, `PAUSED`, `DISABLED`, `DELETED` |
| `parameterFormat` | string? | `NAMED`/`POSITIONAL` |
| `components` | json | estrutura da Meta |
| `rejectedReason` | string? | |
| `lastSyncedAt` | timestamp | |

**Invariantes**

- `@@unique([connectionId, name, language])`.
- Só `APPROVED` pode ser usado.
- `MARKETING` é recusado no MVP.
- O consumidor define nome, idioma, categoria e conteúdo; o Messaging não interpreta o
  significado de negócio do template.

### 3.6 Message

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | exposto como `messageId` |
| `tenantId` / `connectionId` | fk | |
| `direction` | enum | `OUTBOUND` (MVP), `INBOUND` (fase 2) |
| `type` | enum | `TEMPLATE`, `TEXT` |
| `toPhone` | string | E.164 |
| `templateId` | fk? | obrigatório se `TEMPLATE` |
| `templateName` / `templateLanguage` | string? | snapshot |
| `payload` | json | variáveis/texto validados |
| `status` | enum | ver máquina de estados |
| `wamid` | string? único | id da Meta |
| `providerErrorCode` / `providerErrorTitle` / `providerErrorMessage` | string? | código + textos do erro da Meta (telefones mascarados) |
| `providerErrorDetails` | json? | sanitizado |
| `idempotencyKey` | string? | única por organização |
| `scheduledMessageId` | fk? único | |
| `metadata` | json? | correlação opaca do consumidor |
| `queuedAt` / `sentAt` / `deliveredAt` / `readAt` / `failedAt` | timestamp? | |
| `createdAt` / `updatedAt` | timestamp | |

**Invariantes**

- `@@unique([tenantId, idempotencyKey])` (quando não nulo).
- `wamid` único globalmente.
- `status` nunca regride.
- `toPhone` sempre E.164.
- `payload` pode conter PII; não vai para log.
- `metadata` é opaco e não influencia roteamento.

### 3.7 MessageAttempt

`id`, `messageId`, `attemptNumber`, `outcome` (`SUCCESS`, `TRANSIENT_ERROR`,
`PERMANENT_ERROR`, `UNKNOWN`), `httpStatus`, `providerErrorCode`, `providerErrorTitle`,
`requestSummary` (sem valores), `responseSummary`, `startedAt`, `finishedAt`, `durationMs`.

**Invariante:** `@@unique([messageId, attemptNumber])`.

### 3.8 MessageStatusEvent

`id`, `messageId`, `wamid`, `status`, `occurredAt`, `source` (`WEBHOOK`, `API`, `RECONCILE`),
`webhookEventId`, `dedupeKey` único (`wamid:status:occurredAt`).

### 3.9 ScheduledMessage

`id`, `tenantId`, `connectionId`, `type`, `toPhone`, `templateId?`, `payload`, `metadata`,
`scheduledAt`, `status` (`SCHEDULED`, `CLAIMED`, `ENQUEUED`, `CANCELED`, `FAILED`),
`claimedAt`, `enqueuedAt`, `canceledAt`, `messageId?`, `failureReason`.

**Invariante:** elegível ao sweep quando `status = SCHEDULED AND scheduledAt <= now()`.

### 3.10 Contact

`id`, `tenantId`, `phoneE164`, `optInStatus` (`OPTED_IN`, `OPTED_OUT`, `UNKNOWN`),
`optInSource` (`CONSUMER_ASSERTED`, `WHATSAPP_REPLY`, `MANUAL`), `optInAt`, `optOutAt`,
`lastInboundAt`.

**Invariantes**

- `@@unique([tenantId, phoneE164])`.
- `OPTED_OUT` bloqueia envio, exceto reativação explícita autorizada.
- Preferência de produto é do consumidor; opt-out de canal é do Messaging.

### 3.11 WebhookEvent (ingestão Meta)

`id`, `provider` (`META`), `dedupeKey` único, `objectType`, `payload` (sanitizado para inbound:
sem texto/mídia), `signatureValid`, `status` (`RECEIVED`, `PROCESSED`, `FAILED`, `IGNORED`),
`attempts`, `lastError`, `receivedAt`, `processedAt`.

### 3.12 WebhookEndpoint (entrega ao consumidor)

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `organizationId` | fk | |
| `url` | string | HTTPS, sem IP privado/loopback |
| `secretCiphertext` | bytes | segredo de assinatura cifrado |
| `secretKeyId` | string | versão da KEK |
| `events` | string[] | tipos assinados |
| `status` | enum | `ACTIVE`, `DISABLED` |
| `description` | string? | |
| `createdAt` / `updatedAt` | timestamps | |

**Invariantes**

- URL validada contra SSRF (sem `localhost`, `127.0.0.0/8`, `10/8`, `172.16/12`,
  `192.168/16`, `169.254/16`, `::1`, `fc00::/7`).
- Segredo exibido uma vez; rotação com sobreposição.
- Endpoint desabilitado não recebe novos eventos.

### 3.13 WebhookDelivery

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `endpointId` | fk | |
| `eventId` | string | id do evento, único por endpoint |
| `eventType` | string | |
| `payload` | json | envelope |
| `status` | enum | `PENDING`, `SUCCEEDED`, `FAILED` |
| `attempts` | int | |
| `lastResponseStatus` | int? | |
| `lastError` | string? | |
| `nextAttemptAt` | timestamp? | |
| `createdAt` / `deliveredAt` | timestamp | |

**Invariantes**

- `@@unique([endpointId, eventId])` garante idempotência.
- Sucesso é qualquer `2xx` em até 10 s.
- Após 8 tentativas, `FAILED` e alerta.

### 3.14 EmbeddedSignupSession

`id`, `tenantId`, `stateHash` único, `configId`, `status` (`PENDING`, `COMPLETED`, `EXPIRED`,
`FAILED`), `expiresAt` (10 min), `completedAt`, `connectionId?`, `failureReason`.

### 3.15 IdempotencyKey

`id`, `organizationId`, `tenantId?`, `key`, `requestHash`, `responseStatus`, `responseBody`,
`resourceId`, `createdAt`, `expiresAt` (24 h).

**Invariantes:** `@@unique([organizationId, key])`; mesma chave com corpo diferente → `409`.

### 3.16 CreditWallet (pós-MVP)

> Modelo definido na [ADR-0016](../adr/0016-cobranca-pre-paga.md), mas **fora do MVP**: não há
> carteira, reserva de crédito nem bloqueio por saldo na implementação inicial.

Carteira pré-paga do tenant. Uma por tenant.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `tenantId` | fk único | |
| `balance` | int | créditos disponíveis (não reservados) |
| `reserved` | int | créditos reservados para mensagens em voo |
| `status` | enum | `ACTIVE`, `BLOCKED` |
| `version` | int | controle de concorrência otimista |
| `createdAt` / `updatedAt` | timestamps | |

**Invariantes**

- `balance >= 0`, `reserved >= 0`, `balance - reserved >= 0`.
- `available = balance - reserved`.
- Carteira `BLOCKED` recusa novos envios.
- Reserva é atômica: `UPDATE ... WHERE balance - reserved >= price`.

### 3.17 CreditLedgerEntry (pós-MVP)

Registro append-only de toda mudança de saldo ou reserva.

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id` | uuid | |
| `walletId` | fk | |
| `type` | enum | `TOP_UP`, `RESERVE`, `RELEASE`, `SETTLE`, `ADJUSTMENT` |
| `amount` | int | delta aplicado a `balance` |
| `reservedDelta` | int | delta aplicado a `reserved` |
| `balanceAfter` | int | saldo após a operação |
| `reservedAfter` | int | reservado após a operação |
| `messageId` | fk? | quando a entrada se refere a uma mensagem |
| `reference` | string? | referência opaca do consumidor/pagamento |
| `idempotencyKey` | string? | única por carteira |
| `createdBy` | string | `platform` ou `organization:{id}` |
| `createdAt` | timestamp | |

**Invariantes**

- Append-only: nunca editar ou apagar.
- `@@unique([walletId, idempotencyKey])`.
- `balance = sum(amount)`; `reserved = sum(reservedDelta)`.
- `TOP_UP` e `ADJUSTMENT` só por rota administrativa.
- `RESERVE`/`SETTLE`/`RELEASE` sempre ligados a uma `Message`.

## 4. Enums

```prisma
enum OrganizationStatus { ACTIVE SUSPENDED DISABLED }
enum TenantStatus { ACTIVE SUSPENDED DISABLED }
enum MetaBillingMode { DIRECT PLATFORM }
enum CredentialStatus { ACTIVE REVOKED EXPIRED }
enum WebhookEndpointStatus { ACTIVE DISABLED }
enum DeliveryStatus { PENDING SUCCEEDED FAILED }
enum WalletStatus { ACTIVE BLOCKED }
enum CreditEntryType { TOP_UP RESERVE RELEASE SETTLE ADJUSTMENT }

enum ConnectionStatus { PENDING CONNECTED RESTRICTED DISCONNECTED ERROR }
enum TemplateCategory { UTILITY MARKETING AUTHENTICATION }
enum TemplateStatus { PENDING APPROVED REJECTED PAUSED DISABLED DELETED }
enum MessageDirection { OUTBOUND INBOUND }
enum MessageType { TEMPLATE TEXT }
enum MessageStatus { QUEUED DISPATCHING SENT DELIVERED READ FAILED CANCELED UNKNOWN }
enum AttemptOutcome { SUCCESS TRANSIENT_ERROR PERMANENT_ERROR UNKNOWN }
enum ScheduledStatus { SCHEDULED CLAIMED ENQUEUED CANCELED FAILED }
enum OptInStatus { OPTED_IN OPTED_OUT UNKNOWN }
enum OptInSource { CONSUMER_ASSERTED WHATSAPP_REPLY MANUAL }
enum WebhookEventStatus { RECEIVED PROCESSED FAILED IGNORED }
enum SignupSessionStatus { PENDING COMPLETED EXPIRED FAILED }
```

## 5. Máquinas de estado

### 5.1 Organização e tenant

```text
ACTIVE ──suspender──> SUSPENDED ──reativar──> ACTIVE
   │                      │
   └──desabilitar─────────┴──> DISABLED
```

`SUSPENDED` bloqueia novos envios e provisionamento; leitura permanece para diagnóstico.
`DISABLED` bloqueia tudo exceto exclusão/exportação.

### 5.2 Conexão

```text
PENDING ──signup ok──> CONNECTED ──qualidade/limite──> RESTRICTED
   │                       │                              │
   │                       └──────desconectar─────────────┴──> DISCONNECTED
   └──falha──> ERROR <──token inválido/registro falhou──────┘
ERROR ──reonboarding ok──> CONNECTED
```

### 5.3 Mensagem

```text
QUEUED ──claim──> DISPATCHING ──200──> SENT ──webhook──> DELIVERED ──webhook──> READ
  │                   │                 │                    │
  │                   │                 └────webhook failed──┴──> FAILED
  │                   ├──transitório──> QUEUED (retry)
  │                   ├──permanente───> FAILED
  │                   └──timeout──────> UNKNOWN ──reconcile──> SENT/FAILED
  └──cancelar──> CANCELED
```

`DELIVERED` nunca volta para `SENT`; `READ` implica `DELIVERED`; `FAILED` após `SENT` é
permitido, mas não sobrescreve `READ`.

### 5.4 Template

```text
PENDING ──aprovação──> APPROVED ──pausa──> PAUSED ──retomada──> APPROVED
   │                       │                  │
   └──rejeição──> REJECTED └──desabilitado──> DISABLED
APPROVED/PAUSED/DISABLED/REJECTED ──exclusão──> DELETED
```

### 5.5 Agendamento

```text
SCHEDULED ──sweep claim──> CLAIMED ──mensagem criada──> ENQUEUED
     │                         │
     └──cancelar──> CANCELED   └──erro──> FAILED
```

### 5.6 Entrega de evento

```text
PENDING ──2xx──> SUCCEEDED
   │
   ├──falha transitória──> PENDING (retry com backoff)
   └──8 falhas──> FAILED
```

### 5.7 Créditos (pós-MVP)

```text
TOP_UP        -> balance += N
aceite        -> RESERVE   (reserved += price)
Meta 200      -> SETTLE    (balance -= price, reserved -= price)
falha antes do envio -> RELEASE (reserved -= price)
timeout       -> mantém reserva; reconcile -> SETTLE ou RELEASE
```

- `SETTLE` ocorre no aceite da Meta (`SENT`), não na entrega.
- Reserva órfã (mensagem `QUEUED`/`DISPATCHING` antiga) é reconciliada pelo sweep.
- `available = balance - reserved` nunca fica negativo.

## 6. Isolamento

1. **Credencial → organização.** O `organizationId` é derivado da credencial, nunca do corpo.
2. **Tenant → organização.** Toda rota `/v1/tenants/{tenantId}` valida a posse.
3. **Repositórios** exigem `tenantId` ou `organizationId` na assinatura.
4. **Extensão Prisma** injeta/valida o escopo em modelos tenant-scoped.
5. **Chaves compostas** refletem o escopo (`@@unique([organizationId, externalId])`).
6. **404 cross-tenant**, não 403.
7. **Teste de IDOR** cobre todos os endpoints.
8. **RLS** é defesa em profundidade para fase 2.

## 7. Esboço do schema Prisma

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}

model Organization {
  id              String          @id @default(uuid())
  externalId      String          @unique
  name            String
  status          OrganizationStatus @default(ACTIVE)
  metaBillingMode MetaBillingMode @default(DIRECT)
  metadata        Json?
  createdAt       DateTime        @default(now())
  updatedAt       DateTime        @updatedAt

  tenants          Tenant[]
  credentials      ApiCredential[]
  connections      WhatsAppConnection[]
  suppressions     ChannelSuppression[]
  webhookEndpoints WebhookEndpoint[]
  idempotencies    IdempotencyKey[]

  @@index([status])
}

model Tenant {
  id             String       @id @default(uuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  externalId     String
  name           String
  status         TenantStatus @default(ACTIVE)
  metadata       Json?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  templates      Template[]
  messages       Message[]
  contacts       Contact[]
  scheduled      ScheduledMessage[]
  signupSessions EmbeddedSignupSession[]
  wallet         CreditWallet?

  @@unique([organizationId, externalId])
  @@index([organizationId, status])
}

model ApiCredential {
  id               String           @id @default(uuid())
  organizationId   String
  organization     Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  keyId            String           @unique
  secretCiphertext Bytes
  secretKeyId      String
  label            String?
  status           CredentialStatus @default(ACTIVE)
  expiresAt        DateTime?
  lastUsedAt       DateTime?
  createdAt        DateTime         @default(now())
  updatedAt        DateTime         @updatedAt

  @@index([organizationId, status])
}

model WhatsAppConnection {
  id                    String           @id @default(uuid())
  organizationId        String
  organization          Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  wabaId                String
  phoneNumberId         String
  businessId            String?
  displayPhoneNumber    String
  verifiedName          String?
  status                ConnectionStatus @default(PENDING)
  accessTokenCiphertext Bytes
  accessTokenKeyId      String
  tokenExpiresAt        DateTime?
  registeredAt          DateTime?
  qualityRating         String?
  messagingLimit        String?
  lastSyncedAt          DateTime?
  lastErrorCode         String?
  lastErrorTitle        String?
  disconnectedAt        DateTime?
  createdAt             DateTime         @default(now())
  updatedAt             DateTime         @updatedAt

  templates      Template[]
  messages       Message[]
  events         ConnectionEvent[]
  scheduled      ScheduledMessage[]
  signupSessions EmbeddedSignupSession[]

  @@unique([organizationId, phoneNumberId])
  @@index([organizationId, status])
  @@index([wabaId])
}

model ChannelSuppression {
  id             String      @id @default(uuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  phoneE164      String
  source         OptInSource
  reason         String?
  createdAt      DateTime    @default(now())
  updatedAt      DateTime    @updatedAt

  @@unique([organizationId, phoneE164])
}

model ConnectionEvent {
  id           String             @id @default(uuid())
  connectionId String
  connection   WhatsAppConnection @relation(fields: [connectionId], references: [id], onDelete: Cascade)
  type         String
  payload      Json?
  createdAt    DateTime           @default(now())

  @@index([connectionId, createdAt])
}

model Template {
  id              String           @id @default(uuid())
  tenantId        String
  tenant          Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  connectionId    String
  connection      WhatsAppConnection @relation(fields: [connectionId], references: [id], onDelete: Cascade)
  metaTemplateId  String?
  name            String
  language        String
  category        TemplateCategory
  status          TemplateStatus   @default(PENDING)
  parameterFormat String?
  components      Json
  rejectedReason  String?
  lastSyncedAt    DateTime?
  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt

  messages          Message[]
  scheduledMessages ScheduledMessage[]

  @@unique([connectionId, name, language])
  @@index([tenantId, status])
}

model Message {
  id                   String        @id @default(uuid())
  tenantId             String
  tenant               Tenant        @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  connectionId         String
  connection           WhatsAppConnection @relation(fields: [connectionId], references: [id], onDelete: Restrict)
  direction            MessageDirection @default(OUTBOUND)
  type                 MessageType
  toPhone              String
  templateId           String?
  template             Template?     @relation(fields: [templateId], references: [id], onDelete: SetNull)
  templateName         String?
  templateLanguage     String?
  payload              Json
  status               MessageStatus @default(QUEUED)
  wamid                String?       @unique
  providerErrorCode    String?
  providerErrorTitle   String?
  providerErrorMessage String?
  idempotencyKey       String?
  scheduledMessageId   String?       @unique
  scheduledMessage     ScheduledMessage? @relation(fields: [scheduledMessageId], references: [id], onDelete: SetNull)
  metadata             Json?
  queuedAt             DateTime      @default(now())
  sentAt               DateTime?
  deliveredAt          DateTime?
  readAt               DateTime?
  failedAt             DateTime?
  createdAt            DateTime      @default(now())
  updatedAt            DateTime      @updatedAt

  attempts     MessageAttempt[]
  statusEvents MessageStatusEvent[]
  creditEntries CreditLedgerEntry[]

  @@unique([tenantId, idempotencyKey])
  @@index([tenantId, status, createdAt])
  @@index([tenantId, toPhone, createdAt])
  @@index([connectionId, createdAt])
}

model MessageAttempt {
  id                 String        @id @default(uuid())
  messageId          String
  message            Message       @relation(fields: [messageId], references: [id], onDelete: Cascade)
  attemptNumber      Int
  outcome            AttemptOutcome
  httpStatus         Int?
  providerErrorCode  String?
  providerErrorTitle String?
  requestSummary     Json?
  responseSummary    Json?
  startedAt          DateTime
  finishedAt         DateTime?
  durationMs         Int?

  @@unique([messageId, attemptNumber])
  @@index([messageId, startedAt])
}

model MessageStatusEvent {
  id             String        @id @default(uuid())
  messageId      String
  message        Message       @relation(fields: [messageId], references: [id], onDelete: Cascade)
  wamid          String
  status         MessageStatus
  occurredAt     DateTime
  source         String
  webhookEventId String?
  webhookEvent   WebhookEvent? @relation(fields: [webhookEventId], references: [id], onDelete: SetNull)
  dedupeKey      String        @unique
  createdAt      DateTime      @default(now())

  @@index([messageId, occurredAt])
}

model ScheduledMessage {
  id            String          @id @default(uuid())
  tenantId      String
  tenant        Tenant          @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  connectionId  String
  connection    WhatsAppConnection @relation(fields: [connectionId], references: [id], onDelete: Restrict)
  type          MessageType
  toPhone       String
  templateId    String?
  template      Template?       @relation(fields: [templateId], references: [id], onDelete: SetNull)
  payload       Json
  metadata      Json?
  scheduledAt   DateTime
  status        ScheduledStatus @default(SCHEDULED)
  claimedAt     DateTime?
  enqueuedAt    DateTime?
  canceledAt    DateTime?
  failureReason String?
  createdAt     DateTime        @default(now())
  updatedAt     DateTime        @updatedAt

  message Message?

  @@index([status, scheduledAt])
  @@index([tenantId, status, scheduledAt])
}

model Contact {
  id            String      @id @default(uuid())
  tenantId      String
  tenant        Tenant      @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  phoneE164     String
  optInStatus   OptInStatus @default(UNKNOWN)
  optInSource   OptInSource?
  optInAt       DateTime?
  optOutAt      DateTime?
  lastInboundAt DateTime?
  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt

  @@unique([tenantId, phoneE164])
  @@index([tenantId, optInStatus])
}

model WebhookEvent {
  id             String             @id @default(uuid())
  provider       String             @default("META")
  dedupeKey      String             @unique
  objectType     String
  payload        Json
  signatureValid Boolean            @default(true)
  status         WebhookEventStatus @default(RECEIVED)
  attempts       Int                @default(0)
  lastError      String?
  receivedAt     DateTime           @default(now())
  processedAt    DateTime?

  statusEvents MessageStatusEvent[]

  @@index([status, receivedAt])
}

model WebhookEndpoint {
  id               String                @id @default(uuid())
  organizationId   String
  organization     Organization          @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  url              String
  secretCiphertext Bytes
  secretKeyId      String
  events           String[]
  status           WebhookEndpointStatus @default(ACTIVE)
  description      String?
  createdAt        DateTime              @default(now())
  updatedAt        DateTime              @updatedAt

  deliveries WebhookDelivery[]

  @@index([organizationId, status])
}

model WebhookDelivery {
  id                 String         @id @default(uuid())
  endpointId         String
  endpoint           WebhookEndpoint @relation(fields: [endpointId], references: [id], onDelete: Cascade)
  eventId            String
  eventType          String
  payload            Json
  status             DeliveryStatus @default(PENDING)
  attempts           Int            @default(0)
  lastResponseStatus Int?
  lastError          String?
  nextAttemptAt      DateTime?
  createdAt          DateTime       @default(now())
  deliveredAt        DateTime?

  @@unique([endpointId, eventId])
  @@index([status, nextAttemptAt])
}

model EmbeddedSignupSession {
  id            String              @id @default(uuid())
  tenantId      String
  tenant        Tenant              @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  stateHash     String              @unique
  configId      String
  status        SignupSessionStatus @default(PENDING)
  expiresAt     DateTime
  completedAt   DateTime?
  connectionId  String?
  connection    WhatsAppConnection? @relation(fields: [connectionId], references: [id], onDelete: SetNull)
  failureReason String?
  createdAt     DateTime            @default(now())

  @@index([tenantId, status])
  @@index([expiresAt])
}

// Pós-MVP: modelos de cobrança não entram na migração inicial.
model CreditWallet {
  id        String        @id @default(uuid())
  tenantId  String        @unique
  tenant    Tenant        @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  balance   Int           @default(0)
  reserved  Int           @default(0)
  status    WalletStatus  @default(ACTIVE)
  version   Int           @default(0)
  createdAt DateTime      @default(now())
  updatedAt DateTime      @updatedAt

  entries CreditLedgerEntry[]

  @@index([status])
}

model CreditLedgerEntry {
  id             String          @id @default(uuid())
  walletId       String
  wallet         CreditWallet    @relation(fields: [walletId], references: [id], onDelete: Cascade)
  type           CreditEntryType
  amount         Int             @default(0)
  reservedDelta  Int             @default(0)
  balanceAfter   Int
  reservedAfter  Int
  messageId      String?
  message        Message?        @relation(fields: [messageId], references: [id], onDelete: SetNull)
  reference      String?
  idempotencyKey String?
  createdBy      String
  createdAt      DateTime        @default(now())

  @@unique([walletId, idempotencyKey])
  @@index([walletId, createdAt])
  @@index([messageId])
}

model IdempotencyKey {
  id             String        @id @default(uuid())
  organizationId String
  organization   Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  tenantId       String?
  key            String
  requestHash    String
  responseStatus Int
  responseBody   Json
  resourceId     String?
  createdAt      DateTime      @default(now())
  expiresAt      DateTime

  @@unique([organizationId, key])
  @@index([expiresAt])
}
```

> Ajustar o generator ao padrão do time (Prisma 7 aceita `prisma-client` com `output`).
> `Bytes` para segredos; nunca `String` em claro.

## 8. Consistência transacional

| Operação | Transação |
| --- | --- |
| Criar tenant | `Tenant` + auditoria |
| Emitir credencial | `ApiCredential` + evento de auditoria |
| Aceite de envio | `Message` + `IdempotencyKey`; enfileirar depois |
| Conclusão de signup | `Connection` + `ConnectionEvent` + `SignupSession` |
| Sweep | claim do `ScheduledMessage` + criação de `Message` |
| Webhook Meta | `WebhookEvent` com deduplicação; efeito depois |
| Status | `MessageStatusEvent` + `Message` + `WebhookDelivery` |
| Entrega de evento | `WebhookDelivery` + tentativa |

Falha de enfileiramento após commit não perde trabalho: o sweep encontra `QUEUED` antigo e
reenfileira.

## 9. Retenção e privacidade

| Dado | Retenção proposta | Observação |
| --- | --- | --- |
| `Message.payload` | 12 meses | pode conter PII |
| `MessageAttempt` | 90 dias | summaries sem valores |
| `WebhookEvent.payload` | 30 dias | pode conter telefone/texto |
| `WebhookDelivery.payload` | 30 dias | envelope pode conter PII |
| `MessageStatusEvent` | 12 meses | sem conteúdo |
| `ConnectionEvent` | 24 meses | auditoria |
| `CreditLedgerEntry` | 60 meses (pós-MVP) | registro financeiro/auditoria |
| `IdempotencyKey` | 24 h | TTL por cron |
| Logs | 30 dias | telefone mascarado |

Prazos finais dependem de contrato e LGPD; o Messaging define a política, não o consumidor.

## 10. Erros do provedor

| Código Meta | Significado | Classe | Ação |
| --- | --- | --- | --- |
| `190` | token inválido/expirado | `AUTH` | conexão `ERROR`, reonboarding |
| `368` | bloqueio temporário por política | `PERMANENT` | ação humana |
| `130429` | limite de taxa | `RATE_LIMIT` | backoff |
| `131026` | mensagem não entregável | `PERMANENT` | `FAILED` |
| `131047` | fora da janela de reengajamento | `PERMANENT` | usar template |
| `131048` | limite de spam | `RATE_LIMIT` | pausar/revisar |
| `131051` | tipo não suportado | `PERMANENT` | corrigir payload |
| `131056` | limite por par de números | `RATE_LIMIT` | backoff |
| `132000` | parâmetros divergentes | `PERMANENT` | validar template |
| `132001` | template não encontrado | `PERMANENT` | sincronizar |
| `132005` | texto traduzido longo | `PERMANENT` | ajustar variável |
| `132007` | violação de política | `PERMANENT` | revisar conteúdo |
| `132012` | formato de parâmetro inválido | `PERMANENT` | corrigir variável |
| `132015` | template pausado | `PERMANENT` | aguardar |
| `132016` | template desabilitado | `PERMANENT` | criar novo |
| `133010` | número não registrado | `AUTH` | registrar |
| `80007` | limite de taxa da conta | `RATE_LIMIT` | backoff |
| `5xx`/timeout | indisponibilidade | `TRANSIENT`/`UNKNOWN` | retry/reconciliar |

`TRANSIENT`/`RATE_LIMIT` voltam para `QUEUED`; `PERMANENT` vai para `FAILED`; `UNKNOWN` não é
reenviado cegamente.

## 11. O que o domínio recusa explicitamente

- Enviar sem template aprovado quando a conversa foi iniciada pelo negócio.
- Enviar para telefone inválido ou com opt-out.
- (Pós-MVP) Enviar sem saldo disponível ou com carteira `BLOCKED`.
- (Pós-MVP) Editar, apagar ou “corrigir” entrada de ledger fora de ajuste administrativo.
- (Pós-MVP) Creditar saldo fora de rota administrativa auditada.
- Persistir texto, mídia ou payload bruto de mensagem recebida.
- Usar `templateId`/`connectionId` de outro tenant ou organização.
- Reutilizar `Idempotency-Key` com corpo diferente.
- Regredir status ou aplicar evento de `wamid` desconhecido a mensagem arbitrária.
- Persistir segredo em claro, log ou payload de fila.
- Criar segunda conexão ativa para o mesmo `phoneNumberId` no mesmo tenant.
- Registrar webhook endpoint sem HTTPS ou apontando para rede privada.
- Entregar evento para endpoint de outra organização.
