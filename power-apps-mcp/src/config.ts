/**
 * Configuration is read once at startup from the environment. The server is
 * launched by an MCP client (Claude Code, Claude Desktop, the Inspector), so
 * the client's config file is the place these values get set.
 */

export interface Config {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  /** Dataverse org URL, normalised without a trailing slash. */
  dataverseUrl: string;
  /** Web API version segment, e.g. "v9.2". */
  apiVersion: string;
  /** When false, dataverse_request refuses anything other than GET. */
  allowWrites: boolean;
  loginHost: string;
  bapHost: string;
}

class ConfigError extends Error {}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new ConfigError(
      `Missing required environment variable ${name}. See .env.example for the full list.`,
    );
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

let cached: Config | undefined;

export function loadConfig(): Config {
  if (cached) return cached;

  const dataverseUrl = required("DATAVERSE_URL").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(dataverseUrl)) {
    throw new ConfigError(`DATAVERSE_URL must be an https URL, got "${dataverseUrl}".`);
  }

  cached = {
    tenantId: required("PP_TENANT_ID"),
    clientId: required("PP_CLIENT_ID"),
    clientSecret: required("PP_CLIENT_SECRET"),
    dataverseUrl,
    apiVersion: optional("DATAVERSE_API_VERSION", "v9.2"),
    allowWrites: optional("PP_ALLOW_WRITES", "false").toLowerCase() === "true",
    loginHost: optional("PP_LOGIN_HOST", "https://login.microsoftonline.com").replace(/\/+$/, ""),
    bapHost: optional("PP_BAP_HOST", "https://api.bap.microsoft.com").replace(/\/+$/, ""),
  };
  return cached;
}
