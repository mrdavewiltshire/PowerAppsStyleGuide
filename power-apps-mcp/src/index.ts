#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { registerMetadataTools } from "./tools/metadata.js";
import { registerRecordTools } from "./tools/records.js";
import { registerAppTools } from "./tools/apps.js";
import { registerAdminTools } from "./tools/admin.js";

async function main(): Promise<void> {
  // Fail fast and loudly on stderr: an MCP client shows a server that exits at
  // startup as "failed to connect", and this message is what explains why.
  const config = loadConfig();

  const server = new McpServer(
    { name: "power-apps-mcp", version: "0.1.0" },
    {
      instructions:
        "Tools for inspecting a Power Platform environment. Start with whoami to confirm " +
        "connectivity, list_tables to discover entity set names, then query_records to read data. " +
        "list_canvas_apps, list_model_driven_apps, list_solutions and list_flows cover the " +
        "maker-facing objects. dataverse_request is the escape hatch for anything else.",
    },
  );

  registerRecordTools(server);
  registerMetadataTools(server);
  registerAppTools(server);
  registerAdminTools(server);

  await server.connect(new StdioServerTransport());
  process.stderr.write(
    `power-apps-mcp ready — ${config.dataverseUrl} (${config.allowWrites ? "writes enabled" : "read-only"})\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`power-apps-mcp failed to start: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
