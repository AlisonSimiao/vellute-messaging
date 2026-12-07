# Roadmap de implementação — vellute-messaging

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06
**Premissa de time:** 1 a 2 engenheiros full-stack; 10 semanas até o piloto.

> Cada fase termina com demonstração, critérios de aceite verificados e atualização do
> [progress.md](progress.md). Nenhuma fase começa sem validação da anterior.

## Visão geral

```text
Semana  1  2  3  4  5  6  7  8  9  10
F0  ████████            (externo, paralelo)
F1  ████████
F2     ████████
F3           ████████
F4              ████████
F5                 ████████████
F6                       ████████
F7                          ████████
```

## Fase 0 — Desbloqueios externos (paralela, semana 1)

**Objetivo:** eliminar o caminho crítico da Meta antes de escrever o onboarding.

| Entregável | Detalhe |
| --- | --- |
| App Meta de desenvolvimento | produto WhatsApp configurado, número de teste |
| Business Verification | submissão do portfólio da plataforma |
| App Review | `whatsapp_business_management` e `whatsapp_business_messaging` com advanced access |
| Configuração Facebook Login for Business | `config_id` do Embedded Signup v4 |
| Política de privacidade e termos | URL pública exigida pelo app |
| Decisão de modelo Meta | **Tech Provider `DIRECT` aprovado**; `PLATFORM` só como extensão (ADR-0009) |

**Critérios de saída**

- App Review submetido com descrição e gravação de tela por permissão.
- Business Verification em andamento ou concluída.
- `config_id` de teste disponível.
- Decisão de modelo Meta registrada (`DIRECT`).

**Riscos:** prazo de análise da Meta não é controlável; iniciar no dia 1. O desenvolvimento
pode seguir com app de teste e número sandbox.

## Fase 1 — Fundação (semanas 1–2)

**Objetivo:** repositório, pipeline e infraestrutura mínima funcionando.

| Entregável | Detalhe |
| --- | --- |
| Repositório | Next.js 16 + TypeScript + ESLint + Vitest |
| Estrutura hexagonal | `core/domain`, `application/ports`, `use-cases`, `infrastructure/adapters` |
| Prisma + Neon | schema inicial, `DATABASE_URL`/`DIRECT_URL`, migração aplicada |
| Vercel | projeto, preview, produção, `iad1` |
| Health check | `/v1/health` com checagem de banco |
| Observabilidade | pino + Sentry + log drain |
| CI | lint, typecheck, unit, integration, build |
| ADRs 0001–0014 | revisados e aceitos |

**Critérios de aceite**

- `GET /v1/health` retorna `200` em produção e `503` com banco indisponível.
- Pipeline bloqueia merge com teste vermelho.
- Preview deploy cria branch Neon e aplica migração.
- Logs aparecem no drain com `requestId`.
- Nenhum segredo em repositório ou log.

## Fase 2 — Organizações, tenants e API base (semanas 2–3)

**Objetivo:** a plataforma provisiona organização/tenant e o consumidor chama a API com segurança.

| Entregável | Detalhe |
| --- | --- |
| Admin | `POST /v1/admin/organizations`, credenciais |
| HMAC | credencial de organização e de plataforma, janela de 300 s |
| Tenants | upsert idempotente por `externalId`, listagem e consulta |
| Erros `problem+json` | códigos estáveis |
| Idempotência | tabela + middleware para `POST` |
| Isolamento | escopo por organização/tenant + testes de IDOR |
| Rate limit | por organização/tenant + body limit |
| Contrato OpenAPI | publicado e validado no CI |

**Critérios de aceite**

- Requisição sem assinatura → `401`; timestamp velho → `401`; corpo alterado → `401`.
- Organização A não acessa tenant de B, mesmo com `tenantId` válido.
- Upsert repetido não duplica tenant e não muda o `id`.
- Credencial de organização não acessa `/v1/admin/*`.
- Provisionamento e revogação de credenciais são idempotentes e não expõem segredos.
- Rate limit por organização/tenant responde `429` com `Retry-After` e headers `RateLimit-*`.
- Teste de IDOR cross-organization/cross-tenant passa contra o banco (`npm run test:db`).
- OpenAPI lint sem erros.
- Teste de carga simples: 50 req/s de health sem degradar.

