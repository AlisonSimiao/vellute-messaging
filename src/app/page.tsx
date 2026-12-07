import Link from "next/link";
import styles from "./page.module.css";

export default function Home() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand}>
            Vellute <span>Messaging</span>
          </Link>
          <nav className={styles.nav} aria-label="Principal">
            <Link href="/docs">Documentação</Link>
            <a href="mailto:suporte@vellute.online">Contato</a>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>WhatsApp Business Platform</p>
          <h1>Mensagens transacionais, com infraestrutura própria.</h1>
          <p className={styles.lead}>
            O Vellute Messaging é a plataforma independente do Vellute para envio e
            acompanhamento de mensagens transacionais pelo WhatsApp. Ele centraliza
            conexões, templates, envio e histórico em uma API própria.
          </p>
          <div className={styles.actions}>
            <Link href="/docs" className={styles.primaryAction}>
              Ver documentação da API
            </Link>
            <a href="/v1/health" className={styles.secondaryAction}>
              Status da API
            </a>
          </div>
        </section>

        <section className={styles.grid} aria-label="Visão geral">
          <article className={styles.card}>
            <p className={styles.cardLabel}>API</p>
            <h2>Contrato HTTP próprio</h2>
            <p>
              Endpoints autenticados para organizações, tenants e operações de
              mensageria, com documentação OpenAPI pública em{" "}
              <code>/docs</code>.
            </p>
          </article>

          <article className={styles.card}>
            <p className={styles.cardLabel}>Operação</p>
            <h2>Rastreabilidade</h2>
            <p>
              O produto foi desenhado para registrar conexões, tentativas, status e
              histórico das mensagens, separando o domínio de mensageria do produto
              consumidor.
            </p>
          </article>

          <article className={styles.card}>
            <p className={styles.cardLabel}>Segurança</p>
            <h2>Acesso isolado por organização</h2>
            <p>
              Credenciais por organização, autenticação por assinatura HMAC e
              isolamento entre tenants fazem parte da base da plataforma.
            </p>
          </article>
        </section>

        <p className={styles.note}>
          <strong>Em desenvolvimento.</strong> O Vellute é o primeiro consumidor da
          plataforma. O uso comercial depende da configuração de produção, revisão da
          Meta e conclusão da operação.
        </p>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>© 2026 Vellute Messaging</span>
          <nav className={styles.footerLinks} aria-label="Links legais">
            <Link href="/termos">Termos de uso</Link>
            <Link href="/privacidade">Privacidade</Link>
            <Link href="/exclusao-de-dados">Exclusão de dados</Link>
            <a href="mailto:suporte@vellute.online">suporte@vellute.online</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
