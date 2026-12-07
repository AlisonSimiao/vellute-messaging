# Segurança — vellute-messaging

**Versão:** 0.5 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06

## 1. Superfície de ataque

| Superfície | Exposição | Ativo protegido |
| --- | --- | --- |
| `/api/v1/*` | internet, autenticada por organização | dados de todas as organizações e tenants |
| `/api/v1/admin/*` | internet, credencial de plataforma | provisionamento de organizações e credenciais |
| `GET/POST /api/webhooks/meta` | internet, pública | integridade do estado de mensagens |
| Embedded Signup (navegador) | internet, sessão curta | código OAuth e vínculo de WABA |
| Webhooks de saída | internet, assinados | eventos e dados dos tenants |
| Consumidores de fila | interna (Vercel) | execução confiável |
| Cron | interna (Vercel) | sweep e reconciliação |
| Banco Neon | rede privada/TLS | PII, tokens cifrados |
| Painel Vercel / Meta | console | segredos e deploy |

## 2. Modelo de ameaças (STRIDE)

| Ameaça | Cenário | Controle |
| --- | --- | --- |
| **Spoofing** | chamador forja requisição como outra organização | HMAC por organização, `keyId`, timestamp, nonce |
| **Spoofing** | atacante envia webhook falso | HMAC `X-Hub-Signature-256` com app secret |
| **Tampering** | alteração de corpo em trânsito | TLS + HMAC sobre método, path e hash do corpo |
| **Repudiation** | organização nega que autorizou envio | `ConnectionEvent`, auditoria, idempotência |
| **Information disclosure** | IDOR entre organizações/tenants | escopo derivado da credencial, 404 cross-tenant |
| **Information disclosure** | token Meta em log/erro | redaction, criptografia, nunca serializar |
| **Denial of service** | flood de envios ou webhooks | rate limit por organização/tenant/IP, body limit, fila |
| **Elevation of privilege** | tenant A usa `connectionId` de B | validação de posse em toda operação |
| **Replay** | repetição de `POST /messages` | `Idempotency-Key` + janela de timestamp |
| **SSRF** | endpoint de webhook aponta para rede interna | validação de URL e bloqueio de faixas privadas |
| **Supply chain** | dependência comprometida | lockfile, auditoria, Dependabot/Renovate |

## 3. Autenticação e autorização

### 3.1 Dois níveis de credencial

| Nível | Onde vive | Uso |
| --- | --- | --- |
| **Platform admin** | env Sensitive (`PLATFORM_KEY_ID`, `PLATFORM_SECRET`) | criar organização, emitir/revogar credenciais |
| **Organization** | tabela `ApiCredential`, segredo cifrado | operar tenants, conexões, mensagens e webhooks |

A credencial de organização é emitida pelo admin, exibida **uma única vez** e armazenada
cifrada. O consumidor guarda o segredo no próprio cofre.

### 3.2 Especificação HMAC

Cabeçalhos obrigatórios:

```http
X-Messaging-Key-Id: msg_01J...
X-Messaging-Timestamp: 1796500000
X-Messaging-Nonce: 8f14e45f-ea3b-4c3d-9f0a-2b7c1d4e5f60
X-Messaging-Signature: v1=<hex hmac-sha256>
```

Para rotas administrativas, os headers usam o prefixo `X-Platform-*`.

String canônica:

```text
{METHOD}\n
{PATH_WITH_QUERY}\n
{TIMESTAMP}\n
{NONCE}\n
{IDEMPOTENCY_KEY_OR_DASH}\n
{HEX_SHA256(RAW_BODY)}
```

Assinatura: `HMAC-SHA256(secret, canonicalString)`, comparada com `timingSafeEqual`.

Regras:

- Rejeitar `|now - timestamp| > 300s`.
- Rejeitar corpo > 1 MB na API interna.
- `nonce` é registrado em log e usado para correlação; não há store de nonce no MVP.
- `Idempotency-Key` entra na string canônica (ou `-` quando ausente): um replay não consegue
  trocar a chave para gerar um segundo efeito.
- `POST` sem `Idempotency-Key` deve ser naturalmente idempotente ou protegido por unique
  constraint (ex.: `phoneNumberId` único por tenant).
