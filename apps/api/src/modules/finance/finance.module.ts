import { Module } from '@nestjs/common';
import { ProjectGuard } from '../../common/guards/project.guard';
import {
  FinanceOverviewController,
  ProjectExpensesController,
} from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  controllers: [ProjectExpensesController, FinanceOverviewController],
  providers: [FinanceService, ProjectGuard],
})
export class FinanceModule {}
