# Exemplos de uso — API v1

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06

Exemplos ilustrativos. Valores, IDs, segredos e assinaturas são fictícios.

## 1. Assinatura HMAC da organização

```text
METHOD             POST
PATH_WITH_QUERY    /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/messages
TIMESTAMP          1796500000
NONCE              8f14e45f-ea3b-4c3d-9f0a-2b7c1d4e5f60
IDEMPOTENCY_KEY    ord_987:ready:1
BODY               {"to":"+5511999999999",...}
```

```text
canonical =
POST
/v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/messages
1796500000
8f14e45f-ea3b-4c3d-9f0a-2b7c1d4e5f60
ord_987:ready:1
<sha256-hex-do-body>

signature = "v1=" + hex(hmac_sha256(secret, canonical))
```

Cabeçalhos:

```http
X-Messaging-Key-Id: msg_01J...
X-Messaging-Timestamp: 1796500000
X-Messaging-Nonce: 8f14e45f-ea3b-4c3d-9f0a-2b7c1d4e5f60
X-Messaging-Signature: v1=...
Idempotency-Key: ord_987:ready:1
Content-Type: application/json
```

Rotas `/v1/admin/*` usam `X-Platform-*` e a credencial de plataforma.

## 2. Criar organização (platform admin)

```http
POST /v1/admin/organizations
Idempotency-Key: org:acme:create
```

```json
{
  "externalId": "acme",
  "name": "ACME",
  "metaBillingMode": "DIRECT",
  "metadata": { "plan": "pilot" }
}
```

`201 Created`

```json
{
  "id": "3b1f...",
  "externalId": "acme",
  "name": "ACME",
  "status": "active",
  "metaBillingMode": "DIRECT",
  "metadata": { "plan": "pilot" },
  "createdAt": "2026-12-06T12:00:00.000Z",
  "updatedAt": "2026-12-06T12:00:00.000Z"
}
```

Repetir com o mesmo `externalId` retorna `200` com a organização existente, sem duplicar.

## 3. Emitir credencial

```http
POST /v1/admin/organizations/3b1f.../credentials
Idempotency-Key: org:acme:credential:1
```

```json
{
  "label": "production",
  "expiresAt": "2027-03-06T00:00:00.000Z"
}
```

`201 Created`

```json
{
  "credential": {
    "keyId": "msg_01J...",
    "label": "production",
    "status": "ACTIVE",
    "expiresAt": "2027-03-06T00:00:00.000Z",
    "lastUsedAt": null,
    "createdAt": "2026-12-06T12:00:00.000Z"
  },
  "secret": "base64url-de-32-bytes..."
}
```

O segredo não é recuperável depois. O consumidor guarda no próprio cofre.

## 4. Criar tenant

```http
POST /v1/tenants
Idempotency-Key: tenant:acme:store-42:create
```

```json
{
  "externalId": "store-42",
  "name": "Loja 42",
  "metadata": { "region": "br" }
}
```

`201 Created`

```json
{
  "id": "8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "organizationId": "3b1f...",
  "externalId": "store-42",
  "name": "Loja 42",
  "status": "active",
  "metadata": { "region": "br" },
  "createdAt": "2026-12-06T12:00:00.000Z",
  "updatedAt": "2026-12-06T12:00:00.000Z"
}
```

Repetir com o mesmo `externalId` retorna `200` e o mesmo `id`.

## 5. Criar sessão de Embedded Signup

```http
POST /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/connections/embedded-signup-sessions
```

`201 Created`

```json
{
  "sessionId": "0f5e...",
  "configId": "1234567890",
  "state": "eyJ...",
  "expiresAt": "2026-12-06T12:10:00.000Z"
}
```

O front-end chama `FB.login` com `config_id` e `state`. Ao concluir, entrega ao consumidor o
`code`, `waba_id`, `phone_number_id`, `business_id` e o `pin` de 6 dígitos.

## 6. Concluir conexão

```http
POST /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/connections
```

```json
{
  "sessionId": "0f5e...",
  "code": "AQA...",
  "wabaId": "102290129340398",
  "phoneNumberId": "106540352242922",
  "businessId": "987654321",
  "pin": "123456"
}
```

`201 Created`

```json
{
  "id": "6b2c...",
  "tenantId": "8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "wabaId": "102290129340398",
  "phoneNumberId": "106540352242922",
  "displayPhoneNumber": "+5511999999999",
  "status": "connected",
  "qualityRating": "GREEN",
  "messagingLimit": "TIER_250",
  "registeredAt": "2026-12-06T12:03:00.000Z",
  "createdAt": "2026-12-06T12:03:00.000Z",
  "updatedAt": "2026-12-06T12:03:00.000Z"
}
```

## 7. Enviar template

```http
POST /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/messages
Idempotency-Key: ord_987:ready:1
```

```json
{
  "to": "+5511999999999",
  "type": "template",
  "template": {
    "name": "order_ready",
    "language": "pt_BR",
    "parameters": [
      { "type": "body", "name": "customer_name", "value": "Ana" },
      { "type": "body", "name": "order_id", "value": "987" }
    ]
  },
  "metadata": { "correlationId": "ord_987" }
}
```

`202 Accepted`

