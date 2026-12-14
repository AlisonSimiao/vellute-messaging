# Architecture Decision Records

Registro das decisões arquiteturais do `vellute-messaging`. Formato inspirado em
[Michael Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions).

Estados: **proposta** (aguarda aprovação), **aceita**, **substituída**, **rejeitada**.

| # | Decisão | Status |
| --- | --- | --- |
| [0001](0001-nextjs-route-handlers.md) | Next.js Route Handlers como host da API | proposta |
| [0002](0002-prisma-neon.md) | PostgreSQL na Neon com Prisma | proposta |
| [0003](0003-vercel-queues.md) | Vercel Queues para execução assíncrona | proposta |
| [0004](0004-db-scheduling.md) | Agendamento no banco com sweep por cron | proposta |
| [0005](0005-whatsapp-provider-port.md) | Porta de provedor WhatsApp | proposta |
| [0006](0006-tenant-isolation.md) | Organization, Tenant e isolamento | proposta |
| [0007](0007-service-auth.md) | Autenticação por organização com HMAC | proposta |
| [0008](0008-credential-encryption.md) | Criptografia de credenciais Meta | proposta |
| [0009](0009-tech-provider.md) | Cobrança independente e modelo Meta | aceita (`DIRECT`) |
| [0010](0010-webhook-ingestion.md) | Ingestão de webhook da Meta | proposta |
| [0011](0011-template-lifecycle.md) | Ciclo de vida de templates | proposta |
| [0012](0012-regiao-e-residencia.md) | Região de deploy e residência | aceita para o piloto (`iad1` + `aws-us-east-1`) |
| [0013](0013-independencia-do-produto.md) | Independência do produto e agnosticismo ao consumidor | proposta (princípio fundador) |
| [0014](0014-entrega-de-eventos.md) | Entrega de eventos ao consumidor | proposta |
| [0015](0015-sem-conteudo-inbound.md) | Não persistir conteúdo de mensagens recebidas | proposta |
| [0016](0016-cobranca-pre-paga.md) | Cobrança pré-paga por tenant | aceita (modelo); implementação pós-MVP |
| [0017](0017-paginas-legais-publicas.md) | Páginas legais públicas no serviço API-only | proposta |
| [0018](0018-numero-unico-do-vellute.md) | Número único do Vellute e conexão por organização | proposta |

## Como propor uma nova decisão

1. Copie a estrutura de um ADR existente.
2. Numere sequencialmente (`0015-...`).
3. Descreva contexto, decisão, consequências e alternativas.
4. Abra para revisão antes de implementar.
5. Atualize o status ao aprovar.

## Decisões que bloqueiam implementação

- **0013** (independência do produto) — princípio fundador; se rejeitado, o desenho muda.
- **0007** (autenticação) — afeta o cliente no consumidor.
- **0012** (região) — afeta provisionamento e LGPD.
- **0014** (entrega de eventos) — afeta o contrato do MVP com o consumidor.

As demais podem ser implementadas como propostas, com revisão ao fim da fase 1.
