import { Module } from '@nestjs/common';
import { ProjectGuard } from '../../common/guards/project.guard';
import { FinanceCategoriesService } from './finance-categories.service';
import {
  FinanceCategoriesController,
  FinanceOverviewController,
  ProjectExpensesController,
  RecurringExpensesController,
} from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  controllers: [
    ProjectExpensesController,
    RecurringExpensesController,
    FinanceOverviewController,
    FinanceCategoriesController,
  ],
  providers: [FinanceService, FinanceCategoriesService, ProjectGuard],
})
export class FinanceModule {}
