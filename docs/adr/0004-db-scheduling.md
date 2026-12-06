# ADR-0004 — Agendamento no banco com sweep por cron

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

Lembretes podem ser agendados com dias ou semanas de antecedência. Vercel Queues tem retenção
e delay máximos de 7 dias. Usar a fila como agenda perderia trabalhos de longo prazo e
dificultaria cancelamento e consulta. Precisamos de precisão de minuto, cancelamento e
visibilidade.

## Decisão

Persistir agendamentos em `ScheduledMessage` e usar um **cron por minuto** para enfileirar os
vencidos:

```sql
SELECT id FROM "ScheduledMessage"
WHERE status = 'SCHEDULED' AND "scheduledAt" <= now()
ORDER BY "scheduledAt"
LIMIT 100
FOR UPDATE SKIP LOCKED;
```

O sweep, em transação:

1. marca `CLAIMED` com `claimedAt`;
2. cria `Message` (`QUEUED`) — ou valida e falha;
3. marca `ENQUEUED` com `messageId`;
4. publica `{ messageId }` na fila.

O mesmo cron recupera mensagens presas:

- `QUEUED`/`DISPATCHING` com `updatedAt` antigo;
- `DISPATCHING` antigo vira `UNKNOWN` e é reconciliado, não reenviado cegamente.

## Consequências

**Positivas**

- horizonte ilimitado;
- cancelamento e consulta triviais;
- precisão de minuto;
- sem dependência de retenção da fila;
- idempotente por status.

**Negativas**

- latência de até ~60 s;
- carga periódica no banco;
- cron por minuto exige plano Vercel Pro;
- concorrência exige `SKIP LOCKED` e limite por execução.

**Mitigações**

- índice `(status, scheduledAt)`;
- lote limitado e execução curta;
- monitorar atraso do sweep e quantidade de vencidos;
- alerta se o cron falhar duas vezes.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Delay da fila | limite de 7 dias e sem cancelamento/consulta |
| Vercel Schedules por mensagem | muitas schedules, custo e gestão |
| Redis sorted set | mais um estado e fornecedor |
| Worker com timer | não durável e difícil de escalar |

## Referências

- [Infraestrutura](../architecture/infrastructure.md#7-cron-e-agendamento)
- [Modelo de domínio](../architecture/domain-model.md#39-scheduledmessage)