- Segredo com ≥ 32 bytes aleatórios; nunca é commitado, impresso ou devolvido após a emissão.
- Duas credenciais ativas por organização durante rotação; revogação é imediata.

### 3.3 Autorização

- A credencial identifica a **organização**; o `organizationId` nunca vem do corpo.
- O `tenantId` vem do path e é validado contra a organização da credencial.
- Toda operação verifica posse: `connectionId`, `templateId`, `messageId`, `scheduledMessageId`.
- Rotas `/v1/admin/*` exigem credencial de plataforma; uma credencial de organização nunca
  acessa outra organização.
- Acesso cross-tenant retorna `404` para não revelar existência.

## 4. Segredos e criptografia

### 4.1 Inventário

| Segredo | Onde vive | Rotação |
| --- | --- | --- |
| `DATABASE_URL` | env Vercel (Sensitive) | trimestral / incidente |
| `PLATFORM_KEY_ID` / `PLATFORM_SECRET` | env Vercel (Sensitive) | 90 dias |
| `META_APP_SECRET` | env Vercel (Sensitive) | anual / incidente |
| `META_VERIFY_TOKEN` | env Vercel (Sensitive) | anual |
| `META_CONFIG_ID` | env (não secreto) | por configuração |
| `ENCRYPTION_MASTER_KEY` / KMS key | env ou KMS | anual com rewrap |
| `CRON_SECRET` | env Vercel (Sensitive) | 90 dias |
| Credencial de organização | banco, cifrada | 90 dias / incidente |
| Token Meta por conexão | banco, cifrado | renovação no reonboarding |
| Segredo de webhook do consumidor | banco, cifrado | rotação com sobreposição |

### 4.2 Envelope encryption

```text
DEK = random(32 bytes)                  // por segredo
ciphertext = AES-256-GCM(DEK, secret)   // iv + tag + ciphertext
wrappedDEK = AES-256-GCM(KEK, DEK)      // KEK = master key/KMS
persistido = { v:1, keyId, wrappedDEK, iv, tag, ciphertext }
```

- `KEK` em Vercel Sensitive Env ou KMS gerenciado (verificar disponibilidade no plano).
- Rotação: gerar nova KEK, rewrappar apenas os DEKs (sem reencriptar segredos).
- Descriptografia só no worker de envio/entrega, em memória, pelo tempo da chamada.
- Segredo nunca entra em: resposta HTTP (exceto na criação), log, payload de fila, erro, Sentry.
- Falha de decrypt → conexão/endpoint `ERROR`, alerta, reonboarding/rotação; não tentar
  "adivinhar".

### 4.3 Regras de higiene

- Proibido `NEXT_PUBLIC_` para qualquer segredo.
- Preview deploys usam app Meta de teste e banco de branch, nunca produção.
- Logs usam `pino` com redaction de `authorization`, `x-messaging-signature`,
  `x-platform-signature`, `access_token`, `code`, `pin`, `phone`, `to`, `payload`.
- Erros de provider são convertidos para código interno; `details` é sanitizado.

## 5. Isolamento entre organizações e tenants

### 5.1 Camadas

1. **Credencial → organização:** `organizationId` é derivado da credencial.
2. **Tenant → organização:** toda rota valida a posse antes de qualquer query.
3. **Aplicação:** repositórios exigem `tenantId` ou `organizationId` na assinatura; extensão
   Prisma rejeita query sem escopo.
4. **Chaves:** `@@unique([organizationId, externalId])`, `@@unique([tenantId, phoneNumberId])`.
5. **Teste:** suíte dedicada tenta IDOR em todos os endpoints e espera `404`.
6. **Banco (opcional):** Row Level Security com role de runtime sem `BYPASSRLS`.

### 5.2 RLS (defesa em profundidade)

```sql
ALTER TABLE "Message" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "Message"
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
```

Uso: `SET LOCAL app.tenant_id = $1` dentro de transação interativa do Prisma. Fora de
transação, `SET LOCAL` não é confiável com pooler. **Decisão:** implementar após o MVP, se o
custo de teste justificar; a camada de aplicação é obrigatória desde o dia 1.

## 6. Webhooks da Meta

### 6.1 Verificação GET

- Comparar `hub.verify_token` com `META_VERIFY_TOKEN` em tempo constante.
- Responder `hub.challenge` como texto puro, status 200.
- Não logar o token.

