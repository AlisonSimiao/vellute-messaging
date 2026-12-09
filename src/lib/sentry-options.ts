import type { ErrorEvent, Event } from '@sentry/nextjs';

/**
 * Opções compartilhadas de inicialização do Sentry (server, edge e client).
 *
 * Regra: nenhum segredo/PII sai daqui. O SDK é configurado com
 * `sendDefaultPii: false` e todo evento passa por `scrubEvent` antes do envio.
 */

const SENSITIVE_KEY_PATTERN =
  /(phone|telefone|celular|whatsapp|to|from|recipient|password|senha|secret|token|authorization|cookie|signature|access_token|body|text|message|payload|ciphertext|email)/i;

function scrubString(value: string): string {
  if (value.startsWith('data:')) return '[redacted:data-url]';
  if (value.length > 512 && /^[A-Za-z0-9+/=\s]+$/.test(value)) return '[redacted:blob]';
  return value;
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[redacted]';
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));

  if (value && typeof value === 'object') {
    const scrubbed: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      scrubbed[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[redacted]' : scrubValue(item, depth + 1);
    }
    return scrubbed;
  }

  return value;
}

export function scrubEvent<T extends Event>(event: T): T {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;

    if (event.request.headers) {
      const headers = event.request.headers as Record<string, string>;
      for (const header of [
        'authorization',
        'cookie',
        'x-messaging-key-id',
        'x-messaging-timestamp',
        'x-messaging-nonce',
        'x-messaging-signature',
        'x-platform-key-id',
        'x-platform-timestamp',
        'x-platform-nonce',
        'x-platform-signature',
        'x-hub-signature-256',
        'idempotency-key',
      ]) {
        delete headers[header];
      }
    }
  }

  if (event.user) {
    event.user = event.user.id ? { id: event.user.id } : {};
  }

  if (event.extra) event.extra = scrubValue(event.extra) as typeof event.extra;
  if (event.contexts) event.contexts = scrubValue(event.contexts) as typeof event.contexts;
  if (event.tags) event.tags = scrubValue(event.tags) as typeof event.tags;

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((breadcrumb) => ({
      ...breadcrumb,
      message: breadcrumb.message ? scrubString(breadcrumb.message) : breadcrumb.message,
      data: breadcrumb.data ? (scrubValue(breadcrumb.data) as typeof breadcrumb.data) : breadcrumb.data,
    }));
  }

  if (event.message) event.message = scrubString(event.message);
  if (event.transaction) event.transaction = scrubString(event.transaction);

  return event;
}

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN ?? process.env.SENTRY_DSN;

export const sentryOptions = {
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
  sendDefaultPii: false,
  traceLifecycle: 'static' as const,
  tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
  ignoreErrors: [
    'NEXT_REDIRECT',
    'NEXT_NOT_FOUND',
    'NEXT_HTTP_ERROR_FALLBACK',
  ],
  beforeSend: (event: ErrorEvent) => scrubEvent(event),
  beforeSendTransaction: <T extends Event>(event: T) => scrubEvent(event),
};
