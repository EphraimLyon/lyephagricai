import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { CropsModule } from './crops/crops.module';
import { MailModule } from './mail/mail.module';
import { FarmsModule } from './farms/farms.module';
import { FinanceModule } from './finance/finance.module';
import { LivestockModule } from './livestock/livestock.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { ScheduleModule } from '@nestjs/schedule';
import { DashboardModule } from './dashboard/dashboard.module';
import { DisputesModule } from './disputes/disputes.module';
import { PaymentsModule } from './payments/payments.module';
import { AiModule } from './ai/ai.module';


@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }]),
    PrismaModule,
    AuthModule,
    AiModule,
    MailModule,
    FarmsModule,
    CropsModule,
    FinanceModule,
    LivestockModule,
    DashboardModule,
    MarketplaceModule,
    PaymentsModule,
    DisputesModule,
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot()
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
