# ADR-0001 — Next.js Route Handlers como host da API

- **Status:** proposta
- **Data:** 2026-12-06
- **Decisores:** engenharia Vellute

## Contexto

O serviço precisa expor API HTTP autenticada, webhook público, consumidores de fila e cron. O
time já opera Next.js 16 (App Router) na Vercel, com TypeScript, Zod, Prisma e Vitest. Criar um
runtime separado (Express/Fastify/Nest em container) adicionaria deploy, rede e observabilidade
sem ganho claro no volume do MVP.

## Decisão

Usar **Next.js 16 App Router com Route Handlers** como único host:

- `src/app/api/v1/**/route.ts` para a API interna;
- `src/app/api/webhooks/meta/route.ts` para a Meta;
- `src/app/api/queues/*/route.ts` com `handleCallback` da Vercel;
- `src/app/api/cron/*/route.ts` protegidos por `CRON_SECRET`.

O app é **API-only**: sem páginas, sem `NEXT_PUBLIC_*`, sem estado de UI. A lógica vive em
`src/core` (domínio/aplicação) e os route handlers são adapters finos.

Exceção de documentação: `/docs` serve o Swagger UI a partir da especificação canônica em
`docs/api/openapi.yaml`. Exceção legal: `/termos`, `/privacidade` e `/exclusao-de-dados` são
páginas públicas estáticas exigidas pela Meta (ADR-0017). Nenhuma outra interface de produto é
hospedada pelo serviço.

## Consequências

**Positivas**

- mesmo stack e convenções do Vellute; onboarding de dev trivial;
- deploy, preview, logs e integração com Queues/Cron nativos;
- menos infraestrutura para operar.

**Negativas**

- trabalho precisa caber em uma invocação (ou ser fatiado);
- cold start e pool de conexões exigem cuidado;
- `next build` acopla o ciclo de build da API a eventuais artefatos de front-end;
- runtime serverless não é adequado para processos de longa duração.

**Mitigações**

- `maxDuration` explícito por rota;
- pool de banco pequeno por instância + pooler Neon;
- `QueuePort` para permitir worker dedicado se necessário;
- nenhuma página de produto no projeto; apenas `/docs` e as páginas legais públicas
  (ADR-0017).

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Fastify/Nest em container | mais infra e deploy sem ganho no MVP |
| AWS Lambda + API Gateway | fora da plataforma operada |
| Worker dedicado para tudo | latência e custo maiores; pode entrar depois atrás de porta |

## Referências

- [Visão de arquitetura](../architecture/overview.md)
- [Infraestrutura](../architecture/infrastructure.md)
