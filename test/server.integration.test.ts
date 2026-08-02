import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/server.js";

const provider = {
  id: "mock",
  displayName: "Mock upstream",
  protocol: "openai-chat",
  baseUrl: "https://mock-upstream.test/v1",
  apiKeyEnv: "MOCK_API_KEY",
  models: [{ source: "mock-model", exposed: "mock/mock-model" }]
};

describe("gateway HTTP integration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.MOCK_API_KEY;
    delete process.env.CA_GATEWAY_TOKEN;
    delete process.env.CA_ADMIN_TOKEN;
  });

  it("persists a provider, lists models, proxies both contracts, and logs requests", async () => {
    process.env.MOCK_API_KEY = "test-secret";
    const upstream = vi.fn(async (input: URL | string, init?: RequestInit) => {
      expect(String(input)).toBe("https://mock-upstream.test/v1/chat/completions");
      expect(init?.headers).toMatchObject({ authorization: "Bearer test-secret" });
      const body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        id: "chatcmpl-test",
        object: "chat.completion",
        created: 1700000000,
        model: body.model,
        choices: [{ index: 0, message: { role: "assistant", content: "hello from upstream" }, finish_reason: "stop" }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", upstream);

    const dataDir = await mkdtemp(join(tmpdir(), "codex-aggregation-lite-http-"));
    const app = await createApp(dataDir);
    await app.inject({ method: "POST", url: "/api/providers", payload: provider });

    const models = await app.inject({ method: "GET", url: "/v1/models" });
    expect(models.statusCode).toBe(200);
    expect(models.json().data.map((item: { id: string }) => item.id)).toEqual(["mock/mock-model"]);

    const chat = await app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      payload: { model: "mock/mock-model", messages: [{ role: "user", content: "hello" }] }
    });
    expect(chat.statusCode).toBe(200);
    expect(chat.json().choices[0].message.content).toBe("hello from upstream");

    const response = await app.inject({
      method: "POST",
      url: "/v1/responses",
      payload: { model: "mock/mock-model", input: "hello" }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().output[0].content[0].text).toBe("hello from upstream");

    const logs = await app.inject({ method: "GET", url: "/api/logs?limit=10" });
    expect(logs.json().logs).toHaveLength(2);
    expect(upstream).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it("enforces optional gateway and admin tokens", async () => {
    process.env.CA_GATEWAY_TOKEN = "gateway-token";
    process.env.CA_ADMIN_TOKEN = "admin-token";
    const dataDir = await mkdtemp(join(tmpdir(), "codex-aggregation-lite-auth-"));
    const app = await createApp(dataDir);

    expect((await app.inject({ method: "GET", url: "/v1/models" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/models", headers: { authorization: "Bearer gateway-token" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/providers" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/providers", headers: { authorization: "Bearer admin-token" } })).statusCode).toBe(200);
    await app.close();
  });
});
