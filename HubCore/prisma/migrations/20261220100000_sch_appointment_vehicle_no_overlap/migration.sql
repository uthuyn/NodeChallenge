-- BR-SCH-16, D-43: a vehicle is never in two confirmed appointments at once, at any bay or dealership. The same
-- last-line guard as for technicians and bays (migration cat_sch_constraints); half-open ranges allow back-to-back.
ALTER TABLE "sch_appointment"
  ADD CONSTRAINT "sch_appointment_vehicle_no_overlap"
  EXCLUDE USING gist ("vehicle_id" WITH =, tstzrange("start_at", "end_at", '[)') WITH &&)
  WHERE ("status" = 'confirmed');
