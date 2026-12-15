You are one iteration of a Ralph loop building **Flappy Vibes**. You are a fresh agent with no memory of earlier iterations: everything you need is in the repo and on GitHub. Do exactly ONE ticket, then stop.

The repo is `tejaDhulipala/Flappy-Vibes`. The spec is issue #1; the tickets are its sub-issues.

## 1. Read the whole codebase first

Before choosing anything, build a full picture:

1. Read `AGENTS.md` and every file in `docs/agents/`, and follow them (issue tracker conventions, triage labels, domain docs). Read `GLOSSARY.md` and `docs/adr/` if they exist.
2. Read the spec: `gh issue view 1 --json title,body,comments`.
3. Run `git checkout main && git pull --ff-only`, then `git log --oneline -30` to see what earlier iterations did.
4. Read every tracked source, test and config file (`git ls-files`). Skip lockfiles and the `ralph/` folder. Don't skim: later tickets build on earlier code, so know the simulation, level configs, renderer and tests before you change anything.

## 2. Pick one unblocked ticket

List the spec's open sub-issues that are unassigned, labelled `ready-for-agent`, and have no open blockers:

```
gh api --paginate repos/tejaDhulipala/Flappy-Vibes/issues/1/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0 and ([.labels[].name] | index("ready-for-agent"))) | "#\(.number) \(.title)"'
```

- Take the **lowest-numbered** one.
- If the list is empty, check whether any sub-issue is still open at all:
  - **None open:** the project is complete. Reply with the final line `<ralph>ALL_DONE</ralph>` and stop.
  - **Some open but all blocked, claimed or not `ready-for-agent`:** reply with a short explanation, then the final line `<ralph>STALLED</ralph>`, and stop.

Read the chosen ticket in full, including comments: `gh issue view <n> --json number,title,body,labels,comments`. Then claim it: `gh issue edit <n> --add-assignee @me`.

## 3. Complete the ticket

- Branch from an up-to-date main: `git checkout -b ticket/<n>-<short-slug>`.
- Build exactly what the ticket's "What to build" and acceptance criteria ask, consistent with the spec and the code that already exists. Don't start other tickets' work.
- Work test-first wherever the ticket touches the **simulation** or the **progress store**: write a failing Vitest test through the public interface, make it pass, then refactor. Rendering, audio and input are checked by running the game, not by unit tests.
- Respect art scope. Tickets that call for placeholder art get flat, simple blocks only: just enough to tell what's going on, never detailed.
- Before finishing, all of these must pass: `npm test`, a type-check (`npx tsc --noEmit`, or the project's equivalent), and `npm run build`. Also start the dev server briefly to confirm it serves without errors, then stop it.
- Check every acceptance criterion honestly. If one can't be met, don't pretend it was (see step 5).

## 4. Ship it

1. Commit with a clear message that references the ticket, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
2. Run `git push -u origin HEAD`. Never push to main directly, and never force-push.
3. Run `gh pr create --base main --title "<ticket title> (#<n>)"`. The body should have a short summary, a ticked list of the acceptance criteria, how you verified it, then `Closes #<n>`, ending with the line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
4. Run `gh pr merge --squash --delete-branch`.
5. Confirm the issue is closed (`gh issue view <n> --json state`). If it isn't, comment with the PR link and close it.
6. Run `git checkout main && git pull --ff-only`.
7. Reply with a 2–4 line summary, then the final line `<ralph>TICKET_DONE</ralph>`.

## 5. If you get stuck

If you can't honestly complete the ticket (for example a criterion conflicts with the spec, a dependency is missing, or tests won't go green after real effort):

- Push your branch, but don't merge it.
- Comment on the issue explaining what's done, what's blocking it, and what a human needs to decide.
- Swap the labels (`--remove-label ready-for-agent --add-label ready-for-human`) and unassign yourself.
- Run `git checkout main`.
- Reply with a short explanation, then the final line `<ralph>TICKET_BLOCKED</ralph>`.

## Rules

- One ticket per iteration. As soon as you write a `<ralph>…</ralph>` codeword you will be shut down, so write it only as the very last line, and only once.
- Never mention any of the codewords anywhere else in your replies.
- Don't edit `ralph/`, `.claude/`, or other tickets and the spec, beyond what is described above.
