// The tag a page shows while it stands in for the chain with something else:
// a saved snapshot, or a recorded battle. It says plainly what the person is
// looking at and why. It sits where the "testnet is slow" banner sits, and
// takes its place while it is up.

import { h, replace } from "./dom.ts";
import { icon } from "./icons.ts";

type Part = Node | string | null | false;

export class FallbackTag {
  readonly el = h("div.fallback-tag", { role: "status" });

  constructor() {
    document.body.append(this.el);
  }

  // set shows the tag with these words.
  set(...parts: Part[]): void {
    replace(this.el, icon("chain"), h("span", ...parts));
    this.el.classList.add("on");
    document.body.classList.add("has-fallback");
  }

  clear(): void {
    this.el.classList.remove("on");
    document.body.classList.remove("has-fallback");
  }

  dispose(): void {
    this.clear();
    this.el.remove();
  }
}
