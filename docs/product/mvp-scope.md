# Escopo do MVP — vellute-messaging

**Versão:** 0.6 (produto independente, Meta `DIRECT`, pré-pago pós-MVP)
**Data:** 2026-12-06
**Status:** aguardando aprovação

## 1. Contexto

O `vellute-messaging` é uma plataforma de mensagens transacionais via **WhatsApp Business
Platform (Meta Cloud API)**. O Vellute é o **primeiro consumidor**, mas o produto é desenhado
para atender qualquer SaaS ou operação que precise enviar notificações confiáveis por WhatsApp.

Integrar a Meta Cloud API dentro de um produto de negócio traz:

- credenciais e tokens de longa duração por conta WhatsApp;
- webhooks públicos com verificação, deduplicação e retentativa;
- envio assíncrono, limites de taxa e qualidade de número;
- ciclo de vida de templates e aprovação da Meta;
- consentimento, opt-out e retenção de dados específicos do canal.

Por isso o canal é extraído para um serviço independente, com banco, deploy, domínio,
credenciais e política de retenção próprios.

## 2. Objetivo do MVP

Permitir que uma **organização** provisione **tenants**, conecte o WhatsApp Business de cada
tenant por Embedded Signup e envie notificações transacionais por template aprovado, com
acompanhamento de status, isolamento entre tenants, histórico auditável e entrega de eventos
assinados ao consumidor.

### Objetivos mensuráveis

| Objetivo | Métrica | Meta do MVP |
| --- | --- | --- |
| Confiabilidade de envio | requisições aceitas que chegam a `sent` | ≥ 99% (excluindo erro de negócio) |
| Latência de envio | p95 entre `POST /messages` e chamada à Meta | ≤ 10 s |
| Latência de status | p95 entre webhook da Meta e status persistido | ≤ 5 s |
| Latência de evento | p95 entre status persistido e entrega ao consumidor | ≤ 30 s |
| Isolamento | vazamento cross-organization/cross-tenant em testes | 0 |
| Onboarding | operador conclui Embedded Signup | ≥ 80% dos que iniciam |
| Rastreabilidade | mensagens com histórico de tentativas e eventos | 100% |

## 3. Personas

| Persona | Necessidade |
| --- | --- |
| **Engenharia do consumidor** | integrar por API estável, idempotente e observável |
| **Operador do tenant** | conectar o WhatsApp sem suporte técnico e sem compartilhar senha |
| **Destinatário** | receber mensagem útil, no número certo, com opção de parar |
| **Operação da plataforma** | diagnosticar falhas, rotacionar credenciais e agir sem acessar dados alheios |
| **Suporte do consumidor** | rastrear por `messageId`, status e código de erro da Meta |

## 4. Jornadas principais

### J1 — Provisionar organização e tenant

1. A operação da plataforma cria a organização e emite a primeira credencial.
2. O consumidor recebe `keyId` + `secret` por canal seguro e guarda no próprio cofre.
3. O consumidor cria/atualiza um tenant informando `externalId` e `name`.
4. O Messaging devolve `tenantId` (UUID) e mantém o mapeamento opaco.

### J2 — Conectar WhatsApp do tenant

1. O operador do tenant abre a tela de conexão no produto do consumidor.
2. O consumidor solicita uma sessão de Embedded Signup.
3. O front-end abre o Facebook Login for Business com o `config_id` retornado.
4. O operador escolhe/cria a conta WhatsApp Business, verifica o número e conclui.
5. O front-end entrega ao consumidor `code`, `waba_id`, `phone_number_id` e `business_id`.
6. O consumidor repassa ao Messaging; o serviço troca o code por token, assina o app na WABA,
   registra o número com PIN e persiste a conexão criptografada.
7. Status fica `CONNECTED`; o operador é orientado a cadastrar o meio de pagamento na Meta
   (modelo Tech Provider).

### J3 — Enviar notificação transacional

1. O consumidor decide enviar (regra de produto, preferência do titular, antecedência).
2. O consumidor chama `POST /v1/tenants/{tenantId}/messages` com template, variáveis e
   `Idempotency-Key`.
3. O Messaging valida tenant, conexão, template aprovado, consentimento e normaliza o telefone.
4. A mensagem é persistida como `QUEUED` e publicada na fila.
5. O worker chama a Cloud API, grava tentativa e marca `SENT` ou `FAILED`.
6. Webhooks da Meta atualizam `DELIVERED`, `READ` ou erro posterior.
7. O consumidor consulta status por `messageId` ou recebe `message.status_updated`.

