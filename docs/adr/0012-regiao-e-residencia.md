# ADR-0012 — Região de deploy e residência de dados

- **Status:** aceita para o piloto — sujeita às salvaguardas contratuais e LGPD
- **Data:** 2026-12-06

## Contexto

O Messaging atende consumidores brasileiros e trata dados pessoais (telefone, nome, conteúdo
transacional). A latência ideal seria São Paulo (`gru1`). Porém:

- Vercel Queues está disponível em `iad1`, `fra1` e `sfo1` (não em `gru1`);
- a região do Neon é fixada na criação;
- a Meta é global;
- LGPD permite transferência internacional com base legal e salvaguardas, mas exige avaliação.

## Decisão

Concentrar tudo em **`iad1` (Vercel) + `aws-us-east-1` (Neon)**:

- menor latência entre função, fila e banco;
- suporte pleno a Queues;
- uma única região para simplificar observabilidade e custo.

## Consequências

**Positivas**

- arquitetura simples e suportada;
- latência função↔banco baixa;
- sem cross-region em filas;
- custo previsível.

**Negativas**

- latência maior para consumidores e titulares no Brasil;
- dados pessoais processados nos EUA;
- possível exigência contratual de residência no Brasil;
- migração de região depois é trabalhosa (Neon não muda in-place).

**Mitigações**

- medir latência real no piloto;
- documentar transferência internacional e suboperadores;
- se `gru1` passar a suportar Queues, reavaliar Vercel + Neon `sa-east-1`;
- manter o domínio independente de região.

## Alternativas

| Alternativa | Prós | Contras |
| --- | --- | --- |
| `gru1` + Neon `sa-east-1` | latência e residência no Brasil | sem Queues em `gru1`; exige fila externa |
| `fra1` + Neon `eu-central-1` | alternativa UE | ainda fora do Brasil; latência similar |
| `iad1` + Neon `sa-east-1` | dados no Brasil | cross-region em toda query |
| Worker dedicado em `gru1` + fila externa | residência | mais infra e custo |

## Critérios para revisitar

- Queues disponível em `gru1`;
- exigência contratual/jurídica de residência;
- latência p95 percebida pelos consumidores > 500 ms por causa da região;
- volume que justifique infraestrutura dedicada.

## Referências

- [Infraestrutura](../architecture/infrastructure.md#2-regiões)
- [Segurança](../architecture/security.md#9-privacidade-e-lgpd)
