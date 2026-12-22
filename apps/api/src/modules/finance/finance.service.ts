import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { OrgRole, ProjectExpense, RecurringExpense } from '@prisma/client';
import { Cron } from '@nestjs/schedule';
import {
  CreateExpenseInput,
  CreateRecurringExpenseInput,
  UpdateRecurringExpenseInput,
  FinanceOverviewDto,
  UpdateExpenseInput,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { hiddenProjectIds } from '../../common/project-visibility';
import { vnDateKey } from '../gamification/streak-date.util';
import { dateKey, recurringStatus } from './finance.mapper';
import { dueOccurrences, firstOnOrAfter } from './recurrence';
import { FinanceCategoriesService } from './finance-categories.service';

const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** Optional text: undefined leaves it, null or blank clears it. */
const text = (v: string | null | undefined) =>
  v === undefined ? undefined : v?.trim() || null;

/** The 12 calendar months ending with the one `todayKey` falls in, as "YYYY-MM", oldest first. */
export function lastTwelveMonths(todayKey: string): string[] {
  const [y, m] = todayKey.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (11 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: FinanceCategoriesService,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectExpense[]> {
    await this.materializeDue({ organizationId, projectId });
    return this.prisma.db.projectExpense.findMany({
      where: { organizationId, projectId },
      orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async create(
    organizationId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
  ): Promise<ProjectExpense> {
    await this.categories.assertUsable(organizationId, input.categoryId);
    return this.prisma.db.projectExpense.create({
      data: {
        organizationId,
        projectId,
        spentOn: day(input.spentOn),
        categoryId: input.categoryId,
        description: input.description,
        amount: BigInt(input.amount),
        vendor: text(input.vendor),
        reference: text(input.reference),
        note: text(input.note),
        paymentStatus: input.paymentStatus ?? 'PAID',
        paymentMethod: input.paymentMethod ?? null,
        createdById: userId,
      },
    });
  }

  async update(
    organizationId: string,
    projectId: string,
    expenseId: string,
    input: UpdateExpenseInput,
  ): Promise<ProjectExpense> {
    const existing = await this.findOrThrow(
      organizationId,
      projectId,
      expenseId,
    );
    if (input.categoryId) {
      await this.categories.assertUsable(
        organizationId,
        input.categoryId,
        existing.categoryId,
      );
    }
    return this.prisma.db.projectExpense.update({
      where: { id: expenseId },
      data: {
        spentOn: input.spentOn ? day(input.spentOn) : undefined,
        categoryId: input.categoryId,
        description: input.description,
        amount: input.amount !== undefined ? BigInt(input.amount) : undefined,
        vendor: text(input.vendor),
        reference: text(input.reference),
        note: text(input.note),
        paymentStatus: input.paymentStatus,
        paymentMethod: input.paymentMethod,
      },
    });
  }

  async remove(
    organizationId: string,
    projectId: string,
    expenseId: string,
  ): Promise<void> {
    await this.findOrThrow(organizationId, projectId, expenseId);
    await this.prisma.db.projectExpense.delete({ where: { id: expenseId } });
  }

  async overview(
    organizationId: string,
    userId: string,
    role: OrgRole,
    now: Date = new Date(),
  ): Promise<FinanceOverviewDto> {
    const hidden = await hiddenProjectIds(
      this.prisma,
      organizationId,
      userId,
      role,
    );
    const where = {
      organizationId,
      ...(hidden.length ? { projectId: { notIn: hidden } } : {}),
    };
    await this.materializeDue({ organizationId }, now);
    const months = lastTwelveMonths(vnDateKey(now));

    const [perProject, perCategory, recent, rules, unpaid] = await Promise.all([
      this.prisma.db.projectExpense.groupBy({
        by: ['projectId'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
        _max: { spentOn: true },
      }),
      this.prisma.db.projectExpense.groupBy({
        by: ['categoryId'],
        where,
        _sum: { amount: true },
      }),
      this.prisma.db.projectExpense.findMany({
        where: { ...where, spentOn: { gte: day(`${months[0]}-01`) } },
        select: { spentOn: true, amount: true },
      }),
      this.prisma.db.recurringExpense.findMany({
        where: { ...where, paused: false },
        select: { amount: true, paused: true, endOn: true, nextOn: true },
      }),
      this.prisma.db.projectExpense.aggregate({
        where: { ...where, paymentStatus: 'UNPAID' },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const projects = await this.prisma.db.project.findMany({
      where: { organizationId, id: { in: perProject.map((p) => p.projectId) } },
      select: { id: true, key: true, name: true, status: true },
    });
    const byId = new Map(projects.map((p) => [p.id, p]));

    const monthTotals = new Map(months.map((m) => [m, 0]));
    for (const r of recent) {
      const m = dateKey(r.spentOn).slice(0, 7);
      if (monthTotals.has(m)) {
        monthTotals.set(m, monthTotals.get(m)! + Number(r.amount));
      }
    }
    const categoryTotals = new Map(
      perCategory.map((c) => [c.categoryId, Number(c._sum.amount ?? 0)]),
    );
    const categories = await this.prisma.db.financeCategory.findMany({
      where: { organizationId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true },
    });

    const rows = perProject
      .flatMap((p) => {
        const project = byId.get(p.projectId);
        if (!project) return [];
        return [
          {
            projectId: project.id,
            key: project.key,
            name: project.name,
            status: project.status,
            total: Number(p._sum.amount ?? 0),
            count: p._count._all,
            lastSpentOn: p._max.spentOn ? dateKey(p._max.spentOn) : null,
          },
        ];
      })
      .sort((a, b) => b.total - a.total);

    return {
      total: rows.reduce((s, r) => s + r.total, 0),
      count: rows.reduce((s, r) => s + r.count, 0),
      recurringMonthly: rules
        .filter((r) => recurringStatus(r) === 'ACTIVE')
        .reduce((s, r) => s + Number(r.amount), 0),
      unpaidTotal: Number(unpaid._sum.amount ?? 0),
      unpaidCount: unpaid._count._all,
      byCategory: categories
        .map((c) => ({
          categoryId: c.id,
          name: c.name,
          total: categoryTotals.get(c.id) ?? 0,
        }))
        .filter((c) => c.total > 0),
      byMonth: months.map((month) => ({
        month,
        total: monthTotals.get(month)!,
      })),
      projects: rows,
    };
  }

  // ---- Monthly recurring expenses ----

  /** The project's recurring expenses (or just `ruleId`) with what each has written so far. */
  async listRecurring(
    organizationId: string,
    projectId: string,
    ruleId?: string,
  ) {
    await this.materializeDue({ organizationId, projectId });
    const [rules, written] = await Promise.all([
      this.prisma.db.recurringExpense.findMany({
        where: { organizationId, projectId, ...(ruleId ? { id: ruleId } : {}) },
        orderBy: [{ paused: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.db.projectExpense.groupBy({
        by: ['recurringExpenseId'],
        where: { organizationId, projectId, recurringExpenseId: { not: null } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    const byRule = new Map(
      written.map((w) => [
        w.recurringExpenseId,
        { count: w._count._all, total: Number(w._sum.amount ?? 0) },
      ]),
    );
    return rules.map((rule) => ({
      rule,
      written: byRule.get(rule.id) ?? { count: 0, total: 0 },
    }));
  }

  async createRecurring(
    organizationId: string,
    projectId: string,
    userId: string,
    input: CreateRecurringExpenseInput,
    now: Date = new Date(),
  ): Promise<RecurringExpense> {
    await this.categories.assertUsable(organizationId, input.categoryId);
    const rule = await this.prisma.db.recurringExpense.create({
      data: {
        organizationId,
        projectId,
        categoryId: input.categoryId,
        description: input.description,
        amount: BigInt(input.amount),
        vendor: text(input.vendor),
        note: text(input.note),
        paymentMethod: input.paymentMethod ?? null,
        startOn: day(input.startOn),
        endOn: input.endOn ? day(input.endOn) : null,
        nextOn: day(input.startOn),
        createdById: userId,
      },
    });
    await this.materializeRule(rule, vnDateKey(now));
    return this.findRecurringOrThrow(organizationId, projectId, rule.id);
  }

  async updateRecurring(
    organizationId: string,
    projectId: string,
    ruleId: string,
    input: UpdateRecurringExpenseInput,
    now: Date = new Date(),
  ): Promise<RecurringExpense> {
    const existing = await this.findRecurringOrThrow(
      organizationId,
      projectId,
      ruleId,
    );
    if (input.categoryId) {
      await this.categories.assertUsable(
        organizationId,
        input.categoryId,
        existing.categoryId,
      );
    }
    const today = vnDateKey(now);
    let nextOn: Date | undefined;
    // Resuming skips the paused months instead of writing them all at once.
    if (existing.paused && input.paused === false) {
      const resumeAt = firstOnOrAfter(dateKey(existing.startOn), today);
      const current = dateKey(existing.nextOn);
      nextOn = day(resumeAt > current ? resumeAt : current);
    }
    const endOn =
      input.endOn === undefined
        ? undefined
        : input.endOn
          ? day(input.endOn)
          : null;
    if (endOn && endOn < existing.startOn) {
      throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu');
    }
    const rule = await this.prisma.db.recurringExpense.update({
      where: { id: ruleId },
      data: {
        categoryId: input.categoryId,
        description: input.description,
        amount: input.amount !== undefined ? BigInt(input.amount) : undefined,
        vendor: text(input.vendor),
        note: text(input.note),
        paymentMethod: input.paymentMethod,
        endOn,
        paused: input.paused,
        nextOn,
      },
    });
    await this.materializeRule(rule, today);
    return this.findRecurringOrThrow(organizationId, projectId, ruleId);
  }

  /** Stops the rule for good; the expenses it already wrote stay. */
  async removeRecurring(
    organizationId: string,
    projectId: string,
    ruleId: string,
  ): Promise<void> {
    await this.findRecurringOrThrow(organizationId, projectId, ruleId);
    await this.prisma.db.recurringExpense.delete({ where: { id: ruleId } });
  }

  /** Writes every occurrence that has come due, across all organizations, shortly after midnight Vietnam time. */
  @Cron('5 0 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async materializeAllDue(): Promise<void> {
    try {
      const written = await this.materializeDue({});
      if (written) this.logger.log(`Wrote ${written} recurring expenses`);
    } catch (err) {
      this.logger.error(`Recurring expenses failed: ${(err as Error).message}`);
    }
  }

  /**
   * Catches up the running rules in scope. Also run before every finance read, so a missed nightly run never
   * shows stale totals. Safe to run concurrently: the (rule, day) unique key drops duplicates.
   */
  async materializeDue(
    scope: { organizationId?: string; projectId?: string },
    now: Date = new Date(),
  ): Promise<number> {
    const today = vnDateKey(now);
    const rules = await this.prisma.db.recurringExpense.findMany({
      where: { ...scope, paused: false, nextOn: { lte: day(today) } },
    });
    let written = 0;
    for (const rule of rules)
      written += await this.materializeRule(rule, today);
    return written;
  }

  private async materializeRule(
    rule: RecurringExpense,
    today: string,
  ): Promise<number> {
    if (rule.paused) return 0;
    const { due, next } = dueOccurrences(
      dateKey(rule.startOn),
      dateKey(rule.nextOn),
      today,
      rule.endOn ? dateKey(rule.endOn) : null,
    );
    if (due.length === 0) return 0;
    const { count } = await this.prisma.db.projectExpense.createMany({
      data: due.map((d) => ({
        organizationId: rule.organizationId,
        projectId: rule.projectId,
        recurringExpenseId: rule.id,
        spentOn: day(d),
        categoryId: rule.categoryId,
        description: rule.description,
        amount: rule.amount,
        vendor: rule.vendor,
        note: rule.note,
        paymentStatus: 'UNPAID' as const,
        paymentMethod: rule.paymentMethod,
        createdById: rule.createdById,
      })),
      skipDuplicates: true,
    });
    // Only move on from where we started, so a concurrent run cannot rewind it.
    await this.prisma.db.recurringExpense.updateMany({
      where: { id: rule.id, nextOn: rule.nextOn },
      data: { nextOn: day(next) },
    });
    return count;
  }

  private async findRecurringOrThrow(
    organizationId: string,
    projectId: string,
    ruleId: string,
  ): Promise<RecurringExpense> {
    const rule = await this.prisma.db.recurringExpense.findFirst({
      where: { id: ruleId, organizationId, projectId },
    });
    if (!rule) throw new NotFoundException('Không tìm thấy khoản định kỳ');
    return rule;
  }

  private async findOrThrow(
    organizationId: string,
    projectId: string,
    expenseId: string,
  ): Promise<ProjectExpense> {
    const expense = await this.prisma.db.projectExpense.findFirst({
      where: { id: expenseId, organizationId, projectId },
    });
    if (!expense) throw new NotFoundException('Không tìm thấy khoản chi');
    return expense;
  }
}
