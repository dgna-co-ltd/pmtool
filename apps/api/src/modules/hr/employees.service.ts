import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Employee, EmployeePersonal, OrgRole, Prisma } from '@prisma/client';
import {
  CreateEmployeeData,
  EMPLOYEE_ENCRYPTED_FIELDS,
  EmployeePositionData,
  UpdateEmployeeData,
  UpsertEmployeePersonalData,
} from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { assertOrgMembers } from '../../common/guards/org-members.util';
import { EMPLOYEE_INCLUDE, EmployeeWithPositions } from './hr.mapper';
import { toDbDate, wouldCreateCycle } from './org-tree';
import { PiiCrypto } from './pii-crypto';

const HR_ADMIN_ROLES: readonly OrgRole[] = ['OWNER', 'ADMIN'];

/** OWNER/ADMIN manage everyone's HR records; a person may read and edit their own personal information. */
export function canAccessPersonal(
  role: OrgRole,
  actorUserId: string,
  employee: Pick<Employee, 'userId'>,
): boolean {
  return HR_ADMIN_ROLES.includes(role) || employee.userId === actorUserId;
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: PiiCrypto,
  ) {}

  list(organizationId: string): Promise<EmployeeWithPositions[]> {
    return this.prisma.db.employee.findMany({
      where: { organizationId },
      orderBy: { fullName: 'asc' },
      include: EMPLOYEE_INCLUDE,
    });
  }

  async getOrThrow(
    organizationId: string,
    id: string,
  ): Promise<EmployeeWithPositions> {
    const e = await this.prisma.db.employee.findFirst({
      where: { id, organizationId },
      include: EMPLOYEE_INCLUDE,
    });
    if (!e) throw new NotFoundException('Không tìm thấy hồ sơ nhân sự');
    return e;
  }

  async create(
    organizationId: string,
    actorId: string,
    input: CreateEmployeeData,
  ): Promise<EmployeeWithPositions> {
    await this.validateLinks(organizationId, null, input);
    assertDates(input.startDate, input.endDate);
    const positions = input.positions ?? [];
    await this.validatePositions(
      organizationId,
      null,
      input.departmentId,
      positions,
    );
    const created = await this.prisma.db.employee.create({
      data: {
        organizationId,
        createdById: actorId,
        fullName: input.fullName,
        userId: input.userId,
        employeeCode: input.employeeCode,
        jobTitle: input.jobTitle,
        departmentId: input.departmentId,
        managerId: input.managerId,
        workEmail: input.workEmail,
        workPhone: input.workPhone,
        startDate: toDbDate(input.startDate),
        endDate: toDbDate(input.endDate),
        contractType: input.contractType,
        status: input.status,
      },
    });
    if (positions.length > 0)
      await this.replacePositions(organizationId, created.id, positions);
    return this.getOrThrow(organizationId, created.id);
  }

  async update(
    organizationId: string,
    id: string,
    input: UpdateEmployeeData,
  ): Promise<EmployeeWithPositions> {
    const current = await this.getOrThrow(organizationId, id);
    await this.validateLinks(organizationId, current, input);
    if (input.positions) {
      const primary =
        input.departmentId !== undefined
          ? input.departmentId
          : current.departmentId;
      await this.validatePositions(
        organizationId,
        current.id,
        primary,
        input.positions,
      );
    }
    const start =
      input.startDate !== undefined
        ? input.startDate
        : (current.startDate?.toISOString().slice(0, 10) ?? null);
    const end =
      input.endDate !== undefined
        ? input.endDate
        : (current.endDate?.toISOString().slice(0, 10) ?? null);
    assertDates(start, end);
    await this.prisma.db.employee.update({
      where: { id },
      data: {
        fullName: input.fullName,
        userId: input.userId,
        employeeCode: input.employeeCode,
        jobTitle: input.jobTitle,
        departmentId: input.departmentId,
        managerId: input.managerId,
        workEmail: input.workEmail,
        workPhone: input.workPhone,
        startDate: toDbDate(input.startDate),
        endDate: toDbDate(input.endDate),
        contractType: input.contractType,
        status: input.status,
      },
    });
    if (input.positions)
      await this.replacePositions(organizationId, id, input.positions);
    return this.getOrThrow(organizationId, id);
  }

  /**
   * Makes the secondary positions exactly `positions`: rows for departments that stay are updated in place (so the
   * change history shows a title change, not a delete + create), the rest are added or removed.
   */
  private async replacePositions(
    organizationId: string,
    employeeId: string,
    positions: EmployeePositionData[],
  ): Promise<void> {
    const existing = await this.prisma.db.employeePosition.findMany({
      where: { organizationId, employeeId },
    });
    const byDept = new Map(existing.map((p) => [p.departmentId, p]));
    const keep = new Set(positions.map((p) => p.departmentId));
    await this.prisma.db.$transaction(async (tx) => {
      const stale = existing.filter((p) => !keep.has(p.departmentId));
      if (stale.length > 0)
        await tx.employeePosition.deleteMany({
          where: { organizationId, id: { in: stale.map((p) => p.id) } },
        });
      for (const [orderIndex, p] of positions.entries()) {
        const data = {
          jobTitle: p.jobTitle ?? null,
          managerId: p.managerId ?? null,
          orderIndex,
        };
        const row = byDept.get(p.departmentId);
        if (row) {
          if (
            row.jobTitle !== data.jobTitle ||
            row.managerId !== data.managerId ||
            row.orderIndex !== orderIndex
          )
            await tx.employeePosition.update({ where: { id: row.id }, data });
        } else {
          await tx.employeePosition.create({
            data: {
              organizationId,
              employeeId,
              departmentId: p.departmentId,
              ...data,
            },
          });
        }
      }
    });
  }

  /** Direct reports lose their manager and departments their head (FK SET NULL); personal data goes with it. */
  async remove(organizationId: string, id: string): Promise<void> {
    await this.getOrThrow(organizationId, id);
    await this.prisma.db.employee.delete({ where: { id } });
  }

  /** Gives every organization member who has no HR record one, prefilled from their account. */
  async syncMembers(organizationId: string, actorId: string): Promise<number> {
    const [members, linked] = await Promise.all([
      this.prisma.db.membership.findMany({
        where: { organizationId },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
        },
      }),
      this.prisma.db.employee.findMany({
        where: { organizationId, userId: { not: null } },
        select: { userId: true },
      }),
    ]);
    const has = new Set(linked.map((e) => e.userId));
    const missing = members.filter((m) => !has.has(m.userId));
    // One create per person (not createMany) so each new record gets its own entry in the change history.
    for (const m of missing) {
      await this.prisma.db.employee.create({
        data: {
          organizationId,
          createdById: actorId,
          userId: m.userId,
          fullName: m.user.fullName,
          workEmail: m.user.email,
        },
      });
    }
    return missing.length;
  }

  /* -------------------------------------------------------------- personal information */

  async getPersonal(
    organizationId: string,
    employeeId: string,
    role: OrgRole,
    actorId: string,
  ): Promise<{ employee: Employee; personal: EmployeePersonal | null }> {
    const employee = await this.getOrThrow(organizationId, employeeId);
    if (!canAccessPersonal(role, actorId, employee)) {
      throw new ForbiddenException(
        'Chỉ Chủ sở hữu, Quản trị viên và chính người này xem được thông tin cá nhân',
      );
    }
    const personal = await this.prisma.db.employeePersonal.findFirst({
      where: { organizationId, employeeId },
    });
    return { employee, personal };
  }

  async upsertPersonal(
    organizationId: string,
    employeeId: string,
    role: OrgRole,
    actorId: string,
    input: UpsertEmployeePersonalData,
  ): Promise<{ employee: Employee; personal: EmployeePersonal }> {
    const employee = await this.getOrThrow(organizationId, employeeId);
    if (!canAccessPersonal(role, actorId, employee)) {
      throw new ForbiddenException(
        'Chỉ Chủ sở hữu, Quản trị viên và chính người này sửa được thông tin cá nhân',
      );
    }

    const identity: Record<string, string | null | undefined> = {};
    for (const field of EMPLOYEE_ENCRYPTED_FIELDS) {
      const value = input[field];
      if (value === undefined || value === null) {
        identity[field] = value;
        continue;
      }
      if (!this.crypto.available) {
        throw new BadRequestException(
          'Máy chủ chưa cấu hình khoá mã hoá (PII_ENCRYPTION_KEY) nên chưa lưu được số giấy tờ, mã số thuế, BHXH, tài khoản ngân hàng',
        );
      }
      identity[field] = this.crypto.encrypt(value);
    }

    const fields = {
      dateOfBirth: toDbDate(input.dateOfBirth),
      gender: input.gender,
      address: input.address,
      personalPhone: input.personalPhone,
      personalEmail: input.personalEmail,
      emergencyContactName: input.emergencyContactName,
      emergencyContactRelation: input.emergencyContactRelation,
      emergencyContactPhone: input.emergencyContactPhone,
      idIssueDate: toDbDate(input.idIssueDate),
      idIssuePlace: input.idIssuePlace,
      bankName: input.bankName,
      ...identity,
      updatedById: actorId,
    };

    const personal = await this.prisma.db.employeePersonal.upsert({
      where: { employeeId },
      // The tenant-scoping extension does not inject organizationId into upsert's `create` branch.
      create: { organizationId, employeeId, ...fields },
      update: fields,
    });
    return { employee, personal };
  }

  /* -------------------------------------------------------------- validation */

  private async validatePositions(
    organizationId: string,
    employeeId: string | null,
    primaryDepartmentId: string | null | undefined,
    positions: EmployeePositionData[],
  ): Promise<void> {
    if (positions.length === 0) return;
    if (
      primaryDepartmentId &&
      positions.some((p) => p.departmentId === primaryDepartmentId)
    ) {
      throw new BadRequestException(
        'Vị trí kiêm nhiệm không được trùng phòng ban chính',
      );
    }
    const deptIds = [...new Set(positions.map((p) => p.departmentId))];
    const depts = await this.prisma.db.department.count({
      where: { organizationId, id: { in: deptIds } },
    });
    if (depts !== deptIds.length)
      throw new BadRequestException('Phòng ban không thuộc tổ chức này');
    const managerIds = [
      ...new Set(positions.flatMap((p) => (p.managerId ? [p.managerId] : []))),
    ];
    if (employeeId && managerIds.includes(employeeId)) {
      throw new BadRequestException(
        'Không thể chọn chính người này làm quản lý ở vị trí kiêm nhiệm',
      );
    }
    if (managerIds.length > 0) {
      const found = await this.prisma.db.employee.count({
        where: { organizationId, id: { in: managerIds } },
      });
      if (found !== managerIds.length)
        throw new BadRequestException('Người quản lý không thuộc tổ chức này');
    }
  }

  private async validateLinks(
    organizationId: string,
    current: Employee | null,
    input: {
      userId?: string | null;
      employeeCode?: string | null;
      departmentId?: string | null;
      managerId?: string | null;
    },
  ): Promise<void> {
    if (input.userId && input.userId !== current?.userId) {
      await assertOrgMembers(this.prisma, organizationId, [input.userId]);
      const taken = await this.prisma.db.employee.findFirst({
        where: { organizationId, userId: input.userId },
        select: { fullName: true },
      });
      if (taken)
        throw new ConflictException(
          `Tài khoản này đã gắn với hồ sơ của ${taken.fullName}`,
        );
    }
    if (input.employeeCode && input.employeeCode !== current?.employeeCode) {
      const taken = await this.prisma.db.employee.findFirst({
        where: { organizationId, employeeCode: input.employeeCode },
        select: { id: true },
      });
      if (taken) throw new ConflictException('Mã nhân viên đã được dùng');
    }
    if (input.departmentId) {
      const dept = await this.prisma.db.department.findFirst({
        where: { id: input.departmentId, organizationId },
        select: { id: true },
      });
      if (!dept)
        throw new BadRequestException('Phòng ban không thuộc tổ chức này');
    }
    if (input.managerId) {
      const all = await this.prisma.db.employee.findMany({
        where: { organizationId },
        select: { id: true, managerId: true },
      });
      const managerOf = new Map(all.map((e) => [e.id, e.managerId]));
      if (!managerOf.has(input.managerId))
        throw new BadRequestException('Người quản lý không thuộc tổ chức này');
      if (current && wouldCreateCycle(managerOf, current.id, input.managerId)) {
        throw new BadRequestException(
          'Không thể chọn chính người này hoặc một người cấp dưới của họ làm quản lý trực tiếp',
        );
      }
    }
  }
}

function assertDates(
  start: string | null | undefined,
  end: string | null | undefined,
): void {
  if (start && end && end < start) {
    throw new BadRequestException(
      'Ngày nghỉ việc không được trước ngày vào làm',
    );
  }
}

export type EmployeeWithPersonal = Prisma.EmployeeGetPayload<{
  include: { personal: true };
}>;
