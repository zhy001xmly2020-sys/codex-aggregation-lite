import type { ProviderConfig, ResolvedModel } from "./types.js";

export type GatewayKind = "chat" | "responses";

export function providerPath(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return content.map((item) => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object" && "text" in item) return String((item as { text?: unknown }).text ?? "");
    return "";
  }).join("");
}

export function responsesToChat(body: Record<string, unknown>): Record<string, unknown> {
  const input = Array.isArray(body.input) ? body.input : [{ role: "user", content: String(body.input ?? "") }];
  const messages = input.map((item) => {
    if (typeof item === "string") return { role: "user", content: item };
    const value = item as Record<string, unknown>;
    return { role: String(value.role ?? "user"), content: contentToText(value.content ?? value.text ?? "") };
  });
  return {
    model: body.model,
    messages,
    ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
    ...(body.max_output_tokens !== undefined ? { max_tokens: body.max_output_tokens } : {}),
    ...(body.stream !== undefined ? { stream: body.stream } : {})
  };
}

export function chatToResponses(body: Record<string, unknown>): Record<string, unknown> {
  return {
    model: body.model,
    input: body.messages ?? [],
    ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
    ...(body.max_tokens !== undefined ? { max_output_tokens: body.max_tokens } : {}),
    ...(body.stream !== undefined ? { stream: body.stream } : {})
  };
}

export function chatToAnthropic(body: Record<string, unknown>): Record<string, unknown> {
  const messages = Array.isArray(body.messages) ? body.messages as Record<string, unknown>[] : [];
  const system = messages.filter((message) => ["system", "developer"].includes(String(message.role))).map((message) => contentToText(message.content)).join("\n");
  return {
    model: body.model,
    max_tokens: Number(body.max_tokens ?? body.max_output_tokens ?? 4096),
    messages: messages.filter((message) => !["system", "developer"].includes(String(message.role))).map((message) => ({
      role: String(message.role) === "assistant" ? "assistant" : "user",
      content: contentToText(message.content)
    })),
    ...(system ? { system } : {}),
    ...(body.temperature !== undefined ? { temperature: body.temperature } : {})
  };
}

export function anthropicToChat(body: Record<string, unknown>, model: string): Record<string, unknown> {
  const content = Array.isArray(body.content) ? body.content : [];
  const text = content.filter((item) => item && typeof item === "object" && (item as Record<string, unknown>).type === "text").map((item) => String((item as Record<string, unknown>).text ?? "")).join("");
  return {
    id: String(body.id ?? `chatcmpl-local-${Date.now()}`),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: body.stop_reason ?? "stop" }],
    usage: body.usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
  };
}

export function chatFromResponse(body: Record<string, unknown>, model: string): Record<string, unknown> {
  const output = Array.isArray(body.output) ? body.output : [];
  const parts = output.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const content = (item as Record<string, unknown>).content;
    return Array.isArray(content) ? content.filter((part) => part && typeof part === "object" && (part as Record<string, unknown>).type === "output_text").map((part) => String((part as Record<string, unknown>).text ?? "")) : [];
  });
  return {
    id: String(body.id ?? `chatcmpl-local-${Date.now()}`),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: parts.join("") }, finish_reason: "stop" }],
    usage: body.usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
  };
}

export function responseFromChat(body: Record<string, unknown>, model: string): Record<string, unknown> {
  const message = (body.choices as any)?.[0]?.message;
  const text = typeof message?.content === "string" ? message.content : contentToText(message?.content);
  return {
    id: String(body.id ?? `resp-local-${Date.now()}`),
    object: "response",
    created_at: body.created ?? Math.floor(Date.now() / 1000),
    model,
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
    usage: body.usage ?? { input_tokens: 0, output_tokens: 0, total_tokens: 0 }
  };
}

export function prepareBody(kind: GatewayKind, body: Record<string, unknown>, resolved: ResolvedModel): { path: string; body: Record<string, unknown>; output: "chat" | "responses" } {
  const provider = resolved.provider;
  const model = resolved.mapping.source;
  if (provider.protocol === "openai-chat") {
    const chatBody = kind === "chat" ? body : responsesToChat(body);
    return { path: "chat/completions", body: { ...chatBody, model }, output: kind === "chat" ? "chat" : "responses" };
  }
  if (provider.protocol === "openai-responses") {
    if (kind === "chat") return { path: "responses", body: { ...chatToResponses(body), model }, output: "chat" };
    return { path: "responses", body: { ...body, model }, output: "responses" };
  }
  const chatBody = kind === "chat" ? body : responsesToChat(body);
  return { path: "messages", body: { ...chatToAnthropic(chatBody), model }, output: "chat" };
}

export function adaptResponse(body: Record<string, unknown>, provider: ProviderConfig, output: "chat" | "responses", model: string): Record<string, unknown> {
  if (provider.protocol === "anthropic") return output === "responses" ? responseFromChat(anthropicToChat(body, model), model) : anthropicToChat(body, model);
  if (output === "chat" && provider.protocol === "openai-responses") return chatFromResponse(body, model);
  if (output === "responses" && provider.protocol === "openai-chat") return responseFromChat(body, model);
  return body;
}
