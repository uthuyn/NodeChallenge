import { SelectField } from '@/components/select-field';
import { useDealershipList } from '@/lib/api/generated/endpoints/dealerships-dlr/dealerships-dlr';
import type { Dealership } from '@/lib/api/generated/model';

interface Props {
  value: string;
  onChange: (dealership: Dealership) => void;
  error?: string;
}

export function DealershipSelect({ value, onChange, error }: Props) {
  const { data, isLoading } = useDealershipList({ limit: 100 });
  const items = (data?.items ?? []).filter((d) => d.isActive);
  return (
    <SelectField
      id="dealership"
      label="Dealership"
      placeholder="Choose a dealership"
      value={value}
      loading={isLoading}
      options={items.map((d) => ({ value: d.id, label: d.name }))}
      onChange={(id) => {
        const picked = items.find((d) => d.id === id);
        if (picked) onChange(picked);
      }}
      {...(error ? { error } : {})}
    />
  );
}
