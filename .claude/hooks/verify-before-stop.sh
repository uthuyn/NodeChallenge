#!/usr/bin/env bash
# Stop hook: an AI run may not finish while HubCore's lint, typecheck or tests fail.
# Opt-in, so interactive sessions are not slowed down: export HUB_VERIFY_ON_STOP=1 to turn it on.
# Runs locally when pnpm is installed, otherwise on the remote dev box (scripts/dev-remote.sh).
# Exit 2 = block the stop and send stderr back to the agent.
[ "${HUB_VERIFY_ON_STOP:-}" = "1" ] || exit 0

input=$(cat)
# Never block twice in one turn (avoids an endless loop).
if command -v jq >/dev/null 2>&1 && [ "$(jq -r '.stop_hook_active // false' <<<"$input")" = "true" ]; then
  exit 0
fi

root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$root" || exit 0

if command -v pnpm >/dev/null 2>&1 && [ -d HubCore/node_modules ]; then
  cmd="cd HubCore && pnpm verify"
elif [ -f .dev-remote ]; then
  cmd="scripts/dev-remote.sh 'cd HubCore && pnpm verify'"
else
  exit 0
fi

if out=$(bash -c "$cmd" 2>&1) && docs=$(node scripts/check-doc-links.mjs docs 2>&1); then
  exit 0
fi

{
  echo "Verification failed. Fix the cause, not the symptom: do not skip tests or silence lint rules."
  echo "If you cannot fix it, say so and stop."
  echo "--- last output ---"
  tail -40 <<<"${out}${docs:+$'\n'$docs}"
} >&2
exit 2
