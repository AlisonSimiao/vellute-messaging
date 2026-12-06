# ADR-0003 — Vercel Queues para execução assíncrona

- **Status:** proposta (sujeita a validação do beta)
- **Data:** 2026-12-06

## Contexto

O envio à Meta não pode bloquear o aceite da API nem perder trabalho em falhas transitórias.
Precisamos de entrega durável, retentativa, atraso e desacoplamento entre aceite e execução.
A Vercel oferece Queues (beta) com tópicos, consumer groups, at-least-once, retries e
idempotency keys, integrada ao deploy.

## Decisão

Usar **Vercel Queues** para dois tópicos:

| Tópico | Uso |
| --- | --- |
| `outbound-messages` | executar envio imediato e retentativas |
| `webhook-events` | processar eventos da Meta após o aceite |

Regras:

- O **Postgres é a fonte da verdade**; a fila carrega apenas IDs.
- Consumidores são idempotentes e verificam o estado antes de agir.
- Retenção de 24 h para envio e 7 dias para webhook.
- Após esgotar tentativas, o estado no banco (`FAILED`/`WebhookEvent.FAILED`) permanece e o
  cron de reconciliação alerta.
- Toda publicação passa por uma interface `QueuePort`; o SDK `@vercel/queue` é detalhe do
  adapter.

## Consequências

**Positivas**

- integração nativa com Vercel e região do deploy;
- menos um fornecedor;
- at-least-once + retries cobrem falhas transitórias;
- delay e idempotency keys disponíveis.

**Negativas**

- produto em **beta**: SLA, limites e API podem mudar;
- sem garantia de ordenação;
- retenção máxima de 7 dias impede uso como agenda de longo prazo;
- região limitada (`iad1`, `fra1`, `sfo1`);
- comportamento de DLQ/limite de tentativas precisa ser validado no beta.

**Mitigações**

- `QueuePort` com adapter alternativo (QStash/SQS/pg-boss) pronto para troca;
- agendamento no banco (ADR-0004), não na fila;
- consumidores idempotentes e observáveis;
- alerta para mensagens `QUEUED` antigas e eventos `FAILED`.

## Alternativas

| Alternativa | Prós | Contras |
| --- | --- | --- |
| Upstash QStash | maduro, HTTP, retries | outro fornecedor, custo por mensagem |
| AWS SQS | maduro, DLQ, escala | IAM, VPC, fora da Vercel |
| pg-boss | sem fornecedor novo, transacional | worker precisa rodar sempre; não serverless puro |
| Vercel Cron + polling no banco | simples | latência de até 1 min e carga no banco |

`pg-boss` é o fallback mais natural se o beta inviabilizar produção: mantém Postgres como
fila e exige um worker de longa duração.

## Referências

- [Vercel Queues](https://vercel.com/docs/queues)
- [Infraestrutura](../architecture/infrastructure.md)
