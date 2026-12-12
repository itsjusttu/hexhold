// h builds an element: h("button.primary", { onclick }, "Go").

type Child = Node | string | number | false | null | undefined;
type Attrs = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}` | `${K}#${string}`,
  attrs: Attrs | Child = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split(".");
  const [tag, id] = tagAndId.split("#");
  const el = document.createElement(tag as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(" ");
  if (attrs instanceof Node || typeof attrs !== "object" || attrs === null) {
    children.unshift(attrs as Child);
  } else {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k === "class") el.className += (el.className ? " " : "") + String(v);
      else if (k in el && typeof v !== "string") (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

export function replace(el: Element, ...children: Child[]): void {
  el.replaceChildren();
  append(el, children);
}

export function dot(color: string): HTMLSpanElement {
  return h("span.dot", { style: { background: color } });
}

// external is a link that opens in a new tab.
export const external = (href: string, text: string, cls = ""): HTMLAnchorElement =>
  h("a", { href, target: "_blank", rel: "noopener", class: cls || undefined }, text, h("span.ext", "↗"));

export function toast(text: string, kind: "info" | "error" | "ok" = "info", ms = 4500): void {
  let box = document.querySelector<HTMLDivElement>(".toasts");
  if (!box) {
    box = h("div.toasts");
    document.body.append(box);
  }
  const t = h("div", { class: `toast toast-${kind}`, role: "status" }, text);
  box.append(t);
  setTimeout(() => t.classList.add("out"), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// copy puts text on the clipboard and says so; without a clipboard it says
// that instead.
export async function copy(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done, "ok");
  } catch {
    toast("This browser did not allow copying. Select the text and copy it by hand.", "error");
  }
}

// clearToasts takes the messages away at once, before something they would cover.
export function clearToasts(): void {
  document.querySelector(".toasts")?.replaceChildren();
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const hh = Math.floor(m / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return hh > 0 ? `${hh}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