### 6.2 Assinatura POST

```ts
const raw = await req.text()                  // antes de JSON.parse
const expected = crypto
  .createHmac('sha256', META_APP_SECRET)
  .update(raw)
  .digest('hex')
const received = req.headers.get('x-hub-signature-256')?.replace('sha256=', '')
const valid =
  !!received &&
  received.length === expected.length &&
  crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))
```

- Corpo bruto é obrigatório; `JSON.stringify(req.body)` quebra a assinatura.
- Limite de 3 MB (limite da Meta); rejeitar acima disso com `413`.
- Assinatura inválida → `401`, sem persistir payload.
- Responder `200` em até ~5 s; processamento pesado vai para a fila. Nesta etapa, apenas a
  sanitização e a persistência do evento são síncronas.
- **Não** confiar em IP de origem: a Meta não garante lista fixa.
- mTLS é opcional e não substitui a assinatura.

### 6.3 Deduplicação e replay

- `dedupeKey = sha256(object + entry.id + field + message.id/status/timestamp + ...)`.
- Reenvios da Meta por até 7 dias são esperados; não usar janela de tempo para descartar.
- Unique no banco garante efeito único mesmo com concorrência.
- Evento de `wamid` desconhecido: persistir como `IGNORED` e alertar; não criar mensagem órfã.
- Inbound é sanitizado antes de persistir; texto e mídia não entram no banco
  ([ADR-0015](../adr/0015-sem-conteudo-inbound.md)).

## 7. Webhooks de saída (Messaging → consumidor)

- Apenas HTTPS; rejeitar `localhost`, loopback, link-local, multicast e faixas privadas
  (`10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`).
- Resolver DNS antes da conexão e revalidar o IP de destino para reduzir DNS rebinding.
- Timeout de conexão e resposta; máximo de 10 s por tentativa.
- Assinatura `HMAC-SHA256(secret, timestamp + "." + raw_body)` no header
  `X-Messaging-Signature`.
- Segredo gerado pela plataforma, exibido uma vez e armazenado cifrado.
- Rotação com janela de sobreposição; o consumidor deve aceitar o segredo anterior por até 24 h.
- Retentativa com backoff e jitter; após 8 falhas, `FAILED` e alerta.
- Deduplicação por `(endpointId, eventId)`; o consumidor também deve deduplicar por `id`.
- Endpoint `DISABLED` após falhas consecutivas configuráveis (proposta: 50) ou ação manual.

## 8. Rate limiting e abuso

| Camada | Regra |
| --- | --- |
| Vercel WAF / Firewall | limite por IP no webhook e na API (se disponível no plano) |
| Aplicação | organização 120 req/min; tenant 60 req/min; plataforma 60 req/min |
| Fila | concorrência limitada por consumidor; backoff respeita `Retry-After` |
| Meta | respeitar limites do número/portfólio; erro 80007/130429 → backoff |
| Corpo | 1 MB API interna; 3 MB webhook |

O rate limit da aplicação usa janela fixa de 60 s na tabela `rate_limit_counters`, com
incremento atômico no Postgres (`INSERT ... ON CONFLICT ... RETURNING`). A chave é
`organization:<id>`, `tenant:<organizationId>:<tenantId>` e `platform`. Ao exceder, a resposta
é `429` com `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining` e `RateLimit-Reset`. Se o
contador estiver indisponível, a API **falha aberta** e registra o erro, para não derrubar o
serviço por causa do limitador.

Proteções adicionais:

- Rejeitar destinatários repetidos em rajada curta (possível loop do chamador).
- Alerta quando um tenant ultrapassa 3× a média histórica.
- Circuit breaker por conexão após N falhas de token (evita tempestade de 401).

## 9. Privacidade e LGPD

### 9.1 Papéis

- O **consumidor** é o controlador dos dados dos seus titulares.
- O **Messaging** atua como operador/suboperador, tratando dados apenas para prestar o serviço.
- O contrato de tratamento deve definir instruções, retenção, suboperadores e transferência
  internacional.
- A política de retenção e privacidade pertence ao Messaging, mas deve caber no contrato do
  consumidor.

### 9.2 Dados tratados

