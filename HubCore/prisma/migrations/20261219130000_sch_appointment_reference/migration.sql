-- D-36: a human-facing booking reference, a Snowflake id (64 bits: 41 bits ms since 2026-01-01 UTC, 10 bits worker,
-- 12 bits sequence). The API makes it (worker ids 0–1022, @plt/ids); every other insert (seed, tests, the backfill
-- below) gets one from the database with worker id 1023, so the two sources can never produce the same value.
CREATE SEQUENCE "sch_reference_seq";

CREATE FUNCTION sch_next_reference() RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT ((floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint - 1767225600000) << 22)
       | (1023::bigint << 12)
       | (nextval('sch_reference_seq') % 4096)
$$;

-- A volatile default is evaluated per row, so existing appointments get distinct references.
ALTER TABLE "sch_appointment" ADD COLUMN "reference" BIGINT NOT NULL DEFAULT sch_next_reference();
CREATE UNIQUE INDEX "sch_appointment_reference_key" ON "sch_appointment"("reference");
