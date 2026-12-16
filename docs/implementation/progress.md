# Progresso e decisões — vellute-messaging

**Última atualização:** 2026-12-15
**Versão:** 0.25 (preparação da integração com o Vellute)
**Fase atual:** Fase 3 em andamento; envio de template funcionando com retry/backoff e sweep interno; templates espelhados, agendamento e Embedded Signup pendentes
**Ambiente de produção:** deploy em `iad1` com variáveis de aplicação e webhook Meta ativos; `DATABASE_URL` de produção aponta para `vellute_messaging_prod` (role dedicado), separado do banco de desenvolvimento

## 1. Status por área

| Área | Status | Observação |
| --- | --- | --- |
| Escopo do MVP | 🟡 proposto | aguarda validação |
| Arquitetura | 🟡 proposta | ADRs abertos |
| Modelo de domínio | 🟡 proposto | Organization/Tenant, schema Prisma de referência |
| Contrato HTTP | 🟡 parcial | OpenAPI cobre o MVP-alvo; parte das operações ainda não foi implementada |
| Segurança | 🟡 parcial | HMAC-SHA256, criptografia AES-256-GCM e escopo organizacional implementados |
| Cobrança pré-paga | ⚪ pós-MVP | modelo definido (ADR-0016); implementação fora do MVP |
| Infraestrutura | 🟡 parcial | Neon em `aws-us-east-1` com bancos separados (`vellute_messaging` dev, `vellute_messaging_prod` prod, mesmo projeto/endpoint); Vercel em `iad1` com produção ativa |
| Roadmap | 🟡 proposto | 10 semanas, 1–2 devs |
| Implementação | 🟡 Fase 3 | webhook Meta ativo com tráfego real; `WhatsAppConnection` e `Contact` modelados, conexão manual cifrada e opt-in/opt-out processados no inbound; envio de template com retry/backoff e sweep interno | templates espelhados, agendamento, fila dedicada e Embedded Signup |
| Recursos Vercel/Neon | 🟡 parcial | Produção na Vercel em `iad1` (`https://message.vellute.online`) com variáveis de aplicação e webhook Meta ativos; `DATABASE_URL` de produção usa `vellute_messaging_prod` (pooler, role `vellute_messaging_prod_app`); preview continua no banco de desenvolvimento; `DIRECT_URL` só em preview |

### 1.1 Status das fases

| Fase | Status | Entregue | Pendente |
| --- | --- | --- | --- |
| Fase 0 — desbloqueios Meta | 🟡 parcial | decisão de modelo `DIRECT`; termos, privacidade e exclusão de dados públicos e validados em `message.vellute.online` (ADR-0017) | Business Verification, App Review, `config_id` |
| Fase 1 — fundação | 🟡 publicada com lacunas | repositório, Next.js 16/TS, Prisma + Neon dev, health check com banco, pino, preview Vercel em `iad1`, testes/lint/typecheck | CI (`.github`), Sentry/log drain, branch Neon por preview, aprovação formal dos ADRs |
| Fase 2 — organizações e API base | ✅ concluída | HMAC de plataforma/organização, provisionamento de organização, credenciais e revogação, upsert/listagem/consulta de tenants, idempotência, isolamento por organização, `problem+json`, rate limit por organização/tenant/plataforma, testes de aceite e de IDOR, migrações aplicadas no Neon | — |
| Fase 3+ | 🟡 em andamento | webhook Meta validado e recebendo eventos; migração `202612071200_connections_contacts`; conexão manual com token cifrado; contatos com opt-in/opt-out e `lastInboundAt` atualizados no inbound; retentativa com backoff, sweep interno e recuperação de `DISPATCHING` | Embedded Signup, templates espelhados, agendamento, fila e entrega de eventos |

> Produção e desenvolvimento usam bancos separados (`vellute_messaging_prod` e
> `vellute_messaging`), porém no mesmo projeto/endpoint Neon. Antes do piloto, isolar em projeto
> Neon dedicado (compute/credenciais separados) e rotacionar secrets.

