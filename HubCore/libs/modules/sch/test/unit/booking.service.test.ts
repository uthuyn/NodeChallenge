/**
 * BookingService with in-memory ports: the confirm paths a real race rarely hits on demand
 * (automatic pick moving after the lock, an exclusion violation, giving up after three attempts).
 */
import { loadConfig } from '@plt/config';
import { ReferenceGenerator } from '@plt/ids';
import { DomainError } from '@plt/errors';
import type { EventEnvelope } from '@plt/events';
import { FixedClock } from '@plt/time';
import { describe, expect, it } from 'vitest';
import {
  type Appointment,
  AppointmentRepository,
  type AppointmentTransaction,
  type NewAppointment,
  SlotTakenError,
} from '../../src/domain/appointment.js';
import type { BookedSlot } from '../../src/domain/availability.rules.js';
import { BookingService } from '../../src/domain/booking.service.js';
import {
  CustomerDirectory,
  DealershipDirectory,
  ServiceCatalog,
  WorkshopDirectory,
} from '../../src/domain/ports/directories.js';
import { bay, booked, dealership, fullService, NOW, request, technician } from './fixtures.js';

/** Every port call is recorded (`calls`), so tests can pin how often the owner modules are asked. */
class Directories {
  calls: Array<{ method: string; ids: string[] }> = [];
  /** Ids the owner modules no longer know (left out of batch results, null from single lookups). */
  missing = new Set<string>();
  private record = (method: string, ids: readonly string[]) => this.calls.push({ method, ids: [...ids] });
  private known = (ids: readonly string[]) => ids.filter((id) => !this.missing.has(id));

  dealerships = new (class extends DealershipDirectory {
    constructor(private readonly d: Directories) {
      super();
    }
    get = async (id: string) => {
      this.d.record('dealership', [id]);
      return id === 'd-london' ? dealership() : null;
    };
  })(this);
  workshop = new (class extends WorkshopDirectory {
    constructor(private readonly d: Directories) {
      super();
    }
    qualifiedTechnicians = async () => [technician('t-1'), technician('t-2')];
    serviceBays = async () => [bay('b-1'), bay('b-2')];
    technician = async (id: string) => {
      this.d.record('technician', [id]);
      return technician(id);
    };
    serviceBay = async (id: string) => {
      this.d.record('serviceBay', [id]);
      return bay(id);
    };
    techniciansByIds = async (ids: readonly string[]) => {
      this.d.record('techniciansByIds', ids);
      return this.d.known(ids).map((id) => technician(id));
    };
    serviceBaysByIds = async (ids: readonly string[]) => {
      this.d.record('serviceBaysByIds', ids);
      return this.d.known(ids).map((id) => bay(id));
    };
  })(this);
  catalog = new (class extends ServiceCatalog {
    constructor(private readonly d: Directories) {
      super();
    }
    serviceType = async (id: string) => {
      this.d.record('serviceType', [id]);
      return fullService();
    };
    serviceTypesByIds = async (ids: readonly string[]) => {
      this.d.record('serviceTypesByIds', ids);
      return this.d.known(ids).map((id) => fullService({ id, name: `Service ${id}` }));
    };
  })(this);
  customers = new (class extends CustomerDirectory {
    customerExists = async () => true;
    vehicle = async () => ({ vehicleId: 'v-1', customerId: 'c-1' });
  })();
}

/**
 * Scripted repository. `bookedInTx[i]` is what the i-th transaction sees after taking its locks (the last entry
 * repeats); `outside` is the possibly stale view before any lock. A failed insert makes the winner visible outside.
 */
