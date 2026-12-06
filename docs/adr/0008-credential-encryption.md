# ADR-0008 — Criptografia de credenciais Meta

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

Cada conexão recebe um token de acesso à WABA após o Embedded Signup. Esse token permite enviar
mensagens em nome do tenant e deve ser tratado como segredo de alto valor. O banco guarda
tokens de vários tenants; um dump comprometido não pode expor tokens em claro.

## Decisão

**Envelope encryption com AES-256-GCM**:

```text
DEK = random(32)
ciphertext = AES-256-GCM(DEK, token)
wrappedDEK = AES-256-GCM(KEK, DEK)
persistido = { v, keyId, wrappedDEK, iv, tag, ciphertext }
```

- `KEK` em Vercel Sensitive Env ou KMS gerenciado, conforme disponibilidade do plano.
- `DEK` único por token.
- Descriptografia apenas no consumidor de envio, em memória.
- `keyId` permite rotação: nova KEK rewrappa DEKs sem reencriptar tokens.
- Token nunca entra em log, fila, resposta, Sentry ou mensagem de erro.

## Consequências

**Positivas**

- dump do banco não expõe tokens;
- rotação de chave barata;
- isolamento por registro (um DEK por token);
- compatível com KMS futuro.

**Negativas**

- complexidade de implementação e teste;
- perda da KEK torna tokens irrecuperáveis;
- decrypt adiciona latência mínima;
- exige gestão de backup da chave.

**Mitigações**

- teste unitário de encrypt/decrypt e rotação;
- backup da KEK em cofre com acesso restrito;
- alerta em falha de decrypt;
- reonboarding documentado como recuperação.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Texto claro no banco | inaceitável |
| Hash | impede uso do token |
| Criptografia simétrica direta com uma chave | rotação exige reencriptar tudo |
| Guardar token só em memória | não sobrevive a restart |
| Vault externo | mais um fornecedor e latência no MVP |

## Referências

- [Segurança](../architecture/security.md#42-envelope-encryption)
- [Infraestrutura](../architecture/infrastructure.md#10-backup-e-continuidade)
