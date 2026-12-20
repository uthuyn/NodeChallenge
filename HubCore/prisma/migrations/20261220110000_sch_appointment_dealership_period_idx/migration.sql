-- D-45: the bookings read of preview and confirm asks "which confirmed appointments of this dealership overlap this
-- range". A btree on (dealership_id, start_at) can bound only start_at < end, so it read the dealership's whole
-- history; this GiST index answers the range operator && directly (extension btree_gist, migration
-- cat_sch_constraints). The vehicle half of the read uses sch_appointment_vehicle_no_overlap the same way.
CREATE INDEX "sch_appointment_dealership_period_idx" ON "sch_appointment"
  USING gist ("dealership_id", tstzrange("start_at", "end_at", '[)'))
  WHERE ("status" = 'confirmed');
