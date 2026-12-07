import type { Metadata } from "next";
import Link from "next/link";
import styles from "../legal.module.css";

export const metadata: Metadata = {
  title: "Exclusão de dados | Vellute Messaging",
  description:
    "Como solicitar a exclusão dos seus dados no Vellute Messaging, o que é removido e o que pode ser retido.",
};

export default function ExclusaoDeDadosPage() {
  return (
    <article className={styles.article}>
      <h1>Exclusão de dados</h1>
      <p className={styles.updated}>Última atualização: 6 de dezembro de 2026</p>

      <p>
        Esta página explica como solicitar a exclusão de dados tratados pelo Vellute Messaging e
        o que acontece depois do pedido. Ela complementa a{" "}
        <Link href="/privacidade">Política de Privacidade</Link>.
      </p>

      <h2>1. Quem pode solicitar</h2>
      <ul>
        <li>
          <strong>Organização contratante.</strong> Um responsável da organização pode pedir a
          exclusão de todos os dados da organização e de seus tenants.
        </li>
        <li>
          <strong>Destinatário da mensagem.</strong> Quem recebeu mensagens deve procurar a
          organização que enviou, que é a controladora dos dados. Se preferir, pode escrever para
          nós e encaminhamos o pedido à organização.
        </li>
      </ul>

      <h2>2. Como solicitar</h2>
      <p>
        Envie um e-mail para{" "}
        <a href="mailto:privacidade@vellute.online?subject=Exclus%C3%A3o%20de%20dados">
          privacidade@vellute.online
        </a>{" "}
        com o assunto <strong>Exclusão de dados</strong> e as informações abaixo:
      </p>
      <ul>
        <li>nome da organização;</li>
        <li>identificador externo da organização ou identificador do tenant;</li>
        <li>e-mail de contato do responsável pelo pedido;</li>
        <li>escopo: todos os dados, um tenant específico ou um número de destinatário;</li>
        <li>se aplicável, o número de telefone que recebeu as mensagens.</li>
      </ul>
      <p>
        Podemos pedir confirmação adicional para verificar a identidade do solicitante e evitar
        exclusão indevida. Não envie senhas, chaves de API ou tokens por e-mail.
      </p>

      <h2>3. O que é excluído</h2>
      <ul>
        <li>credenciais de API da organização e chaves revogadas;</li>
        <li>conexões de WhatsApp e tokens de acesso armazenados;</li>
        <li>templates espelhados e seus metadados;</li>
        <li>mensagens, tentativas, histórico de status e identificadores da Meta;</li>
        <li>eventos de webhook sanitizados;</li>
        <li>registros de organização e tenants, quando o escopo for total.</li>
      </ul>
      <p>
        Quando a solicitação for de um destinatário específico, a exclusão alcança os registros
        daquele número. O envio de novas mensagens para ele é interrompido.
      </p>

      <h2>4. O que pode ser mantido</h2>
      <p>Alguns registros não são apagados imediatamente, por dever legal ou de segurança:</p>
      <ul>
        <li>
          <strong>Registro de opt-out.</strong> Mantemos a informação de que o número pediu para
          não receber mensagens, para garantir que o pedido continue sendo respeitado.
        </li>
        <li>
          <strong>Obrigações legais e fiscais.</strong> Registros financeiros podem ser mantidos
          por 60 meses, quando a cobrança estiver ativa.
        </li>
        <li>
          <strong>Backups.</strong> Cópias podem permanecer nas janelas de backup e restauração do
          provedor de banco até expirarem, sem uso para outra finalidade.
        </li>
        <li>
          <strong>Logs agregados.</strong> Métricas e logs sem identificação pessoal podem ser
          mantidos para segurança e operação.
        </li>
      </ul>

      <h2>5. Prazo e confirmação</h2>
      <ul>
        <li>confirmamos o recebimento em até 5 dias úteis;</li>
        <li>concluímos a exclusão em até 15 dias, salvo prazo legal diferente;</li>
        <li>enviamos a confirmação por e-mail para o endereço do solicitante.</li>
      </ul>
      <p>
        Se parte do pedido não puder ser atendida, explicamos o motivo e a base legal da retenção.
      </p>

      <h2>6. Efeito imediato</h2>
      <p>
        Assim que o pedido é confirmado, os envios da organização ou do tenant são interrompidos.
        No escopo total, as credenciais são revogadas e a conexão de WhatsApp é desconectada, o
        que impede novos envios mesmo antes da exclusão definitiva dos registros.
      </p>

      <h2>7. Acesso conectado pelo Facebook</h2>
      <p>
        Se a organização conectou o WhatsApp por meio do fluxo da Meta (Embedded Signup), também
        é possível revogar o acesso diretamente no Facebook:
      </p>
      <ol>
        <li>abra as configurações da sua conta no Facebook;</li>
        <li>entre em <strong>Apps e sites</strong>;</li>
        <li>localize o aplicativo Vellute Messaging e remova o acesso.</li>
      </ol>
      <p>
        A remoção na Meta não apaga automaticamente os dados já recebidos pelo Serviço. Para isso,
        envie o pedido de exclusão por e-mail seguindo esta página. Pedidos encaminhados pela
        própria Meta são tratados pelo mesmo processo.
      </p>

      <h2>8. Destinatários que querem parar de receber</h2>
      <p>
        Responda <strong>STOP</strong> à mensagem recebida. O Serviço registra o opt-out e
        interrompe novos envios para aquele número. Você também pode procurar a organização que
        enviou as mensagens para exercer os direitos previstos na LGPD.
      </p>

      <h2>9. Contato</h2>
      <p>
        Privacidade e proteção de dados:{" "}
        <a href="mailto:privacidade@vellute.online">privacidade@vellute.online</a>.
        Suporte técnico: <a href="mailto:suporte@vellute.online">suporte@vellute.online</a>.
      </p>
    </article>
  );
}
