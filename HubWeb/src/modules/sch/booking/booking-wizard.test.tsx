import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createScenario, DEALERSHIPS, type Scenario } from '@/lib/api/mock/scenario';
import { a11yViolations } from '@/test/a11y';
import { BookingWizard } from './booking-wizard';

/** Monday 21 Dec 2026, 11:00 in Berlin. */
const NOW = new Date('2026-12-21T10:00:00Z');
const TUESDAY_9_BERLIN = '2026-12-22T08:00:00.000Z';

const server = setupServer();
let scenario: Scenario;
let keys: number;

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());
beforeEach(() => {
  scenario = createScenario();
  server.resetHandlers(...scenario.handlers);
  keys = 0;
});

function renderWizard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={client}>
      <BookingWizard now={() => NOW} newKey={() => `key-${++keys}`} />
    </QueryClientProvider>,
  );
  return { user, ...view };
}

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, field: string, option: RegExp | string) {
  await user.click(await screen.findByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function fillDetails(user: User, { dealership = 'Hub Motors Berlin', service = /^Oil change/ } = {}) {
  await choose(user, 'Dealership', dealership);
  await choose(user, 'Service', service);
  await choose(user, 'Customer', 'Alex Example');
  await choose(user, 'Vehicle', /Volkswagen Golf/);
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('heading', { name: 'Choose a time' });
}

async function pickTuesdayNine(user: User) {
  await user.click(screen.getByRole('button', { name: /December 22/ }));
  await user.click(screen.getByRole('button', { name: '09:00' }));
  await user.click(screen.getByRole('button', { name: 'Check availability' }));
}

describe('booking wizard', () => {
  it('books in three steps: details, time with preview, confirm (and each step passes axe)', async () => {
    const { user, container } = renderWizard();
    await screen.findByRole('combobox', { name: 'Dealership' });
    expect(await a11yViolations(container)).toEqual([]);

    await fillDetails(user);
    expect(screen.getByRole('heading', { name: 'Choose a time' })).toHaveFocus();
    expect(await a11yViolations(container)).toEqual([]);

    await pickTuesdayNine(user);
    await screen.findByRole('heading', { name: 'Confirm your booking' });
    expect(screen.getByText('Tue 22 Dec 2026, 09:00–09:45', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Robin Berlin')).toBeInTheDocument();
    expect(screen.getByText('Bay 1')).toBeInTheDocument();
    expect(await a11yViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
    await screen.findByRole('heading', { name: 'Booking confirmed' });
    // The booking reference (a Snowflake id as 12 Base32 characters, D-36/D-46) is shown under the heading, not the UUID.
    expect(screen.getByText('Booking reference')).toBeInTheDocument();
    expect(screen.getByTestId('booking-reference').textContent).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    );
    expect(screen.queryByText(/019b0000-/)).not.toBeInTheDocument();
    expect(await a11yViolations(container)).toEqual([]);

    expect(scenario.confirms).toHaveLength(1);
    expect(scenario.confirms[0]).toMatchObject({
      key: 'key-1',
      body: { start: TUESDAY_9_BERLIN, serviceBayId: '019b0000-0000-7000-8000-000000000051' },
    });
  });

  it('asks for every detail before it continues', async () => {
    const { user } = renderWizard();
    await screen.findByRole('combobox', { name: 'Dealership' });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    for (const text of ['Choose a dealership', 'Choose a service', 'Choose a customer', 'Choose a vehicle']) {
      expect(await screen.findByText(text, { selector: 'p' })).toBeInTheDocument();
    }
    expect(screen.queryByRole('heading', { name: 'Choose a time' })).not.toBeInTheDocument();
  });

  it('BR-SCH-03 shows why a preview is not possible and stays on the time step', async () => {
    const { user } = renderWizard();
    await fillDetails(user, { dealership: 'Hub Motors New York', service: /^EV battery check/ });
    await user.click(screen.getByRole('button', { name: /December 22/ }));
    await user.click(screen.getByRole('button', { name: '09:00' }));
    await user.click(screen.getByRole('button', { name: 'Check availability' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No technician at this dealership can do this service');
    expect(screen.getByRole('heading', { name: 'Choose a time' })).toBeInTheDocument();
  });

  it('disables closed days in the calendar', async () => {
    const { user } = renderWizard();
    await fillDetails(user);
    expect(screen.getByRole('button', { name: /December 27/ })).toBeDisabled(); // Sunday
    expect(screen.getByRole('button', { name: /December 22/ })).toBeEnabled();
  });

  it('BR-SCH-09 when the slot is taken between preview and confirm, offers the next free bay and books it', async () => {
    const { user } = renderWizard();
    await fillDetails(user);
    await pickTuesdayNine(user);
    await screen.findByRole('heading', { name: 'Confirm your booking' });

    scenario.take(DEALERSHIPS[0]!.id, TUESDAY_9_BERLIN, 'bay'); // someone else takes Bay 1
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));

    expect(await screen.findByText('That slot was just taken')).toBeInTheDocument();
    expect(screen.getByText('Bay 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
    await screen.findByRole('heading', { name: 'Booking confirmed' });

    expect(scenario.confirms.map((c) => [c.key, c.body.serviceBayId?.slice(-2)])).toEqual([
      ['key-1', '51'],
      ['key-2', '52'], // a new body is a new confirmation, with its own key
    ]);
  });

  it('goes back to the time step with the reason when nobody is free any more', async () => {
    const { user } = renderWizard();
    await fillDetails(user);
    await pickTuesdayNine(user);
    await screen.findByRole('heading', { name: 'Confirm your booking' });
    scenario.take(DEALERSHIPS[0]!.id, TUESDAY_9_BERLIN, 'technician');
    await user.click(screen.getByRole('button', { name: 'Confirm booking' }));
    await screen.findByRole('heading', { name: 'Choose a time' });
    expect(screen.getByRole('alert')).toHaveTextContent('No technician is free at that time');
  });

  it('BR-SCH-10 a double click while the request is on its way sends it once', async () => {
    const { user } = renderWizard();
    await fillDetails(user);
    await pickTuesdayNine(user);
    const button = await screen.findByRole('button', { name: 'Confirm booking' });
    // Hold the answer: without this the booking completes between the two clicks and the test proves nothing.
    const release = scenario.hold();
    await user.dblClick(button);
    await waitFor(() => expect(scenario.confirms).toHaveLength(1));
    expect(button).toBeDisabled();
    release();
    await screen.findByRole('heading', { name: 'Booking confirmed' });
    expect(scenario.confirms).toHaveLength(1);
  });

  it('BR-SCH-10 after a network failure, "Try again" resends with the same Idempotency-Key', async () => {
    const failed: Array<string | null> = [];
    const { user } = renderWizard();
    await fillDetails(user);
    await pickTuesdayNine(user);
    server.use(
      http.post(
        '*/v1/sch/appointments',
        ({ request }) => {
          failed.push(request.headers.get('idempotency-key'));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/could not be reached/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Booking confirmed' });
    expect(failed).toEqual(['key-1']);
    expect(scenario.confirms.map((c) => c.key)).toEqual(['key-1']);
  });

  it('changing the customer clears the vehicle (it belongs to one customer)', async () => {
    const { user } = renderWizard();
    await choose(user, 'Customer', 'Alex Example');
    await choose(user, 'Vehicle', /Volkswagen Golf/);
    await choose(user, 'Customer', 'Sam Sample');
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Vehicle' })).toHaveTextContent('Choose a vehicle'),
    );
  });
});
