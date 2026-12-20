#!/usr/bin/env bash
# One load-test run (docs/project/load-test-plan.md §6), on the Docker host, from the repository root:
#   HubCore/load/run.sh <scenario> [NAME=VALUE ...]      e.g. HubCore/load/run.sh load PHASE=phase1
# Expects the stack from docker-compose.load.yml to be up (FULL=1 adds docker-compose.load-full.yml).
# Writes HubCore/load/results/<run>.{limits,samples.csv,k6.txt,db.txt}: limits read back from Docker, a sample every
# 10 s (CPU, memory, event-loop lag, outbox, DB connections), k6's summary, and the overlap check afterwards.
set -euo pipefail
scenario=$1
shift
api="http://localhost:${HUB_API_PORT:-3000}"
files=(-f docker-compose.yml -f docker-compose.load.yml)
profiles=(--profile app --profile load)
# With FULL=1 the api service depends on kafka, rabbitmq and redis, which exist only in the `full` profile.
[ "${FULL:-0}" = 1 ] && files+=(-f docker-compose.load-full.yml) && profiles+=(--profile full)
envs=()
for kv in "$@"; do envs+=(-e "$kv"); done
out=HubCore/load/results
mkdir -p "$out"
suffix=''
for kv in "$@"; do suffix+="-${kv//=/_}"; done
run="$(date -u +%Y%m%dT%H%M%SZ)-$scenario$(echo "$suffix" | tr -cd 'A-Za-z0-9_.-')"
psql() { docker exec hub-postgres-1 psql -U hub -d hub -tAF, -c "$1"; }

for c in $(docker compose -p hub ps -q); do
  docker inspect "$c" --format '{{.Name}} image={{.Config.Image}} cpus={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}} cpuset={{.HostConfig.CpusetCpus}}'
done > "$out/$run.limits"
psql "SELECT pg_stat_statements_reset()" > /dev/null

sample() {
  echo 'time,api_cpu,api_mem,pg_cpu,pg_mem,rss_mb,heap_mb,eventloop_p99_ms,outbox_pending,outbox_lag_s,db_connections'
  while true; do
    stats=$(docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' hub-api-1 hub-postgres-1)
    m=$(curl -s --max-time 5 "$api/metrics" || true)
    val() { echo "$m" | awk -v k="$1" '$1 == k { print $2; exit }'; }
    conns=$(psql "SELECT count(*) FROM pg_stat_activity WHERE datname = 'hub'" 2>/dev/null || echo '')
    echo "$stats" | awk -v t="$(date -u +%H:%M:%S)" -v rss="$(val process_resident_memory_bytes)" \
      -v heap="$(val nodejs_heap_size_used_bytes)" -v lag="$(val nodejs_eventloop_lag_p99_seconds)" \
      -v pend="$(val plt_outbox_pending)" -v olag="$(val plt_outbox_lag_seconds)" -v conns="$conns" '
      /hub-api-1/ { ac = $2; am = $3 } /hub-postgres-1/ { pc = $2; pm = $3 }
      END { printf "%s,%s,%s,%s,%s,%.0f,%.0f,%.1f,%s,%s,%s\n", t, ac, am, pc, pm, rss / 1048576, heap / 1048576, lag * 1000, pend, olag, conns }'
    sleep 10
  done
}
sample > "$out/$run.samples.csv" &
sampler=$!
trap 'kill $sampler 2> /dev/null || true' EXIT

status=0
docker compose "${files[@]}" "${profiles[@]}" run --rm --no-deps "${envs[@]}" k6 run --quiet "scenarios/$scenario.ts" \
  > "$out/$run.k6.txt" 2>&1 || status=$?
kill $sampler 2> /dev/null || true

{
  echo '-- overlaps (technician, bay), appointments, cancelled, overlaps (vehicle), booked in the run, cancelled in the run'
  psql "$(grep -v '^--' HubCore/load/check-overlaps.sql)"
  echo '-- slowest statements (total ms, calls, mean ms)'
  psql "SELECT round(total_exec_time), calls, round(mean_exec_time::numeric, 2), left(regexp_replace(query, '\s+', ' ', 'g'), 110)
          FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = 'hub')
         ORDER BY total_exec_time DESC LIMIT 6"
} > "$out/$run.db.txt"

grep -vE '^RESULT|^\s*$|Container hub-k6' "$out/$run.k6.txt" | tail -30
echo "k6 exit $status (99 = a threshold failed)"
cat "$out/$run.db.txt"
echo "samples: $(($(wc -l < "$out/$run.samples.csv") - 1)), files: $out/$run.*"
exit $status
