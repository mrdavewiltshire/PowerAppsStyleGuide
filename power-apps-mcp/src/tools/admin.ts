import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { bapFetch } from "../bap.js";
import { guard, json } from "./shared.js";

interface BapEnvironment {
  id: string;
  name: string;
  location?: string;
  properties?: {
    displayName?: string;
    environmentSku?: string;
    createdTime?: string;
    states?: { management?: { id?: string } };
    linkedEnvironmentMetadata?: { instanceUrl?: string; uniqueName?: string; version?: string };
  };
}

export function registerAdminTools(server: McpServer): void {
  server.registerTool(
    "list_environments",
    {
      title: "List Power Platform environments",
      description:
        "List environments in the tenant via the Power Platform admin API. Requires the service " +
        "principal to be registered with New-PowerAppManagementApp; without that the API returns " +
        "403 even though Dataverse access works. Use the returned instanceUrl as DATAVERSE_URL to " +
        "point this server at a different environment.",
      inputSchema: {
        scope: z
          .enum(["admin", "user"])
          .default("admin")
          .describe('"admin" lists every environment in the tenant; "user" only those the principal can see.'),
      },
    },
    guard(async ({ scope }) => {
      const path =
        scope === "admin"
          ? "providers/Microsoft.BusinessAppPlatform/scopes/admin/environments?api-version=2020-10-01"
          : "providers/Microsoft.BusinessAppPlatform/environments?api-version=2020-10-01";

      const result = await bapFetch<{ value: BapEnvironment[] }>(path);
      const environments = (result.value ?? []).map((environment) => ({
        name: environment.name,
        displayName: environment.properties?.displayName,
        sku: environment.properties?.environmentSku,
        location: environment.location,
        state: environment.properties?.states?.management?.id,
        createdTime: environment.properties?.createdTime,
        instanceUrl: environment.properties?.linkedEnvironmentMetadata?.instanceUrl,
        uniqueName: environment.properties?.linkedEnvironmentMetadata?.uniqueName,
        version: environment.properties?.linkedEnvironmentMetadata?.version,
      }));

      return json({ scope, count: environments.length, environments });
    }),
  );
}
