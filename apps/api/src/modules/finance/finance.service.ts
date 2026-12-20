import { Injectable, NotFoundException } from '@nestjs/common';
import { OrgRole, ProjectExpense } from '@prisma/client';
import {
  CreateExpenseInput,
  EXPENSE_CATEGORIES,
  FinanceOverviewDto,
  UpdateExpenseInput,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { hiddenProjectIds } from '../../common/project-visibility';
import { vnDateKey } from '../gamification/streak-date.util';
import { dateKey } from './finance.mapper';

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
  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string, projectId: string): Promise<ProjectExpense[]> {
    return this.prisma.db.projectExpense.findMany({
      where: { organizationId, projectId },
      orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
    });
  }

  create(
    organizationId: string,
    projectId: string,
    userId: string,
    input: CreateExpenseInput,
  ): Promise<ProjectExpense> {
    return this.prisma.db.projectExpense.create({
      data: {
        organizationId,
        projectId,
        spentOn: day(input.spentOn),
        category: input.category,
        description: input.description,
        amount: BigInt(input.amount),
        vendor: text(input.vendor),
        reference: text(input.reference),
        note: text(input.note),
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
    await this.findOrThrow(organizationId, projectId, expenseId);
    return this.prisma.db.projectExpense.update({
      where: { id: expenseId },
      data: {
        spentOn: input.spentOn ? day(input.spentOn) : undefined,
        category: input.category,
        description: input.description,
        amount: input.amount !== undefined ? BigInt(input.amount) : undefined,
        vendor: text(input.vendor),
        reference: text(input.reference),
        note: text(input.note),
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
    const months = lastTwelveMonths(vnDateKey(now));

    const [perProject, perCategory, recent] = await Promise.all([
      this.prisma.db.projectExpense.groupBy({
        by: ['projectId'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
        _max: { spentOn: true },
      }),
      this.prisma.db.projectExpense.groupBy({
        by: ['category'],
        where,
        _sum: { amount: true },
      }),
      this.prisma.db.projectExpense.findMany({
        where: { ...where, spentOn: { gte: day(`${months[0]}-01`) } },
        select: { spentOn: true, amount: true },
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
      perCategory.map((c) => [c.category, Number(c._sum.amount ?? 0)]),
    );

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
      byCategory: EXPENSE_CATEGORIES.map((category) => ({
        category,
        total: categoryTotals.get(category) ?? 0,
      })).filter((c) => c.total > 0),
      byMonth: months.map((month) => ({
        month,
        total: monthTotals.get(month)!,
      })),
      projects: rows,
    };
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