| Dado | Classificação | Finalidade |
| --- | --- | --- |
| Telefone do destinatário | Pessoal | entrega da mensagem |
| Nome e variáveis do template | Pessoal | conteúdo transacional |
| Texto de mensagem recebida | Pessoal | **não persistido**; classificação em memória — [ADR-0015](../adr/0015-sem-conteudo-inbound.md) |
| Token Meta | Segredo de negócio | envio em nome do tenant |
| `organizationId` / `tenantId` | Identificador | isolamento |

### 9.3 Princípios aplicados

- **Minimização:** só persiste o necessário; `requestSummary` guarda metadados, não valores.
- **Finalidade:** mensagens transacionais; marketing está fora do MVP.
- **Retenção:** prazos da seção 9 do [domain-model](domain-model.md#9-retenção-e-privacidade).
- **Segurança:** TLS, criptografia de segredos, acesso restrito, log mascarado.
- **Transparência:** o consumidor informa o titular sobre o uso do WhatsApp; opt-out via STOP.
- **Direitos do titular:** procedimento de exportação/exclusão por tenant, acionado pelo
  consumidor.
- **Suboperadores:** Meta, Vercel e Neon devem constar no inventário de subprocessadores.
- **Transferência internacional:** região escolhida (ver [ADR-0012](../adr/0012-regiao-e-residencia.md))
  deve ser avaliada pelo jurídico.

### 9.4 Mascaramento

```text
+5511998765432  ->  +5511*****5432
```

Telefone completo só em: payload persistido, chamada à Meta e resposta autorizada ao consumidor.
Logs, Sentry e métricas usam hash ou máscara.

## 10. Auditoria

Eventos auditáveis (append-only):

- criação/alteração de status de organização e tenant;
- emissão, rotação e revogação de credencial;
- sessão de signup criada/concluída/falha;
- conexão criada, sincronizada, desconectada, token renovado;
- template criado/alterado/status;
- endpoint de webhook criado, alterado, desabilitado;
- reprocessamento manual;
- entrega de evento falha/retentativa.

Campos mínimos: `actor` (`platform`, `organization:{id}`), `organizationId`, `tenantId?`,
`action`, `resource`, `result`, `requestId`, `timestamp`. Nunca incluir token, code, PIN ou
telefone completo.

## 11. Resposta a incidentes

| Cenário | Ação imediata | Prazo |
| --- | --- | --- |
| Token Meta vazado | revogar no app Meta, rotacionar, desconectar conexões afetadas | 1h |
| Credencial de organização vazada | revogar `keyId`, emitir nova, notificar consumidor | 1h |
| Segredo de plataforma vazado | rotacionar `PLATFORM_SECRET`, invalidar chave antiga | 1h |
| Webhook forjado | bloquear origem, revisar logs, confirmar assinatura | 1h |
| Vazamento de PII | conter, avaliar titulares, notificar conforme LGPD | 24h (avaliação) |
| Envio em massa indevido | pausar tenant, cancelar fila, investigar credencial | imediato |
| Endpoint de webhook comprometido | desabilitar endpoint, rotacionar segredo | imediato |
| Banco comprometido | rotacionar credenciais, restaurar branch, forensic | imediato |

Runbook detalhado entra na fase 6 do roadmap. Contato de plantão e canal de incidente devem ser
definidos antes do piloto.

## 12. Checklist de segurança do MVP

- [ ] HMAC validado em todos os endpoints `/v1/*`, com separação platform/organization.
- [ ] Webhook da Meta valida assinatura sobre corpo bruto.
- [ ] Webhooks de saída assinados e URLs validadas contra SSRF.
- [ ] `Idempotency-Key` obrigatório em `POST /messages` e `POST /scheduled-messages`.
- [ ] Conteúdo inbound não é persistido (teste de payload sanitizado).
- [ ] Nenhum segredo em log, fila ou resposta após a criação (teste de redaction).
- [ ] Tokens Meta e credenciais cifrados com envelope encryption.
- [ ] Teste de IDOR cross-organization e cross-tenant em todos os recursos.
- [x] Rate limit por organização/tenant e body limit.
- [ ] Dependências auditadas no CI (`yarn audit` ou equivalente).
- [ ] Preview usa credenciais de teste.
- [ ] Backup/PITR do Neon habilitado e restore testado.
- [ ] Política de retenção implementada por cron.
- [ ] Contato e runbook de incidente publicados.
