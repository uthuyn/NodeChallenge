import { Injectable } from '@nestjs/common';
import { PrismaService } from '@plt/db';
import type { ServiceType } from '../domain/service-type.js';
import { ServiceTypeRepository } from '../domain/service-type.repository.js';

const fields = {
  id: true,
  code: true,
  name: true,
  durationMinutes: true,
  requiredSkillCode: true,
  isActive: true,
} as const;

@Injectable()
export class PrismaServiceTypeRepository extends ServiceTypeRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<ServiceType | null> {
    return this.prisma.catServiceType.findUnique({ where: { id }, select: fields });
  }

  async findByIds(ids: readonly string[]): Promise<ServiceType[]> {
    if (!ids.length) return [];
    return this.prisma.catServiceType.findMany({ where: { id: { in: [...ids] } }, select: fields });
  }

  listActive(take: number, afterId?: string): Promise<ServiceType[]> {
    return this.prisma.catServiceType.findMany({
      where: { isActive: true, ...(afterId ? { id: { gt: afterId } } : {}) },
      select: fields,
      orderBy: { id: 'asc' },
      take,
    });
  }
}
