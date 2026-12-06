import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "vellute-messaging",
  description: "API de mensagens transacionais via WhatsApp",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
