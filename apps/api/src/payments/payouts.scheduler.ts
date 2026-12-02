
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PayoutsService } from './payouts.service';

@Injectable()
export class PayoutsScheduler {
  private readonly logger = new Logger(PayoutsScheduler.name);

  constructor(
    private readonly payoutsService: PayoutsService,
  ) {}

  /**
   * Runs every minute.
   *
   * Finds payouts whose 48-hour inspection period has expired
   * and attempts to process them.
   *
   * Payouts with active dispute holds are not released.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async releaseDuePayouts(): Promise<void> {
    try {
      const result = await this.payoutsService.processDuePayouts();

      if (result.attempted > 0) {
        this.logger.log(
          `Attempted ${result.attempted} due payout(s).`,
        );
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      this.logger.error(
        `Scheduled payout processing failed: ${message}`,
      );
    }
  }
}
