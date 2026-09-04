import { getAccessToken } from "./auth.js";
import { loadConfig } from "./config.js";

export class DataverseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorCode?: string,
  ) {
    super(message);
  }
}

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface RequestOptions {
  method?: HttpMethod;
  /** Path relative to the Web API root, e.g. "accounts?$top=5" or "WhoAmI". */
  path: string;
  body?: unknown;
  /** Extra OData preferences, merged over the defaults. */
  headers?: Record<string, string>;
  /** Adds Prefer: odata.maxpagesize=N. */
  maxPageSize?: number;
  /** Adds Prefer: odata.include-annotations="*" so lookups/optionsets resolve to labels. */
  includeFormattedValues?: boolean;
}

export function webApiRoot(): string {
  const { dataverseUrl, apiVersion } = loadConfig();
  return `${dataverseUrl}/api/data/${apiVersion}`;
}

/**
 * Single entry point for every Dataverse call. Returns parsed JSON, or
 * undefined for 204 responses (deletes and some updates).
 */
export async function dataverseFetch<T = unknown>(options: RequestOptions): Promise<T | undefined> {
  const config = loadConfig();
  const method = options.method ?? "GET";

  if (method !== "GET" && !config.allowWrites) {
    throw new DataverseError(
      `Refusing ${method}: this server is read-only. Set PP_ALLOW_WRITES=true to enable writes.`,
      403,
    );
  }

  const token = await getAccessToken(config.dataverseUrl);
  const prefer: string[] = [];
  if (options.maxPageSize) prefer.push(`odata.maxpagesize=${options.maxPageSize}`);
  if (options.includeFormattedValues) prefer.push('odata.include-annotations="*"');

  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: "application/json",
    "content-type": "application/json; charset=utf-8",
    "odata-maxversion": "4.0",
    "odata-version": "4.0",
    ...(prefer.length ? { prefer: prefer.join(",") } : {}),
    ...options.headers,
  };

  const url = `${webApiRoot()}/${options.path.replace(/^\/+/, "")}`;
  const response = await fetch(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (response.status === 204) return undefined;

  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 2000);
    let code: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
      if (parsed.error?.message) message = parsed.error.message;
      code = parsed.error?.code;
    } catch {
      /* non-JSON error body, keep the raw text */
    }
    throw new DataverseError(message, response.status, code);
  }

  return text ? (JSON.parse(text) as T) : undefined;
}

export interface ODataCollection<T> {
  value: T[];
  "@odata.nextLink"?: string;
  "@odata.count"?: number;
}

/** Builds a query string from OData system options, skipping empty ones. */
export function odataQuery(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}
