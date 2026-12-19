/**
 * Release-1 adapters: sch's ports answered in-process by the owner modules' public services (ADR-0008).
 * When an owner moves to its own service, only the class here changes (API client or local read model).
 */
import { Injectable } from '@nestjs/common';
import { CatalogService } from '@mod/cat';
import { CustomerService } from '@mod/cus';
import { DealershipService } from '@mod/dlr';
import { WorkshopService } from '@mod/wks';
import {
  CustomerDirectory,
  DealershipDirectory,
  ServiceCatalog,
  WorkshopDirectory,
} from '../../domain/ports/directories.js';
import type {
  DealershipInfo,
  ServiceBayInfo,
  ServiceTypeInfo,
  TechnicianInfo,
} from '../../domain/ports/directory.types.js';

@Injectable()
export class DlrDealershipDirectory extends DealershipDirectory {
  constructor(private readonly dealerships: DealershipService) {
    super();
  }

  async get(dealershipId: string): Promise<DealershipInfo | null> {
    const d = await this.dealerships.get(dealershipId);
    return d && { id: d.id, name: d.name, timeZone: d.timeZone, openingHours: d.openingHours };
  }
}

const technicianInfo = (t: TechnicianInfo): TechnicianInfo => ({
  id: t.id,
  dealershipId: t.dealershipId,
  name: t.name,
  isActive: t.isActive,
  skills: [...t.skills],
});
const bayInfo = (b: ServiceBayInfo): ServiceBayInfo => ({
  id: b.id,
  dealershipId: b.dealershipId,
  name: b.name,
  isActive: b.isActive,
});

@Injectable()
export class WksWorkshopDirectory extends WorkshopDirectory {
  constructor(private readonly workshop: WorkshopService) {
    super();
  }

  async qualifiedTechnicians(dealershipId: string, skillCode: string): Promise<TechnicianInfo[]> {
    return (await this.workshop.qualifiedTechnicians(dealershipId, skillCode)).map(technicianInfo);
  }

  async serviceBays(dealershipId: string): Promise<ServiceBayInfo[]> {
    return (await this.workshop.serviceBays(dealershipId)).map(bayInfo);
  }

  async technician(id: string): Promise<TechnicianInfo | null> {
    const t = await this.workshop.technician(id);
    return t && technicianInfo(t);
  }

  async serviceBay(id: string): Promise<ServiceBayInfo | null> {
    const b = await this.workshop.serviceBay(id);
    return b && bayInfo(b);
  }

  async techniciansByIds(ids: readonly string[]): Promise<TechnicianInfo[]> {
    return (await this.workshop.techniciansByIds(ids)).map(technicianInfo);
  }

  async serviceBaysByIds(ids: readonly string[]): Promise<ServiceBayInfo[]> {
    return (await this.workshop.serviceBaysByIds(ids)).map(bayInfo);
  }
}

const serviceTypeInfo = (s: ServiceTypeInfo): ServiceTypeInfo => ({
  id: s.id,
  name: s.name,
  durationMinutes: s.durationMinutes,
  requiredSkillCode: s.requiredSkillCode,
  isActive: s.isActive,
});

@Injectable()
export class CatServiceCatalog extends ServiceCatalog {
  constructor(private readonly catalog: CatalogService) {
    super();
  }

  async serviceType(id: string): Promise<ServiceTypeInfo | null> {
    const s = await this.catalog.serviceType(id);
    return s && serviceTypeInfo(s);
  }

  async serviceTypesByIds(ids: readonly string[]): Promise<ServiceTypeInfo[]> {
    return (await this.catalog.serviceTypesByIds(ids)).map(serviceTypeInfo);
  }
}

@Injectable()
export class CusCustomerDirectory extends CustomerDirectory {
  constructor(private readonly customers: CustomerService) {
    super();
  }

  customerExists(customerId: string): Promise<boolean> {
    return this.customers.exists(customerId);
  }

  vehicle(vehicleId: string): Promise<{ vehicleId: string; customerId: string } | null> {
    return this.customers.vehicleOwner(vehicleId);
  }
}
