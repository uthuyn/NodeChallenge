import { Info } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppointmentList } from '@/lib/api/generated/endpoints/scheduling-sch/scheduling-sch';
import type { Dealership } from '@/lib/api/generated/model';
import { DealershipSelect } from '@/modules/dlr';
import { messageFor } from '../booking/booking-errors';
import { formatDay, formatTime, zoneLabel } from '../booking/booking-time';

export const PAGE_SIZE = 20;

/**
 * Demo view: every appointment of a dealership for the next 31 days (the list endpoint's default range, D-26), so a
 * booking can be checked right after it is made. A real customer page lists only the signed-in customer's own
 * appointments, with the customer id taken from the verified token; see the notice and docs/clients/hubweb.md.
 */
export function AppointmentList() {
  const [dealership, setDealership] = useState<Dealership | null>(null);
  // Keyset paging: a stack of cursors, so "Previous" goes back to the page before.
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const { data, isLoading, isError, error } = useAppointmentList(
    { dealershipId: dealership?.id ?? '', limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) },
    // Bookings change all the time: always ask the API (the app's default keeps master data for 5 minutes).
    { query: { enabled: dealership !== null, staleTime: 0 } },
  );
  const items = data?.items ?? [];
  const tz = dealership?.timeZone ?? 'UTC';

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Appointments</h2>
        <p className="text-muted-foreground text-sm">Upcoming appointments of a dealership, next 31 days.</p>
      </div>

      <Alert>
        <Info aria-hidden />
        <AlertTitle>Demo view, not the customer page</AlertTitle>
        <AlertDescription>
          <p>
            This page lists every appointment of a dealership, so a booking can be checked right after it is made. It
            has no sign-in, so anyone could see everyone's bookings.
          </p>
          <p>
            In a real system a customer sees only their own appointments: the API reads the customer id from the
            verified JWT access token (the <code>sub</code> claim) and ignores any customer id sent in the request. Only
            staff with a role for that dealership may list all of its appointments.
          </p>
        </AlertDescription>
      </Alert>

      <div className="max-w-sm">
        <DealershipSelect
          value={dealership?.id ?? ''}
          onChange={(d) => {
            setDealership(d);
            setCursors([]);
          }}
        />
      </div>

      {dealership === null ? null : isLoading ? (
        <div className="grid gap-2" aria-label="Loading appointments">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : isError ? (
        <Alert variant="destructive">
          <AlertTitle>The appointments could not be loaded</AlertTitle>
          <AlertDescription>
            <p>{messageFor(error.problem)}</p>
            <p className="text-xs">Trace ID: {error.problem.traceId}</p>
          </AlertDescription>
        </Alert>
      ) : items.length === 0 && cursors.length === 0 ? (
        <p className="text-muted-foreground text-sm">No appointments at {dealership.name} in the next 31 days.</p>
      ) : (
        <div className="grid gap-3">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Appointments at {dealership.name}, times in {zoneLabel(new Date().toISOString(), tz)}
              </caption>
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    When
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Service
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Technician
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Bay
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="px-3 py-2 whitespace-nowrap">
                      {formatDay(a.start, tz)}, {formatTime(a.start, tz)}–{formatTime(a.end, tz)}{' '}
                      <span className="text-muted-foreground text-xs">{zoneLabel(a.start, tz)}</span>
                    </td>
                    <td className="px-3 py-2">{a.serviceType.name}</td>
                    <td className="px-3 py-2">{a.technician.name}</td>
                    <td className="px-3 py-2">{a.serviceBay.name}</td>
                    <td className="px-3 py-2">
                      {a.status === 'confirmed' ? (
                        <Badge>Confirmed</Badge>
                      ) : (
                        <Badge variant="outline" title={a.cancelReason ?? undefined}>
                          Cancelled
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Appointment pages" className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={cursors.length === 0}
              onClick={() => setCursors((c) => c.slice(0, -1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!data?.page.next}
              onClick={() => data?.page.next && setCursors((c) => [...c, data.page.next!])}
            >
              Next
            </Button>
          </nav>
        </div>
      )}
    </div>
  );
}
