-- BR-SCH-10, D-35: the appointment remembers the Idempotency-Key that created it, written in the same insert. A retry
-- whose stored response was lost (the process died after the commit) finds the appointment instead of booking again;
-- the unique index makes a second booking with the same key impossible even when two such retries race.
ALTER TABLE "sch_appointment" ADD COLUMN "idempotency_key" UUID;
CREATE UNIQUE INDEX "sch_appointment_idempotency_key_key" ON "sch_appointment"("idempotency_key");
