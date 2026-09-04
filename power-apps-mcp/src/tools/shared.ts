import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Wraps a value as a pretty-printed JSON tool result. */
export function json(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

export function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}

/**
 * Tool handlers surface failures to the model as isError results rather than
 * throwing, so the model can read the Dataverse message and correct its query
 * instead of the whole call blowing up.
 */
export function guard<Args>(
  handler: (args: Args) => Promise<CallToolResult>,
): (args: Args) => Promise<CallToolResult> {
  return async (args) => {
    try {
      return await handler(args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text", text: message }], isError: true };
    }
  };
}