## 2. Documentos

| Documento | Status |
| --- | --- |
| [README](../README.md) | ✅ |
| [Escopo do MVP](../product/mvp-scope.md) | ✅ |
| [Visão de arquitetura](../architecture/overview.md) | ✅ |
| [Modelo de domínio](../architecture/domain-model.md) | ✅ |
| [Segurança](../architecture/security.md) | ✅ |
| [Infraestrutura](../architecture/infrastructure.md) | ✅ |
| [OpenAPI](../api/openapi.yaml) | 🟡 contrato-alvo; só parte das rotas implementada |
| [Exemplos](../api/examples.md) | ✅ |
| [Roadmap](roadmap.md) | ✅ |
| [ADRs](../adr/README.md) | ✅ 16 propostos |

## 3. Decisões registradas

> D17 (Meta `DIRECT`), o modelo pré-pago (D14) e a retenção (D11) foram aprovados. A
> implementação do pré-pago fica **fora do MVP**; a unidade de consumo **não está definida** como
> 1 crédito por mensagem e preço, estorno e expiração seguem em aberto.

| # | Decisão | Proposta | Impacto se mudar | ADR |
| --- | --- | --- | --- | --- |
| D1 | Provedor | **Meta Cloud API** atrás de porta | troca de adapter e contrato de provider | [0005](../adr/0005-whatsapp-provider-port.md) |
| D2 | Autenticação | **HMAC-SHA256 por organização** + credencial de plataforma | muda cliente e middleware | [0007](../adr/0007-service-auth.md) |
| D3 | Tenancy | **Organization → Tenant** com IDs UUID | muda chaves, API e relatórios | [0006](../adr/0006-tenant-isolation.md) |
| D4 | Processamento | **Vercel Queues** (beta) atrás de porta | troca de adapter e custo | [0003](../adr/0003-vercel-queues.md) |
| D5 | Agendamento | **banco + cron por minuto** | precisão e custo | [0004](../adr/0004-db-scheduling.md) |
| D6 | Infraestrutura | **Vercel `iad1` + Neon `aws-us-east-1`** | latência, LGPD, disponibilidade de filas | [0012](../adr/0012-regiao-e-residencia.md) |
| D7 | Cobrança | **independente do consumidor**; modelo pré-pago em D14 | modelo comercial e preço | [0009](../adr/0009-tech-provider.md) |
| D8 | Opt-out | **Messaging é dono do STOP**; consumidor dono da preferência | contrato e UI | [0006](../adr/0006-tenant-isolation.md) |
| D9 | Conteúdo | **somente template `UTILITY`** | escopo | [0011](../adr/0011-template-lifecycle.md) |
| D10 | Segurança | **isolamento por aplicação**; RLS na fase 2 | esforço de segurança | [0006](../adr/0006-tenant-isolation.md) |
| D11 | Retenção | **aprovada**: 12 meses mensagem / 30 dias webhook / 60 meses ledger (pós-MVP) | jurídico e custo | [0006](../adr/0006-tenant-isolation.md) |
| D12 | Entrega de eventos | **webhooks assinados no MVP** + pull como fallback | integração e operação | [0014](../adr/0014-entrega-de-eventos.md) |
| D13 | Independência | **produto agnóstico ao consumidor** | domínio, API e roadmap | [0013](../adr/0013-independencia-do-produto.md) |
| D14 | Cobrança | **pré-paga por tenant** (modelo); implementação **fora do MVP** | preço, carteira, ledger e envio | [0016](../adr/0016-cobranca-pre-paga.md) |
| D15 | Conexões | **uma conexão ativa por organização** no MVP; número do Vellute | UI e API | [0018](../adr/0018-numero-unico-do-vellute.md) |
| D16 | Conteúdo inbound | **não persistir** texto/mídia; só classificação e opt-out | LGPD, retenção e inbox futuro | [0015](../adr/0015-sem-conteudo-inbound.md) |
| D17 | Modelo Meta | **Tech Provider (`DIRECT`)**; `PLATFORM` só como extensão futura | risco financeiro, onboarding e preço | [0009](../adr/0009-tech-provider.md) |

