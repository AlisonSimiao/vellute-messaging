# ADR-0015 — Não persistir conteúdo de mensagens recebidas

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

Mensagens recebidas pelo WhatsApp podem conter texto livre, mídia e dados pessoais. O MVP não
tem inbox, histórico de conversa nem atendimento humano; a única necessidade real é detectar
**opt-out** (STOP) e registrar que houve contato.

Persistir o conteúdo aumentaria a superfície de LGPD, o custo de retenção e o impacto de um
vazamento, sem entregar valor no MVP.

## Decisão

O Messaging **não persiste o conteúdo** de mensagens recebidas.

### O que é processado

No handler do webhook, a mensagem inbound é classificada em memória:

| Classificação | Critério | Efeito |
| --- | --- | --- |
| `OPT_OUT` | texto normalizado corresponde a STOP/SAIR/PARAR (CANCELAR fica de fora: em avisos de agendamento significa cancelar a consulta) | contato `OPTED_OUT`, `optOutAt` |
| `OPT_IN` | texto normalizado corresponde a START/VOLTAR | contato `OPTED_IN`, `optInAt` |
| `OTHER` | qualquer outro conteúdo | apenas `lastInboundAt` |

### O que é persistido

- `Contact.lastInboundAt`, `optInStatus`, `optInSource`, `optInAt`, `optOutAt`.
- `WebhookEvent` com payload **sanitizado**: sem `text`, `button`, `interactive`, `media`,
  `caption`, `location` ou qualquer conteúdo; apenas IDs, tipo, timestamp e classificação.
- `MessageStatusEvent` para eventos de status (que não contêm conteúdo).
- Logs com classificação e metadados; nunca o texto.

### O que não é persistido

- Texto, mídia, localização, contatos, botões ou respostas interativas.
- Payload bruto de inbound em `WebhookEvent`.
- Histórico de conversa, mesmo que temporário.

## Consequências

**Positivas**

- reduz drasticamente PII e o escopo de LGPD;
- elimina retenção de conteúdo e risco de vazamento;
- simplifica o modelo e o custo de storage;
- mantém a capacidade de opt-out, que é o requisito do MVP.

**Negativas**

- não é possível auditar o texto exato de um STOP;
- não há base para inbox/atendimento sem uma decisão futura;
- depuração de inbound fica limitada a metadados.

**Mitigações**

- registrar `dedupeKey`, `classification`, `occurredAt` e IDs da Meta;
- manter o `WebhookEvent` sanitizado por 30 dias para reprocessamento;
- se inbox entrar no roadmap, revisar esta ADR com base legal, retenção e consentimento
  explícitos.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Persistir tudo por 30 dias | mantém PII e risco sem uso no MVP |
| Persistir só texto por 24 h | ainda é conteúdo pessoal e exige retenção/controle |
| Persistir criptografado | reduz risco, mas não elimina o dever de guarda e o custo |
| Não processar inbound | perde opt-out, que é obrigatório na prática |

## Referências

- [ADR-0010 — Ingestão de webhook da Meta](0010-webhook-ingestion.md)
- [ADR-0013 — Independência do produto](0013-independencia-do-produto.md)
- [Modelo de domínio](../architecture/domain-model.md)
- [Segurança](../architecture/security.md)
