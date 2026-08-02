import Fastify from "fastify";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { ConfigStore } from "./config-store.js";
import { listModels, proxyRequest } from "./gateway.js";

const projectRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function authorized(request: { headers: Record<string, unknown> }, tokenName: "CA_ADMIN_TOKEN" | "CA_GATEWAY_TOKEN"): boolean {
  const expected = process.env[tokenName];
  if (!expected) return true;
  const header = String(request.headers.authorization ?? "");
  return header === `Bearer ${expected}`;
}

function badRequest(reply: { code: (status: number) => { send: (payload: unknown) => unknown } }, message: string) {
  return reply.code(400).send({ error: { message, type: "invalid_request_error", code: "INVALID_REQUEST" } });
}

export async function createApp(dataDir?: string) {
  const store = new ConfigStore(dataDir);
  const app = Fastify({ logger: false, bodyLimit: Number(process.env.CA_BODY_LIMIT_BYTES ?? 4 * 1024 * 1024) });

  app.get("/health", async () => ({ ok: true, service: "codex-aggregation-lite", version: "0.1.0" }));
  app.get("/", async (_request, reply) => reply.type("text/html").send(await readFile(resolve(projectRoot, "public/index.html"), "utf8")));
  app.get("/app.js", async (_request, reply) => reply.type("application/javascript").send(await readFile(resolve(projectRoot, "public/app.js"), "utf8")));
  app.get("/styles.css", async (_request, reply) => reply.type("text/css").send(await readFile(resolve(projectRoot, "public/styles.css"), "utf8")));

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/api/") && !authorized(request, "CA_ADMIN_TOKEN")) return reply.code(401).send({ error: { message: "admin authorization required" } });
    if (request.url.startsWith("/v1/") && !authorized(request, "CA_GATEWAY_TOKEN")) return reply.code(401).send({ error: { message: "gateway authorization required" } });
  });

  app.get("/api/providers", async () => ({ providers: await store.publicProviders() }));
  app.post("/api/providers", async (request, reply) => {
    try {
      const provider = await store.upsertProvider(request.body);
      return reply.code(200).send({ provider: { ...provider, apiKeyConfigured: Boolean(process.env[provider.apiKeyEnv]) } });
    } catch (error) {
      return badRequest(reply, error instanceof Error ? error.message : String(error));
    }
  });
  app.delete<{ Params: { id: string } }>("/api/providers/:id", async (request, reply) => {
    const removed = await store.removeProvider(request.params.id);
    return removed ? reply.code(204).send() : reply.code(404).send({ error: { message: "provider not found" } });
  });
  app.get<{ Querystring: { limit?: string } }>("/api/logs", async (request) => ({ logs: await store.recentLogs(Number(request.query.limit ?? 100)) }));
  app.get("/v1/models", async () => listModels(store));
  app.post("/v1/chat/completions", async (request, reply) => proxyRequest(store, reply, "chat", request.body as Record<string, unknown>, "/v1/chat/completions"));
  app.post("/v1/responses", async (request, reply) => proxyRequest(store, reply, "responses", request.body as Record<string, unknown>, "/v1/responses"));

  await store.init();
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.CA_HOST ?? "127.0.0.1";
  const port = Number(process.env.CA_PORT ?? 8787);
  const app = await createApp();
  await app.listen({ host, port });
  console.log(`Codex Aggregation Lite listening on http://${host}:${port}`);
}
