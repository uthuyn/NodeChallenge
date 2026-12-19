import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createScenario, CUSTOMERS, DEALERSHIPS, SERVICE_TYPES, VEHICLES } from '@/lib/api/mock/scenario';
import { a11yViolations } from '@/test/a11y';
import { AppointmentList } from './appointment-list';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());
beforeEach(() => server.resetHandlers(...createScenario().handlers));

/** Books through the mock API the way the wizard does: preview, then confirm with the proposed pair. */
async function book(start: string) {
  const customer = CUSTOMERS[0]!;
  const body = {
    dealershipId: DEALERSHIPS[0]!.id,
    serviceTypeId: SERVICE_TYPES.find((s) => s.code === 'oil_change')!.id,
    customerId: customer.id,
    vehicleId: VEHICLES[customer.id]![0]!.id,
    start,
  };
  const json = { 'content-type': 'application/json' };
  const preview = await (
    await fetch('http://localhost/v1/sch/appointments:preview', {
      method: 'POST',
      headers: json,
      body: JSON.stringify(body),
    })
  ).json();
  const res = await fetch('http://localhost/v1/sch/appointments', {
    method: 'POST',
    headers: { ...json, 'idempotency-key': crypto.randomUUID() },
    body: JSON.stringify({
      ...body,
      technicianId: preview.preview.technician.id,
      serviceBayId: preview.preview.serviceBay.id,
    }),
  });
  expect(res.status).toBe(201);
}

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={client}>
      <AppointmentList />
    </QueryClientProvider>,
  );
  return { user, ...view };
}

async function chooseDealership(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('combobox', { name: 'Dealership' }));
  await user.click(await screen.findByRole('option', { name }));
}

describe('appointment list (demo)', () => {
  it('says it is a demo and that the real page filters by the customer id from the JWT', async () => {
    renderList();
    const notice = screen.getByRole('alert');
    expect(within(notice).getByText('Demo view, not the customer page')).toBeInTheDocument();
    expect(notice).toHaveTextContent('reads the customer id from the verified JWT access token');
    expect(notice).toHaveTextContent('ignores any customer id sent in the request');
  });

  it("lists a dealership's appointments in its local time, with names, and passes axe", async () => {
    await book('2026-12-22T08:00:00.000Z'); // Tuesday 09:00 in Berlin
    const { user, container } = renderList();
    await chooseDealership(user, 'Hub Motors Berlin');

    const table = await screen.findByRole('table', { name: /Appointments at Hub Motors Berlin/ });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(2); // header + one appointment
    expect(rows[1]).toHaveTextContent('Tue 22 Dec 2026, 09:00–09:45');
    expect(rows[1]).toHaveTextContent('Oil change');
    expect(rows[1]).toHaveTextContent('Robin Berlin');
    expect(rows[1]).toHaveTextContent('Bay 1');
    expect(rows[1]).toHaveTextContent('Confirmed');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(await a11yViolations(container)).toEqual([]);
  });

  it('says so when a dealership has no appointments', async () => {
    await book('2026-12-22T08:00:00.000Z'); // in Berlin, not in New York
    const { user } = renderList();
    await chooseDealership(user, 'Hub Motors New York');
    expect(await screen.findByText(/No appointments at Hub Motors New York/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
