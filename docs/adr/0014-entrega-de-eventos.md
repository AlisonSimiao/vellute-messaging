# ADR-0014 — Entrega de eventos ao consumidor

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

O consumidor precisa saber quando uma mensagem muda de estado, quando um template é aprovado
ou quando uma conexão cai. Polling funciona, mas aumenta latência, custo e acoplamento. Para
um produto independente, entrega de eventos é uma capacidade de plataforma, não um detalhe do
Vellute.

## Decisão

Cada **Organization** pode registrar `WebhookEndpoint`s e receber eventos assinados.

### Envelope

```json
{
  "id": "evt_01J...",
  "type": "message.status_updated",
  "version": 1,
  "occurredAt": "2026-12-06T12:05:02.000Z",
  "organizationId": "org_...",
  "tenantId": "ten_...",
  "data": {
    "messageId": "msg_...",
    "status": "DELIVERED",
    "wamid": "wamid...",
    "occurredAt": "2026-12-06T12:05:02.000Z"
  }
}
```

### Eventos do MVP

| Tipo | Quando |
| --- | --- |
| `message.status_updated` | `SENT`, `DELIVERED`, `READ`, `FAILED`, `UNKNOWN` |
| `template.status_updated` | aprovação, rejeição, pausa, desabilitação |
| `connection.status_updated` | conexão, restrição, erro, desconexão |
| `webhook.test` | teste manual do endpoint |

### Entrega

- Fila `consumer-events`; payload só com o envelope.
- `POST` para a URL com `Content-Type: application/json`.
- Cabeçalhos:
  - `X-Messaging-Event-Id`
  - `X-Messaging-Event-Type`
  - `X-Messaging-Timestamp`
  - `X-Messaging-Signature: v1=<hex>`
- Assinatura: `HMAC-SHA256(secret_do_endpoint, timestamp + "." + raw_body)`.
- Sucesso: qualquer `2xx` em até 10 s.
- Retentativa: 8 tentativas com backoff exponencial e jitter; depois `FAILED` e alerta.
- Deduplicação: `(endpointId, eventId)` único; o consumidor também deve deduplicar por
  `id`.
- Ordem não garantida; o consumidor aplica o estado mais recente por `occurredAt`.
- Endpoint `DISABLED` após falhas consecutivas configuráveis (proposta: 50) ou ação manual.

### Segurança

- Apenas HTTPS; sem IP privado, loopback ou link-local (proteção contra SSRF).
- Timeout de conexão e resposta.
- Segredo gerado pela plataforma, exibido uma vez e armazenado cifrado.
- Rotação de segredo com janela de sobreposição.
- Assinatura validada sobre o corpo bruto.

## Consequências

**Positivas**

- integração em tempo real sem polling;
- desacoplamento entre consumidores;
- base para billing/usage events no futuro;
- auditoria de entregas.

**Negativas**

- mais tabelas, fila e observabilidade;
- consumidor precisa implementar verificação e idempotência;
- falhas de endpoint geram suporte;
- risco de SSRF se a URL não for validada.

**Mitigações**

- retries e DLQ lógica no banco;
- painel de entregas e reenvio manual;
- validação de URL e bloqueio de redes privadas;
- documentação de verificação e exemplos.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Apenas polling | latência e custo; não escala para muitos consumidores |
| SSE/WebSocket | conexão persistente cara em serverless |
| Fila proprietária por consumidor | acoplamento e operação |
| E-mail de notificação | não é evento estruturado |

## Referências

- [OpenAPI](../api/openapi.yaml)
- [Segurança](../architecture/security.md)
- [Infraestrutura](../architecture/infrastructure.md#6-filas)