### J4 — Destinatário responde STOP

1. A Meta entrega webhook de mensagem recebida.
2. O Messaging valida assinatura, persiste o evento bruto e processa de forma idempotente.
3. Se a mensagem for opt-out, o contato fica `OPTED_OUT` para o tenant.
4. Envios seguintes são rejeitados com `recipient_opted_out`, salvo reativação explícita
   registrada pelo consumidor com auditoria.

### J5 — Falha e reprocessamento

1. A Meta retorna erro transitório (rate limit, 5xx).
2. A tentativa é registrada; a mensagem volta para `QUEUED` com backoff.
3. Após o limite de tentativas, a mensagem fica `FAILED` com código e título da Meta.
4. O sweep detecta mensagens presas: reenfileira `QUEUED` e reconcilia `DISPATCHING`.

## 5. Escopo funcional

### 5.1 Organizações, tenants e credenciais

- **FR-01** Criar organização de forma idempotente por `externalId` (rota administrativa).
- **FR-02** Emitir, rotacionar e revogar credencial de API por organização, com duas chaves
  ativas durante a rotação.
- **FR-03** Criar/atualizar tenant de forma idempotente por `externalId`, sempre escopado à
  organização da credencial.
- **FR-04** Bloquear requisições de organização ou tenant inativo/suspenso.

### 5.2 Conexão WhatsApp

- **FR-05** Criar sessão de Embedded Signup v4 com `state` assinado e curta duração.
- **FR-06** Concluir onboarding: trocar code, assinar app na WABA, registrar número com PIN.
- **FR-07** Persistir `waba_id`, `phone_number_id`, `business_id`, token criptografado e metadados.
- **FR-08** Consultar e sincronizar status da conexão (qualidade, limite de mensagens).
- **FR-09** Desconectar conexão (parar envios, preservar histórico).
- **FR-10** Reprocessar registro do número quando o PIN falhar.

### 5.3 Templates

- **FR-11** Sincronizar templates da WABA (nome, idioma, categoria, status, componentes).
- **FR-12** Criar template utilitário a partir de definição validada.
- **FR-13** Editar/excluir template permitido pela Meta.
- **FR-14** Refletir mudanças de status vindas de webhook (`APPROVED`, `REJECTED`, `PAUSED`).
- **FR-15** Recusar envio com template não aprovado, idioma inexistente ou variáveis divergentes.

### 5.4 Envio

- **FR-16** Enviar template com variáveis nomeadas ou posicionais.
- **FR-17** Texto livre (mesmo dentro da janela de 24h) está fora do MVP; entra na fase 2.
- **FR-18** Aceitar `Idempotency-Key` e devolver a mesma resposta em repetição.
- **FR-19** Validar e normalizar destinatário em E.164.
- **FR-20** Respeitar opt-out do contato.
- **FR-21** Processar envio de forma assíncrona, com retentativa e backoff.
- **FR-22** Registrar cada tentativa com request sanitizado, resposta, código e duração.
- **FR-23** Consultar mensagem por id e listar com filtros/paginação por cursor.
- **FR-24** Cancelar mensagem ainda não despachada.

### 5.5 Agendamento

- **FR-25** Agendar mensagem para data futura (inclusive > 7 dias).
- **FR-26** Cancelar agendamento pendente.
- **FR-27** Sweep periódico enfileira agendamentos vencidos e recupera mensagens presas.

### 5.6 Webhooks da Meta

- **FR-28** Responder ao desafio `GET` de verificação da Meta.
- **FR-29** Validar `X-Hub-Signature-256` sobre o corpo bruto.
- **FR-30** Persistir evento bruto com chave de deduplicação antes de processar.
- **FR-31** Processar status de mensagem de forma monotônica (nunca regredir).
- **FR-32** Processar atualização de template, conta e qualidade do número.
- **FR-33** Processar mensagens recebidas para opt-out e janela de atendimento.

### 5.7 Entrega de eventos ao consumidor

- **FR-34** Cadastrar, listar, atualizar e desabilitar endpoints de webhook por organização.
- **FR-35** Entregar eventos assinados (`message.status_updated`, `template.status_updated`,
  `connection.status_updated`, `webhook.test`) com retentativa e backoff.
- **FR-36** Desabilitar endpoint após falhas consecutivas configuráveis e permitir reativação.
- **FR-37** Expor histórico de entregas e permitir reenvio manual de uma entrega `FAILED`.

