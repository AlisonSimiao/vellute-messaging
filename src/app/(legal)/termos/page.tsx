import type { Metadata } from "next";
import Link from "next/link";
import styles from "../legal.module.css";

export const metadata: Metadata = {
  title: "Termos de uso | Vellute Messaging",
  description:
    "Termos de uso do Vellute Messaging, serviço de envio de mensagens transacionais via WhatsApp Business Platform.",
};

export default function TermosPage() {
  return (
    <article className={styles.article}>
      <h1>Termos de uso</h1>
      <p className={styles.updated}>Última atualização: 6 de dezembro de 2026</p>

      <h2>1. Partes e aceitação</h2>
      <p>
        Estes Termos regulam o uso do Vellute Messaging (o Serviço), operado por Vellute
        (Vellute, nós). Ao solicitar o provisionamento de uma organização, consumir a API ou
        conectar um número de WhatsApp, a organização contratante (Organização, você) declara
        que leu e aceita estes Termos. Se você usa o Serviço em nome de uma pessoa jurídica,
        declara ter poderes para vinculá-la.
      </p>
      <p>
        O Serviço é destinado a uso empresarial. Ele não é oferecido a consumidores finais e não
        é direcionado a menores de idade.
      </p>

      <h2>2. Objeto</h2>
      <p>
        O Serviço é uma plataforma de envio de mensagens transacionais pela WhatsApp Business
        Platform, da Meta. Ele disponibiliza:
      </p>
      <ul>
        <li>API HTTP autenticada para solicitar envios;</li>
        <li>gestão de conexões de WhatsApp por organização e por tenant;</li>
        <li>espelhamento e uso de templates aprovados pela Meta;</li>
        <li>processamento assíncrono, tentativas e histórico de status;</li>
        <li>entrega de eventos assinados ao sistema da Organização.</li>
      </ul>
      <p>Não fazem parte do escopo:</p>
      <ul>
        <li>caixa de entrada, atendimento humano ou histórico de conversa;</li>
        <li>envio de texto livre, mídia, campanhas de marketing em massa ou chatbot;</li>
        <li>canais diferentes de WhatsApp.</li>
      </ul>

      <h2>3. Organização, credenciais e tenants</h2>
      <ul>
        <li>
          O provisionamento da Organização e a emissão de credenciais são feitos pelo Vellute. A
          Organização é responsável por guardar essas credenciais em sigilo e por todo uso feito
          com elas.
        </li>
        <li>
          Cada tenant é uma unidade isolada dentro da Organização. As chamadas informam o
          identificador do tenant e o acesso é limitado à própria organização.
        </li>
        <li>
          Vazamento, perda ou suspeita de uso indevido de credencial deve ser comunicado
          imediatamente para que a chave seja revogada.
        </li>
        <li>
          A Organização responde pelas informações cadastrais e pelos dados que envia ao
          Serviço.
        </li>
      </ul>

      <h2>4. Responsabilidades da Organização</h2>
      <p>Ao usar o Serviço, a Organização se compromete a:</p>
      <ul>
        <li>
          obter e manter opt-in válido dos destinatários, com registro que permita comprovar o
          consentimento quando solicitado;
        </li>
        <li>
          garantir que o conteúdo, as variáveis e os templates cumpram a Política de Mensagens do
          WhatsApp Business, os termos da Meta e a legislação aplicável, incluindo a LGPD;
        </li>
        <li>
          atender solicitações de titulares e de destinatários sobre seus dados;
        </li>
        <li>
          manter corretos os dados de contato e as informações da Organização usadas no
          provisionamento.
        </li>
      </ul>

      <h2>5. Uso aceitável</h2>
      <p>É proibido usar o Serviço para:</p>
      <ul>
        <li>enviar spam, mensagens em massa sem opt-in ou para listas compradas;</li>
        <li>praticar fraude, phishing, engenharia social ou qualquer atividade ilícita;</li>
        <li>conteúdo discriminatório, ameaçador, obsceno ou que viole direitos de terceiros;</li>
        <li>contornar limites, bloqueios ou mecanismos de segurança da Meta ou do Vellute;</li>
        <li>acessar dados de outra organização ou tentar explorar falhas do Serviço;</li>
        <li>revender o Serviço sem autorização escrita;</li>
        <li>executar testes de carga sem aviso prévio e janela acordada.</li>
      </ul>

      <h2>6. Meta e dependências externas</h2>
      <ul>
        <li>
          No modelo adotado no piloto, a Organização contrata e paga diretamente à Meta pelo uso
          da WhatsApp Business Platform. O Vellute não intermedeia essa cobrança.
        </li>
        <li>
          A aprovação de templates, os limites de conversa, a qualidade do número e a
          disponibilidade do WhatsApp são definidos pela Meta.
        </li>
        <li>
          Suspensão, bloqueio ou restrição aplicados pela Meta afetam o funcionamento do Serviço
          e não geram responsabilidade para o Vellute.
        </li>
        <li>
          O número de telefone e a conta WhatsApp Business pertencem à Organização. Ao encerrar
          a relação, a conexão é removida e os tokens são revogados.
        </li>
      </ul>

      <h2>7. Disponibilidade e suporte</h2>
      <p>
        A meta de disponibilidade do Serviço é de 99,9% ao mês, apurada sobre a API, excluídas
        manutenções programadas e falhas de provedores externos. No piloto não há créditos de
        SLA. O horário e os canais de suporte são os definidos no contrato do piloto.
      </p>
      <p>
        O Serviço pode passar por manutenções programadas, comunicadas com antecedência razoável
        quando houver impacto relevante.
      </p>

      <h2>8. Segurança e proteção de dados</h2>
      <p>
        Credenciais da Meta são armazenadas cifradas, o acesso à API é autenticado por assinatura
        HMAC e as organizações são isoladas entre si. O tratamento de dados pessoais é descrito
        na{" "}
        <Link href="/privacidade">Política de Privacidade</Link>, que integra estes Termos.
      </p>
      <p>
        Incidentes de segurança relevantes são comunicados à Organização e, quando exigido, aos
        titulares e à autoridade competente.
      </p>

      <h2>9. Propriedade intelectual</h2>
      <p>
        O software, a documentação, a marca e os demais elementos do Serviço pertencem ao
        Vellute ou a seus licenciantes. A Organização recebe uma licença limitada, não exclusiva
        e intransferível de uso, durante a vigência destes Termos.
      </p>
      <p>
        A Organização mantém a titularidade de seus dados, de suas marcas e do conteúdo que
        envia. O Vellute usa esses dados apenas para operar e proteger o Serviço.
      </p>

      <h2>10. Suspensão e encerramento</h2>
      <p>O acesso pode ser suspenso ou encerrado, com aviso quando possível, em caso de:</p>
      <ul>
        <li>violação destes Termos ou das políticas da Meta;</li>
        <li>risco à segurança ou à integridade do Serviço e de outros clientes;</li>
        <li>determinação da Meta ou de autoridade competente;</li>
        <li>inadimplência contratual, quando houver cobrança.</li>
      </ul>
      <p>
        No encerramento, as credenciais são revogadas, a conexão de WhatsApp é removida e os
        dados seguem a retenção descrita na Política de Privacidade e na página de{" "}
        <Link href="/exclusao-de-dados">exclusão de dados</Link>.
      </p>

      <h2>11. Limitação de responsabilidade</h2>
      <p>
        O Serviço não garante entrega, leitura ou resposta: esses resultados dependem da Meta, da
        operadora e do dispositivo do destinatário. O Vellute não responde pelo conteúdo enviado
        pela Organização nem pelo uso que ela faz dos dados de seus clientes.
      </p>
      <p>
        Na máxima extensão permitida pela lei, o Vellute não responde por lucros cessantes, perda
        de oportunidade ou danos indiretos. A responsabilidade total fica limitada ao valor
        efetivamente pago pelo Serviço nos 12 meses anteriores ao evento ou, se não houver
        cobrança, ao mínimo legal aplicável.
      </p>

      <h2>12. Alterações</h2>
      <p>
        Estes Termos podem ser atualizados para refletir mudanças no Serviço, na legislação ou
        nas políticas da Meta. Alterações relevantes são comunicadas com antecedência razoável.
        O uso após a vigência da nova versão representa aceitação.
      </p>

      <h2>13. Lei aplicável e foro</h2>
      <p>
        Estes Termos são regidos pelas leis brasileiras. Fica eleito o foro da comarca da sede do
        Vellute, ressalvadas as hipóteses de competência legal obrigatória.
      </p>

      <h2>14. Contato</h2>
      <p>
        Dúvidas sobre estes Termos: <a href="mailto:suporte@vellute.online">suporte@vellute.online</a>.
        Assuntos de privacidade e proteção de dados:{" "}
        <a href="mailto:privacidade@vellute.online">privacidade@vellute.online</a>.
      </p>
    </article>
  );
}
