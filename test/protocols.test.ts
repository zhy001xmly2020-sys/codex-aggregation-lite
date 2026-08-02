import { describe, expect, it } from "vitest";
import { adaptResponse, chatToAnthropic, prepareBody, responsesToChat } from "../src/protocols.js";

const resolved = { provider: { id: "demo", displayName: "Demo", protocol: "openai-responses", baseUrl: "https://example.test/v1", apiKeyEnv: "DEMO_KEY", enabled: true, models: [] }, mapping: { source: "source-model", exposed: "demo/source-model" } } as any;

describe("protocol adapters", () => {
  it("maps chat requests to Responses input", () => {
    const result = responsesToChat({ model: "x", input: [{ role: "user", content: [{ type: "input_text", text: "hello" }] }] });
    expect(result.messages).toEqual([{ role: "user", content: "hello" }]);
  });

  it("maps a Responses provider to the chat gateway contract", () => {
    const prepared = prepareBody("chat", { model: "demo/source-model", messages: [{ role: "user", content: "hello" }] }, resolved);
    expect(prepared.path).toBe("responses");
    expect(prepared.body.model).toBe("source-model");
    expect(prepared.output).toBe("chat");
  });

  it("maps chat messages to Anthropic format", () => {
    const result = chatToAnthropic({ model: "x", messages: [{ role: "system", content: "be concise" }, { role: "user", content: "hello" }] });
    expect(result.system).toBe("be concise");
    expect(result.messages).toEqual([{ role: "user", content: "hello" }]);
  });

  it("adapts Responses output into a chat completion", () => {
    const result = adaptResponse({ id: "r1", output: [{ type: "message", content: [{ type: "output_text", text: "hello" }] }] }, resolved.provider, "chat", "demo/source-model");
    expect((result.choices as any)[0].message.content).toBe("hello");
  });
});
