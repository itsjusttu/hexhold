// Free reads straight from a gno.land RPC node: no backend, no database.

export class ChainError extends Error {
  // missing is set when the realm or package is not live on this chain.
  readonly missing: boolean;

  constructor(message: string, missing = false) {
    super(message);
    this.missing = missing;
  }
}

export class Rpc {
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  // query runs an ABCI query and returns its data as text.
  async query(path: string, data: string): Promise<string> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "abci_query",
        params: { path, data: toBase64(data) },
      }),
    });
    if (!res.ok) throw new ChainError(`The node answered HTTP ${res.status}`);
    const body = await res.json();
    const out = body.result?.response?.ResponseBase;
    if (!out) throw new ChainError(body.error?.message ?? "The node sent no answer");
    if (out.Error) {
      const log: string = out.Log ?? "";
      throw new ChainError(cleanLog(log) || "The query failed", /package not found/.test(log));
    }
    return fromBase64(out.Data ?? "");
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
function unquote(s: string): string {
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

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(s: string): string {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
