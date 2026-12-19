#!/usr/bin/env bash
# Rates are offered requests/s (lib/rates.ts). The load-test suite after S1 and S4 (docs/project/load-test-plan.md §8), in-memory adapters, from the repository root
# on the Docker host, with the stack of docker-compose.load.yml up:
#   HUB_API_PORT=3995 HubCore/load/suite.sh [load|stress|spike|soak ...]     (default: all four, in that order)
# Reseeds before each S2 phase and the soak (same data for each run), restarts the API before stress and soak.
set -uo pipefail
files=(-f docker-compose.yml -f docker-compose.load.yml)
run=HubCore/load/run.sh

reseed() {
  docker compose "${files[@]}" --profile app up -d --force-recreate --no-deps migrate > /dev/null 2>&1
  docker wait hub-migrate-1 > /dev/null
}
restart_api() {
  docker compose "${files[@]}" --profile app restart api > /dev/null 2>&1
  until [ "$(docker inspect -f '{{.State.Health.Status}}' hub-api-1)" = healthy ]; do sleep 2; done
}

for part in "${@:-load stress spike soak}"; do
  for p in $part; do
    case $p in
      load) for phase in pilot phase1 phase2 phase3; do reseed && $run load PHASE=$phase; done ;;
      stress) reseed && restart_api && for rate in 100 200 250 300 350 400 600 800 1000 1300; do $run stress RATE=$rate; done ;;
      spike) reseed && $run spike ;;
      soak) reseed && restart_api && $run soak ;;
      *) echo "unknown part $p" >&2 ;;
    esac
  done
done
