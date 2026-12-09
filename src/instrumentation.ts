import * as Sentry from '@sentry/nextjs';
import { sentryOptions } from '@/lib/sentry-options';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    Sentry.init({
      ...sentryOptions,
      integrations: [
        Sentry.serveTunnelIntegration({ path: '/monitoring' }),
      ],
    });
  } else if (process.env.NEXT_RUNTIME === 'edge') {
    Sentry.init(sentryOptions);
  }
}

export const onRequestError = Sentry.captureRequestError;