## Fase 3 — Conexão WhatsApp e Embedded Signup (semanas 3–4)

**Objetivo:** o operador do tenant conecta o número e a conexão fica operacional.

| Entregável | Detalhe |
| --- | --- |
| Sessão de signup | `state` com hash, TTL 10 min, single-use |
| Conclusão | troca de code, `subscribed_apps`, `register` com PIN |
| Criptografia | envelope encryption do token |
| Consulta/sync | qualidade, limite, status |
| Desconexão | `DELETE` + evento de auditoria |
| Reprocessamento | `POST /register` com novo PIN |
| Webhook de conta/qualidade | atualização de status |

**Critérios de aceite**

- Fluxo completo com número de teste termina `CONNECTED`.
- Token não aparece em resposta, log ou fila (teste de redaction).
- `state` reutilizado ou expirado → `409/422`.
- PIN errado → `ERROR` com código acionável e possibilidade de retry.
- `DELETE` impede novos envios e preserva histórico.
- Teste de criptografia: decrypt só com a chave correta; rotação de KEK funciona.

**Dependência:** `config_id` e app Meta de teste (Fase 0).

## Fase 4 — Templates (semanas 4–5)

**Objetivo:** criar, sincronizar e validar templates utilitários.

| Entregável | Detalhe |
| --- | --- |
| CRUD local | criar, editar (PENDING/REJECTED), excluir |
| Sync com Meta | importar lista e status |
| Webhook de status | `APPROVED`/`REJECTED`/`PAUSED`/`DISABLED` |
| Validação | variáveis, idioma, categoria, comprimento |
| Seed de templates | 5 templates transacionais definidos pelo primeiro consumidor |

**Critérios de aceite**

- Template criado aparece `PENDING` e vira `APPROVED` via webhook.
- Envio com template não aprovado → `422 template_not_approved`.
- Variável faltando/extra → `422 template_variables_mismatch`.
- Sync idempotente não duplica template.
- Template de outro tenant → `404`.

## Fase 5 — Envio assíncrono e status (semanas 5–7)

**Objetivo:** enviar de ponta a ponta com retentativa, idempotência e histórico.

| Entregável | Detalhe |
| --- | --- |
| `POST /messages` | validação, persistência, `202` |
| Fila `outbound-messages` | `send` + `handleCallback` |
| Worker | render, chamada Meta, tentativa, estado |
| Retry | transitório com backoff; permanente `FAILED` |
| Timeout ambíguo | `UNKNOWN` + reconciliação |
| Webhook de status | `SENT`/`DELIVERED`/`READ`/`FAILED` monotônico |
| Consulta | `GET /messages/{id}` e lista com cursor |
| Cancelamento | `POST /messages/{id}/cancel` |
| Sweep de recuperação | `QUEUED`/`DISPATCHING` presos |

**Critérios de aceite**

- Envio real chega ao número de teste e status evolui até `READ`.
- Mesma `Idempotency-Key` não duplica; corpo diferente → `409`.
- Erro 429 gera retry e sucesso posterior.
- Erro permanente (template pausado) → `FAILED` com código.
- Webhook duplicado/fora de ordem não regride status.
- Timeout simulado → `UNKNOWN`, sem reenvio cego.
- Taxa de sucesso ≥ 99% em 200 envios de teste.
- p95 aceite ≤ 300 ms; p95 envio ≤ 10 s.

## Fase 6 — Agendamento, opt-out, eventos e operação (semanas 7–8)

**Objetivo:** cobrir o ciclo real de notificações, entrega de eventos e operação segura.

| Entregável | Detalhe |
| --- | --- |
| Agendamento | `POST/GET/DELETE /scheduled-messages` |
| Sweep | claim atômico + criação de mensagem |
| Opt-out | processar STOP; bloquear envios; não persistir conteúdo inbound |
| Consentimento | `PUT /contacts/{phone}/consent` |
| Endpoints de webhook | CRUD, rotação de segredo, teste |
| Entrega de eventos | fila `consumer-events`, assinatura, retry, `FAILED` |
| Histórico de entregas | listagem e reenvio manual |
| Retenção | job diário |
| Runbook | token, reprocessamento, incidente |
| Alertas | fila, falha, webhook lag, token, entrega |

