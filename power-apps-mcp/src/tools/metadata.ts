import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { dataverseFetch, odataQuery, type ODataCollection } from "../dataverse.js";
import { guard, json } from "./shared.js";

interface EntityDefinition {
  LogicalName: string;
  SchemaName: string;
  EntitySetName: string;
  IsCustomEntity: boolean;
  DisplayName?: { UserLocalizedLabel?: { Label?: string } | null };
  PrimaryIdAttribute?: string;
  PrimaryNameAttribute?: string;
}

interface AttributeDefinition {
  LogicalName: string;
  AttributeType: string;
  IsPrimaryId: boolean;
  IsPrimaryName: boolean;
  RequiredLevel?: { Value?: string };
  DisplayName?: { UserLocalizedLabel?: { Label?: string } | null };
}

const label = (value: { UserLocalizedLabel?: { Label?: string } | null } | undefined): string | null =>
  value?.UserLocalizedLabel?.Label ?? null;

export function registerMetadataTools(server: McpServer): void {
  server.registerTool(
    "list_tables",
    {
      title: "List Dataverse tables",
      description:
        "List table (entity) definitions in the connected Dataverse environment. Use this first to " +
        "discover the logical name and entity set name needed by query_records.",
      inputSchema: {
        search: z
          .string()
          .optional()
          .describe("Case-insensitive substring matched against logical name and display name."),
        customOnly: z.boolean().default(false).describe("Only return custom tables."),
        top: z.number().int().min(1).max(500).default(100),
      },
    },
    guard(async ({ search, customOnly, top }) => {
      const query = odataQuery({
        $select: "LogicalName,SchemaName,EntitySetName,IsCustomEntity,DisplayName,PrimaryIdAttribute,PrimaryNameAttribute",
        $filter: customOnly ? "IsCustomEntity eq true" : undefined,
      });
      const result = await dataverseFetch<ODataCollection<EntityDefinition>>({
        path: `EntityDefinitions${query}`,
      });

      const needle = search?.toLowerCase();
      const tables = (result?.value ?? [])
        .map((entity) => ({
          logicalName: entity.LogicalName,
          entitySetName: entity.EntitySetName,
          displayName: label(entity.DisplayName),
          isCustom: entity.IsCustomEntity,
          primaryId: entity.PrimaryIdAttribute,
          primaryName: entity.PrimaryNameAttribute,
        }))
        .filter((entity) =>
          !needle ||
          entity.logicalName.toLowerCase().includes(needle) ||
          (entity.displayName ?? "").toLowerCase().includes(needle),
        )
        .sort((a, b) => a.logicalName.localeCompare(b.logicalName));

      return json({ count: tables.length, truncated: tables.length > top, tables: tables.slice(0, top) });
    }),
  );

  server.registerTool(
    "describe_table",
    {
      title: "Describe a Dataverse table",
      description:
        "Return the columns (attributes) of a table, so you know what is valid in a $select or $filter.",
      inputSchema: {
        logicalName: z.string().describe('Table logical name, e.g. "account" or "cr123_project".'),
        attributeTypes: z
          .array(z.string())
          .optional()
          .describe('Optional filter on AttributeType, e.g. ["String", "Lookup"].'),
      },
    },
    guard(async ({ logicalName, attributeTypes }) => {
      const entity = await dataverseFetch<EntityDefinition>({
        path: `EntityDefinitions(LogicalName='${logicalName}')${odataQuery({
          $select: "LogicalName,SchemaName,EntitySetName,IsCustomEntity,DisplayName,PrimaryIdAttribute,PrimaryNameAttribute",
        })}`,
      });

      const attributes = await dataverseFetch<ODataCollection<AttributeDefinition>>({
        path: `EntityDefinitions(LogicalName='${logicalName}')/Attributes${odataQuery({
          $select: "LogicalName,AttributeType,IsPrimaryId,IsPrimaryName,RequiredLevel,DisplayName",
        })}`,
      });

      const wanted = attributeTypes?.map((type) => type.toLowerCase());
      const columns = (attributes?.value ?? [])
        .filter((attribute) => !wanted || wanted.includes(attribute.AttributeType.toLowerCase()))
        .map((attribute) => ({
          logicalName: attribute.LogicalName,
          type: attribute.AttributeType,
          displayName: label(attribute.DisplayName),
          required: attribute.RequiredLevel?.Value ?? null,
          isPrimaryId: attribute.IsPrimaryId,
          isPrimaryName: attribute.IsPrimaryName,
        }))
        .sort((a, b) => a.logicalName.localeCompare(b.logicalName));

      return json({
        table: {
          logicalName: entity?.LogicalName,
          entitySetName: entity?.EntitySetName,
          displayName: label(entity?.DisplayName),
          isCustom: entity?.IsCustomEntity,
          primaryId: entity?.PrimaryIdAttribute,
          primaryName: entity?.PrimaryNameAttribute,
        },
        columnCount: columns.length,
        columns,
      });
    }),
  );
}
