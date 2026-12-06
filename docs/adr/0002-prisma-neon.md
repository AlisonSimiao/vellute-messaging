# ADR-0002 — PostgreSQL na Neon com Prisma

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

O serviço precisa de banco relacional transacional para mensagens, tentativas, status,
agendamentos, idempotência e auditoria. O time já usa Prisma 7 com `@prisma/adapter-pg` e
Postgres no Vellute. A Vercel oferece Neon via Marketplace, com branching e pooler.

## Decisão

Usar **Neon Postgres** com **Prisma 7 + `@prisma/adapter-pg`**:

- `DATABASE_URL` pooled (`-pooler`) para runtime;
- `DIRECT_URL` para `prisma migrate deploy`;
- pool pequeno por instância (`max: 3`) e client singleton;
- branch `main` para produção, branch por PR para preview;
- PITR habilitado conforme plano.

## Consequências

**Positivas**

- transações fortes para máquina de estados e idempotência;
- branching alinhado a preview deploys;
- stack idêntica ao Vellute, sem novo paradigma;
- pooler reduz esgotamento de conexões em serverless.

**Negativas**

- latência de rede entre função e banco;
- limites de conexão e cold start do compute;
- custo por CU-hour e storage;
- região fixa na criação;
- Prisma adiciona overhead em queries simples.

**Mitigações**

- manter transações curtas e sem chamada de rede à Meta dentro delas;
- índices para listagens e sweep;
- monitorar conexões e saturação;
- `SELECT ... FOR UPDATE SKIP LOCKED` para claims;
- jobs de retenção para controlar storage.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Postgres gerenciado em outro provedor | mais um fornecedor e integração |
| DynamoDB | modelo relacional e transações são necessários |
| SQLite/Turso | modelo e operação menos maduros para o caso |
| Drizzle | time já domina Prisma; sem ganho relevante |

## Referências

- [Infraestrutura](../architecture/infrastructure.md)
- [Modelo de domínio](../architecture/domain-model.md)
