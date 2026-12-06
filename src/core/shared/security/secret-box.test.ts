import { afterEach, describe, expect, it } from "vitest";
import { openSecret, sealSecret } from "./secret-box";

describe("secret box", () => {
  afterEach(() => {
    delete process.env.ENCRYPTION_MASTER_KEY;
    delete process.env.ENCRYPTION_KEY_ID;
  });

  it("round-trips an encrypted secret and binds it to the key id", () => {
    process.env.ENCRYPTION_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
    process.env.ENCRYPTION_KEY_ID = "test-v1";

    const sealed = sealSecret("sensitive-secret");

    expect(sealed.keyId).toBe("test-v1");
    expect(sealed.ciphertext.toString("utf8")).not.toContain("sensitive-secret");
    expect(openSecret(sealed.ciphertext, sealed.keyId)).toBe("sensitive-secret");
    expect(() => openSecret(sealed.ciphertext, "other-key")).toThrow();
  });
});
