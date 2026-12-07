import http from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

type Block = { type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown };
export interface Script {
  id: string;
  match: string;
  turns: { content: Block[] }[];
}
type OutBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };
interface Msg {
  role: string;
  content: string | { type?: string; text?: string }[];
}

const GENERIC = "Mock reply: no scripted scenario matched this request.";
const defaultScriptsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts");

export function loadScripts(dir: string): Script[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Script);
}

function textOf(m: Msg): string {
  if (typeof m.content === "string") return m.content;
  return (m.content ?? []).map((b) => (b.type === "text" ? (b.text ?? "") : "")).join("\n");
}

function pickTurn(
  scripts: Script[],
  messages: Msg[],
  forced: string | undefined,
): { blocks: OutBlock[]; stop: "tool_use" | "end_turn" } {
  const first = messages.find((m) => m.role === "user");
  const text = first ? textOf(first) : "";
  const script =
    (forced && scripts.find((s) => s.id === forced)) || scripts.find((s) => text.includes(s.match));
  const turnIdx = messages.filter((m) => m.role === "assistant").length;
  const turn = script?.turns[turnIdx];
  if (!script || !turn) return { blocks: [{ type: "text", text: GENERIC }], stop: "end_turn" };
  const blocks = turn.content.map((b, i): OutBlock =>
    b.type === "text"
      ? b
      : { type: "tool_use", id: `toolu_mock_${script.id}_${turnIdx}_${i}`, name: b.name, input: b.input },
  );
  return { blocks, stop: blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" };
}

const approxTokens = (v: unknown) => Math.max(1, Math.ceil(JSON.stringify(v ?? "").length / 4));

function errorBody(type: string, message: string) {
  return JSON.stringify({ type: "error", error: { type, message } });
}

function sse(res: http.ServerResponse, type: string, data: object) {
  res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
}

function stream(res: http.ServerResponse, base: object, blocks: OutBlock[], stop: string, inTok: number) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  sse(res, "message_start", { message: { ...base, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inTok, output_tokens: 1 } } });
  let outTok = 0;
  blocks.forEach((b, index) => {
    if (b.type === "text") {
      sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
      sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
      outTok += approxTokens(b.text);
    } else {
      sse(res, "content_block_start", { index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
      const json = JSON.stringify(b.input);
      const mid = Math.ceil(json.length / 2);
      for (const partial_json of [json.slice(0, mid), json.slice(mid)]) {
        sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json } });
      }
      outTok += approxTokens(json);
    }
    sse(res, "content_block_stop", { index });
  });
  sse(res, "message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: outTok } });
  sse(res, "message_stop", {});
  res.end();
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function startMockAnthropic(opts: { port?: number; scriptsDir?: string } = {}) {
  const scripts = loadScripts(opts.scriptsDir ?? defaultScriptsDir);
  let counter = 0;

  const server = http.createServer(async (req, res) => {
    const path = (req.url ?? "").split("?")[0];
    const json = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body);
    };
    if (req.method !== "POST" || (path !== "/v1/messages" && path !== "/v1/messages/count_tokens")) {
      return json(404, errorBody("not_found_error", `Not found: ${req.method} ${path}`));
    }
    let body: { model?: string; stream?: boolean; messages?: Msg[] };
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {
      return json(400, errorBody("invalid_request_error", "Invalid JSON body"));
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (path.endsWith("/count_tokens")) {
      return json(200, JSON.stringify({ input_tokens: approxTokens(body) }));
    }
    const forced = req.headers["x-mock-scenario"];
    const { blocks, stop } = pickTurn(scripts, messages, Array.isArray(forced) ? forced[0] : forced);
    const inTok = approxTokens(messages);
    const base = { id: `msg_mock_${String(++counter).padStart(6, "0")}`, type: "message", role: "assistant", model: body.model ?? "mock" };
    if (body.stream) return stream(res, base, blocks, stop, inTok);
    const outTok = approxTokens(blocks);
    json(200, JSON.stringify({ ...base, content: blocks, stop_reason: stop, stop_sequence: null, usage: { input_tokens: inTok, output_tokens: outTok } }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 4200, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