## 4. Decisões tomadas e perguntas abertas

### 4.1 Resolvidas nesta rodada

| Tema | Resposta |
| --- | --- |
| Modelo Meta | **Tech Provider (`DIRECT`)**; o titular da WABA paga a Meta e o crédito cobre só a taxa da plataforma — [ADR-0009](../adr/0009-tech-provider.md) |
| Cobrança | modelo **pré-pago por tenant** definido — [ADR-0016](../adr/0016-cobranca-pre-paga.md) |
| Escopo do pré-pago | **fora do MVP**; carteira, ledger, bloqueio por saldo e `402` não são implementados agora |
| 1 crédito por mensagem | **não aprovado** no MVP; o pós-MVP pode adotar outra unidade de cobrança |
| Preço, estorno e expiração | **a decidir**; não entram no MVP |
| Retenção | **aprovada**: 12 meses de mensagem, 30 dias de webhook e 60 meses de ledger (ledger pós-MVP) |
| Região | **aprovada para o piloto**: Vercel `iad1` + Neon `aws-us-east-1`, com salvaguardas LGPD/contratuais |
| SLA do piloto | **disponibilidade aprovada em 99,9% mensal**; suporte e canais de plantão seguem em definição |
| Mapeamento do Vellute | **uma organização com um tenant por clínica**; o mapeamento fica no adaptador do Vellute |
| Conexões | **uma conexão por organização** no MVP (número do Vellute); o modelo suporta N — [ADR-0018](../adr/0018-numero-unico-do-vellute.md) |
| Conteúdo inbound | **não persistir** texto/mídia; apenas classificação, opt-out e metadados — [ADR-0015](../adr/0015-sem-conteudo-inbound.md) |

### 4.2 Abertas

1. **Preço e unidade (pós-MVP):** 1 crédito por mensagem, tabela por categoria/país ou outra unidade? Ainda não decidido.
2. **Opt-in:** qual evidência o consumidor deve fornecer e quanto o Messaging guarda?
3. **Volume:** qual a projeção de mensagens/mês no primeiro ano? Afeta plano Neon/Vercel.
4. **SLA:** quais horários, tempos de resposta e canais de suporte no piloto?
5. **App Review:** quem submete e mantém a gravação de tela por permissão?
6. **Webhook do consumidor:** quem opera o endpoint no piloto e como o segredo é guardado?
7. **Créditos (pós-MVP):** política de estorno, expiração e alerta de saldo baixo.

## 5. Fatos verificados na investigação (2026-12-06)

> Verificados em documentação pública. Reconfirmar na implementação; produtos mudam.

### Meta / WhatsApp

- Embedded Signup v2 e v3 foram descontinuados em 2026-10-15; sessões agora rodam v4.
- v4 usa fluxo *phone number first*, exige Facebook Login for Business (`config_id`), domínios
  HTTPS permitidos e retorna `code` com TTL de 5 minutos.
- Onboarding Tech Provider: trocar code em `GET /oauth/access_token`, assinar app com
  `POST /{WABA_ID}/subscribed_apps`, registrar número com `POST /{PHONE_NUMBER_ID}/register`
  (PIN de 6 dígitos); o titular cadastra o meio de pagamento.
- Tech Provider usa Business Integration System User access token; o token por WABA é obtido
  na troca do code e deve ser armazenado cifrado por conexão.
- Limite padrão de 10 novas contas WhatsApp por 7 dias; até 200 após Business Verification +
  App Review + Access Verification; acima disso exige Meta Business Partner.
- `whatsapp_business_management` e `whatsapp_business_messaging` exigem advanced access
  (App Review com descrição e gravação de tela separadas).
- Webhooks: payload até 3 MB, reenvio por até 7 dias, duplicatas esperadas, assinatura
  `X-Hub-Signature-256`, verificação GET por `hub.challenge`, mTLS opcional.