class ScriptedRepository extends AppointmentRepository {
  transactions = 0;
  locks: string[][] = [];
  inserted: { appointment: NewAppointment; events: EventEnvelope[] }[] = [];
  constructor(
    private readonly bookedInTx: BookedSlot[][],
    private readonly failInsert: number[] = [],
  ) {
    super();
  }
  findById = async () => null;
  findByIdempotencyKey = async () => null;
  list: AppointmentRepository['list'] = async () => [];
  outside: BookedSlot[] = [];
  booked = async () => this.outside;
  async inTransaction<T>(work: (tx: AppointmentTransaction) => Promise<T>): Promise<T> {
    const n = this.transactions++;
    return work({
      lockResources: async (ids) => {
        this.locks.push([...ids].sort());
      },
      booked: async () => this.bookedInTx[n] ?? this.bookedInTx.at(-1) ?? [],
      insert: async (appointment, events) => {
        if (this.failInsert.includes(n)) {
          this.outside = this.bookedInTx[n + 1] ?? this.outside;
          throw new SlotTakenError('sch_appointment_technician_no_overlap');
        }
        this.inserted.push({ appointment, events });
        const now = new Date(NOW);
        return {
          ...appointment,
          status: 'confirmed',
          cancelReason: null,
          cancelledAt: null,
          version: 1,
          createdAt: now,
          updatedAt: now,
        } as Appointment;
      },
      findForUpdate: async () => null,
      cancel: async () => {
        throw new Error('not used');
      },
    });
  }
}

const service = (repo: AppointmentRepository, d = new Directories()) => {
  return new BookingService(
    d.dealerships,
    d.workshop,
    d.catalog,
    d.customers,
    repo,
    new FixedClock(new Date(NOW)),
    new (class extends ReferenceGenerator {
      private n = 0;
      next = () => String(1000 + ++this.n);
    })(),
    loadConfig({ DATABASE_URL: 'postgresql://unused/db' }),
  );
};

const slot = ['2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z'] as const;

describe('BookingService.confirm', () => {
  it('BR-SCH-06 BR-SCH-15 inserts the locked pair together with one confirmed event', async () => {
    const repo = new ScriptedRepository([[]]);
    const a = await service(repo).confirm(request());
    expect(a).toMatchObject({ technicianId: 't-1', serviceBayId: 'b-1', technician: { name: 'Tech t-1' } });
    expect(repo.locks).toEqual([['b-1', 't-1']]);
    expect(repo.inserted).toHaveLength(1);
    expect(repo.inserted[0]!.events.map((e) => e.type)).toEqual(['sch.appointment.confirmed']);
  });

  it('BR-SCH-07 BR-SCH-09 when the automatic pick was taken before the lock, retries with the next free pair', async () => {
    // Transaction 1 sees t-1 and b-1 taken after locking; transaction 2 locks the new pair and books it.
    const taken = [booked('t-1', 'b-1', ...slot)];
    const repo = new ScriptedRepository([taken, taken]);
    const a = await service(repo).confirm(request());
    expect(repo.locks).toEqual([
      ['b-1', 't-1'],
      ['b-2', 't-2'],
    ]);
    expect(a).toMatchObject({ technicianId: 't-2', serviceBayId: 'b-2' });
  });

  it('BR-SCH-06 an exclusion violation is treated as a lost race and retried', async () => {
    const repo = new ScriptedRepository([[], [booked('t-1', 'b-1', ...slot)]], [0]);
    const a = await service(repo).confirm(request());
    expect(repo.transactions).toBe(2);
    expect(a).toMatchObject({ technicianId: 't-2', serviceBayId: 'b-2' });
  });

  it('BR-SCH-09 gives up after three attempts with resource_unavailable', async () => {
    const repo = new ScriptedRepository([[], [], [], []], [0, 1, 2]);
    const error = await service(repo)
      .confirm(request())
      .catch((e: unknown) => e);
    expect(repo.transactions).toBe(3);
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: 'sch.resource_unavailable' });
  });

  it('BR-SCH-04 an automatic pick that loses its last race to a full house says no_technician_free, not a conflict', async () => {
    // Three lost inserts; after the last one both technicians and bays are booked.
    const full = [booked('t-1', 'b-1', ...slot), booked('t-2', 'b-2', ...slot)];
    const repo = new ScriptedRepository([[], [], [], full], [0, 1, 2]);
    const error = await service(repo)
      .confirm(request())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'sch.no_technician_free' });
  });

  it('BR-SCH-09 a requested pair taken under the lock is rejected with a suggestion, not silently swapped', async () => {
    const repo = new ScriptedRepository([[booked('t-1', 'b-1', ...slot)]]);
    const error = await service(repo)
      .confirm(request({ technicianId: 't-1', serviceBayId: 'b-1' }))
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'sch.resource_unavailable',
      params: { suggestion: { technicianId: 't-2', serviceBayId: 'b-2' } },
    });
    expect(repo.inserted).toHaveLength(0);
  });

  it('BR-SCH-12 an unknown id wins over other problems (404 before 422)', async () => {
    const repo = new ScriptedRepository([[]]);
    const error = await service(repo)
      .confirm(request({ dealershipId: 'd-unknown' }))
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'core.not_found', params: { resource: 'dealership' } });
    expect(repo.transactions).toBe(0);
  });
});

