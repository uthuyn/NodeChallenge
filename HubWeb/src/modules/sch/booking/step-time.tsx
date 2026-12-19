import { CalendarClock, Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { formatDuration } from '@/modules/cat';
import { useAppointmentPreview } from '@/lib/api/generated/endpoints/scheduling-sch/scheduling-sch';
import { messageFor } from './booking-errors';
import {
  fromLocalDate,
  isBookableDay,
  lastBookableDate,
  type LocalDate,
  slotsFor,
  todayIn,
  toLocalDate,
} from './booking-time';
import { StepHeading } from './step-heading';
import type { Details, Proposal } from './use-booking';

interface Props {
  details: Details;
  /** The start chosen before (coming back from step 3). */
  initialStart?: string;
  /** Why the user is back here (a refused confirmation). */
  notice?: string;
  now: () => Date;
  onBack: () => void;
  onPreviewed: (proposal: Proposal) => void;
}

export function StepTime({ details, initialStart, notice, now, onBack, onPreviewed }: Props) {
  const { dealership, serviceType } = details;
  const tz = dealership.timeZone;
  const at = now();
  const [day, setDay] = useState<LocalDate | undefined>(initialStart ? todayInZone(initialStart, tz) : undefined);
  const [start, setStart] = useState<string | undefined>(initialStart);
  const [problems, setProblems] = useState<string[]>(notice ? [notice] : []);
  const preview = useAppointmentPreview();

  const slots = useMemo(
    () => (day ? slotsFor(day, dealership.openingHours, tz, serviceType.durationMinutes, at) : []),
    // `at` changes every render; the slots only need to follow the day and the details.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day, dealership, serviceType],
  );

  const check = () => {
    if (!start) return;
    setProblems([]);
    preview.mutate(
      {
        data: {
          dealershipId: dealership.id,
          customerId: details.customer.id,
          vehicleId: details.vehicle.id,
          serviceTypeId: serviceType.id,
          start,
        },
      },
      {
        onSuccess: (result) => {
          if (result.valid && result.preview) onPreviewed(result.preview);
          else setProblems(result.problems.map((p) => messageFor(p)));
        },
        onError: (error) => setProblems([messageFor(error.problem)]),
      },
    );
  };

  return (
    <div className="grid gap-6">
      <StepHeading
        description={`${serviceType.name} takes ${formatDuration(serviceType.durationMinutes)}. Times are local to ${dealership.name} (${tz}).`}
      >
        Choose a time
      </StepHeading>

      <div className="grid gap-6 md:grid-cols-[auto_1fr]">
        <Calendar
          mode="single"
          className="rounded-lg border"
          selected={day ? fromLocalDate(day) : undefined}
          onSelect={(d) => {
            setDay(d ? toLocalDate(d) : undefined);
            setStart(undefined);
            setProblems([]);
          }}
          defaultMonth={day ? fromLocalDate(day) : fromLocalDate(todayIn(tz, at))}
          startMonth={fromLocalDate(todayIn(tz, at))}
          endMonth={fromLocalDate(lastBookableDate(tz, at))}
          disabled={(d) => !isBookableDay(toLocalDate(d), dealership.openingHours, tz, at)}
        />

        <fieldset className="grid content-start gap-3">
          <legend className="mb-2 text-sm font-medium">Start time</legend>
          {!day ? (
            <p className="text-muted-foreground text-sm">Pick a day to see the start times.</p>
          ) : slots.length === 0 ? (
            <p className="text-muted-foreground text-sm">No start times left on this day. Pick another day.</p>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-4 lg:grid-cols-6">
              {slots.map((slot) => (
                <Button
                  key={slot.start}
                  type="button"
                  size="sm"
                  variant={slot.start === start ? 'default' : 'outline'}
                  aria-pressed={slot.start === start}
                  onClick={() => {
                    setStart(slot.start);
                    setProblems([]);
                  }}
                >
                  {slot.label}
                </Button>
              ))}
            </div>
          )}
        </fieldset>
      </div>

      {problems.length > 0 ? (
        <Alert variant="destructive" role="alert">
          <CalendarClock />
          <AlertTitle>This time cannot be booked</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex justify-between">
        <Button type="button" variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button type="button" onClick={check} disabled={!start || preview.isPending}>
          {preview.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Check availability
        </Button>
      </div>
    </div>
  );
}

/** The dealership-local day of an instant. */
function todayInZone(instant: string, tz: string): LocalDate {
  return todayIn(tz, new Date(instant));
}
