import { SelectField } from '@/components/select-field';
import { useCustomerList, useCustomerVehicles } from '@/lib/api/generated/endpoints/customers-cus/customers-cus';
import type { CustomerSummary, Vehicle } from '@/lib/api/generated/model';
import { describeVehicle } from './format';

interface CustomerProps {
  value: string;
  onChange: (customer: CustomerSummary) => void;
  error?: string;
}

/** Release 1 has no customer search (docs/clients/hubweb.md, out of scope): the first page of customers is listed. */
export function CustomerSelect({ value, onChange, error }: CustomerProps) {
  const { data, isLoading } = useCustomerList({ limit: 100 });
  const items = data?.items ?? [];
  return (
    <SelectField
      id="customer"
      label="Customer"
      placeholder="Choose a customer"
      value={value}
      loading={isLoading}
      options={items.map((c) => ({ value: c.id, label: c.name }))}
      onChange={(id) => {
        const picked = items.find((c) => c.id === id);
        if (picked) onChange(picked);
      }}
      {...(error ? { error } : {})}
    />
  );
}

interface VehicleProps {
  customerId: string;
  value: string;
  onChange: (vehicle: Vehicle) => void;
  error?: string;
}

/** Only the chosen customer's vehicles can be picked (BR-SCH-12). */
export function VehicleSelect({ customerId, value, onChange, error }: VehicleProps) {
  const { data, isLoading } = useCustomerVehicles(customerId, { query: { enabled: customerId !== '' } });
  const items = data?.items ?? [];
  return (
    <SelectField
      id="vehicle"
      label="Vehicle"
      placeholder={customerId ? 'Choose a vehicle' : 'Choose a customer first'}
      value={value}
      disabled={!customerId}
      loading={customerId !== '' && isLoading}
      options={items.map((v) => ({ value: v.id, label: describeVehicle(v) }))}
      onChange={(id) => {
        const picked = items.find((v) => v.id === id);
        if (picked) onChange(picked);
      }}
      {...(error ? { error } : {})}
    />
  );
}
