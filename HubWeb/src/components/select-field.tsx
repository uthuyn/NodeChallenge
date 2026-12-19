import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

export interface SelectOption {
  value: string;
  label: string;
  /** Shown after the label in the list, e.g. a duration. */
  hint?: string;
}

interface SelectFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder: string;
  loading?: boolean;
  disabled?: boolean;
  error?: string;
}

/** A labelled shadcn select with loading and error states; the label is linked to the trigger for screen readers. */
export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  loading,
  disabled,
  error,
}: SelectFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {loading ? (
        <Skeleton className="h-9 w-full" aria-label={`Loading ${label.toLowerCase()}`} role="status" />
      ) : (
        <Select value={value} onValueChange={onChange} disabled={disabled ?? false}>
          <SelectTrigger
            id={id}
            className="w-full"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
                {o.hint ? <span className="text-muted-foreground">· {o.hint}</span> : null}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {error ? (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
