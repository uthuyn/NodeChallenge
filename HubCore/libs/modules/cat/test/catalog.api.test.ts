import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CatalogService, CatModule } from '../src/index.js';
import { SEED_SERVICE_TYPES, seedCatalog } from '../src/data/catalog.seed.js';

describe('cat (PostgreSQL)', () => {
  let db: TestDb;
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    db = await startTestDb();
    app = await createTestApp(db.appUrl, [CatModule]);
    prisma = app.get(PrismaService);
    // cat_service_type.required_skill_code references wks_skill.code (cross-module foreign key, D-24).
    // Test fixture only: module code never writes another module's tables.
    await prisma.wksSkill.createMany({
      data: ['general', 'tyres', 'brakes', 'engine', 'ev_high_voltage'].map((code) => ({ code, name: code })),
    });
    await seedCatalog(prisma, uuidv7);
  });

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('GET /v1/cat/service-types lists the active service types', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/cat/service-types' });
    expect(res.statusCode).toBe(200);
    const { items } = res.json();
    expect(items.map((s: { code: string }) => s.code)).toEqual(SEED_SERVICE_TYPES.map((s) => s.code));
    expect(items[3]).toMatchObject({ code: 'full_service', durationMinutes: 90, requiredSkillCode: 'engine' });
    expect(Object.keys(items[0]).sort()).toEqual(['code', 'durationMinutes', 'id', 'name', 'requiredSkillCode']);
  });

  it('hides inactive service types from the list but still resolves them by id', async () => {
    const row = await prisma.catServiceType.create({
      data: { code: 'retired', name: 'Retired', durationMinutes: 15, requiredSkillCode: 'general', isActive: false },
    });
    const res = await app.inject({ method: 'GET', url: '/v1/cat/service-types' });
    expect(res.json().items.map((s: { id: string }) => s.id)).not.toContain(row.id);
    expect(await app.get(CatalogService).serviceType(row.id)).toMatchObject({ isActive: false });
  });

  it('BR-CAT-02 the required skill must exist in wks (D-24)', async () => {
    await expect(
      prisma.catServiceType.create({
        data: { code: 'teleport', name: 'Teleport', durationMinutes: 15, requiredSkillCode: 'teleportation' },
      }),
    ).rejects.toThrow(/cat_service_type_required_skill_code_fkey/);
  });

  it('BR-CAT-01 the database rejects a duration that is not a positive multiple of 15', async () => {
    for (const durationMinutes of [50, 0, -15]) {
      await expect(
        prisma.catServiceType.create({
          data: {
            code: `bad_${Math.abs(durationMinutes)}`,
            name: 'Bad',
            durationMinutes,
            requiredSkillCode: 'general',
          },
        }),
      ).rejects.toThrow(/cat_service_type_duration_grid_chk/);
    }
  });

  it('looks up many service types in one call, from the cache where it can, leaving unknown ids out', async () => {
    const service = app.get(CatalogService);
    const [first, second] = await prisma.catServiceType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' } });
    const unknown = uuidv7();

    const found = await service.serviceTypesByIds([first!.id, second!.id, first!.id, unknown]);
    expect(found.map((s) => s.id).sort()).toEqual([first!.id, second!.id].sort());
    expect(found.find((s) => s.id === first!.id)).toEqual(await service.serviceType(first!.id));

    // Both are cached now: a rename in the database shows only after the TTL (docs/modules/cat).
    await prisma.catServiceType.update({ where: { id: first!.id }, data: { name: 'Renamed' } });
    const again = await service.serviceTypesByIds([first!.id]);
    expect(again[0]!.name).toBe(first!.name);
    await prisma.catServiceType.update({ where: { id: first!.id }, data: { name: first!.name } });
    expect(await service.serviceTypesByIds([])).toEqual([]);
  });
});