- Cobrança por mensagem desde 2025-07-01; apenas entregues são cobradas; janela de atendimento
  de 24h; 1.000 mensagens de serviço grátis/mês/número a partir de 2026-10-01.
- A Meta cobra apenas entregues; o modelo pré-pago do Messaging fica para pós-MVP.
- Mensagens iniciadas pelo negócio exigem template aprovado e opt-in documentado.
- Limites de mensagens são por portfólio (250 inicial; 2k/10k/100k/ilimitado por scaling).
- A conta WABA está evoluindo para WhatsApp account (WAAC) + Messaging account; `waba_id`
  continua válido e passa a denotar o Messaging account (beta).

### Vercel

- A equipe atual está no plano Hobby, limitado a uso pessoal ou não comercial pelos
  [Termos da Vercel](https://vercel.com/legal/terms#hobby-plan); não é adequado para produção
  comercial. A equipe precisa migrar para um plano pago antes de publicar o serviço.
- O preview `dev-preview` está READY, em `iad1`, protegido por Vercel Auth. O health check responde
  `503 degraded` enquanto `DATABASE_URL` não estiver configurada.
- O projeto `vellute-messaging` não tem domínio nem variáveis de ambiente configuradas; a proteção
  Vercel Auth cobre todos os deployments.
- Vercel Queues existe (beta): tópicos, consumer groups, `@vercel/queue`, `handleCallback`,
  `send`, entrega at-least-once, retries, idempotency keys, delay.
- Retenção de fila: 60 s a 7 dias (padrão 24 h); delay máximo de 7 dias limitado ao TTL;
  mensagens são region-bound; regiões suportadas incluem `iad1`, `fra1`, `sfo1`.
- Cron Jobs são legados e migram para Schedules; Schedules suportam timezone, alvos privados e
  filas, e podem ser criados em runtime.
- Cron por minuto exige plano Pro ou superior.
- Functions suportam `maxDuration` (até 1800 s em beta para Route Handlers) e Fluid Compute.
- Neon pode ser provisionado pelo Vercel Marketplace (`vercel install neon` etc.).

### Neon

- Postgres serverless com branching, autoscaling, scale-to-zero, pooler e PITR conforme plano.
- Região é fixada na criação do projeto e não pode ser alterada.
- Prisma funciona com `DATABASE_URL` pooled + `DIRECT_URL` para migrações.
- Projeto de desenvolvimento `vellute-messaging` criado em `aws-us-east-1`, PostgreSQL 17,
  branch `main`, banco `vellute_messaging`; as três migrações (inicial, idempotência e rate limit)
  estão aplicadas e o schema está atualizado.
- `DATABASE_URL` usa `vellute_messaging_app` (pooled, runtime, sem DDL) e `DIRECT_URL` usa
  `vellute_messaging_owner` (direto, migrações). O role de aplicação tem read/write no schema
  `public`, mas **não** tem `CREATE`; o schema pertence a `pg_database_owner`. Nenhuma URL/senha
  foi registrada no repositório ou nesta documentação.
- A pedido do usuário, foi criado também o database `vellute_messaging_dev` no branch `production`
  do projeto Neon existente `Vellute` (`aws-sa-east-1`). As mesmas migrações estão aplicadas e o
  role `vellute_messaging_app` tem read/write apenas no schema `public`. Esse database é separado
  dos bancos existentes, mas compartilha projeto, compute e região; fica reservado a preview de
  desenvolvimento, não ao lançamento comercial.

## 6. Lacunas conhecidas

| Lacuna | Impacto | Como resolver |
| --- | --- | --- |
| Neon de produção inexistente | não há banco isolado de produção | provisionar projeto/branch de produção antes de lançar |
| Preço do pré-pago (pós-MVP) | falta tabela por categoria/país e política de estorno | decisão futura |
| App Review não iniciado | onboarding real bloqueado | fase 0 |
| Sem número/WABA de teste | fase 3 não demonstrável | provisionar sandbox |
| SLA operacional incompleto | horários e canais de suporte ainda indefinidos | produto/operação |
| Vercel Queues em beta | risco de mudança | porta `QueuePort` |
| Sem endpoint de webhook do consumidor | D12 não demonstrável | definir no piloto |
| Vercel Hobby | uso comercial não permitido pelos termos do plano | migrar a equipe para plano pago antes de produção |
| Vercel sem secrets de aplicação | rotas de API falham em produção | configurar as variáveis por ambiente antes de usar a API |
| Chave-mestra sem keyring | rotação de chaves antigas não suportada | implementar keyring antes de operar com segredos persistidos |
| Integração Meta ausente | não envia nem recebe mensagens WhatsApp | concluir App Review e fases de conexão/mensagens |

## 7. Próximas ações (ordem)

1. Obter o token permanente da Meta (depende de 2FA na conta) e trocar o token falso da conexão de produção; em seguida implementar o envio assíncrono.
2. Concluir Business Verification, App Review e `config_id`; implementar Embedded Signup para onboarding dos clientes.
3. Isolar o banco de produção em projeto Neon dedicado (compute/credenciais separados do dev) e rotacionar secrets.
4. Fechar as lacunas da Fase 1: pipeline de CI (lint, typecheck, testes, build), Sentry/log drain e branch Neon por preview.
5. Revisar a implementação de auth/idempotência e ampliar os testes de integração.
6. Emitir secrets de produção separados dos de desenvolvimento (plataforma, organização e criptografia).
7. Migrar a equipe para plano pago antes de uso comercial; o domínio `message.vellute.online` já está público e validado.
8. Implementar rotação de chaves e observabilidade antes de armazenar credenciais reais.
9. Definir endpoint e segredo de webhook do consumidor para o piloto.
10. Manter o OpenAPI atualizado conforme as rotas forem implementadas e as demais marcadas como alvo.

## 8. Changelog

| Data | Mudança |
| --- | --- |
| 2026-12-06 | Criação da documentação inicial: escopo, arquitetura, domínio, segurança, infraestrutura, OpenAPI, roadmap e 12 ADRs. Nenhum recurso provisionado. |
| 2026-12-06 | Revisão 0.2: produto independente e agnóstico ao consumidor; `Organization → Tenant`; credenciais por organização; entrega de eventos ao consumidor; ADRs 0013 e 0014; OpenAPI 0.2.0. Nenhum recurso provisionado. |
| 2026-12-06 | Revisão 0.3: cobrança pré-paga por tenant (ADR-0016); uma conexão ativa por tenant; não persistir conteúdo inbound (ADR-0015); decisões D14–D16; OpenAPI 0.3.0. Nenhum recurso provisionado. |
| 2026-12-06 | Revisão 0.4: modelo Meta aprovado como Tech Provider `DIRECT` (ADR-0009); crédito cobre apenas a taxa da plataforma; decisão D17. Nenhum recurso provisionado. |
| 2026-12-06 | Revisão 0.5: pré-pago mantido como modelo, mas **fora do MVP**; carteira/ledger/`402` removidos do contrato e do roadmap; retenção aprovada; OpenAPI 0.5.0. Nenhum recurso provisionado. |
| 2026-12-06 | Revisão 0.6: pré-pago confirmado fora do MVP; 1 crédito por mensagem não aprovado; preço, estorno e expiração adiados; retenção 12/30/60 meses aprovada; região `iad1`/`aws-us-east-1` aprovada para o piloto; disponibilidade 99,9% mantida. |
| 2026-12-06 | Revisão 0.7: iniciada a Fase 1; provisionado o projeto Neon `vellute-messaging` de desenvolvimento em `aws-us-east-1`, branch `main`, PostgreSQL 17 e compute 0,25–0,5 CU; aplicadas e verificadas tabelas de organização, tenant, credenciais e histórico Prisma; criado usuário de aplicação com acesso read/write ao schema `public`. Credenciais não foram gravadas no repositório. |
| 2026-12-06 | Revisão 0.8: criado projeto Vercel `vellute-messaging` na equipe Hobby, ligado ao repositório GitHub e configurado para funções em `iad1`; deployment não iniciado porque o repositório ainda não tem branch padrão/commit. Proteção padrão da equipe mantida. |
| 2026-12-06 | Revisão 0.9: implementada a base da API da Fase 2 (HMAC, organizações, credenciais, tenants e idempotência); aplicadas as migrações inicial e de idempotência no Neon de desenvolvimento. Testes, lint, typecheck e build passaram. |
| 2026-12-06 | Revisão 0.10: criado database separado `vellute_messaging_dev` no projeto Neon Vellute, com role restrito e migrações verificadas; criado preview Vercel em `dev-preview`, protegido por SSO. Corrigido build para gerar Prisma Client. Preview está READY, mas retorna health degradado sem `DATABASE_URL` e demais variáveis. Domínio `message.vellute.online` não conectado; produção comercial permanece bloqueada pelo plano Hobby. |
| 2026-12-06 | Revisão 0.11: passagem de consistência pós-Fase 1 e durante a Fase 2. Link checker sem links quebrados; OpenAPI 0.6.0 válido no Redocly; testes, lint e typecheck verdes. Registrado o que a Fase 1 deixou pendente (CI, Sentry/log drain, branch Neon por preview) e removido critério de aceite de recarga de créditos, herdado do pré-pago fora do MVP. Nenhum recurso provisionado ou alterado. |
| 2026-12-06 | Revisão 0.12: Fase 2 implementada. Rate limit de janela fixa por organização/tenant/plataforma com contador atômico no Postgres, resposta `429` com `Retry-After`/`RateLimit-*` e falha aberta; teste unitário do limitador; testes de integração cobrindo IDOR cross-organization/cross-tenant, upsert idempotente, assinatura ausente, timestamp velho, corpo adulterado e credencial de organização em rota admin (`npm run test:db`); OpenAPI 0.7.0 com `429` nas rotas implementadas. As três migrações foram aplicadas e os 26 testes passaram em um Postgres 16 efêmero via Docker. O Neon de desenvolvimento estava inacessível (P1001), então a migração ainda não foi aplicada lá. Nenhum recurso de produção foi criado. |
| 2026-12-06 | Revisão 0.13: `prisma migrate deploy` falhou no Neon com P3018/42501 (`permission denied for schema public`) porque `DATABASE_URL` e `DIRECT_URL` usam `vellute_messaging_app`, que não tem `CREATE`. A tabela `rate_limit_counters` não foi criada; a migração foi marcada como rolled back e o estado ficou limpo. Documentado que `DIRECT_URL` deve usar o owner/migrador. Nenhum recurso de produção foi criado. |
| 2026-12-06 | Revisão 0.14: corrigidas as connection strings (`DATABASE_URL` com `vellute_messaging_app` pooled; `DIRECT_URL` com `vellute_messaging_owner` direto), migração `202612062200_rate_limit` aplicada e schema atualizado. O role de aplicação tem DML em `rate_limit_counters`. `npm run test:db` passou com 26 testes contra o Neon. Fase 2 concluída. Nenhum recurso de produção foi criado. |
| 2026-12-06 | Revisão 0.15: criadas as páginas legais públicas do serviço (`/termos`, `/privacidade`, `/exclusao-de-dados`) com regras próprias do Messaging: retenção de 12 meses de mensagens, 30 dias de webhook, 60 meses de registro financeiro quando ativo, sem conteúdo inbound, modelo `DIRECT` e contato `privacidade@vellute.online`. Registrada a ADR-0017 como exceção ao modelo API-only. Falta URL pública: as páginas dependem de deploy/domínio da Vercel. Nenhum recurso de produção foi criado. |
| 2026-12-06 | Revisão 0.16: commit `8a5a2e9` publicado em `dev-preview`; criado o deploy de produção `dpl_4YvgL1yBTCQMZNfMnpha1FSJ3jxo` a partir desse commit, com alias `message.vellute.online` e funções em `iad1`; Deployment Protection alterada para `all_except_custom_domains` (somente o domínio próprio fica público; URLs `*.vercel.app` seguem protegidas). O domínio ainda não resolve: falta o `CNAME message -> cname.vercel-dns.com` no GoDaddy, que é externo à Vercel. Deploy sem variáveis de aplicação; apenas as páginas estáticas são servidas. Nenhum banco de produção foi criado. |
| 2026-12-06 | Revisão 0.17: `CNAME message -> cname.vercel-dns.com` criado no GoDaddy; `message.vellute.online` passou a resolver e a Vercel emitiu certificado Let's Encrypt válido até 2027-03-07 (UTC). As três páginas respondem `200` em HTTPS, inclusive com user-agent `facebookexternalhit`, sem redirecionamento para login. HTTP responde `308` para HTTPS. URLs prontas para a Meta: `/termos`, `/privacidade` e `/exclusao-de-dados`. Produção permanece sem banco e sem variáveis de aplicação. |
| 2026-12-06 | Revisão 0.18: iniciada a Fase 3 pelo webhook da Meta. `GET /webhooks/meta` valida `hub.verify_token` em tempo constante e devolve o desafio; `POST /webhooks/meta` valida `X-Hub-Signature-256` sobre o corpo bruto (limite de 3 MB), normaliza mensagens e status, remove telefone, texto, mídia e perfil, classifica opt-in/opt-out em memória e persiste em `webhook_events` com chave de deduplicação. Migração `202612062330_webhook_events` aplicada no Neon. Testes: 37 unitários/rota e 47 com banco, todos verdes. OpenAPI 0.8.0. Produção ainda não tem `META_APP_SECRET`, `META_VERIFY_TOKEN` nem banco; apenas as páginas legais estão públicas. || 2026-12-06 | Revisão 0.19: `META_VERIFY_TOKEN` e `META_APP_SECRET` configurados na Vercel (production e preview) e redeploy de produção `dpl_Cu1Z4u79S37DrKtW2RHeWzcqi8PS` publicado em `message.vellute.online`. Validação em produção: `GET` com token correto devolve o desafio `200`; token errado devolve `403`; `POST` assinado responde `200` com `inserted:1`; reenvio idêntico responde `inserted:0`; assinatura inválida responde `401`; o evento persistido contém apenas IDs, tipo, classificação `OPT_OUT` e código de erro, sem telefone, nome ou texto. A produção usa as mesmas credenciais do Neon de desenvolvimento e ainda mantém `DIRECT_URL` (role com DDL); ambos precisam de correção antes do piloto. |
| 2026-12-07 | Revisão 0.20: a Meta passou a entregar eventos reais em `message.vellute.online` (duas mensagens inbound e um `phone_number_name_update` às 07:14–07:27 UTC). Criados `WhatsAppConnection` e `Contact` com migração `202612071200_connections_contacts`; mensagens recebidas atualizam `lastInboundAt` e opt-in/opt-out (`SAIR`, `PARAR`, `CANCELAR`, `STOP`, `START`, `VOLTAR`), com o telefone do remetente mantido em memória e nunca gravado no `WebhookEvent`. Script `npm run connection:create` cria organização, tenant e conexão idempotentes, cifrando o token com AES-256-GCM; sem `CONNECTION_TOKEN` grava um token falso e a conexão fica `PENDING`, e a conexão de desenvolvimento foi criada com o número `1482997044900064`/WABA `1192580437055008`. Status e campos ainda sem handler permanecem `RECEIVED`; eventos sem conexão ficam `IGNORED` com `connection_not_found`. Testes: 52 verdes, incluindo 11 de integração contra o Neon. Envio, templates, fila e Embedded Signup continuam pendentes. |
| 2026-12-07 | Revisão 0.21: produção passou a usar banco Neon separado `vellute_messaging_prod` (mesmo projeto/endpoint `aws-us-east-1`, database e role de runtime dedicados: `vellute_messaging_prod_app`, sem DDL). As 5 migrações foram aplicadas no banco de produção e a conexão manual (fake token, `PENDING`, número `1482997044900064`/WABA `1192580437055008`) foi recriada nele. Na Vercel, `DATABASE_URL` de produção foi trocada para o pooler do banco novo; o `DATABASE_URL` de dev ficou só em preview; `DIRECT_URL` ficou só em preview. Redeploy de produção `dpl_BYVLZYFEDer1yUcwpChF9hYnrWf8` (READY). Validação em produção: health OK, credencial criada/autenticada, webhook assinado processado (`received:1,inserted:1,processed:1`) com contato `OPTED_OUT` gravado no banco de produção e nenhum vazamento no banco de dev; registros de teste removidos. Pendente: isolar em projeto Neon dedicado e emitir secrets de produção separados. |
| 2026-12-14 | Revisão 0.22: envio com retentativa e backoff (30s→240s, 5 tentativas; transitório volta a `QUEUED` com `nextAttemptAt`, permanente vira `FAILED`), recuperação de `DISPATCHING` preso e endpoint `POST/GET /v1/internal/sweep` protegido por `SWEEP_SECRET`; migração `202612141400_message_retry` aplicada. Em produção, o sweep externo responde `{"reclaimed":0,"dispatched":0}` em ~1,2 s. |
| 2026-12-14 | Revisão 0.23: decisão de produto de que **o número é do Vellute** e atende todas as clínicas. ADR-0018: `whatsapp_connections` passa a pertencer à organização, envio resolve a conexão pela organização do tenant (`422 connection_ambiguous` quando houver mais de uma), inbound aplica STOP a todos os tenants do número e nova tabela `channel_suppressions` bloqueia o envio antes da Meta. Migração em duas fases (`202612141800` aditiva + `202612141900` remove `tenantId`) para deploy sem downtime. Implementação em branch, aguardando revisão antes do deploy. |
| 2026-12-14 | Revisão 0.24: ADR-0018 implantada em produção em duas fases, sem downtime. `202612141800` aplicada antes do deploy (backfill de `organizationId` na conexão `1482997044900064`, `channel_suppressions` criada), merge `b697f4a` em `main` e deploy `dpl_Fa8JbHd3zxk8Krg27iFhj4kPBbUR` READY; `202612141900` removeu `tenantId` depois. Validação: health OK; envio real entregue (`DELIVERED`) pela conexão resolvida por organização; supressão de teste bloqueou o envio com `422 recipient_opted_out` e foi removida; sweep responde `{"reclaimed":0,"dispatched":0}`. Fila/retry e webhook de status seguem funcionando. |
| 2026-12-15 | Revisão 0.25: preparação da integração com o Vellute. (1) Webhook de status guarda o `pricing` da Meta (`billable`, `category`, `pricing_model`, `type`) em `Message` (migração `202612152300_message_pricing`, aditiva) e o `GET /messages/{id}` expõe `pricing`; evento fora de ordem grava só a cobrança, sem regredir o status. (2) `CANCELAR` deixa de ser opt-out. (3) `POST /messages` responde `202` antes da Meta e despacha com `after()`; o sweep cobre o caso em que o callback não roda. (4) Novas rotas `POST /v1/tenants/{id}/contacts/lookup` e `PUT /v1/tenants/{id}/contacts/consent` (telefone no corpo; opt-out por tenant; opt-in não desfaz STOP — `409`); opt-in continua não exigido no envio. OpenAPI atualizado. Testes: 80 verdes (11 de integração pulados sem banco). Deploy: `202612152300_message_pricing` aplicada em `vellute_messaging_prod` antes do código (11/11 migrações), merge `9d039ec` em `main` e deploy `dpl_6Da9mxVomdv5DaVsepBWSD6r5o9n` READY; health OK e rotas de contatos respondendo `401` sem assinatura. |