### 5.8 Operação

- **FR-38** Health check com versão e conectividade de banco.
- **FR-39** Logs estruturados com `requestId`, `organizationId`, `tenantId`, `messageId` e `wamid`.
- **FR-40** Painel/alerta para falha de envio, atraso de webhook, fila parada e entrega falha.
- **FR-41** Script de reprocessamento manual de mensagem/evento.
- **FR-42** Job de retenção e expiração de chaves de idempotência.

## 6. Fora de escopo do MVP

| Item | Motivo |
| --- | --- |
| Chat bidirecional / inbox de atendimento | produto distinto; exige histórico de conversa, conteúdo inbound e atribuição |
| Histórico de conversa e conteúdo recebido | decisão de não persistir conteúdo inbound — [ADR-0015](../adr/0015-sem-conteudo-inbound.md) |
| Texto livre fora de template (mesmo dentro da janela de 24h) | MVP é 100% template; texto livre exige outra máquina de estados |
| Envio de mídia (imagem, áudio, documento) | aumenta superfície de storage, vírus e limites; fase 2 |
| Campanhas de marketing e segmentação | categoria/template/preço diferentes; não é transacional |
| Integração de meio de pagamento, nota fiscal e assinatura | recarga no MVP é administrativa; cobrança online fica para depois |
| Carteira de créditos, ledger e bloqueio por saldo | modelo definido na [ADR-0016](../adr/0016-cobranca-pre-paga.md), mas implementação fica para pós-MVP |
| Multi-canal (SMS, e-mail, push) | o serviço nasce WhatsApp-only, atrás de porta de provedor |
| Fluxos interativos (botões, listas, flows) | fase 2 |
| Roteamento por múltiplos números com fallback | MVP usa conexão padrão por organização (ADR-0018) |
| Portal próprio do tenant | onboarding acontece no produto do consumidor |
| Data warehouse / BI | fora do escopo de fundação |
| Rate limiting distribuído sofisticado | MVP usa limites por organização/tenant + limites da Meta |
| Retenção legal configurável por tenant | política única no MVP, revisada com jurídico |

## 7. Requisitos não funcionais

| Categoria | Requisito |
| --- | --- |
| Disponibilidade | 99,9% mensal para a API; webhook não pode derrubar envio |
| Latência | p95 API de aceite ≤ 300 ms; envio ≤ 10 s |
| Escala | 50 tenants e 100 mil mensagens/mês no piloto; projeto para 1 milhão/mês |
| Isolamento | toda leitura/escrita escopada por organização/tenant; teste automatizado |
| Segurança | TLS 1.2+, HMAC por organização, segredos cifrados, sem PII em log |
| Idempotência | envio, webhook e entrega de evento seguros a duplicata |
| Observabilidade | sucesso, latência, fila, erros por código Meta, idade do evento |
| Resiliência | at-least-once na fila + estado no banco como fonte da verdade |
| Privacidade | minimização de PII, retenção definida, atendimento a LGPD |
| Manutenibilidade | módulos coesos, interfaces pequenas, testes co-localizados |

## 8. Premissas

1. O número é do **Vellute** e é compartilhado por todas as clínicas (tenants) da organização
   ([ADR-0018](../adr/0018-numero-unico-do-vellute.md)); o Messaging atua como **Tech Provider**
   (`DIRECT`) e o Vellute paga a Meta, repassando o custo no seu preço por clínica.
2. O `externalId` do tenant é definido pelo consumidor e é imutável.
3. O Vellute opera **uma organização com um tenant por clínica**; o mapeamento
   `clinicId → tenantId` fica no adaptador do Vellute e não existe no domínio do Messaging.
4. Uma conexão ativa por organização no MVP; o modelo suporta N conexões por organização
   (ADR-0018). O opt-out (STOP) é global por número.
5. O consumidor afirma o consentimento de comunicação; o Messaging mantém o opt-out de canal
   (STOP) e a supressão.
6. Templates serão utilitários e aprovados pela Meta antes do envio.
7. O time aceita Vercel Queues em **beta** com mitigação por porta de fila substituível.
8. O plano Vercel permitirá cron por minuto (Pro ou superior).
9. A Meta exige Business Verification e App Review antes de onboardar clientes reais em escala.
10. O modelo comercial é **pré-pago por tenant** (definido na [ADR-0016](../adr/0016-cobranca-pre-paga.md)),
    mas a **implementação de carteira/ledger fica fora do MVP**; a cobrança do piloto é
    operacional/contratual, sem bloqueio por saldo no produto.
