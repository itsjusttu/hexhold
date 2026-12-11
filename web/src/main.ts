import "./style.css";
import "./hud.css";
import { arenaPage } from "./pages/arena.ts";
import { landingPage } from "./pages/landing.ts";
import { playPage } from "./pages/play.ts";
import { worldPage } from "./pages/world.ts";
import { ChainError, onHealth } from "./chain/rpc.ts";
import { h, replace } from "./ui/dom.ts";

type Page = (root: HTMLElement, args: string[]) => Promise<() => void>;

const routes: Record<string, Page> = {
  "": landingPage,
  play: playPage,
  arena: arenaPage,
  world: worldPage,
};

const app = document.getElementById("app")!;
const main = h("main");
app.append(main);

let leave: (() => void) | undefined;
let generation = 0;

async function route(): Promise<void> {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const name = parts[0] in routes ? parts[0] : "";
  const run = ++generation;
  leave?.();
  leave = undefined;
  const root = h("div.page");
  replace(main, root);
  liftSplash(root);
  try {
    const cleanup = await routes[name](root, parts.slice(1));
    if (run === generation) leave = cleanup;
    else cleanup();
  } catch (err) {
    const slow = err instanceof ChainError && err.network;
    replace(
      root,
      h(
        "div.fatal",
        h("h2", slow ? "Onyx testnet is not answering" : "Something went wrong"),
        h("p", slow ? "Its nodes are slow or down right now. Nothing is lost: try again in a minute." : (err as Error).message),
        slow ? h("button.button.primary", { onclick: () => void route() }, "Try again") : null,
        h("a.button", { href: "#/" }, "Back to the start"),
      ),
    );
  }
}

// One banner for every page while the testnet's nodes are slow or down.
const banner = h("div.net-banner", { role: "status" });
document.body.append(banner);
onHealth((state) => {
  banner.className = `net-banner ${state}`;
  if (state === "slow") replace(banner, h("span.spinner"), "Onyx testnet is slow — retrying…");
  else if (state === "down") replace(banner, "Onyx testnet is not answering right now.");
  else replace(banner);
});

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

window.addEventListener("hashchange", () => void route());
void route();
