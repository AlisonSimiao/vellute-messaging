'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f6f7f8',
          color: '#1f2328',
          fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
          padding: 24,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 420,
            background: '#ffffff',
            border: '1px solid #e2e5e8',
            borderRadius: 12,
            padding: 32,
            textAlign: 'center',
          }}
        >
          <p style={{ margin: 0, fontSize: 14, fontWeight: 500, color: '#dc2626' }}>
            Algo deu errado
          </p>
          <h1 style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 600 }}>
            Não foi possível carregar a aplicação
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: 14, color: '#57534e' }}>
            A equipe já foi notificada. Tente novamente.
          </p>
          {error.digest && (
            <code
              style={{
                display: 'inline-block',
                marginTop: 16,
                padding: '4px 8px',
                borderRadius: 6,
                background: '#f5f5f4',
                fontSize: 12,
                color: '#57534e',
              }}
            >
              {error.digest}
            </code>
          )}
          <div style={{ marginTop: 24 }}>
            <button
              onClick={reset}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: 'none',
                background: '#111418',
                color: '#ffffff',
                fontSize: 14,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Tentar novamente
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
