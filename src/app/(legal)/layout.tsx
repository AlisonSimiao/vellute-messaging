import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./legal.module.css";

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand}>
            Vellute <span>Messaging</span>
          </Link>
          <nav className={styles.nav} aria-label="Documentos legais">
            <Link href="/termos">Termos de uso</Link>
            <Link href="/privacidade">Privacidade</Link>
            <Link href="/exclusao-de-dados">Exclusão de dados</Link>
          </nav>
        </div>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>Vellute Messaging — API de mensagens transacionais via WhatsApp.</span>
          <a href="mailto:suporte@vellute.online">suporte@vellute.online</a>
        </div>
      </footer>
    </div>
  );
}
