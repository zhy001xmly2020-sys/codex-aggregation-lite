export type ProviderProtocol = "openai-chat" | "openai-responses" | "anthropic";

export interface ModelMapping {
  source: string;
  exposed: string;
  displayName?: string;
}

export interface ProviderConfig {
  id: string;
  displayName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKeyEnv: string;
  enabled: boolean;
  models: ModelMapping[];
}

export interface AppConfig {
  version: 1;
  providers: ProviderConfig[];
}

export interface ResolvedModel {
  provider: ProviderConfig;
  mapping: ModelMapping;
}

export interface PublicProvider extends Omit<ProviderConfig, "apiKeyEnv"> {
  apiKeyConfigured: boolean;
  apiKeyEnv: string;
}

export interface LogEntry {
  at: string;
  method: string;
  path: string;
  model?: string;
  provider?: string;
  status: number;
  durationMs: number;
  error?: string;
}

export const emptyConfig = (): AppConfig => ({ version: 1, providers: [] });
