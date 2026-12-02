import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Department } from '@prisma/client';
import {
  CreateDepartmentData,
  UpdateDepartmentData,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { wouldCreateCycle } from './org-tree';

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  list(organizationId: string): Promise<Department[]> {
    return this.prisma.db.department.findMany({
      where: { organizationId },
      orderBy: [{ orderIndex: 'asc' }, { name: 'asc' }],
    });
  }

  async getOrThrow(organizationId: string, id: string): Promise<Department> {
    const d = await this.prisma.db.department.findFirst({
      where: { id, organizationId },
    });
    if (!d) throw new NotFoundException('Không tìm thấy phòng ban');
    return d;
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateDepartmentData,
  ): Promise<Department> {
    await this.assertCodeFree(organizationId, input.code);
    if (input.parentId) await this.getOrThrow(organizationId, input.parentId);
    if (input.headId) await this.assertEmployee(organizationId, input.headId);
    // New departments go to the end of their siblings.
    const last = await this.prisma.db.department.findFirst({
      where: { organizationId, parentId: input.parentId ?? null },
      orderBy: { orderIndex: 'desc' },
      select: { orderIndex: true },
    });
    return this.prisma.db.department.create({
      data: {
        organizationId,
        name: input.name,
        code: input.code,
        description: input.description,
        parentId: input.parentId,
        headId: input.headId,
        orderIndex: (last?.orderIndex ?? 0) + 1,
        createdById: userId,
      },
    });
  }

  async update(
    organizationId: string,
    id: string,
    input: UpdateDepartmentData,
  ): Promise<Department> {
    const current = await this.getOrThrow(organizationId, id);
    if (input.code !== undefined && input.code !== current.code)
      await this.assertCodeFree(organizationId, input.code);
    if (input.parentId) {
      await this.getOrThrow(organizationId, input.parentId);
      const all = await this.prisma.db.department.findMany({
        where: { organizationId },
        select: { id: true, parentId: true },
      });
      const parentOf = new Map(all.map((d) => [d.id, d.parentId]));
      if (wouldCreateCycle(parentOf, id, input.parentId)) {
        throw new BadRequestException(
          'Không thể đặt phòng ban vào bên trong chính nó hoặc một phòng ban con của nó',
        );
      }
    }
    if (input.headId) await this.assertEmployee(organizationId, input.headId);
    return this.prisma.db.department.update({
      where: { id },
      data: {
        name: input.name,
        code: input.code,
        description: input.description,
        parentId: input.parentId,
        headId: input.headId,
        orderIndex: input.orderIndex,
      },
    });
  }

  async remove(organizationId: string, id: string): Promise<void> {
    await this.getOrThrow(organizationId, id);
    const [children, people] = await Promise.all([
      this.prisma.db.department.count({
        where: { organizationId, parentId: id },
      }),
      this.prisma.db.employee.count({
        where: {
          organizationId,
          OR: [
            { departmentId: id },
            { positions: { some: { departmentId: id } } },
          ],
        },
      }),
    ]);
    if (children > 0 || people > 0) {
      throw new ConflictException(
        `Phòng ban còn ${children} phòng ban con và ${people} nhân sự — hãy chuyển họ sang nơi khác trước khi xoá`,
      );
    }
    await this.prisma.db.department.delete({ where: { id } });
  }

  private async assertCodeFree(
    organizationId: string,
    code: string | null | undefined,
  ): Promise<void> {
    if (!code) return;
    const taken = await this.prisma.db.department.findFirst({
      where: { organizationId, code },
      select: { id: true },
    });
    if (taken) throw new ConflictException('Mã phòng ban đã được dùng');
  }

  private async assertEmployee(
    organizationId: string,
    employeeId: string,
  ): Promise<void> {
    const found = await this.prisma.db.employee.findFirst({
      where: { id: employeeId, organizationId },
      select: { id: true },
    });
    if (!found)
      throw new BadRequestException('Trưởng phòng không thuộc tổ chức này');
  }
}
