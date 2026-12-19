import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { AppointmentList, BookingWizard } from '@/modules/sch';

type View = 'book' | 'appointments';
const viewOf = (hash: string): View => (hash === '#/appointments' ? 'appointments' : 'book');

/** Two views behind the URL hash (`#/appointments`), so each can be linked without a router library. */
function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>(() => viewOf(window.location.hash));
  useEffect(() => {
    const onChange = () => setView(viewOf(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return [view, (v) => (window.location.hash = v === 'appointments' ? '#/appointments' : '#/')];
}

export function App() {
  const [client] = useState(
    () =>
      new QueryClient({
        // Master data changes rarely; bookings are never cached here (the API decides availability).
        defaultOptions: { queries: { staleTime: 5 * 60_000, retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  const [view, setView] = useView();
  const tab = (v: View, label: string) => (
    <Button
      type="button"
      variant={view === v ? 'secondary' : 'ghost'}
      size="sm"
      aria-current={view === v ? 'page' : undefined}
      onClick={() => setView(v)}
    >
      {label}
    </Button>
  );
  return (
    <QueryClientProvider client={client}>
      <div className="min-h-svh">
        <header className="border-b bg-white">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-4">
            <p className="font-semibold tracking-tight">Hub Motors · Service booking</p>
            <nav aria-label="Main" className="flex items-center gap-1">
              {tab('book', 'Book')}
              {tab('appointments', 'Appointments (demo)')}
            </nav>
            {import.meta.env.VITE_API_MOCK === 'true' ? (
              <span className="text-warning text-xs font-medium">Demo data (mock API)</span>
            ) : null}
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-8">
          {view === 'book' ? (
            <>
              <h1 className="sr-only">Book a service appointment</h1>
              <BookingWizard />
            </>
          ) : (
            <>
              <h1 className="sr-only">Appointments</h1>
              <AppointmentList />
            </>
          )}
        </main>
      </div>
    </QueryClientProvider>
  );
}
