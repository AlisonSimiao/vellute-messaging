import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: [
      "authorization",
      "secret",
      "token",
      "*.secret",
      "*.token",
      "*.phone",
      "x-messaging-signature",
      "x-platform-signature",
      "access_token",
      "code",
      "pin",
      "phone",
      "to",
      "payload",
    ],
    censor: "[REDACTED]",
  },
});
