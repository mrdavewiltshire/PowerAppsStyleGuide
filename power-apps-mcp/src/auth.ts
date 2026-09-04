import { loadConfig } from "./config.js";

/**
 * OAuth 2.0 client-credentials tokens, cached per resource until shortly
 * before they expire. Dataverse and the Power Platform admin APIs are separate
 * resources and need separate tokens, hence the keyed cache.
 */

interface CachedToken {
  accessToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

const cache = new Map<string, CachedToken>();

/** Refresh this long before actual expiry so an in-flight call never 401s. */
const EXPIRY_SKEW_MS = 60_000;

export class AuthError extends Error {}

export async function getAccessToken(resource: string): Promise<string> {
  const now = Date.now();
  const hit = cache.get(resource);
  if (hit && hit.expiresAt - EXPIRY_SKEW_MS > now) {
    return hit.accessToken;
  }

  const config = loadConfig();
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    scope: `${resource}/.default`,
  });

  const response = await fetch(`${config.loginHost}/${config.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });

  const text = await response.text();
  if (!response.ok) {
    // Entra returns error_description with the AADSTS code, which is by far the
    // most useful thing to surface — it names the actual misconfiguration.
    let detail = text;
    try {
      const parsed = JSON.parse(text) as { error_description?: string };
      if (parsed.error_description) detail = parsed.error_description.split("\r\n")[0] ?? detail;
    } catch {
      /* fall back to the raw body */
    }
    throw new AuthError(`Token request failed (${response.status}) for ${resource}: ${detail}`);
  }

  const token = JSON.parse(text) as { access_token: string; expires_in: number };
  cache.set(resource, {
    accessToken: token.access_token,
    expiresAt: now + token.expires_in * 1000,
  });
  return token.access_token;
}
