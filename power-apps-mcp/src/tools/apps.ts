import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  dataverseFetch,
  odataQuery,
  DataverseError,
  type ODataCollection,
} from "../dataverse.js";
import { guard, json } from "./shared.js";

type Row = Record<string, unknown>;

/**
 * A few of these tables (canvasapps especially) vary in shape between
 * environments and Dataverse versions, so a $select naming a column that is not
 * present hard-fails the whole request. Retry once without $select rather than
 * making the caller guess which column was the problem.
 */
async function selectWithFallback(
  entitySetName: string,
  select: string,
  rest: Record<string, string | number | undefined>,
): Promise<{ rows: Row[]; usedFallback: boolean }> {
  try {
    const result = await dataverseFetch<ODataCollection<Row>>({
      path: `${entitySetName}${odataQuery({ $select: select, ...rest })}`,
      includeFormattedValues: true,
    });
    return { rows: result?.value ?? [], usedFallback: false };
  } catch (error) {
    if (!(error instanceof DataverseError) || error.status !== 400) throw error;
    const result = await dataverseFetch<ODataCollection<Row>>({
      path: `${entitySetName}${odataQuery(rest)}`,
      includeFormattedValues: true,
    });
    return { rows: result?.value ?? [], usedFallback: true };
  }
}

const topArg = z.number().int().min(1).max(250).default(50);

export function registerAppTools(server: McpServer): void {
  server.registerTool(
    "list_canvas_apps",
    {
      title: "List canvas apps",
      description:
        "List canvas apps in the environment, read from the Dataverse canvasapps table. " +
        "Includes the app version and owner so you can spot stale or orphaned apps.",
      inputSchema: {
        search: z.string().optional().describe("Case-insensitive substring matched on display name."),
        top: topArg,
      },
    },
    guard(async ({ search, top }) => {
      const { rows, usedFallback } = await selectWithFallback(
        "canvasapps",
        "canvasappid,name,displayname,appversion,status,createdtime,lastmodifiedtime,_ownerid_value",
        { $top: top, $orderby: "displayname asc" },
      );

      const needle = search?.toLowerCase();
      const apps = rows.filter(
        (row) => !needle || String(row["displayname"] ?? "").toLowerCase().includes(needle),
      );
      return json({ count: apps.length, columnsFellBackToAll: usedFallback, apps });
    }),
  );

  server.registerTool(
    "list_model_driven_apps",
    {
      title: "List model-driven apps",
      description: "List model-driven apps (appmodules) in the environment.",
      inputSchema: { top: topArg },
    },
    guard(async ({ top }) => {
      const { rows, usedFallback } = await selectWithFallback(
        "appmodules",
        "appmoduleid,name,uniquename,description,url,statecode,createdon,modifiedon",
        { $top: top, $orderby: "name asc" },
      );
      return json({ count: rows.length, columnsFellBackToAll: usedFallback, apps: rows });
    }),
  );

  server.registerTool(
    "list_solutions",
    {
      title: "List solutions",
      description:
        "List solutions installed in the environment. Unmanaged solutions are where " +
        "development happens; managed ones came from a deployment.",
      inputSchema: {
        includeManaged: z.boolean().default(true),
        top: topArg,
      },
    },
    guard(async ({ includeManaged, top }) => {
      const { rows, usedFallback } = await selectWithFallback(
        "solutions",
        "solutionid,uniquename,friendlyname,version,ismanaged,isvisible,installedon,_publisherid_value",
        {
          $top: top,
          $orderby: "friendlyname asc",
          $filter: includeManaged ? "isvisible eq true" : "isvisible eq true and ismanaged eq false",
        },
      );
      return json({ count: rows.length, columnsFellBackToAll: usedFallback, solutions: rows });
    }),
  );

  server.registerTool(
    "list_flows",
    {
      title: "List Power Automate flows",
      description:
        "List flow definitions from the Dataverse workflows table. Defaults to modern cloud " +
        "flows; pass a different category for classic workflows, business rules or BPFs.",
      inputSchema: {
        category: z
          .enum(["cloud", "classic", "businessRule", "action", "businessProcessFlow", "desktop"])
          .default("cloud"),
        activeOnly: z.boolean().default(false),
        top: topArg,
      },
    },
    guard(async ({ category, activeOnly, top }) => {
      const categoryCodes: Record<typeof category, number> = {
        classic: 0,
        // 1 is dialog, retired.
        businessRule: 2,
        action: 3,
        businessProcessFlow: 4,
        cloud: 5,
        desktop: 6,
      };

      // type eq 1 selects the definition rows rather than per-record activations.
      const filters = [`category eq ${categoryCodes[category]}`, "type eq 1"];
      if (activeOnly) filters.push("statecode eq 1");

      const { rows, usedFallback } = await selectWithFallback(
        "workflows",
        "workflowid,name,category,statecode,statuscode,createdon,modifiedon,_ownerid_value",
        { $top: top, $orderby: "name asc", $filter: filters.join(" and ") },
      );
      return json({ category, count: rows.length, columnsFellBackToAll: usedFallback, flows: rows });
    }),
  );
}
