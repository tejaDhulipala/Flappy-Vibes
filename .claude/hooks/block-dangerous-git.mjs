// PreToolUse hook: blocks destructive git commands, even when the agent runs
// with --dangerously-skip-permissions. Exit code 2 blocks the call and shows
// stderr to the agent.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

let command = "";
let cwd = process.cwd();
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  command = input?.tool_input?.command ?? "";
  cwd = input?.cwd ?? cwd;
} catch {
  process.exit(0);
}

// A bare `git push` or `git push origin HEAD` pushes main when main is checked
// out, so block every push made while on main.
if (/\bgit\s+push\b/.test(command)) {
  let branch = "";
  try {
    branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, encoding: "utf8" }).trim();
  } catch {}
  if (branch === "main") {
    console.error("Blocked by project hook: pushing while main is checked out isn't allowed. Push from a ticket branch and merge a PR.");
    process.exit(2);
  }
}

const rules = [
  [/\bgit\s+push\b[^\n;&|]*(\s--force\b|\s--force-with-lease\b|\s-f\b|\s\+\S)/, "force-pushing"],
  [/\bgit\s+push\b[^\n;&|]*\s(origin\s+)?(HEAD:)?(refs\/heads\/)?main\b/, "pushing directly to main (open and merge a PR instead)"],
  [/\bgit\s+reset\b[^\n;&|]*\s--hard\b/, "git reset --hard"],
  [/\bgit\s+clean\b[^\n;&|]*\s-[a-zA-Z]*f/, "git clean -f"],
  [/\bgit\s+branch\b[^\n;&|]*\s(-D\b|--delete\s+--force\b)/, "git branch -D"],
  [/\bgit\s+checkout\s+--\s+\./, "discarding all changes with git checkout -- ."],
  [/\bgit\s+restore\b[^\n;&|]*\s\.(\s|$)/, "discarding all changes with git restore ."],
];

for (const [pattern, what] of rules) {
  if (pattern.test(command)) {
    console.error(`Blocked by project hook: ${what} isn't allowed in this repo.`);
    process.exit(2);
  }
}
process.exit(0);
