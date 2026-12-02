import {
  Department,
  Employee,
  EmployeePersonal,
  EmployeePosition,
} from '@prisma/client';
import {
  DepartmentDto,
  EmployeeDto,
  EmployeePersonalDto,
} from '@pmtool/shared-types';
import { fromDbDate } from './org-tree';
import { PiiCrypto } from './pii-crypto';

export function toDepartmentDto(d: Department): DepartmentDto {
  return {
    id: d.id,
    organizationId: d.organizationId,
    name: d.name,
    code: d.code,
    description: d.description,
    parentId: d.parentId,
    headId: d.headId,
    orderIndex: d.orderIndex,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

/** Loads an employee's secondary positions in the order they were entered. */
export const EMPLOYEE_INCLUDE = {
  positions: { orderBy: { orderIndex: 'asc' } },
} as const;

export type EmployeeWithPositions = Employee & {
  positions?: EmployeePosition[];
};

export function toEmployeeDto(e: EmployeeWithPositions): EmployeeDto {
  return {
    id: e.id,
    organizationId: e.organizationId,
    userId: e.userId,
    employeeCode: e.employeeCode,
    fullName: e.fullName,
    jobTitle: e.jobTitle,
    departmentId: e.departmentId,
    managerId: e.managerId,
    workEmail: e.workEmail,
    workPhone: e.workPhone,
    startDate: fromDbDate(e.startDate),
    endDate: fromDbDate(e.endDate),
    contractType: e.contractType,
    status: e.status,
    positions: (e.positions ?? []).map((p) => ({
      id: p.id,
      departmentId: p.departmentId,
      jobTitle: p.jobTitle,
      managerId: p.managerId,
    })),
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

/** Decrypts the identity numbers; an employee with no record yet reads as all-empty. */
export function toEmployeePersonalDto(
  employeeId: string,
  p: EmployeePersonal | null,
  crypto: PiiCrypto,
): EmployeePersonalDto {
  return {
    employeeId,
    dateOfBirth: fromDbDate(p?.dateOfBirth ?? null),
    gender: p?.gender ?? null,
    address: p?.address ?? null,
    personalPhone: p?.personalPhone ?? null,
    personalEmail: p?.personalEmail ?? null,
    emergencyContactName: p?.emergencyContactName ?? null,
    emergencyContactRelation: p?.emergencyContactRelation ?? null,
    emergencyContactPhone: p?.emergencyContactPhone ?? null,
    idNumber: crypto.decrypt(p?.idNumber ?? null),
    idIssueDate: fromDbDate(p?.idIssueDate ?? null),
    idIssuePlace: p?.idIssuePlace ?? null,
    taxCode: crypto.decrypt(p?.taxCode ?? null),
    socialInsuranceNumber: crypto.decrypt(p?.socialInsuranceNumber ?? null),
    bankAccountNumber: crypto.decrypt(p?.bankAccountNumber ?? null),
    bankName: p?.bankName ?? null,
    identityAvailable: crypto.available,
    updatedAt: p ? p.updatedAt.toISOString() : null,
  };
}
