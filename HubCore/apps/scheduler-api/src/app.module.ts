import { IdsModule } from '@plt/ids';
import { type DynamicModule, Module } from '@nestjs/common';
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { SchModule } from '@mod/sch';
import { WksModule } from '@mod/wks';
import { type AppConfig, ConfigModule } from '@plt/config';
import { DbModule } from '@plt/db';
import { OutboxModule } from '@plt/events';
import { HealthModule } from '@plt/health';
import { LoggingModule } from '@plt/logging';
import { MetricsModule } from '@plt/metrics';
import { TimeModule } from '@plt/time';
import { InfraModule } from './infra.module.js';

/** Composition root of the HTTP app: wires platform and modules together. */
@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule.forRoot(config),
        MetricsModule,
        DbModule,
        TimeModule,
        IdsModule,
        InfraModule.register(config),
        OutboxModule,
        DlrModule,
        WksModule,
        CatModule,
        CusModule,
        SchModule,
        HealthModule,
      ],
    };
  }
}
