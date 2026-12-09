#!/usr/bin/env node
/**
 * Envia uma mensagem de template pela API do vellute-messaging e acompanha o
 * status até `delivered`/`read`/`failed` (ou até o timeout de `--wait`).
 *
 * Cria uma credencial temporária de organização via HMAC de plataforma,
 * imprime só códigos/status (nunca o segredo) e revoga a credencial ao final.
 *
 * Uso:
 *   node --env-file=.env scripts/send-test-message.mjs \
 *     --to +5516988532085 \
 *     --template lembrete_agendamento \
 *     --params '["Rafael","Vellute","Dra. Maria","10/12/2026","14:00"]'
 *
 * Variáveis de ambiente: PLATFORM_KEY_ID, PLATFORM_SECRET.
 * Opcionais: --language (pt_BR), --base (https://message.vellute.online),
 * --org (0b62a9c4-...), --tenant (7dc8e704-...), --wait (segundos, 40).
 */
import { createHash, createHmac, randomUUID } from "node:crypto";

const DEFAULTS = {
  base: "https://message.vellute.online",
  language: "pt_BR",
  org: "0b62a9c4-9dc3-4ab5-8e8c-40e17202a8c6",
  tenant: "7dc8e704-ac5d-481e-a51c-4199458f8795",
  wait: 40,
};

function parseArgs(argv) {
  const args = { params: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) throw new Error(`argumento inesperado: ${key}`);
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`faltou valor para ${key}`);
    i += 1;
    const name = key.slice(2);
    if (name === "params") args.params = JSON.parse(value);
    else if (name === "wait") args.wait = Number(value);
    else args[name] = value;
  }
  if (!args.to) throw new Error("--to é obrigatório");
  if (!args.template) throw new Error("--template é obrigatório");
  return args;
}

function sign(secret, method, path, body, idempotencyKey) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const bodyHash = createHash("sha256").update(Buffer.from(body)).digest("hex");
  const canonical = [method.toUpperCase(), path, timestamp, nonce, idempotencyKey ?? "-", bodyHash].join("\n");
  return {
    timestamp,
    nonce,
    signature: `v1=${createHmac("sha256", secret).update(canonical).digest("hex")}`,
  };
}

async function request(config, { prefix, keyId, secret }, method, path, bodyObj, idempotencyKey) {
  const body = bodyObj === undefined ? "" : JSON.stringify(bodyObj);
  const { timestamp, nonce, signature } = sign(secret, method, path, body, idempotencyKey);
  const headers = {
    [`${prefix}-Key-Id`]: keyId,
    [`${prefix}-Timestamp`]: timestamp,
    [`${prefix}-Nonce`]: nonce,
    [`${prefix}-Signature`]: signature,
    "content-type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(config.base + path, {
        method,
        headers,
        body: method === "GET" ? undefined : body,
      });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
      return { status: res.status, json };
    } catch (error) {
      lastError = error;
      if (attempt < 4) await new Promise((r) => setTimeout(r, 2500 * attempt));
    }
  }
  throw lastError;
}

const args = parseArgs(process.argv.slice(2));
const config = {
  base: args.base ?? DEFAULTS.base,
  language: args.language ?? DEFAULTS.language,
  org: args.org ?? DEFAULTS.org,
  tenant: args.tenant ?? DEFAULTS.tenant,
  wait: Number.isFinite(args.wait) ? args.wait : DEFAULTS.wait,
};

const platformKeyId = process.env.PLATFORM_KEY_ID;
const platformSecret = process.env.PLATFORM_SECRET;
if (!platformKeyId || !platformSecret) {
  console.error("PLATFORM_KEY_ID/PLATFORM_SECRET ausentes (use --env-file=.env).");
  process.exit(1);
}

const platform = { prefix: "X-Platform", keyId: platformKeyId, secret: platformSecret };
const created = await request(
  config,
  platform,
  "POST",
  `/v1/admin/organizations/${config.org}/credentials`,
  { label: "test-send" },
  randomUUID(),
);
if (created.status !== 201) {
  console.error("falha ao criar credencial:", created.status, JSON.stringify(created.json));
  process.exit(1);
}

const messaging = {
  prefix: "X-Messaging",
  keyId: created.json.credential.keyId,
  secret: created.json.secret,
};

let exitCode = 0;
try {
  const payload = {
    to: args.to,
    type: "template",
    template: {
      name: args.template,
      language: config.language,
      parameters: args.params.map((value, index) => ({ type: "body", index: index + 1, value })),
    },
  };

  const send = await request(config, messaging, "POST", `/v1/tenants/${config.tenant}/messages`, payload, randomUUID());
  console.log(JSON.stringify({ step: "send", http: send.status, ...send.json }));

  if (send.status !== 202 || !send.json?.messageId) {
    exitCode = 1;
  } else {
    const deadline = Date.now() + config.wait * 1000;
    let status;
    while (Date.now() <= deadline) {
      await new Promise((r) => setTimeout(r, 5000));
      const get = await request(config, messaging, "GET", `/v1/tenants/${config.tenant}/messages/${send.json.messageId}`);
      const body = get.json ?? {};
      status = String(body.status ?? "").toLowerCase();
      if (["delivered", "read", "failed", "canceled"].includes(status)) {
        console.log(
          JSON.stringify({
            step: "final",
            messageId: send.json.messageId,
            status,
            wamid: body.wamid ?? null,
            providerErrorCode: body.providerErrorCode ?? null,
            providerErrorTitle: body.providerErrorTitle ?? null,
            providerErrorMessage: body.providerErrorMessage ?? null,
          }),
        );
        if (status === "failed") exitCode = 2;
        break;
      }
      console.log(JSON.stringify({ step: "poll", messageId: send.json.messageId, status: status || "unknown" }));
    }
    if (!status || !["delivered", "read", "failed", "canceled"].includes(status)) {
      console.log(JSON.stringify({ step: "timeout", messageId: send.json.messageId, lastStatus: status || "unknown" }));
      exitCode = 3;
    }
  }
} finally {
  const revoked = await request(
    config,
    platform,
    "POST",
    `/v1/admin/organizations/${config.org}/credentials/${messaging.keyId}/revoke`,
    {},
    randomUUID(),
  ).catch(() => null);
  console.log(JSON.stringify({ step: "revoke", http: revoked?.status ?? null }));
}

process.exit(exitCode);
