import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Project } from '@prisma/client';
import {
  CreateExpenseInput,
  createExpenseSchema,
  ExpenseDto,
  FinanceOverviewDto,
  UpdateExpenseInput,
  updateExpenseSchema,
} from '@pmtool/shared-types';
import { OrgMembershipGuard } from '../../common/guards/org-membership.guard';
import { ProjectGuard } from '../../common/guards/project.guard';
import {
  CurrentOrg,
  CurrentOrgContext,
} from '../../common/decorators/current-org.decorator';
import { CurrentProject } from '../../common/decorators/current-project.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { FinanceAccessGuard } from './finance-access.guard';
import { FinanceService } from './finance.service';
import { toExpenseDto } from './finance.mapper';

// No @LogActivity on purpose: the activity feed is visible to every member, and amounts must not leak there.

@ApiTags('finance')
@Controller({
  path: 'organizations/:orgSlug/projects/:projectKey/expenses',
  version: '1',
})
@UseGuards(OrgMembershipGuard, FinanceAccessGuard, ProjectGuard)
export class ProjectExpensesController {
  constructor(private readonly finance: FinanceService) {}

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
  ): Promise<{ data: ExpenseDto[] }> {
    const rows = await this.finance.list(ctx.organization.id, project.id);
    return { data: rows.map(toExpenseDto) };
  }

  @Post()
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExpenseSchema)) body: CreateExpenseInput,
  ): Promise<{ data: ExpenseDto }> {
    const row = await this.finance.create(
      ctx.organization.id,
      project.id,
      user.id,
      body,
    );
    return { data: toExpenseDto(row) };
  }

  @Patch(':expenseId')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @Param('expenseId') expenseId: string,
    @Body(new ZodValidationPipe(updateExpenseSchema)) body: UpdateExpenseInput,
  ): Promise<{ data: ExpenseDto }> {
    const row = await this.finance.update(
      ctx.organization.id,
      project.id,
      expenseId,
      body,
    );
    return { data: toExpenseDto(row) };
  }

  @Delete(':expenseId')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @Param('expenseId') expenseId: string,
  ): Promise<void> {
    await this.finance.remove(ctx.organization.id, project.id, expenseId);
  }
}

@ApiTags('finance')
@Controller({ path: 'organizations/:orgSlug/finance', version: '1' })
@UseGuards(OrgMembershipGuard, FinanceAccessGuard)
export class FinanceOverviewController {
  constructor(private readonly finance: FinanceService) {}

  @Get('overview')
  async overview(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ data: FinanceOverviewDto }> {
    return {
      data: await this.finance.overview(ctx.organization.id, user.id, ctx.role),
    };
  }
}
