# ADR-0006 — Organization, Tenant e isolamento

- **Status:** proposta (revisa a versão anterior)
- **Data:** 2026-12-06

## Contexto

O Messaging atende múltiplos consumidores. Cada consumidor pode ter uma ou várias unidades de
negócio (clínica, loja, filial, workspace), cada uma com conexões WhatsApp, templates e
mensagens próprios. O modelo anterior usava `clinicId` como tenant e acoplava o domínio ao
Vellute. Isso contradiz o princípio de produto independente (ADR-0013).

## Decisão

Adotar dois níveis:

| Nível | Papel | Exemplos |
| --- | --- | --- |
| **Organization** | contratante/consumidor da plataforma; billing, credenciais e webhooks | Vellute, outro SaaS, grupo empresarial |
| **Tenant** | unidade isolada de negócio dentro da organização | clínica, loja, filial, workspace |

### Regras

- `Organization.id` e `Tenant.id` são UUIDs gerados pelo Messaging.
- `externalId` é opaco, definido pelo consumidor, usado apenas para correlação e
  idempotência de provisionamento. Nunca é chave de path.
- `Tenant` pertence a uma `Organization`; `@@unique([organizationId, externalId])`.
- Conexões, templates, mensagens, contatos e agendamentos pertencem ao **Tenant**.
- Credenciais de API e endpoints de webhook pertencem à **Organization**.
- O consumidor é identificado pela credencial; não envia `organizationId` no corpo.
- Acesso a tenant de outra organização retorna `404`.
- A API usa `tenantId` (UUID) no path; `organizationId` é implícito na credencial, exceto no
  admin.

### Mapeamento do Vellute (integração, não domínio)

Decisão do primeiro consumidor: **uma Organization** com **um Tenant por clínica**. O
mapeamento `clinicId → tenantId` fica no adaptador do Vellute. Uma Organization por cliente
continua possível no futuro, sem mudança no Messaging.

### Conexões no MVP

Cada tenant opera com **uma conexão ativa** no MVP. O modelo suporta N conexões; múltiplas
ficam para depois, sem migração destrutiva.

## Consequências

**Positivas**

- modelo reutilizável por qualquer SaaS;
- isolamento claro entre cliente e unidade;
- billing e webhooks no nível correto;
- IDs internos não vazam formato do consumidor.

**Negativas**

- duas entidades para provisionar;
- o consumidor precisa persistir o mapeamento `clinicId ↔ tenantId`;
- mais um nível em relatórios e quotas.

**Mitigações**

- endpoints de provisionamento idempotentes;
- `externalId` para reconciliar;
- SDK do consumidor encapsula o mapeamento;
- documentação de integração separada.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Um nível (tenant = cliente) | billing e webhooks ficam ambíguos em grupos |
| `clinicId` como tenant | acopla ao Vellute e viola ADR-0013 |
| Banco/schema por tenant | custo operacional alto no MVP |
| Sem `organizationId` | impossível agrupar tenants e credenciais |

## Referências

- [ADR-0013 — Independência do produto](0013-independencia-do-produto.md)
- [Modelo de domínio](../architecture/domain-model.md)
- [Segurança](../architecture/security.md)
