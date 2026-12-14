# vellute-messaging

Plataforma independente de mensagens transacionais via **WhatsApp Business Platform
(Meta Cloud API)**. O Vellute é o primeiro consumidor, não a fonte do modelo.

> **Status: fase 3 em andamento.** Webhook da Meta ativo em `message.vellute.online`; conexões de
> WhatsApp e contatos são persistidos, mensagens recebidas atualizam opt-in/opt-out e o envio de
> template tem retentativa com backoff e sweep interno. Templates espelhados, fila dedicada,
> agendamento interno e Embedded Signup ainda não existem. A produção roda no plano Hobby
> (uso comercial proibido) e usa um banco Neon separado (`vellute_messaging_prod`), no mesmo
> projeto/endpoint do dev; falta isolar em projeto Neon dedicado antes do piloto.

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
As rotas implementadas atualmente estão em `/v1/organization`, `/v1/tenants`,
`/v1/admin/organizations` e `/webhooks/meta`; o restante do OpenAPI descreve o contrato-alvo e
ainda não está implementado.
O Swagger UI está disponível em `/docs` e carrega a especificação de `docs/api/openapi.yaml`.
Localmente, acesse `http://localhost:3000/docs` após iniciar `npm run dev`.
Preview privado: [vellute-messaging](https://vellute-messaging-git-dev-preview-superalisons-projects.vercel.app)
(`dev-preview`, SSO obrigatório; variáveis de ambiente configuradas).

### Conexão manual (desenvolvimento)

Enquanto o Embedded Signup depende de `config_id`, a conexão pode ser criada direto no banco.
O token é cifrado com `ENCRYPTION_MASTER_KEY` antes de ser gravado.

```bash
# Sem CONNECTION_TOKEN, usa um token falso e a conexão fica PENDING.
npm run connection:create

# Com o token real da Meta, a conexão é gravada como CONNECTED (sem validar na Meta).
CONNECTION_TOKEN="<token>" npm run connection:create
```

Padrões: organização `vellute`, tenant `clinica-demo`, número `1482997044900064` e WABA
`1192580437055008`. Tudo pode ser sobrescrito por `ORG_EXTERNAL_ID`, `TENANT_EXTERNAL_ID`,
`CONNECTION_PHONE_NUMBER_ID`, `CONNECTION_WABA_ID`, `CONNECTION_DISPLAY_PHONE`,
`CONNECTION_VERIFIED_NAME` e `CONNECTION_STATUS`. O comando é idempotente.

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
- [Runbook operacional](docs/implementation/runbook.md)
- [ADRs](docs/adr/README.md)
