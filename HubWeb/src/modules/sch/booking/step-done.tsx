import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Appointment } from '@/lib/api/generated/model';
import { formatDay, formatTime, zoneLabel } from './booking-time';
import { StepHeading } from './step-heading';
import type { Details } from './use-booking';

export function StepDone({
  details,
  appointment,
  onRestart,
}: {
  details: Details;
  appointment: Appointment;
  onRestart: () => void;
}) {
  const tz = details.dealership.timeZone;
  return (
    <div className="grid gap-6">
      <div className="text-success flex items-center gap-3">
        <CheckCircle2 className="size-8" aria-hidden />
        <StepHeading>Booking confirmed</StepHeading>
      </div>
      {/* The booking reference (a Snowflake id as 12 Base32 characters, D-36/D-46) is what the customer quotes; the UUID stays technical. */}
      <dl className="bg-muted/40 rounded-md border px-4 py-3">
        <dt className="text-muted-foreground text-xs font-medium">Booking reference</dt>
        <dd className="font-mono text-lg font-semibold tracking-wide select-all" data-testid="booking-reference">
          {appointment.reference}
        </dd>
        <dd className="text-muted-foreground text-xs">Quote it if you call or write to the dealership.</dd>
      </dl>
      <p className="text-sm">
        {appointment.serviceType.name} at {appointment.dealership.name} on {formatDay(appointment.start, tz)},{' '}
        {formatTime(appointment.start, tz)}–{formatTime(appointment.end, tz)} ({zoneLabel(appointment.start, tz)}) with{' '}
        {appointment.technician.name} in {appointment.serviceBay.name}.
      </p>
      <div>
        <Button type="button" variant="outline" onClick={onRestart}>
          Book another appointment
        </Button>
      </div>
    </div>
  );
}
