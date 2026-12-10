import "./style.css";
import "./hud.css";
import { address, connect, hasWallet, onAccount, WalletError } from "./chain/wallet.ts";
import { config, gnowebUrl } from "./config.ts";
import { arenaPage } from "./pages/arena.ts";
import { landingPage } from "./pages/landing.ts";
import { playPage } from "./pages/play.ts";
import { worldPage } from "./pages/world.ts";
import { external, h, replace, toast } from "./ui/dom.ts";

type Page = (root: HTMLElement, args: string[]) => Promise<() => void>;

const routes: Record<string, Page> = {
  "": landingPage,
  play: playPage,
  arena: arenaPage,
  world: worldPage,
};

const app = document.getElementById("app")!;
const main = h("main");
const walletButton = h("button.wallet", { onclick: () => void connectWallet() });
const nav = h(
  "nav",
  h("a", { href: "#/arena", "data-route": "arena" }, "Quick battle"),
  h("a", { href: "#/world", "data-route": "world" }, "Season world"),
  external(gnowebUrl(config.world), "gnoweb", "dim"),
);
const topbar = h("header.topbar", h("a.brand", { href: "#/" }, h("img", { src: "/favicon.svg", alt: "" }), h("span", "Hexhold")), nav, walletButton);
app.append(topbar, main);

function showWallet(a: string): void {
  walletButton.textContent = a ? `${a.slice(0, 7)}…${a.slice(-4)}` : hasWallet() ? "Connect Adena" : "Get Adena";
  walletButton.title = a ? `Connected to ${config.chainName}` : "Only needed to record a battle or play the season world";
}

async function connectWallet(): Promise<void> {
  if (!hasWallet()) {
    window.open("https://adena.app", "_blank", "noopener");
    return;
  }
  try {
    await connect();
  } catch (err) {
    toast(err instanceof WalletError ? err.message : `Adena: ${(err as Error).message}`, "error");
  }
}

let leave: (() => void) | undefined;
let generation = 0;

async function route(): Promise<void> {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const name = parts[0] in routes ? parts[0] : "";
  const run = ++generation;
  leave?.();
  leave = undefined;
  // Only the season world still has the site bar; the game screens draw their own.
  topbar.hidden = name !== "world";
  document.body.classList.toggle("has-topbar", name === "world");
  for (const a of nav.querySelectorAll<HTMLAnchorElement>("a[data-route]")) a.classList.toggle("on", a.dataset.route === name);
  const root = h("div.page");
  replace(main, root);
  liftSplash(root);
  try {
    const cleanup = await routes[name](root, parts.slice(1));
    if (run === generation) leave = cleanup;
    else cleanup();
  } catch (err) {
    replace(root, h("div.fatal", h("h2", "Something went wrong"), h("p", (err as Error).message), h("a.button", { href: "#/" }, "Back to the start")));
  }
}

// liftSplash fades the page's still picture out once the first screen has
// something to show.
function liftSplash(root: HTMLElement): void {
  const splash = document.getElementById("splash");
  if (!splash) return;
  const lift = () => {
    watch.disconnect();
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 500);
  };
  const watch = new MutationObserver(() => root.childElementCount > 0 && lift());
  watch.observe(root, { childList: true });
}

onAccount(showWallet);
showWallet(address());
window.addEventListener("hashchange", () => void route());
void route();
