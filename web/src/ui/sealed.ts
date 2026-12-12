// The two sheets around sealed orders: take a backup, and bring one back.

import { copy, h, replace } from "./dom.ts";
import { icon } from "./icons.ts";
import { sheet } from "./menus.ts";

export function backupSheet(text: string, file: string): void {
  const box = h("textarea.backup-text", { readonly: true, rows: "5", "aria-label": "Backup", onclick: () => box.select() }, text);
  sheet(
    "Back up your orders",
    h("p", "Keep this text until you reveal. With it you can reveal from another browser, or after clearing this one."),
    box,
    h(
      "div.backup-acts",
      h("button.btn-wood", { onclick: () => void copy(text, "Backup copied. Paste it somewhere safe.") }, icon("copy"), h("span", "Copy")),
      h("button.btn-wood", { onclick: () => download(text, file) }, icon("save"), h("span", "Download")),
    ),
    h("p.muted.small", "Do not share it before the reveal: whoever reads it knows your orders."),
  );
}

// restoreSheet hands the pasted text, or the chosen file's, to bring, and
// shows why it was refused.
export function restoreSheet(bring: (text: string) => Promise<void>): void {
  const box = h("textarea.backup-text", { rows: "5", placeholder: '{"hexhold":"sealed orders", …}', "aria-label": "Backup text" });
  const outcome = h("p.error");
  const file = h("input", {
    type: "file",
    accept: ".json,application/json,text/plain",
    onchange: async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      box.value = await chosen.text();
      void go();
    },
  });
  const button = h("button.btn-wood", { onclick: () => void go() }, icon("undo"), h("span", "Restore"));
  async function go(): Promise<void> {
    button.disabled = true;
    replace(outcome);
    try {
      await bring(box.value);
      close();
    } catch (err) {
      replace(outcome, (err as Error).message);
    } finally {
      button.disabled = false;
    }
  }
  const close = sheet(
    "Restore your orders",
    h("p", "Paste your backup, or choose its file. It is checked against what you sealed on chain."),
    box,
    h("div.backup-acts", h("label.btn-wood", file, icon("log"), h("span", "Choose file")), button),
    outcome,
  );
}

function download(text: string, name: string): void {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