11. O Messaging **não persiste conteúdo inbound**; apenas classificação, opt-out e metadados.

## 9. Dependências externas e caminho crítico

| Dependência | Impacto | Quando iniciar |
| --- | --- | --- |
| Business Verification da Meta | desbloqueia limites e App Review | dia 1 |
| App Review (advanced access) | obrigatório para produção | dia 1 (paralelo) |
| Verificação de acesso / Tech Provider | limites de onboarding | após App Review |
| Método de pagamento por tenant | envio real | onboarding |
| Template aprovado | primeiro envio | fase 3 |
| Domínio HTTPS estável | webhook, Embedded Signup e eventos | fase 1 |

O prazo de App Review não é garantido (média histórica ~24h, mas pode variar). O roadmap trata
essa dependência como risco de cronograma, não como tarefa de engenharia.

## 10. Critérios de aceite do MVP

O MVP é considerado concluído quando:

1. Uma organização é criada e recebe credencial que só é exibida uma vez.
2. Um tenant é provisionado de forma idempotente e isolado por organização.
3. Um tenant de teste conclui Embedded Signup v4 e fica `CONNECTED`.
4. Um template utilitário é criado, aprovado e sincronizado.
5. `POST /messages` com `Idempotency-Key` retorna `202` e não duplica em repetição.
6. A mensagem chega ao destino e o status evolui até `DELIVERED`/`READ` via webhook.
7. Erro permanente da Meta gera `FAILED` com código e mensagem legíveis.
8. Erro transitório gera nova tentativa com backoff e registro.
9. Webhook duplicado ou fora de ordem não corrompe o status.
10. STOP do destinatário bloqueia envios seguintes.
11. Agendamento para 30 dias é enfileirado na hora correta.
12. Evento `message.status_updated` chega assinado ao endpoint do consumidor e é deduplicável.
13. Teste de isolamento prova que tenant A não lê/escreve dados de B nem de outra organização.
14. Logs permitem rastrear uma mensagem de ponta a ponta sem expor telefone completo.
15. Runbook cobre rotação de token, reprocessamento e incidente de webhook.
16. Nenhum texto ou mídia inbound é persistido; STOP continua bloqueando envios.

## 11. Riscos de escopo

| Risco | Efeito | Mitigação |
| --- | --- | --- |
| Confundir "preferência de notificação" com "opt-out de canal" | bloqueio indevido ou envio irregular | separar responsabilidades no contrato |
| Assumir que créditos do consumidor cobrem a Meta | cobrança inesperada para o tenant | `DIRECT` deixa claro que a Meta é paga pelo titular da WABA |
| Vercel Queues beta mudar | retrabalho | porta `QueuePort` + adapter fino |
| Exigir chat no MVP | explosão de escopo | inbox explicitamente fora |
| Ignorar janela de 24h | mensagens recusadas | templates para tudo que é iniciado pelo negócio |
| Limite de mensagens do portfólio | envios bloqueados em pico | monitorar limite/qualidade e orientar scaling |
| Webhook do consumidor indisponível | eventos atrasados | retry, `FAILED` visível e pull como fallback |

## 12. Glossário

| Termo | Definição |
| --- | --- |
| **Organization** | contratante da plataforma; dona de credenciais e endpoints de webhook |
| **Tenant** | unidade isolada de negócio dentro de uma organização |
| **Conexão** | vínculo entre tenant e uma conta WhatsApp Business + número |
| **WABA / Messaging account** | conta WhatsApp Business na Meta; `waba_id` é o identificador |
| **Phone number ID** | identificador do número usado na Cloud API |
| **Template** | mensagem pré-aprovada pela Meta, obrigatória para início de conversa |
| **CSW** | customer service window: 24h após a última mensagem do destinatário |
| **Opt-in / opt-out** | consentimento e revogação de receber mensagens naquele canal |
| **wamid** | id da mensagem atribuído pela Meta |
| **Tech Provider** | modelo em que o parceiro integra clientes, mas cada cliente paga a Meta |
| **Crédito** | unidade pré-paga consumida por mensagem aceita (pós-MVP) |
| **Carteira** | `CreditWallet` de um tenant, com `balance`, `reserved` e `available` (pós-MVP) |
| **Ledger** | registro append-only de recarga, reserva, liquidação, liberação e ajuste (pós-MVP) |
