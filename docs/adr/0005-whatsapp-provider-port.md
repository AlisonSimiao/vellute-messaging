# ADR-0005 — Porta de provedor WhatsApp

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

O MVP usa Meta Cloud API diretamente. Porém:

- a Meta muda versões, campos e fluxos de onboarding com frequência;
- um BSP (Business Solution Provider) pode ser necessário para faturamento/linha de crédito;
- o produto pode querer múltiplos canais no futuro;
- testes precisam de um provedor falso determinístico.

Se o domínio chamar `fetch` da Graph API diretamente, cada mudança vaza para casos de uso.

## Decisão

Definir uma interface pequena `WhatsAppProvider` em `application/ports`, com um adapter
`MetaCloudApiProvider` em `infrastructure/adapters`:

```ts
interface WhatsAppProvider {
  exchangeCode(input: ExchangeCodeInput): Promise<ProviderCredentials>
  subscribeApp(input: { wabaId: string; accessToken: string }): Promise<void>
  registerNumber(input: { phoneNumberId: string; pin: string; accessToken: string }): Promise<void>
  sendMessage(input: SendMessageInput): Promise<SendMessageResult>
  listTemplates(input: { wabaId: string; accessToken: string }): Promise<ProviderTemplate[]>
  getConnectionInfo(input: { phoneNumberId: string; accessToken: string }): Promise<ConnectionInfo>
}
```

Regras:

- erros do provedor são normalizados em `ProviderError` com `kind`
  (`TRANSIENT`, `PERMANENT`, `AUTH`, `RATE_LIMIT`, `UNKNOWN`), `code`, `title` e `retryAfter`;
- o domínio nunca conhece `wamid`, HTTP status ou JSON da Meta;
- o adapter é o único lugar com URL/versão da Graph API;
- um `FakeWhatsAppProvider` é usado em testes de integração.

## Consequências

**Positivas**

- troca de BSP/versão isolada;
- testes sem rede;
- erros consistentes;
- contrato explícito do que o domínio precisa.

**Negativas**

- uma camada a mais;
- risco de a interface ficar genérica demais;
- funcionalidades específicas da Meta exigem extensão da porta.

**Mitigações**

- manter a interface pequena e orientada a casos de uso reais;
- não criar abstração para mídia/flows antes de existir caso de uso;
- documentar decisões específicas da Meta no adapter.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Chamar Graph API direto nos use cases | acoplamento e testes frágeis |
| SDK oficial da Meta | adiciona dependência e ainda exige normalização |
| Interface genérica de "canal" | overengineering no MVP |

## Referências

- [Visão de arquitetura](../architecture/overview.md)
- [Modelo de domínio](../architecture/domain-model.md)
