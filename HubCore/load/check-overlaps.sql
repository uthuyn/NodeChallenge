-- Correctness check after every run (load-test plan §5): confirmed appointments that overlap for one technician, one
-- bay or one vehicle. Expected: 0, 0 and 0 (the exclusion constraints forbid it; this query proves it on the data).
-- Only rows ending after yesterday are checked as the left side: the seeded history (before today) cannot change
-- during a run, and each pair is still found through the GiST indexes, so the check stays fast at 1 million rows.
-- Then the totals (history included) and the run's own bookings (from today on, the 3 demo bookings included), to
-- compare with k6's booking_confirmed counter.
SELECT
  (SELECT count(*) FROM sch_appointment a JOIN sch_appointment b
     ON a.technician_id = b.technician_id AND a.id <> b.id
    WHERE a.end_at > date_trunc('day', now()) - interval '1 day' AND a.id < b.id
      AND a.status = 'confirmed' AND b.status = 'confirmed'
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')) AS technician_overlaps,
  (SELECT count(*) FROM sch_appointment a JOIN sch_appointment b
     ON a.service_bay_id = b.service_bay_id AND a.id <> b.id
    WHERE a.end_at > date_trunc('day', now()) - interval '1 day' AND a.id < b.id
      AND a.status = 'confirmed' AND b.status = 'confirmed'
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')) AS bay_overlaps,
  (SELECT count(*) FROM sch_appointment) AS appointments,
  (SELECT count(*) FROM sch_appointment WHERE status = 'cancelled') AS cancelled,
  (SELECT count(*) FROM sch_appointment a JOIN sch_appointment b
     ON a.vehicle_id = b.vehicle_id AND a.id <> b.id
    WHERE a.end_at > date_trunc('day', now()) - interval '1 day' AND a.id < b.id
      AND a.status = 'confirmed' AND b.status = 'confirmed'
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')) AS vehicle_overlaps,
  (SELECT count(*) FROM sch_appointment WHERE start_at >= date_trunc('day', now())) AS run_appointments,
  (SELECT count(*) FROM sch_appointment WHERE start_at >= date_trunc('day', now()) AND status = 'cancelled') AS run_cancelled;
