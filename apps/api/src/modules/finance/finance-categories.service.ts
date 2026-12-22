import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FinanceCategory } from '@prisma/client';
import {
  FinanceCategoryDto,
  MAX_FINANCE_CATEGORIES,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';

/** What a new organization starts with (the same list the migration gave existing ones). */
export const DEFAULT_FINANCE_CATEGORIES = [
  'Nhân sự',
  'Thiết bị',
  'Thuê ngoài',
  'Phần mềm, dịch vụ',
  'Đi lại, công tác',
  'Khác',
];

const sameName = (a: string, b: string) =>
  a.localeCompare(b, 'vi', { sensitivity: 'accent' }) === 0;

/** Each organization's own expense categories, managed by its Owners and Admins. */
@Injectable()
export class FinanceCategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ordered categories, archived ones included, with how many expenses and recurring expenses use each. */
  async list(organizationId: string): Promise<FinanceCategoryDto[]> {
    const categories = await this.ensure(organizationId);
    const [expenses, rules] = await Promise.all([
      this.prisma.db.projectExpense.groupBy({
        by: ['categoryId'],
        where: { organizationId },
        _count: { _all: true },
      }),
      this.prisma.db.recurringExpense.groupBy({
        by: ['categoryId'],
        where: { organizationId },
        _count: { _all: true },
      }),
    ]);
    const usage = new Map<string, number>();
    for (const row of [...expenses, ...rules]) {
      usage.set(
        row.categoryId,
        (usage.get(row.categoryId) ?? 0) + row._count._all,
      );
    }
    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      position: c.position,
      archived: c.archived,
      usageCount: usage.get(c.id) ?? 0,
    }));
  }

  async create(organizationId: string, name: string): Promise<void> {
    const categories = await this.ensure(organizationId);
    if (categories.length >= MAX_FINANCE_CATEGORIES) {
      throw new BadRequestException(
        `Tối đa ${MAX_FINANCE_CATEGORIES} hạng mục`,
      );
    }
    this.assertUniqueName(categories, name);
    await this.prisma.db.financeCategory.create({
      data: {
        organizationId,
        name,
        position: Math.max(-1, ...categories.map((c) => c.position)) + 1,
      },
    });
  }

  async update(
    organizationId: string,
    id: string,
    input: { name?: string; archived?: boolean },
  ): Promise<void> {
    const categories = await this.ensure(organizationId);
    const category = this.pick(categories, id);
    if (input.name !== undefined) {
      this.assertUniqueName(
        categories.filter((c) => c.id !== id),
        input.name,
      );
    }
    if (input.archived && !category.archived) {
      this.assertAnotherActive(categories, id);
    }
    await this.prisma.db.financeCategory.update({
      where: { id },
      data: { name: input.name, archived: input.archived },
    });
  }

  /** Only an unused category can go; a used one can be archived instead. */
  async remove(organizationId: string, id: string): Promise<void> {
    const categories = await this.ensure(organizationId);
    const category = this.pick(categories, id);
    const where = { organizationId, categoryId: id };
    const [expenses, rules] = await Promise.all([
      this.prisma.db.projectExpense.count({ where }),
      this.prisma.db.recurringExpense.count({ where }),
    ]);
    if (expenses + rules > 0) {
      throw new ConflictException(
        `Hạng mục đang được dùng cho ${expenses + rules} khoản chi; hãy ẩn thay vì xoá`,
      );
    }
    if (!category.archived) this.assertAnotherActive(categories, id);
    await this.prisma.db.financeCategory.delete({ where: { id } });
  }

  async reorder(organizationId: string, ids: string[]): Promise<void> {
    const categories = await this.ensure(organizationId);
    const known = new Set(categories.map((c) => c.id));
    if (
      ids.length !== known.size ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => known.has(id))
    ) {
      throw new BadRequestException(
        'Danh sách phải gồm đúng mọi hạng mục của tổ chức',
      );
    }
    await this.prisma.db.$transaction(
      ids.map((id, position) =>
        this.prisma.db.financeCategory.update({
          where: { id },
          data: { position },
        }),
      ),
    );
  }

  /**
   * Throws unless `categoryId` belongs to the organization and is still offered. An archived category is
   * accepted only when it is what the record already had (`current`), so editing an old expense still works.
   */
  async assertUsable(
    organizationId: string,
    categoryId: string,
    current?: string,
  ): Promise<void> {
    const category = await this.prisma.db.financeCategory.findFirst({
      where: { id: categoryId, organizationId },
    });
    if (!category || (category.archived && categoryId !== current)) {
      throw new BadRequestException('Hạng mục không hợp lệ hoặc đã bị ẩn');
    }
  }

  /** The organization's categories, creating the defaults the first time finance is used. */
  private async ensure(organizationId: string): Promise<FinanceCategory[]> {
    const find = () =>
      this.prisma.db.financeCategory.findMany({
        where: { organizationId },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      });
    const categories = await find();
    if (categories.length > 0) return categories;
    // The (organization, name) unique key makes concurrent first visits harmless.
    await this.prisma.db.financeCategory.createMany({
      data: DEFAULT_FINANCE_CATEGORIES.map((name, position) => ({
        organizationId,
        name,
        position,
      })),
      skipDuplicates: true,
    });
    return find();
  }

  private pick(categories: FinanceCategory[], id: string): FinanceCategory {
    const category = categories.find((c) => c.id === id);
    if (!category) throw new NotFoundException('Không tìm thấy hạng mục');
    return category;
  }

  private assertUniqueName(others: FinanceCategory[], name: string): void {
    if (others.some((c) => sameName(c.name, name))) {
      throw new ConflictException(`Đã có hạng mục “${name}”`);
    }
  }

  private assertAnotherActive(categories: FinanceCategory[], id: string): void {
    if (!categories.some((c) => c.id !== id && !c.archived)) {
      throw new BadRequestException('Cần giữ ít nhất một hạng mục đang dùng');
    }
  }
}
