import { Injectable } from '@nestjs/common';
import { PrismaService } from '@plt/db';
import { type Dealership, openingHoursSchema } from '../domain/dealership.js';
import { DealershipRepository } from '../domain/dealership.repository.js';

type Row = Awaited<ReturnType<PrismaService['dlrDealership']['findUniqueOrThrow']>>;

const toDealership = (row: Row): Dealership => ({
  id: row.id,
  code: row.code,
  name: row.name,
  timeZone: row.timeZone,
  // Stored JSON is validated on the way out too: a bad row fails loudly instead of breaking booking rules later.
  openingHours: openingHoursSchema.parse(row.openingHours),
  isActive: row.isActive,
});

@Injectable()
export class PrismaDealershipRepository extends DealershipRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findById(id: string): Promise<Dealership | null> {
    const row = await this.prisma.dlrDealership.findUnique({ where: { id } });
    return row ? toDealership(row) : null;
  }

  async list(take: number, afterId?: string): Promise<Dealership[]> {
    const rows = await this.prisma.dlrDealership.findMany({
      where: afterId ? { id: { gt: afterId } } : {},
      orderBy: { id: 'asc' },
      take,
    });
    return rows.map(toDealership);
  }
}
