import { AlertTriangle, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatDuration } from '@/modules/cat';
import { describeVehicle } from '@/modules/cus';
import {
  useAppointmentConfirm,
  useAppointmentPreview,
} from '@/lib/api/generated/endpoints/scheduling-sch/scheduling-sch';
import type { Appointment } from '@/lib/api/generated/model';
import type { ApiError } from '@/lib/api/http';
import { messageFor } from './booking-errors';
import { formatDay, formatTime, zoneLabel } from './booking-time';
import { StepHeading } from './step-heading';
import type { Details, Proposal } from './use-booking';

/** Three short definition lists (a separator may not sit inside a <dl>). */
const SUMMARY = 'grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_1fr]';

interface Props {
  details: Details;
  proposal: Proposal;
  idempotencyKey: string;
  retaken: boolean;
  onBack: () => void;
  onConfirmed: (appointment: Appointment) => void;
  /** The proposal was taken; here is the next free one (from a fresh preview). */
  onRetaken: (proposal: Proposal) => void;
  /** Booking at this time is no longer possible. */
  onRefused: (notice: string) => void;
}

export function StepConfirm(props: Props) {
  const { details, proposal, idempotencyKey, retaken } = props;
  const { dealership, serviceType } = details;
  const tz = dealership.timeZone;
  const confirm = useAppointmentConfirm();
  const preview = useAppointmentPreview();
  const busy = confirm.isPending || preview.isPending;
  const body = {
    dealershipId: dealership.id,
    customerId: details.customer.id,
    vehicleId: details.vehicle.id,
    serviceTypeId: serviceType.id,
    start: proposal.start,
  };

  /**
   * `409 sch.resource_unavailable`: someone took the technician or bay. The server's suggestion carries ids only, so
   * a fresh preview (same rule, BR-SCH-07) gives the next free pair with names; if none is left, back to step 2.
   */
  const takeNextFree = () =>
    preview.mutate(
      { data: body },
      {
        onSuccess: (result) =>
          result.valid && result.preview
            ? props.onRetaken(result.preview)
            : props.onRefused(messageFor(result.problems[0] ?? { code: 'sch.no_technician_free', message: '' })),
        onError: (error) => props.onRefused(messageFor(error.problem)),
      },
    );

  const submit = () => {
    if (busy) return;
    confirm.mutate(
      {
        data: { ...body, technicianId: proposal.technician.id, serviceBayId: proposal.serviceBay.id },
        headers: { 'Idempotency-Key': idempotencyKey },
      },
      {
        onSuccess: props.onConfirmed,
        onError: (error: ApiError) => {
          if (error.code === 'sch.resource_unavailable') takeNextFree();
          else if (error.code.startsWith('sch.') || error.code === 'core.value_not_allowed')
            props.onRefused(messageFor(error.problem));
          // Anything else (network, 5xx, in progress) stays here: "Try again" resends with the same key.
        },
      },
    );
  };

  const error = confirm.error && confirm.error.code !== 'sch.resource_unavailable' ? confirm.error : null;

  return (
    <div className="grid gap-6">
      <StepHeading description="Check the details, then confirm.">Confirm your booking</StepHeading>

      {retaken ? (
        <Alert role="status">
          <AlertTriangle />
          <AlertTitle>That slot was just taken</AlertTitle>
          <AlertDescription>
            Someone booked the technician or bay a moment ago. The same time is still free with the team below.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 rounded-lg border p-4">
        <dl className={SUMMARY}>
          <dt className="text-muted-foreground">When</dt>
          <dd className="font-medium">
            {formatDay(proposal.start, tz)}, {formatTime(proposal.start, tz)}–{formatTime(proposal.end, tz)}{' '}
            <span className="text-muted-foreground font-normal">({zoneLabel(proposal.start, tz)})</span>
          </dd>
          <dt className="text-muted-foreground">Service</dt>
          <dd>
            {serviceType.name} · {formatDuration(serviceType.durationMinutes)}
          </dd>
          <dt className="text-muted-foreground">Dealership</dt>
          <dd>{dealership.name}</dd>
        </dl>
        <Separator />
        <dl className={SUMMARY}>
          <dt className="text-muted-foreground">Customer</dt>
          <dd>{details.customer.name}</dd>
          <dt className="text-muted-foreground">Vehicle</dt>
          <dd>{describeVehicle(details.vehicle)}</dd>
        </dl>
        <Separator />
        <dl className={SUMMARY}>
          <dt className="text-muted-foreground">Technician</dt>
          <dd className="font-semibold">{proposal.technician.name}</dd>
          <dt className="text-muted-foreground">Service bay</dt>
          <dd className="font-semibold">{proposal.serviceBay.name}</dd>
        </dl>
      </div>

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTriangle />
          <AlertTitle>The booking did not go through</AlertTitle>
          <AlertDescription>
            <p>{messageFor(error.problem)}</p>
            {error.problem.traceId ? <p className="text-xs">Trace ID: {error.problem.traceId}</p> : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={props.onBack} disabled={busy}>
          Back
        </Button>
        <Button type="button" onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {error ? 'Try again' : 'Confirm booking'}
        </Button>
      </div>
    </div>
  );
}
