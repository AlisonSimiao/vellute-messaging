# ADR-0013 — Independência do produto e agnosticismo ao consumidor

- **Status:** proposta (princípio fundador)
- **Data:** 2026-12-06
- **Decisores:** engenharia e produto

## Contexto

O `vellute-messaging` nasce para atender o Vellute, mas é um serviço separado com banco,
deploy, domínio e credenciais próprios. O risco é o desenho interno absorver conceitos do
primeiro consumidor (`Clinic`, `Patient`, `Appointment`, `Professional`, `Asaas`) e virar um
módulo do Vellute com aparência de serviço.

Isso impediria:

- atender outros SaaS sem reescrever o domínio;
- evoluir o canal sem acoplar ao produto de clínicas;
- raciocinar sobre tenancy, billing e retenção como produto;
- testar o Messaging sem simular o Vellute.

## Decisão

O Messaging é um **produto independente e agnóstico ao consumidor**.

1. O Vellute é o **primeiro consumidor**, não a fonte do modelo.
2. O domínio conhece apenas conceitos genéricos:
   `Organization`, `Tenant`, `Connection`, `Template`, `Message`, `Contact`, `WebhookEndpoint`.
3. Nenhuma entidade, campo, enum ou regra menciona clínica, paciente, agendamento,
   profissional ou Asaas.
4. A integração é HTTP autenticado; o consumidor traduz o próprio domínio para o contrato.
5. O Messaging não acessa banco, fila ou storage do consumidor.
6. Requisitos do primeiro consumidor podem priorizar capacidades, mas não criar exceções
   estruturais. Exemplo: “o Vellute precisa de lembrete de consulta” vira “o consumidor precisa
   enviar um template com variáveis e agendar”; não vira `AppointmentReminder`.
7. Nomes públicos usam `organizationId`/`tenantId`; IDs do consumidor entram apenas como
   `externalId` opaco, quando necessário para correlação.

### Regras de aceitação

- Um novo consumidor consegue operar com a mesma API, sem mudança de código.
- Um teste de contrato do Messaging não importa nada do Vellute.
- Um `grep` por termos do Vellute no código de domínio deve retornar zero.
- ADRs e OpenAPI não usam `clinicId`, `patientId` ou `appointmentId` como conceitos.

## Consequências

**Positivas**

- produto reutilizável e vendável para outros SaaS;
- domínio menor e mais coeso;
- testes independentes;
- evolução de billing e retenção como decisões próprias.

**Negativas**

- o consumidor precisa manter o mapeamento `clinicId ↔ tenantId`;
- algumas conveniências específicas do Vellute ficam no Vellute;
- onboarding de um novo consumidor exige provisionamento de organização e credencial.

**Mitigações**

- SDK/cliente HTTP no consumidor, com mapeamento explícito;
- documentação de integração separada da documentação de domínio;
- contratos versionados e testes de contrato.

## Alternativas

| Alternativa | Motivo da rejeição |
| --- | --- |
| Módulo dentro do monólito Vellute | não isola credenciais, webhooks e escala |
| Serviço específico para clínicas | impede reuso e acopla o domínio |
| API genérica sem tenancy | impossível isolar clientes |
| Copiar o modelo do Vellute e “generalizar depois” | dívida estrutural difícil de reverter |

## Referências

- [Visão de arquitetura](../architecture/overview.md)
- [Modelo de domínio](../architecture/domain-model.md)
- [ADR-0006 — Organization e Tenant](0006-tenant-isolation.md)
