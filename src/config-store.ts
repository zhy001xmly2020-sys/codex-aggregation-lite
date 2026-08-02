import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { AppConfig, LogEntry, ModelMapping, ProviderConfig, PublicProvider, ResolvedModel } from "./types.js";
import { emptyConfig } from "./types.js";

const providerIdPattern = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const envNamePattern = /^[A-Z][A-Z0-9_]{1,63}$/;
const modelPattern = /^[^\s/]+\/[^\s/]+$/;

function ensureString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${field} is required`);
  return value.trim();
}

export function validateProvider(input: unknown): ProviderConfig {
  if (!input || typeof input !== "object") throw new Error("provider must be an object");
  const raw = input as Record<string, unknown>;
  const id = ensureString(raw.id, "id").toLowerCase();
  if (!providerIdPattern.test(id)) throw new Error("id must be 2-32 lowercase letters, numbers, _ or -");
  const displayName = ensureString(raw.displayName ?? id, "displayName");
  const protocol = ensureString(raw.protocol, "protocol");
  if (!(["openai-chat", "openai-responses", "anthropic"] as string[]).includes(protocol)) {
    throw new Error("protocol must be openai-chat, openai-responses, or anthropic");
  }
  const baseUrl = ensureString(raw.baseUrl, "baseUrl").replace(/\/+$/, "");
  const parsedUrl = new URL(baseUrl);
  if (!(["http:", "https:"] as string[]).includes(parsedUrl.protocol)) throw new Error("baseUrl must use http or https");
  const apiKeyEnv = ensureString(raw.apiKeyEnv, "apiKeyEnv").toUpperCase();
  if (!envNamePattern.test(apiKeyEnv)) throw new Error("apiKeyEnv must be an uppercase environment variable name");
  if (!Array.isArray(raw.models) || raw.models.length === 0) throw new Error("at least one model mapping is required");
  const models = raw.models.map((value, index) => {
    if (!value || typeof value !== "object") throw new Error(`models[${index}] must be an object`);
    const model = value as Record<string, unknown>;
    const source = ensureString(model.source, `models[${index}].source`);
    const exposed = ensureString(model.exposed, `models[${index}].exposed`);
    if (!modelPattern.test(exposed) || !exposed.startsWith(`${id}/`)) {
      throw new Error(`models[${index}].exposed must look like ${id}/model-name`);
    }
    return { source, exposed, ...(model.displayName ? { displayName: String(model.displayName).trim() } : {}) } satisfies ModelMapping;
  });
  const unique = new Set(models.map((model) => model.exposed));
  if (unique.size !== models.length) throw new Error("exposed model names must be unique");
  return {
    id,
    displayName,
    protocol: protocol as ProviderConfig["protocol"],
    baseUrl,
    apiKeyEnv,
    enabled: raw.enabled !== false,
    models
  };
}

function validateConfig(input: unknown): AppConfig {
  if (!input || typeof input !== "object") throw new Error("config must be an object");
  const raw = input as Record<string, unknown>;
  if (raw.version !== 1 || !Array.isArray(raw.providers)) throw new Error("unsupported config format");
  const providers = raw.providers.map(validateProvider);
  if (new Set(providers.map((provider) => provider.id)).size !== providers.length) throw new Error("provider ids must be unique");
  if (new Set(providers.flatMap((provider) => provider.models.map((model) => model.exposed))).size !== providers.flatMap((provider) => provider.models).length) {
    throw new Error("exposed model names must be globally unique");
  }
  return { version: 1, providers };
}

export class ConfigStore {
  readonly dataDir: string;
  readonly configPath: string;
  readonly logPath: string;

  constructor(dataDir = process.env.CA_DATA_DIR ?? resolve(process.cwd(), "data")) {
    this.dataDir = resolve(dataDir);
    this.configPath = resolve(this.dataDir, "providers.json");
    this.logPath = resolve(this.dataDir, "requests.jsonl");
  }

  async init(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    try {
      await readFile(this.configPath, "utf8");
    } catch {
      await this.saveConfig(emptyConfig());
    }
  }

  async getConfig(): Promise<AppConfig> {
    const raw = JSON.parse(await readFile(this.configPath, "utf8")) as unknown;
    return validateConfig(raw);
  }

  async saveConfig(config: AppConfig): Promise<void> {
    const validated = validateConfig(config);
    const temporary = `${this.configPath}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
    await rename(temporary, this.configPath);
  }

  async upsertProvider(input: unknown): Promise<ProviderConfig> {
    const provider = validateProvider(input);
    const config = await this.getConfig();
    const existingIndex = config.providers.findIndex((item) => item.id === provider.id);
    if (existingIndex >= 0) config.providers[existingIndex] = provider;
    else config.providers.push(provider);
    await this.saveConfig(config);
    return provider;
  }

  async removeProvider(id: string): Promise<boolean> {
    const config = await this.getConfig();
    const before = config.providers.length;
    config.providers = config.providers.filter((provider) => provider.id !== id);
    if (before === config.providers.length) return false;
    await this.saveConfig(config);
    return true;
  }

  async publicProviders(): Promise<PublicProvider[]> {
    const config = await this.getConfig();
    return config.providers.map((provider) => ({
      ...provider,
      apiKeyConfigured: Boolean(process.env[provider.apiKeyEnv]),
      apiKeyEnv: provider.apiKeyEnv
    }));
  }

  async resolveModel(modelName: string): Promise<ResolvedModel> {
    const config = await this.getConfig();
    for (const provider of config.providers) {
      const mapping = provider.models.find((item) => item.exposed === modelName);
      if (provider.enabled && mapping) return { provider, mapping };
    }
    throw new Error(`model not found: ${modelName}`);
  }

  apiKeyFor(provider: ProviderConfig): string {
    const key = process.env[provider.apiKeyEnv];
    if (!key) throw new Error(`missing environment variable ${provider.apiKeyEnv}`);
    return key;
  }

  async appendLog(entry: LogEntry): Promise<void> {
    await mkdir(dirname(this.logPath), { recursive: true });
    await writeFile(this.logPath, `${JSON.stringify(entry)}\n`, { encoding: "utf8", flag: "a" });
  }

  async recentLogs(limit = 100): Promise<LogEntry[]> {
    try {
      const lines = (await readFile(this.logPath, "utf8")).trim().split("\n").filter(Boolean).slice(-Math.min(Math.max(limit, 1), 500));
      return lines.map((line) => JSON.parse(line) as LogEntry).reverse();
    } catch {
      return [];
    }
  }
}

export { validateConfig };
