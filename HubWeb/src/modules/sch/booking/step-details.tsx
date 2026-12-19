import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ServiceTypeSelect } from '@/modules/cat';
import { CustomerSelect, VehicleSelect } from '@/modules/cus';
import { DealershipSelect } from '@/modules/dlr';
import type { CustomerSummary, Dealership, ServiceType, Vehicle } from '@/lib/api/generated/model';
import { StepHeading } from './step-heading';
import type { Details } from './use-booking';

/** Every field starts empty; the schema requires each one before the step can continue. */
const required = <T,>(message: string) => z.custom<T | undefined>((v) => v != null, message);
const detailsSchema = z.object({
  dealership: required<Dealership>('Choose a dealership'),
  customer: required<CustomerSummary>('Choose a customer'),
  vehicle: required<Vehicle>('Choose a vehicle'),
  serviceType: required<ServiceType>('Choose a service'),
});

type DetailsForm = z.infer<typeof detailsSchema>;

export function StepDetails({ initial, onNext }: { initial?: Details; onNext: (details: Details) => void }) {
  const { control, handleSubmit, setValue, formState } = useForm<DetailsForm>({
    resolver: zodResolver(detailsSchema),
    defaultValues: initial ?? {
      dealership: undefined,
      customer: undefined,
      vehicle: undefined,
      serviceType: undefined,
    },
  });
  const customer = useWatch({ control, name: 'customer' });
  const errors = formState.errors;

  return (
    <form className="grid gap-6" onSubmit={handleSubmit((values) => onNext(values as Details))} noValidate>
      <StepHeading description="Where, for whom and what kind of service.">Booking details</StepHeading>
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={control}
          name="dealership"
          render={({ field }) => (
            <DealershipSelect
              value={field.value?.id ?? ''}
              onChange={field.onChange}
              {...(errors.dealership?.message ? { error: errors.dealership.message } : {})}
            />
          )}
        />
        <Controller
          control={control}
          name="serviceType"
          render={({ field }) => (
            <ServiceTypeSelect
              value={field.value?.id ?? ''}
              onChange={field.onChange}
              {...(errors.serviceType?.message ? { error: errors.serviceType.message } : {})}
            />
          )}
        />
        <Controller
          control={control}
          name="customer"
          render={({ field }) => (
            <CustomerSelect
              value={field.value?.id ?? ''}
              onChange={(c) => {
                field.onChange(c);
                // A vehicle belongs to one customer (BR-SCH-12): changing the customer clears it.
                setValue('vehicle', undefined);
              }}
              {...(errors.customer?.message ? { error: errors.customer.message } : {})}
            />
          )}
        />
        <Controller
          control={control}
          name="vehicle"
          render={({ field }) => (
            <VehicleSelect
              customerId={customer?.id ?? ''}
              value={field.value?.id ?? ''}
              onChange={field.onChange}
              {...(errors.vehicle?.message ? { error: errors.vehicle.message } : {})}
            />
          )}
        />
      </div>
      <div className="flex justify-end">
        <Button type="submit">Continue</Button>
      </div>
    </form>
  );
}
