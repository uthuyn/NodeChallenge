import { SelectField } from '@/components/select-field';
import { useServiceTypeList } from '@/lib/api/generated/endpoints/catalog-cat/catalog-cat';
import type { ServiceType } from '@/lib/api/generated/model';
import { formatDuration } from './format';

interface Props {
  value: string;
  onChange: (serviceType: ServiceType) => void;
  error?: string;
}

export function ServiceTypeSelect({ value, onChange, error }: Props) {
  const { data, isLoading } = useServiceTypeList({ limit: 100 });
  const items = data?.items ?? [];
  return (
    <SelectField
      id="service-type"
      label="Service"
      placeholder="Choose a service"
      value={value}
      loading={isLoading}
      options={items.map((s) => ({ value: s.id, label: s.name, hint: formatDuration(s.durationMinutes) }))}
      onChange={(id) => {
        const picked = items.find((s) => s.id === id);
        if (picked) onChange(picked);
      }}
      {...(error ? { error } : {})}
    />
  );
}
