import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dataverseFetch, odataQuery, webApiRoot, type ODataCollection } from "../dataverse.js";
import { loadConfig } from "../config.js";
import { guard, json } from "./shared.js";

export function registerRecordTools(server: McpServer): void {
  server.registerTool(
    "whoami",
    {
      title: "WhoAmI",
      description:
        "Call the Dataverse WhoAmI function. The quickest way to confirm the app registration, " +
        "the application user and the environment URL are all wired up correctly.",
      inputSchema: {},
    },
    guard(async () => {
      const identity = await dataverseFetch<{
        UserId: string;
        BusinessUnitId: string;
        OrganizationId: string;
      }>({ path: "WhoAmI" });

      const config = loadConfig();
      return json({
        environment: config.dataverseUrl,
        apiVersion: config.apiVersion,
        readOnly: !config.allowWrites,
        userId: identity?.UserId,
        businessUnitId: identity?.BusinessUnitId,
        organizationId: identity?.OrganizationId,
      });
    }),
  );

  server.registerTool(
    "query_records",
    {
      title: "Query Dataverse records",
      description:
        "Run an OData query against a Dataverse table. Pass the entity set name (plural, e.g. " +
        '"accounts") which list_tables reports. Formatted values for lookups and choice columns ' +
        "are included, so option-set labels come back alongside the raw values.",
      inputSchema: {
        entitySetName: z.string().describe('Plural entity set name, e.g. "accounts", "cr123_projects".'),
        select: z.array(z.string()).optional().describe("Columns to return; omit for all."),
        filter: z.string().optional().describe('OData $filter, e.g. "statecode eq 0".'),
        orderby: z.string().optional().describe('OData $orderby, e.g. "createdon desc".'),
        expand: z.string().optional().describe('OData $expand, e.g. "primarycontactid($select=fullname)".'),
        top: z.number().int().min(1).max(500).default(25),
        count: z.boolean().default(false).describe("Include the total matching row count."),
      },
    },
    guard(async ({ entitySetName, select, filter, orderby, expand, top, count }) => {
      const query = odataQuery({
        $select: select?.join(","),
        $filter: filter,
        $orderby: orderby,
        $expand: expand,
        $top: top,
        $count: count ? "true" : undefined,
      });

      const result = await dataverseFetch<ODataCollection<Record<string, unknown>>>({
        path: `${entitySetName}${query}`,
        maxPageSize: top,
        includeFormattedValues: true,
      });

      return json({
        entitySetName,
        totalCount: result?.["@odata.count"],
        returned: result?.value.length ?? 0,
        hasMore: Boolean(result?.["@odata.nextLink"]),
        records: result?.value ?? [],
      });
    }),
  );

  server.registerTool(
    "get_record",
    {
      title: "Get a Dataverse record",
      description: "Fetch a single record by its primary key GUID.",
      inputSchema: {
        entitySetName: z.string().describe('Plural entity set name, e.g. "accounts".'),
        id: z.string().uuid().describe("Record GUID."),
        select: z.array(z.string()).optional(),
        expand: z.string().optional(),
      },
    },
    guard(async ({ entitySetName, id, select, expand }) => {
      const query = odataQuery({ $select: select?.join(","), $expand: expand });
      const record = await dataverseFetch<Record<string, unknown>>({
        path: `${entitySetName}(${id})${query}`,
        includeFormattedValues: true,
      });
      return json(record ?? null);
    }),
  );

  server.registerTool(
    "dataverse_request",
    {
      title: "Raw Dataverse Web API request",
      description:
        "Escape hatch for anything the typed tools do not cover: functions, actions, $batch-free " +
        "custom paths. The path is relative to the Web API root " +
        `(${"{org}"}/api/data/{version}/). Non-GET methods require PP_ALLOW_WRITES=true.`,
      inputSchema: {
        method: z.enum(["GET", "POST", "PATCH", "DELETE"]).default("GET"),
        path: z
          .string()
          .describe('Relative path with query string, e.g. "systemusers?$top=5" or "RetrieveVersion".'),
        body: z.record(z.unknown()).optional().describe("JSON body for POST/PATCH."),
      },
    },
    guard(async ({ method, path, body }) => {
      const result = await dataverseFetch({ method, path, body });
      return json({ root: webApiRoot(), method, path, result: result ?? null });
    }),
  );
}
