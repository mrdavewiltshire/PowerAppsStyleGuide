import { getAccessToken } from "./auth.js";
import { loadConfig } from "./config.js";

/**
 * Power Platform "BAP" admin API — the tenant-level surface that lists
 * environments. Note that a service principal must be registered as a Power
 * Platform admin (New-PowerAppManagementApp) before these endpoints return
 * anything; Dataverse access alone is not enough.
 */

export class BapError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function bapFetch<T = unknown>(path: string): Promise<T> {
  const config = loadConfig();
  const token = await getAccessToken(config.bapHost);

  const response = await fetch(`${config.bapHost}/${path.replace(/^\/+/, "")}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
  });

  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 2000);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      /* keep raw text */
    }
    if (response.status === 401 || response.status === 403) {
      message +=
        "\n\nHint: service principals must be registered for Power Platform admin access " +
        "(PowerShell: New-PowerAppManagementApp -ApplicationId <client id>) before this API responds.";
    }
    throw new BapError(message, response.status);
  }

  return JSON.parse(text) as T;
}
