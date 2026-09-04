# power-apps-mcp

A test MCP server for Power Apps / Power Platform. It exposes a Dataverse
environment and the Power Platform admin API as MCP tools, so an MCP client
(Claude Code, Claude Desktop, the MCP Inspector) can inspect tables, records,
canvas apps, model-driven apps, solutions, flows and environments.

It authenticates as a service principal using the OAuth 2.0 client-credentials
flow — no interactive sign-in, no user context. It is **read-only by default**.

## Requirements

- Node.js 20 or later
- A Dataverse environment URL (e.g. `https://yourorg.crm11.dynamics.com`)
- An Entra ID app registration with a client secret

## Setup

### 1. Register an app in Entra ID

In the Azure portal → **Entra ID → App registrations → New registration**. No
redirect URI is needed. Then:

- **Certificates & secrets** → new client secret; copy the *value* immediately.
- Note the **Application (client) ID** and **Directory (tenant) ID**.

For Dataverse access no API permission grant is required — the application user
below is what authorises it. For `list_environments` you additionally need the
service principal registered for Power Platform admin access:

```powershell
Install-Module -Name Microsoft.PowerApps.Administration.PowerShell
Add-PowerAppsAccount
New-PowerAppManagementApp -ApplicationId <client id>
```

### 2. Create the application user in Dataverse

In the [Power Platform admin center](https://admin.powerplatform.microsoft.com)
→ **Environments → your environment → Settings → Users + permissions → Application
users → New app user**. Pick the app registration, choose a business unit, and
assign a security role. For a read-only test rig, a role with organisation-scope
read privileges is enough; **System Administrator grants far more than this
server needs**.

### 3. Configure and build

```bash
npm install
cp .env.example .env   # then fill in your values
npm run build
npm test               # startup smoke test, no network calls
```

`.env` is gitignored. The server reads plain environment variables — it does not
parse `.env` itself, so either export them or let your MCP client pass them
through (below).

### 4. Point an MCP client at it

Claude Code:

```bash
claude mcp add power-apps \
  --env PP_TENANT_ID=... \
  --env PP_CLIENT_ID=... \
  --env PP_CLIENT_SECRET=... \
  --env DATAVERSE_URL=https://yourorg.crm11.dynamics.com \
  -- node /absolute/path/to/power-apps-mcp/dist/index.js
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "power-apps": {
      "command": "node",
      "args": ["/absolute/path/to/power-apps-mcp/dist/index.js"],
      "env": {
        "PP_TENANT_ID": "...",
        "PP_CLIENT_ID": "...",
        "PP_CLIENT_SECRET": "...",
        "DATAVERSE_URL": "https://yourorg.crm11.dynamics.com"
      }
    }
  }
}
```

To poke at it directly without a client: `npm run inspect`.

## Configuration

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PP_TENANT_ID` | yes | — | Entra directory (tenant) ID |
| `PP_CLIENT_ID` | yes | — | App registration client ID |
| `PP_CLIENT_SECRET` | yes | — | Client secret value |
| `DATAVERSE_URL` | yes | — | Org URL, no trailing slash |
| `DATAVERSE_API_VERSION` | no | `v9.2` | Web API version segment |
| `PP_ALLOW_WRITES` | no | `false` | `true` permits POST/PATCH/DELETE via `dataverse_request` |
| `PP_LOGIN_HOST` | no | `https://login.microsoftonline.com` | Sovereign clouds |
| `PP_BAP_HOST` | no | `https://api.bap.microsoft.com` | Sovereign clouds |

## Tools

| Tool | What it does |
| --- | --- |
| `whoami` | Calls Dataverse `WhoAmI`. Fastest check that auth and the URL are right. |
| `list_tables` | Table definitions with logical name, entity set name, display name. |
| `describe_table` | Columns of one table, with type and required level. |
| `query_records` | OData query: `$select`, `$filter`, `$orderby`, `$expand`, `$top`, `$count`. Formatted values included. |
| `get_record` | One record by GUID. |
| `list_canvas_apps` | Canvas apps from the `canvasapps` table. |
| `list_model_driven_apps` | Model-driven apps from `appmodules`. |
| `list_solutions` | Installed solutions, optionally unmanaged only. |
| `list_flows` | Flow definitions from `workflows`, by category (cloud, classic, business rule, action, BPF, desktop). |
| `list_environments` | Tenant environments via the Power Platform admin API. |
| `dataverse_request` | Raw Web API escape hatch for anything above not covered. |

A typical sequence: `whoami` → `list_tables` (find the entity set name) →
`describe_table` (find the columns) → `query_records`.

## Safety

- Writes are refused unless `PP_ALLOW_WRITES=true`; the typed tools are read-only
  regardless, so only `dataverse_request` can ever mutate data.
- Secrets are read from the environment and never logged. `.env` is gitignored.
- Grant the application user the narrowest security role that covers what you
  want to read. This is a test server — treat it as one and point it at a dev
  environment.

## Project layout

```
src/
  config.ts          environment configuration, validated at startup
  auth.ts            client-credentials tokens, cached per resource
  dataverse.ts       Web API client, OData helpers, write gate
  bap.ts             Power Platform admin API client
  tools/
    shared.ts        result helpers and the error guard
    records.ts       whoami, query_records, get_record, dataverse_request
    metadata.ts      list_tables, describe_table
    apps.ts          canvas/model-driven apps, solutions, flows
    admin.ts         list_environments
  index.ts           server wiring and stdio transport
scripts/smoke.mjs    startup + tools/list smoke test
```

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `AADSTS7000215` | Wrong client secret (the value, not the secret ID). |
| `AADSTS700016` | Client ID not found in that tenant. |
| Dataverse `401` | App registration has no application user in this environment. |
| Dataverse `403` on a table | Application user's security role lacks read on that table. |
| `list_environments` returns `403` | Service principal not registered via `New-PowerAppManagementApp`. |
| `columnsFellBackToAll: true` in a result | A `$select` column does not exist in this environment; the tool retried without it and returned all columns. |
