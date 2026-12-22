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
  CreateFinanceCategoryInput,
  createFinanceCategorySchema,
  FinanceCategoryDto,
  ReorderFinanceCategoriesInput,
  reorderFinanceCategoriesSchema,
  UpdateFinanceCategoryInput,
  updateFinanceCategorySchema,
  CreateRecurringExpenseInput,
  createRecurringExpenseSchema,
  RecurringExpenseDto,
  UpdateRecurringExpenseInput,
  updateRecurringExpenseSchema,
  ExpenseDto,
  FinanceOverviewDto,
  UpdateExpenseInput,
  updateExpenseSchema,
} from '@pmtool/shared-types';
import { OrgMembershipGuard } from '../../common/guards/org-membership.guard';
import { ProjectGuard } from '../../common/guards/project.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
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
import { FinanceCategoriesService } from './finance-categories.service';
import { toExpenseDto, toRecurringExpenseDto } from './finance.mapper';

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
@Controller({
  path: 'organizations/:orgSlug/projects/:projectKey/recurring-expenses',
  version: '1',
})
@UseGuards(OrgMembershipGuard, FinanceAccessGuard, ProjectGuard)
export class RecurringExpensesController {
  constructor(private readonly finance: FinanceService) {}

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
  ): Promise<{ data: RecurringExpenseDto[] }> {
    const rows = await this.finance.listRecurring(
      ctx.organization.id,
      project.id,
    );
    return {
      data: rows.map(({ rule, written }) =>
        toRecurringExpenseDto(rule, written),
      ),
    };
  }

  @Post()
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRecurringExpenseSchema))
    body: CreateRecurringExpenseInput,
  ): Promise<{ data: RecurringExpenseDto }> {
    const rule = await this.finance.createRecurring(
      ctx.organization.id,
      project.id,
      user.id,
      body,
    );
    return { data: await this.one(ctx, project, rule.id) };
  }

  @Patch(':ruleId')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @Param('ruleId') ruleId: string,
    @Body(new ZodValidationPipe(updateRecurringExpenseSchema))
    body: UpdateRecurringExpenseInput,
  ): Promise<{ data: RecurringExpenseDto }> {
    await this.finance.updateRecurring(
      ctx.organization.id,
      project.id,
      ruleId,
      body,
    );
    return { data: await this.one(ctx, project, ruleId) };
  }

  @Delete(':ruleId')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @CurrentProject() project: Project,
    @Param('ruleId') ruleId: string,
  ): Promise<void> {
    await this.finance.removeRecurring(ctx.organization.id, project.id, ruleId);
  }

  /** One rule with what it has written so far. */
  private async one(
    ctx: CurrentOrgContext,
    project: Project,
    ruleId: string,
  ): Promise<RecurringExpenseDto> {
    const [row] = await this.finance.listRecurring(
      ctx.organization.id,
      project.id,
      ruleId,
    );
    return toRecurringExpenseDto(row!.rule, row!.written);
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

/** Anyone with finance access reads the list; only Owners and Admins change it. */
@ApiTags('finance')
@Controller({ path: 'organizations/:orgSlug/finance/categories', version: '1' })
@UseGuards(OrgMembershipGuard, FinanceAccessGuard, RolesGuard)
export class FinanceCategoriesController {
  constructor(private readonly categories: FinanceCategoriesService) {}

  @Get()
  async list(
    @CurrentOrg() ctx: CurrentOrgContext,
  ): Promise<{ data: FinanceCategoryDto[] }> {
    return { data: await this.categories.list(ctx.organization.id) };
  }

  @Post()
  @Roles('OWNER', 'ADMIN')
  async create(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Body(new ZodValidationPipe(createFinanceCategorySchema))
    body: CreateFinanceCategoryInput,
  ): Promise<{ data: FinanceCategoryDto[] }> {
    await this.categories.create(ctx.organization.id, body.name);
    return this.list(ctx);
  }

  @Post('reorder')
  @Roles('OWNER', 'ADMIN')
  async reorder(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Body(new ZodValidationPipe(reorderFinanceCategoriesSchema))
    body: ReorderFinanceCategoriesInput,
  ): Promise<{ data: FinanceCategoryDto[] }> {
    await this.categories.reorder(ctx.organization.id, body.ids);
    return this.list(ctx);
  }

  @Patch(':categoryId')
  @Roles('OWNER', 'ADMIN')
  async update(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('categoryId') categoryId: string,
    @Body(new ZodValidationPipe(updateFinanceCategorySchema))
    body: UpdateFinanceCategoryInput,
  ): Promise<{ data: FinanceCategoryDto[] }> {
    await this.categories.update(ctx.organization.id, categoryId, body);
    return this.list(ctx);
  }

  @Delete(':categoryId')
  @Roles('OWNER', 'ADMIN')
  async remove(
    @CurrentOrg() ctx: CurrentOrgContext,
    @Param('categoryId') categoryId: string,
  ): Promise<{ data: FinanceCategoryDto[] }> {
    await this.categories.remove(ctx.organization.id, categoryId);
    return this.list(ctx);
  }
}
