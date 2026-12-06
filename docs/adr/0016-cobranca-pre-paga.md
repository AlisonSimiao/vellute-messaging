# ADR-0016 — Cobrança pré-paga por tenant

- **Status:** aceita como **modelo comercial** em 2026-12-06; **implementação fora do MVP**
  (decisão de escopo de 2026-12-06)
- **Data:** 2026-12-06

## Contexto

O modelo comercial definido é **pré-pago por tenant**: cada tenant tem um saldo de créditos e
o consumo é medido por regra configurável. Isso evita inadimplência, torna o custo explícito
para o consumidor e permite medir uso de forma auditável. A unidade de consumo ainda não foi
definida; 1 crédito por mensagem é apenas uma opção futura, não uma decisão aprovada.

A cobrança do Messaging é independente do Asaas e do modelo comercial do consumidor. O modelo
Meta foi decidido como Tech Provider (`DIRECT`) — ver [ADR-0009](0009-tech-provider.md): o
titular da WABA paga a Meta diretamente e os créditos cobrem **apenas a taxa da plataforma**.

> **Escopo:** este ADR define o modelo, não o cronograma. Carteira, ledger, reserva de crédito,
> bloqueio por saldo e rotas de recarga **não entram no MVP**; a cobrança do piloto é
> operacional/contratual. A implementação volta depois, sem mudar o domínio de mensagens.

## Decisão

### 1. Carteira por tenant

- Todo tenant possui uma `CreditWallet` única.
- `balance` = créditos disponíveis; `reserved` = créditos reservados para mensagens em voo;
  `available = balance - reserved`.
- `balance`, `reserved` e `available` nunca são negativos.
- Carteira `BLOCKED` recusa novos envios.

### 2. Consumo por mensagem (pós-MVP)

- Cada mensagem aceita reserva de um preço em créditos (`price`).
- A unidade de consumo, o preço e eventuais tabelas por categoria/país não estão definidos.
- `POST /messages` sem saldo disponível retorna `402 insufficient_credits`.
- A reserva é atômica com a criação da `Message`; não existe envio sem reserva.

### 3. Ciclo da reserva

```text
aceite      -> RESERVE   (reserved += price)
Meta 200    -> SETTLE    (balance -= price, reserved -= price)
falha antes -> RELEASE   (reserved -= price)
timeout     -> mantém reserva até reconciliação
```

- `SETTLE` ocorre quando a Meta aceita a mensagem (`SENT`), não quando é entregue. Isso mantém
  a cobrança simples e previsível.
- `RELEASE` ocorre em falha permanente ou transitória esgotada **antes** de a Meta aceitar.
- `DISPATCHING`/`UNKNOWN` antigos são reconciliados pelo sweep; a reserva não fica presa.

### 4. Ledger append-only

Toda mudança gera uma `CreditLedgerEntry`:

| Tipo | `amount` | `reservedDelta` |
| --- | --- | --- |
| `TOP_UP` | +N | 0 |
| `RESERVE` | 0 | +price |
| `SETTLE` | -price | -price |
| `RELEASE` | 0 | -price |
| `ADJUSTMENT` | ±N | 0 |

- `balance = sum(amount)`; `reserved = sum(reservedDelta)`.
- `@@unique([walletId, idempotencyKey])` para top-up e ajustes.
- Entradas nunca são editadas ou apagadas.

### 5. Recarga (pós-MVP)

- Recarga é feita por rota administrativa após pagamento offline/contratual:
  `POST /v1/admin/tenants/{tenantId}/wallet/topups`.
- Não há integração de meio de pagamento, nota fiscal, assinatura ou crédito automático no MVP.
- Ajustes (estorno, correção) são administrativos, com motivo e auditoria.
- O consumidor consulta saldo e extrato pelas rotas do tenant.

### 6. Relação com a Meta

- No MVP, `metaBillingMode = DIRECT`: os créditos cobrem **apenas a taxa da plataforma**; o
  titular da WABA paga a Meta diretamente.
- `metaBillingMode = PLATFORM` continua previsto: os créditos passariam a cobrir **Meta + taxa
  da plataforma**, exigindo Solution Partner, linha de crédito e emissão fiscal. Não entra no
  MVP.
- O ledger e a carteira funcionam nos dois casos; muda apenas a composição do preço.

## Consequências

**Positivas**

- sem risco de inadimplência;
- custo visível e controlável pelo consumidor;
- uso auditável por tenant e por mensagem;
- base para cobrar e emitir relatórios depois.

**Negativas**

- atrito de recarga;
- necessidade de conciliação de reservas;
- decisão de preço e de margem;
- suporte a saldo insuficiente e ajustes;
- **o MVP não bloqueia envio por saldo**; a cobrança do piloto depende de processo manual.

**Mitigações**

- alerta de saldo baixo (proposta: 10% do consumo médio diário);
- extrato claro e idempotente;
- sweep que libera reservas órfãs;
- top-up administrativo simples quando o pré-pago for implementado.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Pós-pago por fatura | risco de inadimplência e cobrança complexa no MVP |
| Cobrança só por assinatura | não reflete consumo variável |
| Créditos por organização | o tenant é a unidade de consumo e de controle |
| Cobrança por mensagem entregue | exige conciliação com a Meta e mais complexidade |
| Sem controle de saldo | não há modelo pré-pago real |

## Referências

- [ADR-0009 — Modelo Meta e cobrança independente](0009-tech-provider.md)
- [Modelo de domínio](../architecture/domain-model.md)
- [OpenAPI](../api/openapi.yaml)
- [Escopo do MVP](../product/mvp-scope.md)
