/**
 * Guard for the test setup itself (ADR-0012): Nest injects constructor dependencies by type, from the decorator
 * metadata swc emits. If vitest.shared.ts ever loses `decoratorMetadata`, injection silently yields undefined and
 * every module test would fail in confusing ways; this test fails first, with a clear message.
 */
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

@Injectable()
class Clock {
  now(): string {
    return '2027-01-12T09:00:00Z';
  }
}

@Injectable()
class UsesClock {
  constructor(readonly clock: Clock) {}
}

describe('test toolchain', () => {
  it('emits decorator metadata so Nest can inject by type', async () => {
    const moduleRef = await Test.createTestingModule({ providers: [Clock, UsesClock] }).compile();
    const service = moduleRef.get(UsesClock);
    expect(service.clock, 'swc decoratorMetadata is off in vitest.shared.ts').toBeInstanceOf(Clock);
  });
});
