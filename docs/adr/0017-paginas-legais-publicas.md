# ADR-0017 — Páginas legais públicas no serviço API-only

- **Status:** proposta
- **Data:** 2026-12-06

## Contexto

O `vellute-messaging` nasceu API-only (ADR-0001). Para publicar o aplicativo na Meta e operar como
Tech Provider é obrigatório informar URLs públicas de **Política de Privacidade**, **Termos de
Serviço** e **instruções de exclusão de dados**. A Meta aceita apontar para a seção relevante de
uma política, mas o conteúdo precisa existir em URL pública, sem login e sem geobloqueio.

As páginas do produto Vellute descrevem o SaaS de clínicas. O Messaging trata outros dados
(mensagens, números de destinatários, conexões de WhatsApp, credenciais da Meta) e tem regras
próprias de retenção, suboperadores e papéis LGPD. Reutilizar os textos do Vellute criaria
divergência entre o que o revisor lê e o que o serviço faz.

## Decisão

Hospedar no próprio serviço três páginas estáticas, públicas e sem autenticação:

| Rota | Conteúdo |
| --- | --- |
| `/termos` | Termos de uso do serviço B2B |
| `/privacidade` | Política de privacidade e papéis LGPD |
| `/exclusao-de-dados` | Instruções de exclusão e retenção |

Restrições:

- conteúdo **estático** (sem banco, sem sessão, sem segredo);
- nenhum estado de UI além de navegação entre as páginas;
- sem `NEXT_PUBLIC_*`, sem analytics e sem cookies;
- texto em pt-BR, identificadores técnicos em inglês;
- a URL de exclusão de dados é a página dedicada, não uma âncora.

A exceção ao modelo API-only fica limitada a essas rotas e à documentação em `/docs`. Nenhuma
outra interface de produto é hospedada aqui.

## Consequências

**Positivas**

- publica o app na Meta sem depender do produto Vellute;
- textos fiéis ao que o serviço faz (retenção de 12 meses, webhook 30 dias, sem conteúdo
  inbound, modelo `DIRECT`);
- `next build` gera as páginas como estáticas, com custo desprezível.

**Negativas**

- o serviço deixa de ser estritamente API-only;
- exige deploy público e domínio para servir as páginas à Meta;
- conteúdo legal passa a ter ciclo de revisão próprio.

**Mitigações**

- manter as páginas fora de `src/core`, sem dependências de domínio;
- revisar os textos quando mudar retenção, suboperador ou modelo de cobrança;
- congelar o escopo: qualquer nova página exige nova decisão.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Usar as páginas do Vellute | descrevem outro produto e outro tratamento de dados |
| Hospedar em site separado | mais um deploy e domínio para manter |
| Apenas âncora na política | válido para a Meta, mas frágil na revisão e no suporte |
| Não publicar | bloqueia o App Review e a publicação do app |

## Referências

- [ADR-0001 — Next.js Route Handlers](0001-nextjs-route-handlers.md)
- [ADR-0012 — Região e residência](0012-regiao-e-residencia.md)
- [ADR-0015 — Sem conteúdo inbound](0015-sem-conteudo-inbound.md)
- [Segurança](../architecture/security.md)
