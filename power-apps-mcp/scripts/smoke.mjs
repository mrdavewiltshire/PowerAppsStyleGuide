/**
 * Startup smoke test: launches the built server over stdio with dummy
 * credentials and asserts it completes the MCP handshake and advertises its
 * tools. No network calls are made — this checks wiring, not Dataverse access.
 *
 *   npm run build && node scripts/smoke.mjs
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const EXPECTED_TOOLS = [
  "whoami",
  "query_records",
  "get_record",
  "dataverse_request",
  "list_tables",
  "describe_table",
  "list_canvas_apps",
  "list_model_driven_apps",
  "list_solutions",
  "list_flows",
  "list_environments",
];

const child = spawn(process.execPath, ["dist/index.js"], {
  stdio: ["pipe", "pipe", "inherit"],
  env: {
    ...process.env,
    PP_TENANT_ID: "00000000-0000-0000-0000-000000000000",
    PP_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
    PP_CLIENT_SECRET: "dummy",
    DATAVERSE_URL: "https://example.crm11.dynamics.com",
  },
});

const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
const responses = new Map();

createInterface({ input: child.stdout }).on("line", (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  if (message.id !== undefined) responses.set(message.id, message);
});

const waitFor = (id, timeoutMs = 10_000) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = setInterval(() => {
      const message = responses.get(id);
      if (message) {
        clearInterval(poll);
        resolve(message);
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(poll);
        reject(new Error(`Timed out waiting for response ${id}`));
      }
    }, 25);
  });

let failed = false;
try {
  send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smoke", version: "0.0.0" },
    },
  });
  const initialized = await waitFor(1);
  console.log(`handshake ok: ${initialized.result.serverInfo.name} ${initialized.result.serverInfo.version}`);

  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const listed = await waitFor(2);

  const names = listed.result.tools.map((tool) => tool.name).sort();
  console.log(`tools advertised (${names.length}): ${names.join(", ")}`);

  const missing = EXPECTED_TOOLS.filter((name) => !names.includes(name));
  if (missing.length) throw new Error(`Missing tools: ${missing.join(", ")}`);

  // Every tool must carry a description; a nameless tool is useless to a model.
  const undescribed = listed.result.tools.filter((tool) => !tool.description);
  if (undescribed.length) {
    throw new Error(`Tools without a description: ${undescribed.map((t) => t.name).join(", ")}`);
  }

  console.log("smoke test passed");
} catch (error) {
  failed = true;
  console.error(`smoke test failed: ${error.message}`);
} finally {
  child.kill();
}

process.exit(failed ? 1 : 0);
