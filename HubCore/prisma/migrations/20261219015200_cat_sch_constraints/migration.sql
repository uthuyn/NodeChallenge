-- Constraints Prisma's schema language cannot express. Hand-written; keep in step with docs/modules/cat and sch.

-- cat: BR-CAT-01, a duration fits the 15-minute booking grid.
ALTER TABLE "cat_service_type"
  ADD CONSTRAINT "cat_service_type_duration_grid_chk"
  CHECK ("duration_minutes" > 0 AND "duration_minutes" % 15 = 0);

-- sch: basic integrity of an appointment.
ALTER TABLE "sch_appointment"
  ADD CONSTRAINT "sch_appointment_time_order_chk" CHECK ("end_at" > "start_at"),
  ADD CONSTRAINT "sch_appointment_status_chk" CHECK ("status" IN ('confirmed', 'cancelled')),
  ADD CONSTRAINT "sch_appointment_cancel_reason_chk" CHECK ("status" = 'confirmed' OR "cancel_reason" IS NOT NULL);

-- sch: BR-SCH-04/05/06/08, the database is the last line of defence against double booking.
-- A technician, and a service bay, can have at most one confirmed appointment at any instant.
-- Ranges are half-open [start, end), so back-to-back appointments (10:00-11:00, 11:00-12:00) are allowed.
-- Cancelled appointments do not block. btree_gist lets the uuid equality share the GiST index with the range.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "sch_appointment"
  ADD CONSTRAINT "sch_appointment_technician_no_overlap"
  EXCLUDE USING gist ("technician_id" WITH =, tstzrange("start_at", "end_at", '[)') WITH &&)
  WHERE ("status" = 'confirmed');

ALTER TABLE "sch_appointment"
  ADD CONSTRAINT "sch_appointment_service_bay_no_overlap"
  EXCLUDE USING gist ("service_bay_id" WITH =, tstzrange("start_at", "end_at", '[)') WITH &&)
  WHERE ("status" = 'confirmed');