**Critérios de aceite**

- Agendamento para 30 dias é enfileirado no minuto correto (teste com relógio controlado).
- Cancelamento antes do sweep impede envio.
- STOP bloqueia envio seguinte com `recipient_opted_out`.
- Reativação explícita funciona com `force` e auditoria.
- Evento chega assinado ao endpoint e é deduplicável por `id`.
- Endpoint indisponível gera retries e fica `FAILED` após o limite, com alerta.
- URL privada/loopback é rejeitada.
- Job de retenção remove apenas o que expirou.
- Alerta dispara em cenário simulado de fila parada.
- Reserva órfã é liberada pelo sweep e o saldo volta a ficar disponível.

## Fase 7 — Integração com o primeiro consumidor e piloto (semanas 8–10)

**Objetivo:** o Vellute usa o serviço em produção controlada, sem contaminar o domínio.

| Entregável | Detalhe |
| --- | --- |
| Porta no Vellute | `IWhatsAppPort` + adapter HTTP com HMAC |
| Provisionamento | mapear `clinicId → tenantId` no adaptador do Vellute |
| UI de conexão | botão, redirect do Embedded Signup, status |
| Notificação | substituir/complementar e-mail por WhatsApp |
| Painel de status | lista de mensagens e falhas por tenant |
| Consumo de eventos | endpoint do Vellute valida assinatura e deduplica |
| Piloto | 3–5 tenants convidados |
| Métricas | dashboards e revisão semanal |

**Critérios de aceite**

- Tenant real conecta o próprio número sem intervenção manual.
- Notificação chega e status é visível no Vellute.
- Falha é exibida com orientação acionável.
- Nenhum dado de outro tenant ou organização é acessível.
- Evento de status é recebido e aplicado de forma idempotente.
- Piloto com 3–5 tenants por 2 semanas sem incidente crítico.
- NPS/feedback coletado e backlog de fase 2 priorizado.

## Dependências e caminho crítico

```mermaid
flowchart LR
  F0[F0 Meta: verificação + review] --> F3[F3 Embedded Signup]
  F1[F1 Fundação] --> F2[F2 Organizações/API base]
  F2 --> F3
  F3 --> F4[F4 Templates]
  F4 --> F5[F5 Envio]
  F5 --> F6[F6 Agendamento/opt-out/eventos]
  F6 --> F7[F7 Piloto]
  F0 --> F7
```

| Dependência | Bloqueia | Contingência |
| --- | --- | --- |
| App Review | onboarding real | sandbox + número de teste |
| Business Verification | limites de onboarding | piloto pequeno |
| `config_id` v4 | Fase 3 | configurar em paralelo na Fase 0 |
| Template aprovado | Fase 5 | template de teste pré-aprovado |
| Método de pagamento do tenant | envio real | sandbox; decisão de negócio |

## Definição de pronto (por fase)

- Código revisado e mergeado.
- Testes unitários e de integração verdes.
- Contrato OpenAPI atualizado quando houver mudança de API.
- Migração aplicada em preview e produção.
- Logs e alertas cobrindo o novo fluxo.
- Documentação e ADR atualizados.
- Demonstração gravada ou ao vivo.

## Fora do roadmap do MVP

- Inbox/chat, mídia, campanhas, cobrança/créditos, multi-canal, flows e portal do tenant.
- Carteira, ledger e bloqueio por saldo: modelo definido na ADR-0016, implementação pós-MVP.
- Esses itens entram apenas após validação do piloto e decisão de produto.

## Marcos de decisão

| Marco | Quando | Decisão |
| --- | --- | --- |
| M1 | fim da Fase 1 | stack e infra aprovadas? |
| M2 | fim da Fase 3 | onboarding funciona com número real? |
| M3 | fim da Fase 5 | confiabilidade aceitável para piloto? |
| M4 | fim da Fase 7 | escalar, pausar ou rever modelo? |
