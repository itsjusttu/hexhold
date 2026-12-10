// The end of a quick battle: the placing, the player's numbers, the final
// standings and what to do next. Share makes a picture of the result with
// the map behind it, and a link that replays the exact battle.

import { emblem, type Faction } from "../game/factions.ts";
import type { TurnSummary } from "../game/summary.ts";
import { h, toast } from "./dom.ts";
import { icon } from "./icons.ts";

export interface ResultInfo {
  place: number; // 1 to 4
  fallen: boolean; // the player holds no hex
  turns: number;
  seed: string;
  score: number;
  hexes: number;
  gold: number;
  totals: TurnSummary | null; // null when the battle was not watched from the start
  standings: { player: number; score: number; hexes: number }[];
  me: number;
  faction: (p: number) => Faction;
  names: (p: number) => string;
  link: string;
  map: HTMLCanvasElement;
  again: string; // the address of a new battle
  record: (box: HTMLElement) => HTMLElement; // the record button and its outcome
  watch: () => void;
}

const places = ["", "1st", "2nd", "3rd", "4th"];

export function headline(r: ResultInfo): string {
  return r.fallen ? "Your realm has fallen" : r.place === 1 ? "Victory!" : `${places[r.place]} place`;
}

export function resultScreen(r: ResultInfo): { el: HTMLElement; close: () => void } {
  const card = shareCard(r);
  const preview = h("img.result-card", { alt: "Your result, ready to share", src: card.toDataURL("image/jpeg", 0.85) });
  const stat = (name: Parameters<typeof icon>[0], value: number | string, label: string) =>
    h("div.result-stat", { title: label }, icon(name), h("b", String(value)), h("small", label));
  const t = r.totals;
  const recordBox = h("div.record");
  recordBox.append(r.record(recordBox));

  const el = h(
    "div.result-screen",
    { class: r.place === 1 && !r.fallen ? "won" : "lost", role: "dialog", "aria-label": headline(r) },
    h(
      "div.result-panel",
      h("div.result-ribbon", emblem(r.faction(r.me), 64), h("div", h("h2", headline(r)), h("p", `Map “${r.seed}” · ${r.turns} turns · resolved on Gno.land`))),
      h(
        "div.result-body",
        h("div.result-left", preview, h("div.result-stats", stat("score", r.score, "score"), stat("plain", r.hexes, "hexes"), stat("gold", r.gold, "gold"), t ? stat("swords", `${t.won}–${t.beaten}`, "won–lost") : null, t ? stat("spear", t.fallen, "troops lost") : null)),
        h(
          "div.result-right",
          h(
            "ol.result-standings",
            ...r.standings.map((p, k) =>
              h("li", { class: p.player === r.me ? "me" : undefined }, h("span.standing-rank", String(k + 1)), emblem(r.faction(p.player), 26), h("span.standing-name", r.names(p.player)), h("span.standing-stat", icon("plain"), String(p.hexes)), h("span.standing-stat.score", icon("score"), String(p.score))),
            ),
          ),
          h("a.btn-play", { href: r.again }, icon("swords"), h("span", "Play again")),
          h(
            "div.result-actions",
            h("button.btn-wood", { onclick: () => void share(r, card) }, icon("share"), h("span", "Share")),
            h("button.btn-wood", { onclick: () => (close(), r.watch()) }, icon("play"), h("span", "Replay")),
            h("a.btn-wood", { href: "#/" }, icon("back"), h("span", "Title")),
          ),
          recordBox,
        ),
      ),
      h("button.iconbtn.result-close", { onclick: () => close(), title: "Look at the map", "aria-label": "Close" }, icon("close")),
    ),
  );
  const close = () => el.remove();
  return { el, close };
}

// share hands the picture and the link to the phone's share sheet, or copies
// the link and saves the picture where there is none.
async function share(r: ResultInfo, card: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob | null>((ok) => card.toBlob(ok, "image/png"));
  const text = `${headline(r)} ${r.score} points on Hexhold, a strategy game on Gno.land. Replay my battle:`;
  if (blob) {
    const file = new File([blob], `hexhold-${r.seed}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Hexhold", text, url: r.link });
        return;
      } catch {
        // The person closed the share sheet: fall through to copy and save.
      }
    }
    const a = h("a", { href: URL.createObjectURL(blob), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  await navigator.clipboard?.writeText(`${text} ${r.link}`).catch(() => {});
  toast("Link copied and picture saved. Anyone who opens the link sees this exact battle.", "ok");
}

// shareCard draws a 1200×630 picture: the map, the result and the link.
export function shareCard(r: ResultInfo): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#13202a";
  g.fillRect(0, 0, W, H);
  // The map on the right, behind the text; a tall phone picture is not
  // blown up to the card's full width.
  const m = r.map;
  const tall = m.height > m.width;
  const scale = tall ? Math.max((W * 0.62) / m.width, H / m.height) : Math.max(W / m.width, H / m.height) * 1.05;
  const x = tall ? W - m.width * scale : W - m.width * scale + 120;
  g.drawImage(m, x, (H - m.height * scale) * (tall ? 0.42 : 0.5), m.width * scale, m.height * scale);
  const shade = g.createLinearGradient(0, 0, W * 0.75, 0);
  shade.addColorStop(0, "rgba(22,13,6,0.96)");
  shade.addColorStop(0.55, "rgba(22,13,6,0.82)");
  shade.addColorStop(1, "rgba(22,13,6,0)");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#b8823a";
  g.lineWidth = 6;
  g.strokeRect(9, 9, W - 18, H - 18);

  const color = r.faction(r.me).color;
  g.fillStyle = "#ffd27a";
  g.font = "900 40px Georgia, serif";
  g.fillText("HEXHOLD", 64, 96);
  g.fillStyle = color;
  g.fillRect(64, 118, 90, 6);
  g.fillStyle = "#fff4dc";
  g.font = "900 76px Georgia, serif";
  g.fillText(headline(r), 60, 222);
  g.font = "600 28px system-ui, sans-serif";
  g.fillStyle = "#f3e6c8";
  g.fillText(`${r.faction(r.me).name} · map “${r.seed}”`, 64, 272);

  const stats: [string, string][] = [
    [String(r.score), "score"],
    [String(r.hexes), "hexes"],
  ];
  if (r.totals) stats.push([`${r.totals.won}–${r.totals.beaten}`, "fights"]);
  stats.forEach(([v, label], k) => {
    const x = 64 + k * 170;
    g.fillStyle = "#ffd27a";
    g.font = "800 58px system-ui, sans-serif";
    g.fillText(v, x, 378);
    g.fillStyle = "#e5d2a6";
    g.font = "600 22px system-ui, sans-serif";
    g.fillText(label, x + 2, 410);
  });

  g.fillStyle = "#e5d2a6";
  g.font = "600 24px system-ui, sans-serif";
  g.fillText("Every turn resolved on chain. Replay this battle:", 64, 512);
  g.fillStyle = "#ffffff";
  g.font = "700 26px system-ui, sans-serif";
  g.fillText(location.host || "hexhold", 64, 552);
  return c;
}
