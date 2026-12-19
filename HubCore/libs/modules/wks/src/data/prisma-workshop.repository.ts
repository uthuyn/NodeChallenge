import { Injectable } from '@nestjs/common';
import { type Prisma, PrismaService } from '@plt/db';
import type { ServiceBay, Technician } from '../domain/workshop.js';
import { type BayFilter, type TechnicianFilter, WorkshopRepository } from '../domain/workshop.repository.js';

const withSkills = { skills: { include: { skill: { select: { code: true } } } } } as const;
type TechnicianRow = Prisma.WksTechnicianGetPayload<{ include: typeof withSkills }>;

const toTechnician = (row: TechnicianRow): Technician => ({
  id: row.id,
  dealershipId: row.dealershipId,
  name: row.name,
  isActive: row.isActive,
  skills: row.skills.map((s) => s.skill.code).sort(),
});

@Injectable()
export class PrismaWorkshopRepository extends WorkshopRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async technicians(filter: TechnicianFilter, take: number, afterId?: string): Promise<Technician[]> {
    const rows = await this.prisma.wksTechnician.findMany({
      where: {
        dealershipId: filter.dealershipId,
        ...(filter.activeOnly ? { isActive: true } : {}),
        ...(filter.skillCode ? { skills: { some: { skill: { code: filter.skillCode } } } } : {}),
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      include: withSkills,
      orderBy: { id: 'asc' },
      take,
    });
    return rows.map(toTechnician);
  }

  async serviceBays(filter: BayFilter, take: number, afterId?: string): Promise<ServiceBay[]> {
    return this.prisma.wksServiceBay.findMany({
      where: {
        dealershipId: filter.dealershipId,
        ...(filter.activeOnly ? { isActive: true } : {}),
        ...(afterId ? { id: { gt: afterId } } : {}),
      },
      select: { id: true, dealershipId: true, name: true, isActive: true },
      orderBy: { id: 'asc' },
      take,
    });
  }

  async technician(id: string): Promise<Technician | null> {
    const row = await this.prisma.wksTechnician.findUnique({ where: { id }, include: withSkills });
    return row ? toTechnician(row) : null;
  }

  async serviceBay(id: string): Promise<ServiceBay | null> {
    return this.prisma.wksServiceBay.findUnique({
      where: { id },
      select: { id: true, dealershipId: true, name: true, isActive: true },
    });
  }

  async techniciansByIds(ids: readonly string[]): Promise<Technician[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.wksTechnician.findMany({ where: { id: { in: [...ids] } }, include: withSkills });
    return rows.map(toTechnician);
  }

  async serviceBaysByIds(ids: readonly string[]): Promise<ServiceBay[]> {
    if (!ids.length) return [];
    return this.prisma.wksServiceBay.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, dealershipId: true, name: true, isActive: true },
    });
  }
}
