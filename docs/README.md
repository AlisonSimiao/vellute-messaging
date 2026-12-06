# Documentação — vellute-messaging

Índice da documentação de planejamento. Nada aqui foi implementado ou provisionado.

## Produto

- [Escopo do MVP](product/mvp-scope.md) — objetivos, personas, requisitos, não escopo,
  premissas, critérios de aceite; modelo pré-pago definido para pós-MVP.

## Arquitetura

- [Visão de arquitetura](architecture/overview.md) — C4, Organization/Tenant, fronteira com o
  consumidor, fluxos, eventos, síncrono vs assíncrono, modos de falha.
- [Modelo de domínio](architecture/domain-model.md) — entidades, invariantes, máquinas de
  estado, schema Prisma de referência, carteira/ledger (pós-MVP), retenção, erros da Meta.
- [Segurança](architecture/security.md) — STRIDE, HMAC por organização, criptografia, webhooks,
  SSRF, LGPD, rate limiting, auditoria, incidentes.
- [Infraestrutura](architecture/infrastructure.md) — Vercel, Neon, Prisma, filas, cron,
  observabilidade, CI/CD, backup, custo.

## API

- [OpenAPI 3.1](api/openapi.yaml) — contrato HTTP do MVP (sem carteira/créditos).
- [Exemplos de uso](api/examples.md) — assinatura, provisionamento, envio, status, eventos e
  opt-out.

## Implementação

- [Roadmap](implementation/roadmap.md) — fases, entregáveis, critérios de saída.
- [Progresso](implementation/progress.md) — status, decisões pendentes, perguntas abertas,
  fatos verificados.

## Decisões

- [ADRs](adr/README.md) — 16 decisões propostas.

## Como ler

1. Comece pelo [escopo](product/mvp-scope.md).
2. Leia a [visão de arquitetura](architecture/overview.md).
3. Consulte o [modelo de domínio](architecture/domain-model.md) e o
   [OpenAPI](api/openapi.yaml) ao integrar.
4. Antes de implementar, resolva as decisões abertas em
   [progress.md](implementation/progress.md#3-decisões-que-precisam-de-aprovação).
