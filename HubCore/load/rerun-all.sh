#!/usr/bin/env bash
# Every recorded load-test run in one go (load-test plan §8), on the Docker host from the repository root:
#   HUB_API_PORT=3995 HubCore/load/rerun-all.sh
# Builds the images, starts the load stack, then S1 smoke, S4 contention, the suite (S2 phases, S3 steps, S5, S6) and
# phase 1 with Kafka, RabbitMQ, Redis and the worker; stops the stack at the end. Each part reseeds (1,000,000 history).
set -uo pipefail
base=(-f docker-compose.yml -f docker-compose.load.yml)
full=("${base[@]}" -f docker-compose.load-full.yml)
step() { echo "== $(date -u +%H:%M:%S) $*"; }
healthy() {
  for _ in $(seq 300); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' hub-api-1 2> /dev/null)" = healthy ] && return 0
    sleep 2
  done
  echo "api not healthy after 10 minutes"; docker logs --tail 5 hub-api-1; exit 1
}
reseed() {
  docker compose "${base[@]}" --profile app up -d --force-recreate --no-deps migrate > /dev/null 2>&1
  docker wait hub-migrate-1 > /dev/null
}

step build
docker compose "${full[@]}" --profile app --profile full --profile load build > /dev/null || exit 1
step 'up (postgres, seed, api)'
docker compose "${base[@]}" --profile app up -d postgres migrate api > /dev/null 2>&1
docker wait hub-migrate-1 > /dev/null
healthy
step smoke
HubCore/load/run.sh smoke
step contention
reseed && HubCore/load/run.sh contention
step suite
HubCore/load/suite.sh
step 'full profile'
docker compose "${full[@]}" --profile app --profile full up -d kafka rabbitmq redis > /dev/null 2>&1
reseed
docker compose "${full[@]}" --profile app --profile full up -d --force-recreate --no-deps api worker > /dev/null 2>&1
healthy
FULL=1 HubCore/load/run.sh load PHASE=phase1 LABEL=full-profile
step 'down'
docker compose "${full[@]}" --profile app --profile full --profile load stop > /dev/null 2>&1
step done
