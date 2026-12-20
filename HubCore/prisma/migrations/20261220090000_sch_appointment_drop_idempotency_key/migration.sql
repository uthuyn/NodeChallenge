-- BR-SCH-10, D-42 (replaces D-35): a retried confirm finds its own booking by content (the same customer, vehicle,
-- service type, technician, bay and start), so the appointment no longer stores the Idempotency-Key. Dropping the
-- column drops its unique index.
ALTER TABLE "sch_appointment" DROP COLUMN "idempotency_key";