```json
{
  "messageId": "9d1e...",
  "status": "QUEUED",
  "createdAt": "2026-12-06T12:05:00.000Z"
}
```

Repetição com a mesma chave:

```http
202 Accepted
Idempotency-Replayed: true
```

Mesmo corpo, mesma resposta. Corpo diferente com a mesma chave → `409 idempotency_conflict`.

## 8. Consultar mensagem

```http
GET /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/messages/9d1e...
```

```json
{
  "id": "9d1e...",
  "tenantId": "8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "connectionId": "6b2c...",
  "to": "+5511999999999",
  "type": "template",
  "templateName": "order_ready",
  "status": "DELIVERED",
  "wamid": "wamid.HBgN...",
  "createdAt": "2026-12-06T12:05:00.000Z",
  "sentAt": "2026-12-06T12:05:01.000Z",
  "deliveredAt": "2026-12-06T12:05:02.000Z",
  "attempts": [
    {
      "attemptNumber": 1,
      "outcome": "SUCCESS",
      "httpStatus": 200,
      "startedAt": "2026-12-06T12:05:01.000Z",
      "finishedAt": "2026-12-06T12:05:01.400Z",
      "durationMs": 400
    }
  ],
  "events": [
    { "status": "SENT", "occurredAt": "2026-12-06T12:05:01.000Z", "source": "API" },
    { "status": "DELIVERED", "occurredAt": "2026-12-06T12:05:02.000Z", "source": "WEBHOOK" }
  ]
}
```

## 9. Erro de negócio

```http
422 Unprocessable Entity
Content-Type: application/problem+json
```

```json
{
  "type": "https://messaging.vellute.com/problems/template-not-approved",
  "title": "Template não aprovado",
  "status": 422,
  "detail": "O template order_ready (pt_BR) está PAUSED.",
  "code": "template_not_approved",
  "requestId": "req_01..."
}
```

## 10. Webhook da Meta → Messaging

```http
POST /webhooks/meta
X-Hub-Signature-256: sha256=...
```

```json
{
  "object": "whatsapp_business_account",
  "entry": [
    {
      "id": "102290129340398",
      "changes": [
        {
          "field": "messages",
          "value": {
            "messaging_product": "whatsapp",
            "metadata": {
              "display_phone_number": "5511999999999",
              "phone_number_id": "106540352242922"
            },
            "statuses": [
              {
                "id": "wamid.HBgN...",
                "status": "delivered",
                "timestamp": "1796500002",
                "recipient_id": "5511999999999",
                "conversation": { "id": "conv_...", "category": "utility" }
              }
            ]
          }
        }
      ]
    }
  ]
}
```

Resposta esperada: `200 OK`, sem corpo. Processamento assíncrono.

## 11. Opt-out

```http
GET /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/contacts/%2B5511999999999
```

```json
{
  "phoneE164": "+5511999999999",
  "optInStatus": "OPTED_OUT",
  "optInSource": "WHATSAPP_REPLY",
  "optOutAt": "2026-12-06T13:00:00.000Z",
  "lastInboundAt": "2026-12-06T13:00:00.000Z"
}
```

Envio seguinte → `422 recipient_opted_out`.

## 12. Rate limit

Ao exceder o limite da organização, do tenant ou da plataforma:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 17
RateLimit-Limit: 120
RateLimit-Remaining: 0
RateLimit-Reset: 17
Content-Type: application/problem+json
```

```json
{
  "type": "about:blank",
  "title": "Rate limit exceeded",
  "status": 429,
  "code": "rate_limited"
}
```

O cliente deve aguardar `Retry-After` segundos. Limites padrão: 120 req/min por organização,
60 req/min por tenant e 60 req/min por plataforma; podem ser ajustados por variável de ambiente.

## 12. Agendar

```http
POST /v1/tenants/8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f/scheduled-messages
Idempotency-Key: ord_987:ready:later
```

```json
{
  "to": "+5511999999999",
  "type": "template",
  "template": { "name": "order_ready", "language": "pt_BR", "parameters": [] },
  "scheduledAt": "2027-01-05T17:00:00.000Z",
  "metadata": { "correlationId": "ord_987" }
}
```

`201 Created` com `status: "SCHEDULED"`. O sweep enfileira no minuto devido.

## 13. Evento de status para o consumidor

```http
POST https://consumer.example.com/webhooks/messaging
X-Messaging-Event-Id: evt_01J...
X-Messaging-Event-Type: message.status_updated
X-Messaging-Timestamp: 1796500002
X-Messaging-Signature: v1=...
Content-Type: application/json
```

```json
{
  "id": "evt_01J...",
  "type": "message.status_updated",
  "version": 1,
  "occurredAt": "2026-12-06T12:05:02.000Z",
  "organizationId": "3b1f...",
  "tenantId": "8f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "data": {
    "messageId": "9d1e...",
    "status": "DELIVERED",
    "wamid": "wamid.HBgN...",
    "occurredAt": "2026-12-06T12:05:02.000Z"
  }
}
```

Verificação:

```text
expected = "v1=" + hex(hmac_sha256(endpointSecret, timestamp + "." + rawBody))
```

Responder qualquer `2xx` em até 10 s. O consumidor deve deduplicar por `id`.
