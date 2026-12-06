# vellute-messaging

Plataforma independente de mensagens transacionais via **WhatsApp Business Platform
(Meta Cloud API)**. O Vellute é o primeiro consumidor, não a fonte do modelo.

> **Status: fase 2 em andamento.** API de administração, autenticação HMAC, isolamento de tenants
> e idempotência estão implementados. Migrações aplicadas em bancos de desenvolvimento isolados
> (`aws-us-east-1` e, a pedido do usuário, `aws-sa-east-1`). Vercel está no plano Hobby, sem
> variáveis de aplicação; há um preview privado protegido por Vercel Auth, mas o health check fica
> degradado até configurar as variáveis. Não é produção nem está pronto para clientes.

## Stack

| Camada | Escolha |
| --- | --- |
| Runtime / API | Next.js 16 App Router, TypeScript |
| Banco | PostgreSQL Neon, Prisma 7 + `@prisma/adapter-pg` |
| Deploy | Vercel Functions, Cron/Schedules e Queues |
| Canal | Meta WhatsApp Cloud API + Embedded Signup v4 |
| Validação | Zod 4 |
| Testes | Vitest |
| Observabilidade | Pino + logs estruturados |

## Desenvolvimento

```bash
npm install
cp .env.example .env
# Configure DATABASE_URL e DIRECT_URL com as credenciais do projeto Neon de desenvolvimento.
npm run prisma:generate
npm run dev
```

O health check da fundação está em `GET /v1/health`.
As rotas implementadas atualmente estão em `/v1/organization`, `/v1/tenants` e
`/v1/admin/organizations`; o restante do OpenAPI descreve o contrato-alvo e ainda não está
implementado.
O Swagger UI está disponível em `/docs` e carrega a especificação de `docs/api/openapi.yaml`.
Localmente, acesse `http://localhost:3000/docs` após iniciar `npm run dev`.
Preview privado: [vellute-messaging](https://vellute-messaging-git-dev-preview-superalisons-projects.vercel.app)
(`dev-preview`, SSO obrigatório; variáveis de ambiente configuradas).

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run prisma:generate
```

## Estrutura

```text
src/
  app/                          # Route Handlers Next.js
  core/
    domain/                     # Entidades e invariantes
    application/                # Casos de uso e portas
    infrastructure/             # Prisma, provedores, fila e logging
prisma/
  schema.prisma
docs/
```

## Documentação

- [Escopo do MVP](docs/product/mvp-scope.md)
- [Visão de arquitetura](docs/architecture/overview.md)
- [Modelo de domínio](docs/architecture/domain-model.md)
- [Contrato HTTP (OpenAPI)](docs/api/openapi.yaml)
- [Roadmap](docs/implementation/roadmap.md)
- [Decisões e progresso](docs/implementation/progress.md)
- [ADRs](docs/adr/README.md)
