// The optional language-model hook. With AGENT_LLM=1, Claude reads the
// agent's situation and the scripted candidate orders and picks which to
// send. It can only choose among candidates the script built, so it can never
// send an order the script would not have considered.
//
// The Anthropic SDK is an optional dependency, loaded only when the hook is
// on. Credentials come from the environment (ANTHROPIC_API_KEY or an
// `ant auth login` profile).

import type { Candidate } from "./strategy.ts";

const schema = {
  type: "object",
  properties: {
    picks: { type: "array", items: { type: "integer" }, description: "indexes of the candidates to send, in order" },
    reason: { type: "string", description: "one sentence on the plan" },
  },
  required: ["picks", "reason"],
  additionalProperties: false,
};

export interface Pick {
  picks: number[];
  reason: string;
}

export async function pick(summary: string, list: Candidate[], max: number): Promise<Pick | undefined> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const menu = list.map((c, i) => `${i}. ${c.why} (score ${c.value})`).join("\n");
  const response = await client.beta.messages.create({
    model: process.env.AGENT_LLM_MODEL ?? "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema } },
    system:
      "You command one player in Hexhold, a turn-based territory game on a hex map. " +
      "Each turn you may send at most " + max + " orders. Pick the candidates that win the most score over the season: " +
      "hold your keep, grow income early, take gold and crown hexes, and attack only where the odds are clearly yours. " +
      "Use at most one march from any hex.",
    messages: [{ role: "user", content: `${summary}\n\nCandidate orders:\n${menu}` }],
  });
  if (response.stop_reason === "refusal") return undefined;
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const out = JSON.parse(text) as Pick;
  out.picks = [...new Set(out.picks)].filter((i) => Number.isInteger(i) && i >= 0 && i < list.length).slice(0, max);
  return out;
}
