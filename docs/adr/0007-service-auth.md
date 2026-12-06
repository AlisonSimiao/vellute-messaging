# ADR-0007 — Autenticação por organização com HMAC

- **Status:** proposta (revisa a versão anterior)
- **Data:** 2026-12-06

## Contexto

O Messaging é uma plataforma multi-consumidor. Uma credencial global única faria qualquer
consumidor personificar todos os outros. É preciso autenticar o consumidor, autorizar o acesso
ao tenant e permitir rotação/revogação sem downtime. O cliente é servidor-a-servidor.

## Decisão

### Dois níveis de credencial

| Nível | Onde vive | Uso |
| --- | --- | --- |
| **Platform admin** | env Sensitive (`PLATFORM_KEY_ID`, `PLATFORM_SECRET`) | criar organização, emitir/revogar credenciais |
| **Organization** | tabela `ApiCredential` | operar tenants, conexões, mensagens e webhooks |

A credencial de organização é emitida pelo admin, exibida **uma única vez** e armazenada
cifrada (envelope encryption). O consumidor guarda o segredo no próprio cofre.

### Assinatura

```text
canonical =
  METHOD \n
  PATH_WITH_QUERY \n
  TIMESTAMP \n
  NONCE \n
  IDEMPOTENCY_KEY_OR_DASH \n
  HEX_SHA256(RAW_BODY)

signature = "v1=" + hex(HMAC_SHA256(secret, canonical))
```

Cabeçalhos: `X-Messaging-Key-Id`, `X-Messaging-Timestamp`, `X-Messaging-Nonce`,
`X-Messaging-Signature`.

### Middleware

1. Resolve `keyId` para a credencial (platform ou organização).
2. Rejeita timestamp fora de ±300 s.
3. Descriptografa o segredo e compara a assinatura em tempo constante.
4. Rejeita credencial `REVOKED`/expirada ou organização suspensa.
5. Para rotas de tenant, carrega o tenant e exige `tenant.organizationId == credential.organizationId`.
6. Para rotas admin, exige credencial de plataforma.
7. Registra `lastUsedAt` de forma amostrada (não a cada request).

### Rotação e revogação

- Duas credenciais ativas por organização durante a janela de rotação.
- Revogação imediata por `keyId`; cache de credencial com TTL curto (≤60 s) ou sem cache.
- Segredo com ≥ 32 bytes aleatórios.
- `Idempotency-Key` entra na assinatura para impedir troca em replay.
- Não há store de nonce no MVP; `POST` é idempotente ou protegido por unique constraint.

## Consequências

**Positivas**

- isolamento real entre consumidores;
- rotação e revogação sem afetar outros;
- autorização por organização e tenant;
- base para rate limit e auditoria por consumidor.

**Negativas**

- mais uma tabela e um fluxo de provisionamento;
- lookup de credencial por request (mitigável com cache curto);
- o consumidor precisa implementar assinatura e guardar segredo;
- admin precisa de processo operacional.

**Mitigações**

- SDK/cliente compartilhado;
- cache em memória com invalidação por TTL curto;
- runbook de emissão/revogação;
- alertas de 401 e uso anômalo.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Chave global em env | um vazamento compromete todos os consumidores |
| Bearer token por org | sem integridade de corpo e replay limitado |
| OAuth2 client credentials | servidor de autorização e introspecção no MVP |
| mTLS | certificados e renovação; fase 2 |

## Referências

- [Segurança](../architecture/security.md)
- [OpenAPI](../api/openapi.yaml)
- [ADR-0008 — Criptografia de credenciais](0008-credential-encryption.md)
