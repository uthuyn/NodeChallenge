-- Correctness check after S4 and S6 (load-test plan §5): confirmed appointments that overlap for one technician or one
-- bay. Expected: 0 and 0 (the exclusion constraints forbid it; this query proves it on the data). Plus the totals,
-- to compare with k6's booking_confirmed counter (the seed's 3 demo bookings are included).
SELECT
  (SELECT count(*) FROM sch_appointment a JOIN sch_appointment b
     ON a.technician_id = b.technician_id AND a.id < b.id
    WHERE a.status = 'confirmed' AND b.status = 'confirmed'
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')) AS technician_overlaps,
  (SELECT count(*) FROM sch_appointment a JOIN sch_appointment b
     ON a.service_bay_id = b.service_bay_id AND a.id < b.id
    WHERE a.status = 'confirmed' AND b.status = 'confirmed'
      AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(b.start_at, b.end_at, '[)')) AS bay_overlaps,
  (SELECT count(*) FROM sch_appointment) AS appointments,
  (SELECT count(*) FROM sch_appointment WHERE status = 'cancelled') AS cancelled;
