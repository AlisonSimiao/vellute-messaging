import type { Metadata } from "next";
import Link from "next/link";
import styles from "../legal.module.css";

export const metadata: Metadata = {
  title: "Política de Privacidade | Vellute Messaging",
  description:
    "Como o Vellute Messaging trata dados pessoais no envio de mensagens transacionais via WhatsApp.",
};

export default function PrivacidadePage() {
  return (
    <article className={styles.article}>
      <h1>Política de Privacidade</h1>
      <p className={styles.updated}>Última atualização: 6 de dezembro de 2026</p>

      <h2>1. Quem somos e quais são os papéis</h2>
      <p>
        O Vellute Messaging (Serviço) é operado por Vellute. O Serviço envia mensagens
        transacionais pelo WhatsApp em nome das organizações que o contratam.
      </p>
      <ul>
        <li>
          <strong>Organização controladora.</strong> A organização que contrata o Serviço decide
          quais mensagens enviar, para quem e com qual finalidade. Ela é a controladora dos dados
          pessoais dos destinatários.
        </li>
        <li>
          <strong>Vellute operadora.</strong> O Vellute trata os dados dos destinatários apenas
          conforme as instruções da Organização e para operar o Serviço.
        </li>
        <li>
          <strong>Vellute controladora.</strong> Para os dados de cadastro e de uso da própria
          Organização, o Vellute é o controlador.
        </li>
      </ul>

      <h2>2. Dados que tratamos</h2>
      <h3>Cadastro e operação</h3>
      <ul>
        <li>nome da organização, identificador externo e tenants;</li>
        <li>dados de contato dos responsáveis técnicos e operacionais;</li>
        <li>identificadores de credenciais de API e segredos cifrados;</li>
        <li>identificadores da conexão de WhatsApp (WABA, número de telefone, qualidade).</li>
      </ul>

      <h3>Mensagens enviadas</h3>
      <ul>
        <li>número de telefone do destinatário;</li>
        <li>template utilizado e variáveis enviadas;</li>
        <li>identificador da mensagem na Meta (wamid);</li>
        <li>status de envio, entrega, leitura e falha, com códigos de erro;</li>
        <li>data e hora das tentativas.</li>
      </ul>

      <h3>Mensagens recebidas</h3>
      <p>
        O Serviço <strong>não armazena o conteúdo</strong> das mensagens recebidas. Não guardamos
        texto, mídia, localização, contatos ou respostas interativas. Registramos apenas:
      </p>
      <ul>
        <li>a classificação da mensagem: opt-out, opt-in ou outro;</li>
        <li>data e hora do recebimento;</li>
        <li>identificadores técnicos da Meta necessários para deduplicação.</li>
      </ul>
      <p>
        O opt-out (por exemplo, STOP) é registrado para impedir novos envios àquele número. Esse
        registro é mantido mesmo após pedidos de exclusão, porque existe para cumprir a vontade do
        titular e evitar contato indesejado.
      </p>

      <h3>Dados técnicos</h3>
      <ul>
        <li>logs de requisição, endereço IP, user-agent e identificadores de correlação;</li>
        <li>eventos de segurança, como falhas de autenticação e excesso de requisições.</li>
      </ul>

      <h2>3. Finalidades e bases legais</h2>
      <table>
        <thead>
          <tr>
            <th>Finalidade</th>
            <th>Base legal (LGPD)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Executar o contrato e enviar as mensagens solicitadas</td>
            <td>execução de contrato (art. 7, V)</td>
          </tr>
          <tr>
            <td>Cumprir obrigações legais, regulatórias e fiscais</td>
            <td>obrigação legal (art. 7, II)</td>
          </tr>
          <tr>
            <td>Segurança, prevenção a fraude e integridade do Serviço</td>
            <td>legítimo interesse (art. 7, IX)</td>
          </tr>
          <tr>
            <td>Registrar opt-in e opt-out do destinatário</td>
            <td>consentimento e cumprimento de dever legal</td>
          </tr>
        </tbody>
      </table>

      <h2>4. Compartilhamento</h2>
      <p>
        Não vendemos dados pessoais e não os usamos para publicidade. Compartilhamos apenas o
        necessário com operadores que sustentam o Serviço:
      </p>
      <ul>
        <li>
          <strong>Meta</strong>, para enviar e receber mensagens pela WhatsApp Business Platform;
        </li>
        <li>
          <strong>Neon</strong>, como provedor do banco de dados PostgreSQL;
        </li>
        <li>
          <strong>Vercel</strong>, como provedor de hospedagem, execução e processamento
          assíncrono.
        </li>
      </ul>
      <p>
        Também podemos compartilhar dados por determinação legal, ordem judicial ou para exercer
        direitos. Suboperadores podem mudar; a lista atual é mantida nesta página.
      </p>

      <h2>5. Transferência internacional</h2>
      <p>
        No piloto, o Serviço roda na região <code>iad1</code> da Vercel, com banco na região
        <code> aws-us-east-1</code> da Neon, ambas nos Estados Unidos. A Meta opera
        internacionalmente. Essas transferências seguem as cláusulas e os mecanismos contratuais
        dos provedores e a legislação aplicável.
      </p>

      <h2>6. Retenção</h2>
      <table>
        <thead>
          <tr>
            <th>Dado</th>
            <th>Prazo</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Mensagens, tentativas e histórico de status</td>
            <td>12 meses</td>
          </tr>
          <tr>
            <td>Eventos de webhook (payload sanitizado)</td>
            <td>30 dias</td>
          </tr>
          <tr>
            <td>Registro de opt-out</td>
            <td>enquanto necessário para não recontatar o titular</td>
          </tr>
          <tr>
            <td>Registros financeiros e fiscais</td>
            <td>60 meses, quando a cobrança estiver ativa</td>
          </tr>
          <tr>
            <td>Logs técnicos e de segurança</td>
            <td>prazo operacional necessário para segurança e diagnóstico</td>
          </tr>
        </tbody>
      </table>
      <p>
        Após o prazo, os dados são eliminados ou anonimizados. Cópias podem permanecer em janelas
        de backup e restauração do provedor de banco até expirarem.
      </p>

      <h2>7. Segurança</h2>
      <ul>
        <li>credenciais da Meta cifradas com AES-256-GCM;</li>
        <li>autenticação por assinatura HMAC em todas as chamadas da API;</li>
        <li>isolamento entre organizações e entre tenants;</li>
        <li>limitação de requisições por organização, tenant e plataforma;</li>
        <li>acesso restrito a ambientes e segredos, com TLS em trânsito.</li>
      </ul>
      <p>
        Nenhum sistema é imune a incidentes. Se houver incidente relevante, comunicamos a
        Organização e, quando exigido, os titulares e a autoridade competente.
      </p>

      <h2>8. Direitos do titular</h2>
      <p>Nos termos do art. 18 da LGPD, o titular pode solicitar:</p>
      <ul>
        <li>confirmação da existência de tratamento;</li>
        <li>acesso aos dados;</li>
        <li>correção de dados incompletos ou desatualizados;</li>
        <li>anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos;</li>
        <li>portabilidade, quando aplicável;</li>
        <li>informação sobre compartilhamento;</li>
        <li>revogação do consentimento, quando essa for a base legal.</li>
      </ul>
      <p>
        Para exercer direitos, escreva para{" "}
        <a href="mailto:privacidade@vellute.online">privacidade@vellute.online</a>. Destinatários
        de mensagens também podem procurar diretamente a organização que enviou a mensagem, que é
        a controladora dos dados. Respondemos em até 15 dias, contados do recebimento do pedido.
      </p>
      <p>
        O passo a passo está na página de{" "}
        <Link href="/exclusao-de-dados">exclusão de dados</Link>.
      </p>

      <h2>9. Cookies</h2>
      <p>
        O Serviço é uma API. As páginas legais não usam cookies de rastreamento, analytics ou
        publicidade. A documentação da API pode carregar recursos técnicos necessários para
        exibir o contrato.
      </p>

      <h2>10. Alterações</h2>
      <p>
        Esta Política pode ser atualizada para refletir mudanças no Serviço, na legislação ou nos
        provedores. Alterações relevantes são comunicadas à Organização e publicadas nesta página
        com nova data de atualização.
      </p>

      <h2>11. Encarregado de dados (DPO)</h2>
      <p>
        Dúvidas, solicitações e reclamações sobre privacidade:{" "}
        <a href="mailto:privacidade@vellute.online">privacidade@vellute.online</a>.
      </p>
      <p>
        Você também pode apresentar reclamação à Autoridade Nacional de Proteção de Dados
        (ANPD).
      </p>
    </article>
  );
}
