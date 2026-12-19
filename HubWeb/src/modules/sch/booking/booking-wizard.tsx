import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { StepConfirm } from './step-confirm';
import { StepDetails } from './step-details';
import { StepDone } from './step-done';
import { StepTime } from './step-time';
import { STEPS, useBooking } from './use-booking';

interface Props {
  /** Injected for tests; the real clock otherwise. */
  now?: () => Date;
  /** Injected for tests; a random UUID otherwise. */
  newKey?: () => string;
}

/** The three-step booking flow of docs/clients/hubweb.md. */
export function BookingWizard({ now = () => new Date(), newKey = () => crypto.randomUUID() }: Props) {
  const [state, dispatch] = useBooking();
  const current = state.step === 'done' ? STEPS.length : STEPS.findIndex((s) => s.id === state.step);

  return (
    <div className="grid gap-6">
      <nav aria-label="Booking progress">
        <ol className="grid grid-cols-3 gap-2">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              aria-current={i === current ? 'step' : undefined}
              className={cn(
                'border-t-4 pt-2 text-sm',
                i < current
                  ? 'border-primary text-foreground'
                  : i === current
                    ? 'border-primary font-semibold'
                    : 'text-muted-foreground border-muted',
              )}
            >
              <span className="text-muted-foreground block text-xs">Step {i + 1}</span>
              {s.title}
            </li>
          ))}
        </ol>
      </nav>

      <Card>
        <CardContent>
          {state.step === 'details' ? (
            <StepDetails
              {...(state.details ? { initial: state.details } : {})}
              onNext={(details) => dispatch({ type: 'details', details })}
            />
          ) : null}
          {state.step === 'time' ? (
            <StepTime
              details={state.details}
              {...(state.start ? { initialStart: state.start } : {})}
              {...(state.notice ? { notice: state.notice } : {})}
              now={now}
              onBack={() => dispatch({ type: 'back' })}
              onPreviewed={(proposal) => dispatch({ type: 'previewed', proposal, key: newKey() })}
            />
          ) : null}
          {state.step === 'confirm' ? (
            <StepConfirm
              key={state.idempotencyKey}
              details={state.details}
              proposal={state.proposal}
              idempotencyKey={state.idempotencyKey}
              retaken={state.retaken ?? false}
              onBack={() => dispatch({ type: 'back' })}
              onConfirmed={(appointment) => dispatch({ type: 'confirmed', appointment })}
              onRetaken={(proposal) => dispatch({ type: 'retaken', proposal, key: newKey() })}
              onRefused={(notice) => dispatch({ type: 'refused', notice })}
            />
          ) : null}
          {state.step === 'done' ? (
            <StepDone
              details={state.details}
              appointment={state.appointment}
              onRestart={() => dispatch({ type: 'restart' })}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
