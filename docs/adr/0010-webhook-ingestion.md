# ADR-0010 — Ingestão de webhook da Meta

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

A Meta entrega eventos de status, templates, conta e qualidade por webhook. O comportamento
documentado inclui:

- payloads de até 3 MB;
- reenvio por até 7 dias em caso de falha;
- duplicatas e possível desordem;
- assinatura `X-Hub-Signature-256` sobre o corpo bruto;
- verificação inicial por `GET` com `hub.challenge`;
- exigência de resposta rápida.

Processar regra de negócio no handler aumenta a chance de timeout e reentrega.

## Decisão

Pipeline **verify → persist → enqueue → ack**:

1. `GET` valida `hub.verify_token` em tempo constante e devolve o challenge.
2. `POST` lê o corpo bruto, valida HMAC com `META_APP_SECRET` e rejeita acima de 3 MB.
3. Calcula `dedupeKey` estável e faz `INSERT` em `WebhookEvent` com unique. Para eventos de
   mensagem recebida, o payload é **sanitizado antes de persistir**: sem texto, mídia, botões
   ou localização (ver [ADR-0015](0015-sem-conteudo-inbound.md)).
4. Se duplicado, responde `200` sem enfileirar.
5. Se novo, publica `{ webhookEventId }` em `webhook-events` e responde `200`.
6. Consumidor aplica o efeito de forma idempotente e monotônica.
7. Falha de processamento mantém `WebhookEvent.FAILED` e é reprocessável.

## Consequências

**Positivas**

- ack rápido, menos reentregas;
- payload de status/template/conta preservado para auditoria e reprocessamento;
- conteúdo inbound não é armazenado;
- deduplicação robusta;
- desacoplamento de picos.

**Negativas**

- latência de status (fila) de segundos;
- storage de payloads de status;
- sem conteúdo inbound para depuração ou inbox;
- necessidade de job de retenção;
- evento desconhecido pode virar ruído.

**Mitigações**

- monitorar idade do evento e `FAILED`;
- retenção de 30 dias;
- `IGNORED` para eventos fora de escopo;
- alerta para `wamid` desconhecido.

## Deduplicação

```text
dedupeKey = sha256(
  object +
  entry.id +
  field +
  (message.id | status.timestamp | template.event) +
  status
)
```

Não usar janela de tempo para descartar: a Meta pode reenviar depois de dias.

## Ordenação

Status são aplicados por ranking e regras explícitas:

```text
QUEUED < DISPATCHING < SENT < DELIVERED < READ
FAILED é terminal, exceto quando já houve READ
```

Evento atrasado de `SENT` não regride `DELIVERED`.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Processar no handler | timeout e reentrega |
| Confiar em IP da Meta | sem lista fixa garantida |
| Deduplicar por timestamp | reenvios tardios legítimos |
| Não persistir payload de status | impossível reprocessar/auditar |
| Persistir inbound bruto | PII e risco sem uso no MVP (ADR-0015) |

## Referências

- [Segurança](../architecture/security.md#6-webhooks-da-meta)
- [Visão de arquitetura](../architecture/overview.md#74-webhook-da-meta)
- [ADR-0015 — Sem conteúdo inbound](0015-sem-conteudo-inbound.md)
