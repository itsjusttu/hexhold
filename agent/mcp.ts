// A minimal MCP client over stdio: start gnomcp, shake hands, call tools.
// MCP's stdio transport is JSON-RPC 2.0, one message per line.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

interface Reply {
  id: number;
  result?: { content?: { type: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
  error?: { code: number; message: string };
}

export class ToolError extends Error {}

export class Mcp {
  private proc: ChildProcessWithoutNullStreams;
  private next = 1;
  private waiting = new Map<number, (r: Reply) => void>();

  private constructor(command: string, args: string[]) {
    this.proc = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stderr.on("data", (d) => process.env.MCP_DEBUG && process.stderr.write(d));
    createInterface({ input: this.proc.stdout }).on("line", (line) => {
      let msg: Reply;
      try {
        msg = JSON.parse(line);
      } catch {
        return; // not a protocol message
      }
      this.waiting.get(msg.id)?.(msg);
      this.waiting.delete(msg.id);
    });
  }

  static async start(command: string, args: string[] = []): Promise<Mcp> {
    const mcp = new Mcp(command, args);
    await mcp.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "hexhold-agent", version: "1.0.0" },
    });
    mcp.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    return mcp;
  }

  private send(msg: object): void {
    this.proc.stdin.write(JSON.stringify(msg) + "\n");
  }

  private request(method: string, params: object): Promise<Reply> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method}: no answer from gnomcp`)), 120_000);
      this.waiting.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  async tools(): Promise<string[]> {
    const r = await this.request("tools/list", {});
    return ((r.result as { tools?: { name: string }[] })?.tools ?? []).map((t) => t.name);
  }

  // call runs a tool and returns its text output.
  async call(name: string, args: Record<string, unknown>): Promise<string> {
    const r = await this.request("tools/call", { name, arguments: args });
    if (r.error) throw new ToolError(`${name}: ${r.error.message}`);
    const text = (r.result?.content ?? []).map((c) => c.text ?? "").join("\n");
    if (r.result?.isError) throw new ToolError(`${name}: ${text}`);
    return text;
  }

  close(): void {
    this.proc.stdin.end();
    this.proc.kill();
  }
}
