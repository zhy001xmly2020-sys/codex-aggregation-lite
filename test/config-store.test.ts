import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigStore, validateProvider } from "../src/config-store.js";

const provider = {
  id: "demo",
  displayName: "Demo Provider",
  protocol: "openai-chat",
  baseUrl: "http://127.0.0.1:9999/v1",
  apiKeyEnv: "DEMO_API_KEY",
  models: [{ source: "demo-model", exposed: "demo/demo-model" }]
};

describe("provider configuration", () => {
  it("validates and normalizes a provider", () => {
    expect(validateProvider({ ...provider, id: "Demo", enabled: undefined })).toMatchObject({ id: "demo", enabled: true });
  });

  it("rejects exposed models outside the provider namespace", () => {
    expect(() => validateProvider({ ...provider, models: [{ source: "x", exposed: "other/x" }] })).toThrow("exposed");
  });

  it("persists config atomically and resolves exposed models", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "codex-aggregation-lite-"));
    const store = new ConfigStore(dataDir);
    await store.init();
    await store.upsertProvider(provider);
    expect((await store.resolveModel("demo/demo-model")).mapping.source).toBe("demo-model");
    expect(JSON.parse(await readFile(join(dataDir, "providers.json"), "utf8")).providers).toHaveLength(1);
  });
});
