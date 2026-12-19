#!/usr/bin/env bash
# Sync this repo to the remote dev box and run a command there (from the repo root on the box).
#
#   scripts/dev-remote.sh                         # sync only
#   scripts/dev-remote.sh "cd HubCore && pnpm test"
#   scripts/dev-remote.sh --no-sync "docker ps"   # run without syncing first
#   scripts/dev-remote.sh --pull-tree "cd HubCore && pnpm format"   # copy the source tree back afterwards
#
# The SSH target lives in the git-ignored file .dev-remote:
#   DEV_REMOTE=user@host
#   DEV_REMOTE_DIR=NodeCodingDemo        # relative to the remote home directory
#
# Files the box generates or changes (package.json after `pnpm add`, lock files, exported OpenAPI, new migrations)
# are copied back after every run that synced first, so the next sync (which mirrors the laptop with --delete) never
# undoes them. With --no-sync nothing is copied back: the box may hold older files than the laptop, and copying them
# back would overwrite newer local work (AI log #46).
# Edit those files locally only between runs, never while a remote command is changing them.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cfg="$root/.dev-remote"
[ -f "$cfg" ] || { echo "Missing $cfg (DEV_REMOTE=user@host, DEV_REMOTE_DIR=path)" >&2; exit 1; }
# shellcheck source=/dev/null
. "$cfg"
: "${DEV_REMOTE:?DEV_REMOTE is not set in .dev-remote}"
DEV_REMOTE_DIR="${DEV_REMOTE_DIR:-NodeCodingDemo}"

sync=1
pull_tree=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-sync) sync=0; shift ;;
    --pull-tree) pull_tree=1; shift ;;   # for commands that rewrite source files (formatters, generators)
    *) break ;;
  esac
done

excludes=(
  --exclude node_modules --exclude dist --exclude .nx --exclude coverage --exclude tmp
  --exclude .git --exclude .dev-remote --exclude .forbidden-words --exclude '.env' --exclude '*.pdf'
  --exclude 'test-results' --exclude 'playwright-report'
  # Load-test results exist only on the box: never mirror them away (--delete) nor copy them back.
  --exclude /HubCore/load/results/
  # generated on the box by `prisma generate` (postinstall); never on the laptop
  --exclude /HubCore/libs/plt/db/src/generated/
)

# Paths the box may create or change; copied back to the laptop after each run.
pull_back=(
  HubCore/package.json
  HubCore/pnpm-lock.yaml
  HubCore/pnpm-workspace.yaml
  HubWeb/package.json
  HubWeb/pnpm-lock.yaml
  HubCore/openapi/
  HubCore/prisma/migrations/
  HubWeb/src/lib/api/generated/
)

pull() {
  for p in "${pull_back[@]}"; do
    if ssh "$DEV_REMOTE" "test -e '$DEV_REMOTE_DIR/$p'"; then
      mkdir -p "$root/$(dirname "$p")"
      rsync -az "$DEV_REMOTE:$DEV_REMOTE_DIR/$p" "$root/$p"
    fi
  done
}

if [ "$sync" = 1 ]; then
  ssh "$DEV_REMOTE" "mkdir -p '$DEV_REMOTE_DIR'"
  rsync -az --delete "${excludes[@]}" "$root/" "$DEV_REMOTE:$DEV_REMOTE_DIR/"
fi

[ $# -eq 0 ] && exit 0

status=0
ssh "$DEV_REMOTE" "cd '$DEV_REMOTE_DIR' && $*" || status=$?
[ "$sync" = 1 ] && pull
if [ "$pull_tree" = 1 ]; then
  for part in HubCore HubWeb; do
    if ssh "$DEV_REMOTE" "test -d '$DEV_REMOTE_DIR/$part'"; then
      rsync -az "${excludes[@]}" --exclude generated "$DEV_REMOTE:$DEV_REMOTE_DIR/$part/" "$root/$part/"
    fi
  done
fi
exit "$status"
