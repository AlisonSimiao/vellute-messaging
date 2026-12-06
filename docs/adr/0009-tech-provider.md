# ADR-0009 — Cobrança independente do Vellute e modelo Meta

- **Status:** aceita em 2026-12-06 — **D1 = `DIRECT`** (Tech Provider); `PLATFORM` segue
  apenas como extensão futura
- **Data:** 2026-12-06

## Contexto

O desenho anterior tratava “Tech Provider vs créditos” como uma decisão do Vellute. Em um
produto independente, existem **duas cobranças distintas**:

1. **Meta** cobra pelo uso do WhatsApp Business (por mensagem entregue, conforme categoria).
2. **Messaging** cobra pelo serviço de plataforma (assinatura, por tenant, por mensagem ou
   híbrido — a definir).

Elas não podem depender do Asaas do Vellute nem do modelo comercial dele. O Vellute é apenas
um consumidor que, por sua vez, cobra as clínicas como quiser.

## Decisão

### 1. Cobrança da Meta

O Messaging atua como **Tech Provider** da Meta no MVP (decisão aprovada):

- cada organização/tenant conecta a própria WABA e cadastra o próprio meio de pagamento;
- a Meta cobra diretamente o titular da conta WhatsApp;
- o Messaging não intermedeia, não paga e não reembolsa;
- `Organization.metaBillingMode = DIRECT` (padrão).

`metaBillingMode = PLATFORM` fica previsto como extensão para quando o Messaging for
**Solution Partner** e quiser oferecer linha de crédito/revenda. Exige contrato e capacidade
financeira; não entra no MVP.

### 2. Cobrança do Messaging

- O Messaging é dono do próprio modelo comercial e da própria cobrança.
- O modelo definido é **pré-pago por tenant**: cada tenant tem uma carteira de créditos e cada
  mensagem consome créditos. Ver [ADR-0016](0016-cobranca-pre-paga.md). O modelo está definido,
  mas a **implementação fica fora do MVP**.
- A cobrança é feita pelo próprio Messaging, sem dependência do Asaas do Vellute.
- O Vellute paga o Messaging como organização; o Vellute cobra as clínicas como quiser.

### 3. Créditos

“Compra de créditos” é um conceito **do consumidor**, não do Messaging. No modo `DIRECT`, o
consumidor não pode vender créditos que cubram a cobrança da Meta, porque quem paga a Meta é o
titular da WABA. Se o consumidor quiser revender WhatsApp, ele precisa de um modelo
`PLATFORM`/Solution Partner — decisão comercial dele, não uma regra do Messaging.

## Consequências

**Positivas**

- cobrança do Messaging desacoplada do Vellute e do Asaas;
- sem risco financeiro de intermediar a Meta no MVP;
- modelo serve outros SaaS;
- caminho claro para revenda no futuro.

**Negativas**

- cada tenant precisa cadastrar cartão na Meta;
- atrito de onboarding;
- sem receita de revenda no MVP;
- medição de uso precisa ser confiável para cobrar depois.

**Mitigações**

- checklist de pagamento na Meta;
- detecção de erro de cobrança e alerta;
- dados de uso deriváveis e auditáveis;
- contrato comercial separado do contrato da Meta.

## Alternativas

| Alternativa | Quando faz sentido | Custo |
| --- | --- | --- |
| Tech Provider (`DIRECT`) | MVP, menor risco | atrito e limite de onboarding |
| Solution Partner (`PLATFORM`) | revenda de crédito | Business Partner, linha de crédito, billing |
| BSP terceiro | menor esforço | margem e dependência |

## Decisões derivadas

- Nenhuma tabela ou campo de Asaas no Messaging.
- `CreditWallet` e `CreditLedgerEntry` ficam definidos para **pós-MVP**; não entram na migração
  inicial. Não há `Invoice`, assinatura ou integração de pagamento no MVP.
- `Organization.metaBillingMode` é a única alavanca de modelo Meta.
- Relatórios de uso por tenant e por categoria são pré-requisito para preço e cobrança.

## Referências

- [ADR-0013 — Independência do produto](0013-independencia-do-produto.md)
- [ADR-0016 — Cobrança pré-paga por tenant](0016-cobranca-pre-paga.md)
- [Escopo do MVP](../product/mvp-scope.md)
