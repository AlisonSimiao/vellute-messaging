# ADR-0011 — Ciclo de vida de templates espelhado da Meta

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

Mensagens iniciadas pelo negócio exigem template aprovado. A Meta é a fonte de verdade da
aprovação, categoria e status; o Vellute precisa consultar e enviar sem falar com a Meta.
Templates podem ser pausados ou desabilitados por qualidade/política, e o envio precisa parar.

## Decisão

O Messaging mantém um **espelho local** de templates por conexão:

- criação/edição local envia à Meta e persiste `PENDING`;
- `GET`/sync importa nome, idioma, categoria, componentes e status;
- webhook `message_template_status_update` atualiza o status;
- envio só aceita `APPROVED` e `category = UTILITY`;
- variáveis são validadas contra os componentes persistidos;
- `PAUSED`/`DISABLED`/`REJECTED`/`DELETED` bloqueiam envio com erro acionável.

O Vellute referencia template por `name` + `language` (ou `templateId` retornado), nunca por
ID da Meta.

## Consequências

**Positivas**

- envio não depende de latência da Meta;
- UI do Vellute consulta status local;
- validação de variáveis antes de gastar chamada;
- histórico de rejeição/pausa.

**Negativas**

- espelho pode divergir temporariamente;
- sync e webhook precisam cobrir todos os estados;
- criação de template é uma operação assíncrona de aprovação.

**Mitigações**

- sync horário no cron de reconciliação;
- webhook como caminho principal;
- alerta para template `APPROVED` ausente ou divergente;
- validação dupla: local + erro da Meta.

## Escopo do MVP

- Apenas categoria `UTILITY`.
- Sem mídia no header (texto apenas).
- Sem botões interativos além dos suportados pelo template utilitário.
- Sem marketing, autenticação ou flows.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Consultar a Meta a cada envio | latência, rate limit e acoplamento |
| Não espelhar status | envios falham sem explicação |
| Deixar o Vellute criar template direto na Meta | viola a fronteira e expõe credenciais |

## Referências

- [Modelo de domínio](../architecture/domain-model.md#35-template)
- [OpenAPI](../api/openapi.yaml)
