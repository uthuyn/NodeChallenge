import { useEffect, useRef } from 'react';

/** Each step's heading takes focus when the step opens, so screen readers announce the new step (spec: Behaviour). */
export function StepHeading({ children, description }: { children: string; description?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="grid gap-1">
      <h2 ref={ref} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        {children}
      </h2>
      {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
    </div>
  );
}
