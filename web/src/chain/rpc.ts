// Free reads straight from a gno.land RPC node: no backend, no database.

export class ChainError extends Error {
  // missing is set when the realm or package is not live on this chain.
  readonly missing: boolean;
  // network is set when no node answered: the chain itself may be fine.
  readonly network: boolean;

  constructor(message: string, missing = false, network = false) {
    super(message);
    this.missing = missing;
    this.network = network;
  }
}

// How the nodes are answering: "slow" while a read is being retried, "down"
// when every try failed. Pages show a banner for both.
export type Health = "ok" | "slow" | "down";
const listeners = new Set<(h: Health) => void>();
let health: Health = "ok";

export function onHealth(cb: (h: Health) => void): () => void {
  listeners.add(cb);
  cb(health);
  return () => listeners.delete(cb);
}

export function setHealth(h: Health): void {
  if (h === health) return;
  health = h;
  for (const cb of listeners) cb(h);
}

const tries = 4; // per read, spread over the nodes
const defaultTimeoutMs = 25_000; // an arena Simulate can take a while on a busy node
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TxResult {
  height: number;
  events: { type?: string; pkg_path?: string; attrs?: { key: string; value: string }[] }[];
}

// Retry marks a failure worth another try: the node, not the query, failed.
class Retry extends Error {}

export class Rpc {
  readonly urls: string[];
  private next = 0; // the node that answered last
  private readonly timeoutMs: number;

  // timeoutMs is how long one try may take; scripts that capture a whole
  // battle allow more than a page does.
  constructor(urls: string[], timeoutMs = defaultTimeoutMs) {
    this.urls = urls;
    this.timeoutMs = timeoutMs;
  }

  // query runs an ABCI query and returns its data as text. A node that is
  // down, times out or answers 5xx is tried again, with growing waits, and
  // the next node in the list gets its turn.
  async query(path: string, data: string): Promise<string> {
    return new TextDecoder().decode(await this.raw(path, new TextEncoder().encode(data)));
  }

  // raw is query on bytes, for the paths that speak protobuf.
  async raw(path: string, data: Uint8Array): Promise<Uint8Array> {
    let last = "";
    for (let k = 0; k < tries; k++) {
      if (k > 0) {
        setHealth("slow");
        await pause(1000 * 2 ** (k - 1));
      }
      const url = this.urls[(this.next + k) % this.urls.length];
      try {
        const out = await this.once(url, path, data);
        this.next = this.urls.indexOf(url);
        setHealth("ok");
        return out;
      } catch (err) {
        if (!(err instanceof Retry)) {
          setHealth("ok"); // the node answered; the query itself failed
          throw err;
        }
        last = err.message;
      }
    }
    setHealth("down");
    throw new ChainError(`The testnet is not answering (${last}). Try again in a minute.`, false, true);
  }

  private async once(url: string, path: string, data: Uint8Array): Promise<Uint8Array> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "abci_query", params: { path, data: toBase64(data) } }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new Retry((err as Error).name === "TimeoutError" ? "timed out" : "no connection");
    }
    if (res.status >= 500 || res.status === 429) throw new Retry(`HTTP ${res.status}`);
    if (!res.ok) throw new ChainError(`The node answered HTTP ${res.status}`);
    const body = await res.json().catch(() => null);
    const answer = body?.result?.response;
    const out = answer?.ResponseBase;
    if (!out) throw new Retry(body?.error?.message ?? body?.error?.data ?? "no answer");
    if (out.Error) {
      const log: string = out.Log ?? "";
      if (/deadline exceeded|timeout/i.test(log)) throw new Retry("node timeout");
      throw new ChainError(cleanLog(log) || "The query failed", /package not found/.test(log));
    }
    return fromBase64(out.Data ?? answer.Value ?? "");
  }

  // tx reads a transaction that is in a block, by its hash in base64. A node
  // indexes it a moment after the block, so a miss is asked again for a while.
  async tx(hash: string): Promise<TxResult> {
    for (let k = 0; ; k++) {
      try {
        const res = await fetch(this.urls[(this.next + k) % this.urls.length], {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tx", params: { hash } }),
          signal: AbortSignal.timeout(10_000),
        });
        const found = (await res.json())?.result;
        if (found) return { height: Number(found.height), events: found.tx_result?.ResponseBase?.Events ?? [] };
      } catch {
        // the next try may reach another node
      }
      if (k === 5) throw new ChainError("The transaction cannot be read yet", false, true);
      await pause(1500);
    }
  }

  // eval calls a realm function that returns one string and gives back that
  // string. vm/qeval prints it as ("..." string), Go-quoted.
  async eval(pkg: string, call: string): Promise<string> {
    const printed = await this.query("vm/qeval", `${pkg}.${call}`);
    const m = /^\("((?:[^"\\]|\\.)*)" string\)\s*$/s.exec(printed);
    if (!m) throw new ChainError(`Unexpected answer from ${call.split("(")[0]}`);
    return unquote(m[1]);
  }

  async json<T>(pkg: string, call: string): Promise<T> {
    const out = JSON.parse(await this.eval(pkg, call));
    if (out && typeof out === "object" && "error" in out) throw new ChainError(String(out.error));
    return out as T;
  }

  // render returns a realm's Render(path) markdown.
  render(pkg: string, path: string): Promise<string> {
    return this.query("vm/qrender", `${pkg}:${path}`);
  }

  // balance returns an account's GNOT.
  async balance(address: string): Promise<number> {
    const coins = JSON.parse((await this.query(`bank/balances/${address}`, "")) || '""') as string;
    return Number(/(\d+)ugnot/.exec(coins)?.[1] ?? 0) / 1e6;
  }
}

// quote writes a Gno string literal for a qeval expression.
export const quote = (s: string): string => JSON.stringify(s);

// unquote reads the inside of a Go-quoted string: JSON escapes plus \x and \a.
export function unquote(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[abfnrtv\\"'])/g, (_, e: string) => {
    switch (e[0]) {
      case "x":
      case "u":
      case "U":
        return String.fromCodePoint(parseInt(e.slice(1), 16));
      case "a":
        return "\x07";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "v":
        return "\v";
    }
    return e;
  });
}

// cleanLog keeps the useful line of a VM error log: a panic message, or the
// message of the first trace line ("errors.go:89 - package not found: ...").
function cleanLog(log: string): string {
  const m = /panic: ([^\n]+)/.exec(log) ?? /^\s*\d+\s+\S+:\d+ - ([^\n]+)/m.exec(log) ?? /^Data: ([^\n]+)/m.exec(log);
  return (m?.[1] ?? "").trim().slice(0, 300);
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
