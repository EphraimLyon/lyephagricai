import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PayoutsController } from './payouts.controller';
import { PayoutsService } from './payouts.service';
import { PaystackClient } from './paystack.client';

@Module({
  controllers: [PaymentsController, PayoutsController],
  providers: [PaymentsService, PayoutsService, PaystackClient],
})
export class PaymentsModule {}