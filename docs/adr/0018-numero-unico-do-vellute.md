# ADR-0018 — Número único do Vellute e conexão por organização

- **Status:** proposta
- **Data:** 2026-12-14

## Contexto

O `vellute-messaging` nasceu com a conexão de WhatsApp pertencendo ao **tenant**
(`whatsapp_connections.tenantId`, ADR-0006). Isso refletia a hipótese de cada clínica ter o próprio
número.

A decisão de produto mudou: **o número é do Vellute**. Uma única conexão atende todas as clínicas,
que se diferenciam pelo tenant. O Vellute cuida do cadastro, dos limites comerciais, do preço por
mensagem e do agendamento; o Messaging cuida do canal.

Com uma conexão por tenant o modelo quebra em três pontos:

1. **Envio** — cada tenant precisaria da própria cópia da mesma credencial.
2. **Inbound** — `phoneNumberId` resolve para um único `tenantId`; mensagens e STOP de um contato
   que fala com duas clínicas ficariam presos a uma delas.
3. **Opt-out** — o `STOP` é do número, não da clínica. Bloquear só o tenant que recebeu o inbound
   permitiria que outra clínica continuasse enviando para quem pediu para sair.

## Decisão

1. `whatsapp_connections` passa a pertencer à **organização**: `organizationId`, único por
   `(organizationId, phoneNumberId)`. `tenantId` sai do modelo.
2. Toda organização tem pelo menos uma conexão; o envio resolve a conexão pela organização do
   tenant. Com mais de uma conexão conectada e sem `connectionId`, a API responde
   `422 connection_ambiguous` em vez de adivinhar.
3. O inbound resolve `phoneNumberId` → organização → **todos os tenants** daquela organização.
4. Nova tabela `channel_suppressions (organizationId, phoneE164, source)`. O STOP grava nela e é
   checado no aceite do envio (`422 recipient_opted_out`) antes de qualquer chamada à Meta, mesmo
   que o contato ainda não exista.
5. Opt-out de um contato vale para o canal inteiro: `contacts.updateMany` marca `OPTED_OUT` em
   todos os tenants da organização que tenham aquele número.
6. Inbound que não é STOP/START não cria contato novo — só atualiza `lastInboundAt` de contatos
   já existentes (sem saber a qual clínica a conversa pertence).
7. `scripts/create-connection.mjs` cria a conexão no escopo da organização.

### Migração em duas fases

O código em produção ainda usa `tenantId`, então a migração é dividida:

| Fase | Migração | O que faz | Quando |
| --- | --- | --- | --- |
| 1 | `202612141800_organization_connection` | cria e preenche `organizationId`, cria `channel_suppressions`, torna `tenantId` opcional | antes do deploy do código novo |
| 2 | `202612141900_connection_drop_tenant` | remove FK, índices e coluna `tenantId` | depois do deploy do código novo |

A FASE 1 é compatível com o código antigo (ele continua lendo e escrevendo `tenantId`), o que
permite migrar sem downtime e sem janela em que envio e inbound quebrem.

## Consequências

**Positivas**

- uma credencial, um número, todas as clínicas;
- STOP realmente global, inclusive para contatos futuros;
- envio bloqueado antes da Meta quando o contato pediu para sair (economiza mensagem e protege a
  qualidade do número);
- isolamento entre organizações continua garantido: o tenant só enxerga conexões da própria
  organização.

**Negativas**

- o inbound perde a atribuição de clínica (já era assim, mas agora é explícito);
- `connection_ambiguous` exige que o consumidor mande `connectionId` quando o Vellute tiver mais de
  um número por organização;
- o limite de qualidade da Meta é do Vellute: uma clínica pode afetar as outras. O rate limit por
  tenant deixa de ser opcional.

**Mitigações**

- rate limit por tenant já implementado (ADR-0007);
- monitorar `qualityRating` e `messagingLimit` da conexão como métrica de produto;
- backfill de `channel_suppressions` a partir de `contacts` para não perder STOP existentes;
- testes de isolamento entre organizações e de opt-out cruzado entre tenants do mesmo número.

## Alternativas

- **Manter a conexão no tenant e replicar a credencial** — multiplica segredos, quebra o opt-out
  global e não reflete que o número é um só.
- **Modelar canal como entidade de primeira classe (`Channel`)** — mais correto a longo prazo, mas
  adia o MVP; a organização já é o agrupamento certo enquanto houver um número por organização.
- **Um tenant por número (clínica dona do número)** — contraria a decisão de produto e transfere ao
  cliente o ônus de aprovar templates e manter qualidade.
