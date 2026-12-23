# Kroma session protocol

These steps are mandatory on every start and resume, including small fixes.

1. Read applicable AGENTS.md files, [index](docs/index.md), [handoff](docs/handoff.md), active [roadmap](docs/roadmap.md) section, [rules](docs/engineering/rules.md), [setup](README.md), [security](docs/security.md) and relevant architecture. Preserve more specific nested rules.
2. Compare live branch, HEAD, status, staged and unstaged diffs, untracked paths and actual file contents to the checkpoint. Preserve user work. Check whether pending commands completed before rerunning. Reverify uncertain outcomes. Resume the first unfinished task within the authorized phase.
3. **Before code**, record UTC time, task ID, plan, acceptance checks and next command in the handoff. Update affected designs, risks and roadmap first. Label proposals separately.
4. **During work**, checkpoint on disk after each unit and before migrations, risky or long operations. Record important decisions immediately, changed paths, dependencies, migration state, commands in flight, failures, unresolved errors and last passing check. Keep an exact safe next action. Never wait for a context warning or rely on chat.
5. **After work**, verify, review changes, record actual results and skips in docs/verification, reconcile roadmap acceptance and limitations, then refresh the handoff. Stop at the authorized boundary. Never advance automatically.

Keep originals local and protect legacy data. Never record credentials, session data, private media or request bodies. No remote DB changes, deployment, paid resources or Git publication without explicit authorization.
