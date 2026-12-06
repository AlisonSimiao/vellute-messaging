import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

interface SealedPayload {
  version: 1;
  keyId: string;
  wrappedKey: {
    iv: string;
    tag: string;
    ciphertext: string;
  };
  data: {
    iv: string;
    tag: string;
    ciphertext: string;
  };
}

function encrypt(key: Buffer, plaintext: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);

  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decrypt(
  key: Buffer,
  value: { iv: string; tag: string; ciphertext: string },
): Buffer {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(value.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, "base64")),
    decipher.final(),
  ]);
}

function getMasterKey(): { keyId: string; key: Buffer } {
  const encoded = process.env.ENCRYPTION_MASTER_KEY;
  const keyId = process.env.ENCRYPTION_KEY_ID;
  if (!encoded || !keyId) {
    throw new Error("Credential encryption is not configured");
  }

  const key = Buffer.from(encoded, "base64");
  if (key.byteLength !== 32) {
    throw new Error("ENCRYPTION_MASTER_KEY must decode to 32 bytes");
  }

  return { keyId, key };
}

export function sealSecret(secret: string): {
  ciphertext: Buffer;
  keyId: string;
} {
  const master = getMasterKey();
  const dataKey = randomBytes(32);
  const payload: SealedPayload = {
    version: 1,
    keyId: master.keyId,
    wrappedKey: encrypt(master.key, dataKey),
    data: encrypt(dataKey, Buffer.from(secret, "utf8")),
  };

  return {
    ciphertext: Buffer.from(JSON.stringify(payload), "utf8"),
    keyId: master.keyId,
  };
}

export function openSecret(
  ciphertext: Uint8Array,
  keyId: string,
): string {
  const master = getMasterKey();
  if (keyId !== master.keyId) {
    throw new Error("Credential encryption key id does not match");
  }

  const payload = JSON.parse(
    Buffer.from(ciphertext).toString("utf8"),
  ) as SealedPayload;
  if (
    payload.version !== 1 ||
    payload.keyId !== keyId ||
    !payload.wrappedKey ||
    !payload.data
  ) {
    throw new Error("Credential ciphertext has an unsupported format");
  }

  const dataKey = decrypt(master.key, payload.wrappedKey);
  return decrypt(dataKey, payload.data).toString("utf8");
}
