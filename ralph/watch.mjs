// Reads Claude's stream-json output on stdin, saves the raw stream to a log,
// prints a readable trace, and exits as soon as the agent states a codeword.
// Exit codes: 10 TICKET_DONE, 11 TICKET_BLOCKED, 12 ALL_DONE, 13 STALLED,
// 1 = stream ended without a codeword.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const logPath = process.argv[2];
const CODES = { TICKET_DONE: 10, TICKET_BLOCKED: 11, ALL_DONE: 12, STALLED: 13 };
const CODEWORD = /<ralph>(TICKET_DONE|TICKET_BLOCKED|ALL_DONE|STALLED)<\/ralph>/;

const rl = createInterface({ input: process.stdin });

rl.on("line", (line) => {
  if (logPath) appendFileSync(logPath, line + "\n");
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }

  // Only the agent's own words count, never tool output (which may quote
  // ralph/prompt.md), so codewords are checked in assistant text blocks only.
  if (msg.type === "assistant") {
    for (const block of msg.message?.content ?? []) {
      if (block.type === "text" && block.text.trim()) {
        console.log(`\x1b[36m[agent]\x1b[0m ${block.text.trim()}`);
        const hit = block.text.match(CODEWORD);
        if (hit) {
          console.log(`\x1b[33m[ralph] codeword: ${hit[1]}\x1b[0m`);
          process.exit(CODES[hit[1]]);
        }
      } else if (block.type === "tool_use") {
        const detail =
          block.input?.command ?? block.input?.file_path ?? block.input?.pattern ?? "";
        console.log(`\x1b[90m[tool] ${block.name} ${String(detail).split("\n")[0].slice(0, 120)}\x1b[0m`);
      }
    }
  } else if (msg.type === "result") {
    console.log(`\x1b[90m[ralph] agent finished (${msg.subtype}), turns=${msg.num_turns ?? "?"}\x1b[0m`);
  }
});

rl.on("close", () => process.exit(1));
