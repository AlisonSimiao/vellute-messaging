import { describe, expect, it } from "vitest";
import { readRequestBody } from "./request";

describe("readRequestBody", () => {
  it("rejects oversized content before reading the body", async () => {
    const request = new Request("https://messaging.test/v1/tenants", {
      method: "POST",
      headers: { "content-length": "1048577" },
      body: "ignored",
    });

    const result = await readRequestBody(request);

    expect("response" in result && result.response.status).toBe(413);
  });
});
