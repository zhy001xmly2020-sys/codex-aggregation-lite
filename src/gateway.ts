import type { FastifyReply } from "fastify";
import { ConfigStore } from "./config-store.js";
import { adaptResponse, prepareBody, providerPath, responseFromChat, type GatewayKind } from "./protocols.js";
import type { ResolvedModel } from "./types.js";

const requestTimeoutMs = Number(process.env.CA_UPSTREAM_TIMEOUT_MS ?? 120_000);

function errorText(value: unknown): string {
  if (value instanceof Error) return value.message;
  return String(value);
}

function safeError(value: unknown): string {
  return errorText(value).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500);
}

function openAiError(message: string, type = "invalid_request_error", code = "UPSTREAM_ERROR") {
  return { error: { message, type, code } };
}

async function readUpstream(upstream: Response): Promise<Record<string, unknown>> {
  const text = await upstream.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: { message: text.slice(0, 1000) } };
  }
}

type UpstreamResult = { status: number; payload?: Record<string, unknown>; rawSse?: string; contentType?: string };

async function callUpstream(store: ConfigStore, resolved: ResolvedModel, kind: GatewayKind, body: Record<string, unknown>): Promise<UpstreamResult> {
  const prepared = prepareBody(kind, body, resolved);
  const requestedStream = body.stream === true;
  const passthroughStream = requestedStream && ((resolved.provider.protocol === "openai-chat" && kind === "chat") || (resolved.provider.protocol === "openai-responses" && kind === "responses"));
  const key = store.apiKeyFor(resolved.provider);
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  if (resolved.provider.protocol === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else {
    headers.authorization = `Bearer ${key}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const outgoingBody = passthroughStream || !requestedStream ? prepared.body : { ...prepared.body, stream: false };
    const upstream = await fetch(providerPath(resolved.provider.baseUrl, prepared.path), {
      method: "POST",
      headers,
      body: JSON.stringify(outgoingBody),
      signal: controller.signal
    });
    const contentType = upstream.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      return { status: upstream.status, rawSse: await upstream.text(), contentType };
    }
    const payload = await readUpstream(upstream);
    return { status: upstream.status, payload: upstream.ok ? adaptResponse(payload, resolved.provider, prepared.output, body.model as string) : payload };
  } finally {
    clearTimeout(timer);
  }
}

function textFromResponse(body: Record<string, unknown>): string {
  const output = Array.isArray(body.output) ? body.output : [];
  return output.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const content = (item as Record<string, unknown>).content;
    return Array.isArray(content) ? content.filter((part) => part && typeof part === "object").map((part) => String((part as Record<string, unknown>).text ?? "")) : [];
  }).join("");
}

function singleEventSse(kind: GatewayKind, payload: Record<string, unknown>): string {
  if (kind === "chat") {
    const text = String((payload.choices as any)?.[0]?.message?.content ?? "");
    const chunk = { id: payload.id, object: "chat.completion.chunk", created: payload.created, model: payload.model, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: "stop" }] };
    return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  }
  const text = textFromResponse(payload);
  const id = String(payload.id ?? `resp-local-${Date.now()}`);
  const model = payload.model;
  return `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", response_id: id, output_index: 0, content_index: 0, delta: text })}\n\n` +
    `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: payload, model })}\n\n`;
}

export async function proxyRequest(store: ConfigStore, reply: FastifyReply, kind: GatewayKind, body: Record<string, unknown>, path: string): Promise<void> {
  const started = Date.now();
  const model = typeof body.model === "string" ? body.model : "";
  let resolved: ResolvedModel | undefined;
  try {
    if (!model) throw new Error("model is required");
    resolved = await store.resolveModel(model);
    const result = await callUpstream(store, resolved, kind, body);
    await store.appendLog({ at: new Date().toISOString(), method: "POST", path, model, provider: resolved.provider.id, status: result.status, durationMs: Date.now() - started });
    if (result.rawSse) reply.code(result.status).type(result.contentType ?? "text/event-stream").send(result.rawSse);
    else if (body.stream === true && result.payload) reply.code(result.status).type("text/event-stream").send(singleEventSse(kind, result.payload));
    else reply.code(result.status).type("application/json").send(result.payload ?? {});
  } catch (error) {
    const message = safeError(error);
    await store.appendLog({ at: new Date().toISOString(), method: "POST", path, model, provider: resolved?.provider.id, status: 502, durationMs: Date.now() - started, error: message });
    reply.code(502).send(openAiError(message));
  }
}

export async function listModels(store: ConfigStore) {
  const providers = await store.publicProviders();
  return { object: "list", data: providers.filter((provider) => provider.enabled).flatMap((provider) => provider.models.map((model) => ({ id: model.exposed, object: "model", created: 0, owned_by: provider.id, display_name: model.displayName ?? `${provider.displayName} / ${model.source}`, protocol: provider.protocol }))) };
}