describe('BookingService.list (names from the owner modules)', () => {
  /** A page of `count` appointments spread over `technicians` technicians, `bays` bays and `types` service types. */
  const page = (count: number, technicians: number, bays: number, types: number): Appointment[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `a-${i}`,
      reference: String(5000 + i),
      dealershipId: 'd-london',
      customerId: 'c-1',
      vehicleId: 'v-1',
      serviceTypeId: `s-${i % types}`,
      technicianId: `t-${i % technicians}`,
      serviceBayId: `b-${i % bays}`,
      start: new Date('2027-01-12T09:00:00Z'),
      end: new Date('2027-01-12T10:30:00Z'),
      status: 'confirmed',
      cancelReason: null,
      cancelledAt: null,
      version: 1,
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
    }));
  const listing = (rows: Appointment[]) => {
    const repo = new ScriptedRepository([]);
    repo.list = async () => rows;
    const directories = new Directories();
    return { directories, run: () => service(repo, directories).list({ dealershipId: 'd-london', limit: 50 }) };
  };

  it('asks each owner module once per page, not once per appointment (no N+1)', async () => {
    const { directories, run } = listing(page(50, 20, 10, 3));
    const result = await run();

    expect(result.items).toHaveLength(50);
    const byMethod = (m: string) => directories.calls.filter((c) => c.method === m);
    expect(byMethod('techniciansByIds')).toHaveLength(1);
    expect(byMethod('techniciansByIds')[0]!.ids).toHaveLength(20);
    expect(byMethod('serviceBaysByIds')).toHaveLength(1);
    expect(byMethod('serviceBaysByIds')[0]!.ids).toHaveLength(10);
    expect(byMethod('serviceTypesByIds')).toHaveLength(1);
    expect(byMethod('serviceTypesByIds')[0]!.ids).toHaveLength(3);
    expect(byMethod('dealership')).toHaveLength(1);
    expect(directories.calls.map((c) => c.method)).not.toContain('technician');
    expect(directories.calls.map((c) => c.method)).not.toContain('serviceBay');
    expect(directories.calls.map((c) => c.method)).not.toContain('serviceType');
    // Each row gets the names of its own resources.
    const row = result.items[21]!;
    expect(row.technician).toEqual({ id: 't-1', name: technician('t-1').name });
    expect(row.serviceBay).toEqual({ id: 'b-1', name: bay('b-1').name });
    expect(row.serviceType).toMatchObject({ id: 's-0', name: 'Service s-0' });
  });

  it('shows "(unknown)" for a resource its owner no longer knows, and keeps the rest', async () => {
    const { directories, run } = listing(page(4, 2, 2, 1));
    directories.missing.add('t-1');
    const result = await run();
    expect(result.items.map((a) => a.technician.name)).toEqual([
      technician('t-0').name,
      '(unknown)',
      technician('t-0').name,
      '(unknown)',
    ]);
  });

  it('asks nobody for an empty page', async () => {
    const { directories, run } = listing([]);
    expect((await run()).items).toEqual([]);
    expect(directories.calls).toEqual([]);
  });
});
